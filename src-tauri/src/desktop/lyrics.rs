use super::settings::{self, Area, Position};
use tauri::{
    AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};
pub const LABEL: &str = "desktop-lyrics";

// Tao on macOS reports physical coordinates using the originating display's scale.
// Convert each input separately to the common AppKit point coordinate space.
fn layout_position(p: PhysicalPosition<i32>, scale: f64) -> Position {
    #[cfg(target_os = "macos")]
    let p = p.to_logical::<i32>(scale);
    #[cfg(not(target_os = "macos"))]
    let _ = scale;
    Position { x: p.x, y: p.y }
}
fn layout_size(s: PhysicalSize<u32>, scale: f64) -> (u32, u32) {
    #[cfg(target_os = "macos")]
    let s = s.to_logical::<u32>(scale);
    #[cfg(not(target_os = "macos"))]
    let _ = scale;
    (s.width, s.height)
}
fn native_position(p: Position) -> tauri::Position {
    #[cfg(target_os = "macos")]
    return tauri::LogicalPosition::new(p.x, p.y).into();
    #[cfg(not(target_os = "macos"))]
    return PhysicalPosition::new(p.x, p.y).into();
}
pub fn position(window: &WebviewWindow) -> tauri::Result<Position> {
    Ok(layout_position(
        window.outer_position()?,
        window.scale_factor()?,
    ))
}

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
    let size = layout_size(window.outer_size()?, window.scale_factor()?);
    let mut monitors = window.available_monitors()?;
    if let Some(primary) = window.primary_monitor()? {
        monitors.insert(0, primary);
    }
    let areas: Vec<_> = monitors
        .iter()
        .map(|m| {
            let r = m.work_area();
            let origin = layout_position(r.position, m.scale_factor());
            let (width, height) = layout_size(r.size, m.scale_factor());
            Area {
                x: origin.x,
                y: origin.y,
                width,
                height,
            }
        })
        .collect();
    if let Some(pos) = settings::place(saved, &areas, size) {
        window.set_position(native_position(pos))?;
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
    #[cfg(target_os = "macos")]
    #[test]
    fn restores_across_retina_and_standard_displays_in_both_directions() {
        // The external display starts at 1440 points. Work areas and saved window
        // positions are reported in the physical pixels of their originating screen.
        for (save_scale, open_scale, origin_px, screen_px, saved_px) in
            [(1.0, 2.0, 1440, 1920, 1800), (2.0, 1.0, 2880, 3840, 3600)]
        {
            let saved = layout_position(
                PhysicalPosition::new(saved_px, (90.0 * save_scale) as i32),
                save_scale,
            );
            let origin = layout_position(PhysicalPosition::new(origin_px, 0), save_scale);
            let (width, height) = layout_size(
                PhysicalSize::new(screen_px, (1080.0 * save_scale) as u32),
                save_scale,
            );
            let area = Area {
                x: origin.x,
                y: origin.y,
                width,
                height,
            };
            let size = layout_size(
                PhysicalSize::new((700.0 * open_scale) as u32, (140.0 * open_scale) as u32),
                open_scale,
            );
            // Tao converts the requested position using the window's pre-move scale.
            let restored = settings::place(Some(saved), &[area], size).unwrap();
            let actual = native_position(restored).to_logical::<i32>(open_scale);
            assert_eq!((actual.x, actual.y), (1800, 90));
            let edge = settings::place(Some(Position { x: 4000, y: 2000 }), &[area], size).unwrap();
            assert_eq!((edge.x, edge.y), (2660, 940));
        }
    }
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
