use crate::error::{AppError, Result};
use std::path::{Path, PathBuf};
pub fn canonical_audio(path: &Path) -> Result<PathBuf> {
    let path = path.canonicalize().map_err(|e| AppError::new("FILE", e))?;
    let ext = path
        .extension()
        .and_then(|v| v.to_str())
        .unwrap_or("")
        .to_lowercase();
    if !path.is_file()
        || !["mp3", "wav", "flac", "m4a", "aac", "ogg", "opus"].contains(&ext.as_str())
    {
        return Err(AppError::new("FORMAT", "请选择支持的音频文件"));
    }
    Ok(path)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reject_non_audio() {
        let tmp = tempfile::tempdir().unwrap();
        let p = tmp.path().join("a.txt");
        std::fs::write(&p, "a").unwrap();
        assert!(canonical_audio(&p).is_err());
        assert!(canonical_audio(tmp.path()).is_err());
    }
}
