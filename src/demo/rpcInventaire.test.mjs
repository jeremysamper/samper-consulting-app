// node --test : les fonctions de comptage de la démo suivent le contrat du lot A
// (statuts, raisons, refus sur un inventaire validé, date posée, unités).
import test from 'node:test';
import assert from 'node:assert/strict';
import { creerRpcInventaire, datePoseeParSaisie, calculerLigne } from './rpcInventaire.js';
import { datePoseeDe } from '../modules/inventaire/dateInventaire.js';
import { UNITES_INVENTAIRE } from '../modules/inventaire/inventaireLignes.js';
import { genererInventaires } from './donnees/operations.js';

class ErreurRpc extends Error {}
let compteur = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++compteur).padStart(12, '0')}`;

// Maintenant : le 09.12.2026 à 10 h à Zurich.
const MAINTENANT = Date.parse('2026-12-09T09:00:00Z');
const base = (inventaires) => {
  const ctx = { db: { inventaires }, maj: (_table, ligne, patch) => Object.assign(ligne, patch) };
  const rpc = creerRpcInventaire({ ErreurRpc, maintenantMs: () => MAINTENANT });
  return {
    ctx,
    saisir: (inv, ligne, q, le = '2026-12-09T09:00:00.000Z', id = uuid()) => rpc.inventaire_saisir_stock(ctx, { p_inventaire_id: inv, p_ligne_id: ligne, p_stock_reel: q, p_compte_le: le, p_client_uuid: id }),
    saisirZone: (inv, ligne, zone, q, le = '2026-12-09T09:00:00.000Z') => rpc.inventaire_saisir_stock_zone(ctx, { p_inventaire_id: inv, p_ligne_id: ligne, p_zone: zone, p_stock_reel: q, p_compte_le: le, p_client_uuid: uuid() }),
    modifier: (inv, ligne, operation, valeurs = {}, le = '2026-12-09T09:00:00.000Z', id = uuid()) => rpc.inventaire_modifier_ligne(ctx, { p_inventaire_id: inv, p_ligne_id: ligne, p_operation: operation, p_valeurs: valeurs, p_fait_le: le, p_client_uuid: id }),
  };
};
const inventaire = (lignes, plus = {}) => ({ id: 'inv-1', etablissement_id: 'etab', date: '2026-12-09', statut: 'en cours', nom: 'Général', valeur_totale: 0, created_at: '2026-12-09T07:00:00.000Z', lignes, ...plus });
const kg = (id, plus = {}) => ({ id, produit: id, unite: 'kg', stockTheo: 0, stockReel: null, prixUnit: 10, ...plus });

test('quantité appliquée : la ligne est calculée, le total suit, regles = 2', () => {
  const b = base([inventaire([kg('a', { stockTheo: 2 }), kg('b', { stockReel: 1, valeur: 10 })])]);
  const r = b.saisir('inv-1', 'a', 2.5);
  assert.equal(r.status, 'applied');
  assert.equal(r.regles, 2);
  assert.equal(r.datePosee, undefined);
  const l = r.inventaire.lignes[0];
  assert.deepEqual([l.stockReel, l.ecart, l.valeur, l.ecartValeur, l.compteLe], [2.5, 0.5, 25, 5, '2026-12-09T09:00:00Z']);
  assert.equal(r.inventaire.valeur_totale, 35);
  assert.equal(b.ctx.db.inventaires[0].valeur_totale, 35);
});

test('ordre des réponses : absent, déjà reçu, validé, ligne absente, périmé', () => {
  const b = base([inventaire([kg('a', { stockReel: 1, compteLe: '2026-12-09T09:30:00Z' })]), inventaire([kg('a', { stockReel: 6.6 })], { id: 'inv-v', statut: 'validé' })]);
  assert.deepEqual(b.saisir('inv-x', 'a', 1), { status: 'not_applied', raison: 'inventaire_absent', regles: 2 });
  const id = uuid();
  assert.deepEqual(b.saisir('inv-v', 'a', 987, undefined, id), { status: 'not_applied', raison: 'inventaire_valide', regles: 2 });
  assert.equal(b.ctx.db.inventaires[1].lignes[0].stockReel, 6.6, 'la ligne d\'un inventaire validé ne change pas');
  assert.deepEqual(b.saisir('inv-v', 'a', 987, undefined, id), { status: 'duplicate', regles: 2 }, 'le même geste rejoué est reconnu, même refusé');
  assert.deepEqual(b.saisir('inv-1', 'zz', 1), { status: 'not_applied', raison: 'ligne_absente', regles: 2 });
  const perime = b.saisir('inv-1', 'a', 3, '2026-12-09T09:00:00.000Z');
  assert.deepEqual(perime, { status: 'stale', compteLeEnBase: '2026-12-09T09:30:00Z', compteLeSoumis: '2026-12-09T09:00:00.000Z', regles: 2 });
  assert.throws(() => b.saisir('inv-1', 'a', -1), /Vérifiez la quantité saisie/);
  assert.throws(() => b.saisir('inv-1', 'a', null), /Vérifiez la quantité saisie/);
  assert.throws(() => b.saisir('inv-1', 'a', 1, null), /requis/);
});

test('date posée : première quantité d\'un inventaire créé un autre jour', () => {
  const cree = { created_at: '2026-12-07T10:00:00.000Z', date: '2026-12-07' };
  const b = base([inventaire([kg('a'), kg('b')], cree)]);
  const r = b.saisir('inv-1', 'a', 1);
  assert.equal(r.datePosee, '2026-12-09');
  assert.equal(r.inventaire.date, '2026-12-09');
  const suivante = b.saisir('inv-1', 'b', 1);
  assert.equal(suivante.datePosee, undefined, 'la quantité suivante ne pose plus rien');
  assert.equal(suivante.inventaire.date, '2026-12-09');
});

test('date posée : les cas où la date reste', () => {
  const inv = (plus) => inventaire([kg('a'), kg('b')], plus);
  assert.equal(datePoseeParSaisie(inv({ created_at: '2026-12-09T07:00:00.000Z', date: '2026-12-07' }), '2026-12-09T09:00:00Z', MAINTENANT), null, 'créé et compté le même jour : la date choisie tient');
  assert.equal(datePoseeParSaisie(inv({ created_at: '2026-12-07T10:00:00.000Z', date: '2026-12-09' }), '2026-12-09T09:00:00Z', MAINTENANT), null, 'date déjà au jour du comptage');
  assert.equal(datePoseeParSaisie(inv({ created_at: null, date: '2026-12-01' }), '2026-12-09T09:00:00Z', MAINTENANT), null, 'sans date de création');
  assert.equal(datePoseeParSaisie(inv({ created_at: '2026-12-07T10:00:00.000Z', date: '2026-12-07' }), '2026-12-11T09:00:00Z', MAINTENANT), null, 'comptage à plus d\'un jour dans le futur');
  assert.equal(datePoseeParSaisie(inv({ created_at: '2026-12-07T10:00:00.000Z', date: '2026-12-07' }), '2026-12-06T09:00:00Z', MAINTENANT), null, 'comptage d\'avant la création');
  const dejaCompte = inventaire([kg('a', { stockReel: 0 }), kg('b')], { created_at: '2026-12-07T10:00:00.000Z', date: '2026-12-07' });
  assert.equal(datePoseeParSaisie(dejaCompte, '2026-12-09T09:00:00Z', MAINTENANT), null, 'un zéro compté est un comptage');
  // Le jour se lit à Zurich : une création à 23 h 30 UTC le 8 est du 9.
  assert.equal(datePoseeParSaisie(inv({ created_at: '2026-12-08T23:30:00.000Z', date: '2026-12-01' }), '2026-12-09T09:00:00Z', MAINTENANT), null);
  assert.equal(datePoseeParSaisie(inv({ created_at: '2026-12-08T22:30:00.000Z', date: '2026-12-01' }), '2026-12-09T09:00:00Z', MAINTENANT), '2026-12-09');
});

test('C3 : après une quantité qui pose la date, la validation depuis l\'appareil garde le jour du comptage', () => {
  const b = base([inventaire([kg('a'), kg('b')], { created_at: '2026-12-07T10:00:00.000Z', date: '2026-12-07' })]);
  // La copie de l'appareil, lue avant le comptage.
  let copie = { id: 'inv-1', date: '2026-12-07', statut: 'en cours', lignes: [kg('a'), kg('b')] };
  const reponse = b.saisir('inv-1', 'a', 4);
  const posee = datePoseeDe(reponse);
  copie = { ...copie, ...(posee ? { date: posee } : {}), lignes: copie.lignes.map((l) => (l.id === 'a' ? { ...l, stockReel: 4 } : l)) };
  // La validation récrit l'inventaire entier depuis l'appareil.
  Object.assign(b.ctx.db.inventaires[0], { date: copie.date, statut: 'validé', lignes: copie.lignes });
  assert.equal(b.ctx.db.inventaires[0].date, '2026-12-09');
});

test('quantité par zone : la zone est écrite, le produit vaut la somme', () => {
  const b = base([inventaire([kg('a', { zones: ['Cave', 'Bar'], zone: 'Cave' })])]);
  b.saisirZone('inv-1', 'a', 'Cave', 1.5, '2026-12-09T09:00:00.000Z');
  const r = b.saisirZone('inv-1', 'a', 'Bar', 0.75, '2026-12-09T09:05:00.000Z');
  const l = r.inventaire.lignes[0];
  assert.deepEqual(l.parZone, { Cave: { q: 1.5, le: '2026-12-09T09:00:00Z' }, Bar: { q: 0.75, le: '2026-12-09T09:05:00Z' } });
  assert.deepEqual([l.stockReel, l.valeur, l.compteLe], [2.25, 22.5, '2026-12-09T09:05:00Z']);
  assert.equal(b.saisirZone('inv-1', 'a', 'Cave', 9, '2026-12-09T08:00:00.000Z').status, 'stale');
  assert.throws(() => b.saisirZone('inv-1', 'a', ' ', 1), /Choisissez une zone/);
});

test('modification : ajout, déjà présente, suppression, ligne absente, opération inconnue', () => {
  const b = base([inventaire([kg('a')]), inventaire([kg('a')], { id: 'inv-v', statut: 'validé' })]);
  const ajout = b.modifier('inv-1', 'n1', 'ajout', { produit: 'Essai', unite: 'pcs', stockTheo: 0, stockReel: null, prixUnit: 0 });
  assert.equal(ajout.status, 'applied');
  assert.deepEqual(ajout.ligne, { produit: 'Essai', unite: 'pcs', stockTheo: 0, stockReel: null, prixUnit: 0, id: 'n1', ecart: null, valeur: 0, ecartValeur: 0 });
  assert.equal(b.ctx.db.inventaires[0].lignes.length, 2);
  assert.deepEqual(b.modifier('inv-1', 'n1', 'ajout', { produit: 'Essai' }), { status: 'applied', raison: 'deja_presente', regles: 2 });
  const suppr = b.modifier('inv-1', 'n1', 'suppression');
  assert.deepEqual(suppr, { status: 'applied', regles: 2 });
  assert.equal(b.ctx.db.inventaires[0].lignes.length, 1);
  assert.deepEqual(b.modifier('inv-1', 'n1', 'maj', { produit: 'x' }), { status: 'not_applied', raison: 'ligne_absente', regles: 2 });
  assert.deepEqual(b.modifier('inv-x', 'a', 'maj', {}), { status: 'not_applied', raison: 'inventaire_absent', regles: 2 });
  assert.deepEqual(b.modifier('inv-v', 'a', 'maj', { unite: 'g' }), { status: 'not_applied', raison: 'inventaire_valide', regles: 2 });
  assert.throws(() => b.modifier('inv-1', 'a', 'renommer'), /Nous ne reconnaissons pas l’opération/);
  const id = uuid();
  assert.equal(b.modifier('inv-1', 'a', 'maj', { produit: 'A' }, undefined, id).status, 'applied');
  assert.deepEqual(b.modifier('inv-1', 'a', 'maj', { produit: 'A' }, undefined, id), { status: 'duplicate', regles: 2 });
});

test('modification : annuler une saisie, entière ou d\'une zone, et saisie périmée', () => {
  const b = base([inventaire([
    kg('a', { stockReel: 3, compteLe: '2026-12-09T08:00:00Z' }),
    kg('z', { stockReel: 2.25, zones: ['Cave', 'Bar'], parZone: { Cave: { q: 1.5, le: '2026-12-09T08:00:00Z' }, Bar: { q: 0.75, le: '2026-12-09T08:10:00Z' } } }),
  ])]);
  const r = b.modifier('inv-1', 'a', 'annuler_saisie', {});
  assert.deepEqual([r.status, r.ligne.stockReel, r.ligne.valeur, r.ligne.ecart, r.ligne.compteLe], ['applied', null, 0, null, '2026-12-09T09:00:00Z']);
  const z = b.modifier('inv-1', 'z', 'annuler_saisie', { zone: 'Bar' });
  assert.deepEqual([z.ligne.stockReel, Object.keys(z.ligne.parZone), z.ligne.valeur], [1.5, ['Cave'], 15]);
  assert.deepEqual(b.modifier('inv-1', 'z', 'annuler_saisie', { zone: 'Cave' }, '2026-12-09T07:00:00.000Z'), { status: 'stale', regles: 2 });
});

test('unités par la fonction simulée : les cas chiffrés du contrat', () => {
  const b = base([inventaire([
    kg('framboise', { stockReel: 0.25, prixUnit: 28.60 }),
    kg('patate', { stockReel: 0.5, prixUnit: 1.48 }),
    kg('pieces', { stockReel: 3, prixUnit: 2.40 }),
    kg('ressaisi', { stockReel: 3, prixUnit: 6 }),
    kg('donne', { stockReel: 2, prixUnit: 4.90 }),
    kg('attente', { stockReel: null, prixUnit: 12.50, stockTheo: 4 }),
    { id: 'vin', produit: 'vin', unite: 'btl', stockTheo: 0, stockReel: 6, prixUnit: 18 },
  ])]);
  const lire = (r) => [r.ligne.unite, r.ligne.stockReel, r.ligne.prixUnit, r.ligne.valeur];
  assert.deepEqual(lire(b.modifier('inv-1', 'framboise', 'maj', { unite: 'g' })), ['g', 250, 0.0286, 7.15]);
  assert.deepEqual(lire(b.modifier('inv-1', 'framboise', 'maj', { unite: 'kg' })), ['kg', 0.25, 28.6, 7.15]);
  assert.deepEqual(lire(b.modifier('inv-1', 'patate', 'maj', { unite: 'g' })), ['g', 500, 0.00148, 0.74]);
  assert.deepEqual(lire(b.modifier('inv-1', 'pieces', 'maj', { unite: 'pcs' })), ['pcs', 3, 0, 0]);
  assert.deepEqual(lire(b.modifier('inv-1', 'ressaisi', 'maj', { unite: 'pcs', prixUnit: 0.45 })), ['pcs', 3, 0.45, 1.35]);
  assert.deepEqual(lire(b.modifier('inv-1', 'donne', 'maj', { unite: 'g', prixUnit: 0.005 })), ['g', 2000, 0.005, 10]);
  const attente = b.modifier('inv-1', 'attente', 'maj', { unite: 'g' });
  assert.deepEqual([attente.ligne.stockReel, attente.ligne.prixUnit, attente.ligne.stockTheo, attente.ligne.valeur], [null, 0.0125, 4000, 0]);
  assert.deepEqual(lire(b.modifier('inv-1', 'vin', 'maj', { unite: 'cs' })), ['cs', 6, 0, 0]);
  // Total : 7.15 + 0.74 + 0 + 1.35 + 10 + 0 + 0.
  assert.equal(b.ctx.db.inventaires[0].valeur_totale, 19.24);
});

test('calcul d\'une ligne : pas comptée, elle vaut zéro et n\'a pas d\'écart', () => {
  assert.deepEqual(calculerLigne({ id: 'a', stockReel: null, prixUnit: 5, stockTheo: 2 }), { id: 'a', stockReel: null, prixUnit: 5, stockTheo: 2, ecart: null, valeur: 0, ecartValeur: 0 });
  assert.deepEqual(calculerLigne({ id: 'a', stockReel: 3, prixUnit: 'x' }), { id: 'a', stockReel: 3, prixUnit: 'x', ecart: 3, valeur: 0, ecartValeur: 0 });
});

test('données de la démo : les unités des inventaires sont celles de l\'écran', () => {
  const invs = genererInventaires();
  const unites = new Set(invs.flatMap((i) => i.lignes.map((l) => l.unite)));
  assert.ok(unites.size > 0);
  for (const u of unites) assert.ok(UNITES_INVENTAIRE.includes(u), `unité « ${u} » hors de la liste de l'inventaire`);
  assert.deepEqual(invs.map((i) => [i.id, i.statut]), [['inv-mois-1', 'validé'], ['inv-mois-2', 'validé'], ['inv-en-cours', 'en cours']]);
});
