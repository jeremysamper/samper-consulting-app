// node --test : préparation et service des plats de la caisse (serieService.js)
// et leur famille du catalogue des Statistiques.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dureesLigne, serieService } from './serieService.js';
import { familleService } from '../statistiques/familles/reste.js';

const JOUR = '2026-12-02';
const h = (hm) => `${JOUR}T${hm}:00+01:00`;
const tranche = [{ debut: JOUR, fin: JOUR }];
const mesure = (id) => familleService.mesures.find((m) => m.id === id);

test('préparation mesurée seulement quand envoi et prêt existent et se suivent', () => {
  assert.equal(dureesLigne({ envoye_at: h('09:16'), pret_at: h('09:28') }).preparation, 12);
  assert.equal(dureesLigne({ envoye_at: h('09:16'), pret_at: null }).preparation, null);
  assert.equal(dureesLigne({ envoye_at: null, pret_at: h('09:28') }).preparation, null);
  assert.equal(dureesLigne({ envoye_at: h('09:30'), pret_at: h('09:28') }).preparation, null);
});

test('attente prêt vers servi : seulement si les deux heures existent ; Servi sans heure reste inconnu', () => {
  assert.equal(dureesLigne({ pret_at: h('09:28'), servi_at: h('09:31') }).attente, 3);
  assert.equal(dureesLigne({ pret_at: h('09:28'), servi_at: null, statut: 'servi' }).attente, null);
  assert.equal(dureesLigne({ pret_at: null, servi_at: h('09:31') }).attente, null);
});

test('série : lignes mesurées sur éligibles, durée inconnue jamais remplacée', () => {
  const lignes = [
    { id: 'a', statut: 'servi', envoye_at: h('09:16'), pret_at: h('09:26'), servi_at: h('09:30') },
    { id: 'b', statut: 'envoye', envoye_at: h('09:16'), pret_at: h('09:36'), servi_at: null },
    { id: 'c', statut: 'servi', envoye_at: h('09:40'), pret_at: null, servi_at: null }, // servi avant d'être coché
    { id: 'd', statut: 'en_attente', envoye_at: null, pret_at: null }, // jamais partie : hors compte
  ];
  const [p] = serieService(lignes, tranche);
  assert.equal(p.envoyees, 3);
  assert.equal(p.preparationsMesurees, 2);
  assert.equal(p.preparationMoyenne, 15);
  assert.equal(p.partPreparation, 2 / 3);
  assert.equal(p.pretes, 2);
  assert.equal(p.attentesMesurees, 1);
  assert.equal(p.attenteMoyenne, 4);
  assert.equal(p.partAttente, 1 / 2);
  assert.equal(mesure('service.preparation').valeur(p), 15);
  assert.equal(mesure('service.attente_part').valeur(p), 0.5);
});

test('aucune confirmation de service : attente inconnue (null), jamais 0', () => {
  const [p] = serieService([{ id: 'a', statut: 'envoye', envoye_at: h('12:00'), pret_at: h('12:10') }], tranche);
  assert.equal(p.attentesMesurees, 0);
  assert.equal(p.attenteMoyenne, null);
  assert.equal(mesure('service.attente').valeur(p), null);
});

test('événement rejoué : une ligne lue deux fois compte une fois', () => {
  const l = { id: 'a', statut: 'envoye', envoye_at: h('12:00'), pret_at: h('12:10') };
  const [p] = serieService([l, { ...l }], tranche);
  assert.equal(p.envoyees, 1);
  assert.equal(p.preparationsMesurees, 1);
});

test('jour de Zurich de l envoi, tranche vide en n/a', () => {
  const tard = { id: 'n', statut: 'envoye', envoye_at: '2026-12-02T23:30:00Z', pret_at: '2026-12-02T23:45:00Z' }; // 00:30 le 3 à Zurich
  const [p2, p3] = serieService([tard], [{ debut: '2026-12-02', fin: '2026-12-02' }, { debut: '2026-12-03', fin: '2026-12-03' }]);
  assert.equal(p2.vide, true);
  assert.equal(mesure('service.envoyes').valeur(p2), null);
  assert.equal(p3.envoyees, 1);
});
