//! Window-only OCR. No screen DC, image files or remote inference.
use windows::{
    Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap},
    Media::Ocr::OcrEngine,
    Storage::Streams::DataWriter,
    Win32::{
        Foundation::{HWND, RECT},
        Graphics::Gdi::*,
        Storage::Xps::{PrintWindow, PRINT_WINDOW_FLAGS},
        UI::WindowsAndMessaging::GetWindowRect,
    },
};

pub struct Word {
    pub text: String,
    x: i32,
    y: i32,
}
impl Word {
    pub fn inside(&self, r: RECT) -> bool {
        self.x >= r.left && self.x < r.right && self.y >= r.top && self.y < r.bottom
    }
}
pub unsafe fn capture(hwnd: HWND, limit: RECT) -> Result<(Vec<Word>, String, RECT), String> {
    let mut rect = RECT::default();
    GetWindowRect(hwnd, &mut rect).map_err(crate::error)?;
    let (w, h) = (rect.right - rect.left, rect.bottom - rect.top);
    if !(1..=4096).contains(&w) || !(1..=4096).contains(&h) {
        return Err("OCR_SIZE".into());
    }
    let mut info = BITMAPINFO::default();
    info.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
    info.bmiHeader.biWidth = w;
    info.bmiHeader.biHeight = -h;
    info.bmiHeader.biPlanes = 1;
    info.bmiHeader.biBitCount = 32;
    let mut bits = std::ptr::null_mut();
    let bitmap =
        CreateDIBSection(None, &info, DIB_RGB_COLORS, &mut bits, None, 0).map_err(crate::error)?;
    let dc = CreateCompatibleDC(None);
    if dc.is_invalid() {
        let _ = DeleteObject(bitmap.into());
        return Err("OCR_DC".into());
    }
    let old = SelectObject(dc, bitmap.into());
    let pixels = if !old.is_invalid()
        && PrintWindow(hwnd, dc, PRINT_WINDOW_FLAGS(2)).as_bool()
        && !bits.is_null()
    {
        GdiFlush().ok().ok();
        let mut data = std::slice::from_raw_parts(bits.cast::<u8>(), (w * h * 4) as usize).to_vec();
        for (i, p) in data.chunks_exact_mut(4).enumerate() {
            let x = rect.left + i as i32 % w;
            let y = rect.top + i as i32 / w;
            if x < limit.left || x >= limit.right || y < limit.top || y >= limit.bottom {
                p.fill(0)
            }
            p[3] = 255;
        }
        Some(data)
    } else {
        None
    };
    let _ = SelectObject(dc, old);
    let _ = DeleteDC(dc);
    let _ = DeleteObject(bitmap.into());
    use base64::{engine::general_purpose::STANDARD, Engine};
    let mut data = pixels.ok_or("OCR_WINDOW")?;
    let words = recognize(&data, rect, w, h).unwrap_or_default();
    for p in data.chunks_exact_mut(4) {
        p.swap(0, 2)
    }
    let mut buf = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut buf, w as u32, h as u32);
        enc.set_color(png::ColorType::Rgba);
        enc.set_depth(png::BitDepth::Eight);
        enc.write_header()
            .map_err(crate::error)?
            .write_image_data(&data)
            .map_err(crate::error)?;
    }
    Ok((
        words,
        format!("data:image/png;base64,{}", STANDARD.encode(buf)),
        rect,
    ))
}
fn recognize(pixels: &[u8], rect: RECT, w: i32, h: i32) -> windows::core::Result<Vec<Word>> {
    let engine = OcrEngine::TryCreateFromUserProfileLanguages()?;
    let writer = DataWriter::new()?;
    writer.WriteBytes(pixels)?;
    let image = SoftwareBitmap::CreateCopyFromBuffer(
        &writer.DetachBuffer()?,
        BitmapPixelFormat::Bgra8,
        w,
        h,
    )?;
    let result = engine.RecognizeAsync(&image)?.join()?;
    let mut found = Vec::new();
    for line in result.Lines()? {
        for word in line.Words()? {
            let b = word.BoundingRect()?;
            found.push(Word {
                text: word.Text()?.to_string(),
                x: rect.left + (b.X + b.Width / 2.) as i32,
                y: rect.top + (b.Y + b.Height / 2.) as i32,
            });
        }
    }
    Ok(found)
}
