//! Synchro par git, avec l'accès déjà réglé sur ce PC. Mêmes règles que la version web : fusion ligne à ligne,
//! et en cas de conflit la version distante reste en place, celle du PC est gardée à côté.

use crate::coffre::{libre, remplacer};
use std::collections::BTreeMap;
use std::path::Path;
use std::process::{Command, Output};
use std::sync::Mutex;

#[derive(serde::Serialize, Debug, Default)]
pub struct Bilan {
    pub recus: usize,
    pub envoyes: usize,
    pub conflits: Vec<String>,
}

fn git(racine: &Path, args: &[&str]) -> Result<Output, String> {
    let mut c = Command::new("git");
    c.current_dir(racine)
        // Un réseau bloqué abandonne au bout de 30 s. Sans suivi des renommages, rien n'est déplacé par supposition.
        .args(["-c", "core.quotepath=false", "-c", "http.lowSpeedLimit=500", "-c", "http.lowSpeedTime=30", "-c", "merge.renames=false"])
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GCM_INTERACTIVE", "never")
        .env("GIT_EDITOR", "true")
        .env("LC_ALL", "C");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // sans fenêtre de console
    }
    c.output().map_err(|_| "Git est introuvable sur ce PC : installe Git pour Windows.".to_string())
}
fn texte(o: &[u8]) -> String {
    String::from_utf8_lossy(o).trim().to_string()
}
fn reussir(racine: &Path, args: &[&str]) -> Result<String, String> {
    let o = git(racine, args)?;
    if o.status.success() { Ok(texte(&o.stdout)) } else { Err(format!("Git a échoué ({}) : {}", args[0], texte(&o.stderr))) }
}

struct Amont {
    distant: String,
    branche: String,
}
fn amont(racine: &Path) -> Option<Amont> {
    let haut = reussir(racine, &["rev-parse", "--show-toplevel"]).ok()?;
    // Un dossier de notes posé dans un autre dépôt n'est pas synchronisé : ce dépôt a sa propre vie.
    if std::fs::canonicalize(haut).ok()? != std::fs::canonicalize(racine).ok()? {
        return None;
    }
    let b = reussir(racine, &["symbolic-ref", "--short", "HEAD"]).ok()?;
    let distant = reussir(racine, &["config", &format!("branch.{b}.remote")]).ok()?;
    let branche = reussir(racine, &["config", &format!("branch.{b}.merge")]).ok()?;
    Some(Amont { distant, branche })
}
pub fn reglee(racine: &Path) -> bool {
    amont(racine).is_some()
}

fn enregistrer(racine: &Path, appareil: &str) -> Result<(), String> {
    // Les nouveaux fichiers des dossiers cachés (réglages et clés des extensions d'Obsidian, corbeille) restent ici.
    reussir(racine, &["add", "-A", "--", ".", ":(exclude,glob).*/**", ":(exclude,glob)**/.cortex-*.tmp"])?;
    if racine.join(".cortex").is_dir() {
        reussir(racine, &["add", "-A", "--", ".cortex"])?;
    }
    reussir(racine, &["add", "-u"])?;
    if !git(racine, &["diff", "--cached", "--quiet"])?.status.success() {
        reussir(racine, &["commit", "-q", "-m", &format!("Cortex : depuis {appareil}")])?;
    }
    Ok(())
}

fn fusionner(racine: &Path, appareil: &str, quand: &str) -> Result<Vec<String>, String> {
    let o = git(racine, &["merge", "--no-edit", "-q", "@{upstream}"])?;
    if o.status.success() {
        return Ok(Vec::new());
    }
    let brut = git(racine, &["ls-files", "-u", "-z"])?.stdout;
    let mut etapes: BTreeMap<String, [bool; 4]> = BTreeMap::new();
    for l in String::from_utf8_lossy(&brut).split('\0').filter(|l| !l.is_empty()) {
        // « mode sha étape\tchemin »
        if let Some((tete, chemin)) = l.split_once('\t') {
            let n = tete.rsplit(' ').next().and_then(|e| e.parse::<usize>().ok()).unwrap_or(0).min(3);
            etapes.entry(chemin.to_string()).or_default()[n] = true;
        }
    }
    if etapes.is_empty() {
        return Err(format!("Git n'a pas pu fusionner : {}{}", texte(&o.stderr), texte(&o.stdout)));
    }
    let mut copies = Vec::new();
    for (chemin, e) in &etapes {
        if e[2] && e[3] {
            let ici = git(racine, &["cat-file", "--filters", &format!(":2:{chemin}")])?;
            if !ici.status.success() {
                return Err(texte(&ici.stderr));
            }
            let p = racine.join(chemin);
            let ext = p.extension().map(|x| format!(".{}", x.to_string_lossy())).unwrap_or_default();
            let nom = p.file_stem().unwrap_or_default().to_string_lossy().into_owned();
            let copie = libre(p.with_file_name(format!("{nom} (conflit, {appareil}, {quand}){ext}")));
            remplacer(&copie, &ici.stdout)?;
            let relatif = copie.strip_prefix(racine).map_err(|e| e.to_string())?.to_string_lossy().replace('\\', "/");
            reussir(racine, &["add", "--", &format!(":(literal){relatif}")])?;
            copies.push(relatif);
        }
        // Modifié d'un côté, supprimé de l'autre : la modification est gardée.
        let cote = if e[3] { "--theirs" } else { "--ours" };
        if e[2] || e[3] {
            reussir(racine, &["checkout", cote, "--", &format!(":(literal){chemin}")])?;
        }
        reussir(racine, &["add", "-A", "--", &format!(":(literal){chemin}")])?;
    }
    reussir(racine, &["commit", "-q", "--no-edit"])?;
    Ok(copies)
}

fn nombre(racine: &Path, plage: &str) -> Result<usize, String> {
    Ok(reussir(racine, &["diff", "--name-only", plage])?.lines().count())
}

pub fn synchroniser(racine: &Path, verrou: &Mutex<()>, appareil: &str, quand: &str) -> Result<Bilan, String> {
    let a = amont(racine).ok_or("Ce dossier n'est pas relié à un dépôt git.")?;
    let appareil: String = appareil.chars().filter(|c| c.is_alphanumeric() || " -_".contains(*c)).take(40).collect();
    let appareil = if appareil.trim().is_empty() { "PC" } else { appareil.trim() };
    for m in ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply"] {
        if racine.join(reussir(racine, &["rev-parse", "--git-path", m])?).exists() {
            return Err("Une fusion git est déjà en cours dans ce dossier : termine-la d'abord.".into());
        }
    }
    let mut bilan = Bilan::default();
    for _ in 0..5 {
        // Le réseau se passe du verrou : on peut continuer à écrire pendant ce temps.
        let f = git(racine, &["fetch", "-q", &a.distant])?;
        if !f.status.success() {
            return Err(format!("Le dépôt est injoignable : {}", texte(&f.stderr)));
        }
        let envoi = {
            let _v = verrou.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
            enregistrer(racine, appareil)?;
            let avant = reussir(racine, &["rev-parse", "HEAD"])?;
            if reussir(racine, &["rev-list", "--count", "HEAD..@{upstream}"])? != "0" {
                match fusionner(racine, appareil, quand) {
                    Ok(c) => bilan.conflits.extend(c),
                    Err(e) => {
                        // Retour à l'état d'avant la fusion ; tout est déjà enregistré dans un commit.
                        let _ = git(racine, &["merge", "--abort"]);
                        return Err(e);
                    }
                }
                bilan.recus += nombre(racine, &format!("{avant}..HEAD"))?;
            }
            reussir(racine, &["rev-list", "--count", "@{upstream}..HEAD"])? != "0"
        };
        if !envoi {
            return Ok(bilan);
        }
        let n = nombre(racine, "@{upstream}..HEAD")?;
        let p = git(racine, &["push", "-q", &a.distant, &format!("HEAD:{}", a.branche)])?;
        if p.status.success() {
            bilan.envoyes += n;
            return Ok(bilan);
        }
        let e = texte(&p.stderr);
        if !["rejected", "fetch first", "non-fast-forward", "cannot lock ref"].iter().any(|x| e.contains(x)) {
            return Err(format!("L'envoi a échoué : {e}"));
        }
    }
    Err("Trop de modifications en même temps : nouvel essai au prochain passage.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;

    struct Banc {
        _d: tempfile::TempDir,
        a: PathBuf,
        b: PathBuf,
    }
    fn banc() -> Banc {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().to_path_buf();
        reussir(&p, &["init", "-q", "--bare", "-b", "main", "depot"]).unwrap();
        for n in ["a", "b"] {
            reussir(&p, &["clone", "-q", "depot", n]).unwrap();
            let r = p.join(n);
            for (k, v) in [("user.name", "Essai"), ("user.email", "essai@exemple.invalid"), ("commit.gpgsign", "false"), ("core.autocrlf", "true")] {
                reussir(&r, &["config", k, v]).unwrap();
            }
            if n == "a" {
                reussir(&r, &["checkout", "-q", "-B", "main"]).unwrap();
                fs::write(r.join("n.md"), "un\ndeux\ntrois\nquatre\ncinq\n").unwrap();
                fs::write(r.join("s.md"), "s\n").unwrap();
                reussir(&r, &["add", "-A"]).unwrap();
                reussir(&r, &["commit", "-q", "-m", "départ"]).unwrap();
                reussir(&r, &["push", "-q", "-u", "origin", "main"]).unwrap();
            }
        }
        Banc { a: p.join("a"), b: p.join("b"), _d: d }
    }
    fn s(r: &Path, n: &str) -> Bilan {
        synchroniser(r, &Mutex::new(()), n, "2026-12-16 0900").unwrap()
    }
    fn l(r: &Path, c: &str) -> String {
        fs::read_to_string(r.join(c)).unwrap().replace("\r\n", "\n")
    }

    #[test]
    fn fusionne_puis_garde_les_deux_versions_en_conflit() {
        let k = banc();
        fs::write(k.a.join("n.md"), "UN\ndeux\ntrois\nquatre\ncinq\n").unwrap();
        fs::write(k.b.join("n.md"), "un\ndeux\ntrois\nquatre\nCINQ\n").unwrap();
        s(&k.a, "A");
        assert!(s(&k.b, "B").conflits.is_empty());
        s(&k.a, "A");
        assert_eq!(l(&k.a, "n.md"), "UN\ndeux\ntrois\nquatre\nCINQ\n");
        fs::write(k.a.join("n.md"), "A\n").unwrap();
        fs::write(k.b.join("n.md"), "B\n").unwrap();
        s(&k.a, "A");
        let c = s(&k.b, "B").conflits;
        s(&k.a, "A");
        assert_eq!(c, ["n (conflit, B, 2026-12-16 0900).md"]);
        for r in [&k.a, &k.b] {
            assert_eq!(l(r, "n.md"), "A\n");
            assert_eq!(l(r, &c[0]), "B\n");
            assert_eq!(reussir(r, &["status", "--porcelain"]).unwrap(), "");
        }
    }
    #[test]
    fn la_modification_l_emporte_sur_la_suppression() {
        let k = banc();
        fs::remove_file(k.a.join("n.md")).unwrap();
        fs::write(k.b.join("n.md"), "B\n").unwrap();
        fs::write(k.a.join("s.md"), "A\n").unwrap();
        fs::remove_file(k.b.join("s.md")).unwrap();
        s(&k.a, "A");
        s(&k.b, "B");
        s(&k.a, "A");
        for r in [&k.a, &k.b] {
            assert_eq!(l(r, "n.md"), "B\n");
            assert_eq!(l(r, "s.md"), "A\n");
        }
    }
    #[test]
    fn n_envoie_ni_corbeille_ni_reglages_caches() {
        let k = banc();
        for c in [".trash/x.md", ".obsidian/plugins/p/data.json", ".cortex/propositions/p.json", "d/é.md"] {
            let p = k.a.join(c);
            fs::create_dir_all(p.parent().unwrap()).unwrap();
            fs::write(p, "x").unwrap();
        }
        s(&k.a, "A");
        s(&k.b, "B");
        assert!(k.b.join(".cortex/propositions/p.json").exists() && k.b.join("d/é.md").exists());
        assert!(!k.b.join(".trash").exists() && !k.b.join(".obsidian").exists());
    }
    #[test]
    fn ignore_un_dossier_sans_depot_ou_dans_un_autre_depot() {
        let k = banc();
        let sous = k.a.join("sous");
        fs::create_dir(&sous).unwrap();
        assert!(reglee(&k.a) && !reglee(&sous));
        assert!(!reglee(tempfile::tempdir().unwrap().path()));
    }
}
