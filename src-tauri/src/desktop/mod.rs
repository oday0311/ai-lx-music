mod contracts;
mod settings;
mod shortcuts;

#[cfg(test)]
mod tests {
    use super::{contracts::*, settings::*, shortcuts::*};
    use std::collections::HashSet;
    #[test]
    fn label_is_checked_for_every_command() {
        for (cmd, lyrics) in [
            ("desktop_get_status", false),
            ("desktop_update_settings", false),
            ("desktop_publish_player", false),
            ("desktop_get_lyrics", true),
            ("desktop_player_action", true),
            ("desktop_hide_lyrics", true),
        ] {
            assert!(command_allowed("main", cmd));
            assert_eq!(command_allowed("desktop-lyrics", cmd), lyrics);
            assert!(!command_allowed("source-sandbox", cmd));
        }
        assert!(!command_allowed("main", "unknown"));
    }
    #[test]
    fn lyrics_capability_only_permits_dragging() {
        let cap: serde_json::Value =
            serde_json::from_str(include_str!("../../capabilities/desktop-lyrics.json")).unwrap();
        assert_eq!(
            cap["permissions"],
            serde_json::json!(["core:window:allow-start-dragging"])
        );
        for cmd in ["desktop_subscribe_lyrics", "desktop_unsubscribe_lyrics"] {
            assert!(command_allowed("desktop-lyrics", cmd));
            assert!(!command_allowed("main", cmd));
            assert!(!command_allowed("unknown", cmd));
        }
    }
    #[cfg(target_os = "macos")]
    #[test]
    fn legacy_physical_position_without_monitor_scale_uses_safe_default() {
        let old: DesktopSettings =
            serde_json::from_str(r#"{"lyricsPosition":{"x":3600,"y":140},"closeToTray":true}"#)
                .unwrap();
        assert!(old.close_to_tray);
        assert!(old.lyrics_position.is_none());
    }
    #[test]
    fn gates_and_snapshot_revision() {
        assert!(serde_json::from_str::<DesktopAction>("\"skip\"").is_err());
        let mut state = DesktopPlayerState::default();
        assert!(!state.allows(DesktopAction::Toggle));
        state.has_track = true;
        assert!(state.allows(DesktopAction::Toggle));
        state.loading = true;
        state.can_next = true;
        assert!(!state.allows(DesktopAction::Toggle));
        assert!(state.allows(DesktopAction::Next));
        assert!(!state.allows(DesktopAction::Previous));
        let mut snapshot = DesktopLyricsSnapshot::default();
        state.title = "歌".repeat(4096);
        snapshot.publish(state.clone()).unwrap();
        state.title.push('歌');
        assert!(snapshot.publish(state.clone()).is_err());
        assert_eq!(snapshot.revision, 1);
        state.title.clear();
        state.next_line = "x".repeat(4097);
        assert!(snapshot.publish(state).is_err());
        snapshot.publish(DesktopPlayerState::default()).unwrap();
        assert_eq!(snapshot.revision, 2);
    }
    #[test]
    fn real_preferences_survive_corruption_and_failed_write() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("desktop-settings.json");
        let (settings, err) = load(&path);
        assert!(err.is_none());
        assert_eq!(
            serde_json::to_value(&settings).unwrap(),
            serde_json::json!({(if cfg!(target_os="macos") {"lyricsPositionPoints"} else {"lyricsPosition"}):null,"closeToTray":false,"lyricsVisible":false,"globalShortcuts":false})
        );
        save(&path, &settings).unwrap();
        let before = std::fs::read(&path).unwrap();
        let failure = write_atomic(&path, |file| {
            use std::io::Write;
            file.write_all(b"partial")?;
            Err(std::io::Error::other("disk full"))
        });
        assert!(failure.is_err());
        assert_eq!(std::fs::read(&path).unwrap(), before);
        std::fs::write(&path, b"{broken").unwrap();
        assert!(load(&path).1.is_some());
        assert_eq!(std::fs::read(&path).unwrap(), b"{broken");
        assert!(
            serde_json::from_str::<DesktopSettingsPatch>(r#"{"lyricsPosition":null}"#).is_err()
        );
    }
    #[test]
    fn clamp_to_visible_work_area() {
        let area = Area {
            x: -1000,
            y: 24,
            width: 1000,
            height: 700,
        };
        assert_eq!(
            place(Some(Position { x: -1200, y: 900 }), &[area], (700, 140)),
            Some(Position { x: -1000, y: 584 })
        );
        let p = place(None, &[area], (700, 140)).unwrap();
        assert_eq!(p.x, -850);
        assert!((520..=584).contains(&p.y));
    }
    #[test]
    fn registration_conflict_preserves_unrelated_shortcuts() {
        let keys = std::cell::RefCell::new(HashSet::from(["unrelated"]));
        let mut owned = Vec::new();
        let result = transition(&mut owned, true, |key, enable| {
            if enable && key == KEYS[1] {
                return Err("key occupied".to_string());
            }
            if enable {
                keys.borrow_mut().insert(key);
            } else {
                keys.borrow_mut().remove(key);
            }
            Ok(())
        });
        assert!(result.is_err());
        assert!(owned.is_empty());
        assert_eq!(*keys.borrow(), HashSet::from(["unrelated"]));
    }
}

mod lyrics;
mod tray;
use crate::error::{AppError, Result};
use contracts::*;
use settings::*;
use std::{
    path::PathBuf,
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
};
use tauri::ipc::Channel;
use tauri::{
    AppHandle, Emitter, Manager, WebviewWindow, WebviewWindowBuilder, Window, WindowEvent,
};

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopStatus {
    settings: DesktopSettings,
    tray_available: bool,
    shortcuts_active: bool,
    error: Option<String>,
}
struct Desktop {
    path: PathBuf,
    status: Mutex<DesktopStatus>,
    player: Mutex<DesktopLyricsSnapshot>,
    subscriber: Mutex<Option<Channel<DesktopLyricsSnapshot>>>,
    // Acquired only by background operations. UI callbacks read status/player independently.
    owned: Mutex<Vec<&'static str>>,
    tray: Option<tray::Tray>,
    rendering: Mutex<()>,
    resource_error: Option<String>,
    read_warning: Mutex<Option<String>>,
    plugin_available: bool,
    move_sequence: AtomicU64,
}
fn fail(message: impl ToString) -> AppError {
    AppError::new("desktop", message)
}
fn authorize(w: &WebviewWindow, cmd: &str) -> Result<()> {
    if command_allowed(w.label(), cmd) {
        Ok(())
    } else {
        Err(AppError::new("forbidden", "此窗口不能调用桌面命令"))
    }
}
impl Desktop {
    fn status(&self) -> DesktopStatus {
        self.status.lock().unwrap().clone()
    }
    fn refresh(&self) -> Result<()> {
        let _rendering = self.rendering.lock().unwrap();
        self.render(self.status().settings.lyrics_visible)
    }
    fn render(&self, visible: bool) -> Result<()> {
        if let Some(tray) = &self.tray {
            let player = self.player.lock().unwrap().state.clone();
            tray.refresh(&player, visible).map_err(fail)?;
        }
        Ok(())
    }
    fn notify(&self, app: &AppHandle) {
        let _ = app.emit_to("main", "desktop-status", self.status());
    }
    fn base_error(&self) -> Option<String> {
        self.read_warning
            .lock()
            .unwrap()
            .as_deref()
            .map(|warning| join_error(self.resource_error.as_deref(), warning))
            .or_else(|| self.resource_error.clone())
    }
    fn report(&self, app: &AppHandle, message: &str) {
        self.status.lock().unwrap().error = Some(join_error(self.base_error().as_deref(), message));
        self.notify(app);
    }
}
fn join_error(base: Option<&str>, message: &str) -> String {
    base.map(|b| format!("{b}；{message}"))
        .unwrap_or_else(|| message.into())
}
pub fn dispatch(app: &AppHandle, action: DesktopAction) -> Result<()> {
    let d = app.state::<Desktop>();
    if !d.player.lock().unwrap().state.allows(action) {
        return Err(fail("当前不能执行此播放操作"));
    }
    app.emit_to("main", "desktop-player-action", action)
        .map_err(fail)
}
enum Change {
    Patch(DesktopSettingsPatch),
    ToggleLyrics,
}
fn update(app: &AppHandle, change: Change) -> Result<DesktopStatus> {
    let d = app.state::<Desktop>();
    let mut owned = d.owned.lock().unwrap();
    let before = d.status();
    let patch = match change {
        Change::Patch(p) => p,
        Change::ToggleLyrics => DesktopSettingsPatch {
            lyrics_visible: Some(!before.settings.lyrics_visible),
            ..Default::default()
        },
    };
    let set_keys = patch.global_shortcuts.is_some();
    let mut after = before.settings.patched(patch);
    let old_keys = owned.len() == shortcuts::KEYS.len();
    let mut effective = before.settings.lyrics_visible;
    let _rendering = d.rendering.lock().unwrap();
    let attempt = (|| -> Result<()> {
        if after.close_to_tray && d.tray.is_none() {
            return Err(fail("系统托盘不可用"));
        }
        if set_keys {
            if after.global_shortcuts && !d.plugin_available {
                return Err(fail("全局快捷键服务不可用"));
            }
            shortcuts::apply(app, &mut owned, after.global_shortcuts).map_err(fail)?;
        }
        if !after.lyrics_visible {
            if let Some(w) = app.get_webview_window(lyrics::LABEL) {
                if w.is_visible().map_err(fail)? {
                    after.lyrics_position = Some(lyrics::position(&w).map_err(fail)?);
                }
            }
        }
        commit_visibility(
            &mut effective,
            after.lyrics_visible,
            || lyrics::visible(app).map_err(fail),
            |visible| lyrics::set_visible(app, visible, after.lyrics_position).map_err(fail),
            |visible| d.render(visible),
            || settings::save(&d.path, &after).map_err(fail),
        )
    })();
    if let Err(mut e) = attempt {
        d.status.lock().unwrap().settings.lyrics_visible = effective;
        if set_keys && old_keys != (owned.len() == shortcuts::KEYS.len()) {
            if let Err(r) = shortcuts::apply(app, &mut owned, old_keys) {
                e.message.push_str(&format!("；快捷键恢复失败：{r}"));
            }
        }
        d.status.lock().unwrap().shortcuts_active = owned.len() == shortcuts::KEYS.len();
        d.report(app, &e.message);
        return Err(e);
    }
    d.read_warning.lock().unwrap().take();
    {
        let mut s = d.status.lock().unwrap();
        s.settings = after;
        s.shortcuts_active = owned.len() == shortcuts::KEYS.len();
        s.error = if s.settings.global_shortcuts && !s.shortcuts_active {
            before.error
        } else {
            d.resource_error.clone()
        };
    }
    d.notify(app);
    Ok(d.status())
}
#[tauri::command]
pub fn desktop_get_status(window: WebviewWindow, app: AppHandle) -> Result<DesktopStatus> {
    authorize(&window, "desktop_get_status")?;
    Ok(app.state::<Desktop>().status())
}
#[tauri::command]
pub async fn desktop_update_settings(
    window: WebviewWindow,
    app: AppHandle,
    patch: DesktopSettingsPatch,
) -> Result<DesktopStatus> {
    authorize(&window, "desktop_update_settings")?;
    tauri::async_runtime::spawn_blocking(move || update(&app, Change::Patch(patch)))
        .await
        .map_err(fail)?
}
#[tauri::command]
pub async fn desktop_publish_player(
    window: WebviewWindow,
    app: AppHandle,
    state: DesktopPlayerState,
) -> Result<()> {
    authorize(&window, "desktop_publish_player")?;
    let d = app.state::<Desktop>();
    let snapshot = {
        let mut p = d.player.lock().unwrap();
        p.publish(state)?;
        p.clone()
    };
    let channel = d.subscriber.lock().unwrap().clone();
    if let Some(channel) = channel {
        channel.send(snapshot).map_err(fail)?;
    }
    d.refresh()
}
#[tauri::command]
pub fn desktop_subscribe_lyrics(
    window: WebviewWindow,
    app: AppHandle,
    channel: Channel<DesktopLyricsSnapshot>,
) -> Result<DesktopLyricsSnapshot> {
    authorize(&window, "desktop_subscribe_lyrics")?;
    let desktop = app.state::<Desktop>();
    desktop.subscriber.lock().unwrap().replace(channel);
    let initial = desktop.player.lock().unwrap().clone();
    Ok(initial)
}
#[tauri::command]
pub fn desktop_unsubscribe_lyrics(
    window: WebviewWindow,
    app: AppHandle,
    channel_id: u32,
) -> Result<()> {
    authorize(&window, "desktop_unsubscribe_lyrics")?;
    let desktop = app.state::<Desktop>();
    desktop
        .subscriber
        .lock()
        .unwrap()
        .take_if(|channel| channel.id() == channel_id);
    Ok(())
}
#[tauri::command]
pub fn desktop_get_lyrics(window: WebviewWindow, app: AppHandle) -> Result<DesktopLyricsSnapshot> {
    authorize(&window, "desktop_get_lyrics")?;
    let snapshot = app.state::<Desktop>().player.lock().unwrap().clone();
    Ok(snapshot)
}
#[tauri::command]
pub fn desktop_player_action(
    window: WebviewWindow,
    app: AppHandle,
    action: DesktopAction,
) -> Result<()> {
    authorize(&window, "desktop_player_action")?;
    dispatch(&app, action)
}
#[tauri::command]
pub async fn desktop_hide_lyrics(window: WebviewWindow, app: AppHandle) -> Result<()> {
    authorize(&window, "desktop_hide_lyrics")?;
    tauri::async_runtime::spawn_blocking(move || hide(&app))
        .await
        .map_err(fail)?
}
fn hide(app: &AppHandle) -> Result<()> {
    update(
        app,
        Change::Patch(DesktopSettingsPatch {
            lyrics_visible: Some(false),
            ..Default::default()
        }),
    )
    .map(|_| ())
}

pub fn setup(app: &AppHandle, path: PathBuf) {
    let (mut settings, read_warning) = settings::load(&path);
    let mut errors = None;
    let tray = tray::Tray::create(app)
        .map_err(|e| {
            errors = Some(join_error(
                errors.as_deref(),
                &format!("托盘不可用：{}", e.message),
            ));
        })
        .ok();
    if tray.is_none() {
        settings.close_to_tray = false;
    }
    let plugin_available = match app.plugin(tauri_plugin_global_shortcut::Builder::new().build()) {
        Ok(()) => true,
        Err(e) => {
            errors = Some(join_error(
                errors.as_deref(),
                &format!("快捷键服务不可用：{e}"),
            ));
            false
        }
    };
    let status = DesktopStatus {
        settings,
        tray_available: tray.is_some(),
        shortcuts_active: false,
        error: read_warning
            .as_ref()
            .map(|w| join_error(errors.as_deref(), w))
            .or_else(|| errors.clone()),
    };
    app.manage(Desktop {
        path,
        status: Mutex::new(status),
        player: Default::default(),
        subscriber: Default::default(),
        owned: Default::default(),
        tray,
        rendering: Default::default(),
        resource_error: errors,
        read_warning: Mutex::new(read_warning),
        plugin_available,
        move_sequence: AtomicU64::new(0),
    });
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let d = app.state::<Desktop>();
        let mut owned = d.owned.lock().unwrap();
        let status = d.status();
        let mut errors = d.base_error();
        if d.plugin_available && status.settings.global_shortcuts {
            if let Err(e) = shortcuts::apply(&app, &mut owned, true) {
                errors = Some(join_error(errors.as_deref(), &e));
            }
        }
        let mut visible = status.settings.lyrics_visible;
        if visible {
            if let Err(e) = lyrics::set_visible(&app, true, status.settings.lyrics_position) {
                visible = false;
                errors = Some(join_error(
                    errors.as_deref(),
                    &format!("歌词窗口不可用：{e}"),
                ));
            }
        }
        {
            let mut s = d.status.lock().unwrap();
            s.shortcuts_active = owned.len() == shortcuts::KEYS.len();
            s.settings.lyrics_visible = visible;
            s.error = errors;
        }
        if let Err(e) = d.refresh() {
            d.report(&app, &e.message);
        }
        d.notify(&app);
    });
}
pub fn restore_main(app: AppHandle) {
    tauri::async_runtime::spawn_blocking(move || {
        let result = (|| -> Result<()> {
            let w = match app.get_webview_window("main") {
                Some(w) => w,
                None => {
                    let config = app
                        .config()
                        .app
                        .windows
                        .iter()
                        .find(|w| w.label == "main")
                        .ok_or_else(|| fail("缺少主窗口配置"))?;
                    WebviewWindowBuilder::from_config(&app, config)
                        .map_err(fail)?
                        .build()
                        .map_err(fail)?
                }
            };
            w.unminimize().map_err(fail)?;
            w.show().map_err(fail)?;
            w.set_focus().map_err(fail)
        })();
        if let Err(e) = result {
            app.state::<Desktop>().report(&app, &e.message);
        }
    });
}
pub fn window_event(window: &Window, event: &WindowEvent) {
    let app = window.app_handle();
    let Some(d) = app.try_state::<Desktop>() else {
        return;
    };
    match (window.label(), event) {
        ("main", WindowEvent::CloseRequested { api, .. }) => {
            let status = d.status();
            if status.tray_available && status.settings.close_to_tray && window.hide().is_ok() {
                api.prevent_close();
            } else {
                api.prevent_close();
                quit(app.clone());
            }
        }
        (lyrics::LABEL, WindowEvent::CloseRequested { api, .. }) => {
            api.prevent_close();
            let app = app.clone();
            tauri::async_runtime::spawn_blocking(move || {
                let _ = hide(&app);
            });
        }
        (lyrics::LABEL, WindowEvent::Destroyed) => {
            d.subscriber.lock().unwrap().take();
        }
        (lyrics::LABEL, WindowEvent::Moved(_)) => {
            let sequence = d.move_sequence.fetch_add(1, Ordering::Relaxed) + 1;
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(120)).await;
                if app.state::<Desktop>().move_sequence.load(Ordering::Relaxed) == sequence {
                    tauri::async_runtime::spawn_blocking(move || persist_position(&app));
                }
            });
        }
        _ => (),
    }
}
fn quit(app: AppHandle) {
    tauri::async_runtime::spawn_blocking(move || {
        persist_position(&app);
        app.exit(0);
    });
}
fn persist_position(app: &AppHandle) {
    let d = app.state::<Desktop>();
    let _transaction = d.owned.lock().unwrap();
    let s = d.status().settings;
    if !s.lyrics_visible {
        return;
    }
    let Some(w) = app.get_webview_window(lyrics::LABEL) else {
        return;
    };
    let p = match lyrics::position(&w) {
        Ok(p) => p,
        Err(e) => {
            d.report(app, &e.to_string());
            return;
        }
    };
    if s.lyrics_position == Some(p) {
        return;
    }
    match settings::save_position(&d.path, p) {
        Ok(()) => {
            d.status.lock().unwrap().settings.lyrics_position = Some(p);
            d.notify(app);
        }
        Err(e) => d.report(app, &e.to_string()),
    }
}

fn commit_visibility(
    effective: &mut bool,
    desired: bool,
    read: impl Fn() -> Result<bool>,
    mut set: impl FnMut(bool) -> Result<()>,
    mut refresh: impl FnMut(bool) -> Result<()>,
    save: impl FnOnce() -> Result<()>,
) -> Result<()> {
    let old = read()?;
    *effective = old;
    let changed = old != desired;
    let result = (|| {
        if changed {
            set(desired)?;
            *effective = desired;
        }
        refresh(desired)?;
        save()
    })();
    if let Err(mut error) = result {
        if changed {
            if let Err(recovery) = set(old) {
                error
                    .message
                    .push_str(&format!("；歌词恢复失败：{}", recovery.message));
                match read() {
                    Ok(visible) => *effective = visible,
                    Err(query) => error
                        .message
                        .push_str(&format!("；无法读取歌词状态：{}", query.message)),
                }
            } else {
                *effective = old;
            }
        }
        if let Err(recovery) = refresh(*effective) {
            error
                .message
                .push_str(&format!("；托盘恢复失败：{}", recovery.message));
        }
        return Err(error);
    }
    *effective = desired;
    Ok(())
}

#[cfg(test)]
mod transaction_tests {
    use super::*;
    use std::cell::Cell;
    #[test]
    fn menu_failure_after_show_preserves_disk_and_restores_window() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("desktop-settings.json");
        let mut new = DesktopSettings::default();
        settings::save(&path, &new).unwrap();
        new.lyrics_visible = true;
        let shown = Cell::new(false);
        let menu = Cell::new(false);
        let mut reported = false;
        let result = commit_visibility(
            &mut reported,
            true,
            || Ok(shown.get()),
            |v| {
                shown.set(v);
                Ok(())
            },
            |v| {
                menu.set(v);
                if v {
                    assert!(shown.get());
                    Err(fail("menu error"))
                } else {
                    Ok(())
                }
            },
            || settings::save(&path, &new).map_err(fail),
        );
        assert!(result.is_err());
        assert!(!settings::load(&path).0.lyrics_visible);
        assert!(!reported && !shown.get() && !menu.get());
    }
    #[test]
    fn failed_query_after_failed_rollback_keeps_last_confirmed_visibility() {
        for desired in [true, false] {
            let read_once = Cell::new(false);
            let mut reported = !desired;
            let menu = Cell::new(!desired);
            let error = commit_visibility(
                &mut reported,
                desired,
                || {
                    if read_once.replace(true) {
                        Err(fail("query failed"))
                    } else {
                        Ok(!desired)
                    }
                },
                |show| {
                    if show == desired {
                        Ok(())
                    } else {
                        Err(fail("rollback failed"))
                    }
                },
                |show| {
                    menu.set(show);
                    Ok(())
                },
                || Err(fail("write failed")),
            )
            .unwrap_err();
            assert_eq!(reported, desired);
            assert_eq!(menu.get(), desired);
            for reason in ["write failed", "rollback failed", "query failed"] {
                assert!(error.message.contains(reason));
            }
        }
    }
    fn rollback_failure(old: bool) {
        let shown = Cell::new(old);
        let menu = Cell::new(old);
        let mut reported = old;
        let result = commit_visibility(
            &mut reported,
            !old,
            || Ok(shown.get()),
            |v| {
                if v == old {
                    return Err(fail("rollback error"));
                }
                shown.set(v);
                Ok(())
            },
            |v| {
                menu.set(v);
                Ok(())
            },
            || Err(fail("disk error")),
        );
        let message = result.unwrap_err().message;
        assert_eq!(reported, shown.get());
        assert_eq!(menu.get(), shown.get());
        assert_eq!(reported, !old);
        assert!(message.contains("disk error") && message.contains("rollback error"));
    }
    #[test]
    fn failed_reshow_reports_hidden_window() {
        rollback_failure(true);
    }
    #[test]
    fn failed_rehide_reports_visible_window() {
        rollback_failure(false);
    }
}
