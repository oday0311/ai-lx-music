use super::{
    contracts::{DesktopAction, DesktopPlayerState},
    dispatch, fail, quit, restore_main, update, Change, Result,
};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Wry,
};
pub struct Tray {
    title: MenuItem<Wry>,
    toggle: MenuItem<Wry>,
    previous: MenuItem<Wry>,
    next: MenuItem<Wry>,
    lyrics: MenuItem<Wry>,
}
impl Tray {
    pub fn create(app: &AppHandle) -> Result<Self> {
        let item =
            |id: &str, text: &str, enabled| MenuItem::with_id(app, id, text, enabled, None::<&str>);
        let title = item("desktop-title", "暂无曲目", false).map_err(fail)?;
        let show = item("desktop-show", "显示主窗口", true).map_err(fail)?;
        let toggle = item("desktop-toggle", "播放", false).map_err(fail)?;
        let previous = item("desktop-previous", "上一首", false).map_err(fail)?;
        let next = item("desktop-next", "下一首", false).map_err(fail)?;
        let lyrics = item("desktop-lyrics-toggle", "显示桌面歌词", true).map_err(fail)?;
        let quit_item = item("desktop-quit", "退出", true).map_err(fail)?;
        let menu = Menu::with_items(
            app,
            &[
                &title, &show, &toggle, &previous, &next, &lyrics, &quit_item,
            ],
        )
        .map_err(fail)?;
        let icon = app
            .default_window_icon()
            .ok_or_else(|| fail("缺少托盘图标"))?;
        TrayIconBuilder::with_id("desktop")
            .icon(icon.clone())
            .menu(&menu)
            .on_menu_event(|app, event| {
                let id = event.id().as_ref();
                match id {
                    "desktop-show" => restore_main(app.clone()),
                    "desktop-toggle" => {
                        let _ = dispatch(app, DesktopAction::Toggle);
                    }
                    "desktop-previous" => {
                        let _ = dispatch(app, DesktopAction::Previous);
                    }
                    "desktop-next" => {
                        let _ = dispatch(app, DesktopAction::Next);
                    }
                    "desktop-lyrics-toggle" => {
                        let app = app.clone();
                        tauri::async_runtime::spawn_blocking(move || {
                            let _ = update(&app, Change::ToggleLyrics);
                        });
                    }
                    "desktop-quit" => quit(app.clone()),
                    _ => (),
                }
            })
            .build(app)
            .map_err(fail)?;
        Ok(Self {
            title,
            toggle,
            previous,
            next,
            lyrics,
        })
    }
    pub fn refresh(&self, p: &DesktopPlayerState, visible: bool) -> tauri::Result<()> {
        self.title.set_text(if p.title.is_empty() {
            "暂无曲目"
        } else {
            &p.title
        })?;
        self.toggle
            .set_text(if p.playing { "暂停" } else { "播放" })?;
        self.toggle.set_enabled(p.allows(DesktopAction::Toggle))?;
        self.previous
            .set_enabled(p.allows(DesktopAction::Previous))?;
        self.next.set_enabled(p.allows(DesktopAction::Next))?;
        self.lyrics.set_text(if visible {
            "隐藏桌面歌词"
        } else {
            "显示桌面歌词"
        })
    }
}
