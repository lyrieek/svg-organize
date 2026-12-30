use crate::export::{
    inspect_svg, read_svg_or_svgz, render_svg_to_file, write_svg_or_svgz, ExportFormat,
    ExportOptions,
};
use crate::optimize::optimize_svg;
use clap::{Parser, Subcommand, ValueEnum};
use std::path::{Path, PathBuf};
use std::str::FromStr;

#[derive(Debug, Parser)]
#[command(
    name = "svg-organize",
    version,
    about = "Fast SVG viewer, organizer, editor, and CLI raster exporter"
)]
struct Cli {
    #[command(subcommand)]
    command: Option<Commands>,

    /// Open one or more SVG files in the GUI editor
    #[arg(value_name = "SVG_FILES")]
    files: Vec<PathBuf>,
}

#[derive(Debug, Clone, Copy, ValueEnum)]
enum CliFormat {
    Png,
    Jpeg,
    Jpg,
    Webp,
    Ico,
}

impl From<CliFormat> for ExportFormat {
    fn from(value: CliFormat) -> Self {
        match value {
            CliFormat::Png => Self::Png,
            CliFormat::Jpeg | CliFormat::Jpg => Self::Jpeg,
            CliFormat::Webp => Self::Webp,
            CliFormat::Ico => Self::Ico,
        }
    }
}

#[derive(Debug, Subcommand)]
enum Commands {
    /// Export one or more SVG files to PNG, JPEG, or WebP
    Export {
        /// Input SVG file(s)
        #[arg(required = true)]
        inputs: Vec<PathBuf>,

        /// Output file path (single input) or output directory (multiple inputs)
        #[arg(short, long)]
        output: Option<PathBuf>,

        /// Output format (inferred from output extension if omitted, defaults to png)
        #[arg(short, long, value_enum)]
        format: Option<CliFormat>,

        /// Scale factor (e.g. 2.0 for 2x)
        #[arg(short, long, default_value_t = 1.0)]
        scale: f32,

        /// Target width in pixels (preserves aspect ratio if height is omitted)
        #[arg(long)]
        width: Option<u32>,

        /// Target height in pixels (preserves aspect ratio if width is omitted)
        #[arg(long)]
        height: Option<u32>,

        /// JPEG quality (1-100)
        #[arg(short, long, default_value_t = 90)]
        quality: u8,

        /// Background hex color (e.g. #ffffff). JPEG defaults to #ffffff.
        #[arg(long)]
        bg: Option<String>,
    },
    /// Inspect an SVG file's dimensions and file size
    Info {
        /// Input SVG file
        input: PathBuf,
    },
    /// Optimize one or more SVG/SVGZ files
    Optimize {
        /// Input SVG/SVGZ file(s)
        #[arg(required = true)]
        inputs: Vec<PathBuf>,

        /// Output file path (single input) or output directory (multiple inputs). Overwrites in-place if omitted.
        #[arg(short, long)]
        output: Option<PathBuf>,
    },
}

#[cfg(target_os = "windows")]
fn attach_parent_console() {
    unsafe extern "system" {
        fn AttachConsole(dwProcessId: u32) -> i32;
    }
    const ATTACH_PARENT_PROCESS: u32 = 0xFFFF_FFFF;
    unsafe {
        let _ = AttachConsole(ATTACH_PARENT_PROCESS);
    }
}

#[cfg(not(target_os = "windows"))]
fn attach_parent_console() {}

fn should_run_cli(args: &[String]) -> bool {
    args.iter().skip(1).any(|arg| {
        matches!(
            arg.as_str(),
            "export" | "info" | "optimize" | "help" | "--help" | "-h" | "--version" | "-V"
        )
    })
}

fn resolve_output_path(
    input: &Path,
    output: Option<&Path>,
    multiple_inputs: bool,
    format: ExportFormat,
) -> PathBuf {
    match output {
        Some(out) if multiple_inputs || out.is_dir() => {
            let stem = input
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("output");
            out.join(format!("{stem}.{}", format.extension()))
        }
        Some(out) => out.to_path_buf(),
        None => input.with_extension(format.extension()),
    }
}

/// If the process was invoked with CLI flags or subcommands, execute CLI mode and
/// return `Some(exit_code)`. Returns `None` to continue launching the GUI.
pub fn try_run_cli() -> Option<i32> {
    let raw_args: Vec<String> = std::env::args().collect();
    if !should_run_cli(&raw_args) {
        return None;
    }

    attach_parent_console();

    let cli = match Cli::try_parse_from(&raw_args) {
        Ok(cli) => cli,
        Err(err) => {
            let code = err.exit_code();
            let _ = err.print();
            return Some(code);
        }
    };

    let Some(command) = cli.command else {
        return None;
    };

    match command {
        Commands::Export {
            inputs,
            output,
            format,
            scale,
            width,
            height,
            quality,
            bg,
        } => {
            let multiple = inputs.len() > 1;
            for input in &inputs {
                let inferred_format = format
                    .map(ExportFormat::from)
                    .or_else(|| {
                        if !multiple {
                            output
                                .as_deref()
                                .and_then(|p| p.extension())
                                .and_then(|e| e.to_str())
                                .and_then(|e| ExportFormat::from_str(e).ok())
                        } else {
                            None
                        }
                    })
                    .unwrap_or(ExportFormat::Png);

                let out_path =
                    resolve_output_path(input, output.as_deref(), multiple, inferred_format);

                let svg_data = match read_svg_or_svgz(input) {
                    Ok(s) => s,
                    Err(e) => {
                        eprintln!("{e}");
                        return Some(1);
                    }
                };

                let opts = ExportOptions {
                    format: inferred_format,
                    scale,
                    width,
                    height,
                    quality,
                    background: bg.clone(),
                };

                match render_svg_to_file(&svg_data, &out_path, &opts) {
                    Ok(res) => {
                        println!(
                            "Exported {} -> {} ({}x{}, {} bytes)",
                            input.display(),
                            res.output_path,
                            res.width,
                            res.height,
                            res.bytes
                        );
                    }
                    Err(e) => {
                        eprintln!("Error exporting '{}': {e}", input.display());
                        return Some(1);
                    }
                }
            }
            Some(0)
        }
        Commands::Info { input } => {
            let svg_data = match read_svg_or_svgz(&input) {
                Ok(s) => s,
                Err(e) => {
                    eprintln!("{e}");
                    return Some(1);
                }
            };
            let bytes = std::fs::metadata(&input).map(|m| m.len()).unwrap_or(0);
            match inspect_svg(&svg_data) {
                Ok(info) => {
                    println!(
                        "{}: {}x{} px, {} bytes",
                        input.display(),
                        info.width,
                        info.height,
                        bytes
                    );
                    Some(0)
                }
                Err(e) => {
                    eprintln!("Error inspecting '{}': {e}", input.display());
                    Some(1)
                }
            }
        }
        Commands::Optimize { inputs, output } => {
            let multiple = inputs.len() > 1;
            for input in &inputs {
                let out_path = match output.as_deref() {
                    Some(out) if multiple || out.is_dir() => {
                        let name = input
                            .file_name()
                            .and_then(|s| s.to_str())
                            .unwrap_or("output.svg");
                        out.join(name)
                    }
                    Some(out) => out.to_path_buf(),
                    None => input.clone(),
                };

                let svg_data = match read_svg_or_svgz(input) {
                    Ok(s) => s,
                    Err(e) => {
                        eprintln!("{e}");
                        return Some(1);
                    }
                };

                let res = match optimize_svg(&svg_data) {
                    Ok(r) => r,
                    Err(e) => {
                        eprintln!("Error optimizing '{}': {e}", input.display());
                        return Some(1);
                    }
                };

                if let Some(parent) = out_path.parent().filter(|p| !p.as_os_str().is_empty()) {
                    if let Err(e) = std::fs::create_dir_all(parent) {
                        eprintln!("Failed to create output directory: {e}");
                        return Some(1);
                    }
                }

                if let Err(e) = write_svg_or_svgz(&out_path, &res.data) {
                    eprintln!("{e}");
                    return Some(1);
                }

                let saved_pct = if res.original_bytes > 0 {
                    ((res.original_bytes as f64 - res.optimized_bytes as f64)
                        / res.original_bytes as f64
                        * 100.0)
                        .round() as i64
                } else {
                    0
                };
                println!(
                    "Optimized {} -> {} ({} B -> {} B, {}%)",
                    input.display(),
                    out_path.display(),
                    res.original_bytes,
                    res.optimized_bytes,
                    saved_pct
                );
            }
            Some(0)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_cli_invocation_vs_gui_files() {
        assert!(should_run_cli(&["svg-organize".into(), "export".into(), "a.svg".into()]));
        assert!(should_run_cli(&["svg-organize".into(), "info".into(), "a.svg".into()]));
        assert!(should_run_cli(&["svg-organize".into(), "optimize".into(), "a.svg".into()]));
        assert!(should_run_cli(&["svg-organize".into(), "--help".into()]));
        assert!(should_run_cli(&["svg-organize".into(), "-V".into()]));

        assert!(!should_run_cli(&["svg-organize".into()]));
        assert!(!should_run_cli(&["svg-organize".into(), "icon.svg".into()]));
    }

    #[test]
    fn resolves_output_paths_for_single_and_batch_exports() {
        let input = Path::new("/tmp/logo.svg");

        // No explicit output -> replaces extension
        assert_eq!(
            resolve_output_path(input, None, false, ExportFormat::Png),
            PathBuf::from("/tmp/logo.png")
        );

        // Single input with explicit file path
        assert_eq!(
            resolve_output_path(
                input,
                Some(Path::new("/out/custom.webp")),
                false,
                ExportFormat::Webp
            ),
            PathBuf::from("/out/custom.webp")
        );

        // Multiple inputs -> treats output as directory
        assert_eq!(
            resolve_output_path(input, Some(Path::new("/out")), true, ExportFormat::Jpeg),
            PathBuf::from("/out/logo.jpg")
        );

        // Existing directory output for single input
        let tmp_dir = std::env::temp_dir();
        assert_eq!(
            resolve_output_path(input, Some(&tmp_dir), false, ExportFormat::Ico),
            tmp_dir.join("logo.ico")
        );
    }

    #[test]
    fn parses_cli_subcommands_with_clap() {
        let cli = Cli::try_parse_from([
            "svg-organize",
            "export",
            "a.svg",
            "-f",
            "webp",
            "-s",
            "2.5",
            "--bg",
            "#ffffff",
        ])
        .expect("export command should parse");
        match cli.command {
            Some(Commands::Export {
                inputs,
                format,
                scale,
                bg,
                ..
            }) => {
                assert_eq!(inputs, vec![PathBuf::from("a.svg")]);
                assert!(matches!(format, Some(CliFormat::Webp)));
                assert!((scale - 2.5).abs() < f32::EPSILON);
                assert_eq!(bg.as_deref(), Some("#ffffff"));
            }
            other => panic!("unexpected command: {other:?}"),
        }

        let info = Cli::try_parse_from(["svg-organize", "info", "b.svgz"])
            .expect("info command should parse");
        assert!(matches!(info.command, Some(Commands::Info { .. })));

        let opt = Cli::try_parse_from(["svg-organize", "optimize", "a.svg", "b.svg"])
            .expect("optimize command should parse");
        assert!(matches!(opt.command, Some(Commands::Optimize { .. })));
    }
}
