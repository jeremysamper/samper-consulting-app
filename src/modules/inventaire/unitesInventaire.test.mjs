// node --test : règle des unités d'une ligne d'inventaire (lot A, A2 et C7).
// Les cas chiffrés sont ceux du contrat de la base (migration 20261209).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  facteursUnite, familleUnite, convertirLigne, prixPourUnite, apercuChangementUnite, suiteChangementUnite, ecrireNombre, ecrirePrix,
} from './unitesInventaire.js';
import { appliquerModifLigne } from './modifsLignes.js';
import { recalcInventaire, UNITES_INVENTAIRE } from './inventaireLignes.js';

// Une « maj » jouée par le miroir du front, puis le recalcul de l'écran.
const maj = (ligne, valeurs) => {
  const [apres] = appliquerModifLigne([{ id: 'l1', ...ligne }], { operation: 'maj', ligneId: 'l1', valeurs, faitLe: '2026-12-09T10:00:00Z' });
  return recalcInventaire({ lignes: [{ ...apres }] }).lignes[0];
};

test('familles : masse, volume et pièce se convertissent, le reste est seul', () => {
  assert.deepEqual(facteursUnite('kg', 'g'), [1000, 0.001]);
  assert.deepEqual(facteursUnite('ml', 'L'), [0.001, 1000]);
  assert.deepEqual(facteursUnite('L', 'l'), [1, 1]);
  assert.deepEqual(facteursUnite('pcs', 'pce'), [1, 1]);
  assert.equal(facteursUnite('kg', 'L'), null);
  assert.equal(facteursUnite('btl', 'cs'), null);
  assert.equal(facteursUnite('KG', 'g'), null, 'écriture exacte, casse comprise');
  assert.equal(familleUnite('g'), 'masse');
  assert.equal(familleUnite('cc'), null);
});

test('même famille : quantité et prix convertis, valeur de la ligne au centime près', () => {
  const g = maj({ produit: 'Framboise', unite: 'kg', stockReel: 0.25, prixUnit: 28.60, stockTheo: 0 }, { unite: 'g', prixUnit: prixPourUnite({ unite: 'kg', prixUnit: 28.60 }, 'g') });
  assert.equal(g.unite, 'g');
  assert.equal(g.stockReel, 250);
  assert.equal(g.prixUnit, 0.0286);
  assert.equal(g.valeur, 7.15);
  const kg = maj(g, { unite: 'kg' });
  assert.equal(kg.stockReel, 0.25);
  assert.equal(kg.prixUnit, 28.6);
  assert.equal(kg.valeur, 7.15);
});

test('prix au gramme : plus de quatre décimales gardées (0.5 kg à 1.48 vaut 0.74)', () => {
  const g = maj({ unite: 'kg', stockReel: 0.5, prixUnit: 1.48 }, { unite: 'g' });
  assert.equal(g.stockReel, 500);
  assert.equal(g.prixUnit, 0.00148);
  assert.equal(g.valeur, 0.74);
});

test('aller et retour exact : 0.333 kg à 1.23456789', () => {
  const g = maj({ unite: 'kg', stockReel: 0.333, prixUnit: 1.23456789 }, { unite: 'g' });
  assert.equal(g.stockReel, 333);
  assert.equal(g.prixUnit, 0.00123456789);
  assert.equal(g.valeur, 0.41);
  const kg = maj(g, { unite: 'kg' });
  assert.equal(kg.stockReel, 0.333);
  assert.equal(kg.prixUnit, 1.23456789);
});

test('prix donné avec l\'unité : quantité convertie, prix pris tel quel', () => {
  const g = maj({ unite: 'kg', stockReel: 2, prixUnit: 4.90 }, { unite: 'g', prixUnit: 0.005 });
  assert.equal(g.stockReel, 2000);
  assert.equal(g.prixUnit, 0.005);
  assert.equal(g.valeur, 10);
});

test('autre famille : quantité gardée, prix vidé, ou ressaisi', () => {
  const vide = maj({ unite: 'kg', stockReel: 3, prixUnit: 2.40, stockTheo: 5, precedent: 5 }, { unite: 'pcs' });
  assert.deepEqual([vide.unite, vide.stockReel, vide.prixUnit, vide.valeur, vide.stockTheo, vide.precedent], ['pcs', 3, 0, 0, 5, 5]);
  const ressaisi = maj({ unite: 'kg', stockReel: 3, prixUnit: 6.00 }, { unite: 'pcs', prixUnit: 0.45 });
  assert.deepEqual([ressaisi.stockReel, ressaisi.prixUnit, ressaisi.valeur], [3, 0.45, 1.35]);
  const bouteilles = maj({ unite: 'btl', stockReel: 6, prixUnit: 18 }, { unite: 'cs' });
  assert.deepEqual([bouteilles.unite, bouteilles.stockReel, bouteilles.prixUnit, bouteilles.valeur], ['cs', 6, 0, 0]);
});

test('volume : L vers ml, puis vers « l »', () => {
  const ml = maj({ unite: 'L', stockReel: 1.5, prixUnit: 1.60 }, { unite: 'ml' });
  assert.deepEqual([ml.stockReel, ml.prixUnit, ml.valeur], [1500, 0.0016, 2.4]);
  const l = maj(ml, { unite: 'l' });
  assert.deepEqual([l.unite, l.stockReel, l.prixUnit, l.valeur], ['l', 1.5, 1.6, 2.4]);
});

test('zones, théorique et précédent suivent la conversion', () => {
  const g = maj({
    unite: 'kg', prixUnit: 10, stockReel: 2.25, stockTheo: 2, precedent: 3, zones: ['Cave', 'Économat'], zone: 'Cave',
    parZone: { Cave: { q: 1.5, le: '2026-12-09T08:00:00Z' }, 'Économat': { q: 0.75, le: '2026-12-09T08:05:00Z' } },
    precedentParZone: { Cave: 2, 'Économat': 1, Bar: 'x' },
  }, { unite: 'g' });
  assert.equal(g.stockReel, 2250);
  assert.equal(g.prixUnit, 0.01);
  assert.equal(g.parZone.Cave.q, 1500);
  assert.equal(g.parZone['Économat'].q, 750);
  assert.equal(g.parZone.Cave.le, '2026-12-09T08:00:00Z');
  assert.deepEqual(g.precedentParZone, { Cave: 2000, 'Économat': 1000, Bar: 'x' });
  assert.equal(g.stockTheo, 2000);
  assert.equal(g.precedent, 3000);
  assert.equal(g.valeur, 22.5);
});

test('ligne pas comptée : prix et théorique convertis, toujours pas comptée', () => {
  const g = maj({ unite: 'kg', stockReel: null, prixUnit: 12.50, stockTheo: 4 }, { unite: 'g' });
  assert.deepEqual([g.stockReel, g.prixUnit, g.stockTheo, g.valeur], [null, 0.0125, 4000, 0]);
});

test('rien à convertir : même unité, unité reçue ou retirée', () => {
  const ligne = { unite: 'kg', stockReel: 2, prixUnit: 5 };
  assert.deepEqual(convertirLigne(ligne, { ...ligne }, { unite: 'kg' }), ligne);
  const sans = { stockReel: 2, prixUnit: 5 };
  assert.deepEqual(convertirLigne(sans, { ...sans, unite: 'g' }, { unite: 'g' }), { ...sans, unite: 'g' });
  const retiree = maj(ligne, { unite: null });
  assert.deepEqual([retiree.unite, retiree.stockReel, retiree.prixUnit], [undefined, 2, 5]);
});

test('unité et zones dans la même maj : l\'unité d\'abord', () => {
  const g = maj({ unite: 'kg', stockReel: 2, prixUnit: 10, zone: 'Cave', compteLe: '2026-12-09T08:00:00Z' }, { unite: 'g', zone: 'Cave', zones: ['Cave', 'Économat'] });
  assert.equal(g.stockReel, 2000);
  assert.equal(g.parZone.Cave.q, 2000);
  assert.equal(g.prixUnit, 0.01);
});

test('prix envoyé avec l\'unité (C7) : converti dans la famille, zéro ou ressaisi ailleurs', () => {
  const ligne = { unite: 'kg', prixUnit: 28.6 };
  assert.equal(prixPourUnite(ligne, 'g'), 0.0286);
  assert.equal(prixPourUnite(ligne, 'pcs'), 0);
  assert.equal(prixPourUnite(ligne, 'pcs', 0.45), 0.45);
  assert.equal(prixPourUnite(ligne, 'kg'), 28.6);
  assert.equal(prixPourUnite(ligne, 'g', 0.03), 0.03);
});

test('aperçu de la fenêtre : « 0.25 kg deviennent 250 g »', () => {
  const a = apercuChangementUnite({ unite: 'kg', stockReel: 0.25, prixUnit: 28.6 }, 'g');
  assert.deepEqual(a, { uniteAvant: 'kg', uniteApres: 'g', memeFamille: true, quantiteAvant: 0.25, quantiteApres: 250, prixAvant: 28.6, prixApres: 0.0286 });
  const b = apercuChangementUnite({ unite: 'kg', stockReel: 3, prixUnit: 2.4 }, 'pcs');
  assert.deepEqual([b.memeFamille, b.quantiteApres, b.prixApres], [false, 3, 0]);
  assert.equal(apercuChangementUnite({ unite: 'kg', stockReel: 3 }, 'kg'), null);
  assert.equal(ecrireNombre(0.00148), '0.00148');
  assert.equal(ecrireNombre(250), '250');
  assert.equal(ecrireNombre(0.0000001), '0.0000001');
});

test('C7, réponse sans « regles » : même famille, l\'unité et le prix d\'avant sont remis', () => {
  const avant = { unite: 'kg', prixUnit: 28.6 };
  const envoye = { unite: 'g', prixUnit: 0.0286 };
  assert.deepEqual(suiteChangementUnite({ reponse: { status: 'applied' }, avant, envoye }), { action: 'remettre', valeurs: { unite: 'kg', prixUnit: 28.6 } });
});

test('C7, réponse sans « regles » : autre famille, rien à défaire', () => {
  assert.deepEqual(suiteChangementUnite({ reponse: { status: 'applied' }, avant: { unite: 'kg', prixUnit: 6 }, envoye: { unite: 'pcs', prixUnit: 0 } }), { action: 'rien' });
  assert.deepEqual(suiteChangementUnite({ reponse: { status: 'applied' }, avant: { unite: 'L', prixUnit: 2 }, envoye: { unite: 'l', prixUnit: 2 } }), { action: 'rien' }, 'même taille : rien n\'était à convertir');
});

test('C7, réponse avec « regles » : la ligne rendue par la base est prise', () => {
  const ligne = { id: 'l1', unite: 'g', stockReel: 250, prixUnit: 0.0286 };
  assert.deepEqual(suiteChangementUnite({ reponse: { status: 'applied', regles: 2, ligne }, avant: { unite: 'kg', prixUnit: 28.6 }, envoye: { unite: 'g', prixUnit: 0.0286 } }), { action: 'prendre', ligne });
  assert.deepEqual(suiteChangementUnite({ reponse: { status: 'not_applied', raison: 'inventaire_valide', regles: 2 }, avant: {}, envoye: {} }), { action: 'rien' });
});

test('les unités proposées à l\'écran : toutes connues de la règle ou seules', () => {
  assert.deepEqual(UNITES_INVENTAIRE, ['pcs', 'kg', 'g', 'L', 'ml', 'btl', 'cs', 'cc']);
  assert.deepEqual(UNITES_INVENTAIRE.map(familleUnite), ['piece', 'masse', 'masse', 'volume', 'volume', null, null, null]);
});

test('prix écrit pour une phrase : deux décimales au moins, plus pour une petite unité', () => {
  assert.equal(ecrirePrix(24), '24.00');
  assert.equal(ecrirePrix(28.6), '28.60');
  assert.equal(ecrirePrix(0.0286), '0.0286');
  assert.equal(ecrirePrix(0.024), '0.024');
  assert.equal(ecrirePrix(0), '0.00');
  assert.equal(ecrirePrix(0.1 + 0.2), '0.30');
});
