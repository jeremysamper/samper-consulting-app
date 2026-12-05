// Droits d'accès sur la base locale, avec de vrais jetons du serveur
// d'authentification local (lot P0-A). On teste les accès permis ET les
// accès qui doivent échouer, par l'API et par appel direct de fonctions.
// Un défaut existant est marqué « todo » avec sa référence P0-B : il reste
// visible dans le rapport, il n'est ni masqué ni corrigé ici.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { connecter, clientAnonyme, persona, psql, sqlTexte } from './outils.mjs';
import { PERSONAS } from '../scripts/generer-donnees.mjs';

const A = 'etab-alpha';
const B = 'etab-beta';
const c = {};

async function compter(client, table, filtre = {}) {
  let q = client.from(table).select('*', { count: 'exact', head: true });
  for (const [k, v] of Object.entries(filtre)) q = q.eq(k, v);
  const { count, error } = await q;
  return { n: count ?? 0, error };
}

before(async () => {
  for (const p of PERSONAS) c[p.cle] = await connecter(p.cle);
  c.anonyme = clientAnonyme();
});

test('chaque persona se connecte avec un vrai jeton local', () => {
  assert.equal(Object.keys(c).length, PERSONAS.length + 1);
});

test('cloisonnement des maisons en lecture', async () => {
  assert.ok((await compter(c.patron_alpha, 'shifts', { etablissement_id: A })).n > 0);
  assert.equal((await compter(c.patron_alpha, 'shifts', { etablissement_id: B })).n, 0, 'Alpha ne lit rien de Bêta');
  assert.equal((await compter(c.patron_beta, 'shifts', { etablissement_id: A })).n, 0, 'Bêta ne lit rien d\'Alpha');
  for (const multi of ['consultant', 'patron_multi']) {
    assert.ok((await compter(c[multi], 'shifts', { etablissement_id: A })).n > 0, `${multi} lit Alpha`);
    assert.ok((await compter(c[multi], 'shifts', { etablissement_id: B })).n > 0, `${multi} lit Bêta`);
  }
});

test('écriture dans l\'autre maison refusée', async () => {
  const { error } = await c.patron_alpha.from('shifts').insert({ id: 'essai-inter-maison', etablissement_id: B, user_id: persona('cuisinier_beta').id, date: '2026-12-31', debut: '09:00', fin: '12:00' });
  assert.ok(error, 'insertion refusée');
  assert.match(error.message, /row-level security/i);
});

test('un cuisinier ne lit pas le contrat d\'un collègue', async () => {
  const moi = persona('cuisinier_alpha').id;
  const collegue = persona('cuisiniere_b_alpha').id;
  const { data, error } = await c.cuisinier_alpha.from('contrats_travail').select('profile_id');
  assert.equal(error, null);
  assert.ok(data.length >= 1 && data.every((r) => r.profile_id === moi), 'seulement son propre contrat');
  assert.equal((await compter(c.cuisinier_alpha, 'contrats_travail', { profile_id: collegue })).n, 0);
  assert.ok((await compter(c.resp_cuisine_alpha, 'contrats_travail', { etablissement_id: A })).n > 1, 'la responsable lit ceux d\'Alpha');
  assert.equal((await compter(c.resp_cuisine_alpha, 'contrats_travail', { etablissement_id: B })).n, 0);
});

test('modification directe par l\'API sans permission : refusée', async () => {
  const { data: cible } = await c.patron_alpha.from('shifts').select('id, fin').eq('user_id', persona('serveur_alpha').id).limit(1).single();
  const { data, error } = await c.cuisinier_alpha.from('shifts').update({ fin: '23:59' }).eq('id', cible.id).select();
  assert.equal(error, null);
  assert.equal(data.length, 0, 'aucune ligne modifiée');
  const { data: apres } = await c.patron_alpha.from('shifts').select('fin').eq('id', cible.id).single();
  assert.equal(apres.fin, cible.fin);
  const ins = await c.cuisinier_alpha.from('contrats_travail').insert({ etablissement_id: A, profile_id: persona('cuisinier_alpha').id, debut: '2026-01-01' });
  assert.ok(ins.error, 'un cuisinier ne crée pas de contrat');
});

test('compte désactivé : connexion possible, opérations protégées refusées', async () => {
  const d = c.desactive_alpha;
  assert.equal((await compter(d, 'shifts', { etablissement_id: A })).n, 0);
  assert.equal((await compter(d, 'contrats_travail')).n, 0);
  const role = await d.rpc('current_user_role');
  assert.equal(role.data, '');
  const ins = await d.from('absences').insert({ etablissement_id: A, user_id: persona('desactive_alpha').id, date_debut: '2026-12-20', date_fin: '2026-12-21', statut: 'demande' });
  assert.ok(ins.error, 'demande d\'absence refusée');
});

test('compte sans établissement et compte sans profil : rien n\'est lisible ni écrivable', async () => {
  for (const cle of ['sans_etablissement', 'sans_profil']) {
    assert.equal((await compter(c[cle], 'shifts')).n, 0, `${cle} : shifts`);
    assert.equal((await compter(c[cle], 'contrats_travail')).n, 0, `${cle} : contrats`);
    assert.equal((await compter(c[cle], 'absences')).n, 0, `${cle} : absences`);
    const ins = await c[cle].from('absences').insert({ etablissement_id: A, user_id: persona(cle).id, date_debut: '2026-12-20', date_fin: '2026-12-21', statut: 'demande' });
    assert.ok(ins.error, `${cle} : demande d'absence refusée`);
  }
  assert.equal((await c.sans_profil.rpc('current_user_role')).data, '');
});

test('visiteur anonyme : aucune donnée de l\'équipe', async () => {
  for (const table of ['shifts', 'profiles', 'contrats_travail', 'absences']) {
    const { n } = await compter(c.anonyme, table);
    assert.equal(n, 0, table);
  }
});

test('appel direct de fonctions sans droit : refusé', async () => {
  const clore = await c.patron_alpha.rpc('clore_pointages_oublies');
  assert.ok(clore.error, 'clore_pointages_oublies réservée au rôle de service');
  assert.match(clore.error.message, /permission denied/i);

  // pointer_arrivee ne regarde pas la date : un shift non pointé d'un collègue,
  // quel que soit son jour, suffit. Le test ne dépend donc pas du jour où il tourne.
  const { data: shiftsCollegue } = await c.patron_alpha.from('shifts').select('id, user_id').eq('etablissement_id', A).is('pointage_debut', null).neq('user_id', persona('cuisinier_alpha').id).order('id').limit(1);
  assert.ok(shiftsCollegue.length === 1, 'un shift non pointé d\'un collègue existe dans les données générées');
  const pointer = await c.cuisinier_alpha.rpc('pointer_arrivee', { shift_id: shiftsCollegue[0].id });
  assert.ok(pointer.error, `pointer l'arrivée d'un collègue est refusé (${pointer.error?.message})`);
  const { data: inchange } = await c.patron_alpha.from('shifts').select('pointage_debut').eq('id', shiftsCollegue[0].id).single();
  assert.equal(inchange.pointage_debut, null, 'le shift du collègue reste non pointé');
});

// Corrigé par P0-B-03 (migrations 20261203_absences_motifs_expand et
// _contract, annexe B de l'audit Phase 0) : le planning garde l'information
// « absent », sans le motif, qui ne vit plus que dans absences_motifs (la
// personne concernée ou le droit absences_motifs). Détail : absences.test.mjs.
test('absences : le motif d\'une absence acceptée n\'est pas lisible par toute l\'équipe (P0-B-03)', async () => {
  const collegue = persona('cuisiniere_b_alpha').id;
  const { data, error } = await c.cuisinier_alpha.from('absences').select('id, user_id, motif, date_debut, date_fin').eq('user_id', collegue).eq('statut', 'acceptee');
  assert.ifError(error);
  assert.ok(data.length > 0, 'l\'absence acceptée d\'un collègue reste visible au planning (données générées)');
  assert.deepEqual([...new Set(data.map((a) => a.motif))], ['absence'], `motif visible par un collègue : ${JSON.stringify(data)}`);
  const motifs = await c.cuisinier_alpha.from('absences_motifs').select('absence_id, motif').eq('user_id', collegue);
  assert.equal((motifs.data || []).length, 0, `motif confidentiel lu par un collègue : ${JSON.stringify(motifs.data)}`);
});

// Corrigé par P0-B-02 (déclencheur trg_shifts_verif_affectation, annexe B de
// l'audit Phase 0) : la personne visée doit être active dans la maison de
// l'horaire. Détail : affectations.test.mjs.
test('affectations : un horaire ne peut pas viser une personne d\'une autre maison (P0-B-02)', async () => {
  const id = 'essai-p0b-shift-autre-maison';
  try {
    const { error } = await c.patron_alpha.from('shifts').insert({ id, etablissement_id: A, user_id: persona('cuisinier_beta').id, date: '2026-12-31', debut: '09:00', fin: '12:00' });
    assert.equal(error?.details, 'HORAIRE_HORS_ETABLISSEMENT', `insertion pour une personne de Bêta : ${JSON.stringify(error)}`);
    assert.equal(psql(`select count(*) from public.shifts where id = ${sqlTexte(id)};`), '0', 'rien en base');
  } finally {
    await c.patron_alpha.from('shifts').delete().eq('id', id);
  }
});
