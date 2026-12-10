// node --test : suppression d'une catégorie de l'équipe dans la démo, même
// contrat que planning_groupe_supprimer en base (migration
// 20261211_categories_equipe_schema) : droit, catégorie d'accueil, ce qui
// passe dans l'accueil et ce qui part avec la catégorie.
import test from 'node:test';
import assert from 'node:assert/strict';
import { executerRpc } from './rpc.js';

const CUISINE = 'g-cuisine';
const SALLE = 'g-salle';
const AILLEURS = 'g-ailleurs';

function maison() {
  const db = {
    profiles: [
      { id: 'patron', role: 'patron' }, { id: 'chef', role: 'resp_cuisine' },
      { id: 'commis', role: 'cuisinier' }, { id: 'ipad', role: 'cuisinier' }, { id: 'ipad-salle', role: 'serveur' },
    ],
    planning_groupes: [
      { id: CUISINE, etablissement_id: 'etab', nom: 'Cuisine', famille: 'cuisine' },
      { id: SALLE, etablissement_id: 'etab', nom: 'Salle', famille: 'salle' },
      { id: AILLEURS, etablissement_id: 'autre', nom: 'Salle', famille: 'salle' },
    ],
    planning_groupe_membres: [{ etablissement_id: 'etab', user_id: 'commis', groupe_id: CUISINE }],
    planning_groupe_roles: [
      { etablissement_id: 'etab', role: 'cuisinier', groupe_id: CUISINE },
      { etablissement_id: 'etab', role: 'resp_cuisine', groupe_id: CUISINE },
      { etablissement_id: 'etab', role: 'serveur', groupe_id: SALLE },
    ],
    pointage_postes: [
      { etablissement_id: 'etab', user_id: 'ipad', groupe_id: CUISINE },
      { etablissement_id: 'etab', user_id: 'ipad-salle', groupe_id: CUISINE },
      { etablissement_id: 'etab', user_id: 'ipad-salle', groupe_id: SALLE },
    ],
  };
  const appareil = (uid) => ({
    db, uid,
    maj(_table, ligne, valeurs) { Object.assign(ligne, valeurs); },
    supprimer(table, ligne) { db[table].splice(db[table].indexOf(ligne), 1); },
  });
  return { db, patron: appareil('patron'), chef: appareil('chef') };
}
const supprimer = (ctx, groupe, accueil) => executerRpc(ctx, 'planning_groupe_supprimer', { p_groupe: groupe, p_accueil: accueil });
const de = (rows, groupe) => rows.filter((x) => x.groupe_id === groupe);

test('le patron fait passer Cuisine dans Salle : personnes, rôles et comptes partagés suivent', () => {
  const m = maison();
  const r = supprimer(m.patron, CUISINE, SALLE);
  assert.deepEqual(r, { nom: 'Cuisine', accueil: SALLE, membres: 1, roles: 2, postes: 1, postes_detaches: 1 });
  assert.equal(m.db.planning_groupes.some((g) => g.id === CUISINE), false);
  assert.deepEqual(de(m.db.planning_groupe_membres, SALLE).map((x) => x.user_id), ['commis']);
  assert.deepEqual(de(m.db.planning_groupe_roles, SALLE).map((x) => x.role).sort(), ['cuisinier', 'resp_cuisine', 'serveur']);
  // L'iPad de la cuisine suit ; celui de la salle y était déjà, sans doublon.
  assert.deepEqual(m.db.pointage_postes.map((x) => `${x.user_id}>${x.groupe_id}`).sort(), [`ipad-salle>${SALLE}`, `ipad>${SALLE}`]);
});

test('sans catégorie d\'accueil, ce qui était rattaché part avec elle', () => {
  const m = maison();
  const r = supprimer(m.patron, CUISINE, null);
  assert.deepEqual(r, { nom: 'Cuisine', accueil: null, membres: 0, roles: 0, postes: 0, postes_detaches: 2 });
  assert.equal(de(m.db.planning_groupe_membres, CUISINE).length + de(m.db.planning_groupe_roles, CUISINE).length + de(m.db.pointage_postes, CUISINE).length, 0);
  assert.deepEqual(m.db.planning_groupe_roles.map((x) => x.role), ['serveur']);
});

test('refus : le chef de cuisine ne supprime pas, rien ne bouge', () => {
  const m = maison();
  const avant = JSON.stringify(m.db);
  assert.throws(() => supprimer(m.chef, CUISINE, SALLE), (e) => e.code === '42501');
  assert.equal(JSON.stringify(m.db), avant);
});

test('refus : accueil absent, d\'une autre maison ou la catégorie elle-même', () => {
  const m = maison();
  assert.throws(() => supprimer(m.patron, 'g-inconnue', SALLE), (e) => e.code === 'P0002');
  assert.throws(() => supprimer(m.patron, CUISINE, AILLEURS), (e) => e.code === '22023');
  assert.throws(() => supprimer(m.patron, CUISINE, CUISINE), (e) => e.code === '22023');
  assert.equal(m.db.planning_groupes.length, 3);
});
