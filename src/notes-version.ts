// Notes de version affichées dans les réglages. À chaque publication, ajouter la nouvelle version en tête.
import type { NoteVersion } from './notes.ts';

export const NOTES: NoteVersion[] = [
  { version: '1.5.1', date: '27 décembre 2026', points: [
    'Sur téléphone, les tableaux écrivent « Échéance » ou « Prochaine action » devant la date.',
    'Les modèles sont comptés à part partout : tu retrouves le même nombre de notes d’un écran à l’autre.',
    'Sous le titre d’une note et dans la corbeille, les accords sont justes.',
    'Sur petit écran, l’aide du champ « Chercher ou agir » n’est plus coupée.',
    'Une adresse introuvable affiche une page en français.',
  ] },
  { version: '1.5.0', date: '24 décembre 2026', points: [
    'Sans synchro, Cortex te prévient que tes notes ne sont que dans ce navigateur, et te laisse en télécharger une copie.',
    'Sur téléphone, la flèche d’une note te ramène à la liste d’où tu viens, avec son nom.',
    'Le graphe tient en entier sur l’écran du téléphone, sans note cachée sous les boutons.',
    'Pour l’assistant, un bouton ouvre la page où créer ta clé et rappelle qu’elle se paie à l’usage.',
    'Les aperçus des notes ne sont plus coupés au milieu d’une ligne.',
    'Le tableau des clients tient sur un ordinateur portable, et les filtres de « Toutes les notes » remplissent la largeur du téléphone et de la tablette.',
    'Le premier jour du mois s’écrit « 1er ».',
    'Ces notes de version s’ouvrent depuis les réglages.',
  ] },
  { version: '1.4.0', date: '24 décembre 2026', points: [
    'Connecte-toi avec GitHub : un code à coller, un dépôt à choisir, et tes notes arrivent sur le web, le téléphone et Windows.',
    'Sur Windows, Cortex récupère ton dépôt dans un dossier du PC, ou relie les notes déjà présentes sans en perdre.',
    'La première synchro est plus rapide et affiche le nombre de notes reçues.',
    'Les copies gardées en cas de conflit portent l’heure de l’appareil.',
    'Changer de dépôt ne fait plus passer pour supprimées les notes absentes du nouveau.',
  ] },
  { version: '1.3.2', date: '23 décembre 2026', points: [
    'L’écran de question et les réglages disent ce qui part vers l’IA choisie, titres des notes compris.',
    'Une image SVG s’affiche seulement comme image : elle ne peut ni lancer un script, ni appeler un site.',
    'Sur petit écran, le message du bas et les pastilles ne sont plus coupés.',
  ] },
  { version: '1.3.1', date: '23 décembre 2026', points: [
    'Vérifier le coffre signale aussi les images et fichiers introuvables, et les prochaines actions de clients dépassées.',
  ] },
  { version: '1.3.0', date: '23 décembre 2026', points: [
    'Écris la date en toutes lettres : « Appeler Lumio demain à 9 h » donne la date et le rappel.',
    'Reporte une tâche en un geste, ou tous les retards d’un coup, avec retour possible.',
    'Retrouve toutes tes notes dans une seule liste, à filtrer par type, dossier et étiquette.',
    'Vérifie ton coffre sans IA : liens cassés, échéances dépassées, statuts vides et dates illisibles se corrigent sur place.',
    'La semaine part d’aujourd’hui, et une tâche ajoutée va au jour choisi.',
    'Les tâches cochées du jour restent dans une liste repliée, d’où elles se rouvrent.',
    'Un mode de capture est réservé aux tâches.',
    'Sur téléphone, les tableaux deviennent des listes et le kanban s’ouvre sur « En cours ».',
  ] },
  { version: '1.2.0', date: '23 décembre 2026', points: [
    'Cortex prend des couleurs : un bleu violet, un fond légèrement crème et un thème sombre assorti.',
    'Aujourd’hui s’ouvre sur un bandeau qui dit ce qui t’attend, et une semaine avec un point par tâche.',
    'Chaque type de note et chaque statut a sa couleur, dans les menus, les vues et le graphe.',
  ] },
  { version: '1.1.0', date: '23 décembre 2026', points: [
    'Chaque note garde ses versions : compare, reprends un passage ou restaure tout.',
    'Une version portable pour Windows se lance sans installation.',
    'Les derniers mots tapés sont gardés même si tu fermes aussitôt.',
    'Au premier lancement, choisis un exemple, une structure prête, un coffre vide ou tes notes existantes.',
    'La synchro s’active en trois étapes guidées.',
    'Crée une vue pour n’importe quel type de note et choisis ses colonnes.',
    'Les projets et comptes rendus d’un client s’affichent sous sa note.',
    'Les grands coffres s’ouvrent bien plus vite.',
  ] },
  { version: '1.0.0', date: '22 décembre 2026', points: [
    'La mise en forme apparaît pendant la frappe, et / insère un bloc.',
    'Projets et clients s’affichent en tableau, kanban, calendrier ou galerie.',
    'L’en-tête d’une note se remplit comme un formulaire, et tes modèles servent à créer une note.',
    'Travaille avec des onglets, deux notes côte à côte, des favoris et des étiquettes.',
    'L’IA reformule, raccourcit, traduit ou résume dans la note, à accepter ou refuser.',
    'Cortex reconnaît tes dossiers de captures, d’archives, de notes du jour et de modèles.',
    'La corbeille te laisse retrouver et restaurer ce que tu as supprimé.',
  ] },
  { version: '0.3.0', date: '22 décembre 2026', points: [
    'Sur Windows, Cortex cherche et télécharge seul ses nouvelles versions, puis propose de redémarrer.',
  ] },
];
