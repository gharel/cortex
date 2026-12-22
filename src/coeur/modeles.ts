// Modèles de notes : ceux du coffre, ou à défaut quelques modèles fournis.
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const p2 = (n: number) => String(n).padStart(2, '0');

/** Numéro de semaine ISO et année à laquelle elle appartient. */
function semaine(d: Date): [number, number] {
  const j = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  j.setUTCDate(j.getUTCDate() + 4 - (j.getUTCDay() || 7));
  return [Math.ceil(((j.getTime() - Date.UTC(j.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7), j.getUTCFullYear()];
}
/** Formats de date d'Obsidian (moment.js) les plus courants. */
export function formater(d: Date, format: string): string {
  const [s, a] = semaine(d);
  const v: Record<string, string> = {
    YYYY: String(d.getFullYear()), YY: String(d.getFullYear()).slice(2), GGGG: String(a), gggg: String(a), MMMM: MOIS[d.getMonth()]!, MM: p2(d.getMonth() + 1), M: String(d.getMonth() + 1),
    DD: p2(d.getDate()), D: String(d.getDate()), dddd: JOURS[d.getDay()]!, WW: p2(s), ww: p2(s), W: String(s), HH: p2(d.getHours()), H: String(d.getHours()), mm: p2(d.getMinutes()), ss: p2(d.getSeconds()),
  };
  return format.replace(/\[([^\]]*)\]|YYYY|GGGG|gggg|YY|MMMM|MM|M|DD|D|dddd|WW|ww|W|HH|H|mm|ss/g, (x, brut: string | undefined) => brut ?? v[x] ?? x);
}
/** Remplit un modèle. La forme abîmée par l'éditeur de propriétés d'Obsidian (`"{ date:… }":` sous la clé) est comprise aussi. */
export function remplir(modele: string, titre: string, d: Date): string {
  return modele
    .replace(/:[ \t]*\r?\n[ \t]+["']?\{+ *date(?::([^}\n]+?))? *\}+["']?:?[ \t]*(?=\r?\n)/gi, (_, f: string | undefined) => `: ${formater(d, f ?? 'YYYY-MM-DD')}`)
    .replace(/\{\{ *date(?::([^}]+?))? *\}\}/gi, (_, f: string | undefined) => formater(d, f ?? 'YYYY-MM-DD'))
    .replace(/\{\{ *time(?::([^}]+?))? *\}\}/gi, (_, f: string | undefined) => formater(d, f ?? 'HH:mm'))
    .replace(/\{\{ *title *\}\}/gi, () => titre);
}

const tete = (l: string) => `---\n${l}created: {{date:YYYY-MM-DD}}\nupdated: {{date:YYYY-MM-DD}}\n---\n# {{title}}\n\n`;
/** Utilisés quand le coffre n'a pas de dossier de modèles. */
export const MODELES_FOURNIS: Record<string, string> = {
  Projet: `${tete('type: projet\nstatut_projet: backlog # backlog / todo / in-progress / need-info / done\nclient:\necheance:\nlivrables: []\n')}## Objectif\n\nÀ compléter\n\n## Tâches\n\n- [ ] \n\n## Notes\n`,
  Client: `${tete('type: client\nstatut_client:\nsecteur:\nresponsable:\ndernier_echange:\nprochaine_action:\n')}## Informations\n\n- Nom complet : À compléter\n\n## Contacts\n\n| Nom | Fonction | Téléphone | E-mail |\n| --- | --- | --- | --- |\n|  |  |  |  |\n\n## Notes\n`,
  'Compte rendu': `${tete('type: cr\nclient:\nprojet:\ndate: {{date:YYYY-MM-DD}}\nparticipants: []\n')}## Contenu\n\n`,
  Ressource: `${tete('type: ressource\nsource:\n')}## Résumé\n\n## Points clés\n\n- \n`,
};
export const JOURNAL_FOURNI = '---\ntype: journal\nperiode: daily\ncreated: {{date:YYYY-MM-DD}}\n---\n# {{title}}\n\n## Tâches\n\n## Notes\n';

/**
 * Dossiers cités par les consignes du coffre (AGENTS.md) : `30 PROJECTS`, `20 RESOURCES/21 Externe`…
 * Git ne garde pas les dossiers vides : sans cela, un coffre neuf paraîtrait sans classement.
 */
export function dossiersCites(consignes: string): string[] {
  const r = new Set<string>();
  const bon = (x: string) => /^\d\d [\p{L}][\p{L}\p{N} _-]*(\/(\d\d )?[\p{L}\p{N}][\p{L}\p{N} _-]*)*$/u.test(x);
  for (const l of consignes.split(/\r?\n/)) {
    for (const m of l.matchAll(/`([^`]+)`/g)) if (bon(m[1]!)) r.add(m[1]!);
    const c = /^\|\s*`([^`]+)`\s*\|\s*([^|]+)\|/.exec(l);
    if (c && bon(c[1]!)) for (const s of c[2]!.split(',')) if (/^\s*\d\d [\p{L}]+\s*$/u.test(s)) r.add(`${c[1]}/${s.trim()}`);
  }
  return [...r];
}
