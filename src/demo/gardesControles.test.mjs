// Contrôles stricts et demandes vérifiées dans la démo (lot 5 Hôtel) : mêmes
// refus et mêmes effets que H13 et H14, rejoués sur une base en mémoire.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bloquantsChambre, creerRpcControles, poserControle, poserDemande, refusChambrePrete, refusControle, refusDemande, refusSop,
} from './gardesControles.js';

const E = 'etab';
const base = () => ({
  profiles: [
    { id: 'patron', role: 'patron', etablissement_ids: [E] },
    { id: 'hote', role: 'hote', etablissement_ids: [E] },
    { id: 'gouv', role: 'gouvernante', etablissement_ids: [E] },
    { id: 'fdc', role: 'femme_de_chambre', etablissement_ids: [E] },
  ],
  chambres: [{ id: 'c1', etablissement_id: E, categorie: 'Double', statut_menage: 'propre' }],
  sops: [{
    id: 's1', etablissement_id: E, titre: 'Après ménage', actif: true, ordre: 0, menage_checklist: true, menage_categories: [], menage_types: [],
    controle_double_validation: false, controle_photo_requise: false,
    sections: [{ titre: 'Salle de bain', etapes: [{ label: 'Lavabo' }, { label: 'Cheveux', critique: true }] }],
  }],
  interventions: [{ id: 'i1', etablissement_id: E, chambre_id: 'c1', jour: 'J', type: 'depart', statut: 'en_cours', controle_requis: true, reprises: 0, assignee: 'fdc' }],
  controles: [],
  controles_journal: [],
  interventions_journal: [],
});
let n = 0;
const outils = { uuid: () => `id-${(n += 1)}`, maintenant: () => '2026-12-04T10:00:00Z', deriver: () => {} };
const ctxDe = (db, uid) => ({
  db, uid,
  inserer(table, ligne) { (db[table] ||= []).push(ligne); return ligne; },
  maj(table, ligne, valeurs) { Object.assign(ligne, valeurs); },
});
const ctrl = (o = {}) => ({
  id: 'k1', etablissement_id: E, chambre_id: 'c1', intervention_id: null, sop_id: null, origine: 'manuel', cle: 'k', created_by: 'patron', created_at: 'T',
  titre: 'Clim', pole: 'etages', points: [{ id: 'm-1', libelle: 'Démarre', critique: true, section: null, resultat: null, note: null }],
  bloque: ['chambre_prete'], statut: 'a_faire', assignee: null, double_validation: false, photo_requise: false, executants: [], ...o,
});

test('écriture directe : circuit, checklist figée, blocage qui ne se retire pas', () => {
  const db = base();
  const o = ctrl();
  assert.match(refusControle('UPDATE', { ...o, statut: 'conforme' }, o, { db, uid: 'gouv' }).message, /^CONTROLE_CIRCUIT/);
  assert.match(refusControle('UPDATE', { ...o, points: [{ ...o.points[0], critique: false }] }, o, { db, uid: 'gouv' }).message, /^CHECKLIST_FIGEE/);
  assert.match(refusControle('UPDATE', { ...o, bloque: [] }, o, { db, uid: 'patron' }).message, /^CONTROLE_RELACHE/);
  assert.equal(refusControle('UPDATE', { ...o, points: [{ ...o.points[0], resultat: 'conforme' }] }, o, { db, uid: 'gouv' }), null);
  assert.equal(refusControle('UPDATE', { ...o, points: [] }, o, { db, uid: 'hote' }).code, '42501', 'ni chargée ni gestion : la policy refuse');
  assert.equal(refusControle('INSERT', o, null, { db, uid: 'fdc' }).code, '42501');
  assert.equal(refusControle('INSERT', { ...o, valideur: 'gouv' }, null, { db, uid: 'patron' }), null);
  assert.match(refusControle('INSERT', { ...o, valideur: 'gouv' }, null, { db, uid: 'hote' })?.message || '', /row-level security/);
  const ligne = { ...o, points: [{ ...o.points[0], resultat: 'conforme' }] };
  poserControle('UPDATE', ligne, o, { uid: 'gouv', maintenant: 'M' });
  assert.equal(ligne.statut, 'en_cours');
});

test('chambre prête et SOP checklist : gardes', () => {
  const db = base();
  db.controles.push(ctrl());
  assert.equal(bloquantsChambre(db, 'c1'), 1);
  assert.match(refusChambrePrete(db, { ...db.chambres[0], statut_menage: 'a_faire' }, 'propre').message, /^CONTROLE_BLOQUANT/);
  assert.equal(refusChambrePrete(db, { ...db.chambres[0], statut_menage: 'propre' }, 'propre'), null, 'sans changement, rien ne bloque');
  const s = db.sops[0];
  assert.match(refusSop('UPDATE', { ...s, sections: [] }, s, { db, uid: 'fdc' }).message, /^MENAGE_REGLAGE_RESERVE/);
  assert.equal(refusSop('UPDATE', { ...s, description: 'Texte' }, s, { db, uid: 'fdc' }), null);
  assert.equal(refusSop('UPDATE', { ...s, ordre: 5 }, s, { db, uid: 'gouv' }), null);
});

test('demande : « faite » la met à vérifier, une autre personne la vérifie', () => {
  const db = base();
  const avant = { id: 'd', statut: 'en_cours', verification_requise: true, cree_par: 'patron', pole: 'etages', acceptee_par: 'hote', acceptee_at: 'A' };
  const ligne = { ...avant, statut: 'faite' };
  poserDemande('UPDATE', ligne, avant, { uid: 'hote', maintenant: 'M' });
  assert.deepEqual([ligne.statut, ligne.faite_par, ligne.verifiee_par, ligne.acceptee_at], ['a_verifier', 'hote', null, 'A']);
  assert.match(refusDemande('UPDATE', { ...ligne, statut: 'faite' }, ligne, { db, uid: 'hote' }).message, /^VERIFICATION_PAR_EXECUTANT/);
  assert.match(refusDemande('UPDATE', { ...ligne, statut: 'faite' }, ligne, { db, uid: 'fdc' }).message, /^VERIFICATION_RESERVEE/);
  assert.equal(refusDemande('UPDATE', { ...ligne, statut: 'faite' }, ligne, { db, uid: 'gouv' }), null, 'gouvernance des étages');
  const verifiee = { ...ligne, statut: 'faite' };
  poserDemande('UPDATE', verifiee, ligne, { uid: 'patron', maintenant: 'V' });
  assert.deepEqual([verifiee.statut, verifiee.faite_par, verifiee.verifiee_par], ['faite', 'hote', 'patron']);
  assert.match(refusDemande('UPDATE', { ...ligne, verification_requise: false }, ligne, { db, uid: 'patron' }).message, /^VERIFICATION_FIGEE/);
});

test('intervention : contrôle créé à « à contrôler », validé, intervention conforme', () => {
  const db = base();
  const { rpc, refusIntervention, apresIntervention } = creerRpcControles(outils);
  const iv = db.interventions[0];
  iv.statut = 'a_controler';
  apresIntervention(ctxDe(db, 'fdc'), iv, 'en_cours');
  assert.equal(db.controles.length, 1);
  const c = db.controles[0];
  assert.deepEqual([c.intervention_id, c.points.length, c.bloque[0], c.assignee], ['i1', 2, 'chambre_prete', null]);
  assert.match(refusIntervention(ctxDe(db, 'gouv'), iv, 'conforme').message, /^CONTROLE_BLOQUANT/);
  assert.throws(() => rpc.controle_valider(ctxDe(db, 'gouv'), { p_controle_id: c.id, p_decision: 'conforme' }), /POINTS_SANS_REPONSE/);
  c.points = c.points.map((p) => ({ ...p, resultat: 'conforme' }));
  assert.throws(() => rpc.controle_valider(ctxDe(db, 'fdc'), { p_controle_id: c.id, p_decision: 'conforme' }), /VALIDATION_RESERVEE/);
  const r = rpc.controle_valider(ctxDe(db, 'gouv'), { p_controle_id: c.id, p_decision: 'conforme', p_etat_attendu: 'a_faire' });
  assert.deepEqual([r.resultat, c.statut, iv.statut], ['applique', 'conforme', 'conforme']);
});

test('non conforme : reprise de l\'intervention ; dérogation : la direction seule', () => {
  const db = base();
  const { rpc, apresIntervention } = creerRpcControles(outils);
  const iv = db.interventions[0];
  iv.statut = 'a_controler';
  apresIntervention(ctxDe(db, 'fdc'), iv, 'en_cours');
  const c = db.controles[0];
  assert.throws(() => rpc.controle_valider(ctxDe(db, 'gouv'), { p_controle_id: c.id, p_decision: 'non_conforme' }), /NOTE_REQUISE/);
  rpc.controle_valider(ctxDe(db, 'gouv'), { p_controle_id: c.id, p_decision: 'non_conforme', p_commentaire: 'Cheveux au lavabo' });
  assert.deepEqual([c.statut, iv.statut, iv.reprises], ['non_conforme', 'a_faire', 1]);
  assert.equal(bloquantsChambre(db, 'c1'), 0, 'la reprise en créera un autre');
  const m = ctrl({ id: 'k2' });
  db.controles.push(m);
  assert.throws(() => rpc.controle_deroger(ctxDe(db, 'gouv'), { p_controle_id: 'k2', p_motif: 'Client VIP' }), /DIRECTION_RESERVEE/);
  assert.throws(() => rpc.controle_geste(ctxDe(db, 'gouv'), { p_controle_id: 'k2', p_action: 'annuler', p_motif: 'x' }), /DIRECTION_RESERVEE/);
  rpc.controle_deroger(ctxDe(db, 'patron'), { p_controle_id: 'k2', p_motif: 'Client VIP' });
  assert.equal(bloquantsChambre(db, 'c1'), 0);
  assert.ok(db.controles_journal.some((l) => l.action === 'derogation' && l.motif === 'Client VIP'));
});
