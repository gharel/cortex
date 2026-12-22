import { expect, it } from 'vitest';
import fc from 'fast-check';
import { comprendre } from '../../src/coeur/lecture.ts';

// Mercredi 23 décembre 2026.
const lu = (t: string) => {
  const r = comprendre(t, '2026-12-23');
  return r && [r.titre, r.echeance, r.heure, r.repeter].join('|');
};
it.each([
  ['Appeler Lumio demain à 9h', 'Appeler Lumio|2026-12-24|09:00|'],
  ['Appeler Lumio demain 9 h 30', 'Appeler Lumio|2026-12-24|09:30|'],
  ['Appeler Lumio à 14:05', 'Appeler Lumio||14:05|'],
  ['Appeler Lumio à midi demain', 'Appeler Lumio|2026-12-24|12:00|'],
  ['Rendre le devis avant vendredi', 'Rendre le devis|2026-12-25||'],
  ['Rendre le devis pour le 12 janvier', 'Rendre le devis|2027-01-12||'],
  ['Rendre le devis mercredi', 'Rendre le devis|2026-12-30||'],
  ['Rendre le devis lundi 28 décembre 2026.', 'Rendre le devis|2026-12-28||'],
  ['Payer le 1er février', 'Payer|2027-02-01||'],
  ['Payer le 05/01', 'Payer|2027-01-05||'],
  ['Relancer dans deux semaines', 'Relancer|2027-01-06||'],
  ['Relancer dans 1 mois', 'Relancer|2027-01-23||'],
  ['Fermer la salle ce soir', 'Fermer la salle (soir)|2026-12-23||'],
  ['Relire après-demain matin', 'Relire (matin)|2026-12-25||'],
  ['Arroser tous les jours à 8h', 'Arroser||08:00|every day'],
  ['Point d’équipe chaque lundi à 10h', 'Point d’équipe|2026-12-28|10:00|every monday'],
  ['Sauvegarde toutes les 2 semaines', 'Sauvegarde|||every 2 weeks'],
  ['Demain, appeler Lumio', 'Appeler Lumio|2026-12-24||'],
  ['Lundi : relire', 'Relire|2026-12-28||'],
])('comprend « %s »', (t, r) => expect(lu(t)).toBe(r));
it.each(['Appeler Lumio', 'Préparer le cours de lundi', 'Préparer le cours de lundi à 9h', 'Lire le chapitre 3/4', 'Réunion de 9h', 'Dormir 8h demain', 'Compter 3h', 'demain', 'Demain matin de fête', 'Payer le 31 février', 'Lire Vendredi ou la vie', 'Bilan du 12 janvier', 'Ouvrir à 27h', ''])('laisse « %s » tel quel', (t) => expect(lu(t)).toBeNull());
it('ne casse jamais, et rend un titre et des dates valides', () => {
  const mot = fc.constantFrom('demain', 'à', '9h', 'lundi', 'le', '12', 'mars', 'chaque', 'tous', 'les', 'jours', 'dans', 'deux', 'semaines', 'de', 'Lumio', '31/02', 'œuvre', 'İ', ',', '(', 'midi', 'ce', 'soir');
  fc.assert(fc.property(fc.array(mot, { maxLength: 9 }), (l) => {
    const r = comprendre(l.join(' '), '2026-12-23');
    if (!r) return;
    expect(r.titre.trim()).not.toBe('');
    if (r.echeance) expect(new Date(`${r.echeance}T00:00:00Z`).toISOString().slice(0, 10)).toBe(r.echeance);
    if (r.heure) expect(r.heure).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
  }), { numRuns: 3000 });
});
