use crate::error::{AppError, Result};
use serde::{Deserialize, Serialize};
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub id: String,
    pub source: String,
    pub source_id: String,
    pub name: String,
    pub singer: String,
    pub album: String,
    pub duration: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub local_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub artwork: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lyric: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_data: Option<serde_json::Value>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Playlist {
    pub id: String,
    pub name: String,
    pub tracks: Vec<Track>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub volume: f64,
    pub theme: String,
    pub source_id: Option<String>,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct LibrarySnapshot {
    pub version: u32,
    pub playlists: Vec<Playlist>,
    pub settings: Settings,
}
impl Default for LibrarySnapshot {
    fn default() -> Self {
        Self {
            version: 1,
            playlists: vec![Playlist {
                id: "favorites".into(),
                name: "我喜欢的音乐".into(),
                tracks: vec![],
            }],
            settings: Settings {
                volume: 0.7,
                theme: "light".into(),
                source_id: None,
            },
        }
    }
}
impl LibrarySnapshot {
    pub fn validate(&self) -> Result<()> {
        let fail = || AppError::new("VALIDATION", "无效的歌单备份或设置");
        if self.version != 1
            || !self.settings.volume.is_finite()
            || !(0.0..=1.0).contains(&self.settings.volume)
            || !["light", "dark"].contains(&self.settings.theme.as_str())
            || self
                .settings
                .source_id
                .as_ref()
                .is_some_and(|s| s.len() > 200)
        {
            return Err(fail());
        }
        let mut ids = std::collections::HashSet::new();
        for p in &self.playlists {
            if p.id.is_empty()
                || p.id.len() > 200
                || !ids.insert(&p.id)
                || p.name.trim().is_empty()
                || p.name.chars().count() > 100
            {
                return Err(fail());
            }
            let mut tracks = std::collections::HashSet::new();
            for t in &p.tracks {
                if t.id.is_empty()
                    || t.id.len() > 512
                    || t.source_id.is_empty()
                    || t.source_id.len() > 512
                    || !["local", "kw", "kg", "tx", "wy", "mg"].contains(&t.source.as_str())
                    || !t.duration.is_finite()
                    || t.duration < 0.0
                    || !tracks.insert((&t.source, &t.source_id))
                {
                    return Err(fail());
                }
                if [&t.name, &t.singer, &t.album]
                    .iter()
                    .any(|v| v.chars().count() > 4096)
                    || t.local_path.as_ref().is_some_and(|v| v.len() > 4096)
                    || t.artwork.as_ref().is_some_and(|v| v.len() > 4096)
                    || t.lyric.as_ref().is_some_and(|v| v.len() > 300000)
                    || t.source_data.as_ref().is_some_and(|v| !v.is_object())
                {
                    return Err(fail());
                }
            }
        }
        Ok(())
    }
}
