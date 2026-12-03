use serde::{Deserialize, Serialize};
use std::{fs, io, path::Path};
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Position {
    pub x: i32,
    pub y: i32,
}
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct DesktopSettings {
    pub close_to_tray: bool,
    pub global_shortcuts: bool,
    pub lyrics_visible: bool,
    // Legacy macOS positions lack a monitor scale. Preserve the other settings and
    // fall back to the default visible location until a position in points is saved.
    #[cfg_attr(target_os = "macos", serde(rename = "lyricsPositionPoints"))]
    pub lyrics_position: Option<Position>,
}
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DesktopSettingsPatch {
    pub close_to_tray: Option<bool>,
    pub global_shortcuts: Option<bool>,
    pub lyrics_visible: Option<bool>,
}
impl DesktopSettings {
    pub fn patched(&self, p: DesktopSettingsPatch) -> Self {
        Self {
            close_to_tray: p.close_to_tray.unwrap_or(self.close_to_tray),
            global_shortcuts: p.global_shortcuts.unwrap_or(self.global_shortcuts),
            lyrics_visible: p.lyrics_visible.unwrap_or(self.lyrics_visible),
            ..self.clone()
        }
    }
}
pub fn load(path: &Path) -> (DesktopSettings, Option<String>) {
    let result =
        fs::File::open(path).and_then(|f| serde_json::from_reader(f).map_err(io::Error::other));
    match result {
        Ok(s) => (s, None),
        Err(e) if e.kind() == io::ErrorKind::NotFound => (Default::default(), None),
        Err(e) => (Default::default(), Some(format!("无法读取桌面设置：{e}"))),
    }
}
pub fn save(path: &Path, settings: &DesktopSettings) -> io::Result<()> {
    write_atomic(path, |f| {
        serde_json::to_writer_pretty(f, settings).map_err(io::Error::other)
    })
}
pub(super) fn write_atomic(
    path: &Path,
    write: impl FnOnce(&mut fs::File) -> io::Result<()>,
) -> io::Result<()> {
    let mut tmp = tempfile::NamedTempFile::new_in(path.parent().unwrap_or(Path::new(".")))?;
    write(tmp.as_file_mut())?;
    tmp.as_file().sync_all()?;
    tmp.persist(path)?;
    Ok(())
}
#[derive(Copy, Clone)]
pub struct Area {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}
pub fn place(saved: Option<Position>, areas: &[Area], size: (u32, u32)) -> Option<Position> {
    let mut best = None;
    for a in areas {
        let max_x = i64::from(a.x) + i64::from(a.width.saturating_sub(size.0));
        let max_y = i64::from(a.y) + i64::from(a.height.saturating_sub(size.1));
        let (x, y) = saved
            .map(|p| (i64::from(p.x), i64::from(p.y)))
            .unwrap_or(((i64::from(a.x) + max_x) / 2, max_y - 32));
        let cx = x.clamp(a.x.into(), max_x.min(i32::MAX.into()));
        let cy = y.clamp(a.y.into(), max_y.min(i32::MAX.into()));
        let dist = i128::from(x - cx).pow(2) + i128::from(y - cy).pow(2);
        if best.is_none_or(|(d, _)| dist < d) {
            best = Some((
                dist,
                Position {
                    x: cx as i32,
                    y: cy as i32,
                },
            ));
        }
        if saved.is_none() {
            break;
        }
    }
    best.map(|(_, p)| p)
}

pub fn save_position(path: &Path, position: Position) -> io::Result<()> {
    let mut disk: DesktopSettings =
        serde_json::from_reader(fs::File::open(path)?).map_err(io::Error::other)?;
    disk.lyrics_position = Some(position);
    save(path, &disk)
}

#[cfg(test)]
mod move_tests {
    use super::*;
    #[test]
    fn moving_after_failed_rollback_only_changes_persisted_position() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("desktop-settings.json");
        let position = Position { x: 12, y: 450 };
        save(
            &path,
            &DesktopSettings {
                global_shortcuts: true,
                lyrics_visible: false,
                ..Default::default()
            },
        )
        .unwrap();
        save_position(&path, position).unwrap();
        let (disk, error) = load(&path);
        assert!(error.is_none());
        assert!(disk.global_shortcuts);
        assert!(!disk.lyrics_visible);
        assert_eq!(disk.lyrics_position, Some(position));
    }
}
