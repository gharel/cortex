# Cortex

Notes Markdown et second cerveau, avec l’IA de son choix. Sur Windows, sur le web et sur téléphone.

**Ouvrir** : https://gharel.github.io/cortex/ · **Windows** : [dernière version](https://github.com/gharel/cortex/releases/latest)

![Cortex sur téléphone : tâches du jour, note avec ses propriétés et projets en kanban](docs/telephone.png)

## Ce que fait Cortex

- **Tes fichiers restent des fichiers.** Des `.md` dans des dossiers, lisibles par Obsidian ou n’importe quel éditeur.
- **Capturer** du texte, une dictée, un dessin, une photo ou un lien, en deux gestes.
- **Écrire** : la mise en forme apparaît pendant la frappe. « / » insère un titre, une tâche, un tableau ou une image, et le fichier reste du Markdown.
- **Organiser** : propriétés à remplir, modèles, note du jour, et vues en tableau, kanban, calendrier ou galerie. Un contrôle du coffre relève liens cassés, fichiers introuvables, retards et statuts vides.
- **Relier** : liens `[[entre notes]]`, notes qui citent, étiquettes, graphe, recherche tolérante aux fautes, avec le passage trouvé.
- **Tâches** datées ou non, récurrentes, comprises en toutes lettres (« demain à 9 h »), reportées en un geste, au format du plugin Tasks d’Obsidian, avec rappels.
- **Remonter le temps** : chaque note garde ses versions. Compare, reprends un passage ou restaure tout.
- **Synchroniser** par un dépôt GitHub privé, en se connectant avec GitHub. Deux passages différents sont fusionnés ; le même passage est gardé en double. Rien n’est écrasé.
- **Assistant** au choix : Claude, OpenAI, ou un modèle local par LM Studio ou Unsloth. Il répond avec ses sources, reformule ou résume dans la note, et propose des changements que tu acceptes ou refuses. La conversation se suit d’une question à l’autre.

## Commencer

**Sur le web ou le téléphone.** Ouvre l’adresse ci-dessus. Sur iPhone : Partager, puis « Sur l’écran d’accueil ». Au premier lancement, choisis un exemple, une structure prête, un coffre vide ou tes notes existantes. Pour synchroniser : Réglages, Notes et synchro, « Se connecter avec GitHub ». Tu colles un code sur GitHub, tu choisis un dépôt privé, et tes notes arrivent.

**Sur Windows.** Deux fichiers au choix dans la [dernière version](https://github.com/gharel/cortex/releases/latest) :

- `Cortex_…_x64-setup.exe` s’installe, puis se met à jour seul ;
- `Cortex_…_x64-portable.exe` se lance sans installation, même depuis une clé USB. Ses réglages restent dans `Cortex-donnees`, à côté de lui ; les clés d’IA restent dans le coffre du PC. Pour le mettre à jour, remplace le fichier.

Crée ensuite un dossier ou choisis celui de tes notes. Si tes notes sont sur GitHub, connecte-toi : Cortex les récupère, avec [Git pour Windows](https://git-scm.com/download/win). S’il s’agit déjà d’un dépôt git relié à GitHub, la synchro marche aussitôt avec l’accès git du PC. Les programmes ne sont pas signés : Windows peut afficher un avertissement au premier lancement.

**Rappels, application fermée.** Voir [docs/RELAIS.md](docs/RELAIS.md).

**Ta propre copie de Cortex.** Pour y activer la connexion à GitHub, voir [docs/CONNEXION.md](docs/CONNEXION.md).

## Où vont les données

| Donnée | Où |
|---|---|
| Notes, sons, photos | Ton appareil et ton dépôt GitHub privé |
| Clés | Coffre de Windows ; sur le web, chiffrés dans le navigateur, protection plus faible |
| Passages utiles à une question | L’IA choisie, au moment de la demande |
| Recherche de mise à jour (Windows) | GitHub, sans aucune donnée des notes |
| Accès à GitHub | Demandé et renouvelé par un relais Cloudflare qui ne garde rien (web et téléphone), ou directement (Windows) |
| Heures des rappels | Ton relais Cloudflare, si tu en installes un |

Cortex n’a ni serveur de notes, ni compte à lui, ni mesure d’audience.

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
