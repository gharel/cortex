# Cortex : règles pour les agents

Application de notes Markdown. Lire `docs/ARCHITECTURE.md` avant de toucher à la synchro ou à l’assistant.

## À ne jamais faire

- **Aucune donnée personnelle dans ce dépôt public** : ni nom de coffre réel, ni chemin de poste, ni extrait de note, ni clé.
- **Ne jamais tester sur un vrai coffre.** Copier, ou utiliser `COFFRE` de `tests/e2e/faux.ts`.
- **Aucun son** : Chromium avec `--mute-audio` ; ni lecture ni contexte audio quand `navigator.webdriver` est vrai.
- Ne pas interpréter le HTML des notes, ne pas charger leurs images distantes.
- Ne pas laisser l’assistant écrire sans accord de l’utilisateur.

## Règles de code

- Écrire un fichier seulement par `etat.ts` (`ecrireNote`, `creerNote`, `ecrireJson`…) : chaque écriture porte l’empreinte attendue.
- Toute modification de `synchro.ts` garde le test au hasard vert, et se reporte dans `synchro.rs`.
- Les fins de ligne et l’encodage d’une note sont conservés. Une modification ne touche que les lignes visées.
- `src/maj.ts`, `src/notes.ts`, `src/styles/notes.css` et `src/styles/socle-shadcn.css` sont des copies du socle de `gharel/perso` : ne pas les modifier ici.
- Français partout, typographie comprise. Pas d’emoji dans l’interface, graisse 600 au plus, cibles de 44 px au doigt, de 320 à 1 440 px sans débordement.

## Vérifier

`npm run check`, `npm run test:e2e`, puis `cargo test` dans `src-tauri`. L’application Windows construite : `node tests/windows/essai.mjs`, puis la version portable : `node tests/windows/portable.mjs`. La mise à jour : `node tests/windows/maj.mjs`, dans l’intégration continue (sur un poste, construire les deux versions avec un `productName` et un `identifier` d’essai). La transcription réelle : `tests/e2e/whisper.manuel.ts`.

## Publier

Pousser sur `main` publie le site. Pour Windows : même version dans `package.json` et `src-tauri/Cargo.toml`, section dans `CHANGELOG.md`, entrée en tête de `src/notes-version.ts` (une phrase par nouveauté, pour l’utilisateur), puis étiquette `vX.Y.Z`. Le flux signe la mise à jour avec les secrets `TAURI_SIGNING_PRIVATE_KEY` et `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` : ne jamais committer ni changer cette clé, les copies installées refuseraient la suite.
