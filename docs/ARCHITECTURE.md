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

## Formats

- Son, dessin (`.svg`) et photo : fichiers à côté de la note, intégrés par `![[fichier]]`. Les photos sont réduites à 2 000 px et perdent leur position GPS.
- Tâche : `- [ ] Titre [due:: 2026-12-18] [repeat:: every week]`, format Dataview lu par Tasks. Les symboles 📅 et 🔁 sont lus aussi.
- Heure de rappel, propre à Cortex : `[rappel:: 2026-12-18T08:00]`.
- `.cortex/` : propositions de l’assistant, demandes du téléphone au PC, automatisations, favoris.

## Éditeur, propriétés et vues

- Le fichier reste la seule source. L’éditeur (`src/ui/ecriture.ts`) habille le texte Markdown sans le réécrire : la ligne du curseur montre ses marques, les autres leur rendu. Une modification ne touche que les lignes visées.
- L’en-tête et le titre sont tenus à part du corps (`separer`, `src/coeur/md.ts`) et montrés comme un formulaire. `src/coeur/proprietes.ts` change une propriété sans toucher aux autres lignes, commentaires compris.
- Une vue réunit les notes d’un même `type`. Ses filtres et son tri sont gardés dans les réglages de l’appareil, pas dans le coffre.
- Les dossiers des captures, des archives, des notes du jour et des modèles sont reconnus à leur nom, et réglables. Les modèles acceptent `{{title}}`, `{{date}}` et `{{time}}`.
- Une note supprimée va dans `.trash`, comme dans Obsidian, sur l’appareil où elle a été supprimée. Une note déplacée n’y laisse pas de copie.

## Assistant

- Le contenu des notes est transmis comme donnée, entre balises, avec la consigne de ne pas l’exécuter. Si le coffre contient `AGENTS.md`, il sert de règles.
- L’assistant n’écrit rien sans accord. Il peut proposer de mettre à la corbeille une note à trier dont il a repris le contenu, jamais une autre. Sa réponse est vérifiée : une opération sur une note non fournie fait refuser l’ensemble.
- Dans une note, son texte s’affiche à côté du passage, et ne le remplace qu’après « Accepter ».
- Une proposition acceptée est fusionnée avec la note si elle a changé entre-temps.
- Seules les notes réellement fournies au modèle peuvent être citées comme sources.

## Mise à jour sur Windows

Au lancement puis toutes les six heures, l’application lit `latest.json` dans la dernière version publiée sur GitHub et télécharge l’installateur. Elle l’installe quand l’utilisateur redémarre Cortex depuis le bandeau, ou quand il le quitte. Le greffon de Tauri refuse un installateur qui n’est pas signé par la clé de Cortex, dont la partie publique est dans `tauri.conf.json`. La fenêtre ne choisit ni l’adresse ni le fichier (`src-tauri/src/mise_a_jour.rs`).

La clé privée n’est que dans les secrets GitHub du dépôt et dans une sauvegarde hors du dépôt. Si elle est perdue, chaque poste devra réinstaller Cortex à la main une fois.

## Limites

1. **Modèle local depuis un téléphone** : une page HTTPS ne peut pas appeler le PC. La demande passe par la synchro et attend que l’application Windows soit ouverte.
2. **Clés sur le web** : chiffrées par une clé non exportable, mais un script exécuté dans la page pourrait les utiliser. D’où une règle CSP stricte, et le conseil d’un plafond de dépense.
3. **Rappels, application fermée** : il faut le [relais](RELAIS.md). Sur Windows, Cortex reste près de l’horloge quand on ferme sa fenêtre.
4. **Médias** : git garde tout. Au-delà de quelques centaines de mégaoctets de sons et de photos, la synchro ralentit.
5. **Renommer** en changeant seulement la casse n’est pas possible sous Windows.
6. **Installateur non signé** par un certificat Windows : un avertissement peut s’afficher à la première installation.
