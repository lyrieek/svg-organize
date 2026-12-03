use crate::export::{
    inspect_svg, read_svg_or_svgz, render_svg_to_file, ExportFormat, ExportOptions,
};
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
}

impl From<CliFormat> for ExportFormat {
    fn from(value: CliFormat) -> Self {
        match value {
            CliFormat::Png => Self::Png,
            CliFormat::Jpeg | CliFormat::Jpg => Self::Jpeg,
            CliFormat::Webp => Self::Webp,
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
            "export" | "info" | "help" | "--help" | "-h" | "--version" | "-V"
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
    }
}
