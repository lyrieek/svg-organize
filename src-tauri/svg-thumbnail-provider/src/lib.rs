#![allow(non_snake_case)]

use std::ffi::c_void;
use std::io::Read;
use std::mem::size_of;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};

use flate2::read::GzDecoder;
use resvg::tiny_skia;
use resvg::usvg;
use windows::Win32::Foundation::{
    CLASS_E_CLASSNOTAVAILABLE, CLASS_E_NOAGGREGATION, E_FAIL, E_INVALIDARG, E_OUTOFMEMORY,
    HINSTANCE, S_FALSE, S_OK,
};
use windows::Win32::Graphics::Gdi::{
    BI_RGB, BITMAPINFO, BITMAPINFOHEADER, CreateDIBSection, DIB_RGB_COLORS, HBITMAP,
};
use windows::Win32::System::Com::{
    IClassFactory, IClassFactory_Impl, IStream, STREAM_SEEK_SET,
};
use windows::Win32::System::LibraryLoader::DisableThreadLibraryCalls;
use windows::Win32::System::SystemServices::DLL_PROCESS_ATTACH;
use windows::Win32::UI::Shell::PropertiesSystem::{
    IInitializeWithStream, IInitializeWithStream_Impl,
};
use windows::Win32::UI::Shell::{IThumbnailProvider, IThumbnailProvider_Impl, WTS_ALPHATYPE, WTSAT_ARGB};
use windows_core::{BOOL, GUID, HRESULT, IUnknown, Interface, Ref, Result, implement};

/// CLSID for SVG Organize Thumbnail Provider: {8F4B2D7A-9C3E-4A1B-B6E5-7D2F4C8A1E90}
pub const CLSID_SVG_THUMBNAIL_PROVIDER: GUID =
    GUID::from_u128(0x8f4b2d7a_9c3e_4a1b_b6e5_7d2f4c8a1e90);

const MAX_INPUT_BYTES: usize = 32 * 1024 * 1024;
const MAX_THUMBNAIL_SIZE: u32 = 2048;

static DLL_REF_COUNT: AtomicU32 = AtomicU32::new(0);

#[implement(IThumbnailProvider, IInitializeWithStream)]
struct SvgThumbnailProvider {
    data: Mutex<Option<Vec<u8>>>,
}

impl SvgThumbnailProvider {
    fn new() -> Self {
        DLL_REF_COUNT.fetch_add(1, Ordering::Relaxed);
        Self {
            data: Mutex::new(None),
        }
    }
}

impl Drop for SvgThumbnailProvider {
    fn drop(&mut self) {
        DLL_REF_COUNT.fetch_sub(1, Ordering::Release);
    }
}

impl IInitializeWithStream_Impl for SvgThumbnailProvider_Impl {
    fn Initialize(&self, pstream: Ref<'_, IStream>, _grfmode: u32) -> Result<()> {
        let stream = pstream.ok()?;
        let _ = unsafe { stream.Seek(0, STREAM_SEEK_SET, None) };

        let mut buf = Vec::new();
        let mut chunk = [0u8; 64 * 1024];
        loop {
            let mut read_bytes: u32 = 0;
            let hr = unsafe {
                stream.Read(
                    chunk.as_mut_ptr() as *mut c_void,
                    chunk.len() as u32,
                    Some(&mut read_bytes),
                )
            };
            if hr.is_err() {
                return Err(hr.into());
            }
            if read_bytes == 0 {
                break;
            }
            if buf.len().saturating_add(read_bytes as usize) > MAX_INPUT_BYTES {
                return Err(E_FAIL.into());
            }
            buf.extend_from_slice(&chunk[..read_bytes as usize]);
        }

        let mut guard = self.data.lock().map_err(|_| E_FAIL)?;
        *guard = Some(buf);
        Ok(())
    }
}

impl IThumbnailProvider_Impl for SvgThumbnailProvider_Impl {
    fn GetThumbnail(
        &self,
        cx: u32,
        phbmp: *mut HBITMAP,
        pdwalpha: *mut WTS_ALPHATYPE,
    ) -> Result<()> {
        if cx == 0 || phbmp.is_null() || pdwalpha.is_null() {
            return Err(E_INVALIDARG.into());
        }

        let raw_bytes = {
            let guard = self.data.lock().map_err(|_| E_FAIL)?;
            guard.clone().ok_or(E_FAIL)?
        };

        let target_cx = cx.clamp(1, MAX_THUMBNAIL_SIZE);
        let pixmap = render_svg_to_pixmap(&raw_bytes, target_cx).ok_or(E_FAIL)?;
        let hbmp = pixmap_to_hbitmap(&pixmap)?;

        unsafe {
            *phbmp = hbmp;
            *pdwalpha = WTSAT_ARGB;
        }
        Ok(())
    }
}

fn decompress_if_gzipped(raw: &[u8]) -> Option<Vec<u8>> {
    if raw.len() >= 2 && raw[0] == 0x1f && raw[1] == 0x8b {
        let decoder = GzDecoder::new(raw);
        let mut out = Vec::new();
        decoder.take((MAX_INPUT_BYTES + 1) as u64).read_to_end(&mut out).ok()?;
        if out.len() > MAX_INPUT_BYTES {
            return None;
        }
        Some(out)
    } else {
        Some(raw.to_vec())
    }
}

fn render_svg_to_pixmap(raw: &[u8], max_dim: u32) -> Option<tiny_skia::Pixmap> {
    let svg_bytes = decompress_if_gzipped(raw)?;
    let opts = usvg::Options::default();
    let tree = usvg::Tree::from_data(&svg_bytes, &opts).ok()?;

    let size = tree.size();
    let src_w = size.width();
    let src_h = size.height();
    if src_w <= 0.0 || src_h <= 0.0 || !src_w.is_finite() || !src_h.is_finite() {
        return None;
    }

    let scale = (max_dim as f32 / src_w).min(max_dim as f32 / src_h);
    if scale <= 0.0 || !scale.is_finite() {
        return None;
    }

    let dst_w = ((src_w * scale).round() as u32).clamp(1, max_dim);
    let dst_h = ((src_h * scale).round() as u32).clamp(1, max_dim);

    let mut pixmap = tiny_skia::Pixmap::new(dst_w, dst_h)?;
    resvg::render(
        &tree,
        tiny_skia::Transform::from_scale(scale, scale),
        &mut pixmap.as_mut(),
    );
    Some(pixmap)
}

fn pixmap_to_hbitmap(pixmap: &tiny_skia::Pixmap) -> Result<HBITMAP> {
    let width = pixmap.width();
    let height = pixmap.height();

    let bmi = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width as i32,
            // Negative height creates a top-down DIB matching tiny_skia's row order.
            biHeight: -(height as i32),
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            biSizeImage: 0,
            biXPelsPerMeter: 0,
            biYPelsPerMeter: 0,
            biClrUsed: 0,
            biClrImportant: 0,
        },
        bmiColors: [Default::default(); 1],
    };

    let mut bits: *mut c_void = std::ptr::null_mut();
    let hbmp = unsafe { CreateDIBSection(None, &bmi, DIB_RGB_COLORS, &mut bits, None, 0) }?;
    if hbmp.is_invalid() || bits.is_null() {
        return Err(E_OUTOFMEMORY.into());
    }

    let src = pixmap.data();
    let dst = unsafe { std::slice::from_raw_parts_mut(bits as *mut u8, src.len()) };
    // tiny_skia stores premultiplied RGBA; 32bpp Windows DIB expects premultiplied BGRA.
    for (d, s) in dst.chunks_exact_mut(4).zip(src.chunks_exact(4)) {
        d[0] = s[2];
        d[1] = s[1];
        d[2] = s[0];
        d[3] = s[3];
    }

    Ok(hbmp)
}

#[implement(IClassFactory)]
struct ClassFactory;

impl ClassFactory {
    fn new() -> Self {
        DLL_REF_COUNT.fetch_add(1, Ordering::Relaxed);
        Self
    }
}

impl Drop for ClassFactory {
    fn drop(&mut self) {
        DLL_REF_COUNT.fetch_sub(1, Ordering::Release);
    }
}

impl IClassFactory_Impl for ClassFactory_Impl {
    fn CreateInstance(
        &self,
        punkouter: Ref<'_, IUnknown>,
        riid: *const GUID,
        ppvobject: *mut *mut c_void,
    ) -> Result<()> {
        if ppvobject.is_null() {
            return Err(E_INVALIDARG.into());
        }
        unsafe {
            *ppvobject = std::ptr::null_mut();
        }
        if !punkouter.is_null() {
            return Err(CLASS_E_NOAGGREGATION.into());
        }
        if riid.is_null() {
            return Err(E_INVALIDARG.into());
        }

        let unknown: IUnknown = SvgThumbnailProvider::new().into();
        unsafe { unknown.query(&*riid, ppvobject).ok() }
    }

    fn LockServer(&self, flock: BOOL) -> Result<()> {
        if flock.as_bool() {
            DLL_REF_COUNT.fetch_add(1, Ordering::Relaxed);
        } else {
            DLL_REF_COUNT.fetch_sub(1, Ordering::Release);
        }
        Ok(())
    }
}

#[unsafe(no_mangle)]
pub extern "system" fn DllMain(
    hinst: HINSTANCE,
    reason: u32,
    _reserved: *mut c_void,
) -> BOOL {
    if reason == DLL_PROCESS_ATTACH {
        unsafe {
            let _ = DisableThreadLibraryCalls(hinst.into());
        }
    }
    BOOL(1)
}

#[unsafe(no_mangle)]
pub extern "system" fn DllGetClassObject(
    rclsid: *const GUID,
    riid: *const GUID,
    ppv: *mut *mut c_void,
) -> HRESULT {
    if ppv.is_null() {
        return E_INVALIDARG;
    }
    unsafe {
        *ppv = std::ptr::null_mut();
    }
    if rclsid.is_null() || riid.is_null() {
        return E_INVALIDARG;
    }
    if unsafe { *rclsid } != CLSID_SVG_THUMBNAIL_PROVIDER {
        return CLASS_E_CLASSNOTAVAILABLE;
    }

    let factory: IClassFactory = ClassFactory::new().into();
    unsafe { factory.query(&*riid, ppv) }
}

#[unsafe(no_mangle)]
pub extern "system" fn DllCanUnloadNow() -> HRESULT {
    if DLL_REF_COUNT.load(Ordering::Acquire) == 0 {
        S_OK
    } else {
        S_FALSE
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::Compression;
    use flate2::write::GzEncoder;
    use std::io::Write;

    #[test]
    fn renders_basic_svg_to_pixmap_and_hbitmap() {
        let svg = br##"<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50">
            <rect width="100" height="50" fill="#ff0000"/>
        </svg>"##;
        let pixmap = render_svg_to_pixmap(svg, 64).expect("should render svg");
        assert_eq!(pixmap.width(), 64);
        assert_eq!(pixmap.height(), 32);
        // First pixel should be opaque red in RGBA
        assert_eq!(&pixmap.data()[0..4], &[255, 0, 0, 255]);

        let hbmp = pixmap_to_hbitmap(&pixmap).expect("should create HBITMAP");
        assert!(!hbmp.is_invalid());
    }

    #[test]
    fn renders_gzipped_svgz() {
        let svg = br##"<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40">
            <circle cx="20" cy="20" r="20" fill="#00ff00"/>
        </svg>"##;
        let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
        encoder.write_all(svg).unwrap();
        let svgz = encoder.finish().unwrap();

        let pixmap = render_svg_to_pixmap(&svgz, 40).expect("should render svgz");
        assert_eq!(pixmap.width(), 40);
        assert_eq!(pixmap.height(), 40);
        // Center pixel should be opaque green
        let idx = ((20 * 40 + 20) * 4) as usize;
        assert_eq!(&pixmap.data()[idx..idx + 4], &[0, 255, 0, 255]);
    }
}
