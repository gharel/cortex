//! Lecture et écriture du dossier de notes. L'interface ne donne que des chemins relatifs, vérifiés ici.

use base64::{Engine, engine::general_purpose::STANDARD};
use sha1::{Digest, Sha1};
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(serde::Serialize, Debug, PartialEq)]
pub struct Fichier {
    pub chemin: String,
    pub marque: String,
}

/// Empreinte git (« blob »), la même que celle calculée par l'interface.
pub fn empreinte(o: &[u8]) -> String {
    let mut h = Sha1::new();
    h.update(format!("blob {}\0", o.len()));
    h.update(o);
    h.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

/// Chemin relatif sans remontée, sans dossier caché (sauf `.cortex`) ni nom refusé par Windows.
pub fn verifier(chemin: &str) -> Result<(), String> {
    let reserve = |p: &str| {
        let n = p.split('.').next().unwrap_or("").trim().to_ascii_lowercase();
        matches!(n.as_str(), "con" | "prn" | "aux" | "nul")
            || (n.len() == 4 && (n.starts_with("com") || n.starts_with("lpt")) && n.as_bytes()[3].is_ascii_digit())
    };
    let bon = !chemin.is_empty()
        && !chemin.chars().any(|c| c.is_control() || r#"\:*?"<>|"#.contains(c))
        && chemin.split('/').enumerate().all(|(i, p)| {
            !p.is_empty() && !p.ends_with(['.', ' ']) && !reserve(p) && (!p.starts_with('.') || (i == 0 && p == ".cortex"))
        });
    if bon { Ok(()) } else { Err(format!("Chemin refusé : {chemin}")) }
}

/// Chemin réel. Un lien symbolique qui sortirait du coffre est refusé.
fn resoudre(racine: &Path, chemin: &str) -> Result<PathBuf, String> {
    verifier(chemin)?;
    let cible = racine.join(chemin);
    let mut existant = cible.as_path();
    while fs::symlink_metadata(existant).is_err() {
        existant = existant.parent().ok_or("Chemin refusé.")?;
    }
    let vrai = fs::canonicalize(existant).map_err(|e| e.to_string())?;
    let base = fs::canonicalize(racine).map_err(|e| e.to_string())?;
    if vrai.starts_with(&base) { Ok(cible) } else { Err(format!("« {chemin} » sort du dossier des notes.")) }
}

pub fn lister(racine: &Path) -> Result<Vec<Fichier>, String> {
    let mut r = Vec::new();
    parcourir(racine, "", &mut r).map_err(|e| format!("Le dossier des notes n'est pas lisible : {e}"))?;
    Ok(r)
}
fn parcourir(dossier: &Path, prefixe: &str, r: &mut Vec<Fichier>) -> std::io::Result<()> {
    for e in fs::read_dir(dossier)? {
        let e = e?;
        let Ok(nom) = e.file_name().into_string() else { continue };
        if nom == "node_modules" || (nom.starts_with('.') && !(prefixe.is_empty() && nom == ".cortex")) {
            continue;
        }
        // Un fichier peut disparaître pendant la lecture.
        let Ok(m) = fs::symlink_metadata(e.path()) else { continue };
        let chemin = if prefixe.is_empty() { nom } else { format!("{prefixe}/{nom}") };
        if m.is_dir() {
            parcourir(&e.path(), &chemin, r)?;
        } else if m.is_file() {
            let t = m.modified()?.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_nanos());
            r.push(Fichier { chemin, marque: format!("{t}-{}", m.len()) });
        }
    }
    Ok(())
}

fn octets(p: &Path) -> Result<Option<Vec<u8>>, String> {
    match fs::read(p) {
        Ok(o) => Ok(Some(o)),
        Err(e) if matches!(e.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) => Ok(None),
        Err(e) => Err(format!("« {} » n'est pas lisible : {e}", p.display())),
    }
}
pub fn lire(racine: &Path, chemin: &str) -> Result<Option<String>, String> {
    Ok(octets(&resoudre(racine, chemin)?)?.map(|o| STANDARD.encode(o)))
}

/// Écrit par fichier temporaire puis renommage : une coupure laisse l'ancienne version entière.
pub fn remplacer(cible: &Path, contenu: &[u8]) -> Result<(), String> {
    let parent = cible.parent().ok_or("Chemin refusé.")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let tmp = parent.join(format!(".cortex-{}.tmp", std::process::id()));
    let essai = (|| {
        let mut f = fs::File::create(&tmp)?;
        f.write_all(contenu)?;
        f.sync_all()?;
        fs::rename(&tmp, cible)
    })();
    essai.map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("« {} » n'a pas pu être enregistré : {e}", cible.display())
    })
}
fn inchange(cible: &Path, attendu: &str) -> Result<bool, String> {
    Ok(octets(cible)?.map_or(String::new(), |o| empreinte(&o)) == attendu)
}
pub fn ecrire(racine: &Path, chemin: &str, contenu: &str, attendu: &str) -> Result<bool, String> {
    let cible = resoudre(racine, chemin)?;
    let o = STANDARD.decode(contenu).map_err(|e| e.to_string())?;
    if !inchange(&cible, attendu)? {
        return Ok(false);
    }
    remplacer(&cible, &o)?;
    Ok(true)
}

/// Chemin libre : « nom 2.md », « nom 3.md »…
pub fn libre(p: PathBuf) -> PathBuf {
    if !p.exists() {
        return p;
    }
    let base = p.file_stem().unwrap_or_default().to_string_lossy().into_owned();
    let ext = p.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    (2..).map(|i| p.with_file_name(format!("{base} {i}{ext}"))).find(|c| !c.exists()).unwrap_or(p)
}
/// Déplace le fichier dans `.trash`, comme Obsidian.
pub fn supprimer(racine: &Path, chemin: &str, attendu: &str) -> Result<bool, String> {
    let cible = resoudre(racine, chemin)?;
    if !inchange(&cible, attendu)? {
        return Ok(false);
    }
    if cible.exists() {
        let corbeille = libre(racine.join(".trash").join(chemin));
        fs::create_dir_all(corbeille.parent().ok_or("Chemin refusé.")?).map_err(|e| e.to_string())?;
        fs::rename(&cible, &corbeille).map_err(|e| format!("« {chemin} » n'a pas pu être supprimé : {e}"))?;
        // La date du fichier devient celle de sa suppression, montrée dans la corbeille. Un échec est sans gravité.
        let _ = fs::File::options().write(true).open(&corbeille).and_then(|f| f.set_modified(SystemTime::now()));
    }
    Ok(true)
}
/// Retire un fichier sans passer par la corbeille : il vient d'être recopié ailleurs, ou il est technique.
pub fn retirer(racine: &Path, chemin: &str, attendu: &str) -> Result<bool, String> {
    let cible = resoudre(racine, chemin)?;
    if !inchange(&cible, attendu)? {
        return Ok(false);
    }
    if cible.exists() {
        fs::remove_file(&cible).map_err(|e| format!("« {chemin} » n'a pas pu être retiré : {e}"))?;
    }
    Ok(true)
}

#[derive(serde::Serialize, Debug, PartialEq)]
pub struct Jete {
    pub chemin: String,
    /// Moment de la suppression, en millisecondes.
    pub quand: u64,
}
/// Dossier `.trash`, s'il existe vraiment : un lien vers un autre dossier n'est ni lu ni vidé.
fn trash(racine: &Path) -> Option<PathBuf> {
    let t = racine.join(".trash");
    fs::symlink_metadata(&t).is_ok_and(|m| m.is_dir()).then_some(t)
}
pub fn corbeille(racine: &Path) -> Result<Vec<Jete>, String> {
    let Some(t) = trash(racine) else { return Ok(Vec::new()) };
    let quand = |c: &str| {
        let m = fs::metadata(t.join(c)).and_then(|m| m.modified()).ok();
        m.and_then(|m| m.duration_since(UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64)
    };
    Ok(lister(&t)?.into_iter().map(|f| Jete { quand: quand(&f.chemin), chemin: f.chemin }).collect())
}
/// Remet un fichier à sa place, ou sous un nom libre. Rend son chemin.
pub fn restaurer(racine: &Path, chemin: &str) -> Result<String, String> {
    let source = resoudre(&trash(racine).ok_or("La corbeille est vide.")?, chemin)?;
    if !source.is_file() {
        return Err("Ce fichier n'est plus dans la corbeille.".into());
    }
    let cible = libre(resoudre(racine, chemin)?);
    fs::create_dir_all(cible.parent().ok_or("Chemin refusé.")?).map_err(|e| e.to_string())?;
    fs::rename(&source, &cible).map_err(|e| format!("« {chemin} » n'a pas pu être restauré : {e}"))?;
    let relatif = cible.strip_prefix(racine).map_err(|e| e.to_string())?;
    Ok(relatif.to_string_lossy().replace('\\', "/"))
}
/// Supprime la corbeille pour de bon.
pub fn vider(racine: &Path) -> Result<(), String> {
    trash(racine).map_or(Ok(()), |t| fs::remove_dir_all(t).map_err(|e| format!("La corbeille n'a pas pu être vidée : {e}")))
}

#[cfg(test)]
mod tests {
    use super::*;
    fn b(t: &str) -> String {
        STANDARD.encode(t)
    }

    #[test]
    fn ecrit_seulement_si_le_fichier_n_a_pas_change() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        assert!(ecrire(r, "a/é.md", &b("un"), "").unwrap());
        assert!(!ecrire(r, "a/é.md", &b("deux"), "").unwrap());
        assert!(ecrire(r, "a/é.md", &b("deux"), &empreinte(b"un")).unwrap());
        assert_eq!(lire(r, "a/é.md").unwrap(), Some(b("deux")));
        assert_eq!(lister(r).unwrap().len(), 1);
    }
    #[test]
    fn refuse_de_sortir_du_dossier() {
        let d = tempfile::tempdir().unwrap();
        for c in ["../a.md", "a/../../b", "C:/x", "/x", r"a\b", ".git/config", ".obsidian/app.json", "a/.x/b", "con.md", "a//b", "", "a./b"] {
            assert!(ecrire(d.path(), c, &b("x"), "").is_err(), "{c}");
            assert!(lire(d.path(), c).is_err(), "{c}");
        }
        assert!(ecrire(d.path(), ".cortex/a.json", &b("x"), "").unwrap());
    }
    #[test]
    fn supprime_vers_la_corbeille_sans_ecraser() {
        let d = tempfile::tempdir().unwrap();
        for t in ["un", "deux"] {
            ecrire(d.path(), "n.md", &b(t), "").unwrap();
            assert!(supprimer(d.path(), "n.md", &empreinte(t.as_bytes())).unwrap());
        }
        assert_eq!(fs::read_to_string(d.path().join(".trash/n.md")).unwrap(), "un");
        assert_eq!(fs::read_to_string(d.path().join(".trash/n 2.md")).unwrap(), "deux");
        assert!(lister(d.path()).unwrap().is_empty());
    }
    #[test]
    fn retire_sans_trace_si_inchange() {
        let d = tempfile::tempdir().unwrap();
        ecrire(d.path(), "n.md", &b("un"), "").unwrap();
        assert!(!retirer(d.path(), "n.md", "autre").unwrap());
        assert!(retirer(d.path(), "n.md", &empreinte(b"un")).unwrap());
        assert!(lister(d.path()).unwrap().is_empty() && corbeille(d.path()).unwrap().is_empty());
        assert!(retirer(d.path(), "../n.md", "").is_err());
    }
    #[test]
    fn restaure_puis_vide_la_corbeille() {
        let d = tempfile::tempdir().unwrap();
        let r = d.path();
        assert!(corbeille(r).unwrap().is_empty());
        for (c, t) in [("a/n.md", "un"), ("b.md", "deux")] {
            ecrire(r, c, &b(t), "").unwrap();
            supprimer(r, c, &empreinte(t.as_bytes())).unwrap();
        }
        assert_eq!(corbeille(r).unwrap().len(), 2);
        assert!(corbeille(r).unwrap().iter().all(|j| j.quand > 1_700_000_000_000));
        ecrire(r, "a/n.md", &b("autre"), "").unwrap();
        assert_eq!(restaurer(r, "a/n.md").unwrap(), "a/n 2.md");
        assert_eq!(lire(r, "a/n 2.md").unwrap(), Some(b("un")));
        for c in ["../b.md", ".trash/b.md", "x.md"] {
            assert!(restaurer(r, c).is_err(), "{c}");
        }
        vider(r).unwrap();
        assert!(corbeille(r).unwrap().is_empty());
        assert_eq!(lister(r).unwrap().len(), 2);
    }
    #[test]
    fn empreinte_de_git() {
        assert_eq!(empreinte(b"hello\n"), "ce013625030ba8dba906f756967f9e9ca394464a");
    }
}
