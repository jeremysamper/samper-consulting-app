// Déclencheur groupe_evenements_avant_maj imité par la démo (lot 3a des
// devis) : les cas de l'essai à blanc de la migration
// 20261202_groupes_menu_personnalise, côté démo.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COLONNES_A_RELIRE, COLONNES_CONTENU, REFUS_ETABLISSEMENT, REFUS_GROUPES,
  poserEtatGroupe, refusMajGroupe,
} from './gardesGroupes.js';
import { executer } from './postgrest.js';

const MAINTENANT = '2026-12-02T10:00:00.000Z';
const menu = { v: 1, devisId: 'dv-1', devisNumero: 'DEV-2026-0012', source: { typeGroupe: 'mariage', numero: 1 }, menus: [] };
const menuReordonne = { menus: [], source: { numero: 1, typeGroupe: 'mariage' }, devisNumero: 'DEV-2026-0012', devisId: 'dv-1', v: 1 };
const pret = {
  id: 'ge-1', etablissement_id: 'etab-demo', date_evenement: '2026-12-20', heure: '19:00:00', type_groupe: 'mariage',
  menu_numero: 1, nom: 'Mariage essai', contact: null, nb_pax: 40, allergenes_ids: [], allergies_note: null,
  modifications: null, commentaires: null, annule: false, choix: {}, nb_vegetariens: 0, nb_enfants: 0,
  menu_personnalise: null, statut: 'pret', lu_par: 'demo-chef', lu_at: '2026-12-01T09:00:00Z',
  pret_par: 'demo-chef', pret_at: '2026-12-01T11:00:00Z', modifie_at: '2026-11-30T08:00:00Z',
  created_by: 'demo-patron', created_at: '2026-11-20T14:00:00Z', updated_at: '2026-11-20T14:00:00Z',
};
const gestion = { connecte: true, peutGerer: true };
const sansDroit = { connecte: true, peutGerer: false };
const maj = (corps, avant = pret) => poserEtatGroupe({ ...avant, ...corps }, avant, { uid: 'demo-patron', maintenant: MAINTENANT });

test('listes : 20 colonnes de contenu, 17 à relire, le menu ajusté et le déroulé dans les deux', () => {
  assert.equal(COLONNES_CONTENU.length, 20);
  assert.equal(COLONNES_A_RELIRE.length, 17);
  ['menu_personnalise', 'occasion', 'menu_type', 'menu_type_numero', 'deroule'].forEach((c) => assert.ok(COLONNES_CONTENU.includes(c) && COLONNES_A_RELIRE.includes(c), c));
  assert.ok(COLONNES_A_RELIRE.every((c) => COLONNES_CONTENU.includes(c)));
});

test('gestionnaire, menu ajusté écrit sur un groupe prêt : à lire, horodatages remis à nul', () => {
  assert.equal(refusMajGroupe({ ...pret, menu_personnalise: menu }, pret, gestion), null);
  const l = maj({ menu_personnalise: menu });
  assert.deepEqual(
    [l.statut, l.lu_par, l.lu_at, l.pret_par, l.pret_at, l.modifie_at, l.updated_at],
    ['a_lire', null, null, null, null, MAINTENANT, MAINTENANT],
  );
  assert.deepEqual(l.menu_personnalise, menu);
});

test('déroulé écrit sur un groupe prêt : à lire, refusé sans le droit', () => {
  const deroule = [{ id: 'm1', heure: '18:00', titre: 'Apéritif' }];
  assert.equal(maj({ deroule }).statut, 'a_lire');
  assert.equal(refusMajGroupe({ ...pret, deroule }, pret, sansDroit), REFUS_GROUPES);
});

test('sans le droit Modifier des groupes : la même écriture est refusée', () => {
  assert.equal(refusMajGroupe({ ...pret, menu_personnalise: menu }, pret, sansDroit), REFUS_GROUPES);
});

test('nul vers nul avec une colonne hors liste : état inchangé, horodatage gelé', () => {
  const corps = { menu_personnalise: null, lu_at: '2026-11-01T00:00:00Z' };
  assert.equal(refusMajGroupe({ ...pret, ...corps }, pret, sansDroit), null);
  const l = maj(corps);
  assert.deepEqual([l.statut, l.lu_at, l.pret_at, l.modifie_at], ['pret', pret.lu_at, pret.pret_at, pret.modifie_at]);
});

test('menu ajusté identique réécrit, clés dans un autre ordre : état inchangé, sans droit compris', () => {
  const avant = { ...pret, menu_personnalise: menu };
  assert.equal(refusMajGroupe({ ...avant, menu_personnalise: menuReordonne }, avant, sansDroit), null);
  const l = maj({ menu_personnalise: menuReordonne }, avant);
  assert.deepEqual([l.statut, l.lu_at, l.pret_at, l.modifie_at], ['pret', pret.lu_at, pret.pret_at, pret.modifie_at]);
});

test('heure et entiers comparés comme la base : « 19:00 » vaut « 19:00:00 », « 40 » vaut 40', () => {
  assert.equal(refusMajGroupe({ ...pret, heure: '19:00', nb_pax: '40' }, pret, sansDroit), null);
  assert.equal(maj({ heure: '19:00', nb_pax: '40' }).statut, 'pret');
});

test('nom du client corrigé : contenu changé (droit exigé) mais rien à relire', () => {
  assert.equal(refusMajGroupe({ ...pret, nom: 'Mariage Roux' }, pret, sansDroit), REFUS_GROUPES);
  assert.equal(maj({ nom: 'Mariage Roux' }).statut, 'pret');
});

test('groupe annulé rétabli : à relire', () => {
  const annule = { ...pret, annule: true };
  assert.equal(maj({ annule: false }, annule).statut, 'a_lire');
});

test('état posé par le serveur : lu horodaté, prêt garde le premier lu', () => {
  const aLire = { ...pret, statut: 'a_lire', lu_par: null, lu_at: null, pret_par: null, pret_at: null };
  const lu = maj({ statut: 'lu', lu_par: 'forge', lu_at: '2020-01-01T00:00:00Z' }, aLire);
  assert.deepEqual([lu.lu_par, lu.lu_at, lu.pret_at], ['demo-patron', MAINTENANT, null]);
  const p = maj({ statut: 'pret' }, { ...lu, lu_par: 'demo-chef', lu_at: '2026-12-01T09:00:00Z' });
  assert.deepEqual([p.lu_par, p.lu_at, p.pret_par, p.pret_at], ['demo-chef', '2026-12-01T09:00:00Z', 'demo-patron', MAINTENANT]);
});

test('colonnes système gelées, établissement jamais changé', () => {
  const l = maj({ id: 'autre', created_by: 'forge', created_at: '2020-01-01T00:00:00Z', modifie_at: '2020-01-01T00:00:00Z' });
  assert.deepEqual([l.id, l.created_by, l.created_at, l.modifie_at], [pret.id, pret.created_by, pret.created_at, pret.modifie_at]);
  assert.equal(refusMajGroupe({ ...pret, etablissement_id: 'etab-autre' }, pret, gestion), REFUS_ETABLISSEMENT);
});

test('par le faux PostgREST : PATCH du menu ajusté refusé sans rien écrire, accepté avec le droit', () => {
  const db = { groupe_evenements: [{ ...pret }] };
  const options = (peutGerer) => ({
    garde: (type, table, nouvelle, ancienne) => {
      const refus = refusMajGroupe(nouvelle, ancienne, { connecte: true, peutGerer });
      if (refus) throw Object.assign(new Error(refus), { code: '42501' });
    },
    avantEcriture: (type, table, ligne, avant) => poserEtatGroupe(ligne, avant, { uid: 'demo-patron', maintenant: MAINTENANT }),
  });
  const req = { methode: 'PATCH', table: 'groupe_evenements', params: new URLSearchParams('id=eq.ge-1'), entetes: new Headers(), corps: { menu_personnalise: menu } };
  assert.throws(() => executer(db, req, options(false)), { code: '42501' });
  assert.equal(db.groupe_evenements[0].menu_personnalise, null);
  assert.equal(db.groupe_evenements[0].statut, 'pret');
  executer(db, req, options(true));
  assert.equal(db.groupe_evenements[0].statut, 'a_lire');
  assert.deepEqual(db.groupe_evenements[0].menu_personnalise, menu);
});
