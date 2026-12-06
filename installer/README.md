# bbpaint setup

`bbpaint-setup.exe` is what people download. It is a small native window (white, app icon,
install folder, space needed, desktop shortcut option, Install) drawn with GDI, following
the BBPAINT installer spec. The real work is done by the NSIS package that `tauri build` makes,
which is embedded in this exe and run silently:

- `/S` silent, `/NS` no desktop shortcut, `/D=<folder>` install folder (unquoted, last)
- cancelling stops the package, runs `uninstall.exe /S _?=<folder>` and removes a folder
  this setup made

Screens: ready, installing (real progress from the size of the app exe being written),
cancel question, cancelling, done (open BBPAINT), failed. Folder problems (bad path, no
write permission, not enough space, BBPAINT still running) are shown under the path and
keep every choice.

Build (CI does this after `tauri build`):

```
BB_PAYLOAD=<nsis setup exe> BB_APP_BYTES=<size of bbpaint.exe> BB_VERSION=0.1.0 \
  cargo build --release --manifest-path installer/Cargo.toml
```

Without `BB_PAYLOAD` the payload is empty, which is enough for `cargo check`.
Text lives in `strings/*.txt`; `BB_SETUP_LANG=ko|en|ja` forces a language for testing.
