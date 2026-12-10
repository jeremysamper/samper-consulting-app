import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bilanSuppression, categorieDe, changementsRoles, ecrituresOrdre, ordreApresDeplacement,
  regleCiteCategorie, rolesDeCategorie, rolesOfficeDepuisFamilles, rolesOfficeDepuisLignes,
} from './categoriesEquipe.js';

const SALLE = { id: 'g-salle', nom: 'Salle', famille: 'salle', ordre: 1 };
const CUISINE = { id: 'g-cuisine', nom: 'Cuisine', famille: 'cuisine', ordre: 2 };
const SPA = { id: 'g-spa', nom: 'Spa', famille: null, ordre: 3 };
const GROUPES = [SALLE, CUISINE, SPA];

test('rôles d\'office déduits des familles : le rangement du front d\'avant', () => {
  const m = rolesOfficeDepuisFamilles(GROUPES);
  assert.equal(m.get('serveur'), 'g-salle');
  assert.equal(m.get('hote'), 'g-salle');
  assert.equal(m.get('receptionniste'), 'g-salle');
  assert.equal(m.get('cuisinier'), 'g-cuisine');
  assert.equal(m.get('resp_cuisine'), 'g-cuisine');
  assert.equal(m.get('praticien_spa'), undefined);
  assert.equal(m.size, 5);
});

test('rôles d\'office lus en base : une ligne d\'une catégorie disparue est ignorée', () => {
  const m = rolesOfficeDepuisLignes([
    { role: 'serveur', groupe_id: 'g-salle' },
    { role: 'praticien_spa', groupe_id: 'g-spa' },
    { role: 'cuisinier', groupe_id: 'g-disparue' },
  ], GROUPES);
  assert.deepEqual([...m.entries()].sort(), [['praticien_spa', 'g-spa'], ['serveur', 'g-salle']]);
});

test('appartenance : affectation, sinon rôle d\'office, sinon aucune', () => {
  const rolesOffice = new Map([['serveur', 'g-salle'], ['praticien_spa', 'g-spa']]);
  const affectations = new Map([['u-affecte', 'g-cuisine'], ['u-orphelin', 'g-disparue']]);
  const ctx = { affectations, rolesOffice, groupes: GROUPES };
  assert.equal(categorieDe({ id: 'u-affecte', role: 'serveur' }, ctx), 'g-cuisine');
  assert.equal(categorieDe({ id: 'u-serveur', role: 'serveur' }, ctx), 'g-salle');
  assert.equal(categorieDe({ id: 'u-spa', role: 'praticien_spa' }, ctx), 'g-spa');
  // Affectation vers une catégorie supprimée : retour au rôle.
  assert.equal(categorieDe({ id: 'u-orphelin', role: 'serveur' }, ctx), 'g-salle');
  assert.equal(categorieDe({ id: 'u-chef', role: 'resp_cuisine' }, ctx), null);
  assert.equal(categorieDe(null, ctx), null);
});

test('rôles d\'une catégorie, dans l\'ordre des rôles connus', () => {
  const rolesOffice = new Map([['hote', 'g-salle'], ['serveur', 'g-salle'], ['zeta', 'g-salle'], ['cuisinier', 'g-cuisine']]);
  assert.deepEqual(rolesDeCategorie(rolesOffice, 'g-salle', ['serveur', 'hote']), ['serveur', 'hote', 'zeta']);
  assert.deepEqual(rolesDeCategorie(rolesOffice, 'g-spa'), []);
});

test('changements de rôles : poser, retirer, et ceux qui quittent une autre catégorie', () => {
  const rolesOffice = new Map([['serveur', 'g-salle'], ['hote', 'g-salle'], ['praticien_spa', 'g-spa']]);
  const c = changementsRoles(rolesOffice, 'g-salle', ['serveur', 'praticien_spa', 'receptionniste']);
  assert.deepEqual(c.poser, ['praticien_spa', 'receptionniste']);
  assert.deepEqual(c.retirer, ['hote']);
  assert.deepEqual(c.quittent, [{ role: 'praticien_spa', depuis: 'g-spa' }]);
  const rien = changementsRoles(rolesOffice, 'g-salle', ['serveur', 'hote']);
  assert.deepEqual(rien, { poser: [], retirer: [], quittent: [] });
});

test('règle des pourboires : citée ou non', () => {
  const regle = { mode: 'cle', groupes: [{ id: 'g-salle', part: 70 }, { id: 'g-cuisine', part: 30 }] };
  assert.equal(regleCiteCategorie(regle, 'g-salle'), true);
  assert.equal(regleCiteCategorie(regle, 'g-spa'), false);
  assert.equal(regleCiteCategorie(null, 'g-salle'), false);
});

test('bilan d\'une suppression : affectées, entrées par le rôle, rôles, comptes, pourboires', () => {
  const personnes = [
    { id: 'u1', role: 'serveur' },
    { id: 'u2', role: 'serveur' },
    { id: 'u3', role: 'cuisinier' },
    { id: 'u4', role: 'praticien_spa' },
  ];
  const affectations = new Map([['u2', 'g-cuisine'], ['u3', 'g-salle']]);
  const rolesOffice = new Map([['serveur', 'g-salle'], ['hote', 'g-salle'], ['cuisinier', 'g-cuisine']]);
  const postesParCompte = new Map([['ipad-salle', new Set(['g-salle'])], ['ipad-cuisine', new Set(['g-cuisine'])]]);
  const reglePourboires = { mode: 'egales', groupes: [{ id: 'g-salle' }] };
  const b = bilanSuppression({
    groupeId: 'g-salle', personnes, affectations, rolesOffice, groupes: GROUPES, postesParCompte, reglePourboires, ordreRoles: ['serveur', 'hote'],
  });
  assert.deepEqual(b.affectees.map((p) => p.id), ['u3']);
  assert.deepEqual(b.parRole.map((p) => p.id), ['u1']);
  assert.deepEqual(b.roles, ['serveur', 'hote']);
  assert.deepEqual(b.comptes, ['ipad-salle']);
  assert.equal(b.pourboires, true);
  assert.equal(b.vide, false);

  const spa = bilanSuppression({ groupeId: 'g-spa', personnes, affectations, rolesOffice, groupes: GROUPES, postesParCompte });
  assert.equal(spa.vide, true);
});

test('ordre : monter, descendre, bords', () => {
  assert.deepEqual(ordreApresDeplacement(GROUPES, 'g-cuisine', -1), ['g-cuisine', 'g-salle', 'g-spa']);
  assert.deepEqual(ordreApresDeplacement(GROUPES, 'g-cuisine', 1), ['g-salle', 'g-spa', 'g-cuisine']);
  assert.equal(ordreApresDeplacement(GROUPES, 'g-salle', -1), null);
  assert.equal(ordreApresDeplacement(GROUPES, 'g-spa', 1), null);
  assert.equal(ordreApresDeplacement(GROUPES, 'inconnue', 1), null);
});

test('écritures d\'ordre : seulement les rangs qui changent, doublons réparés', () => {
  assert.deepEqual(ecrituresOrdre(GROUPES, ['g-cuisine', 'g-salle', 'g-spa']), [{ id: 'g-cuisine', ordre: 1 }, { id: 'g-salle', ordre: 2 }]);
  const doublons = [{ id: 'a', ordre: 1 }, { id: 'b', ordre: 1 }];
  assert.deepEqual(ecrituresOrdre(doublons, ['a', 'b']), [{ id: 'b', ordre: 2 }]);
});
