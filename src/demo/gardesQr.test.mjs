// Lancer : node --test src/demo/gardesQr.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { ESPACE_DEMO, donneesQrDemo, journalQr, poserQr, refusQr, resoudreQrDemo } from './gardesQr.js';

const jour = (n) => new Date(Date.UTC(2026, 11, 16 + n)).toISOString().slice(0, 10);
const instant = (j, h) => `${j}T${h}:00Z`;
const base = () => ({
  ...donneesQrDemo({ etab: 'e1', jour, instant }),
  profiles: [
    { id: 'patron', role: 'patron', etablissement_ids: ['e1'] },
    { id: 'consultant', role: 'consultant', etablissement_ids: ['e1'] },
    { id: 'serveur', role: 'serveur', etablissement_ids: ['e1'] },
    { id: 'patron-b', role: 'patron', etablissement_ids: ['e2'] },
  ],
});

test('données : un espace, deux liens, des passages sur 90 jours, toujours les mêmes', () => {
  const db = base();
  assert.equal(db.espaces_publics[0].espace, ESPACE_DEMO);
  assert.deepEqual(db.qr_liens.map((l) => l.code), ['carte', 'reservation']);
  assert.ok(db.qr_passages.length > 150);
  assert.deepEqual(donneesQrDemo({ etab: 'e1', jour, instant }).qr_passages, db.qr_passages);
});

test('droits : patron et consultant modifient, serveur et autre maison refusés', () => {
  const db = base();
  const lien = db.qr_liens[0];
  const maj = { ...lien, cible_url: 'https://exemple.ch/' };
  assert.equal(refusQr('UPDATE', 'qr_liens', maj, lien, { db, uid: 'patron' }), null);
  assert.equal(refusQr('UPDATE', 'qr_liens', maj, lien, { db, uid: 'serveur' }).code, '42501');
  assert.equal(refusQr('UPDATE', 'qr_liens', maj, lien, { db, uid: 'patron-b' }).code, '42501');
  const neuf = { etablissement_id: 'e1', code: 'vins', nom: 'Vins', type_cible: 'url', cible_url: 'https://exemple.ch/' };
  assert.equal(refusQr('INSERT', 'qr_liens', neuf, null, { db, uid: 'patron' }).code, '42501');
  assert.equal(refusQr('INSERT', 'qr_liens', neuf, null, { db, uid: 'consultant' }), null);
  assert.equal(refusQr('INSERT', 'qr_liens', { ...neuf, code: 'carte' }, null, { db, uid: 'consultant' }).code, '23505');
  assert.equal(refusQr('DELETE', 'qr_liens', null, lien, { db, uid: 'consultant' }).code, '42501');
  assert.equal(refusQr('INSERT', 'qr_passages', {}, null, { db, uid: 'consultant' }).code, '42501');
});

test('gardes : code figé, destination https seulement', () => {
  const db = base();
  const lien = db.qr_liens[0];
  assert.equal(refusQr('UPDATE', 'qr_liens', { ...lien, code: 'menu' }, lien, { db, uid: 'patron' }).code, '42501');
  for (const url of ['http://exemple.ch/', 'https://exemple.ch/a b', 'https://moi@exemple.ch/', `https://exemple.ch/${'a'.repeat(500)}`]) {
    assert.equal(refusQr('UPDATE', 'qr_liens', { ...lien, cible_url: url }, lien, { db, uid: 'patron' }).code, '23514', url);
  }
  const e = db.espaces_publics[0];
  assert.equal(refusQr('UPDATE', 'espaces_publics', { ...e, espace: 'autre' }, e, { db, uid: 'consultant' }).code, '42501');
});

test('déclencheurs : auteur posé, historique d\'un changement réel seulement', () => {
  const db = base();
  const lien = db.qr_liens[1];
  const ligne = { ...lien, cible_url: 'https://exemple.ch/', updated_by: 'triche' };
  poserQr('UPDATE', 'qr_liens', ligne, lien, { uid: 'patron', maintenant: '2026-12-16T10:00:00Z' });
  assert.equal(ligne.updated_by, 'patron');
  assert.equal(ligne.created_at, lien.created_at);
  const h = journalQr({ type: 'UPDATE', table: 'qr_liens', record: ligne, old_record: lien }, { uid: 'patron', maintenant: 'x', cle: 'k' });
  assert.equal(h.action, 'modification');
  assert.equal(h.avant.cible_url, lien.cible_url);
  assert.equal(h.apres.cible_url, 'https://exemple.ch/');
  assert.equal(journalQr({ type: 'UPDATE', table: 'qr_liens', record: { ...lien }, old_record: lien }, { uid: 'patron' }), null);
});

test('qr_resoudre : statuts et comptage, comme la base', () => {
  const db = base();
  const avant = db.qr_passages.length;
  assert.deepEqual(resoudreQrDemo(db, { p_espace: ESPACE_DEMO.toUpperCase(), p_code: 'carte' }, { jourZurich: '2027-01-01' }), { statut: 'ok', cible: 'https://jouanet.com/demo' });
  assert.equal(db.qr_passages.length, avant + 1);
  resoudreQrDemo(db, { p_espace: ESPACE_DEMO, p_code: 'carte', p_compter: false }, { jourZurich: '2027-01-01' });
  assert.equal(db.qr_passages.at(-1).nombre, 1);
  assert.deepEqual(resoudreQrDemo(db, { p_espace: ESPACE_DEMO, p_code: 'vins' }, { jourZurich: 'x' }), { statut: 'introuvable', site: 'https://jeremysamper.ch/' });
  assert.deepEqual(resoudreQrDemo(db, { p_espace: 'inconnu', p_code: 'carte' }, { jourZurich: 'x' }), { statut: 'introuvable' });
  db.qr_liens[1].actif = false;
  assert.equal(resoudreQrDemo(db, { p_espace: ESPACE_DEMO, p_code: 'reservation' }, { jourZurich: 'x' }).statut, 'inactif');
  assert.throws(() => resoudreQrDemo(db, { p_espace: ESPACE_DEMO, p_code: 'carte', p_source: 'autre' }, { jourZurich: 'x' }), { code: '22023' });
});

test('maintenance : statut rendu sans comptage, désactivé l’emporte, historique avec la clé', () => {
  const db = base();
  const lien = db.qr_liens.find((l) => l.code === 'carte');
  assert.equal(lien.maintenance, false);
  lien.maintenance = true;
  const avant = JSON.stringify(db.qr_passages);
  assert.deepEqual(resoudreQrDemo(db, { p_espace: ESPACE_DEMO, p_code: 'carte' }, { jourZurich: '2027-01-01' }), { statut: 'maintenance', site: 'https://jeremysamper.ch/' });
  assert.equal(JSON.stringify(db.qr_passages), avant);
  lien.actif = false;
  assert.equal(resoudreQrDemo(db, { p_espace: ESPACE_DEMO, p_code: 'carte' }, { jourZurich: 'x' }).statut, 'inactif');
  const ancien = { ...lien, actif: true, maintenance: false };
  const ligne = journalQr({ table: 'qr_liens', type: 'UPDATE', record: { ...ancien, maintenance: true }, old_record: ancien }, { uid: 'patron', maintenant: 't', cle: 'k' });
  assert.equal(ligne.avant.maintenance, false);
  assert.equal(ligne.apres.maintenance, true);
});

test('lot 3 (D-6) : lien vers la carte digitale, sans adresse, résolu en menu quand une version est en ligne', () => {
  const db = base();
  const lien = db.qr_liens.find((l) => l.code === 'carte');
  const vers = { ...lien, type_cible: 'carte_digitale', cible_url: null };
  assert.equal(refusQr('UPDATE', 'qr_liens', vers, lien, { db, uid: 'patron' }), null);
  assert.equal(refusQr('UPDATE', 'qr_liens', { ...vers, cible_url: 'https://jouanet.com/demo' }, lien, { db, uid: 'patron' }), null, 'amendement D-6 : adresse gardée');
  assert.equal(refusQr('UPDATE', 'qr_liens', { ...lien, type_cible: 'carte_imprimee' }, lien, { db, uid: 'patron' })?.code, '23514');
  Object.assign(lien, { type_cible: 'carte_digitale', cible_url: null });
  const maintenant = new Date('2026-12-16T12:00:00Z');
  db.cartes_digitales = [];
  assert.equal(resoudreQrDemo(db, { p_espace: ESPACE_DEMO, p_code: 'carte' }, { jourZurich: '2026-12-16', maintenant }).statut, 'inactif');
  db.cartes_digitales = [{ id: 'v1', etablissement_id: 'e1', titre: 'Hiver', mise_en_ligne_le: '2026-12-01T08:00:00Z', created_at: '2026-11-30T08:00:00Z' }];
  assert.deepEqual(resoudreQrDemo(db, { p_espace: ESPACE_DEMO, p_code: 'carte', p_source: 'carte' }, { jourZurich: '2026-12-16', maintenant }), { statut: 'ok', menu: ESPACE_DEMO });
  assert.ok(db.qr_passages.some((p) => p.lien_id === lien.id && p.source === 'carte' && p.jour === '2026-12-16'));
  lien.maintenance = true;
  assert.equal(resoudreQrDemo(db, { p_espace: ESPACE_DEMO, p_code: 'carte' }, { jourZurich: '2026-12-16', maintenant }).statut, 'maintenance');
});

test('lot 3 (D-5) : identité de la carte, forme exacte comme la base, remise à nulle permise', () => {
  const db = base();
  const e = db.espaces_publics[0];
  const bonne = { police: 'lora', papier: '#f6f1e6', encre: '#25291f', accent: '#1e6b40' };
  assert.equal(refusQr('UPDATE', 'espaces_publics', { ...e, identite: bonne }, e, { db, uid: 'patron' }), null);
  assert.equal(refusQr('UPDATE', 'espaces_publics', { ...e, identite: { ...bonne, police: 'inconnue-au-catalogue' } }, e, { db, uid: 'patron' }), null);
  assert.equal(refusQr('UPDATE', 'espaces_publics', { ...e, identite: null }, e, { db, uid: 'consultant' }), null);
  for (const mauvaise of [{ ...bonne, papier: '#F6F1E6' }, { ...bonne, encre: '#123' }, { ...bonne, en_trop: 'x' }, { police: 'lora', papier: '#ffffff', encre: '#000000' }, { ...bonne, police: 'Lora' }, [], 'lora']) {
    assert.equal(refusQr('UPDATE', 'espaces_publics', { ...e, identite: mauvaise }, e, { db, uid: 'patron' }).code, '23514', JSON.stringify(mauvaise));
  }
  assert.equal(refusQr('UPDATE', 'espaces_publics', { ...e, identite: bonne }, e, { db, uid: 'serveur' }).code, '42501');
});

test('lot 3 (D-6, amendement) : la carte digitale garde l’adresse web, toujours valide', () => {
  const db = base();
  const lien = db.qr_liens[0];
  assert.equal(refusQr('UPDATE', 'qr_liens', { ...lien, type_cible: 'carte_digitale' }, lien, { db, uid: 'patron' }), null);
  assert.equal(refusQr('UPDATE', 'qr_liens', { ...lien, type_cible: 'carte_digitale', cible_url: 'http://exemple.ch/' }, lien, { db, uid: 'patron' }).code, '23514');
});
