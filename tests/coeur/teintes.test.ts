import { expect, test } from 'vitest';
import { estFini, estStatut, teinteStatut, teinteType } from '../../src/coeur/teintes.ts';

test('chaque type connu a sa teinte, les autres partagent la même', () => {
  expect(['projet', 'client', 'cr', 'ressource', 'journal', ''].map(teinteType)).toEqual(['projet', 'client', 'cr', 'ressource', 'autre', 'autre']);
});
test('les cinq statuts de projet ont cinq teintes, en français comme en anglais', () => {
  const l = ['backlog', 'todo', 'in-progress', 'need-info', 'done'].map(teinteStatut);
  expect(new Set(l).size).toBe(5);
  expect(['En réserve', 'À faire', 'En cours', 'En attente', 'Terminé'].map(teinteStatut)).toEqual(l);
  expect(l.map((t) => teinteType(t))).toEqual(l.map(() => 'autre')); // aucune teinte de statut n'est celle d'un type
  expect(['Terminé', 'done', 'client', 'en cours', ''].map(estFini)).toEqual([true, true, false, false, false]);
  expect(teinteStatut('prospect')).not.toBe(teinteStatut('client'));
});
test('un statut inconnu garde toujours la même teinte', () => {
  expect(teinteStatut('Chez le relecteur')).toBe(teinteStatut(' chez le relecteur '));
  expect(estStatut('statut_projet') && estStatut('status') && !estStatut('client')).toBe(true);
});
