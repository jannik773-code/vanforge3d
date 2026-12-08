//! Sichere lokale Dateiablage für Projektdateien.
//!
//! Regeln:
//! * Es wird nur gültiges JSON geschrieben.
//! * Schreiben erfolgt atomar (temporäre Datei + Umbenennen).
//! * Vor dem Überschreiben wird die bisherige Datei als `.bak` gesichert –
//!   aber NUR, wenn sie selbst gültiges JSON ist. Eine beschädigte Datei
//!   überschreibt also nie die letzte gültige Sicherung.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

pub const MAX_AUTOSAVES: usize = 10;

fn is_valid_json(text: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(text).is_ok()
}

fn backup_path(path: &Path) -> PathBuf {
    let mut p = path.as_os_str().to_owned();
    p.push(".bak");
    PathBuf::from(p)
}

pub fn write_atomic(path: &Path, contents: &[u8]) -> Result<(), String> {
    let dir = path.parent().filter(|d| !d.as_os_str().is_empty()).unwrap_or_else(|| Path::new("."));
    fs::create_dir_all(dir).map_err(|e| format!("Ordner {} kann nicht angelegt werden: {e}", dir.display()))?;
    let file_name = path.file_name().ok_or_else(|| "Ungültiger Dateiname".to_string())?;
    let mut tmp_name = file_name.to_owned();
    tmp_name.push(".tmp");
    let tmp = dir.join(tmp_name);
    {
        let mut f = fs::File::create(&tmp).map_err(|e| format!("Datei {} kann nicht erstellt werden: {e}", tmp.display()))?;
        f.write_all(contents).map_err(|e| format!("Schreibfehler: {e}"))?;
        f.sync_all().map_err(|e| format!("Schreibfehler (sync): {e}"))?;
    }
    fs::rename(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("Datei {} kann nicht ersetzt werden: {e}", path.display())
    })
}

/// Speichert ein Projekt (JSON) mit Sicherungskopie der vorherigen gültigen Version.
pub fn save_project(path: &Path, contents: &str) -> Result<(), String> {
    if !is_valid_json(contents) {
        return Err("Interner Fehler: Projektdaten sind kein gültiges JSON – nichts wurde geschrieben.".into());
    }
    if path.exists() {
        if let Ok(old) = fs::read_to_string(path) {
            if is_valid_json(&old) {
                write_atomic(&backup_path(path), old.as_bytes())?;
            }
        }
    }
    write_atomic(path, contents.as_bytes())
}

pub fn load_project(path: &Path) -> Result<String, String> {
    let text = fs::read_to_string(path).map_err(|e| format!("Datei {} kann nicht gelesen werden: {e}", path.display()))?;
    if !is_valid_json(&text) {
        let bak = backup_path(path);
        let hint = if bak.exists() { format!(" Eine Sicherung liegt unter {}.", bak.display()) } else { String::new() };
        return Err(format!("Die Datei ist beschädigt (kein gültiges JSON).{hint}"));
    }
    Ok(text)
}

/// Rotierende automatische Sicherungen im App-Datenordner.
pub fn write_autosave(dir: &Path, contents: &str, stamp: u128) -> Result<PathBuf, String> {
    if !is_valid_json(contents) {
        return Err("Autosave verworfen: kein gültiges JSON.".into());
    }
    let dir = dir.join("autosave");
    fs::create_dir_all(&dir).map_err(|e| format!("Autosave-Ordner: {e}"))?;
    let path = dir.join(format!("autosave-{stamp}.vanforge"));
    write_atomic(&path, contents.as_bytes())?;
    let mut files: Vec<PathBuf> = fs::read_dir(&dir)
        .map_err(|e| e.to_string())?
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.file_name().and_then(|n| n.to_str()).map(|n| n.starts_with("autosave-") && n.ends_with(".vanforge")).unwrap_or(false))
        .collect();
    files.sort();
    while files.len() > MAX_AUTOSAVES {
        let old = files.remove(0);
        let _ = fs::remove_file(old);
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn save_creates_backup_of_valid_previous_version() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("a.vanforge");
        save_project(&p, r#"{"v":1}"#).unwrap();
        save_project(&p, r#"{"v":2}"#).unwrap();
        assert_eq!(fs::read_to_string(&p).unwrap(), r#"{"v":2}"#);
        assert_eq!(fs::read_to_string(backup_path(&p)).unwrap(), r#"{"v":1}"#);
    }

    #[test]
    fn corrupt_file_never_overwrites_backup() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("a.vanforge");
        save_project(&p, r#"{"v":1}"#).unwrap();
        save_project(&p, r#"{"v":2}"#).unwrap();
        fs::write(&p, "{kaputt").unwrap();
        save_project(&p, r#"{"v":3}"#).unwrap();
        assert_eq!(fs::read_to_string(backup_path(&p)).unwrap(), r#"{"v":1}"#);
        assert!(load_project(&p).is_ok());
    }

    #[test]
    fn rejects_invalid_json() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("a.vanforge");
        assert!(save_project(&p, "nope").is_err());
        assert!(!p.exists());
        fs::write(&p, "nope").unwrap();
        assert!(load_project(&p).unwrap_err().contains("beschädigt"));
    }

    #[test]
    fn autosave_rotates() {
        let d = tempfile::tempdir().unwrap();
        for i in 0..15u128 {
            write_autosave(d.path(), "{}", 1000 + i).unwrap();
        }
        let n = fs::read_dir(d.path().join("autosave")).unwrap().count();
        assert_eq!(n, MAX_AUTOSAVES);
    }
}
