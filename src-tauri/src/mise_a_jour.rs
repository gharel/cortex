//! Mise à jour de Cortex par GitHub. Le greffon officiel lit le manifeste à l'adresse fixée dans `tauri.conf.json`
//! et refuse un installateur qui n'est pas signé par la clé de Cortex. La fenêtre n'a aucune permission du greffon :
//! elle demande de chercher, de télécharger puis d'installer, jamais une adresse ni un fichier.

use std::path::Path;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::Duration;
use tauri::{AppHandle, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

/// La version trouvée, et son installateur une fois téléchargé et vérifié.
#[derive(Default)]
pub struct MiseAJour(Mutex<Option<(Update, Option<Vec<u8>>)>>);
impl MiseAJour {
    fn garde(&self) -> MutexGuard<'_, Option<(Update, Option<Vec<u8>>)>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// L'installateur pose `uninstall.exe` à côté du programme : une copie de développement ne se met pas à jour.
fn installe_dans(dossier: &Path) -> bool {
    dossier.join("uninstall.exe").is_file()
}
pub fn installe() -> bool {
    std::env::current_exe().is_ok_and(|e| e.parent().is_some_and(installe_dans))
}

/// Numéro de la version plus récente, s'il y en a une.
pub async fn chercher(app: &AppHandle) -> Result<Option<String>, String> {
    if !installe() && crate::portable::donnees().is_none() {
        return Err("Cette copie de Cortex n’est pas installée : elle ne se met pas à jour.".into());
    }
    let u = app.updater_builder().timeout(Duration::from_secs(20)).build().map_err(|e| e.to_string())?;
    let trouvee = u.check().await.map_err(|e| e.to_string())?;
    let version = trouvee.as_ref().map(|t| t.version.clone());
    let etat = app.state::<MiseAJour>();
    let mut g = etat.garde();
    // Déjà téléchargée : on la garde.
    if g.as_ref().map(|(t, _)| &t.version) != version.as_ref() {
        *g = trouvee.map(|t| (t, None));
    }
    Ok(version)
}

/// Télécharge la version trouvée ; le greffon en vérifie la signature.
pub async fn telecharger(app: &AppHandle) -> Result<(), String> {
    if !installe() {
        return Err("La version portable se remplace à la main.".into());
    }
    let etat = app.state::<MiseAJour>();
    let maj = match &*etat.garde() {
        None => return Err("Aucune nouvelle version à télécharger.".into()),
        Some((_, Some(_))) => return Ok(()),
        Some((t, None)) => t.clone(),
    };
    let octets = maj.download(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
    *etat.garde() = Some((maj, Some(octets)));
    Ok(())
}

/// Lance l'installateur et quitte Cortex, qui se rouvre ensuite si `relancer`. Ne revient qu'en cas d'échec.
pub fn installer(app: &AppHandle, relancer: bool) -> Result<(), String> {
    let etat = app.state::<MiseAJour>();
    let g = etat.garde();
    let Some((maj, Some(octets))) = &*g else { return Err("Aucune mise à jour n’est prête.".into()) };
    maj.clone().restart_after_install(relancer).install(octets).map_err(|e| format!("La mise à jour n’a pas pu s’installer : {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seule_une_copie_installee_se_met_a_jour() {
        let d = tempfile::tempdir().unwrap();
        assert!(!installe_dans(d.path()));
        std::fs::write(d.path().join("uninstall.exe"), b"").unwrap();
        assert!(installe_dans(d.path()));
    }

    #[test]
    fn adresse_fixe_signature_exigee_et_fenetre_sans_droit() {
        let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let maj = &conf["plugins"]["updater"];
        assert_eq!(maj["endpoints"], serde_json::json!(["https://github.com/gharel/cortex/releases/latest/download/latest.json"]));
        assert!(maj["pubkey"].as_str().is_some_and(|c| c.len() > 100));
        assert!(maj.get("dangerousInsecureTransportProtocol").is_none());
        assert!(!include_str!("../capabilities/principale.json").contains("updater"));
    }
}
