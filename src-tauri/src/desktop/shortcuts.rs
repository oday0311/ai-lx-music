use super::{contracts::DesktopAction, dispatch};
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

pub const KEYS: [&str; 3] = [
    "CommandOrControl+Alt+Space",
    "CommandOrControl+Alt+Left",
    "CommandOrControl+Alt+Right",
];
pub fn transition(
    owned: &mut Vec<&'static str>,
    enable: bool,
    mut change: impl FnMut(&'static str, bool) -> Result<(), String>,
) -> Result<(), String> {
    fn record(owned: &mut Vec<&'static str>, key: &'static str, enabled: bool) {
        if enabled {
            owned.push(key)
        } else {
            owned.retain(|k| *k != key)
        }
    }
    let mut changed = Vec::new();
    for key in KEYS {
        if owned.contains(&key) == enable {
            continue;
        }
        if let Err(mut error) = change(key, enable) {
            for prior in changed.into_iter().rev() {
                match change(prior, !enable) {
                    Ok(()) => record(owned, prior, !enable),
                    Err(e) => error.push_str(&format!("；无法恢复 {prior}：{e}")),
                }
            }
            return Err(error);
        }
        record(owned, key, enable);
        changed.push(key);
    }
    Ok(())
}
pub fn apply(app: &AppHandle, owned: &mut Vec<&'static str>, enable: bool) -> Result<(), String> {
    transition(owned, enable, |key, on| {
        let manager = app.global_shortcut();
        if !on {
            return manager.unregister(key).map_err(|e| format!("{key}：{e}"));
        }
        if manager.is_registered(key) {
            return Err(format!("快捷键已占用：{key}"));
        }
        manager
            .on_shortcut(key, move |app, _, event| {
                let active = app
                    .state::<super::Desktop>()
                    .status
                    .lock()
                    .unwrap()
                    .shortcuts_active;
                if let Some(action) = pressed_action(key, event.state, active) {
                    let _ = dispatch(app, action);
                }
            })
            .map_err(|e| format!("{key}：{e}"))
    })
}

fn pressed_action(key: &str, state: ShortcutState, active: bool) -> Option<DesktopAction> {
    if !active || state != ShortcutState::Pressed {
        return None;
    }
    match key {
        k if k == KEYS[0] => Some(DesktopAction::Toggle),
        k if k == KEYS[1] => Some(DesktopAction::Previous),
        k if k == KEYS[2] => Some(DesktopAction::Next),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn releases_and_partially_registered_keys_cannot_drive_playback() {
        for (key, action) in [
            ("CommandOrControl+Alt+Space", "toggle"),
            ("CommandOrControl+Alt+Left", "previous"),
            ("CommandOrControl+Alt+Right", "next"),
        ] {
            assert!(key
                .parse::<tauri_plugin_global_shortcut::Shortcut>()
                .is_ok());
            assert!(pressed_action(key, ShortcutState::Released, true).is_none());
            assert!(pressed_action(key, ShortcutState::Pressed, false).is_none());
            assert_eq!(
                serde_json::to_value(pressed_action(key, ShortcutState::Pressed, true)).unwrap(),
                action
            );
        }
        assert!(pressed_action("unrelated", ShortcutState::Pressed, true).is_none());
    }
}
