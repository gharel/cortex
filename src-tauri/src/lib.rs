//! Application Windows : dossier des notes, synchro par git, coffre à clés, zone de notification.

mod coffre;
mod mise_a_jour;
mod portable;
mod synchro;

use base64::{Engine, engine::general_purpose::STANDARD};
use coffre::Fichier;
use mise_a_jour::MiseAJour;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError, RwLock};
use synchro::Bilan;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, State, WebviewWindowBuilder, WindowEvent};

#[derive(Default)]
struct Etat {
    racine: RwLock<Option<PathBuf>>,
    /// Une seule écriture à la fois, synchro comprise.
    verrou: Mutex<()>,
}
impl Etat {
    fn racine(&self) -> Result<PathBuf, String> {
        self.racine.read().unwrap_or_else(PoisonError::into_inner).clone().ok_or_else(|| "Aucun dossier de notes n'est ouvert.".into())
    }
}
fn memoire(app: &AppHandle) -> Result<PathBuf, String> {
    if let Some(d) = portable::donnees() {
        return Ok(d.join("coffre.txt"));
    }
    Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("coffre.txt"))
}

#[tauri::command]
fn est_portable() -> bool {
    portable::donnees().is_some()
}
#[tauri::command]
fn dossier(etat: State<'_, Etat>) -> Option<String> {
    etat.racine().ok().map(|r| r.display().to_string())
}
#[tauri::command(async)]
fn ouvrir_dossier(app: AppHandle, etat: State<'_, Etat>, dossier: String) -> Result<String, String> {
    let d = PathBuf::from(&dossier);
    if !d.is_absolute() || !d.is_dir() {
        return Err("Ce dossier n'existe pas.".into());
    }
    let m = memoire(&app)?;
    fs::create_dir_all(m.parent().unwrap_or(&m)).map_err(|e| e.to_string())?;
    let note = portable::donnees().map_or_else(|| d.clone(), |p| portable::a_noter(p, &d));
    fs::write(m, note.to_string_lossy().as_bytes()).map_err(|e| e.to_string())?;
    *etat.racine.write().unwrap_or_else(PoisonError::into_inner) = Some(d);
    Ok(dossier)
}
#[tauri::command(async)]
fn creer_dossier(app: AppHandle, etat: State<'_, Etat>) -> Result<String, String> {
    let d = match portable::donnees() {
        Some(p) => portable::a_ouvrir(p, "Mes notes"),
        None => app.path().document_dir().map_err(|e| e.to_string())?.join("Cortex"),
    };
    fs::create_dir_all(&d).map_err(|e| format!("Le dossier n'a pas pu être créé : {e}"))?;
    ouvrir_dossier(app, etat, d.display().to_string())
}
#[tauri::command(async)]
fn lister(etat: State<'_, Etat>) -> Result<Vec<Fichier>, String> {
    coffre::lister(&etat.racine()?)
}
#[tauri::command(async)]
fn lire(etat: State<'_, Etat>, chemin: String) -> Result<Option<String>, String> {
    coffre::lire(&etat.racine()?, &chemin)
}
#[tauri::command(async)]
fn ecrire(etat: State<'_, Etat>, chemin: String, contenu: String, attendu: String) -> Result<bool, String> {
    let _v = etat.verrou.lock().unwrap_or_else(PoisonError::into_inner);
    coffre::ecrire(&etat.racine()?, &chemin, &contenu, &attendu)
}
#[tauri::command(async)]
fn supprimer(etat: State<'_, Etat>, chemin: String, attendu: String, sans_trace: bool) -> Result<bool, String> {
    let _v = etat.verrou.lock().unwrap_or_else(PoisonError::into_inner);
    let racine = etat.racine()?;
    if sans_trace { coffre::retirer(&racine, &chemin, &attendu) } else { coffre::supprimer(&racine, &chemin, &attendu) }
}
#[tauri::command(async)]
fn corbeille(etat: State<'_, Etat>) -> Result<Vec<coffre::Jete>, String> {
    coffre::corbeille(&etat.racine()?)
}
#[tauri::command(async)]
fn restaurer(etat: State<'_, Etat>, chemin: String) -> Result<String, String> {
    let _v = etat.verrou.lock().unwrap_or_else(PoisonError::into_inner);
    coffre::restaurer(&etat.racine()?, &chemin)
}
#[tauri::command(async)]
fn vider_corbeille(etat: State<'_, Etat>) -> Result<(), String> {
    let _v = etat.verrou.lock().unwrap_or_else(PoisonError::into_inner);
    coffre::vider(&etat.racine()?)
}
#[tauri::command(async)]
fn depot_relie(etat: State<'_, Etat>) -> Option<synchro::Relie> {
    etat.racine().ok().and_then(|r| synchro::relie(&r))
}
#[tauri::command(async)]
fn git_present() -> bool {
    synchro::present()
}
/// Un dossier encore libre pour récupérer un dépôt : « notes », puis « notes 2 ».
fn dossier_libre(parent: &Path, nom: &str) -> PathBuf {
    let propre: String = nom.chars().filter(|c| c.is_alphanumeric() || " -_.".contains(*c)).take(80).collect();
    let propre = propre.trim_matches(['.', ' ']);
    let nom = if propre.is_empty() { "Cortex" } else { propre };
    let pris = |d: &PathBuf| fs::read_dir(d).map_or(d.exists(), |mut l| l.next().is_some());
    (1..).map(|i| parent.join(if i == 1 { nom.to_string() } else { format!("{nom} {i}") })).find(|d| !pris(d)).unwrap_or_else(|| parent.join(nom))
}
#[tauri::command(async)]
fn proposer_dossier(app: AppHandle, nom: String, parent: Option<String>) -> Result<String, String> {
    let parent = match (parent, portable::donnees()) {
        (Some(p), _) => PathBuf::from(p),
        (None, Some(d)) => portable::a_ouvrir(d, ""),
        (None, None) => app.path().document_dir().map_err(|e| e.to_string())?,
    };
    if !parent.is_absolute() || !parent.is_dir() {
        return Err("Ce dossier n'existe pas.".into());
    }
    Ok(dossier_libre(&parent, &nom).display().to_string())
}
#[derive(serde::Deserialize)]
struct Auteur {
    nom: String,
    adresse: String,
}
/// « compte/nom » et branche, tels que GitHub les écrit : rien qui puisse passer pour une option de git.
fn depot_sur(depot: &str, branche: &str) -> bool {
    let mot = |m: &str| !m.is_empty() && !m.starts_with(['-', '.']) && m.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c));
    depot.split('/').count() == 2 && depot.split('/').all(mot) && !branche.starts_with('-') && !branche.is_empty() && !branche.contains(|c: char| c.is_whitespace() || c.is_control() || "~^:?*[\\".contains(c)) && !branche.contains("..")
}
#[tauri::command(async)]
#[allow(clippy::too_many_arguments)]
fn relier_dossier(app: AppHandle, etat: State<'_, Etat>, dossier: String, depot: String, branche: String, auteur: Auteur, appareil: String, quand: String, jeton: String) -> Result<Bilan, String> {
    let d = PathBuf::from(&dossier);
    if !d.is_absolute() || !depot_sur(&depot, &branche) {
        return Err("Dossier ou dépôt illisible.".into());
    }
    let bilan = {
        let _v = etat.verrou.lock().unwrap_or_else(PoisonError::into_inner);
        let (appareil, quand) = (synchro::nettoyer(&appareil), date_sure(&quand));
        synchro::relier(&d, &format!("https://github.com/{depot}.git"), &branche, (&auteur.nom, &auteur.adresse), &appareil, &quand, synchro::Acces::lire(&jeton)?)?
    };
    ouvrir_dossier(app, etat, dossier)?;
    Ok(bilan)
}
fn date_sure(quand: &str) -> String {
    quand.chars().filter(|c| c.is_ascii_digit() || " -".contains(*c)).take(20).collect()
}
#[tauri::command(async)]
fn synchroniser(etat: State<'_, Etat>, appareil: String, quand: String, jeton: String) -> Result<Bilan, String> {
    synchro::synchroniser(&etat.racine()?, &etat.verrou, &appareil, &date_sure(&quand), synchro::Acces::lire(&jeton)?)
}

#[tauri::command(async)]
fn histoire(etat: State<'_, Etat>, chemin: String, saut: usize) -> Result<Option<Vec<synchro::Passe>>, String> {
    coffre::verifier(&chemin)?;
    synchro::histoire(&etat.racine()?, &chemin, saut)
}
#[tauri::command(async)]
fn lire_passe(etat: State<'_, Etat>, commit: String, chemin: String) -> Result<Option<String>, String> {
    coffre::verifier(&chemin)?;
    Ok(synchro::lire_passe(&etat.racine()?, &commit, &chemin)?.map(|o| STANDARD.encode(o)))
}

/// Clés gardées dans le gestionnaire d'identification de Windows.
fn entree(nom: &str) -> Result<keyring::Entry, String> {
    if !["claude", "openai", "lmstudio", "unsloth", "relais", "connexion", "connexion-attente"].contains(&nom) {
        return Err("Clé inconnue.".into());
    }
    keyring::Entry::new("io.github.gharel.cortex", nom).map_err(|e| e.to_string())
}
#[tauri::command(async)]
fn secret(nom: String) -> Result<String, String> {
    match entree(&nom)?.get_password() {
        Ok(s) => Ok(s),
        Err(keyring::Error::NoEntry) => Ok(String::new()),
        Err(e) => Err(format!("Le coffre de Windows ne répond pas : {e}")),
    }
}
#[tauri::command(async)]
fn poser_secret(nom: String, valeur: String) -> Result<(), String> {
    let e = entree(&nom)?;
    let r = if valeur.is_empty() { e.delete_credential() } else { e.set_password(&valeur) };
    match r {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("Le coffre de Windows ne répond pas : {e}")),
    }
}

#[tauri::command]
async fn chercher_maj(app: AppHandle) -> Result<Option<String>, String> {
    mise_a_jour::chercher(&app).await
}
#[tauri::command]
async fn telecharger_maj(app: AppHandle) -> Result<(), String> {
    mise_a_jour::telecharger(&app).await
}
/// Attend la fin d'une écriture ou d'une fusion git avant de quitter.
#[tauri::command(async)]
fn installer_maj(app: AppHandle, etat: State<'_, Etat>) -> Result<(), String> {
    let _v = etat.verrou.lock().unwrap_or_else(PoisonError::into_inner);
    mise_a_jour::installer(&app, true)
}
/// Une mise à jour prête s'installe au passage, sans rouvrir Cortex.
fn tout_quitter(app: &AppHandle) {
    let etat = app.state::<Etat>();
    let _v = etat.verrou.lock().unwrap_or_else(PoisonError::into_inner);
    let _ = mise_a_jour::installer(app, false);
    app.exit(0);
}

fn montrer(app: &AppHandle) {
    if let Some(f) = app.get_webview_window("principale") {
        let _ = f.show();
        let _ = f.unminimize();
        let _ = f.set_focus();
    }
}

pub fn lancer() {
    let mut contexte = tauri::generate_context!();
    if portable::donnees().is_some() {
        // Distincte de la copie installée : les deux peuvent être ouvertes, chacune avec ses réglages.
        contexte.config_mut().identifier.push_str(".portable");
        portable::declarer(&contexte.config().identifier);
    }
    tauri::Builder::default()
        // Doit rester en premier : un second lancement réveille la fenêtre du premier.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| montrer(app)))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Etat::default())
        .manage(MiseAJour::default())
        .setup(|app| {
            if let Ok(d) = fs::read_to_string(memoire(app.handle())?) {
                let d = portable::donnees().map_or_else(|| PathBuf::from(d.trim()), |p| portable::a_ouvrir(p, d.trim()));
                if d.is_dir() {
                    *app.state::<Etat>().racine.write().unwrap_or_else(PoisonError::into_inner) = Some(d);
                }
            }
            for conf in app.config().app.windows.clone() {
                let mut f = WebviewWindowBuilder::from_config(app.handle(), &conf)?;
                if let Some(p) = portable::donnees() {
                    f = f.data_directory(p.join("fenetre"));
                }
                f.build()?;
            }
            let ouvrir = MenuItem::with_id(app, "ouvrir", "Ouvrir Cortex", true, None::<&str>)?;
            let quitter = MenuItem::with_id(app, "quitter", "Quitter", true, None::<&str>)?;
            let mut t = TrayIconBuilder::new()
                .tooltip("Cortex")
                .menu(&Menu::with_items(app, &[&ouvrir, &quitter])?)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| {
                    if e.id() == "quitter" {
                        // Hors du fil de la fenêtre : une écriture en cours peut faire attendre.
                        let app = app.clone();
                        std::thread::spawn(move || tout_quitter(&app));
                    } else {
                        montrer(app);
                    }
                })
                .on_tray_icon_event(|t, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                        montrer(t.app_handle());
                    }
                });
            if let Some(i) = app.default_window_icon() {
                t = t.icon(i.clone());
            }
            t.build(app)?;
            Ok(())
        })
        // Fermer la fenêtre garde Cortex près de l'horloge : rappels, synchro et tâches planifiées continuent.
        .on_window_event(|f, e| {
            if let WindowEvent::CloseRequested { api, .. } = e {
                api.prevent_close();
                let _ = f.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            est_portable, dossier, ouvrir_dossier, creer_dossier, lister, lire, ecrire, supprimer, corbeille, restaurer, vider_corbeille, depot_relie, git_present, proposer_dossier, relier_dossier, synchroniser, histoire, lire_passe,
            secret, poser_secret, chercher_maj, telecharger_maj, installer_maj
        ])
        .run(contexte)
        .expect("Cortex n'a pas pu démarrer");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn propose_un_dossier_libre_et_refuse_un_depot_douteux() {
        let d = tempfile::tempdir().unwrap();
        assert_eq!(dossier_libre(d.path(), "notes"), d.path().join("notes"));
        fs::create_dir(d.path().join("notes")).unwrap();
        assert_eq!(dossier_libre(d.path(), "notes"), d.path().join("notes"));
        fs::write(d.path().join("notes/a.md"), "a").unwrap();
        assert_eq!(dossier_libre(d.path(), "notes"), d.path().join("notes 2"));
        assert_eq!(dossier_libre(d.path(), "../.."), d.path().join("Cortex"));
        assert!(depot_sur("moi/mes-notes.md", "main") && depot_sur("moi/n", "a/b"));
        for (x, b) in [("moi", "main"), ("moi/../x", "main"), ("-u/x", "main"), ("moi/n", "--upload-pack=x"), ("moi/n", "a b"), ("moi/n@x", "main")] {
            assert!(!depot_sur(x, b), "{x} {b}");
        }
    }
}
