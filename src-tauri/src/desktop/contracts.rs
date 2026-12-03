use crate::error::{AppError, Result};
use serde::{Deserialize, Serialize};

pub fn command_allowed(label: &str, command: &str) -> bool {
    match command {
        "desktop_get_status" | "desktop_update_settings" | "desktop_publish_player" => {
            label == "main"
        }
        "desktop_get_lyrics" | "desktop_player_action" | "desktop_hide_lyrics" => {
            matches!(label, "main" | "desktop-lyrics")
        }
        _ => false,
    }
}
#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DesktopAction {
    Toggle,
    Previous,
    Next,
}
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LyricStatus {
    #[default]
    Idle,
    Loading,
    Ready,
    Empty,
    Error,
}
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DesktopPlayerState {
    pub track_id: String,
    pub title: String,
    pub singer: String,
    pub playing: bool,
    pub loading: bool,
    pub can_previous: bool,
    pub can_next: bool,
    pub current_line: String,
    pub next_line: String,
    pub lyric_status: LyricStatus,
}
impl DesktopPlayerState {
    pub fn allows(&self, action: DesktopAction) -> bool {
        !self.track_id.is_empty()
            && match action {
                DesktopAction::Toggle => !self.loading,
                DesktopAction::Previous => self.can_previous,
                DesktopAction::Next => self.can_next,
            }
    }
}
#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopLyricsSnapshot {
    pub revision: u64,
    pub state: DesktopPlayerState,
}
impl DesktopLyricsSnapshot {
    pub fn publish(&mut self, state: DesktopPlayerState) -> Result<()> {
        if state.track_id.chars().nth(1024).is_some()
            || [
                &state.title,
                &state.singer,
                &state.current_line,
                &state.next_line,
            ]
            .iter()
            .any(|s| s.chars().nth(4096).is_some())
        {
            return Err(AppError::new("desktop-state", "播放器状态文本过长"));
        }
        self.revision = self
            .revision
            .checked_add(1)
            .ok_or_else(|| AppError::new("desktop-state", "版本号超出范围"))?;
        self.state = state;
        Ok(())
    }
}
