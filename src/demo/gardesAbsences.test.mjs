// Motif confidentiel des absences imité par la démo (P0-B-03) : les cas de
// devenv/tests/absences.test.mjs, côté démo, par le PostgREST simulé.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MOTIF_NEUTRE, REFUS_ATTRIBUTION, REFUS_MOTIF, ecrireMotif, motifsVisibles, peutLireMotifs, refusAbsence, retirerMotif, separerMotifs } from './gardesAbsences.js';
import { executer } from './postgrest.js';
import { COLONNES_ABSENCES, COLONNES_ABSENCES_MOTIFS, mapAbsenceFromDB } from '../utils/absences.js';

const E = 'etab-demo';
const profils = [
  { id: 'patron', role: 'patron', etablissement_ids: [E] },
  { id: 'chef', role: 'resp_cuisine', etablissement_ids: [E] },
  { id: 'cuis', role: 'cuisinier', etablissement_ids: [E] },
  { id: 'collegue', role: 'cuisinier', etablissement_ids: [E] },
  { id: 'parti', role: 'cuisinier', etablissement_ids: [E], actif: false },
  { id: 'ailleurs', role: 'patron', etablissement_ids: ['etab-autre'] },
];

// Même enchaînement que fauxSupabase.js : garde, déclencheur, cascade, lecture.
function banc() {
  const depart = separerMotifs([
    { id: 'a1', etablissement_id: E, user_id: 'cuis', motif: 'vacances', date_debut: '2026-12-10', date_fin: '2026-12-12', statut: 'acceptee' },
  ]);
  const db = { profiles: profils, permissions: [], permissions_utilisateurs: [], ...depart };
  let uid = 'patron';
  const options = {
    avantLecture: (table, lignes) => (table === 'absences_motifs' ? motifsVisibles(db, uid, lignes) : lignes),
    garde: (type, table, nouvelle, ancienne) => {
      if (table === 'absences_motifs') throw Object.assign(new Error('permission denied for table absences_motifs'), { code: '42501' });
      if (table !== 'absences') return;
      const refus = refusAbsence(db, type, nouvelle, ancienne, uid);
      if (refus) throw Object.assign(new Error(refus), { code: '42501' });
    },
    avantEcriture: (type, table, ligne, avant) => { if (table === 'absences') ecrireMotif(db, type, ligne, avant); },
    apresEcriture: (evt) => { if (evt.type === 'DELETE' && evt.table === 'absences') retirerMotif(db, evt.old_record); },
  };
  const requete = (qui, methode, table, { select, filtre = '', corps } = {}) => {
    uid = qui;
    const params = new URLSearchParams(filtre);
    if (select) params.set('select', select);
    return executer(db, { methode, table, params, entetes: new Headers({ Prefer: 'return=representation' }), corps }, options);
  };
  const lire = (qui) => requete(qui, 'GET', 'absences', { select: COLONNES_ABSENCES_MOTIFS }).corps.map((r) => mapAbsenceFromDB(r));
  return { db, requete, lire };
}

test('jeu de départ : absences.motif neutre, le motif réel à part', () => {
  const { db } = banc();
  assert.deepEqual(db.absences.map((a) => a.motif), [MOTIF_NEUTRE]);
  assert.deepEqual(db.absences_motifs.map((m) => [m.absence_id, m.motif]), [['a1', 'vacances']]);
});

test('lecture imbriquée : la personne et le droit lisent le motif, pas les autres', () => {
  const { lire } = banc();
  assert.equal(lire('cuis')[0].motif, 'vacances', 'la personne concernée');
  assert.equal(lire('patron')[0].motif, 'vacances', 'le patron (droit par défaut)');
  for (const qui of ['collegue', 'chef', 'parti', 'ailleurs']) assert.equal(lire(qui)[0].motif, null, qui);
});

test('droit coché ou retiré, par rôle ou par personne', () => {
  const { db, lire } = banc();
  db.permissions_utilisateurs.push({ user_id: 'chef', perms: { 'manage:absences_motifs': true } });
  assert.equal(lire('chef')[0].motif, 'vacances', 'case cochée pour la personne');
  db.permissions.push({ role_key: 'patron', perms: { 'manage:absences_motifs': false } });
  assert.equal(lire('patron')[0].motif, null, 'case retirée au rôle');
  assert.equal(peutLireMotifs(db, 'parti'), false);
});

test('création : motif gardé à part, absence neutre ; suppression : motif retiré', () => {
  const { db, requete, lire } = banc();
  const r = requete('chef', 'POST', 'absences', { select: COLONNES_ABSENCES, corps: { id: 'a2', etablissement_id: E, user_id: 'collegue', motif: 'formation', date_debut: '2026-12-20', date_fin: '2026-12-20' } });
  assert.equal(r.status, 201);
  assert.equal('motif' in r.corps[0], false, 'colonnes explicites : pas de motif rendu');
  assert.equal(db.absences.find((a) => a.id === 'a2').motif, MOTIF_NEUTRE);
  assert.equal(db.absences_motifs.find((m) => m.absence_id === 'a2').motif, 'formation');
  assert.equal(lire('chef').find((a) => a.id === 'a2').motif, null, 'le gestionnaire sans le droit ne le relit pas');
  requete('patron', 'DELETE', 'absences', { filtre: 'id=eq.a2' });
  assert.equal(db.absences_motifs.some((m) => m.absence_id === 'a2'), false);
});

test('modification : la valeur neutre ne remplace jamais le motif ; motif et personne réservés au droit', () => {
  const { db, requete } = banc();
  requete('chef', 'PATCH', 'absences', { filtre: 'id=eq.a1', corps: { motif: MOTIF_NEUTRE, date_fin: '2026-12-13' } });
  assert.equal(db.absences_motifs[0].motif, 'vacances', 'ancien bundle : ligne entière renvoyée');
  assert.throws(() => requete('chef', 'PATCH', 'absences', { filtre: 'id=eq.a1', corps: { motif: 'conge' } }), new RegExp(REFUS_MOTIF.replace(/[.']/g, '.')));
  assert.throws(() => requete('chef', 'PATCH', 'absences', { filtre: 'id=eq.a1', corps: { user_id: 'chef' } }), new RegExp(REFUS_ATTRIBUTION.replace(/[.']/g, '.')));
  assert.equal(db.absences_motifs[0].user_id, 'cuis');
  requete('patron', 'PATCH', 'absences', { filtre: 'id=eq.a1', corps: { motif: 'conge', user_id: 'collegue' } });
  assert.deepEqual([db.absences_motifs[0].motif, db.absences_motifs[0].user_id, db.absences[0].motif], ['conge', 'collegue', MOTIF_NEUTRE]);
  assert.throws(() => requete('patron', 'POST', 'absences_motifs', { corps: { absence_id: 'a1', motif: 'vacances' } }), /permission denied/);
});
