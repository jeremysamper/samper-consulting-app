// Catalogue des devis côté démo (lot 4a) : les contrôles de la migration
// 20261203_devis_catalogue rejoués par le faux serveur (mêmes cas que l'essai
// à blanc), et le jeu de démo passé par ces mêmes contrôles.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REFUS_CATEGORIE_AUTRE_ETAB, REFUS_CATEGORIE_QUI_SERT, REFUS_ETAB_CATEGORIE, refusCatalogue, refusTvaInconnue,
} from './gardesCatalogue.js';
import { executer } from './postgrest.js';
import { genererCatalogueDevis } from './donnees/devisCatalogue.js';
import { TVA_TAUX } from './donnees/tvaTaux.js';
import { CONVIVES, UNITES } from '../modules/groupes/devis/referentiel.js';

const baseEssai = () => {
  const { categories, catalogue, modeles } = genererCatalogueDevis();
  return {
    tva_taux: TVA_TAUX.map((t) => ({ ...t })),
    devis_categories: [
      ...categories,
      { id: 'cat-b', etablissement_id: 'etab-b', famille: 'boissons', nom: 'Boissons B', tva_code_defaut: null, ordre: 0, actif: true },
    ],
    devis_catalogue: catalogue,
    devis_modeles: modeles,
  };
};
const prestation = (extra = {}) => ({
  id: 'p-neuve', etablissement_id: 'etab-demo', categorie_id: 'dcat-boissons', nom: 'Essai', description: null,
  prix_indicatif: 10, unite: 'forfait', quantite_lien: null, genre: 'prestation', tva_code: null, actif: true, ordre: 0, ...extra,
});
const categorie = (extra = {}) => ({
  id: 'c-neuve', etablissement_id: 'etab-demo', famille: 'autre', nom: 'Essai', tva_code_defaut: null, ordre: 0, actif: true, ...extra,
});

test('catégorie d\'un autre établissement, ou inexistante : refusée comme en base (23514)', () => {
  const db = baseEssai();
  const attendu = { code: '23514', message: REFUS_CATEGORIE_AUTRE_ETAB };
  assert.deepEqual(refusCatalogue('INSERT', 'devis_catalogue', prestation({ categorie_id: 'cat-b' }), null, db), attendu);
  assert.deepEqual(refusCatalogue('INSERT', 'devis_catalogue', prestation({ categorie_id: 'inexistante' }), null, db), attendu);
  const p = db.devis_catalogue[0];
  assert.deepEqual(refusCatalogue('UPDATE', 'devis_catalogue', { ...p, categorie_id: 'cat-b' }, p, db), attendu);
  assert.deepEqual(refusCatalogue('UPDATE', 'devis_catalogue', { ...p, etablissement_id: 'etab-b' }, p, db), attendu);
  assert.equal(refusCatalogue('INSERT', 'devis_catalogue', prestation({ categorie_id: null }), null, db), null);
  assert.equal(refusCatalogue('UPDATE', 'devis_catalogue', { ...p, prix_indicatif: 99 }, p, db), null);
});

test('l\'établissement d\'une catégorie ne change pas', () => {
  const db = baseEssai();
  const c = db.devis_categories[0];
  assert.deepEqual(refusCatalogue('UPDATE', 'devis_categories', { ...c, etablissement_id: 'etab-b' }, c, db),
    { code: '23514', message: REFUS_ETAB_CATEGORIE });
  assert.equal(refusCatalogue('UPDATE', 'devis_categories', { ...c, actif: false, nom: 'Repas' }, c, db), null);
});

test('code de TVA inconnu refusé, code connu ou nul accepté, aucun taux par défaut', () => {
  const db = baseEssai();
  assert.deepEqual(refusCatalogue('INSERT', 'devis_categories', categorie({ tva_code_defaut: 'XX-INCONNU' }), null, db),
    { code: '23514', message: refusTvaInconnue('XX-INCONNU') });
  assert.deepEqual(refusCatalogue('INSERT', 'devis_catalogue', prestation({ tva_code: 'ch-normal' }), null, db),
    { code: '23514', message: refusTvaInconnue('ch-normal') });
  const p = db.devis_catalogue[0];
  assert.equal(refusCatalogue('UPDATE', 'devis_catalogue', { ...p, tva_code: '' }, p, db)?.code, '23514');
  assert.equal(refusCatalogue('UPDATE', 'devis_catalogue', { ...p, tva_code: 'CH-REDUIT' }, p, db), null);
  assert.equal(refusCatalogue('INSERT', 'devis_categories', categorie({ tva_code_defaut: 'CH-HEBERGEMENT' }), null, db), null);
  assert.equal(refusCatalogue('INSERT', 'devis_categories', categorie(), null, db), null);
});

test('une catégorie qui sert ne se supprime pas (23503), une catégorie vide oui', () => {
  const db = baseEssai();
  assert.deepEqual(refusCatalogue('DELETE', 'devis_categories', null, db.devis_categories[0], db),
    { code: '23503', message: REFUS_CATEGORIE_QUI_SERT });
  assert.equal(refusCatalogue('DELETE', 'devis_categories', null, db.devis_categories.at(-1), db), null);
  assert.equal(refusCatalogue('DELETE', 'devis_catalogue', null, db.devis_catalogue[0], db), null);
});

test('contraintes du contrat : listes fermées, contenu objet, colonnes obligatoires', () => {
  const db = baseEssai();
  assert.equal(refusCatalogue('INSERT', 'devis_categories', categorie({ famille: 'bar' }), null, db)?.code, '23514');
  assert.equal(refusCatalogue('INSERT', 'devis_catalogue', prestation({ genre: 'remise' }), null, db)?.code, '23514');
  for (const contenu of [[], 'texte', null, 3]) {
    const r = refusCatalogue('INSERT', 'devis_modeles', { etablissement_id: 'etab-demo', nom: 'M', contenu, actif: true }, null, db);
    assert.equal(r?.code, contenu === null ? '23502' : '23514');
  }
  assert.equal(refusCatalogue('INSERT', 'devis_modeles', { etablissement_id: 'etab-demo', nom: 'M', contenu: {}, actif: true }, null, db), null);
  assert.equal(refusCatalogue('INSERT', 'devis_catalogue', prestation({ unite: null }), null, db)?.code, '23502');
  assert.equal(refusCatalogue('INSERT', 'devis_categories', categorie({ nom: undefined }), null, db)?.code, '23502');
});

test('le jeu de démo passe les contrôles de la base, ligne à ligne', () => {
  const db = baseEssai();
  const vide = { ...db, devis_categories: [], devis_catalogue: [] };
  for (const c of db.devis_categories) {
    assert.equal(refusCatalogue('INSERT', 'devis_categories', c, null, vide), null, c.id);
    vide.devis_categories.push(c);
  }
  for (const p of db.devis_catalogue) assert.equal(refusCatalogue('INSERT', 'devis_catalogue', p, null, vide), null, p.id);
});

test('le catalogue de démo : cinq catégories, une quinzaine de prestations, prix et taux posés', () => {
  const { categories, catalogue, modeles } = genererCatalogueDevis();
  assert.deepEqual(categories.map((c) => c.nom), ['Restauration', 'Boissons', 'Privatisation', 'Hébergement', 'Organisation et logistique']);
  assert.equal(new Set(categories.map((c) => c.famille)).size, 5);
  assert.deepEqual(modeles, []);
  const actives = catalogue.filter((p) => p.actif);
  assert.ok(actives.length >= 15, `${actives.length} prestations actives`);
  assert.equal(new Set(catalogue.map((p) => p.nom)).size, catalogue.length, 'nom en double');
  const unites = UNITES.map((u) => u.id);
  const liens = [...CONVIVES.map((c) => c.id), 'total'];
  const codes = new Set(TVA_TAUX.map((t) => t.code));
  for (const p of catalogue) {
    assert.ok(unites.includes(p.unite), `${p.nom} : unité ${p.unite}`);
    assert.ok(p.quantite_lien === null || liens.includes(p.quantite_lien), `${p.nom} : lien ${p.quantite_lien}`);
    const cat = categories.find((c) => c.id === p.categorie_id);
    const code = p.tva_code || cat?.tva_code_defaut;
    assert.ok(codes.has(code), `${p.nom} : taux non résolu`);
    if (p.genre !== 'prestation') assert.equal(p.tva_code, 'CH-EXCLU', `${p.nom} : une taxe ou un débours est hors TVA`);
    if (p.genre !== 'debours') assert.ok(p.prix_indicatif > 0, `${p.nom} : prix indicatif`);
  }
});

test('le cas 2 de la fixture du moteur se saisit avec les prix du catalogue de démo', () => {
  const { categories, catalogue } = genererCatalogueDevis();
  const trouve = (nom) => catalogue.find((p) => p.nom === nom);
  assert.deepEqual(['Forfait boissons', 'Droit de bouchon', 'Location de salle'].map((n) => [trouve(n).prix_indicatif, trouve(n).unite]),
    [[35, 'personne'], [20, 'bouteille'], [500, 'forfait']]);
  const salle = trouve('Location de salle');
  const code = salle.tva_code || categories.find((c) => c.id === salle.categorie_id).tva_code_defaut;
  assert.ok(['CH-NORMAL', 'CH-EXCLU'].includes(code), `taux de la salle : ${code}`);
});

test('par le faux PostgREST : un refus n\'écrit rien', () => {
  const db = baseEssai();
  const garde = (type, table, nouvelle, ancienne) => {
    const r = refusCatalogue(type, table, nouvelle, ancienne, db);
    if (r) throw Object.assign(new Error(r.message), { code: r.code });
  };
  const avant = db.devis_catalogue.length;
  const post = { methode: 'POST', table: 'devis_catalogue', params: new URLSearchParams(), entetes: new Headers(), corps: prestation({ categorie_id: 'cat-b' }) };
  assert.throws(() => executer(db, post, { garde }), { code: '23514' });
  assert.equal(db.devis_catalogue.length, avant);
  const suppr = { methode: 'DELETE', table: 'devis_categories', params: new URLSearchParams('id=eq.dcat-boissons'), entetes: new Headers() };
  assert.throws(() => executer(db, suppr, { garde }), { code: '23503' });
  assert.ok(db.devis_categories.some((c) => c.id === 'dcat-boissons'));
  executer(db, { ...post, corps: prestation() }, { garde });
  assert.equal(db.devis_catalogue.length, avant + 1);
});
