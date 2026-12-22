// Premier lancement : structure prête, et coffre d'exemple qu'un geste retire.
import { signal } from '@preact/signals';
import { MODELES_FOURNIS } from './coeur/modeles.ts';
import { jourLocal, plusJours } from './coeur/taches.ts';
import { creerNote, DOSSIERS_NEUFS, DOSSIERS_VOULUS, ecrireJson, fichiers, lireJson, notes, supprimer, surDeplacement } from './etat.ts';

const FICHE = '.cortex/exemple.json';
const MODELES = 'Modèles';
/** Notes de l'exemple encore là, avec leur empreinte d'origine ; null s'il n'y en a pas. */
export const exemple = signal<Record<string, string> | null>(null);
let marque: string | undefined;
export async function lireExemple(): Promise<void> {
  const m = fichiers.value.get(FICHE);
  if (m === marque) return;
  marque = m;
  const x = m ? await lireJson<Record<string, string>>(FICHE) : null;
  exemple.value = x && typeof x === 'object' ? x : null;
}
surDeplacement.add((de, vers) => {
  const x = exemple.value;
  if (!x?.[de] || !vers) return;
  const { [de]: sha, ...reste } = x;
  void ecrireJson(FICHE, { ...reste, [vers]: sha }).catch(() => {});
});

export async function creerStructure(): Promise<string[]> {
  await ecrireJson(DOSSIERS_VOULUS, [...DOSSIERS_NEUFS, MODELES]);
  const r: string[] = [];
  for (const [nom, texte] of Object.entries(MODELES_FOURNIS)) r.push(await creerNote(MODELES, nom, texte));
  return r;
}

const note = (props: Record<string, string>, titre: string, corps: string) => `---\n${Object.entries(props).map(([k, v]) => `${k}:${v ? ` ${v}` : ''}`).join('\n')}\n---\n# ${titre}\n\n${corps.trim()}\n`;
/** Dix notes reliées, aux dates calées sur aujourd'hui. */
export function notesExemple(auj: string): { dossier: string; nom: string; texte: string }[] {
  const j = (n: number) => plusJours(auj, n);
  const d = (n: number) => ({ created: j(n), updated: j(Math.min(0, n + 3)) });
  const un = (dossier: string, nom: string, props: Record<string, string>, corps: string) => ({ dossier, nom, texte: note(props, nom, corps) });
  return [
    un('Clients/Groupe Valmont', 'Groupe Valmont', { type: 'client', statut_client: 'client', secteur: 'Distribution', responsable: 'Claire Morel', dernier_echange: j(-2), prochaine_action: j(3), ...d(-40) }, '## Informations\n\n- Nom complet : Groupe Valmont\n- 120 personnes, trois sites\n\n## Contacts\n\n| Nom | Fonction |\n| --- | --- |\n| Claire Morel | Responsable formation |\n| Hugo Lambert | Service informatique |\n\n## Notes\n\nPréfère les sessions du matin, sur place.'),
    un('Clients/Agence Lumio', 'Agence Lumio', { type: 'client', statut_client: 'prospect', secteur: 'Communication', responsable: 'Inès Faure', dernier_echange: j(-6), prochaine_action: j(1), ...d(-12) }, '## Informations\n\n- Nom complet : Agence Lumio\n- Studio de huit graphistes\n\n## Notes\n\nIntéressée par [[Atelier Photoshop]]. Une refonte du site suivra peut-être.'),
    un('Projets', 'Formation IA générative', { type: 'projet', statut_projet: 'in-progress', client: '"[[Groupe Valmont]]"', echeance: j(9), livrables: '[Support, Quiz]', ...d(-20) }, `## Objectif\n\nRendre vingt personnes autonomes avec un assistant IA, en deux jours.\n\n## Tâches\n\n- [x] Valider le programme [completion:: ${j(-4)}]\n- [ ] Finir le support du jour 2 [due:: ${auj}]\n- [ ] Préparer le quiz d’évaluation [due:: ${j(4)}]\n- [ ] Réserver la salle [due:: ${j(-1)}]\n\n## Notes\n\nPartir de [[Écrire une bonne consigne]] pour le premier exercice.`),
    un('Projets', 'Site vitrine', { type: 'projet', statut_projet: 'todo', client: '"[[Agence Lumio]]"', echeance: j(24), livrables: '[Maquette, Site]', ...d(-10) }, `## Objectif\n\nRefaire la page d’accueil et la page contact.\n\n## Tâches\n\n- [ ] Demander les textes à Inès [due:: ${j(2)}]\n- [ ] Dessiner la maquette de l’accueil\n\n## Notes\n\nSuivre [[Vérifier l’accessibilité d’une page]] avant la mise en ligne.`),
    un('Projets', 'Atelier Photoshop', { type: 'projet', statut_projet: 'backlog', client: '"[[Agence Lumio]]"', echeance: '', livrables: '[Support, Exercices]', ...d(-6) }, '## Objectif\n\nDétourage, retouche et export pour le web, en une journée.\n\n## Tâches\n\n- [ ] Choisir six photos d’exercice\n\n## Notes\n\nÀ chiffrer après l’appel.'),
    un('Clients/Groupe Valmont', `${j(-2)} CR Point formation`, { type: 'cr', client: '"[[Groupe Valmont]]"', projet: '"[[Formation IA générative]]"', date: j(-2), participants: '[Claire Morel, Hugo Lambert]', ...d(-2) }, `## Contenu\n\n- Deux groupes de dix, même programme\n- Hugo ouvre les accès une semaine avant\n\n## Décisions\n\n- [ ] Envoyer la liste des accès à ouvrir [due:: ${j(1)}]`),
    un('Clients/Agence Lumio', `${j(-6)} CR Premier échange`, { type: 'cr', client: '"[[Agence Lumio]]"', projet: '"[[Site vitrine]]"', date: j(-6), participants: '[Inès Faure]', ...d(-6) }, '## Contenu\n\n- Site actuel lent, textes à revoir\n- Budget à confirmer le mois prochain'),
    un('Ressources', 'Écrire une bonne consigne', { type: 'ressource', source: '', tags: '[ia]', ...d(-30) }, '## Résumé\n\nUne consigne utile donne le rôle, le contexte, la tâche et le format attendu.\n\n## Points clés\n\n- Un exemple vaut mieux qu’une longue explication\n- Demander une seule chose à la fois\n\n> [!tip] À essayer\n> Faire relire la réponse par l’IA avec une grille de critères.'),
    un('Ressources', 'Vérifier l’accessibilité d’une page', { type: 'ressource', source: '', tags: '[web]', ...d(-25) }, '## Résumé\n\nCinq vérifications rapides avant une mise en ligne.\n\n## Points clés\n\n1. Tout parcourir au clavier\n2. Vérifier les contrastes\n3. Décrire les images utiles\n4. Un seul titre principal\n5. Tester à 200 % de zoom'),
    un('À trier', 'Idée de module Google Sheets', { type: 'note', ...d(0) }, 'Un module court sur les tableaux croisés, avec un fichier de ventes fictif. Pour [[Groupe Valmont]] ?\n\n#bureautique'),
  ];
}
export async function creerExemple(): Promise<void> {
  const crees = await creerStructure();
  for (const n of notesExemple(jourLocal())) crees.push(await creerNote(n.dossier, n.nom, n.texte));
  await ecrireJson(FICHE, Object.fromEntries(crees.flatMap((c) => { const n = notes.value.get(c); return n ? [[c, n.sha]] : []; })));
  await lireExemple();
}
/** Notes de l'exemple que l'utilisateur a changées. */
export const modifiees = (): string[] => Object.entries(exemple.value ?? {}).filter(([c, sha]) => { const n = notes.value.get(c); return n && n.sha !== sha; }).map(([c]) => c);
/** Met l'exemple à la corbeille. `garder` : notes à laisser. */
export async function retirerExemple(garder: string[] = []): Promise<void> {
  for (const c of Object.keys(exemple.value ?? {})) {
    if (garder.includes(c) || !notes.value.has(c)) continue;
    await supprimer(c);
    surDeplacement.forEach((f) => f(c, null));
  }
  await supprimer(FICHE);
  if (!notes.value.size && fichiers.value.has(DOSSIERS_VOULUS)) await supprimer(DOSSIERS_VOULUS);
  await lireExemple();
}
