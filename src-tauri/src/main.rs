// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if let Some(exit_code) = svg_organize_lib::cli::try_run_cli() {
        std::process::exit(exit_code);
    }
    svg_organize_lib::run();
}
