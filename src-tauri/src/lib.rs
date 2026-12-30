pub mod cli;
pub mod export;
pub mod optimize;
pub mod path_split;

use export::{
    read_svg_or_svgz, render_svg_to_file, render_svg_to_png_bytes, write_svg_or_svgz, ExportFormat,
    ExportOptions, ExportResult,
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

#[tauri::command]
async fn split_svg_path_data(d: String, count: u8) -> Result<Option<Vec<String>>, String> {
    if count != 2 && count != 3 {
        return Err(format!("Unsupported split count '{count}'. Expected 2 or 3."));
    }
    tauri::async_runtime::spawn_blocking(move || path_split::split_path_data(&d, count))
        .await
        .map_err(|e| format!("Path split task panicked: {e}"))
}

#[tauri::command]
async fn optimize_svg(
    svg_content: String,
    options: Option<optimize::OptimizeOptions>,
) -> Result<optimize::OptimizeResult, String> {
    let opts = options.unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || {
        optimize::optimize_svg_with_options(&svg_content, &opts)
    })
    .await
    .map_err(|e| format!("Optimize task panicked: {e}"))?
}

#[tauri::command]
fn get_file_mtime(path: String) -> Result<u64, String> {
    let meta = std::fs::metadata(&path).map_err(|e| format!("Failed to stat '{path}': {e}"))?;
    let modified = meta
        .modified()
        .map_err(|e| format!("Failed to read mtime for '{path}': {e}"))?;
    let millis = modified
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    Ok(millis)
}

#[tauri::command]
fn write_binary_file(path: String, bytes: Vec<u8>) -> Result<(), String> {
    let p = Path::new(&path);
    if let Some(parent) = p.parent().filter(|d| !d.as_os_str().is_empty()) {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create directory: {e}"))?;
    }
    std::fs::write(p, &bytes).map_err(|e| format!("Failed to write '{path}': {e}"))
}

#[tauri::command]
async fn render_svg_png_bytes(svg_content: String, scale: f32) -> Result<Vec<u8>, String> {
    tauri::async_runtime::spawn_blocking(move || render_svg_to_png_bytes(&svg_content, scale))
        .await
        .map_err(|e| format!("Render PNG task panicked: {e}"))?
}

#[tauri::command]
fn is_directory(path: String) -> bool {
    Path::new(&path).is_dir()
}

fn collect_svgs_in_dir(dir: &Path) -> Result<Vec<String>, String> {
    let entries = std::fs::read_dir(dir)
        .map_err(|e| format!("Failed to read directory '{}': {e}", dir.display()))?;
    let mut files: Vec<String> = Vec::new();
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_file() {
            continue;
        }
        let is_svg = p
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("svg") || e.eq_ignore_ascii_case("svgz"));
        if is_svg {
            let resolved = std::fs::canonicalize(&p).unwrap_or(p);
            files.push(resolved.to_string_lossy().into_owned());
        }
    }
    files.sort_by(|a, b| a.to_ascii_lowercase().cmp(&b.to_ascii_lowercase()));
    Ok(files)
}

#[tauri::command]
fn list_dir_svgs(dir_path: String) -> Result<Vec<String>, String> {
    collect_svgs_in_dir(Path::new(&dir_path))
}

#[tauri::command]
fn list_sibling_svgs(path: String) -> Result<Vec<String>, String> {
    let p = Path::new(&path);
    let parent = p
        .parent()
        .ok_or_else(|| format!("Cannot resolve parent directory of '{path}'"))?;
    collect_svgs_in_dir(parent)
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
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            get_initial_files,
            read_svg_file,
            write_svg_file,
            write_binary_file,
            get_file_mtime,
            export_svg,
            split_svg_path_data,
            optimize_svg,
            render_svg_png_bytes,
            is_directory,
            list_dir_svgs,
            list_sibling_svgs
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(prefix: &str) -> std::path::PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .expect("time")
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("{prefix}_{nanos}"));
        std::fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn extracts_only_existing_svg_and_svgz_paths_from_args() {
        let dir = make_temp_dir("svg_org_extract");
        let svg_file = dir.join("a.svg");
        let svgz_file = dir.join("b.SVGZ");
        let png_file = dir.join("c.png");
        std::fs::write(&svg_file, "<svg/>").unwrap();
        std::fs::write(&svgz_file, "<svg/>").unwrap();
        std::fs::write(&png_file, "png").unwrap();

        let args = vec![
            "svg-organize".to_string(),
            "--flag".to_string(),
            svg_file.to_string_lossy().into_owned(),
            svgz_file.to_string_lossy().into_owned(),
            png_file.to_string_lossy().into_owned(),
            dir.join("missing.svg").to_string_lossy().into_owned(),
        ];

        let extracted = extract_svg_paths(args);
        let _ = std::fs::remove_dir_all(&dir);

        assert_eq!(extracted.len(), 2);
        assert!(extracted[0].to_ascii_lowercase().ends_with("a.svg"));
        assert!(extracted[1].to_ascii_lowercase().ends_with("b.svgz"));
    }

    #[test]
    fn collects_and_sorts_svgs_in_directory() {
        let dir = make_temp_dir("svg_org_collect");
        std::fs::write(dir.join("z_icon.svg"), "<svg/>").unwrap();
        std::fs::write(dir.join("a_icon.SVGZ"), "<svg/>").unwrap();
        std::fs::write(dir.join("readme.txt"), "hello").unwrap();
        std::fs::create_dir_all(dir.join("nested.svg")).unwrap();

        let files = collect_svgs_in_dir(&dir).expect("should list svgs");
        let _ = std::fs::remove_dir_all(&dir);

        assert_eq!(files.len(), 2);
        assert!(files[0].to_ascii_lowercase().ends_with("a_icon.svgz"));
        assert!(files[1].to_ascii_lowercase().ends_with("z_icon.svg"));
    }
}
