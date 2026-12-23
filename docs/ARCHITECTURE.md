# Architecture

```
        interface commune (Preact, CodeMirror)      src/ui
                        |
        état, capture, rappels, assistant           src/*.ts
                        |
        cœur sans dépendance à l'écran              src/coeur
            |                           |
   Windows (Tauri, Rust)          navigateur        src/plateforme
   dossier réel + git             IndexedDB + API GitHub
            \______ dépôt GitHub privé ______/
```

## Choix

| Besoin | Choix | Raison |
|---|---|---|
| Base commune | TypeScript, Preact, Vite | Une seule interface pour trois supports |
| Windows | Tauri 2 | Vrais fichiers, coffre à clés, appels au réseau local |
| Téléphone | PWA | Pas de Mac ni de compte développeur payant |
| Éditeur | CodeMirror 6 | Garde le Markdown intact ; les éditeurs riches réécrivent le fichier |
| Synchro | Dépôt GitHub privé | Historique complet, sans serveur à tenir |
| Transcription | Whisper small, dans un fil à part | Gratuit, et le son ne quitte pas l’appareil ; OpenAI en option |

## Synchronisation

Chaque appareil garde le dernier état commun (« base »). Pour chaque fichier, on compare base, local et distant par empreinte git :

- un seul côté a changé : sa version passe ;
- les deux ont changé : fusion à trois textes. En cas d’échec, la version du dépôt reste en place et celle de l’appareil devient `Nom (conflit, appareil, date).md` ;
- modifié d’un côté, supprimé de l’autre : la modification est gardée.

L’envoi précède l’écriture locale. Toute écriture vérifie l’empreinte attendue : une frappe faite pendant le réseau n’est jamais écrasée, elle est fusionnée au tour suivant. Le test `synchro.test.ts` rejoue 300 scénarios au hasard et vérifie qu’aucune ligne ne disparaît.

Windows applique les mêmes règles avec la commande `git` (`src-tauri/src/synchro.rs`). Les nouveaux fichiers des dossiers cachés ne sont pas envoyés : les extensions d’Obsidian y rangent parfois des clés.

Sur le web, la base retient de quel dépôt elle vient. Si le dépôt change, elle est vidée : sinon, les notes absentes du nouveau dépôt passeraient pour supprimées.

## Connexion à GitHub

« Se connecter avec GitHub » suit le parcours par code de GitHub (« device flow »), avec une application GitHub sans secret (`src/coeur/connexion.ts`, `src/connexion.ts`). Mise en place : [CONNEXION.md](CONNEXION.md).

- **Relais** : GitHub refuse ces demandes venues d’une page web. `relais/connexion.js` les transmet, sans mémoire ni journal. L’application Windows appelle GitHub directement.
- **Jetons** : gardés comme les clés d’IA. Ils durent huit heures et sont renouvelés dix minutes avant la fin. Le renouvellement ne sert qu’une fois : un verrou l’empêche de partir de deux onglets. Seul un refus de GitHub demande de se reconnecter ; un relais muet se réessaie.
- **Windows** : Cortex crée le dossier, ou relie un dossier de notes existant, dont les notes sont ajoutées au dépôt. Git reçoit le jeton par son environnement, pour `github.com` seulement : il n’apparaît ni dans la liste des programmes ni dans le dépôt. Un dossier relié par l’accès git du PC continue de s’en servir.

## Formats

- Son, dessin (`.svg`) et photo : fichiers à côté de la note, intégrés par `![[fichier]]`. Les photos sont réduites à 2 000 px et perdent leur position GPS.
- Tâche : `- [ ] Titre [due:: 2026-12-18] [repeat:: every week]`, format Dataview lu par Tasks. Les symboles 📅 et 🔁 sont lus aussi.
- Heure de rappel, propre à Cortex : `[rappel:: 2026-12-18T08:00]`.
- `.cortex/` : propositions de l’assistant, demandes du téléphone au PC, automatisations, favoris, vues, versions nommées, dossiers vides voulus, notes de l’exemple.

## Éditeur, propriétés et vues

- Le fichier reste la seule source. L’éditeur (`src/ui/ecriture.ts`) habille le texte Markdown sans le réécrire : la ligne du curseur montre ses marques, les autres leur rendu. Une modification ne touche que les lignes visées.
- L’en-tête et le titre sont tenus à part du corps (`separer`, `src/coeur/md.ts`) et montrés comme un formulaire. `src/coeur/proprietes.ts` change une propriété sans toucher aux autres lignes, commentaires compris.
- Une vue réunit les notes d’un même `type`. Les vues créées, réglées ou retirées sont dans `.cortex/vues.json`, communes aux appareils. Leurs filtres et leur tri sont gardés dans les réglages de l’appareil, pas dans le coffre.
- `src/coeur/lecture.ts` lit la date, l’heure et la répétition écrites en fin de titre d’une tâche. Dans le doute, il ne comprend rien et laisse le texte ; l’écran montre ce qui est compris avant l’ajout.
- `nomNote` donne le nom affiché (« Mardi 22 décembre »), `nomEcrit` celui à écrire dans un fichier (« 2026-12-22 »).
- Couleurs : `src/coeur/teintes.ts` donne une teinte à chaque type de note et à chaque statut, sans aucune en commun, posée en `data-t` ; `src/styles/cortex.css` en fixe la couleur en clair et en sombre. Un statut inconnu garde toujours la même. La couleur ne porte jamais seule une information : un nom, une forme ou un compte la double.
- Les dossiers des captures, des archives, des notes du jour et des modèles sont reconnus à leur nom, et réglables. Les modèles acceptent `{{title}}`, `{{date}}` et `{{time}}`.
- La frappe est copiée aussitôt dans le navigateur (`src/brouillons.ts`) : fermer avant l’enregistrement ne perd rien, elle est reprise à l’ouverture, fusionnée si la note a changé.
- Les longues listes et le graphe s’affichent par morceaux : un coffre de 2 000 notes reste fluide.
- Une note supprimée va dans `.trash`, comme dans Obsidian, sur l’appareil où elle a été supprimée. Une note déplacée n’y laisse pas de copie.

## Versions des notes

- Avec la synchro, les versions viennent du dépôt : les commits rapprochés d’un même appareil n’en font qu’une. L’historique suit une note renommée. Sur le web, il est lu par l’API GitHub à la demande ; sur Windows, par `git log`.
- Sans synchro, ou avant l’envoi, chaque période d’écriture est gardée 90 jours dans l’appareil (IndexedDB). Une période se ferme après 15 minutes d’arrêt ou deux heures d’écriture.
- Une version nommée est un fichier de `.cortex/versions/`, avec son texte : elle ne s’efface pas et suit la synchro.
- Restaurer ou reprendre un passage écrit une nouvelle version de la note : l’état d’avant reste dans la liste. Le nom de la note, lui, ne change pas.

## Assistant

- Le contenu des notes est transmis comme donnée, entre balises, avec la consigne de ne pas l’exécuter. Si le coffre contient `AGENTS.md`, il sert de règles.
- L’assistant n’écrit rien sans accord. Il peut proposer de mettre à la corbeille une note à trier dont il a repris le contenu, jamais une autre. Sa réponse est vérifiée : une opération sur une note non fournie fait refuser l’ensemble.
- Dans une note, son texte s’affiche à côté du passage, et ne le remplace qu’après « Accepter ».
- Une proposition acceptée est fusionnée avec la note si elle a changé entre-temps.
- Seules les notes réellement fournies au modèle peuvent être citées comme sources.

## Mise à jour sur Windows

Au lancement puis toutes les six heures, l’application lit `latest.json` dans la dernière version publiée sur GitHub et télécharge l’installateur. Elle l’installe quand l’utilisateur redémarre Cortex depuis le bandeau, ou quand il le quitte. Le greffon de Tauri refuse un installateur qui n’est pas signé par la clé de Cortex, dont la partie publique est dans `tauri.conf.json`. La fenêtre ne choisit ni l’adresse ni le fichier (`src-tauri/src/mise_a_jour.rs`).

La clé privée n’est que dans les secrets GitHub du dépôt et dans une sauvegarde hors du dépôt. Si elle est perdue, chaque poste devra réinstaller Cortex à la main une fois.

## Version portable

Le même programme, publié sous un nom qui contient « portable » (`src-tauri/src/portable.rs`). Il range ses réglages et les données de sa fenêtre dans `Cortex-donnees`, à côté de lui, et note un dossier de notes voisin sans la lettre du lecteur. Il porte un identifiant distinct de la copie installée. Il cherche les nouvelles versions mais ouvre la page de téléchargement au lieu d’installer. Seules traces sur le PC : les clés d’IA dans le gestionnaire d’identification, et une entrée de registre sans laquelle Windows n’affiche pas les rappels.

## Limites

1. **Modèle local depuis un téléphone** : une page HTTPS ne peut pas appeler le PC. La demande passe par la synchro et attend que l’application Windows soit ouverte.
2. **Clés sur le web** : chiffrées par une clé non exportable, mais un script exécuté dans la page pourrait les utiliser. D’où une règle CSP stricte, et le conseil d’un plafond de dépense.
3. **Rappels, application fermée** : il faut le [relais](RELAIS.md). Sur Windows, Cortex reste près de l’horloge quand on ferme sa fenêtre.
4. **Médias** : git garde tout. Au-delà de quelques centaines de mégaoctets de sons et de photos, la synchro ralentit.
5. **Renommer** en changeant seulement la casse n’est pas possible sous Windows.
6. **Programmes non signés** par un certificat Windows : un avertissement peut s’afficher au premier lancement.
