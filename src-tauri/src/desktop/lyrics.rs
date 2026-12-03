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
    show_without_activation(|v| window.set_focusable(v), || window.show())
}

fn show_without_activation(
    mut set_focusable: impl FnMut(bool) -> tauri::Result<()>,
    show: impl FnOnce() -> tauri::Result<()>,
) -> tauri::Result<()> {
    // macOS tries to make a window key when showing it. Restore keyboard eligibility
    // after that call so a subsequent user interaction can focus the lyrics.
    let shown = set_focusable(false).and_then(|()| show());
    let restored = set_focusable(true);
    match (shown, restored) {
        (Err(first), Err(second)) => {
            Err(std::io::Error::other(format!("{first}；无法恢复歌词窗口焦点：{second}")).into())
        }
        (Err(error), _) | (_, Err(error)) => Err(error),
        (Ok(()), Ok(())) => Ok(()),
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::Cell;
    #[test]
    fn showing_never_activates_but_allows_deliberate_focus_afterward() {
        let focusable = Cell::new(true);
        let active = Cell::new(false);
        for _ in 0..2 {
            show_without_activation(
                |v| {
                    focusable.set(v);
                    Ok(())
                },
                || {
                    active.set(focusable.get());
                    Ok(())
                },
            )
            .unwrap();
            assert!(!active.get());
            assert!(focusable.get());
        }
    }
    #[test]
    fn show_error_restores_keyboard_focusability() {
        let focusable = Cell::new(true);
        let error = show_without_activation(
            |v| {
                focusable.set(v);
                Ok(())
            },
            || {
                assert!(!focusable.get());
                Err(std::io::Error::other("show failure").into())
            },
        )
        .unwrap_err();
        assert!(error.to_string().contains("show failure"));
        assert!(focusable.get());
    }
}
