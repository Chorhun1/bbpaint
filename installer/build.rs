// Puts the icon, manifest and version info into the exe, and the NSIS package (built before this,
// passed in BB_PAYLOAD) next to the code. Without BB_PAYLOAD the payload is empty (checks only).
use std::{env, fs, path::PathBuf};

fn main() {
    let out = PathBuf::from(env::var("OUT_DIR").unwrap());
    let here = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    println!("cargo:rerun-if-env-changed=BB_PAYLOAD");
    println!("cargo:rerun-if-env-changed=BB_APP_BYTES");
    println!("cargo:rerun-if-env-changed=BB_VERSION");
    println!("cargo:rerun-if-changed=setup.manifest");
    println!("cargo:rerun-if-changed=strings");

    let payload = out.join("payload.bin");
    match env::var("BB_PAYLOAD") {
        Ok(p) if !p.is_empty() => {
            println!("cargo:rerun-if-changed={p}");
            fs::copy(&p, &payload).expect("copy BB_PAYLOAD");
        }
        _ => fs::write(&payload, b"").unwrap(),
    }

    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    let esc = |p: PathBuf| p.to_string_lossy().replace('\\', "\\\\");
    let icon = esc(here.join("..").join("src-tauri").join("icons").join("icon.ico"));
    let manifest = esc(here.join("setup.manifest"));
    let version = env::var("BB_VERSION").unwrap_or_else(|_| "0.1.0".into());
    let mut nums: Vec<u32> = version.split('.').filter_map(|x| x.parse().ok()).collect();
    nums.resize(4, 0);
    let rc = format!(
        r#"#include <winver.h>
1 ICON "{icon}"
1 24 "{manifest}"
VS_VERSION_INFO VERSIONINFO
FILEVERSION {a},{b},{c},{d}
PRODUCTVERSION {a},{b},{c},{d}
FILEOS VOS_NT_WINDOWS32
FILETYPE VFT_APP
BEGIN
  BLOCK "StringFileInfo"
  BEGIN
    BLOCK "040904B0"
    BEGIN
      VALUE "CompanyName", "Chorhun"
      VALUE "FileDescription", "BBPAINT Setup"
      VALUE "FileVersion", "{version}"
      VALUE "ProductName", "BBPAINT"
      VALUE "ProductVersion", "{version}"
      VALUE "OriginalFilename", "bbpaint-setup.exe"
    END
  END
  BLOCK "VarFileInfo"
  BEGIN
    VALUE "Translation", 0x0409, 1200
  END
END
"#,
        a = nums[0], b = nums[1], c = nums[2], d = nums[3]
    );
    let rc_path = out.join("setup.rc");
    fs::write(&rc_path, rc).unwrap();
    embed_resource::compile(&rc_path, embed_resource::NONE).manifest_required().unwrap();
}
