use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression;
use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::PngEncoder;
use image::codecs::webp::WebPEncoder;
use image::{ColorType, ImageEncoder, RgbImage, RgbaImage};
use resvg::tiny_skia::{Color, Pixmap, Transform};
use resvg::usvg::{self, fontdb};
use serde::Serialize;
use std::fs::File;
use std::io::{BufWriter, Read, Write};
use std::path::Path;
use std::str::FromStr;
use std::sync::OnceLock;

/// Read an `.svg` (plain UTF-8) or `.svgz` (gzip-compressed) file into a String.
pub fn read_svg_or_svgz(path: &Path) -> Result<String, String> {
    let bytes =
        std::fs::read(path).map_err(|e| format!("Failed to read '{}': {e}", path.display()))?;
    let is_gzip = bytes.starts_with(&[0x1f, 0x8b])
        || path
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("svgz"));

    if is_gzip {
        let mut decoder = GzDecoder::new(&bytes[..]);
        let mut out = String::new();
        decoder
            .read_to_string(&mut out)
            .map_err(|e| format!("Failed to decompress '{}': {e}", path.display()))?;
        Ok(out)
    } else {
        String::from_utf8(bytes)
            .map_err(|e| format!("File '{}' is not valid UTF-8: {e}", path.display()))
    }
}

/// Write SVG content as plain `.svg` or gzip-compressed `.svgz` depending on file extension.
pub fn write_svg_or_svgz(path: &Path, content: &str) -> Result<(), String> {
    let is_svgz = path
        .extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("svgz"));

    if is_svgz {
        let file = File::create(path)
            .map_err(|e| format!("Failed to write '{}': {e}", path.display()))?;
        let mut encoder = GzEncoder::new(file, Compression::default());
        encoder
            .write_all(content.as_bytes())
            .map_err(|e| format!("Failed to compress '{}': {e}", path.display()))?;
        encoder
            .finish()
            .map_err(|e| format!("Failed to finalize '{}': {e}", path.display()))?;
        Ok(())
    } else {
        std::fs::write(path, content)
            .map_err(|e| format!("Failed to write '{}': {e}", path.display()))
    }
}

static FONT_DB: OnceLock<fontdb::Database> = OnceLock::new();

fn get_font_db() -> &'static fontdb::Database {
    FONT_DB.get_or_init(|| {
        let mut db = fontdb::Database::new();
        db.load_system_fonts();
        db
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExportFormat {
    Png,
    Jpeg,
    Webp,
}

impl FromStr for ExportFormat {
    type Err = String;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s.trim().to_ascii_lowercase().as_str() {
            "png" => Ok(Self::Png),
            "jpg" | "jpeg" => Ok(Self::Jpeg),
            "webp" => Ok(Self::Webp),
            other => Err(format!(
                "Unsupported export format '{other}'. Expected png, jpeg, or webp."
            )),
        }
    }
}

impl ExportFormat {
    pub fn extension(self) -> &'static str {
        match self {
            Self::Png => "png",
            Self::Jpeg => "jpg",
            Self::Webp => "webp",
        }
    }
}

#[derive(Debug, Clone)]
pub struct ExportOptions {
    pub format: ExportFormat,
    pub scale: f32,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub quality: u8,
    pub background: Option<String>,
}

impl Default for ExportOptions {
    fn default() -> Self {
        Self {
            format: ExportFormat::Png,
            scale: 1.0,
            width: None,
            height: None,
            quality: 90,
            background: None,
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub output_path: String,
    pub width: u32,
    pub height: u32,
    pub bytes: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SvgInfo {
    pub width: f32,
    pub height: f32,
}

fn parse_hex_color(hex: &str) -> Result<Color, String> {
    let s = hex.trim().trim_start_matches('#');
    match s.len() {
        3 => {
            let r = u8::from_str_radix(&s[0..1], 16).map_err(|e| e.to_string())? * 17;
            let g = u8::from_str_radix(&s[1..2], 16).map_err(|e| e.to_string())? * 17;
            let b = u8::from_str_radix(&s[2..3], 16).map_err(|e| e.to_string())? * 17;
            Ok(Color::from_rgba8(r, g, b, 255))
        }
        6 => {
            let r = u8::from_str_radix(&s[0..2], 16).map_err(|e| e.to_string())?;
            let g = u8::from_str_radix(&s[2..4], 16).map_err(|e| e.to_string())?;
            let b = u8::from_str_radix(&s[4..6], 16).map_err(|e| e.to_string())?;
            Ok(Color::from_rgba8(r, g, b, 255))
        }
        8 => {
            let r = u8::from_str_radix(&s[0..2], 16).map_err(|e| e.to_string())?;
            let g = u8::from_str_radix(&s[2..4], 16).map_err(|e| e.to_string())?;
            let b = u8::from_str_radix(&s[4..6], 16).map_err(|e| e.to_string())?;
            let a = u8::from_str_radix(&s[6..8], 16).map_err(|e| e.to_string())?;
            Ok(Color::from_rgba8(r, g, b, a))
        }
        _ => Err(format!("Invalid hex color '{hex}'. Expected #RGB, #RRGGBB, or #RRGGBBAA.")),
    }
}

fn unpremultiply_rgba(data: &mut [u8]) {
    for px in data.chunks_exact_mut(4) {
        let a = px[3];
        if a > 0 && a < 255 {
            let a16 = a as u16;
            px[0] = ((px[0] as u16 * 255) / a16).min(255) as u8;
            px[1] = ((px[1] as u16 * 255) / a16).min(255) as u8;
            px[2] = ((px[2] as u16 * 255) / a16).min(255) as u8;
        }
    }
}

pub fn inspect_svg(svg_data: &str) -> Result<SvgInfo, String> {
    let opts = usvg::Options::default();
    let tree = usvg::Tree::from_str(svg_data, &opts)
        .map_err(|e| format!("Failed to parse SVG: {e}"))?;
    let size = tree.size();
    Ok(SvgInfo {
        width: size.width(),
        height: size.height(),
    })
}

pub fn render_svg_to_file(
    svg_data: &str,
    output_path: &Path,
    options: &ExportOptions,
) -> Result<ExportResult, String> {
    let mut opts = usvg::Options::default();
    *opts.fontdb_mut() = get_font_db().clone();

    let tree = usvg::Tree::from_str(svg_data, &opts)
        .map_err(|e| format!("Failed to parse SVG: {e}"))?;

    let svg_size = tree.size();
    let src_w = svg_size.width().max(1.0);
    let src_h = svg_size.height().max(1.0);

    let (target_w, target_h) = match (options.width, options.height) {
        (Some(w), Some(h)) => (w.max(1), h.max(1)),
        (Some(w), None) => {
            let h = ((w as f32 / src_w) * src_h).round().max(1.0) as u32;
            (w.max(1), h)
        }
        (None, Some(h)) => {
            let w = ((h as f32 / src_h) * src_w).round().max(1.0) as u32;
            (w, h.max(1))
        }
        (None, None) => {
            let scale = if options.scale.is_finite() && options.scale > 0.0 {
                options.scale
            } else {
                1.0
            };
            (
                (src_w * scale).round().max(1.0) as u32,
                (src_h * scale).round().max(1.0) as u32,
            )
        }
    };

    let mut pixmap = Pixmap::new(target_w, target_h)
        .ok_or_else(|| format!("Failed to allocate {target_w}x{target_h} pixel buffer."))?;

    if let Some(bg) = options.background.as_deref().filter(|s| !s.trim().is_empty()) {
        pixmap.fill(parse_hex_color(bg)?);
    } else if options.format == ExportFormat::Jpeg {
        pixmap.fill(Color::WHITE);
    }

    let sx = target_w as f32 / src_w;
    let sy = target_h as f32 / src_h;
    resvg::render(&tree, Transform::from_scale(sx, sy), &mut pixmap.as_mut());

    let mut rgba = pixmap.take();
    unpremultiply_rgba(&mut rgba);

    if let Some(parent) = output_path.parent().filter(|p| !p.as_os_str().is_empty()) {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create output directory: {e}"))?;
    }

    let file = File::create(output_path)
        .map_err(|e| format!("Failed to create output file '{}': {e}", output_path.display()))?;
    let writer = BufWriter::new(file);

    match options.format {
        ExportFormat::Png => {
            let img = RgbaImage::from_raw(target_w, target_h, rgba)
                .ok_or_else(|| "Internal buffer size mismatch for PNG.".to_string())?;
            PngEncoder::new(writer)
                .write_image(&img, target_w, target_h, ColorType::Rgba8.into())
                .map_err(|e| format!("PNG encoding failed: {e}"))?;
        }
        ExportFormat::Jpeg => {
            let mut rgb = Vec::with_capacity((target_w * target_h * 3) as usize);
            for px in rgba.chunks_exact(4) {
                rgb.push(px[0]);
                rgb.push(px[1]);
                rgb.push(px[2]);
            }
            let img = RgbImage::from_raw(target_w, target_h, rgb)
                .ok_or_else(|| "Internal buffer size mismatch for JPEG.".to_string())?;
            let quality = options.quality.clamp(1, 100);
            JpegEncoder::new_with_quality(writer, quality)
                .write_image(&img, target_w, target_h, ColorType::Rgb8.into())
                .map_err(|e| format!("JPEG encoding failed: {e}"))?;
        }
        ExportFormat::Webp => {
            let img = RgbaImage::from_raw(target_w, target_h, rgba)
                .ok_or_else(|| "Internal buffer size mismatch for WebP.".to_string())?;
            WebPEncoder::new_lossless(writer)
                .write_image(&img, target_w, target_h, ColorType::Rgba8.into())
                .map_err(|e| format!("WebP encoding failed: {e}"))?;
        }
    }

    let bytes = std::fs::metadata(output_path).map(|m| m.len()).unwrap_or(0);

    Ok(ExportResult {
        output_path: output_path.to_string_lossy().into_owned(),
        width: target_w,
        height: target_h,
        bytes,
    })
}
