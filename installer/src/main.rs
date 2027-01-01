// BBPAINT setup window (see installer/README.md). A white window with the app icon, the install
// folder, the space needed and an Install button; the actual work is done by the NSIS package run
// silently in the background. Everything is drawn here with GDI so it looks the same everywhere:
// the buttons and the check box are owner-drawn push buttons (they keep keyboard focus and Tab order).
#![windows_subsystem = "windows"]

mod install;
mod picker;
mod jelly;
mod text;

use std::cell::{Cell, RefCell};
use std::ffi::c_void;
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
use std::time::Instant;

use windows_sys::core::PCWSTR;
use windows_sys::Win32::Foundation::*;
use windows_sys::Win32::Graphics::Dwm::DwmSetWindowAttribute;
use windows_sys::Win32::Graphics::Gdi::*;
use windows_sys::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::Accessibility::{HCF_HIGHCONTRASTON, HIGHCONTRASTW};
use windows_sys::Win32::UI::Controls::{DRAWITEMSTRUCT, ODS_FOCUS, ODS_NOFOCUSRECT, ODS_SELECTED};
use windows_sys::Win32::UI::HiDpi::{AdjustWindowRectExForDpi, GetDpiForWindow, GetSystemMetricsForDpi};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetFocus, SetFocus};
use windows_sys::Win32::UI::WindowsAndMessaging::*;

use install::{Copying, Job, Problem};
use text::Strings;

pub fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

const ID_CHANGE: i32 = 101;
const ID_CHECK: i32 = 102;
const ID_SEC: i32 = 103;
const ID_PRIM: i32 = 104;
const TIMER_ID: usize = 1;
const TIMER_RETRY: usize = 2; // update: the app is still closing, try again
const TIMER_LAUNCH: usize = 3; // update: done, start the app again

/// Animation clock of the logo hop.
static START: OnceLock<Instant> = OnceLock::new();
fn anim_ms() -> u64 {
    START.get_or_init(Instant::now).elapsed().as_millis() as u64
}

const fn rgb(r: u32, g: u32, b: u32) -> COLORREF {
    r | (g << 8) | (b << 16)
}

#[derive(Clone, Copy)]
struct Palette {
    surface: COLORREF,
    path_bg: COLORREF,
    line: COLORREF,
    text: COLORREF,
    text2: COLORREF,
    primary: COLORREF,
    primary_down: COLORREF,
    primary_focus: COLORREF,
    soft_focus: COLORREF,
    on_primary: COLORREF,
    high_contrast: bool,
    error: COLORREF,
    track: COLORREF,
    ctrl_border: COLORREF,
}

/// Colours from the spec, or the system colours in high-contrast mode.
fn palette() -> Palette {
    let mut hc = HIGHCONTRASTW { cbSize: std::mem::size_of::<HIGHCONTRASTW>() as u32, dwFlags: 0, lpszDefaultScheme: std::ptr::null_mut() };
    let on = unsafe { SystemParametersInfoW(SPI_GETHIGHCONTRAST, hc.cbSize, &mut hc as *mut _ as *mut c_void, 0) } != 0 && (hc.dwFlags & HCF_HIGHCONTRASTON) != 0;
    if on {
        let c = |i| unsafe { GetSysColor(i) };
        let (win, txt, hi, hitxt) = (c(COLOR_WINDOW), c(COLOR_WINDOWTEXT), c(COLOR_HIGHLIGHT), c(COLOR_HIGHLIGHTTEXT));
        return Palette { surface: win, path_bg: win, line: txt, text: txt, text2: txt, primary: hi, primary_down: hi, primary_focus: hi, soft_focus: win, on_primary: hitxt, high_contrast: true, error: txt, track: win, ctrl_border: txt };
    }
    Palette {
        surface: rgb(0xFF, 0xFF, 0xFF),
        path_bg: rgb(0xF2, 0xF6, 0xF8),
        line: rgb(0xD4, 0xDF, 0xE5),
        text: rgb(0x17, 0x27, 0x34),
        text2: rgb(0x4E, 0x62, 0x70),
        primary: rgb(0x08, 0x75, 0x6C),
        primary_down: rgb(0x04, 0x47, 0x42),
        primary_focus: rgb(0x05, 0x5A, 0x53),
        soft_focus: rgb(0xE4, 0xF1, 0xEF),
        on_primary: rgb(0xFF, 0xFF, 0xFF),
        high_contrast: false,
        error: rgb(0xB4, 0x23, 0x18),
        track: rgb(0xE3, 0xEB, 0xEF),
        ctrl_border: rgb(0x7A, 0x8E, 0x9B),
    }
}

#[derive(Clone, Copy)]
struct Fonts {
    name: HFONT,
    title: HFONT,
    body: HFONT,
    bold: HFONT,
    small: HFONT,
}

#[derive(Clone, Copy, PartialEq)]
enum Screen {
    Ready,
    Installing,
    Confirm,
    Cancelling,
    Done,
    Failed,
}

#[derive(Clone, Copy, PartialEq)]
enum Step {
    Prepare,
    Copy,
    Finish,
}

/// What is on the PC already.
#[derive(Clone, Copy, PartialEq)]
enum Mode {
    Fresh,
    Update,
    Same,
    Newer,
}

struct App {
    s: Strings,
    /// started by the app's updater (/UPDATE): a small window with the hopping logo, no questions
    auto: bool,
    retries: Cell<u32>,
    installed: Option<String>,
    mode: Mode,
    hwnd: Cell<HWND>,
    dpi: Cell<u32>,
    pal: Cell<Palette>,
    fonts: Cell<Option<Fonts>>,
    icon: Cell<HICON>,
    /// the logo of the update window, at its size for this DPI
    big_icon: Cell<HICON>,
    buttons: Cell<[HWND; 4]>, // change, check, secondary, primary
    shown: Cell<[bool; 4]>,
    placed: Cell<bool>,

    path: RefCell<String>,
    desktop: Cell<bool>,
    error: RefCell<Option<String>>,
    screen: Cell<Screen>,
    step: Cell<Step>,
    frac: Cell<Option<f64>>,
    anim: Cell<u32>,
    message: RefCell<String>,
    launch_failed: Cell<bool>,
    job: RefCell<Option<Arc<Job>>>,
    copying: RefCell<Copying>,
}

thread_local! {
    static APP: Cell<Option<&'static App>> = const { Cell::new(None) };
}
fn app() -> Option<&'static App> {
    APP.with(|a| a.get())
}

impl App {
    fn sc(&self, v: i32) -> i32 {
        ((v as i64 * self.dpi.get() as i64 + 48) / 96) as i32
    }
    /// Text of the version line under the header (None on a fresh install).
    fn version_line(&self) -> Option<(String, bool)> {
        let old = self.installed.clone().unwrap_or_default();
        let new = install::version().to_string();
        let args = [("old", old), ("new", new)];
        match self.mode {
            Mode::Fresh => None,
            Mode::Update => Some((self.s.fill("versionUpdate", &args), false)),
            Mode::Same => Some((self.s.fill("versionSame", &args), false)),
            Mode::Newer => Some((self.s.fill("versionNewer", &args), true)),
        }
    }
    fn updating(&self) -> bool {
        self.mode == Mode::Update
    }
    /// Client width in 96-dpi pixels.
    fn width96(&self) -> i32 {
        if self.auto {
            380
        } else {
            560
        }
    }
    fn fonts(&self) -> Fonts {
        self.fonts.get().expect("fonts")
    }
    fn button(&self, id: i32) -> HWND {
        self.buttons.get()[(id - ID_CHANGE) as usize]
    }
}

// ---------- drawing helpers ----------

unsafe fn fill(hdc: HDC, r: &RECT, color: COLORREF) {
    let b = CreateSolidBrush(color);
    FillRect(hdc, r, b);
    DeleteObject(b);
}

unsafe fn round_rect(hdc: HDC, r: &RECT, radius: i32, fill_color: Option<COLORREF>, border: Option<(COLORREF, i32)>) {
    let brush = match fill_color {
        Some(c) => CreateSolidBrush(c),
        None => GetStockObject(NULL_BRUSH),
    };
    let pen = match border {
        Some((c, w)) => CreatePen(PS_INSIDEFRAME, w, c),
        None => GetStockObject(NULL_PEN),
    };
    let ob = SelectObject(hdc, brush);
    let op = SelectObject(hdc, pen);
    // without a pen RoundRect leaves out the right and bottom pixel
    let extra = if border.is_some() { 0 } else { 1 };
    RoundRect(hdc, r.left, r.top, r.right + extra, r.bottom + extra, radius * 2, radius * 2);
    SelectObject(hdc, ob);
    SelectObject(hdc, op);
    if fill_color.is_some() {
        DeleteObject(brush);
    }
    if border.is_some() {
        DeleteObject(pen);
    }
}

const WRAP: u32 = DT_WORDBREAK | DT_EDITCONTROL | DT_NOPREFIX;
const LINE: u32 = DT_SINGLELINE | DT_NOPREFIX | DT_END_ELLIPSIS;

/// Height (and width) the text needs inside `width`.
unsafe fn measure(hdc: HDC, font: HFONT, s: &str, width: i32, flags: u32) -> (i32, i32) {
    let w = wide(s);
    let old = SelectObject(hdc, font);
    let mut r = RECT { left: 0, top: 0, right: width.max(1), bottom: 0 };
    DrawTextW(hdc, w.as_ptr(), -1, &mut r, flags | DT_CALCRECT);
    SelectObject(hdc, old);
    (r.right - r.left, r.bottom - r.top)
}

#[allow(clippy::too_many_arguments)]
unsafe fn draw(hdc: HDC, font: HFONT, color: COLORREF, s: &str, x: i32, y: i32, width: i32, height: i32, flags: u32) {
    let w = wide(s);
    let old = SelectObject(hdc, font);
    SetTextColor(hdc, color);
    SetBkMode(hdc, TRANSPARENT as _);
    let mut r = RECT { left: x, top: y, right: x + width, bottom: y + height };
    DrawTextW(hdc, w.as_ptr(), -1, &mut r, flags);
    SelectObject(hdc, old);
}

fn window_text(h: HWND) -> String {
    let mut buf = [0u16; 256];
    let n = unsafe { GetWindowTextW(h, buf.as_mut_ptr(), buf.len() as i32) };
    String::from_utf16_lossy(&buf[..n.max(0) as usize])
}

// ---------- layout and painting (one pass does both, so they never disagree) ----------

struct Flow<'a> {
    app: &'a App,
    hdc: HDC,
    paint: bool,
    width: i32,
    used: [bool; 4],
}

impl Flow<'_> {
    fn sc(&self, v: i32) -> i32 {
        self.app.sc(v)
    }
    /// Puts a button exactly at its visual rectangle.
    fn place(&mut self, id: i32, x: i32, y: i32, w: i32, h: i32, label: Option<&str>) {
        self.used[(id - ID_CHANGE) as usize] = true;
        if self.paint {
            return;
        }
        let b = self.app.button(id);
        unsafe {
            MoveWindow(b, x, y, w, h, 1);
            if let Some(l) = label {
                if window_text(b) != l {
                    let t = wide(l);
                    SetWindowTextW(b, t.as_ptr());
                }
            }
        }
    }
    fn line_h(&self, font: HFONT) -> i32 {
        unsafe { measure(self.hdc, font, "Ag", 1000, LINE).1 }
    }
    fn text_w(&self, font: HFONT, s: &str) -> i32 {
        unsafe { measure(self.hdc, font, s, 4000, LINE).0 }
    }
    /// Wrapped text; returns its height.
    fn para(&self, font: HFONT, color: COLORREF, s: &str, x: i32, y: i32, width: i32) -> i32 {
        unsafe {
            let h = measure(self.hdc, font, s, width, WRAP).1;
            if self.paint {
                draw(self.hdc, font, color, s, x, y, width, h, WRAP);
            }
            h
        }
    }
    fn heading(&self, s: &str, y: i32) -> i32 {
        let f = self.app.fonts();
        let m = self.sc(24);
        self.para(f.title, self.app.pal.get().text, s, m, y, self.width - 2 * m)
    }
    fn path_box(&self, path: &str, x: i32, y: i32, w: i32, min_h: i32) -> i32 {
        let f = self.app.fonts();
        let pal = self.app.pal.get();
        let pad = self.sc(12);
        let th = unsafe { measure(self.hdc, f.body, path, w - 2 * pad, WRAP).1 };
        let h = min_h.max(th + 2 * self.sc(10));
        if self.paint {
            unsafe {
                round_rect(self.hdc, &RECT { left: x, top: y, right: x + w, bottom: y + h }, self.sc(6), Some(pal.path_bg), Some((pal.line, self.sc(1).max(1))));
                draw(self.hdc, f.body, pal.text, path, x + pad, y + (h - th) / 2, w - 2 * pad, th, WRAP);
            }
        }
        h
    }
    fn bar(&self, y: i32) -> i32 {
        let pal = self.app.pal.get();
        let m = self.sc(24);
        let h = self.sc(8);
        if self.paint {
            let track = RECT { left: m, top: y, right: self.width - m, bottom: y + h };
            unsafe {
                round_rect(self.hdc, &track, h / 2, Some(pal.track), (pal.track == pal.surface).then_some((pal.text, 1)));
                let w = track.right - track.left;
                let seg = match self.app.frac.get() {
                    Some(f) => (track.left, track.left + ((w as f64) * f).round() as i32),
                    None => {
                        // no measurable progress: a band sliding across
                        let band = w * 3 / 10;
                        let pos = (self.app.anim.get() % 60) as i32;
                        let start = track.left - band + (w + band) * pos / 60;
                        (start.max(track.left), (start + band).min(track.right))
                    }
                };
                if seg.1 > seg.0 {
                    round_rect(self.hdc, &RECT { left: seg.0, top: y, right: seg.1, bottom: y + h }, h / 2, Some(pal.primary), None);
                }
            }
        }
        h
    }
    /// Divider and the buttons at the bottom right. Returns the full height.
    fn footer(&mut self, mut y: i32, sec: Option<&str>, prim: Option<&str>) -> i32 {
        let f = self.app.fonts();
        let pal = self.app.pal.get();
        let m = self.sc(24);
        y += self.sc(24);
        if sec.is_none() && prim.is_none() {
            return y;
        }
        if self.paint {
            unsafe { fill(self.hdc, &RECT { left: 0, top: y, right: self.width, bottom: y + self.sc(1).max(1) }, pal.line) };
        }
        y += self.sc(16);
        let bh = self.sc(40);
        let mut x = self.width - m;
        if let Some(p) = prim {
            let pw = self.sc(112).max(self.text_w(f.bold, p) + self.sc(40));
            x -= pw;
            self.place(ID_PRIM, x, y, pw, bh, Some(p));
            x -= self.sc(8);
        }
        if let Some(s) = sec {
            let sw = self.sc(96).max(self.text_w(f.body, s) + self.sc(32));
            x -= sw;
            self.place(ID_SEC, x, y, sw, bh, Some(s));
        }
        y + bh + self.sc(16)
    }

    /// Centred wrapped text; returns its height.
    fn para_c(&self, font: HFONT, color: COLORREF, s: &str, y: i32) -> i32 {
        let m = self.sc(24);
        let width = self.width - 2 * m;
        unsafe {
            let h = measure(self.hdc, font, s, width, WRAP | DT_CENTER).1;
            if self.paint {
                draw(self.hdc, font, color, s, m, y, width, h, WRAP | DT_CENTER);
            }
            h
        }
    }

    /// The logo hopping like a pudding on an area `h` high from `y`.
    fn jelly(&self, y: i32, h: i32, size: f64, moving: bool) {
        if !self.paint {
            return;
        }
        let a = self.app;
        let pose = if moving { jelly::pose_at(anim_ms()) } else { jelly::Pose { sx: 1.0, sy: 1.0, lift: 0.0 } };
        let (logo, (l, t, r, b), d) = jelly::place(self.width as f64 / 2.0, (y + h) as f64 - size * 0.08, size, pose);
        let pal = a.pal.get();
        unsafe {
            // the shadow: the window colour made a little darker
            let ch = |v: u32| ((((v & 0xff) as f64) * (1.0 - d)).round() as u32).min(255);
            let sf = pal.surface;
            let shade = ch(sf) | (ch(sf >> 8) << 8) | (ch(sf >> 16) << 16);
            let brush = CreateSolidBrush(shade);
            let ob = SelectObject(self.hdc, brush);
            let op = SelectObject(self.hdc, GetStockObject(NULL_PEN));
            Ellipse(self.hdc, l, t, r + 1, b + 1);
            SelectObject(self.hdc, ob);
            SelectObject(self.hdc, op);
            DeleteObject(brush);
            // the big icon, stretched to the squashed size
            let icon = a.big_icon.get();
            if !icon.is_null() {
                DrawIconEx(self.hdc, logo.0, logo.1, icon, logo.2.max(1), logo.3.max(1), 0, std::ptr::null_mut(), DI_NORMAL);
            }
        }
    }

    /// The update window (started by the app): the hopping logo, what is happening, a bar.
    fn run_auto(&mut self) -> i32 {
        let a = self.app;
        let s = &a.s;
        let f = a.fonts();
        let pal = a.pal.get();
        let size = 84.0 * a.dpi.get() as f64 / 96.0;
        let mut y = self.sc(18);
        let area = (size * 1.7).round() as i32;
        let screen = a.screen.get();
        self.jelly(y, area, size, screen != Screen::Failed);
        y += area + self.sc(10);
        let old = a.installed.clone().unwrap_or_default();
        let new = install::version().to_string();
        match screen {
            Screen::Done => {
                y += self.para_c(f.title, pal.text, s.get("updated"), y) + self.sc(4);
                if a.launch_failed.get() {
                    y += self.para_c(f.small, pal.error, s.get("errLaunch"), y);
                    return self.footer(y, Some(s.get("close")), None);
                }
                y += self.para_c(f.small, pal.text2, &s.fill("autoRelaunch", &[("new", new)]), y);
                y + self.sc(26)
            }
            Screen::Failed => {
                y += self.para_c(f.title, pal.text, s.get("failed"), y) + self.sc(6);
                let msg = a.message.borrow().clone();
                y += self.para_c(f.small, pal.text2, &msg, y);
                self.footer(y, Some(s.get("close")), Some(s.get("retry")))
            }
            _ => {
                y += self.para_c(f.title, pal.text, s.get("updating"), y) + self.sc(2);
                let ver = if old.is_empty() || old == new { new.clone() } else { format!("{old}  \u{2192}  {new}") };
                y += self.para_c(f.small, pal.text2, &ver, y) + self.sc(14);
                y += self.bar(y) + self.sc(10);
                let step = s.get(match a.step.get() {
                    Step::Prepare => "stepPrepare",
                    Step::Copy => "stepCopy",
                    Step::Finish => "stepFinish",
                });
                let line = match a.frac.get() {
                    Some(fr) => format!("{step}  {}%", (fr * 100.0).floor() as u32),
                    None => step.to_string(),
                };
                y += self.para_c(f.small, pal.text2, &line, y);
                y + self.sc(26)
            }
        }
    }

    fn run(&mut self) -> i32 {
        if self.app.auto {
            return self.run_auto();
        }
        let a = self.app;
        let s = &a.s;
        let f = a.fonts();
        let pal = a.pal.get();
        let w = self.width;
        let m = self.sc(24);

        // header: icon, name, what it is
        let mut y = m;
        let isz = self.sc(40);
        let tx = m + isz + self.sc(14);
        if self.paint {
            unsafe {
                DrawIconEx(self.hdc, m, y, a.icon.get(), isz, isz, 0, std::ptr::null_mut(), DI_NORMAL);
                let nh = self.line_h(f.name);
                let th = self.line_h(f.small);
                let top = y + (isz - nh - th) / 2;
                draw(self.hdc, f.name, pal.text, s.get("app"), tx, top, w - tx - m, nh, LINE);
                draw(self.hdc, f.small, pal.text2, s.get("tagline"), tx, top + nh, w - tx - m, th, LINE);
            }
        }
        y += isz + self.sc(20);

        let path = a.path.borrow().clone();
        match a.screen.get() {
            Screen::Ready => {
                if let Some((line, warn)) = a.version_line() {
                    y += self.para(f.small, if warn { pal.error } else { pal.primary }, &line, m, y, w - 2 * m) + self.sc(14);
                }
                let lh = self.line_h(f.bold);
                if self.paint {
                    unsafe { draw(self.hdc, f.bold, pal.text, s.get("location"), m, y, w - 2 * m, lh, LINE) };
                }
                y += lh + self.sc(8);
                let bh = self.sc(40);
                let bw = self.sc(88).max(self.text_w(f.body, s.get("change")) + self.sc(32));
                let box_w = w - 2 * m - bw - self.sc(8);
                let box_h = self.path_box(&path, m, y, box_w, bh);
                self.place(ID_CHANGE, w - m - bw, y, bw, bh, Some(s.get("change")));
                y += box_h;
                let err = a.error.borrow().clone();
                if let Some(e) = err {
                    y += self.sc(8);
                    y += self.para(f.small, pal.error, &e, m, y, w - 2 * m);
                }
                y += self.sc(16);
                let need = text::size(install::required_bytes());
                let space = match install::free_bytes(Path::new(&path)) {
                    Some(free) => s.fill("spaceFree", &[("need", need), ("free", text::size(free))]),
                    None => s.fill("space", &[("need", need)]),
                };
                y += self.para(f.small, pal.text2, &space, m, y, w - 2 * m);
                y += self.sc(12);
                // box + gap + label, with spare room so rounding never cuts the label
                let cw = self.sc(18) + self.sc(10) + self.text_w(f.body, s.get("desktop")) + self.sc(8);
                let ch = self.sc(24);
                self.place(ID_CHECK, m, y, cw, ch, Some(s.get("desktop")));
                y += ch;
                self.footer(y, Some(s.get("cancel")), Some(s.get(if a.updating() { "update" } else { "install" })))
            }
            Screen::Installing | Screen::Cancelling => {
                let cancelling = a.screen.get() == Screen::Cancelling;
                y += self.heading(s.get(if cancelling { "cancelling" } else if a.updating() { "updating" } else { "installing" }), y) + self.sc(6);
                if !cancelling {
                    let step = s.get(match a.step.get() {
                        Step::Prepare => "stepPrepare",
                        Step::Copy => "stepCopy",
                        Step::Finish => "stepFinish",
                    });
                    let lh = self.line_h(f.small);
                    if self.paint {
                        unsafe {
                            draw(self.hdc, f.small, pal.text2, step, m, y, w - 2 * m - self.sc(60), lh, LINE);
                            if let Some(fr) = a.frac.get() {
                                let pct = format!("{}%", (fr * 100.0).floor() as u32);
                                draw(self.hdc, f.small, pal.text, &pct, m, y, w - 2 * m, lh, LINE | DT_RIGHT);
                            }
                        }
                    }
                    y += lh + self.sc(10);
                } else {
                    y += self.sc(4);
                }
                y += self.bar(y) + self.sc(12);
                y += self.para(f.small, pal.text2, &path, m, y, w - 2 * m);
                self.footer(y, (!cancelling).then(|| s.get("cancel")), None)
            }
            Screen::Confirm => {
                y += self.heading(s.get("cancelAsk"), y) + self.sc(8);
                y += self.para(f.body, pal.text2, s.get("cancelText"), m, y, w - 2 * m);
                self.footer(y, Some(s.get("stopInstall")), Some(s.get("keepGoing")))
            }
            Screen::Done => {
                let (title, text) = if a.updating() {
                    (s.get("updated"), s.fill("updatedText", &[("new", install::version().to_string())]))
                } else {
                    (s.get("done"), s.get("doneText").to_string())
                };
                y += self.heading(title, y) + self.sc(6);
                y += self.para(f.body, pal.text2, &text, m, y, w - 2 * m) + self.sc(10);
                y += self.path_box(&path, m, y, w - 2 * m, self.sc(40));
                if a.launch_failed.get() {
                    y += self.sc(8);
                    y += self.para(f.small, pal.error, s.get("errLaunch"), m, y, w - 2 * m);
                }
                self.footer(y, Some(s.get("close")), Some(s.get("launch")))
            }
            Screen::Failed => {
                y += self.heading(s.get("failed"), y) + self.sc(8);
                let msg = a.message.borrow().clone();
                y += self.para(f.body, pal.text, &msg, m, y, w - 2 * m);
                self.footer(y, Some(s.get("close")), Some(s.get("back")))
            }
        }
    }
}

/// Lays the window out for the current screen: places and shows the right buttons, sets the
/// window height to fit (centred the first time).
fn relayout(a: &App) {
    let hwnd = a.hwnd.get();
    unsafe {
        let hdc = GetDC(hwnd);
        let mut fl = Flow { app: a, hdc, paint: false, width: a.sc(a.width96()), used: [false; 4] };
        let content_h = fl.run();
        ReleaseDC(hwnd, hdc);

        let buttons = a.buttons.get();
        let was = a.shown.get();
        for i in 0..4 {
            if fl.used[i] != was[i] {
                ShowWindow(buttons[i], if fl.used[i] { SW_SHOWNA } else { SW_HIDE });
            }
        }
        a.shown.set(fl.used);

        let dpi = a.dpi.get();
        let style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
        let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        let mut r = RECT { left: 0, top: 0, right: a.sc(a.width96()), bottom: content_h };
        AdjustWindowRectExForDpi(&mut r, style, 0, ex, dpi);
        let (ww, wh) = (r.right - r.left, r.bottom - r.top);
        let mut cur = RECT { left: 0, top: 0, right: 0, bottom: 0 };
        GetWindowRect(hwnd, &mut cur);
        let mon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
        let mut mi: MONITORINFO = std::mem::zeroed();
        mi.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        GetMonitorInfoW(mon, &mut mi);
        let work = mi.rcWork;
        let wh = wh.min(work.bottom - work.top);
        let (x, y) = if a.placed.get() {
            // keep the top left, but stay on screen
            (cur.left, cur.top.min(work.bottom - wh).max(work.top))
        } else {
            a.placed.set(true);
            (work.left + (work.right - work.left - ww) / 2, work.top + (work.bottom - work.top - wh) / 2)
        };
        SetWindowPos(hwnd, std::ptr::null_mut(), x, y, ww, wh, SWP_NOZORDER | SWP_NOACTIVATE);
        InvalidateRect(hwnd, std::ptr::null(), 0);
        for b in buttons {
            InvalidateRect(b, std::ptr::null(), 0);
        }
    }
}

fn make_fonts(a: &App) {
    let face = wide(a.s.get("font"));
    let mk = |px: i32, weight: i32| unsafe {
        CreateFontW(-a.sc(px), 0, 0, 0, weight, 0, 0, 0, DEFAULT_CHARSET as _, OUT_DEFAULT_PRECIS as _, CLIP_DEFAULT_PRECIS as _, CLEARTYPE_QUALITY as _, (DEFAULT_PITCH as u32 | FF_SWISS as u32) as _, face.as_ptr())
    };
    let new = Fonts { name: mk(22, 600), title: mk(16, 600), body: mk(14, 400), bold: mk(14, 600), small: mk(13, 400) };
    if let Some(old) = a.fonts.replace(Some(new)) {
        unsafe {
            for f in [old.name, old.title, old.body, old.bold, old.small] {
                DeleteObject(f);
            }
        }
    }
    unsafe {
        let hinst = GetModuleHandleW(std::ptr::null());
        let sz = a.sc(40);
        let icon = LoadImageW(hinst, 1 as PCWSTR, IMAGE_ICON, sz, sz, LR_DEFAULTCOLOR);
        let old = a.icon.replace(icon);
        if !old.is_null() {
            DestroyIcon(old);
        }
        if a.auto {
            let big = a.sc(84);
            let old = a.big_icon.replace(LoadImageW(hinst, 1 as PCWSTR, IMAGE_ICON, big, big, LR_DEFAULTCOLOR));
            if !old.is_null() {
                DestroyIcon(old);
            }
        }
        // title bar and taskbar icons at this DPI
        let dpi = a.dpi.get();
        for (which, metric) in [(ICON_SMALL, SM_CXSMICON), (ICON_BIG, SM_CXICON)] {
            let px = GetSystemMetricsForDpi(metric, dpi);
            let ic = LoadImageW(hinst, 1 as PCWSTR, IMAGE_ICON, px, px, LR_DEFAULTCOLOR);
            if !ic.is_null() {
                SendMessageW(a.hwnd.get(), WM_SETICON, which as usize, ic as isize);
            }
        }
    }
}

// ---------- owner-drawn buttons ----------

/// Buttons and the check box. Keyboard focus shows as a colour change of the control itself
/// (darker teal for the main button, a teal tint and teal border for the others).
unsafe fn draw_item(a: &App, d: &DRAWITEMSTRUCT) {
    let pal = a.pal.get();
    let f = a.fonts();
    let hdc = d.hDC;
    let r = d.rcItem;
    fill(hdc, &r, pal.surface);
    let focused = d.itemState & ODS_FOCUS != 0 && d.itemState & ODS_NOFOCUSRECT == 0;
    let pressed = d.itemState & ODS_SELECTED != 0;
    let label = window_text(d.hwndItem);
    let id = d.CtlID as i32;
    let line = a.sc(1).max(1);
    if id == ID_CHECK {
        let bs = a.sc(18);
        let by = r.top + (r.bottom - r.top - bs) / 2;
        let bx = RECT { left: r.left, top: by, right: r.left + bs, bottom: by + bs };
        if a.desktop.get() {
            round_rect(hdc, &bx, a.sc(4), Some(if focused || pressed { pal.primary_focus } else { pal.primary }), None);
            let pen = CreatePen(PS_SOLID, a.sc(2).max(2), pal.on_primary);
            let old = SelectObject(hdc, pen);
            let pts = [
                POINT { x: bx.left + bs * 4 / 18, y: by + bs * 9 / 18 },
                POINT { x: bx.left + bs * 8 / 18, y: by + bs * 13 / 18 },
                POINT { x: bx.left + bs * 14 / 18, y: by + bs * 5 / 18 },
            ];
            Polyline(hdc, pts.as_ptr(), 3);
            SelectObject(hdc, old);
            DeleteObject(pen);
        } else if focused || pressed {
            round_rect(hdc, &bx, a.sc(4), Some(pal.soft_focus), Some((pal.primary, a.sc(2).max(2))));
        } else {
            round_rect(hdc, &bx, a.sc(4), Some(pal.surface), Some((pal.ctrl_border, line)));
        }
        let tx = r.left + bs + a.sc(10);
        draw(hdc, f.body, if focused { pal.primary_focus } else { pal.text }, &label, tx, r.top, r.right - tx, r.bottom - r.top, DT_SINGLELINE | DT_NOPREFIX | DT_VCENTER);
        return;
    }
    let radius = a.sc(6);
    let (bg, border, fg, font) = if id == ID_PRIM {
        let bg = if pressed { pal.primary_down } else if focused { pal.primary_focus } else { pal.primary };
        // system colours cannot be darkened, so high contrast marks focus with a frame
        let border = (focused && pal.high_contrast).then_some((pal.text, a.sc(2).max(2)));
        (bg, border, pal.on_primary, f.bold)
    } else if pressed || focused {
        (pal.soft_focus, Some((pal.primary, line)), pal.primary_focus, f.body)
    } else {
        (pal.surface, Some((pal.ctrl_border, line)), pal.text, f.body)
    };
    round_rect(hdc, &r, radius, Some(bg), border);
    draw(hdc, font, fg, &label, r.left, r.top, r.right - r.left, r.bottom - r.top, LINE | DT_CENTER | DT_VCENTER);
}

// ---------- behaviour ----------

fn focus(a: &App, id: i32) {
    unsafe {
        SetFocus(a.button(id));
    }
}

fn go(a: &App, screen: Screen) {
    a.screen.set(screen);
    let busy = matches!(screen, Screen::Installing | Screen::Confirm | Screen::Cancelling) || (a.auto && screen == Screen::Done);
    unsafe {
        if busy {
            // the hopping logo wants smooth frames
            SetTimer(a.hwnd.get(), TIMER_ID, if a.auto { 16 } else { 40 }, None);
        } else {
            KillTimer(a.hwnd.get(), TIMER_ID);
        }
    }
    relayout(a);
    // keyboard focus on the main action of the new screen
    let shown = a.shown.get();
    if shown[3] {
        focus(a, ID_PRIM);
    } else if shown[2] {
        focus(a, ID_SEC);
    } else {
        unsafe { SetFocus(a.hwnd.get()) };
    }
}

fn problem_text(s: &Strings, p: Problem) -> String {
    match p {
        Problem::Path => s.get("errPath").into(),
        Problem::Drive => s.get("errDrive").into(),
        Problem::Space { need, free } => s.fill("errSpace", &[("need", text::size(need)), ("free", text::size(free))]),
        Problem::Write => s.get("errWrite").into(),
        Problem::Running => s.get("errRunning").into(),
    }
}

fn start_install(a: &App) {
    if a.mode == Mode::Newer && !a.auto {
        *a.error.borrow_mut() = Some(a.s.get("errNewer").into());
        relayout(a);
        return;
    }
    let path = a.path.borrow().trim().to_string();
    match install::check(&path) {
        // the app has just started this and is closing: wait for it (up to 15 seconds)
        Err(Problem::Running) if a.auto && a.retries.get() < 60 => {
            a.retries.set(a.retries.get() + 1);
            if a.screen.get() != Screen::Installing {
                a.step.set(Step::Prepare);
                a.frac.set(None);
                go(a, Screen::Installing);
            }
            unsafe { SetTimer(a.hwnd.get(), TIMER_RETRY, 250, None) };
        }
        Err(p) if a.auto => {
            *a.message.borrow_mut() = problem_text(&a.s, p);
            go(a, Screen::Failed);
        }
        Err(p) => {
            *a.error.borrow_mut() = Some(problem_text(&a.s, p));
            relayout(a);
            focus(a, ID_CHANGE);
        }
        Ok(made_dir) => {
            *a.error.borrow_mut() = None;
            let job = Job::new(PathBuf::from(&path), made_dir);
            *a.job.borrow_mut() = Some(job.clone());
            *a.copying.borrow_mut() = Copying::new();
            a.step.set(Step::Prepare);
            a.frac.set(None);
            install::start(a.hwnd.get() as usize, job, a.desktop.get(), a.auto);
            go(a, Screen::Installing);
        }
    }
}

fn change_folder(a: &App) {
    let cur = a.path.borrow().clone();
    let start = install::existing_ancestor(Path::new(&cur));
    if let Some(chosen) = picker::pick_folder(a.hwnd.get(), start.as_deref(), a.s.get("pickTitle")) {
        // like most installers: picking C:\Tools installs into C:\Tools\bbpaint
        let p = Path::new(&chosen);
        let named = p.file_name().map(|n| n.to_string_lossy().eq_ignore_ascii_case("bbpaint")).unwrap_or(false);
        let dir = if named { chosen.clone() } else { p.join("bbpaint").to_string_lossy().into_owned() };
        *a.path.borrow_mut() = dir;
        *a.error.borrow_mut() = None;
        relayout(a);
    }
    focus(a, ID_CHANGE);
}

fn finished(a: &App, code: i32) {
    *a.job.borrow_mut() = None;
    if code == 0 {
        a.launch_failed.set(false);
        go(a, Screen::Done);
        if a.auto {
            // a moment to see it finished, then the app again
            unsafe { SetTimer(a.hwnd.get(), TIMER_LAUNCH, 1100, None) };
        }
        return;
    }
    let s = &a.s;
    let msg = match code {
        install::CODE_EXTRACT => s.get("errExtract").to_string(),
        install::CODE_START => s.get("errStart").to_string(),
        _ if install::installed_version().is_some_and(|v| install::newer(&v, install::version())) => s.get("errNewer").to_string(),
        _ => s.fill("errExit", &[("code", code.to_string())]),
    };
    *a.message.borrow_mut() = msg;
    go(a, Screen::Failed);
}

fn tick(a: &App) {
    a.anim.set(a.anim.get().wrapping_add(1));
    if matches!(a.screen.get(), Screen::Installing | Screen::Confirm) {
        if let Some(job) = a.job.borrow().clone() {
            if !job.extracted.load(std::sync::atomic::Ordering::SeqCst) {
                a.step.set(Step::Prepare);
                a.frac.set(None);
            } else {
                match a.copying.borrow_mut().fraction(&job.dir) {
                    Some(f) if f < 1.0 => {
                        a.step.set(Step::Copy);
                        a.frac.set(Some(0.05 + 0.9 * f));
                    }
                    Some(_) => {
                        a.step.set(Step::Finish);
                        a.frac.set(Some(0.97));
                    }
                    None => {
                        a.step.set(Step::Copy);
                        a.frac.set(None);
                    }
                }
            }
        }
    }
    unsafe { InvalidateRect(a.hwnd.get(), std::ptr::null(), 0) };
}

fn command(a: &App, id: i32) {
    match (id, a.screen.get()) {
        (ID_CHANGE, Screen::Ready) => change_folder(a),
        (ID_CHECK, Screen::Ready) => {
            a.desktop.set(!a.desktop.get());
            unsafe { InvalidateRect(a.button(ID_CHECK), std::ptr::null(), 0) };
        }
        (ID_PRIM, Screen::Ready) => start_install(a),
        (ID_SEC, Screen::Ready) | (ID_SEC, Screen::Done) | (ID_SEC, Screen::Failed) => unsafe {
            DestroyWindow(a.hwnd.get());
        },
        (ID_SEC, Screen::Installing) => go(a, Screen::Confirm),
        (ID_PRIM, Screen::Confirm) => go(a, Screen::Installing),
        (ID_SEC, Screen::Confirm) => {
            if let Some(job) = a.job.borrow().clone() {
                job.cancel();
            }
            go(a, Screen::Cancelling);
        }
        (ID_PRIM, Screen::Done) => {
            let dir = PathBuf::from(a.path.borrow().trim());
            if install::launch(&dir) {
                unsafe { DestroyWindow(a.hwnd.get()) };
            } else {
                a.launch_failed.set(true);
                relayout(a);
            }
        }
        (ID_PRIM, Screen::Failed) if a.auto => {
            a.retries.set(0);
            start_install(a);
        }
        (ID_PRIM, Screen::Failed) => go(a, Screen::Ready),
        _ => {}
    }
}

/// Esc or the window's close button.
fn close_request(a: &App) {
    // an update is not stopped halfway: the old copy is already gone
    if a.auto && matches!(a.screen.get(), Screen::Installing | Screen::Confirm | Screen::Cancelling) {
        return;
    }
    // finished: Esc starts the app at once instead of waiting
    if a.auto && a.screen.get() == Screen::Done && !a.launch_failed.get() {
        unsafe { PostMessageW(a.hwnd.get(), WM_TIMER, TIMER_LAUNCH, 0) };
        return;
    }
    match a.screen.get() {
        Screen::Ready | Screen::Done | Screen::Failed => unsafe {
            DestroyWindow(a.hwnd.get());
        },
        Screen::Installing => go(a, Screen::Confirm),
        Screen::Confirm => go(a, Screen::Installing),
        Screen::Cancelling => {}
    }
}

unsafe extern "system" fn wndproc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    let Some(a) = app() else { return DefWindowProcW(hwnd, msg, wp, lp) };
    if a.hwnd.get() != hwnd {
        return DefWindowProcW(hwnd, msg, wp, lp);
    }
    match msg {
        WM_ERASEBKGND => 1,
        WM_PAINT => {
            let mut ps: PAINTSTRUCT = std::mem::zeroed();
            let hdc = BeginPaint(hwnd, &mut ps);
            let mut rc = RECT { left: 0, top: 0, right: 0, bottom: 0 };
            GetClientRect(hwnd, &mut rc);
            let mem = CreateCompatibleDC(hdc);
            let bmp = CreateCompatibleBitmap(hdc, rc.right.max(1), rc.bottom.max(1));
            let old = SelectObject(mem, bmp);
            fill(mem, &rc, a.pal.get().surface);
            let mut fl = Flow { app: a, hdc: mem, paint: true, width: rc.right, used: [false; 4] };
            fl.run();
            BitBlt(hdc, 0, 0, rc.right, rc.bottom, mem, 0, 0, SRCCOPY);
            SelectObject(mem, old);
            DeleteObject(bmp);
            DeleteDC(mem);
            EndPaint(hwnd, &ps);
            0
        }
        WM_DRAWITEM => {
            draw_item(a, &*(lp as *const DRAWITEMSTRUCT));
            1
        }
        WM_COMMAND => {
            let id = (wp & 0xffff) as i32;
            match id {
                x if x == IDOK => {
                    // Enter: the focused button, or the main action
                    let f = GetFocus();
                    let hit = (ID_CHANGE..=ID_PRIM).find(|&i| a.button(i) == f && a.shown.get()[(i - ID_CHANGE) as usize]);
                    command(a, hit.unwrap_or(ID_PRIM));
                }
                x if x == IDCANCEL => close_request(a),
                _ => command(a, id),
            }
            0
        }
        WM_TIMER => {
            match wp {
                TIMER_RETRY => {
                    KillTimer(hwnd, TIMER_RETRY);
                    start_install(a);
                }
                TIMER_LAUNCH => {
                    KillTimer(hwnd, TIMER_LAUNCH);
                    let dir = PathBuf::from(a.path.borrow().trim());
                    if install::launch(&dir) {
                        DestroyWindow(hwnd);
                    } else {
                        a.launch_failed.set(true);
                        relayout(a);
                    }
                }
                _ => tick(a),
            }
            0
        }
        install::MSG_DONE => {
            finished(a, wp as isize as i32);
            0
        }
        install::MSG_CANCELLED => {
            *a.job.borrow_mut() = None;
            go(a, Screen::Ready);
            0
        }
        WM_CLOSE => {
            close_request(a);
            0
        }
        WM_DPICHANGED => {
            a.dpi.set((wp & 0xffff) as u32);
            make_fonts(a);
            let r = &*(lp as *const RECT);
            SetWindowPos(hwnd, std::ptr::null_mut(), r.left, r.top, r.right - r.left, r.bottom - r.top, SWP_NOZORDER | SWP_NOACTIVATE);
            relayout(a);
            0
        }
        WM_SETTINGCHANGE | WM_SYSCOLORCHANGE | WM_THEMECHANGED => {
            a.pal.set(palette());
            RedrawWindow(hwnd, std::ptr::null(), std::ptr::null_mut(), RDW_INVALIDATE | RDW_ALLCHILDREN);
            DefWindowProcW(hwnd, msg, wp, lp)
        }
        WM_DESTROY => {
            PostQuitMessage(0);
            0
        }
        _ => DefWindowProcW(hwnd, msg, wp, lp),
    }
}

fn main() {
    unsafe {
        CoInitializeEx(std::ptr::null(), COINIT_APARTMENTTHREADED as _);
        let hinst = GetModuleHandleW(std::ptr::null());
        let class = wide("BbpaintSetup");
        let wc = WNDCLASSEXW {
            cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
            style: CS_HREDRAW | CS_VREDRAW,
            lpfnWndProc: Some(wndproc),
            cbClsExtra: 0,
            cbWndExtra: 0,
            hInstance: hinst,
            hIcon: LoadIconW(hinst, 1 as PCWSTR),
            hCursor: LoadCursorW(std::ptr::null_mut(), IDC_ARROW),
            hbrBackground: std::ptr::null_mut(),
            lpszMenuName: std::ptr::null(),
            lpszClassName: class.as_ptr(),
            hIconSm: std::ptr::null_mut(),
        };
        RegisterClassExW(&wc);

        let auto = std::env::args().any(|x| x.eq_ignore_ascii_case("/UPDATE"));
        let installed = install::installed_version();
        let mode = match installed.as_deref() {
            _ if auto => Mode::Update,
            None => Mode::Fresh,
            Some(v) if install::newer(install::version(), v) => Mode::Update,
            Some(v) if install::newer(v, install::version()) => Mode::Newer,
            Some(_) => Mode::Same,
        };
        let a: &'static App = Box::leak(Box::new(App {
            s: Strings::for_user(),
            auto,
            retries: Cell::new(0),
            installed,
            mode,
            hwnd: Cell::new(std::ptr::null_mut()),
            dpi: Cell::new(96),
            pal: Cell::new(palette()),
            fonts: Cell::new(None),
            icon: Cell::new(std::ptr::null_mut()),
            big_icon: Cell::new(std::ptr::null_mut()),
            buttons: Cell::new([std::ptr::null_mut(); 4]),
            shown: Cell::new([false; 4]),
            placed: Cell::new(false),
            path: RefCell::new(install::default_dir()),
            desktop: Cell::new(false),
            error: RefCell::new(None),
            screen: Cell::new(Screen::Ready),
            step: Cell::new(Step::Prepare),
            frac: Cell::new(None),
            anim: Cell::new(0),
            message: RefCell::new(String::new()),
            launch_failed: Cell::new(false),
            job: RefCell::new(None),
            copying: RefCell::new(Copying::new()),
        }));

        // open on the monitor with the mouse so the first DPI is the right one
        let mut pt = POINT { x: 0, y: 0 };
        GetCursorPos(&mut pt);
        let mon = MonitorFromPoint(pt, MONITOR_DEFAULTTOPRIMARY);
        let mut mi: MONITORINFO = std::mem::zeroed();
        mi.cbSize = std::mem::size_of::<MONITORINFO>() as u32;
        GetMonitorInfoW(mon, &mut mi);

        let title = wide(a.s.get(if mode == Mode::Update { "titleUpdate" } else { "title" }));
        // the update window has no title bar: a small card, like the app's download screen
        let style = if auto { WS_POPUP | WS_BORDER | WS_CLIPCHILDREN } else { WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX | WS_CLIPCHILDREN };
        let hwnd = CreateWindowExW(
            WS_EX_CONTROLPARENT | if auto { WS_EX_APPWINDOW } else { 0 },
            class.as_ptr(),
            title.as_ptr(),
            style,
            mi.rcWork.left + 40,
            mi.rcWork.top + 40,
            600,
            400,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            hinst,
            std::ptr::null(),
        );
        if hwnd.is_null() {
            return;
        }
        a.hwnd.set(hwnd);
        a.dpi.set(GetDpiForWindow(hwnd).max(96));
        APP.with(|c| c.set(Some(a)));

        // tab order = creation order = order on screen
        let btn = wide("BUTTON");
        let mut hs = [std::ptr::null_mut(); 4];
        for (i, id) in [ID_CHANGE, ID_CHECK, ID_SEC, ID_PRIM].into_iter().enumerate() {
            hs[i] = CreateWindowExW(0, btn.as_ptr(), std::ptr::null(), WS_CHILD | WS_TABSTOP | BS_OWNERDRAW as u32, 0, 0, 10, 10, hwnd, id as usize as HMENU, hinst, std::ptr::null());
        }
        a.buttons.set(hs);
        make_fonts(a);
        relayout(a);
        if auto {
            // rounded corners on Windows 11 (ignored elsewhere)
            let round: u32 = 2; // DWMWCP_ROUND
            DwmSetWindowAttribute(hwnd, 33, &round as *const u32 as *const c_void, 4);
            anim_ms();
        }
        ShowWindow(hwnd, SW_SHOW);
        UpdateWindow(hwnd);
        if auto {
            start_install(a);
        } else {
            focus(a, ID_PRIM);
        }

        let mut msg: MSG = std::mem::zeroed();
        while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
            if IsDialogMessageW(hwnd, &msg) == 0 {
                TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
        // a still-running install is stopped with the window
        if let Some(job) = a.job.borrow().clone() {
            job.cancel();
        }
    }
}
