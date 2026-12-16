# Cortex

Notes Markdown et second cerveau, avec l’IA de son choix. Sur Windows, sur le web et sur téléphone.

**Ouvrir** : https://gharel.github.io/cortex/ · **Windows** : [dernière version](https://github.com/gharel/cortex/releases/latest)

![Cortex sur téléphone : tâches du jour, note et graphe](docs/telephone.png)

## Ce que fait Cortex

- **Vos fichiers restent des fichiers.** Des `.md` dans des dossiers, lisibles par Obsidian ou n’importe quel éditeur.
- **Capturer** du texte, une dictée, un dessin, une photo ou un lien, en deux gestes.
- **Relier** : liens `[[entre notes]]`, notes qui citent, graphe, recherche tolérante aux fautes.
- **Tâches** datées et récurrentes au format du plugin Tasks d’Obsidian, avec rappels.
- **Synchroniser** par un dépôt GitHub privé. Deux passages différents sont fusionnés ; le même passage est gardé en double. Rien n’est écrasé.
- **Assistant** au choix : Claude, OpenAI, ou un modèle local par LM Studio ou Unsloth. Il répond avec ses sources et propose des changements, que vous acceptez ou refusez.

## Commencer

**Sur le web ou le téléphone.** Ouvrez l’adresse ci-dessus. Sur iPhone : Partager, puis « Sur l’écran d’accueil ». Pour synchroniser, créez un dépôt GitHub privé contenant au moins un fichier, puis un [jeton « fine-grained »](https://github.com/settings/personal-access-tokens/new) limité à ce dépôt, avec le droit *Contents : Read and write*. Collez-le dans Réglages.

**Sur Windows.** Installez, puis choisissez le dossier de vos notes. S’il s’agit d’un dépôt git relié à GitHub, la synchro marche aussitôt avec l’accès git du PC. L’installateur n’est pas signé : Windows peut afficher un avertissement au premier lancement.

**Rappels, application fermée.** Voir [docs/RELAIS.md](docs/RELAIS.md).

## Où vont les données

| Donnée | Où |
|---|---|
| Notes, sons, photos | Votre appareil et votre dépôt GitHub privé |
| Clés et jetons | Coffre de Windows ; sur le web, chiffrés dans le navigateur, protection plus faible |
| Passages utiles à une question | Le moteur d’IA choisi, au moment de la demande |
| Heures des rappels | Votre relais Cloudflare, si vous en installez un |

Cortex n’a ni serveur, ni compte, ni mesure d’audience.

## Développer

Node 24 et, pour l’application Windows, Rust stable.

```
npm ci
npm run dev          # http://localhost:1430
npm run check        # types et tests du cœur
npm run test:e2e     # parcours dans Chromium
npm run tauri dev    # application Windows
```

Architecture et limites : [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Licence [MIT](LICENSE). Icônes [Lucide](https://lucide.dev) (ISC).
