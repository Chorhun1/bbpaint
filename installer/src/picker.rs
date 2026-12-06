// Folder picker: the standard Windows "choose folder" dialog (IFileOpenDialog with FOS_PICKFOLDERS).
// windows-sys has no COM wrappers, so the few methods needed are called through the vtable.
use std::ffi::c_void;
use std::path::Path;

use windows_sys::core::{GUID, HRESULT, PCWSTR, PWSTR};
use windows_sys::Win32::Foundation::HWND;
use windows_sys::Win32::System::Com::{CoCreateInstance, CoTaskMemFree, CLSCTX_INPROC_SERVER};
use windows_sys::Win32::UI::Shell::SHCreateItemFromParsingName;

use crate::wide;

const CLSID_FILE_OPEN_DIALOG: GUID = GUID::from_u128(0xdc1c5a9c_e88a_4dde_a5a1_60f82a20aef7);
const IID_IFILE_OPEN_DIALOG: GUID = GUID::from_u128(0xd57c7288_d4ad_4768_be02_9d969532d960);
const IID_ISHELL_ITEM: GUID = GUID::from_u128(0x43826d1e_e718_42ee_bc55_a1e261c37bfe);
const FOS_PICKFOLDERS: u32 = 0x20;
const FOS_FORCEFILESYSTEM: u32 = 0x40;
const FOS_PATHMUSTEXIST: u32 = 0x800;
const SIGDN_FILESYSPATH: u32 = 0x8005_8000;

// vtable slots (IUnknown 0-2, IModalWindow::Show 3, then IFileDialog in declaration order)
const RELEASE: usize = 2;
const SHOW: usize = 3;
const SET_OPTIONS: usize = 9;
const GET_OPTIONS: usize = 10;
const SET_FOLDER: usize = 12;
const SET_TITLE: usize = 17;
const GET_RESULT: usize = 20;
const ITEM_GET_DISPLAY_NAME: usize = 5;

unsafe fn slot(obj: *mut c_void, i: usize) -> usize {
    let vtbl = *(obj as *const *const usize);
    *vtbl.add(i)
}
unsafe fn release(obj: *mut c_void) {
    if !obj.is_null() {
        let f: unsafe extern "system" fn(*mut c_void) -> u32 = std::mem::transmute(slot(obj, RELEASE));
        f(obj);
    }
}

/// Shows the dialog starting at `start`; returns the chosen folder, or None when cancelled.
pub fn pick_folder(owner: HWND, start: Option<&Path>, title: &str) -> Option<String> {
    unsafe {
        let mut dlg: *mut c_void = std::ptr::null_mut();
        let hr = CoCreateInstance(&CLSID_FILE_OPEN_DIALOG, std::ptr::null_mut(), CLSCTX_INPROC_SERVER, &IID_IFILE_OPEN_DIALOG, &mut dlg);
        if hr < 0 || dlg.is_null() {
            return None;
        }
        let get_options: unsafe extern "system" fn(*mut c_void, *mut u32) -> HRESULT = std::mem::transmute(slot(dlg, GET_OPTIONS));
        let set_options: unsafe extern "system" fn(*mut c_void, u32) -> HRESULT = std::mem::transmute(slot(dlg, SET_OPTIONS));
        let mut opts = 0u32;
        get_options(dlg, &mut opts);
        set_options(dlg, opts | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST);

        let t = wide(title);
        let set_title: unsafe extern "system" fn(*mut c_void, PCWSTR) -> HRESULT = std::mem::transmute(slot(dlg, SET_TITLE));
        set_title(dlg, t.as_ptr());

        if let Some(start) = start {
            let p = wide(&start.to_string_lossy());
            let mut item: *mut c_void = std::ptr::null_mut();
            if SHCreateItemFromParsingName(p.as_ptr(), std::ptr::null_mut(), &IID_ISHELL_ITEM, &mut item) >= 0 && !item.is_null() {
                let set_folder: unsafe extern "system" fn(*mut c_void, *mut c_void) -> HRESULT = std::mem::transmute(slot(dlg, SET_FOLDER));
                set_folder(dlg, item);
                release(item);
            }
        }

        let show: unsafe extern "system" fn(*mut c_void, HWND) -> HRESULT = std::mem::transmute(slot(dlg, SHOW));
        let mut out = None;
        if show(dlg, owner) >= 0 {
            let get_result: unsafe extern "system" fn(*mut c_void, *mut *mut c_void) -> HRESULT = std::mem::transmute(slot(dlg, GET_RESULT));
            let mut item: *mut c_void = std::ptr::null_mut();
            if get_result(dlg, &mut item) >= 0 && !item.is_null() {
                let get_name: unsafe extern "system" fn(*mut c_void, u32, *mut PWSTR) -> HRESULT = std::mem::transmute(slot(item, ITEM_GET_DISPLAY_NAME));
                let mut name: PWSTR = std::ptr::null_mut();
                if get_name(item, SIGDN_FILESYSPATH, &mut name) >= 0 && !name.is_null() {
                    let mut len = 0;
                    while *name.add(len) != 0 {
                        len += 1;
                    }
                    out = Some(String::from_utf16_lossy(std::slice::from_raw_parts(name, len)));
                    CoTaskMemFree(name as *const c_void);
                }
                release(item);
            }
        }
        release(dlg);
        out
    }
}
