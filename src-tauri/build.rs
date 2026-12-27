fn main() {
    println!("cargo:rerun-if-env-changed=TEC_PRODUCTION_URL");
    println!("cargo:rerun-if-env-changed=TEC_UPDATE_PUBLIC");
    println!("cargo:rerun-if-changed=../infrastructure/local/public.txt");
    let key = if let Ok(origin) = std::env::var("TEC_PRODUCTION_URL") {
        assert!(
            origin.starts_with("https://") && !origin.ends_with('/'),
            "Production requires a secure API origin"
        );
        std::env::var("TEC_UPDATE_PUBLIC").expect("Set production update verification key")
    } else {
        std::fs::read_to_string("../infrastructure/local/public.txt").unwrap_or_default()
    };
    println!("cargo:rustc-env=TEC_PIN={}", key.trim());
    tauri_build::build()
}
