use super::settings::{self, Area, Position};
use tauri::{AppHandle, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder};
pub const LABEL: &str = "desktop-lyrics";

pub fn visible(app: &AppHandle) -> tauri::Result<bool> {
    app.get_webview_window(LABEL)
        .map(|w| w.is_visible())
        .unwrap_or(Ok(false))
}
/// Called from a background task. WebView creation can synchronously dispatch to the UI thread.
pub fn set_visible(app: &AppHandle, show: bool, saved: Option<Position>) -> tauri::Result<()> {
    let window = match app.get_webview_window(LABEL) {
        Some(w) => w,
        None if !show => return Ok(()),
        None => WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("lyrics.html".into()))
            .title("桌面歌词")
            .inner_size(700., 140.)
            .min_inner_size(360., 110.)
            .visible(false)
            .focused(false)
            .focusable(false)
            .decorations(false)
            .always_on_top(true)
            .resizable(true)
            .build()?,
    };
    if !show {
        return window.hide();
    }
    let size = window.outer_size()?;
    let mut monitors = window.available_monitors()?;
    if let Some(primary) = window.primary_monitor()? {
        monitors.insert(0, primary);
    }
    let areas: Vec<_> = monitors
        .iter()
        .map(|m| {
            let r = m.work_area();
            Area {
                x: r.position.x,
                y: r.position.y,
                width: r.size.width,
                height: r.size.height,
            }
        })
        .collect();
    if let Some(pos) = settings::place(saved, &areas, (size.width, size.height)) {
        window.set_position(PhysicalPosition::new(pos.x, pos.y))?;
    }
    window.show()
}
