// Lancer : node --test src/demo/gardesPlanning.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REFUS_SANS_CHANGEMENT, REFUS_SEMAINE_PASSEE, TABLE_PUBLICATIONS,
  poserGardePointage, poserPublication, preparerPublication, publicationsDemo, refusGarderPointage, refusPublication,
} from './gardesPlanning.js';
import { ecartsInstantanes, instantaneSemaine } from '../../supabase/functions/notifications/planningPublie.js';

const LUNDI = '2026-12-21';
const AUJOURDHUI = '2026-12-16';
const horaire = (id, user_id, date, debut, fin, extra = {}) => ({
  id, etablissement_id: 'e1', user_id, date, debut: `${debut}:00`, fin: `${fin}:00`, pause: 0, ...extra,
});
const base = () => ({
  profiles: [
    { id: 'patron', role: 'patron', etablissement_ids: ['e1'] },
    { id: 'chef', role: 'resp_cuisine', etablissement_ids: ['e1'] },
    { id: 'cuisinier', role: 'cuisinier', etablissement_ids: ['e1'] },
    { id: 'patron-b', role: 'patron', etablissement_ids: ['e2'] },
    { id: 'ancien', role: 'patron', etablissement_ids: ['e1'], actif: false },
  ],
  shifts: [
    horaire('s1', 'cuisinier', '2026-12-21', '09:00', '14:30'),
    horaire('s2', 'chef', '2026-12-22', '08:30', '14:30'),
    horaire('s3', 'cuisinier', '2026-12-28', '09:00', '14:30'),
    { ...horaire('s4', 'chef', '2026-12-23', '17:30', '22:30'), etablissement_id: 'e2' },
  ],
  [TABLE_PUBLICATIONS]: [],
});
const publier = (db, uid, semaine = LUNDI, extra = {}) => {
  const ligne = { etablissement_id: 'e1', semaine, ...extra };
  const r = refusPublication('INSERT', ligne, { db, uid, aujourdhui: AUJOURDHUI });
  if (r) return r;
  poserPublication(db, ligne, { uid, maintenant: '2026-12-16T15:00:00.000Z', cle: `pub-${db[TABLE_PUBLICATIONS].length + 1}` });
  db[TABLE_PUBLICATIONS].push(ligne);
  return ligne;
};

test('première publication : instantané de la semaine de la maison, toute l\'équipe prévenue', () => {
  const db = base();
  const p = publier(db, 'chef', LUNDI, { numero: 9, publie_par: 'pirate', destinataires: ['x'] });
  assert.equal(p.numero, 1);
  assert.equal(p.publie_par, 'chef');
  assert.deepEqual(p.instantane.map((l) => l.id), ['s1', 's2']);
  assert.deepEqual(p.instantane[0], { id: 's1', user_id: 'cuisinier', date: '2026-12-21', debut: '09:00', fin: '14:30', pause: 0 });
  assert.deepEqual([p.ajoutes, p.modifies, p.retires], [[], [], []]);
  assert.deepEqual(p.destinataires, ['chef', 'cuisinier']);
  assert.equal(p.push_etat, 'a_envoyer');
  assert.equal(p.push_at, null);
  assert.equal('updated_at' in p, false);
});

test('semaine sans horaire : acceptée, personne à prévenir', () => {
  const db = base();
  db.shifts = [];
  const p = publier(db, 'patron');
  assert.deepEqual(p.destinataires, []);
  assert.equal(p.push_etat, 'sans_envoi');
});

test('annonce : seulement les changements et les personnes concernées', () => {
  const db = base();
  publier(db, 'patron');
  db.shifts[0].fin = '15:00:00';
  db.shifts.push(horaire('s5', 'nouveau', '2026-12-26', '10:00', '16:00'));
  db.shifts = db.shifts.filter((s) => s.id !== 's2');
  const p = publier(db, 'patron');
  assert.equal(p.numero, 2);
  assert.deepEqual([p.ajoutes, p.modifies, p.retires], [['s5'], ['s1'], ['s2']]);
  assert.deepEqual(p.destinataires, ['chef', 'cuisinier', 'nouveau']);
  const r = preparerPublication(db, 'e1', LUNDI);
  assert.equal(r.numero, 3);
});

test('refus du déclencheur : annonce sans changement, semaine passée', () => {
  const db = base();
  publier(db, 'patron');
  db.shifts[0].note = 'note seule';
  const sans = publier(db, 'patron');
  assert.equal(sans.code, 'P0001');
  assert.equal(sans.hint, 'planning_publication_sans_changement');
  assert.equal(sans.message, REFUS_SANS_CHANGEMENT);
  const passee = publier(db, 'patron', '2026-12-07');
  assert.equal(passee.code, 'P0001');
  assert.equal(passee.hint, 'planning_publication_semaine_passee');
  assert.equal(passee.message, REFUS_SEMAINE_PASSEE);
  assert.equal(publier(db, 'patron', '2026-12-14').numero, 1, 'la semaine en cours se publie');
});

test('refus de la RLS et de la contrainte du lundi', () => {
  const db = base();
  for (const uid of ['cuisinier', 'patron-b', 'ancien', null]) {
    assert.equal(publier(db, uid).code, '42501', String(uid));
  }
  const mardi = publier(db, 'patron', '2026-12-22');
  assert.equal(mardi.code, '23514');
  assert.match(mardi.message, /planning_publications_semaine_lundi/);
  assert.equal(publier(db, 'patron', 'lundi').code, '22007');
  assert.equal(refusPublication('UPDATE', {}, { db, uid: 'patron', aujourdhui: AUJOURDHUI }).code, '42501');
  assert.equal(refusPublication('DELETE', null, { db, uid: 'patron', aujourdhui: AUJOURDHUI }).code, '42501');
  assert.equal(db[TABLE_PUBLICATIONS].length, 0);
});

test('un cuisinier sur une semaine publiée sans changement : le déclencheur parle avant la RLS', () => {
  const db = base();
  publier(db, 'patron');
  assert.equal(publier(db, 'cuisinier').hint, 'planning_publication_sans_changement');
});

test('données de départ : semaine publiée, deux changements depuis, dont un du cuisinier', () => {
  const shifts = [
    horaire('a', 'demo-cuisinier', '2026-12-14', '09:00', '14:30'),
    horaire('b', 'demo-cuisinier', '2026-12-18', '17:30', '22:00'),
    horaire('c', 'demo-cuis-2', '2026-12-17', '18:00', '22:30'),
    horaire('d', 'demo-chef', '2026-12-18', '08:30', '14:30'),
    horaire('e', 'demo-cuis-2', '2026-12-22', '09:30', '14:30'),
  ];
  const [p] = publicationsDemo({ shifts, etab: 'e1', semaine: '2026-12-14', publieAt: '2026-12-04T16:30:00.000Z', auteur: 'demo-patron' });
  assert.equal(p.numero, 1);
  assert.deepEqual(p.destinataires, ['demo-chef', 'demo-cuisinier']);
  const ecarts = ecartsInstantanes(p.instantane, instantaneSemaine(shifts, '2026-12-14'));
  assert.deepEqual(ecarts, { ajoutes: ['c'], modifies: ['b'], retires: [] });
});

// ── Lot D : garder un pointage à vérifier ──
const dbGarde = () => ({
  profiles: [
    { id: 'patron', role: 'patron', etablissement_ids: ['e1'] },
    { id: 'chef', role: 'resp_cuisine', etablissement_ids: ['e1'] },
    { id: 'cuisinier', role: 'cuisinier', etablissement_ids: ['e1'] },
    { id: 'ailleurs', role: 'patron', etablissement_ids: ['e2'] },
    { id: 'parti', role: 'patron', etablissement_ids: ['e1'], actif: false },
  ],
});
const pointe = (extra = {}) => horaire('s1', 'cuisinier', '2026-12-15', '09', '14', { pointage_debut: '09:12:00', pointage_fin: '23:04:00', ...extra });

test('pointage_garder : refus dans l\'ordre de la base', () => {
  const db = dbGarde();
  assert.equal(refusGarderPointage(db, 'patron', null), 'HORAIRE_INTROUVABLE');
  // Le droit passe avant la propre ligne et avant l'horaire incomplet.
  assert.equal(refusGarderPointage(db, 'cuisinier', pointe({ pointage_fin: null })), 'DROIT_REFUSE');
  assert.equal(refusGarderPointage(db, 'ailleurs', pointe()), 'DROIT_REFUSE');
  assert.equal(refusGarderPointage(db, 'parti', pointe()), 'DROIT_REFUSE');
  assert.equal(refusGarderPointage(db, 'chef', pointe({ user_id: 'chef', pointage_fin: null })), 'PROPRE_POINTAGE');
  assert.equal(refusGarderPointage(db, 'chef', pointe({ pointage_fin: null })), 'POINTAGE_INCOMPLET');
  assert.equal(refusGarderPointage(db, 'chef', pointe()), null);
  assert.equal(refusGarderPointage(db, 'patron', pointe()), null);
});

test('colonnes de garde : neutralisées hors de la fonction, effacées par une heure pointée changée', () => {
  const garde = { pointage_garde_par: 'patron', pointage_garde_le: '2026-12-16T09:00:00Z' };
  const ins = { ...pointe(), ...garde };
  poserGardePointage('INSERT', ins, null);
  assert.equal(ins.pointage_garde_par, null);
  assert.equal(ins.pointage_garde_le, null);
  const avant = { ...pointe(), ...garde };
  // Écriture forgée des colonnes : la base garde l'ancienne valeur.
  const forge = { ...avant, pointage_garde_par: 'cuisinier', pointage_garde_le: '2026-12-17T00:00:00Z', note: 'x' };
  poserGardePointage('UPDATE', forge, avant);
  assert.deepEqual([forge.pointage_garde_par, forge.pointage_garde_le], [garde.pointage_garde_par, garde.pointage_garde_le]);
  // Horaire prévu changé, heures pointées intactes : la garde reste.
  const prevu = { ...avant, debut: '10:00:00' };
  poserGardePointage('UPDATE', prevu, avant);
  assert.equal(prevu.pointage_garde_le, garde.pointage_garde_le);
  // La fenêtre d'un horaire renvoie les heures pointées à la minute
  // (« 09:03 » pour « 09:03:00 ») : même heure pour la base, la garde reste.
  const renvoye = { ...avant, pointage_debut: avant.pointage_debut.slice(0, 5), pointage_fin: avant.pointage_fin.slice(0, 5), debut: '09:30' };
  poserGardePointage('UPDATE', renvoye, avant);
  assert.equal(renvoye.pointage_garde_le, garde.pointage_garde_le);
  // Départ corrigé : la garde tombe.
  const corrige = { ...avant, pointage_fin: '14:05:00' };
  poserGardePointage('UPDATE', corrige, avant);
  assert.equal(corrige.pointage_garde_par, null);
  assert.equal(corrige.pointage_garde_le, null);
});
