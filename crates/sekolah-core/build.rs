fn expose_build_date() {
    println!("cargo:rerun-if-env-changed=SPPG_BUILD_DATE");
    println!("cargo:rerun-if-changed=../../web-desktop/src-tauri/src/desktop");
    let date = std::env::var("SPPG_BUILD_DATE")
        .ok()
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| {
            let seconds = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|elapsed| elapsed.as_secs() as i64)
                .unwrap_or_default();
            // civil_from_days (Howard Hinnant), sama dengan time_policy.rs.
            let days = (seconds + 7 * 3600).div_euclid(86_400) + 719_468;
            let era = days.div_euclid(146_097);
            let day_of_era = days - era * 146_097;
            let year_of_era = (day_of_era - day_of_era / 1460 + day_of_era / 36_524
                - day_of_era / 146_096)
                / 365;
            let day_of_year =
                day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
            let month_prime = (5 * day_of_year + 2) / 153;
            let day = day_of_year - (153 * month_prime + 2) / 5 + 1;
            let month = if month_prime < 10 {
                month_prime + 3
            } else {
                month_prime - 9
            };
            let year = year_of_era + era * 400 + i64::from(month <= 2);
            format!("{year:04}-{month:02}-{day:02}")
        });
    let bytes = date.as_bytes();
    let valid = bytes.len() == 10
        && bytes.iter().enumerate().all(|(index, byte)| {
            if matches!(index, 4 | 7) {
                *byte == b'-'
            } else {
                byte.is_ascii_digit()
            }
        });
    assert!(
        valid,
        "SPPG_BUILD_DATE harus berformat YYYY-MM-DD, bukan '{date}'."
    );
    println!("cargo:rustc-env=SPPG_BUILD_DATE={date}");
}

fn main() {
    expose_build_date();
}
