fn main() {
    // Android 15+ 16 KB 頁面對齊（Google Play 強制規定）
    // 使用 cargo:rustc-cdylib-link-arg 確保不被 Tauri CLI 設定之 RUSTFLAGS 覆蓋
    let target_os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    let target_arch = std::env::var("CARGO_CFG_TARGET_ARCH").unwrap_or_default();
    if target_os == "android" && (target_arch == "aarch64" || target_arch == "x86_64") {
        println!("cargo:rustc-cdylib-link-arg=-Wl,-z,max-page-size=16384");
        println!("cargo:rustc-cdylib-link-arg=-Wl,-z,common-page-size=16384");
    }

    // 執行 Tauri 建置腳本
    tauri_build::build();
}
