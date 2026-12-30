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
    Ico,
}

impl FromStr for ExportFormat {
    type Err = String;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s.trim().to_ascii_lowercase().as_str() {
            "png" => Ok(Self::Png),
            "jpg" | "jpeg" => Ok(Self::Jpeg),
            "webp" => Ok(Self::Webp),
            "ico" => Ok(Self::Ico),
            other => Err(format!(
                "Unsupported export format '{other}'. Expected png, jpeg, webp, or ico."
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
            Self::Ico => "ico",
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

fn render_tree_to_png_vec(
    tree: &usvg::Tree,
    target_w: u32,
    target_h: u32,
    bg_color: Option<Color>,
    fit_square: bool,
) -> Result<Vec<u8>, String> {
    let mut pixmap = Pixmap::new(target_w, target_h)
        .ok_or_else(|| format!("Failed to allocate {target_w}x{target_h} pixel buffer."))?;

    if let Some(bg) = bg_color {
        pixmap.fill(bg);
    }

    let svg_size = tree.size();
    let src_w = svg_size.width().max(1.0);
    let src_h = svg_size.height().max(1.0);

    let transform = if fit_square {
        let scale = (target_w as f32 / src_w).min(target_h as f32 / src_h);
        let tx = (target_w as f32 - src_w * scale) * 0.5;
        let ty = (target_h as f32 - src_h * scale) * 0.5;
        Transform::from_scale(scale, scale).post_translate(tx, ty)
    } else {
        Transform::from_scale(target_w as f32 / src_w, target_h as f32 / src_h)
    };

    resvg::render(tree, transform, &mut pixmap.as_mut());

    let mut rgba = pixmap.take();
    unpremultiply_rgba(&mut rgba);

    let img = RgbaImage::from_raw(target_w, target_h, rgba)
        .ok_or_else(|| "Internal buffer size mismatch for PNG.".to_string())?;
    let mut png_bytes = Vec::new();
    PngEncoder::new(&mut png_bytes)
        .write_image(&img, target_w, target_h, ColorType::Rgba8.into())
        .map_err(|e| format!("PNG encoding failed: {e}"))?;
    Ok(png_bytes)
}

/// Render an SVG string directly to in-memory PNG bytes (used for clipboard copy).
pub fn render_svg_to_png_bytes(svg_data: &str, scale: f32) -> Result<Vec<u8>, String> {
    let mut opts = usvg::Options::default();
    *opts.fontdb_mut() = get_font_db().clone();

    let tree = usvg::Tree::from_str(svg_data, &opts)
        .map_err(|e| format!("Failed to parse SVG: {e}"))?;

    let svg_size = tree.size();
    let src_w = svg_size.width().max(1.0);
    let src_h = svg_size.height().max(1.0);
    let eff_scale = if scale.is_finite() && scale > 0.0 {
        scale.clamp(0.1, 16.0)
    } else {
        2.0
    };
    let target_w = (src_w * eff_scale).round().clamp(1.0, 8192.0) as u32;
    let target_h = (src_h * eff_scale).round().clamp(1.0, 8192.0) as u32;

    render_tree_to_png_vec(&tree, target_w, target_h, None, false)
}

fn write_ico_file(
    tree: &usvg::Tree,
    output_path: &Path,
    bg_color: Option<Color>,
) -> Result<(u32, u32), String> {
    const ICO_SIZES: &[u32] = &[16, 32, 48, 256];
    let mut frames: Vec<(u32, Vec<u8>)> = Vec::with_capacity(ICO_SIZES.len());
    for &sz in ICO_SIZES {
        let png = render_tree_to_png_vec(tree, sz, sz, bg_color, true)?;
        frames.push((sz, png));
    }

    if let Some(parent) = output_path.parent().filter(|p| !p.as_os_str().is_empty()) {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create output directory: {e}"))?;
    }

    let file = File::create(output_path)
        .map_err(|e| format!("Failed to create output file '{}': {e}", output_path.display()))?;
    let mut writer = BufWriter::new(file);

    // ICONDIR header (6 bytes)
    let count = frames.len() as u16;
    writer
        .write_all(&0u16.to_le_bytes())
        .and_then(|_| writer.write_all(&1u16.to_le_bytes()))
        .and_then(|_| writer.write_all(&count.to_le_bytes()))
        .map_err(|e| format!("Failed to write ICO header: {e}"))?;

    // ICONDIRENTRY entries (16 bytes each)
    let mut offset: u32 = 6 + (frames.len() as u32) * 16;
    for (sz, png) in &frames {
        let dim = if *sz >= 256 { 0u8 } else { *sz as u8 };
        let len = png.len() as u32;
        let mut entry = [0u8; 16];
        entry[0] = dim;
        entry[1] = dim;
        entry[2] = 0; // color count
        entry[3] = 0; // reserved
        entry[4..6].copy_from_slice(&1u16.to_le_bytes()); // color planes
        entry[6..8].copy_from_slice(&32u16.to_le_bytes()); // bits per pixel
        entry[8..12].copy_from_slice(&len.to_le_bytes());
        entry[12..16].copy_from_slice(&offset.to_le_bytes());
        writer
            .write_all(&entry)
            .map_err(|e| format!("Failed to write ICO directory entry: {e}"))?;
        offset = offset
            .checked_add(len)
            .ok_or_else(|| "ICO file size overflow.".to_string())?;
    }

    for (_, png) in &frames {
        writer
            .write_all(png)
            .map_err(|e| format!("Failed to write ICO frame data: {e}"))?;
    }
    writer
        .flush()
        .map_err(|e| format!("Failed to flush ICO file: {e}"))?;

    Ok((256, 256))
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

    if options.format == ExportFormat::Ico {
        let bg_color = match options.background.as_deref().filter(|s| !s.trim().is_empty()) {
            Some(bg) => Some(parse_hex_color(bg)?),
            None => None,
        };
        let (w, h) = write_ico_file(&tree, output_path, bg_color)?;
        let bytes = std::fs::metadata(output_path).map(|m| m.len()).unwrap_or(0);
        return Ok(ExportResult {
            output_path: output_path.to_string_lossy().into_owned(),
            width: w,
            height: h,
            bytes,
        });
    }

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
        ExportFormat::Ico => unreachable!(),
    }

    let bytes = std::fs::metadata(output_path).map(|m| m.len()).unwrap_or(0);

    Ok(ExportResult {
        output_path: output_path.to_string_lossy().into_owned(),
        width: target_w,
        height: target_h,
        bytes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" fill="#3b82f6"/></svg>"##;

    #[test]
    fn renders_png_bytes_for_clipboard() {
        let bytes = render_svg_to_png_bytes(SAMPLE, 2.0).expect("should render png bytes");
        assert!(bytes.starts_with(&[0x89, b'P', b'N', b'G']));
    }

    #[test]
    fn exports_multi_size_ico() {
        let tmp = std::env::temp_dir().join("svg_organize_test.ico");
        let opts = ExportOptions {
            format: ExportFormat::Ico,
            ..Default::default()
        };
        let res = render_svg_to_file(SAMPLE, &tmp, &opts).expect("ico export should succeed");
        assert_eq!(res.width, 256);
        assert_eq!(res.height, 256);
        let data = std::fs::read(&tmp).expect("read ico");
        let _ = std::fs::remove_file(&tmp);
        // ICO header: 00 00 01 00 04 00 (4 images: 16, 32, 48, 256)
        assert_eq!(&data[0..6], &[0, 0, 1, 0, 4, 0]);
    }

    #[test]
    fn roundtrips_plain_svg_and_gzipped_svgz() {
        let dir = std::env::temp_dir();
        let svg_path = dir.join("svg_organize_rt_test.svg");
        let svgz_path = dir.join("svg_organize_rt_test.svgz");

        write_svg_or_svgz(&svg_path, SAMPLE).expect("write svg");
        assert_eq!(read_svg_or_svgz(&svg_path).expect("read svg"), SAMPLE);

        write_svg_or_svgz(&svgz_path, SAMPLE).expect("write svgz");
        let raw = std::fs::read(&svgz_path).expect("read raw svgz");
        assert!(raw.starts_with(&[0x1f, 0x8b]), "svgz should be gzipped");
        assert_eq!(read_svg_or_svgz(&svgz_path).expect("read svgz"), SAMPLE);

        let _ = std::fs::remove_file(&svg_path);
        let _ = std::fs::remove_file(&svgz_path);
    }

    #[test]
    fn parses_hex_colors_and_unpremultiplies_rgba() {
        let c3 = parse_hex_color("#f0a").expect("3-digit hex");
        assert_eq!((c3.red(), c3.green(), c3.blue()), (1.0, 0.0, 170.0 / 255.0));

        let c6 = parse_hex_color("3b82f6").expect("6-digit hex without #");
        assert!((c6.alpha() - 1.0).abs() < 1e-6);

        let c8 = parse_hex_color("#00000080").expect("8-digit hex");
        assert!((c8.alpha() - 128.0 / 255.0).abs() < 1e-3);

        assert!(parse_hex_color("#12345").is_err());

        let mut rgba = vec![0, 0, 0, 0, 100, 50, 25, 255, 64, 32, 0, 128];
        unpremultiply_rgba(&mut rgba);
        assert_eq!(&rgba[0..4], &[0, 0, 0, 0]);
        assert_eq!(&rgba[4..8], &[100, 50, 25, 255]);
        assert_eq!(rgba[8], 127);
        assert_eq!(rgba[9], 63);
    }

    #[test]
    fn inspects_svg_and_exports_png_jpeg_webp() {
        let info = inspect_svg(SAMPLE).expect("inspect should succeed");
        assert_eq!(info.width, 64.0);
        assert_eq!(info.height, 64.0);
        assert!(inspect_svg("not xml").is_err());

        let dir = std::env::temp_dir();
        for (ext, fmt, magic) in [
            ("png", ExportFormat::Png, &[0x89, b'P', b'N', b'G'][..]),
            ("jpg", ExportFormat::Jpeg, &[0xFF, 0xD8, 0xFF][..]),
            ("webp", ExportFormat::Webp, b"RIFF"),
        ] {
            let out = dir.join(format!("svg_organize_fmt_test.{ext}"));
            let opts = ExportOptions {
                format: fmt,
                width: Some(32),
                ..Default::default()
            };
            let res = render_svg_to_file(SAMPLE, &out, &opts).expect("export should succeed");
            assert_eq!(res.width, 32);
            assert_eq!(res.height, 32);
            let data = std::fs::read(&out).expect("read exported file");
            let _ = std::fs::remove_file(&out);
            assert!(data.starts_with(magic), "magic mismatch for {ext}");
        }
    }
}
