// Checking the chosen folder, and running the NSIS package silently in the background.
use std::ffi::c_void;
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use windows_sys::Win32::Foundation::HWND;
use windows_sys::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ};
use windows_sys::Win32::UI::WindowsAndMessaging::{PostMessageW, WM_APP};

use crate::wide;

/// The NSIS package built by `tauri build`, put in by build.rs.
static PAYLOAD: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/payload.bin"));

pub const APP_EXE: &str = "bbpaint.exe";
const UNINSTALL_KEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\bbpaint";

/// Messages from the install thread to the window.
pub const MSG_DONE: u32 = WM_APP + 1; // wparam = exit code as i32
pub const MSG_CANCELLED: u32 = WM_APP + 2;

/// Special results besides the NSIS exit code.
pub const CODE_EXTRACT: i32 = -1;
pub const CODE_START: i32 = -2;

pub fn version() -> &'static str {
    option_env!("BB_VERSION").unwrap_or("0.1.0")
}

/// Size of the installed program (app exe plus uninstaller and room for shortcuts).
pub fn app_bytes() -> u64 {
    option_env!("BB_APP_BYTES").and_then(|s| s.trim().parse().ok()).unwrap_or(PAYLOAD.len() as u64 * 3)
}
pub fn required_bytes() -> u64 {
    app_bytes() + 2 * 1024 * 1024
}

fn reg_string(name: &str) -> Option<String> {
    let key = wide(UNINSTALL_KEY);
    let value = wide(name);
    let mut buf = vec![0u16; 1024];
    let mut size = (buf.len() * 2) as u32;
    let r = unsafe {
        RegGetValueW(HKEY_CURRENT_USER, key.as_ptr(), value.as_ptr(), RRF_RT_REG_SZ, std::ptr::null_mut(), buf.as_mut_ptr() as *mut c_void, &mut size)
    };
    if r != 0 {
        return None;
    }
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    let s = String::from_utf16_lossy(&buf[..len]);
    let s = s.trim().trim_matches('"').to_string();
    (!s.is_empty()).then_some(s)
}

/// Where bbpaint is already installed, or the per-user default.
pub fn default_dir() -> String {
    if let Some(dir) = reg_string("InstallLocation") {
        return dir;
    }
    match std::env::var("LOCALAPPDATA") {
        Ok(base) => format!("{}\\bbpaint", base.trim_end_matches('\\')),
        Err(_) => "C:\\bbpaint".into(),
    }
}

/// Version of the copy that is installed now, if any.
pub fn installed_version() -> Option<String> {
    reg_string("DisplayVersion")
}

/// true when `a` is a newer x.y.z version than `b`.
pub fn newer(a: &str, b: &str) -> bool {
    let p = |s: &str| s.split('.').map(|x| x.trim().parse::<u64>().unwrap_or(0)).collect::<Vec<_>>();
    p(a) > p(b)
}

/// The deepest folder of `dir` that exists (to ask for free space, or to open the folder picker in).
pub fn existing_ancestor(dir: &Path) -> Option<PathBuf> {
    let mut p = Some(dir);
    while let Some(d) = p {
        if d.is_dir() {
            return Some(d.to_path_buf());
        }
        p = d.parent();
    }
    None
}

pub fn free_bytes(dir: &Path) -> Option<u64> {
    let base = existing_ancestor(dir)?;
    let w = wide(&base.to_string_lossy());
    let mut free = 0u64;
    let ok = unsafe { GetDiskFreeSpaceExW(w.as_ptr(), &mut free, std::ptr::null_mut(), std::ptr::null_mut()) };
    (ok != 0).then_some(free)
}

/// True for an absolute path like C:\folder or \\server\share\folder.
pub fn looks_absolute(s: &str) -> bool {
    let b = s.as_bytes();
    (b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && (b[2] == b'\\' || b[2] == b'/')) || s.starts_with("\\\\")
}

pub enum Problem {
    Path,
    Drive,
    Space { need: u64, free: u64 },
    Write,
    Running,
}

/// Checks the folder before installing. Returns whether the folder was made here (so a cancelled
/// install can remove it again).
pub fn check(dir: &str) -> Result<bool, Problem> {
    let dir = dir.trim();
    if !looks_absolute(dir) || dir.contains(['*', '?', '"', '<', '>', '|']) || dir[2..].contains(':') {
        return Err(Problem::Path);
    }
    let path = Path::new(dir);
    if existing_ancestor(path).is_none() {
        return Err(Problem::Drive);
    }
    if let Some(free) = free_bytes(path) {
        let need = required_bytes();
        if free < need {
            return Err(Problem::Space { need, free });
        }
    }
    let existed = path.is_dir();
    if !existed && fs::create_dir_all(path).is_err() {
        return Err(Problem::Write);
    }
    let probe = path.join(".bbpaint-setup-test");
    let writable = fs::File::create(&probe).and_then(|mut f| f.write_all(b"ok")).is_ok();
    let _ = fs::remove_file(&probe);
    if !writable {
        if !existed {
            let _ = fs::remove_dir(path);
        }
        return Err(Problem::Write);
    }
    // a running program keeps its exe locked against writing
    let exe = path.join(APP_EXE);
    if exe.is_file() {
        if let Err(e) = fs::OpenOptions::new().write(true).open(&exe) {
            if e.raw_os_error() == Some(32) {
                return Err(Problem::Running);
            }
            if e.kind() == ErrorKind::PermissionDenied {
                return Err(Problem::Write);
            }
        }
    }
    Ok(!existed)
}

/// One running installation, shared by the window and the install thread.
pub struct Job {
    pub dir: PathBuf,
    pub made_dir: bool,
    child: Mutex<Option<Child>>,
    cancel: AtomicBool,
    pub extracted: AtomicBool,
}

impl Job {
    pub fn new(dir: PathBuf, made_dir: bool) -> Arc<Job> {
        Arc::new(Job { dir, made_dir, child: Mutex::new(None), cancel: AtomicBool::new(false), extracted: AtomicBool::new(false) })
    }

    /// Stops the installer; the install thread then removes what it copied.
    pub fn cancel(&self) {
        self.cancel.store(true, Ordering::SeqCst);
        if let Some(c) = self.child.lock().unwrap().as_mut() {
            let _ = c.kill();
        }
    }
}

fn post(hwnd: usize, msg: u32, wparam: usize) {
    unsafe {
        PostMessageW(hwnd as HWND, msg, wparam, 0);
    }
}

/// Runs the NSIS package silently: `/S` quiet, `/NS` no desktop shortcut, `/D=` folder (must be last).
/// `update`: started by the app, `/UPDATE` keeps the shortcuts as they are.
pub fn start(hwnd: usize, job: Arc<Job>, desktop: bool, update: bool) {
    thread::spawn(move || {
        let code = run(&job, desktop, update);
        if job.cancel.load(Ordering::SeqCst) {
            clean_up(&job);
            post(hwnd, MSG_CANCELLED, 0);
        } else {
            post(hwnd, MSG_DONE, code as isize as usize);
        }
    });
}

fn run(job: &Job, desktop: bool, update: bool) -> i32 {
    let tmp = std::env::temp_dir().join(format!("bbpaint-setup-{}", std::process::id()));
    let exe = tmp.join("bbpaint-package.exe");
    if fs::create_dir_all(&tmp).and_then(|_| fs::write(&exe, PAYLOAD)).is_err() {
        let _ = fs::remove_dir_all(&tmp);
        return CODE_EXTRACT;
    }
    job.extracted.store(true, Ordering::SeqCst);
    if job.cancel.load(Ordering::SeqCst) {
        let _ = fs::remove_dir_all(&tmp);
        return 0;
    }
    let mut cmd = Command::new(&exe);
    cmd.arg("/S");
    if update {
        cmd.arg("/UPDATE");
    } else if !desktop {
        cmd.arg("/NS");
    }
    raw_arg(&mut cmd, format!("/D={}", job.dir.to_string_lossy()));
    let code = match cmd.spawn() {
        Ok(child) => {
            *job.child.lock().unwrap() = Some(child);
            loop {
                let status = job.child.lock().unwrap().as_mut().map(|c| c.try_wait());
                match status {
                    Some(Ok(Some(s))) => break s.code().unwrap_or(1),
                    Some(Ok(None)) => thread::sleep(Duration::from_millis(120)),
                    _ => break 1,
                }
            }
        }
        Err(_) => CODE_START,
    };
    *job.child.lock().unwrap() = None;
    let _ = fs::remove_dir_all(&tmp);
    code
}

/// NSIS reads `/D=` and `_?=` up to the end of the command line and does not accept quotes, so
/// these go in exactly as written (a folder with spaces still works).
fn raw_arg(cmd: &mut Command, arg: String) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.raw_arg(arg);
    }
    #[cfg(not(windows))]
    cmd.arg(arg);
}

/// After a cancel: uninstall what was registered and remove a folder this setup made.
fn clean_up(job: &Job) {
    if !job.made_dir {
        return;
    }
    let un = job.dir.join("uninstall.exe");
    if un.is_file() {
        // `_?=` keeps the uninstaller in place so we can wait for it
        let mut cmd = Command::new(&un);
        cmd.arg("/S");
        raw_arg(&mut cmd, format!("_?={}", job.dir.to_string_lossy()));
        let _ = cmd.status();
    }
    let _ = fs::remove_dir_all(&job.dir);
}

/// Progress of copying: how much of the app exe is written (only once it was seen growing, so an
/// older copy from a previous install does not count as done).
pub struct Copying {
    seen_growing: bool,
}

impl Copying {
    pub fn new() -> Copying {
        Copying { seen_growing: false }
    }
    /// 0.0 to 1.0, or None while it cannot be measured.
    pub fn fraction(&mut self, dir: &Path) -> Option<f64> {
        let total = app_bytes();
        if total == 0 {
            return None;
        }
        let len = fs::metadata(dir.join(APP_EXE)).ok()?.len();
        if len < total {
            self.seen_growing = true;
        }
        self.seen_growing.then(|| (len as f64 / total as f64).min(1.0))
    }
}

pub fn launch(dir: &Path) -> bool {
    Command::new(dir.join(APP_EXE)).current_dir(dir).spawn().is_ok()
}
