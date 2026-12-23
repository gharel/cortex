//! Synchro par git, avec l'accès déjà réglé sur ce PC. Mêmes règles que la version web : fusion ligne à ligne,
//! et en cas de conflit la version distante reste en place, celle du PC est gardée à côté.

use crate::coffre::{libre, remplacer};
use base64::{Engine, engine::general_purpose::STANDARD};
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

/// Jeton de la connexion GitHub ; vide, git se sert de l'accès déjà réglé sur le PC.
#[derive(Clone, Copy)]
pub struct Acces<'a>(&'a str);
impl<'a> Acces<'a> {
    pub fn du_pc() -> Self {
        Acces("")
    }
    pub fn lire(jeton: &'a str) -> Result<Self, String> {
        let bon = jeton.len() < 2000 && jeton.chars().all(|c| c.is_ascii_alphanumeric() || "_-.".contains(c));
        bon.then_some(Acces(jeton)).ok_or_else(|| "Jeton illisible.".into())
    }
}
/// Début du message que l'interface reconnaît pour renouveler le jeton.
const REFUS: &str = "Accès refusé par GitHub";
fn echec_reseau(debut: &str, stderr: &[u8], acces: Acces) -> String {
    let e = texte(stderr);
    let refuse = ["Authentication failed", "could not read Username", "could not read Password", "Invalid username"].iter().any(|x| e.contains(x));
    if refuse && !acces.0.is_empty() { format!("{REFUS} : {e}") } else { format!("{debut} : {e}") }
}

fn git(racine: &Path, args: &[&str]) -> Result<Output, String> {
    git_par(racine, args, Acces::du_pc())
}
fn git_par(racine: &Path, args: &[&str], acces: Acces) -> Result<Output, String> {
    let mut c = Command::new("git");
    if !acces.0.is_empty() {
        // Par l'environnement : le jeton n'apparaît ni dans la liste des programmes, ni dans la configuration du dépôt.
        // Il ne part que vers github.com, et le gestionnaire d'identifiants du PC est laissé de côté.
        let entete = format!("Authorization: Basic {}", STANDARD.encode(format!("x-access-token:{}", acces.0)));
        for (k, v) in [("COUNT", "2"), ("KEY_0", "credential.helper"), ("VALUE_0", ""), ("KEY_1", "http.https://github.com/.extraheader"), ("VALUE_1", &entete)] {
            c.env(format!("GIT_CONFIG_{k}"), v);
        }
    }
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

/// Un état passé du fichier dans le dépôt.
#[derive(serde::Serialize, Debug)]
pub struct Passe {
    pub commit: String,
    /// En millisecondes.
    pub quand: u64,
    pub message: String,
    /// Chemin du fichier à ce moment-là : il a pu être renommé.
    pub chemin: String,
}
/// Vrai si le dossier est la racine de son dépôt. Un dossier de notes posé dans un autre dépôt n'est ni synchronisé
/// ni raconté : ce dépôt a sa propre vie.
fn est_depot(racine: &Path) -> bool {
    let vrai = |p: &Path| std::fs::canonicalize(p).ok();
    reussir(racine, &["rev-parse", "--show-toplevel"]).is_ok_and(|h| vrai(Path::new(&h)).is_some_and(|h| vrai(racine) == Some(h)))
}
/// Historique d'une note, 300 états à la fois, renommages suivis. `None` sans dépôt.
pub fn histoire(racine: &Path, chemin: &str, saut: usize) -> Result<Option<Vec<Passe>>, String> {
    if !est_depot(racine) || !git(racine, &["rev-parse", "-q", "--verify", "HEAD"])?.status.success() {
        return Ok(None);
    }
    // Pas de `--skip` : git ne suivrait plus un renommage fait dans les commits sautés.
    let format = "--format=%x1e%H%x1f%ct%x1f%s";
    let r = reussir(racine, &["log", "--follow", "--no-merges", "--name-only", "-n", &(saut + 300).to_string(), format, "--", chemin])?;
    let un = |l: &str| {
        let (tete, suite) = l.split_once('\n').unwrap_or((l, ""));
        let mut c = tete.split('\u{1f}');
        let (commit, quand, message) = (c.next()?, c.next()?.parse::<u64>().ok()?, c.next().unwrap_or(""));
        let nom = suite.lines().map(str::trim).find(|x| !x.is_empty()).unwrap_or(chemin);
        Some(Passe { commit: commit.into(), quand: quand * 1000, message: message.into(), chemin: nom.into() })
    };
    Ok(Some(r.split('\u{1e}').filter(|l| !l.trim().is_empty()).skip(saut).filter_map(un).collect()))
}
/// Contenu d'un fichier à un commit, avec les fins de ligne du poste. `None` s'il n'y était pas.
pub fn lire_passe(racine: &Path, commit: &str, chemin: &str) -> Result<Option<Vec<u8>>, String> {
    if commit.len() < 40 || !commit.chars().all(|c| c.is_ascii_hexdigit()) || !est_depot(racine) {
        return Err("Version inconnue.".into());
    }
    let o = git(racine, &["cat-file", "--filters", &format!("{commit}:{chemin}")])?;
    Ok(o.status.success().then_some(o.stdout))
}

struct Amont {
    distant: String,
    branche: String,
}
fn amont(racine: &Path) -> Option<Amont> {
    if !est_depot(racine) {
        return None;
    }
    let b = reussir(racine, &["symbolic-ref", "--short", "HEAD"]).ok()?;
    let distant = reussir(racine, &["config", &format!("branch.{b}.remote")]).ok()?;
    let branche = reussir(racine, &["config", &format!("branch.{b}.merge")]).ok()?;
    Some(Amont { distant, branche })
}
#[derive(serde::Serialize, Debug, PartialEq)]
pub struct Relie {
    /// « compte/nom » sur GitHub, vide ailleurs.
    pub depot: String,
    /// Relié par Cortex : la synchro se sert de la connexion, pas de l'accès du PC.
    pub connexion: bool,
}
pub fn relie(racine: &Path) -> Option<Relie> {
    let a = amont(racine)?;
    let url = reussir(racine, &["config", "--get", &format!("remote.{}.url", a.distant)]).unwrap_or_default();
    let depot = ["https://github.com/", "git@github.com:", "ssh://git@github.com/"].iter().find_map(|d| url.strip_prefix(d)).map(|r| r.trim_end_matches('/').trim_end_matches(".git").to_string());
    Some(Relie { depot: depot.unwrap_or_default(), connexion: reussir(racine, &["config", "--local", "--get", "cortex.connexion"]).is_ok_and(|v| v == "true") })
}
pub fn present() -> bool {
    git(&std::env::temp_dir(), &["--version"]).is_ok_and(|o| o.status.success())
}

/// Marque, dans `.git`, d'une récupération qui n'est pas finie.
const ESSAI: &str = "cortex-en-cours";
/// Récupère un dépôt dans `racine`, ou y relie les notes qui s'y trouvent déjà : elles sont ajoutées à côté de celles du
/// dépôt, et un même nom au contenu différent donne deux fichiers. En cas d'échec, le dossier redevient ordinaire.
pub fn relier(racine: &Path, url: &str, branche: &str, auteur: (&str, &str), appareil: &str, quand: &str, acces: Acces) -> Result<Bilan, String> {
    let depot = racine.join(".git");
    // Cortex fermé pendant une récupération : ce `.git` inachevé est le sien, on repart de zéro. Les notes restent en place.
    if depot.is_dir() && depot.join(ESSAI).is_file() {
        std::fs::remove_dir_all(&depot).map_err(|e| format!("La récupération précédente n'a pas pu être reprise : {e}"))?;
    }
    if depot.exists() {
        return Err("Ce dossier est déjà un dépôt git : choisis-en un autre.".into());
    }
    std::fs::create_dir_all(racine).map_err(|e| format!("Le dossier n'a pas pu être créé : {e}"))?;
    let vide = std::fs::read_dir(racine).map_err(|e| e.to_string())?.next().is_none();
    let faire = || -> Result<Bilan, String> {
        reussir(racine, &["init", "-q", "-b", branche])?;
        std::fs::write(depot.join(ESSAI), "").map_err(|e| e.to_string())?;
        for (k, v) in [("user.name", auteur.0), ("user.email", auteur.1)] {
            // L'identité déjà réglée sur le PC est gardée.
            if !v.is_empty() && !git(racine, &["config", "--get", k])?.status.success() {
                reussir(racine, &["config", "--local", k, v])?;
            }
        }
        reussir(racine, &["config", "--local", "core.longpaths", "true"])?;
        reussir(racine, &["remote", "add", "origin", url])?;
        let f = git_par(racine, &["fetch", "-q", "origin"], acces)?;
        if !f.status.success() {
            return Err(echec_reseau("Le dépôt est injoignable", &f.stderr, acces));
        }
        let suivi = format!("origin/{branche}");
        let mut bilan = Bilan::default();
        if vide {
            reussir(racine, &["checkout", "-q", "-B", branche, "--track", &suivi])?;
        } else {
            enregistrer(racine, appareil)?;
            if git(racine, &["rev-parse", "-q", "--verify", "HEAD"])?.status.success() {
                reussir(racine, &["branch", "-q", &format!("--set-upstream-to={suivi}")])?;
                bilan.conflits = fusionner(racine, appareil, quand, &["--allow-unrelated-histories"]).inspect_err(|_| {
                    let _ = git(racine, &["merge", "--abort"]);
                })?;
            } else {
                // Rien à envoyer (dossiers cachés seulement).
                reussir(racine, &["checkout", "-q", "-B", branche, "--track", &suivi])?;
            }
        }
        reussir(racine, &["config", "--local", "cortex.connexion", "true"])?;
        bilan.recus = reussir(racine, &["ls-files"])?.lines().count();
        std::fs::remove_file(depot.join(ESSAI)).map_err(|e| e.to_string())?;
        Ok(bilan)
    };
    faire().inspect_err(|_| {
        // Ce `.git` vient d'être créé ici : les notes, elles, ne sont pas touchées.
        let _ = std::fs::remove_dir_all(&depot);
        if vide {
            let _ = std::fs::remove_dir(racine);
        }
    })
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

fn fusionner(racine: &Path, appareil: &str, quand: &str, options: &[&str]) -> Result<Vec<String>, String> {
    let o = git(racine, &[&["merge", "--no-edit", "-q"], options, &["@{upstream}"]].concat())?;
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

/// Nom d'appareil utilisable dans un nom de fichier.
pub fn nettoyer(appareil: &str) -> String {
    let a: String = appareil.chars().filter(|c| c.is_alphanumeric() || " -_".contains(*c)).take(40).collect();
    if a.trim().is_empty() { "PC".into() } else { a.trim().into() }
}

pub fn synchroniser(racine: &Path, verrou: &Mutex<()>, appareil: &str, quand: &str, acces: Acces) -> Result<Bilan, String> {
    let a = amont(racine).ok_or("Ce dossier n'est pas relié à un dépôt git.")?;
    let appareil = &nettoyer(appareil);
    for m in ["MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "rebase-merge", "rebase-apply"] {
        if racine.join(reussir(racine, &["rev-parse", "--git-path", m])?).exists() {
            return Err("Une fusion git est déjà en cours dans ce dossier : termine-la d'abord.".into());
        }
    }
    let mut bilan = Bilan::default();
    for _ in 0..5 {
        // Le réseau se passe du verrou : on peut continuer à écrire pendant ce temps.
        let f = git_par(racine, &["fetch", "-q", &a.distant], acces)?;
        if !f.status.success() {
            return Err(echec_reseau("Le dépôt est injoignable", &f.stderr, acces));
        }
        let envoi = {
            let _v = verrou.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
            enregistrer(racine, appareil)?;
            let avant = reussir(racine, &["rev-parse", "HEAD"])?;
            if reussir(racine, &["rev-list", "--count", "HEAD..@{upstream}"])? != "0" {
                match fusionner(racine, appareil, quand, &[]) {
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
        let p = git_par(racine, &["push", "-q", &a.distant, &format!("HEAD:{}", a.branche)], acces)?;
        if p.status.success() {
            bilan.envoyes += n;
            return Ok(bilan);
        }
        let e = texte(&p.stderr);
        if !["rejected", "fetch first", "non-fast-forward", "cannot lock ref"].iter().any(|x| e.contains(x)) {
            return Err(echec_reseau("L'envoi a échoué", &p.stderr, acces));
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
        synchroniser(r, &Mutex::new(()), n, "2026-12-16 0900", Acces::du_pc()).unwrap()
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
    fn raconte_les_versions_d_une_note_meme_renommee() {
        let k = banc();
        fs::create_dir(k.a.join("d")).unwrap();
        fs::write(k.a.join("n.md"), "un\ndeux\ntrois\nquatre\nCINQ\n").unwrap();
        s(&k.a, "PC");
        fs::rename(k.a.join("n.md"), k.a.join("d/é.md")).unwrap();
        s(&k.a, "PC");
        let h = histoire(&k.a, "d/é.md", 0).unwrap().unwrap();
        assert_eq!(h.iter().map(|p| p.chemin.as_str()).collect::<Vec<_>>(), ["d/é.md", "n.md", "n.md"]);
        assert_eq!(h[0].message, "Cortex : depuis PC");
        assert!(h[2].quand > 1_700_000_000_000);
        let texte = |i: usize| String::from_utf8(lire_passe(&k.a, &h[i].commit, &h[i].chemin).unwrap().unwrap()).unwrap();
        assert!(texte(1).contains("CINQ") && texte(2).contains("cinq"));
        assert_eq!(histoire(&k.a, "d/é.md", 1).unwrap().unwrap().len(), 2);
        assert!(lire_passe(&k.a, &h[2].commit, "absente.md").unwrap().is_none());
        assert!(lire_passe(&k.a, "HEAD", "n.md").is_err());
        assert!(histoire(tempfile::tempdir().unwrap().path(), "n.md", 0).unwrap().is_none());
    }
    #[test]
    fn ignore_un_dossier_sans_depot_ou_dans_un_autre_depot() {
        let k = banc();
        let sous = k.a.join("sous");
        fs::create_dir(&sous).unwrap();
        assert!(relie(&k.a).is_some() && relie(&sous).is_none());
        assert!(relie(tempfile::tempdir().unwrap().path()).is_none());
    }
    const MOI: (&str, &str) = ("essai", "1+essai@users.noreply.github.com");
    fn r(racine: &Path, k: &Banc) -> Result<Bilan, String> {
        relier(racine, &k.a.with_file_name("depot").to_string_lossy(), "main", MOI, "PC", "2026-12-16 0900", Acces::du_pc())
    }
    #[test]
    fn recupere_un_depot_dans_un_dossier_neuf_puis_synchronise() {
        let k = banc();
        let c = k.a.with_file_name("neuf").join("notes");
        assert_eq!(r(&c, &k).unwrap().recus, 2);
        assert_eq!(l(&c, "s.md"), "s\n");
        assert_eq!(relie(&c), Some(Relie { depot: String::new(), connexion: true }));
        fs::write(c.join("n.md"), "neuf\n").unwrap();
        s(&c, "PC");
        s(&k.a, "A");
        assert_eq!(l(&k.a, "n.md"), "neuf\n");
        assert!(r(&c, &k).is_err() && c.join(".git").exists());
    }
    #[test]
    fn relie_un_dossier_de_notes_sans_rien_perdre() {
        let k = banc();
        let c = k.a.with_file_name("carnet");
        fs::create_dir_all(c.join(".obsidian")).unwrap();
        fs::write(c.join(".obsidian/cle.json"), "secret").unwrap();
        fs::write(c.join("s.md"), "autre\n").unwrap();
        fs::write(c.join("é.md"), "à moi\n").unwrap();
        assert_eq!(r(&c, &k).unwrap().conflits, ["s (conflit, PC, 2026-12-16 0900).md"]);
        s(&c, "PC");
        s(&k.a, "A");
        for d in [&c, &k.a] {
            assert_eq!(l(d, "s.md"), "s\n");
            assert_eq!(l(d, "s (conflit, PC, 2026-12-16 0900).md"), "autre\n");
            assert_eq!(l(d, "é.md"), "à moi\n");
            assert!(d.join("n.md").exists());
        }
        assert!(c.join(".obsidian/cle.json").exists() && !k.a.join(".obsidian").exists());
    }
    #[test]
    fn reprend_une_recuperation_interrompue_mais_pas_un_depot_etranger() {
        let k = banc();
        let c = k.a.with_file_name("coupe");
        fs::create_dir(&c).unwrap();
        fs::write(c.join("s.md"), "s\n").unwrap();
        reussir(&c, &["init", "-q"]).unwrap();
        assert!(r(&c, &k).unwrap_err().contains("déjà un dépôt git") && c.join(".git").exists());
        fs::write(c.join(".git").join(ESSAI), "").unwrap();
        assert!(r(&c, &k).unwrap().conflits.is_empty());
        assert!(!c.join(".git").join(ESSAI).exists() && c.join("n.md").exists());
    }
    #[test]
    fn un_depot_injoignable_laisse_le_dossier_intact() {
        let k = banc();
        let [c, neuf] = ["carnet", "jamais"].map(|n| k.a.with_file_name(n));
        fs::create_dir(&c).unwrap();
        fs::write(c.join("a.md"), "a\n").unwrap();
        for d in [&c, &neuf] {
            assert!(relier(d, &k.a.with_file_name("absent").to_string_lossy(), "main", MOI, "PC", "x", Acces::du_pc()).unwrap_err().contains("injoignable"));
        }
        assert_eq!(fs::read_dir(&c).unwrap().count(), 1);
        assert!(!neuf.exists());
    }
    #[test]
    fn le_jeton_passe_par_l_environnement_et_vers_github_seulement() {
        let k = banc();
        let a = Acces::lire("ghu_Essai123").unwrap();
        let v = |u: &str| texte(&git_par(&k.a, &["config", "--get-urlmatch", "http.extraheader", u], a).unwrap().stdout);
        assert_eq!(v("https://github.com/moi/notes"), format!("Authorization: Basic {}", STANDARD.encode("x-access-token:ghu_Essai123")));
        assert_eq!(v("https://github.com.exemple.invalid/moi/notes"), "");
        assert!(!fs::read_to_string(k.a.join(".git/config")).unwrap().contains("Basic"));
        assert!(Acces::lire("a\nb").is_err());
        assert!(echec_reseau("x", b"fatal: Authentication failed for", a).starts_with(REFUS));
        assert!(!echec_reseau("x", b"fatal: Authentication failed for", Acces::du_pc()).starts_with(REFUS));
    }
}
