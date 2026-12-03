pub mod cli;
pub mod export;

use export::{
    read_svg_or_svgz, render_svg_to_file, write_svg_or_svgz, ExportFormat, ExportOptions,
    ExportResult,
};
use std::path::Path;
use std::str::FromStr;
use std::sync::Mutex;
use tauri::{Emitter, Manager, State};

struct InitialFiles(Mutex<Vec<String>>);

fn extract_svg_paths<I, S>(args: I) -> Vec<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter()
        .skip(1)
        .filter_map(|raw| {
            let s = raw.as_ref();
            if s.starts_with('-') {
                return None;
            }
            let p = Path::new(s);
            let is_svg = p
                .extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("svg") || e.eq_ignore_ascii_case("svgz"));
            if is_svg && p.exists() {
                Some(
                    std::fs::canonicalize(p)
                        .unwrap_or_else(|_| p.to_path_buf())
                        .to_string_lossy()
                        .into_owned(),
                )
            } else {
                None
            }
        })
        .collect()
}

#[tauri::command]
fn get_initial_files(state: State<'_, InitialFiles>) -> Vec<String> {
    let mut guard = state.0.lock().expect("initial files lock poisoned");
    std::mem::take(&mut *guard)
}

#[tauri::command]
fn read_svg_file(path: String) -> Result<String, String> {
    read_svg_or_svgz(Path::new(&path))
}

#[tauri::command]
fn write_svg_file(path: String, content: String) -> Result<(), String> {
    write_svg_or_svgz(Path::new(&path), &content)
}

#[tauri::command]
async fn export_svg(
    svg_content: String,
    output_path: String,
    format: String,
    scale: f32,
    width: Option<u32>,
    height: Option<u32>,
    quality: u8,
    background: Option<String>,
) -> Result<ExportResult, String> {
    let fmt = ExportFormat::from_str(&format)?;
    let opts = ExportOptions {
        format: fmt,
        scale,
        width,
        height,
        quality,
        background,
    };

    tauri::async_runtime::spawn_blocking(move || {
        render_svg_to_file(&svg_content, Path::new(&output_path), &opts)
    })
    .await
    .map_err(|e| format!("Export task panicked: {e}"))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let startup_files = extract_svg_paths(std::env::args());

    tauri::Builder::default()
        .manage(InitialFiles(Mutex::new(startup_files)))
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            let paths = extract_svg_paths(args);
            if !paths.is_empty() {
                let _ = app.emit("open-files", paths);
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            get_initial_files,
            read_svg_file,
            write_svg_file,
            export_svg
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
