//! Version portable : un seul programme, sans installation. Réglages et données de la fenêtre restent dans un dossier
//! à côté de lui, pour suivre une clé USB. Les clés d'IA restent dans le gestionnaire d'identification du PC.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

const DONNEES: &str = "Cortex-donnees";

/// Le programme porte « portable » dans son nom, ou a déjà ses données à côté de lui (il a pu être renommé).
fn donnees_de(exe: &Path) -> Option<PathBuf> {
    let dossier = exe.parent()?;
    let nom = exe.file_stem()?.to_string_lossy().to_lowercase();
    let d = dossier.join(DONNEES);
    (!dossier.join("uninstall.exe").exists() && (nom.contains("portable") || d.is_dir())).then_some(d)
}
/// Dossier des données de la version portable ; `None` pour une copie installée, ou si l'endroit est protégé en écriture.
pub fn donnees() -> Option<&'static Path> {
    static D: OnceLock<Option<PathBuf>> = OnceLock::new();
    D.get_or_init(|| {
        let d = donnees_de(&std::env::current_exe().ok()?)?;
        let essai = d.join("essai.tmp");
        fs::create_dir_all(&d).and_then(|()| fs::write(&essai, b"")).ok()?;
        let _ = fs::remove_file(essai);
        Some(d)
    })
    .as_deref()
}

/// Un dossier de notes rangé avec le programme est noté sans sa lettre de lecteur, qui change d'un PC à l'autre.
pub fn a_noter(donnees: &Path, notes: &Path) -> PathBuf {
    donnees.parent().and_then(|p| notes.strip_prefix(p).ok()).filter(|r| !r.as_os_str().is_empty()).unwrap_or(notes).to_path_buf()
}
pub fn a_ouvrir(donnees: &Path, note: &str) -> PathBuf {
    donnees.parent().unwrap_or(donnees).join(note)
}

/// Windows n'affiche les notifications que d'une application connue : sans installateur, Cortex se déclare lui-même.
pub fn declarer(identifiant: &str) {
    let cle = winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER).create_subkey(format!(r"Software\Classes\AppUserModelId\{identifiant}"));
    if let Ok((k, _)) = cle {
        let _ = k.set_value("DisplayName", &"Cortex");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn portable_par_son_nom_ou_ses_donnees_jamais_installe() {
        let d = tempfile::tempdir().unwrap();
        let [nomme, renomme] = ["Cortex_1.1.0_x64-portable.exe", "cortex.exe"].map(|n| d.path().join(n));
        assert_eq!(donnees_de(&nomme), Some(d.path().join(DONNEES)));
        assert_eq!(donnees_de(&renomme), None);
        fs::create_dir(d.path().join(DONNEES)).unwrap();
        assert!(donnees_de(&renomme).is_some());
        fs::write(d.path().join("uninstall.exe"), b"").unwrap();
        assert!(donnees_de(&nomme).is_none() && donnees_de(&renomme).is_none());
    }

    #[test]
    fn les_notes_suivent_la_cle_usb() {
        let avant = Path::new(r"E:\Outils").join(DONNEES);
        let note = a_noter(&avant, Path::new(r"E:\Outils\Mes notes"));
        assert_eq!(note, Path::new("Mes notes"));
        assert_eq!(a_ouvrir(&Path::new(r"G:\Outils").join(DONNEES), &note.to_string_lossy()), Path::new(r"G:\Outils\Mes notes"));
        let ailleurs = a_noter(&avant, Path::new(r"C:\Notes"));
        assert_eq!(a_ouvrir(&avant, &ailleurs.to_string_lossy()), Path::new(r"C:\Notes"));
    }
}
