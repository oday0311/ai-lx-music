use crate::{
    error::{AppError, Result},
    models::LibrarySnapshot,
};
use rusqlite::{params, Connection};
use std::path::Path;
pub struct Database {
    connection: Connection,
}
impl Database {
    pub fn open(path: &Path) -> Result<Self> {
        let connection = Connection::open(path).map_err(|e| AppError::new("DATABASE", e))?;
        connection.execute_batch("PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS snapshot (id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS media_grant (path TEXT PRIMARY KEY); CREATE TABLE IF NOT EXISTS source_script (id INTEGER PRIMARY KEY CHECK(id=1), script TEXT NOT NULL);").map_err(|e|AppError::new("DATABASE",e))?;
        Ok(Self { connection })
    }
    pub fn load(&self) -> Result<LibrarySnapshot> {
        let mut stmt = self
            .connection
            .prepare("SELECT version,data FROM snapshot WHERE id=1")
            .map_err(|e| AppError::new("DATABASE", e))?;
        let mut rows = stmt.query([]).map_err(|e| AppError::new("DATABASE", e))?;
        if let Some(row) = rows.next().map_err(|e| AppError::new("DATABASE", e))? {
            let version: u32 = row.get(0).map_err(|e| AppError::new("DATABASE", e))?;
            if version != 1 {
                return Err(AppError::new("VERSION", "数据库版本不支持"));
            }
            let data: String = row.get(1).map_err(|e| AppError::new("DATABASE", e))?;
            let value: LibrarySnapshot =
                serde_json::from_str(&data).map_err(|e| AppError::new("DATABASE", e))?;
            value.validate()?;
            Ok(value)
        } else {
            Ok(LibrarySnapshot::default())
        }
    }
    pub fn save(&mut self, snapshot: &LibrarySnapshot) -> Result<()> {
        snapshot.validate()?;
        let data = serde_json::to_string(snapshot).map_err(|e| AppError::new("VALIDATION", e))?;
        if data.len() > 16 * 1024 * 1024 {
            return Err(AppError::new("SIZE", "数据超过 16 MB"));
        }
        let tx = self
            .connection
            .transaction()
            .map_err(|e| AppError::new("DATABASE", e))?;
        tx.execute("INSERT INTO snapshot(id,version,data) VALUES(1,1,?1) ON CONFLICT(id) DO UPDATE SET version=1,data=excluded.data", params![data]).map_err(|e|AppError::new("DATABASE",e))?;
        tx.commit().map_err(|e| AppError::new("DATABASE", e))?;
        Ok(())
    }
    pub fn grant(&self, path: &str) -> Result<()> {
        self.connection
            .execute(
                "INSERT OR IGNORE INTO media_grant(path) VALUES(?1)",
                params![path],
            )
            .map_err(|e| AppError::new("DATABASE", e))?;
        Ok(())
    }
    pub fn grants(&self) -> Result<Vec<String>> {
        let mut stmt = self
            .connection
            .prepare("SELECT path FROM media_grant")
            .map_err(|e| AppError::new("DATABASE", e))?;
        let rows = stmt
            .query_map([], |r| r.get(0))
            .map_err(|e| AppError::new("DATABASE", e))?;
        rows.collect::<std::result::Result<Vec<String>, _>>()
            .map_err(|e| AppError::new("DATABASE", e))
    }
    pub fn has_grant(&self, path: &str) -> Result<bool> {
        self.connection
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM media_grant WHERE path=?1)",
                params![path],
                |r| r.get(0),
            )
            .map_err(|e| AppError::new("DATABASE", e))
    }
    pub fn script(&self) -> Result<Option<String>> {
        use rusqlite::OptionalExtension;
        self.connection
            .query_row("SELECT script FROM source_script WHERE id=1", [], |r| {
                r.get(0)
            })
            .optional()
            .map_err(|e| AppError::new("DATABASE", e))
    }
    pub fn save_script(&self, script: &str) -> Result<()> {
        self.connection.execute("INSERT INTO source_script(id,script) VALUES(1,?1) ON CONFLICT(id) DO UPDATE SET script=excluded.script",params![script]).map_err(|e|AppError::new("DATABASE",e))?;
        Ok(())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reopen_and_invalid_save() {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("test.db");
        let mut db = Database::open(&path).unwrap();
        let mut data = LibrarySnapshot::default();
        data.playlists[0].name = "测试".into();
        db.save(&data).unwrap();
        drop(db);
        let mut db = Database::open(&path).unwrap();
        assert_eq!(db.load().unwrap(), data);
        let mut bad = data.clone();
        bad.settings.volume = 2.0;
        assert!(db.save(&bad).is_err());
        assert_eq!(db.load().unwrap(), data);
    }
    #[test]
    fn grants_are_separate_from_backups() {
        let tmp = tempfile::tempdir().unwrap();
        let db = Database::open(&tmp.path().join("test.db")).unwrap();
        assert!(!db.has_grant("/file.mp3").unwrap());
        db.grant("/file.mp3").unwrap();
        assert!(db.has_grant("/file.mp3").unwrap());
    }
}
