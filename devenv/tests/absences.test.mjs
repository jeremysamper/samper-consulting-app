// Confidentialité des motifs d'absence (lot P0-B-03, 03.12.2026) : l'équipe
// sait qui est absent et quand, pas pourquoi. Le motif réel vit dans
// public.absences_motifs, lu par la personne concernée ou le droit
// « Voir les motifs des absences » (absences_motifs) ; absences.motif ne garde
// que la valeur neutre 'absence'.
//
// Migrations installées dans la base locale :
//   supabase/migrations/20261203_absences_motifs_expand.sql
//   supabase/migrations/20261203_absences_motifs_contract.sql
//
// Base locale seulement. Essais par l'API avec de vrais jetons locaux et par le
// vrai service Realtime local, sur des comptes et des absences d'essai marqués
// (MARQUE), retirés à la fin. Motifs synthétiques choisis différents de la
// valeur neutre (formation, vacances, conge) : leur présence inattendue se
// voit. Ce que le client reçoit est relu, pas ce qu'un écran afficherait. Les
// droits personnalisés se règlent sur des comptes d'essai ; le droit d'un rôle
// (table permissions) s'essaie dans une transaction annulée.
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { connecter, clientAnonyme, clientService, persona, psql, psqlEnFond, sqlTexte, testComportement as test, testSchema } from './outils.mjs';
import { MOT_DE_PASSE_LOCAL } from '../scripts/generer-donnees.mjs';
import { roles } from '../../src/modules/moduleConfig.js';

const A = 'etab-alpha';
const B = 'etab-beta';
const MARQUE = `essai-p0b03-${Date.now().toString(36)}`;
const L = sqlTexte;
const NEUTRE = 'absence';
const fichier = (nom) => new URL(`../../supabase/migrations/${nom}`, import.meta.url);
const EXPAND = fichier('20261203_absences_motifs_expand.sql');
const EXPAND_RETOUR = fichier('20261203_absences_motifs_expand.rollback.sql');
const CONTRACT = fichier('20261203_absences_motifs_contract.sql');
const CONTRACT_RETOUR = fichier('20261203_absences_motifs_contract.rollback.sql');
const c = {};
const u = {}; // comptes d'essai : { id, client }
const comptes = [];
let service;
let n = 0;
const nouvelId = (s) => `${MARQUE}-${s}-${(n += 1)}`;
const attendre = (ms) => new Promise((r) => setTimeout(r, ms));

async function compteEssai(libelle, role, etabs, perms = null) {
  const email = `${MARQUE}-${libelle}@essai.test`;
  const { data, error } = await service.auth.admin.createUser({ email, password: MOT_DE_PASSE_LOCAL, email_confirm: true });
  if (error) throw new Error(`compte d'essai ${libelle} : ${error.message}`);
  const uid = data.user.id;
  comptes.push(uid);
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
    values (${L(uid)}, ${L(email)}, 'Essai', ${L(libelle)}, ${L(role)}, array[${etabs.map(L).join(',')}]::text[], true);`);
  if (perms) droits(uid, perms);
  const client = clientAnonyme();
  const r = await client.auth.signInWithPassword({ email, password: MOT_DE_PASSE_LOCAL });
  if (r.error) throw new Error(`connexion du compte d'essai ${libelle} : ${r.error.message}`);
  return { id: uid, client };
}

const droits = (uid, perms) => psql(`insert into public.permissions_utilisateurs (user_id, perms) values (${L(uid)}, ${L(JSON.stringify(perms))}::jsonb)
  on conflict (user_id) do update set perms = excluded.perms;`);

// Absence posée par le rôle de service (le déclencheur s'applique : motif réel
// dans absences_motifs, valeur neutre dans absences).
function absence({ etab = A, userId, motif, statut = 'acceptee', debut = '2027-03-01', fin = '2027-03-02', s = 'abs' }) {
  const id = nouvelId(s);
  psql(`insert into public.absences (id, etablissement_id, user_id, motif, date_debut, date_fin, statut)
    values (${L(id)}, ${L(etab)}, ${L(userId)}, ${L(motif)}, ${L(debut)}, ${L(fin)}, ${L(statut)});`);
  return id;
}

const motifReel = (id) => psql(`select coalesce((select motif from public.absences_motifs where absence_id = ${L(id)}), '-');`);
const motifTable = (id) => psql(`select coalesce((select motif from public.absences where id = ${L(id)}), '-');`);

async function lire(client, table, colonne, id, colonnes = '*') {
  const { data, error } = await client.from(table).select(colonnes).eq(colonne, id);
  return { data: data || [], error };
}
const lireAbsence = (client, id, colonnes) => lire(client, 'absences', 'id', id, colonnes);
const lireMotif = (client, id) => lire(client, 'absences_motifs', 'absence_id', id);

before(async () => {
  service = clientService();
  for (const cle of ['consultant', 'patron_multi', 'patron_alpha', 'resp_cuisine_alpha', 'cuisinier_alpha', 'serveur_alpha', 'hote_alpha', 'desactive_alpha',
    'patron_beta', 'gouvernante_beta', 'receptionniste_beta']) c[cle] = await connecter(cle);
  c.anonyme = clientAnonyme();
  u.salarie = await compteEssai('salarie', 'cuisinier', [A]);
  u.collegue = await compteEssai('collegue', 'cuisinier', [A]);
  u.chef = await compteEssai('chef', 'resp_cuisine', [A], { 'manage:absences_motifs': true });
  u.patronSans = await compteEssai('patron-sans', 'patron', [A], { 'manage:absences_motifs': false });
  u.fdc = await compteEssai('fdc', 'femme_de_chambre', [B]);
});

after(async () => {
  for (const x of [...Object.values(c), ...Object.values(u).map((v) => v.client)]) await x.removeAllChannels?.();
  psql(`delete from public.absences where id like ${L(`${MARQUE}%`)} or user_id in (select id from public.profiles where email like ${L(`${MARQUE}%`)});
    delete from public.permissions_utilisateurs where user_id in (select id from public.profiles where email like ${L(`${MARQUE}%`)});
    delete from public.profiles where email like ${L(`${MARQUE}%`)};`);
  for (const uid of comptes) await service.auth.admin.deleteUser(uid);
  const restes = psql(`select (select count(*) from public.absences where id like ${L(`${MARQUE}%`)})
    + (select count(*) from public.absences_motifs where absence_id like ${L(`${MARQUE}%`)})
    + (select count(*) from public.profiles where email like ${L(`${MARQUE}%`)})
    + (select count(*) from auth.users where email like ${L(`${MARQUE}%`)});`);
  assert.equal(restes, '0', 'aucune absence, aucun motif ni aucun compte d\'essai ne reste');
});

// ── Lecture ───────────────────────────────────────────────────────────────────

test('absences : la personne concernée lit ses absences et leurs motifs, demande comprise', async () => {
  const acceptee = absence({ userId: u.salarie.id, motif: 'formation' });
  const demande = absence({ userId: u.salarie.id, motif: 'vacances', statut: 'demande', debut: '2027-04-01', fin: '2027-04-05' });
  for (const id of [acceptee, demande]) {
    const { data } = await lireAbsence(u.salarie.client, id);
    assert.equal(data.length, 1, 'sa ligne d\'absence');
    assert.equal(data[0].motif, NEUTRE, 'absences.motif ne porte que la valeur neutre');
  }
  assert.equal((await lireMotif(u.salarie.client, acceptee)).data[0]?.motif, 'formation');
  assert.equal((await lireMotif(u.salarie.client, demande)).data[0]?.motif, 'vacances');
});

test('absences : un collègue voit l\'absence acceptée et sa période, jamais le motif ; ni la demande', async () => {
  const acceptee = absence({ userId: u.salarie.id, motif: 'formation' });
  const demande = absence({ userId: u.salarie.id, motif: 'vacances', statut: 'demande', debut: '2027-04-01', fin: '2027-04-05' });
  for (const lecteur of [u.collegue.client, c.cuisinier_alpha, c.serveur_alpha, c.hote_alpha]) {
    const { data } = await lireAbsence(lecteur, acceptee);
    assert.equal(data.length, 1, 'l\'absence acceptée reste visible (planning)');
    assert.deepEqual([data[0].date_debut, data[0].date_fin, data[0].motif], ['2027-03-01', '2027-03-02', NEUTRE]);
    assert.equal((await lireMotif(lecteur, acceptee)).data.length, 0, 'aucun motif confidentiel');
    assert.equal((await lireAbsence(lecteur, demande)).data.length, 0, 'la demande d\'un autre reste invisible');
    assert.equal((await lireMotif(lecteur, demande)).data.length, 0);
  }
});

test('absences : le gestionnaire du planning sans le droit voit périodes et demandes, sans motif', async () => {
  const demande = absence({ userId: u.salarie.id, motif: 'vacances', statut: 'demande' });
  for (const lecteur of [c.resp_cuisine_alpha, u.patronSans.client]) {
    const { data } = await lireAbsence(lecteur, demande);
    assert.equal(data.length, 1, 'la demande à décider est visible');
    assert.equal(data[0].motif, NEUTRE);
    assert.equal((await lireMotif(lecteur, demande)).data.length, 0, 'motif réservé au droit absences_motifs');
  }
});

test('absences : patron et consultant habilités lisent le motif ; une autre maison non', async () => {
  const id = absence({ userId: u.salarie.id, motif: 'formation' });
  for (const lecteur of [c.patron_alpha, c.consultant, c.patron_multi]) {
    assert.equal((await lireMotif(lecteur, id)).data[0]?.motif, 'formation');
  }
  assert.equal((await lireAbsence(c.patron_beta, id)).data.length, 0, 'autre maison : pas l\'absence');
  assert.equal((await lireMotif(c.patron_beta, id)).data.length, 0, 'autre maison : pas le motif');
});

test('absences : droit personnalisé accordé, retiré, rendu ; droit d\'un rôle', async () => {
  const id = absence({ userId: u.salarie.id, motif: 'formation' });
  assert.equal((await lireMotif(u.chef.client, id)).data[0]?.motif, 'formation', 'chef de cuisine avec la case cochée');
  droits(u.chef.id, { 'manage:absences_motifs': false });
  assert.equal((await lireMotif(u.chef.client, id)).data.length, 0, 'case retirée : plus de motif');
  droits(u.chef.id, { 'manage:absences_motifs': true });
  assert.equal((await lireMotif(u.chef.client, id)).data.length, 1, 'case rendue');
  assert.equal((await lireMotif(u.patronSans.client, id)).data.length, 0, 'patron dont la case est décochée');
  // Droit du rôle (table permissions), dans une transaction annulée.
  const sortie = psql(`begin;
insert into public.permissions (role_key, perms) values ('hote', '{"manage:absences_motifs": true}'::jsonb)
  on conflict (role_key) do update set perms = public.permissions.perms || excluded.perms;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', ${L(persona('hote_alpha').id)}, 'role', 'authenticated')::text, true);
select 'role=' || count(*) from public.absences_motifs where absence_id = ${L(id)};
rollback;`);
  assert.match(sortie, /role=1/, 'la case du rôle hôte ouvre le motif');
  assert.equal((await lireMotif(c.hote_alpha, id)).data.length, 0, 'sans la case, l\'hôte ne lit rien');
});

test('absences : maisons de l\'hôtel (gouvernante, réception) et multisite', async () => {
  const id = absence({ etab: B, userId: u.fdc.id, motif: 'vacances' });
  for (const lecteur of [c.gouvernante_beta, c.receptionniste_beta]) {
    const { data } = await lireAbsence(lecteur, id);
    assert.equal(data[0]?.motif, NEUTRE, 'absence visible, motif neutre');
    assert.equal((await lireMotif(lecteur, id)).data.length, 0, 'motif non communiqué par défaut');
  }
  for (const lecteur of [c.patron_beta, c.patron_multi, c.consultant]) assert.equal((await lireMotif(lecteur, id)).data[0]?.motif, 'vacances');
  for (const lecteur of [c.patron_alpha, u.chef.client]) {
    assert.equal((await lireAbsence(lecteur, id)).data.length, 0, 'Alpha ne lit pas Bêta');
    assert.equal((await lireMotif(lecteur, id)).data.length, 0);
  }
});

test('absences : compte désactivé avec une session ouverte, anonyme', async () => {
  const id = absence({ userId: u.salarie.id, motif: 'formation' });
  const parti = await compteEssai('parti', 'cuisinier', [A]);
  const propre = absence({ userId: parti.id, motif: 'vacances' });
  assert.equal((await lireMotif(parti.client, propre)).data[0]?.motif, 'vacances', 'actif : il lit son motif');
  psql(`update public.profiles set actif = false where id = ${L(parti.id)};`);
  for (const [client, libelle] of [[parti.client, 'compte désactivé (session d\'avant)'], [c.desactive_alpha, 'persona désactivé'], [c.anonyme, 'anonyme']]) {
    for (const t of ['absences', 'absences_motifs']) {
      const { data } = await client.from(t).select('*');
      assert.equal((data || []).length, 0, `${libelle} : rien dans ${t}, pas même les siennes`);
    }
  }
  assert.equal(motifReel(propre), 'vacances', 'les données restent, seule la lecture est fermée');
  assert.equal((await lireMotif(c.desactive_alpha, id)).data.length, 0);
});

test('absences : anciennes lectures (select * et select motif) ne rendent jamais un motif réel', async () => {
  absence({ userId: u.salarie.id, motif: 'formation' });
  absence({ userId: u.salarie.id, motif: 'vacances', debut: '2027-05-01', fin: '2027-05-02' });
  for (const lecteur of [u.collegue.client, c.resp_cuisine_alpha, c.patron_alpha]) {
    const etoile = await lecteur.from('absences').select('*').eq('etablissement_id', A);
    assert.ifError(etoile.error);
    assert.ok(etoile.data.length > 0);
    assert.deepEqual([...new Set(etoile.data.map((r) => r.motif))], [NEUTRE], 'select(\'*\') : valeur neutre partout');
    const motif = await lecteur.from('absences').select('motif').eq('user_id', u.salarie.id);
    assert.deepEqual([...new Set((motif.data || []).map((r) => r.motif))], [NEUTRE]);
  }
  const siens = await u.collegue.client.from('absences_motifs').select('*');
  assert.equal(siens.data.filter((m) => m.user_id !== u.collegue.id).length, 0, 'absences_motifs : jamais le motif d\'un autre');
});

// ── Écriture ──────────────────────────────────────────────────────────────────

test('absences : créations légitimes (demande pour soi, saisie du planning), motif réel gardé', async () => {
  const d = await u.salarie.client.from('absences').insert({ id: nouvelId('demande'), etablissement_id: A, user_id: u.salarie.id, motif: 'vacances',
    date_debut: '2027-06-01', date_fin: '2027-06-03', statut: 'demande' }).select('id, statut, date_debut, date_fin').single();
  assert.ifError(d.error);
  assert.equal(motifReel(d.data.id), 'vacances', 'demande : motif saisi gardé');
  assert.equal(motifTable(d.data.id), NEUTRE);
  const p = await c.resp_cuisine_alpha.from('absences').insert({ id: nouvelId('saisie'), etablissement_id: A, user_id: u.salarie.id, motif: 'conge',
    date_debut: '2027-06-10', date_fin: '2027-06-10' }).select('id, statut').single();
  assert.ifError(p.error);
  assert.equal(motifReel(p.data.id), 'conge', 'saisie par le gestionnaire sans le droit : motif gardé');
  assert.equal((await lireMotif(c.resp_cuisine_alpha, p.data.id)).data.length, 0, 'il ne le relit pas');
  const autre = await u.salarie.client.from('absences').insert({ id: nouvelId('pour-autre'), etablissement_id: A, user_id: u.collegue.id, motif: 'conge',
    date_debut: '2027-06-10', date_fin: '2027-06-10', statut: 'demande' });
  assert.ok(autre.error, 'une demande pour un collègue reste refusée');
});

test('absences : ancien bundle, création avec insert().select() : ligne neutre rendue, motif réel gardé', async () => {
  const r = await c.patron_alpha.from('absences').insert({ id: nouvelId('ancien'), etablissement_id: A, user_id: u.salarie.id, motif: 'formation',
    date_debut: '2027-07-01', date_fin: '2027-07-01' }).select().single();
  assert.ifError(r.error);
  assert.equal(r.data.motif, NEUTRE, 'la ligne rendue porte la valeur neutre');
  assert.equal(motifReel(r.data.id), 'formation', 'le motif saisi est conservé dans absences_motifs');
});

test('absences : ancien bundle qui modifie dates ou statut et renvoie la valeur neutre : le motif réel ne bouge pas', async () => {
  const id = absence({ userId: u.salarie.id, motif: 'vacances', statut: 'demande' });
  const decider = await c.resp_cuisine_alpha.from('absences').update({ statut: 'acceptee', updated_at: new Date().toISOString() })
    .eq('id', id).eq('statut', 'demande').select();
  assert.ifError(decider.error);
  assert.equal(decider.data[0]?.motif, NEUTRE);
  assert.equal(motifReel(id), 'vacances', 'décision : motif réel intact');
  const ligneEntiere = { ...decider.data[0], date_fin: '2027-03-04' };
  delete ligneEntiere.created_at;
  const r = await c.resp_cuisine_alpha.from('absences').update(ligneEntiere).eq('id', id).select('id, date_fin, motif');
  assert.ifError(r.error);
  assert.equal(r.data[0]?.date_fin, '2027-03-04');
  assert.equal(motifReel(id), 'vacances', 'la ligne renvoyée avec motif = valeur neutre n\'écrase pas le motif réel');
});

test('absences : modifier le motif demande le droit ; correction administrative par la voie confidentielle', async () => {
  const id = absence({ userId: u.salarie.id, motif: 'formation' });
  const sans = await c.resp_cuisine_alpha.from('absences').update({ motif: 'vacances' }).eq('id', id).select('id');
  assert.equal(sans.error?.details, 'ABSENCE_MOTIF_RESERVE', `gestionnaire sans le droit : ${JSON.stringify(sans.error)}`);
  assert.equal(motifReel(id), 'formation');
  const collegue = await u.collegue.client.from('absences').update({ motif: 'vacances' }).eq('id', id).select('id');
  assert.equal((collegue.data || []).length, 0, 'un collègue ne modifie pas l\'absence d\'un autre');
  assert.equal(motifReel(id), 'formation');
  const avec = await c.patron_alpha.from('absences').update({ motif: 'vacances' }).eq('id', id).select('id, motif');
  assert.ifError(avec.error);
  assert.equal(avec.data[0]?.motif, NEUTRE, 'la colonne reste neutre');
  assert.equal(motifReel(id), 'vacances', 'motif réel modifié par le patron');
  // Voie confidentielle (RPC) : refus puis correction, valeur neutre comprise.
  for (const [client, libelle] of [[u.collegue.client, 'collègue'], [c.resp_cuisine_alpha, 'gestionnaire sans le droit'], [c.patron_beta, 'autre maison'],
    [c.desactive_alpha, 'compte désactivé'], [u.patronSans.client, 'patron sans la case']]) {
    const r = await client.rpc('absence_motif_corriger', { p_absence_id: id, p_motif: 'conge' });
    assert.equal(r.error?.details, 'ABSENCE_MOTIF_RESERVE', `${libelle} : ${JSON.stringify(r.error)}`);
  }
  const anon = await c.anonyme.rpc('absence_motif_corriger', { p_absence_id: id, p_motif: 'conge' });
  assert.ok(anon.error, 'anonyme refusé');
  assert.equal(motifReel(id), 'vacances', 'aucun refus n\'a rien changé');
  assert.ifError((await u.chef.client.rpc('absence_motif_corriger', { p_absence_id: id, p_motif: 'absence' })).error);
  assert.equal(motifReel(id), 'absence', 'correction vers « absence » par la voie confidentielle (chef habilité)');
  const inconnu = await c.patron_alpha.rpc('absence_motif_corriger', { p_absence_id: id, p_motif: 'maladie' });
  assert.equal(inconnu.error?.details, 'ABSENCE_MOTIF_INCONNU');
  assert.equal(motifTable(id), NEUTRE);
});

test('absences : la ligne confidentielle suit l\'absence (personne, maison, suppression)', async () => {
  const id = absence({ userId: u.salarie.id, motif: 'formation' });
  // Un gestionnaire du planning sans le droit ne s'attribue pas l'absence d'un
  // collègue pour lire son motif (revue de sécurité du 03.12.2026).
  const vol = await c.resp_cuisine_alpha.from('absences').update({ user_id: persona('resp_cuisine_alpha').id }).eq('id', id).select('id');
  assert.equal(vol.error?.details, 'ABSENCE_MOTIF_RESERVE', `réattribution sans le droit : ${JSON.stringify(vol)}`);
  assert.equal(psql(`select user_id || ':' || motif from public.absences_motifs where absence_id = ${L(id)};`), `${u.salarie.id}:formation`, 'rien n\'a bougé');
  const parChef = await u.chef.client.from('absences').update({ user_id: u.collegue.id }).eq('id', id).select('id');
  assert.ifError(parChef.error);
  assert.equal(parChef.data?.length, 1, 'réattribution par une personne habilitée');
  assert.equal(psql(`select user_id from public.absences_motifs where absence_id = ${L(id)};`), u.collegue.id);
  psql(`update public.absences set user_id = ${L(u.salarie.id)} where id = ${L(id)};`);
  assert.equal(psql(`select user_id from public.absences_motifs where absence_id = ${L(id)};`), u.salarie.id, 'retour par le rôle de service');
  psql(`update public.absences set user_id = ${L(u.collegue.id)} where id = ${L(id)};`);
  assert.equal(psql(`select user_id from public.absences_motifs where absence_id = ${L(id)};`), u.collegue.id);
  assert.equal((await lireMotif(u.collegue.client, id)).data[0]?.motif, 'formation', 'la nouvelle personne lit le motif');
  assert.equal((await lireMotif(u.salarie.client, id)).data.length, 0, 'l\'ancienne non');
  const r = await c.patron_alpha.from('absences').delete().eq('id', id).select('id');
  assert.equal(r.data?.length, 1);
  assert.equal(motifReel(id), '-', 'suppression : le motif part avec l\'absence');
  assert.throws(() => psql(`begin;
insert into public.absences_motifs (absence_id, etablissement_id, user_id, motif) values (${L(nouvelId('orphelin'))}, ${L(A)}, ${L(u.salarie.id)}, 'conge');
commit;`), /absences_motifs_absence_id_fkey/, 'un motif sans absence est refusé à la validation');
});

// ── Lecture et modification : droit planning et droit motifs ─────────────────
// Réserve de la revue de P0-B-03 (partie 1, section 2.2) : lire les motifs ne
// donne pas le droit de les corriger. Quatre comptes d'essai du même rôle
// (cuisinier, sans aucun des deux droits par défaut), cases posées sur la
// personne. Corriger le motif d'un collègue, par la fonction
// absence_motif_corriger (SECURITY DEFINER) comme par une écriture sur
// absences, et réattribuer une absence à une autre personne ou à une autre
// maison exigent le droit de gérer le planning ET le droit sur les motifs.

const MATRICE = [
  { cle: 'ni-planning-ni-motifs', planning: false, motifs: false },
  { cle: 'planning-seul', planning: true, motifs: false },
  { cle: 'motifs-seuls', planning: false, motifs: true },
  { cle: 'planning-et-motifs', planning: true, motifs: true },
];

test('lecture et modification : matrice droit planning et droit motifs ; corriger le motif d\'un collègue ou réattribuer exige les deux', async () => {
  const collegue = await compteEssai('matrice-collegue', 'cuisinier', [A, B]);
  const autre = await compteEssai('matrice-autre', 'cuisinier', [A, B]);
  const constats = [];
  for (const m of MATRICE) {
    const x = await compteEssai(`matrice-${m.cle}`, 'cuisinier', [A, B], { 'manage:planning': m.planning, 'manage:absences_motifs': m.motifs });
    const peut = m.planning && m.motifs;
    const etat = (id) => psql(`select a.user_id || ':' || a.etablissement_id || ':' || m.user_id || ':' || m.etablissement_id || ':' || m.motif
      from public.absences a join public.absences_motifs m on m.absence_id = a.id where a.id = ${L(id)};`);
    const attendu = (id, userId, etab, motif) => `${userId}:${etab}:${userId}:${etab}:${motif}`;

    // 1. Lecture confidentielle.
    const lu = absence({ userId: collegue.id, motif: 'formation', s: `m-lu-${m.cle}` });
    const lecture = await lireMotif(x.client, lu);
    assert.ifError(lecture.error);
    assert.deepEqual(lecture.data.map((r) => r.motif), m.motifs ? ['formation'] : [], `${m.cle} : lecture du motif d'un collègue`);
    const neutre = await lireAbsence(x.client, lu, 'id, motif');
    assert.deepEqual(neutre.data.map((r) => r.motif), [NEUTRE], `${m.cle} : absences ne rend que la valeur neutre`);

    // 2. Correction par la fonction SECURITY DEFINER.
    const viaFonction = absence({ userId: collegue.id, motif: 'formation', s: `m-rpc-${m.cle}` });
    const rpc = await x.client.rpc('absence_motif_corriger', { p_absence_id: viaFonction, p_motif: 'vacances' });
    constats.push(`${m.cle} : fonction ${rpc.error ? `refus ${rpc.error.code} ${rpc.error.details}` : 'acceptée'}`);
    if (peut) assert.ifError(rpc.error);
    else assert.equal(rpc.error?.details, 'ABSENCE_MOTIF_RESERVE', `${m.cle} : absence_motif_corriger doit refuser : ${JSON.stringify(rpc.error)}, état après l'appel ${etat(viaFonction)}`);
    assert.equal(etat(viaFonction), attendu(viaFonction, collegue.id, A, peut ? 'vacances' : 'formation'), `${m.cle} : motif après la fonction`);

    // 3. Correction par une écriture sur absences.
    const viaTable = absence({ userId: collegue.id, motif: 'formation', s: `m-maj-${m.cle}` });
    const maj = await x.client.from('absences').update({ motif: 'conge' }).eq('id', viaTable).select('id');
    constats.push(`${m.cle} : écriture du motif ${maj.error ? `refus ${maj.error.code} ${maj.error.details}` : `${(maj.data || []).length} ligne(s)`}`);
    if (peut) assert.equal(maj.data?.length, 1, `${m.cle} : ${JSON.stringify(maj.error)}`);
    else if (m.planning) assert.equal(maj.error?.details, 'ABSENCE_MOTIF_RESERVE', `${m.cle} : ${JSON.stringify(maj)}`);
    else assert.deepEqual([maj.error, maj.data], [null, []], `${m.cle} : sans le droit planning, aucune ligne modifiable`);
    assert.equal(etat(viaTable), attendu(viaTable, collegue.id, A, peut ? 'conge' : 'formation'), `${m.cle} : motif après l'écriture`);

    // 4. Réattribution à une autre personne de la maison.
    const personne = absence({ userId: collegue.id, motif: 'formation', s: `m-pers-${m.cle}` });
    const rp = await x.client.from('absences').update({ user_id: autre.id }).eq('id', personne).select('id');
    constats.push(`${m.cle} : autre personne ${rp.error ? `refus ${rp.error.code} ${rp.error.details}` : `${(rp.data || []).length} ligne(s)`}`);
    if (peut) assert.equal(rp.data?.length, 1, `${m.cle} : ${JSON.stringify(rp.error)}`);
    else if (m.planning) assert.equal(rp.error?.details, 'ABSENCE_MOTIF_RESERVE', `${m.cle} : ${JSON.stringify(rp)}`);
    else assert.deepEqual([rp.error, rp.data], [null, []], `${m.cle} : réattribution de personne`);
    assert.equal(etat(personne), attendu(personne, peut ? autre.id : collegue.id, A, 'formation'), `${m.cle} : personne après réattribution`);

    // 5. Réattribution à une autre maison de la même personne.
    const maison = absence({ userId: collegue.id, motif: 'formation', s: `m-mais-${m.cle}` });
    const rm = await x.client.from('absences').update({ etablissement_id: B }).eq('id', maison).select('id');
    constats.push(`${m.cle} : autre maison ${rm.error ? `refus ${rm.error.code} ${rm.error.details}` : `${(rm.data || []).length} ligne(s)`}`);
    if (peut) assert.equal(rm.data?.length, 1, `${m.cle} : ${JSON.stringify(rm.error)}`);
    else if (m.planning) assert.equal(rm.error?.details, 'ABSENCE_MOTIF_RESERVE', `${m.cle} : ${JSON.stringify(rm)}`);
    else assert.deepEqual([rm.error, rm.data], [null, []], `${m.cle} : réattribution de maison`);
    assert.equal(etat(maison), attendu(maison, collegue.id, peut ? B : A, 'formation'), `${m.cle} : maison après réattribution`);
  }
  console.log(`matrice lecture et modification :\n  ${constats.join('\n  ')}`);
});

// ── Rôles par défaut (revue de P0-B-04, partie 2, section 2) ─────────────────
// La matrice précédente ne posait que des cases sur des cuisiniers : elle ne
// voyait pas les rôles par défaut. Dix profils de la revue, cases par défaut
// sauf mention : la correction par absence_motif_corriger et la même correction
// par une écriture sur absences doivent avoir le même sort.

const PROFILS = [
  { cle: 'patron', role: 'patron', etabs: [A, B], peut: true },
  { cle: 'consultant', role: 'consultant', etabs: [A, B], peut: true },
  { cle: 'resp-cuisine', role: 'resp_cuisine', etabs: [A, B], peut: false },
  { cle: 'resp-cuisine-motifs', role: 'resp_cuisine', etabs: [A, B], perms: { 'manage:absences_motifs': true }, peut: true },
  { cle: 'gouvernante', role: 'gouvernante', etabs: [A, B], peut: false },
  { cle: 'gouvernante-motifs', role: 'gouvernante', etabs: [A, B], perms: { 'manage:absences_motifs': true }, peut: true },
  { cle: 'gouvernante-sans-planning', role: 'gouvernante', etabs: [A, B], perms: { 'manage:planning': false, 'manage:absences_motifs': true }, peut: false },
  { cle: 'cuisinier-motifs', role: 'cuisinier', etabs: [A, B], perms: { 'manage:absences_motifs': true }, peut: false },
  { cle: 'desactive', role: 'patron', etabs: [A, B], desactiver: true, peut: false },
  { cle: 'hors-maison', role: 'patron', etabs: [B], peut: false },
];

test('rôles par défaut : dix profils, la correction du motif d\'un collègue a le même sort par absence_motif_corriger et par une écriture sur absences (revue de P0-B-04)', async () => {
  const collegue = await compteEssai('profils-collegue', 'cuisinier', [A, B]);
  const constats = [];
  for (const p of PROFILS) {
    const x = await compteEssai(`profils-${p.cle}`, p.role, p.etabs, p.perms || null);
    // Jeton obtenu avant la désactivation : il reste valable, la base refuse.
    if (p.desactiver) psql(`update public.profiles set actif = false where id = ${L(x.id)};`);

    const viaFonction = absence({ userId: collegue.id, motif: 'formation', s: `p-rpc-${p.cle}` });
    const rpc = await x.client.rpc('absence_motif_corriger', { p_absence_id: viaFonction, p_motif: 'vacances' });
    const viaTable = absence({ userId: collegue.id, motif: 'formation', s: `p-maj-${p.cle}` });
    const maj = await x.client.from('absences').update({ motif: 'conge' }).eq('id', viaTable).select('id');
    const rpcOk = !rpc.error;
    const tableOk = !maj.error && maj.data?.length === 1;
    constats.push(`${p.cle} : fonction ${rpcOk ? 'acceptée' : `refus ${rpc.error.code} ${rpc.error.details}`}, table ${tableOk ? 'acceptée' : maj.error ? `refus ${maj.error.code} ${maj.error.details}` : '0 ligne'}`);
    assert.equal(rpcOk, p.peut, `${p.cle} : absence_motif_corriger ${JSON.stringify(rpc.error)}`);
    assert.equal(tableOk, p.peut, `${p.cle} : écriture sur absences ${JSON.stringify(maj)}`);
    if (!p.peut) assert.equal(rpc.error?.details, 'ABSENCE_MOTIF_RESERVE', `${p.cle} : refus de la fonction`);
    assert.equal(motifReel(viaFonction), p.peut ? 'vacances' : 'formation', `${p.cle} : motif après la fonction`);
    assert.equal(motifReel(viaTable), p.peut ? 'conge' : 'formation', `${p.cle} : motif après l'écriture`);
  }
  console.log(`rôles par défaut :\n  ${constats.join('\n  ')}`);
});

// Contrôle contre une divergence future : pour chaque rôle de l'application,
// avec le seul droit motifs posé sur la personne et les cases du rôle retirées
// (les rôles par défaut décident), la policy absences_update et la fonction
// absence_motif_corriger doivent donner le même résultat. Essai en transaction
// annulée, sur la base locale seulement.
test('rôles par défaut : pour chaque rôle de l\'application, la policy absences_update et absence_motif_corriger donnent le même droit planning (revue de P0-B-04)', () => {
  const liste = Object.keys(roles);
  const sortie = psql(`begin;
do $roles$
declare r text; uid uuid; abs_id text; n int; d text; f text; resultat text := '';
begin
  insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
  values ('essai-p0b20-roles-collegue', 'essai-p0b20-roles-collegue@essai.test', 'Essai', 'collegue', 'cuisinier', array[${L(A)}], true);
  foreach r in array array[${liste.map(L).join(', ')}]::text[] loop
    uid := gen_random_uuid();
    abs_id := 'essai-p0b20-roles-' || r;
    d := 'non'; f := 'non';
    begin
      delete from public.permissions where role_key = r;
      insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
      values (uid::text, 'essai-p0b20-roles-' || r || '@essai.test', 'Essai', r, r, array[${L(A)}], true);
      insert into public.permissions_utilisateurs (user_id, perms) values (uid::text, '{"manage:absences_motifs": true}');
      insert into public.absences (id, etablissement_id, user_id, motif, date_debut, date_fin, statut)
      values (abs_id, ${L(A)}, 'essai-p0b20-roles-collegue', 'formation', '2027-04-01', '2027-04-02', 'acceptee');
      perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
      perform set_config('request.jwt.claim.sub', uid::text, true);
      set local role authenticated;
      begin
        update public.absences set motif = 'conge' where id = abs_id;
        get diagnostics n = row_count;
        if n = 1 then d := 'oui'; end if;
      exception when others then d := 'non';
      end;
      begin
        perform public.absence_motif_corriger(abs_id, 'vacances');
        f := 'oui';
      exception when others then f := 'non';
      end;
      reset role;
      raise exception using errcode = 'ZZ001', message = 'essai annulé';
    exception when sqlstate 'ZZ001' then null;
    end;
    resultat := resultat || r || ':' || d || ':' || f || ' ';
  end loop;
  perform set_config('essai.roles', resultat, false);
end $roles$;
select current_setting('essai.roles');
rollback;`);
  const lignes = sortie.split(/\r?\n/).find((l) => /:(oui|non):/.test(l))?.trim().split(' ') || [];
  assert.equal(lignes.length, liste.length, `un résultat par rôle : ${sortie}`);
  const ecarts = lignes.filter((l) => { const [, d, f] = l.split(':'); return d !== f; });
  console.log(`rôles par défaut, policy et fonction : ${lignes.join(' ')}`);
  assert.deepEqual(ecarts, [], 'rôles dont la policy et la fonction divergent (rôle:policy:fonction)');
  assert.ok(lignes.includes('gouvernante:oui:oui'), 'la gouvernante habilitée aux motifs corrige par les deux voies');
  assert.ok(lignes.includes('cuisinier:non:non'), 'le cuisinier habilité aux seuls motifs ne corrige par aucune voie');
});

// ── Cohérence des identités (revue de P0-B-03, partie 1, section 2.4) ─────────

const ECARTS_IDENTITE = `select count(*) from public.absences a full join public.absences_motifs m on m.absence_id = a.id
  where a.id is null or m.absence_id is null or a.etablissement_id is distinct from m.etablissement_id or a.user_id is distinct from m.user_id`;

test('identités : l\'identifiant d\'une absence change, sa ligne confidentielle le suit ; personne extérieure refusée', async () => {
  const id = absence({ userId: u.salarie.id, motif: 'formation', s: 'ident' });
  const nouvel = nouvelId('ident-renomme');
  const r = await c.patron_alpha.from('absences').update({ id: nouvel }).eq('id', id).select('id');
  assert.ifError(r.error);
  assert.equal(r.data?.length, 1);
  assert.equal(psql(`select count(*) from public.absences_motifs where absence_id = ${L(id)};`), '0', 'plus de ligne sous l\'ancien identifiant');
  assert.equal(psql(`select user_id || ':' || etablissement_id || ':' || motif from public.absences_motifs where absence_id = ${L(nouvel)};`), `${u.salarie.id}:${A}:formation`);
  // Personne d'une autre maison : refusée à la création comme à la réattribution.
  const exterieur = await c.patron_alpha.from('absences').update({ user_id: persona('patron_beta').id }).eq('id', nouvel).select('id');
  assert.equal(exterieur.error?.code, '42501', `réattribution à une personne d'une autre maison : ${JSON.stringify(exterieur)}`);
  assert.equal(psql(`select user_id from public.absences_motifs where absence_id = ${L(nouvel)};`), u.salarie.id);
  const creation = await c.patron_alpha.from('absences').insert({ id: nouvelId('ident-ext'), etablissement_id: A, user_id: u.fdc.id, motif: 'conge', date_debut: '2027-04-01', date_fin: '2027-04-01', statut: 'acceptee' }).select('id');
  assert.equal(creation.error?.code, '42501', `création pour une personne d'une autre maison : ${JSON.stringify(creation)}`);
});

test('identités : deux créations concurrentes du même identifiant, la première gagne et garde son motif', async () => {
  const id = nouvelId('concurrence');
  const premiere = psqlEnFond(`begin;
insert into public.absences (id, etablissement_id, user_id, motif, date_debut, date_fin, statut) values (${L(id)}, ${L(A)}, ${L(u.salarie.id)}, 'formation', '2027-05-03', '2027-05-03', 'acceptee');
select pg_sleep(1.5);
commit;`);
  await attendre(400);
  assert.throws(() => psql(`insert into public.absences (id, etablissement_id, user_id, motif, date_debut, date_fin, statut) values (${L(id)}, ${L(A)}, ${L(u.collegue.id)}, 'vacances', '2027-05-04', '2027-05-04', 'acceptee');`),
    /absences_pkey|duplicate key/, 'la seconde création du même identifiant échoue');
  await premiere;
  assert.equal(psql(`select a.user_id || ':' || m.user_id || ':' || m.motif from public.absences a join public.absences_motifs m on m.absence_id = a.id where a.id = ${L(id)};`),
    `${u.salarie.id}:${u.salarie.id}:formation`, 'la ligne confidentielle reste celle de la première création');
});

test('identités : chaque absence a exactement sa ligne confidentielle, même personne et même maison', () => {
  assert.equal(psql(`${ECARTS_IDENTITE};`), '0');
});

// ── Temps réel ────────────────────────────────────────────────────────────────

async function abonner(client, table, recus, nom) {
  const { data } = await client.auth.getSession();
  if (data.session) client.realtime.setAuth(data.session.access_token);
  return new Promise((resolve, reject) => {
    const minuterie = setTimeout(() => reject(new Error(`abonnement ${nom} sans réponse`)), 15000);
    const canal = client.channel(`${MARQUE}-${nom}`)
      .on('postgres_changes', { event: '*', schema: 'public', table }, (p) => recus.push({ type: p.eventType, new: p.new, old: p.old }))
      .subscribe((etat, err) => {
        if (etat === 'SUBSCRIBED') { clearTimeout(minuterie); resolve(canal); }
        if (etat === 'CHANNEL_ERROR' || etat === 'TIMED_OUT') { clearTimeout(minuterie); reject(new Error(`${nom} : ${etat} ${err?.message || ''}`)); }
      });
  });
}

const recu = (liste, type, idLigne) => liste.some((e) => e.type === type && (e.new?.id ?? e.old?.id) === idLigne);

async function attendreQue(condition, libelle, delaiMs = 15000) {
  const fin = Date.now() + delaiMs;
  while (!condition()) {
    if (Date.now() > fin) throw new Error(`temps réel : ${libelle}, événements attendus non reçus en ${delaiMs} ms`);
    await attendre(100);
  }
}

// Absence témoin posée puis retirée : sa suppression arrive à tout abonné de la
// table (le temps réel n'applique pas la RLS aux suppressions), ce qui prouve
// que chaque abonnement de la liste est actif. Après une remise à zéro de la
// base, le service démarre à la première connexion et un abonnement peut
// mettre plus de 15 s à s'ouvrir : un nouveau témoin part toutes les 3 s, 60 s
// au plus. Ce n'est pas une relance du test : aucun événement compté n'est
// attendu avant que chaque abonnement ait reçu un témoin.
async function temoin(listes, delaiMs = 60000) {
  const fin = Date.now() + delaiMs;
  const poses = [];
  const actifs = () => listes.every((l) => poses.some((t) => recu(l, 'DELETE', t)));
  while (Date.now() < fin) {
    const t = absence({ userId: u.salarie.id, motif: 'conge', s: 'temoin' });
    psql(`delete from public.absences where id = ${L(t)};`);
    poses.push(t);
    const finEssai = Math.min(fin, Date.now() + 3000);
    while (Date.now() < finEssai) {
      if (actifs()) return poses;
      await attendre(100);
    }
  }
  throw new Error(`temps réel : suppression témoin (abonnement actif) non reçue en ${delaiMs} ms, ${poses.length} témoin(s) posé(s)`);
}

test('temps réel : INSERT, UPDATE et DELETE d\'absences ne portent jamais le motif ; absences_motifs n\'est pas publiée', async () => {
  assert.equal(psql(`select count(*) from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'absences_motifs';`), '0', 'absences_motifs hors publication');
  assert.equal(psql(`select relreplident from pg_class where oid = 'public.absences'::regclass;`), 'd', 'anciennes valeurs : la clé seule');
  const recus = { collegue: [], patron: [], motifs: [], chef: [], desactive: [], beta: [] };
  await abonner(u.collegue.client, 'absences', recus.collegue, 'collegue');
  await abonner(c.patron_alpha, 'absences', recus.patron, 'patron');
  await abonner(u.chef.client, 'absences_motifs', recus.motifs, 'chef-motifs');
  await abonner(c.desactive_alpha, 'absences', recus.desactive, 'desactive');
  await abonner(c.patron_beta, 'absences', recus.beta, 'beta');
  // Aucun délai fixe (P0-B-04-PRE) : un abonnement n'est tenu pour actif
  // qu'une fois reçue la suppression d'une absence témoin, et chaque étape
  // attend les événements qu'elle produit. Un événement attendu qui n'arrive
  // pas fait échouer le test au bout de 15 s.
  const temoins = [await temoin([recus.collegue, recus.patron, recus.desactive, recus.beta])];
  const id = absence({ userId: u.salarie.id, motif: 'formation', s: 'temps-reel' });
  const demande = absence({ userId: u.salarie.id, motif: 'vacances', statut: 'demande', s: 'temps-reel-demande' });
  await attendreQue(() => recu(recus.collegue, 'INSERT', id) && recu(recus.patron, 'INSERT', id) && recu(recus.patron, 'INSERT', demande), 'création de l\'absence et de la demande');
  psql(`update public.absences set date_fin = '2027-03-05' where id = ${L(id)};`);
  await attendreQue(() => recu(recus.collegue, 'UPDATE', id) && recu(recus.patron, 'UPDATE', id), 'changement de dates');
  // Réabonnement après un changement de droit : la case ne change rien à ce que
  // le temps réel envoie (la valeur neutre pour tous).
  droits(u.chef.id, { 'manage:absences_motifs': false });
  try {
    await abonner(u.chef.client, 'absences', recus.chef, 'chef-reabonne');
    temoins.push(await temoin([recus.chef]));
    psql(`update public.absences set statut = 'acceptee' where id = ${L(demande)};`);
    await attendreQue(() => recu(recus.collegue, 'UPDATE', demande) && recu(recus.patron, 'UPDATE', demande) && recu(recus.chef, 'UPDATE', demande), 'demande acceptée');
    psql(`delete from public.absences where id in (${L(id)}, ${L(demande)});`);
    await attendreQue(() => [recus.collegue, recus.patron, recus.chef, recus.desactive, recus.beta].every((l) => recu(l, 'DELETE', id) && recu(l, 'DELETE', demande)), 'suppressions');
  } finally {
    droits(u.chef.id, { 'manage:absences_motifs': true });
  }
  // Les autres fichiers de test tournent en même temps et écrivent aussi des
  // absences : les comptes ne portent que sur les deux absences de ce test
  // (les témoins exclus). Le contrôle des motifs et des clés, lui, porte sur
  // tous les événements.
  assert.ok(temoins.every(Boolean));
  const nos = (liste) => liste.filter((e) => [id, demande].includes(e.new?.id ?? e.old?.id));
  const types = (liste) => nos(liste).map((e) => e.type);
  const compte = (liste, t) => types(liste).filter((x) => x === t).length;

  const tout = [...recus.collegue, ...recus.patron, ...recus.chef];
  const motifs = tout.flatMap((e) => [e.new?.motif, e.old?.motif]).filter((m) => m !== undefined);
  assert.deepEqual([...new Set(motifs)], [NEUTRE], `aucun motif réel dans les événements : ${JSON.stringify(tout)}`);
  // Collègue : l'absence acceptée (création, dates), la demande devenue
  // acceptée (UPDATE), puis les deux suppressions ; jamais la création de la
  // demande d'un autre.
  assert.deepEqual([compte(recus.collegue, 'INSERT'), compte(recus.collegue, 'UPDATE'), compte(recus.collegue, 'DELETE')], [1, 2, 2], `collègue : ${JSON.stringify(types(recus.collegue))}`);
  assert.ok(nos(recus.collegue).every((e) => e.type !== 'INSERT' || e.new.id === id), 'la création de la demande d\'un autre n\'arrive pas au collègue');
  assert.ok(recus.patron.some((e) => e.type === 'INSERT' && e.new.id === demande), 'le gestionnaire reçoit la demande, motif neutre');
  for (const e of [...recus.collegue, ...recus.patron, ...recus.chef].filter((x) => x.type === 'DELETE')) assert.deepEqual(Object.keys(e.old), ['id'], 'suppression : la clé seule');
  assert.equal(recus.motifs.length, 0, 'aucun événement de absences_motifs');
  // Le temps réel n'applique pas la RLS aux suppressions : tout abonné de la
  // table reçoit la clé de la ligne supprimée, rien d'autre (anciennes valeurs
  // en replica identity par défaut). Compte désactivé avec un jeton encore
  // valide (P0-B-20) et autre maison : ni création ni modification. Le compte
  // désactivé ne reçoit aucune création ni modification, quelle qu'en soit la
  // source ; l'autre maison peut recevoir celles de ses propres absences.
  assert.ok(recus.desactive.every((e) => e.type === 'DELETE' && Object.keys(e.old).join() === 'id'), `compte désactivé : ${JSON.stringify(recus.desactive)}`);
  assert.deepEqual([compte(recus.beta, 'INSERT'), compte(recus.beta, 'UPDATE')], [0, 0], `autre maison : ${JSON.stringify(nos(recus.beta))}`);
  for (const e of recus.beta.filter((x) => x.type === 'DELETE')) assert.deepEqual(Object.keys(e.old), ['id'], 'autre maison : suppression, la clé seule');
  assert.ok(recus.beta.every((e) => e.type === 'DELETE' || e.new?.etablissement_id === B), 'autre maison : rien d\'Alpha hors suppression');
});

// ── Architecture A écartée ────────────────────────────────────────────────────

testSchema('architecture A (privilèges de colonnes) écartée : un ancien bundle échoue en 42501 sur select(\'*\') et insert().select()', async () => {
  // Table d'essai, jamais absences : les autres fichiers de test la lisent en
  // même temps. Même forme, la colonne motif retirée des privilèges de lecture.
  const T = `essai_p0b03_a_${Date.now().toString(36)}`;
  psql(`create table public.${T} (id text primary key default gen_random_uuid()::text, etablissement_id text not null, user_id text not null,
    motif text not null default 'conge', date_debut date not null default current_date);
alter table public.${T} enable row level security;
create policy ${T}_sel on public.${T} for select to authenticated using (public.user_can_access_etab(etablissement_id));
create policy ${T}_ins on public.${T} for insert to authenticated with check (public.user_can_access_etab(etablissement_id));
revoke all on public.${T} from public, anon, authenticated;
grant select (id, etablissement_id, user_id, date_debut) on public.${T} to authenticated;
grant insert on public.${T} to authenticated;
insert into public.${T} (etablissement_id, user_id, motif) values (${L(A)}, ${L(u.salarie.id)}, 'formation');
notify pgrst, 'reload schema';`);
  try {
    let pret = false;
    for (let i = 0; i < 40 && !pret; i += 1) {
      const r = await u.collegue.client.from(T).select('id').limit(1);
      pret = !r.error;
      if (!pret) await attendre(300);
    }
    assert.ok(pret, 'table d\'essai visible de l\'API');
    const etoile = await u.collegue.client.from(T).select('*');
    assert.equal(etoile.error?.code, '42501', `select('*') d'un ancien bundle : ${JSON.stringify(etoile.error)}`);
    const insertion = await u.collegue.client.from(T).insert({ etablissement_id: A, user_id: u.collegue.id, motif: 'conge' }).select();
    assert.equal(insertion.error?.code, '42501', `insert().select() d'un ancien bundle : ${JSON.stringify(insertion.error)}`);
    const colonnes = await u.collegue.client.from(T).select('id, user_id, date_debut');
    assert.ifError(colonnes.error);
    assert.equal(colonnes.data.length, 1, 'seule une liste de colonnes explicite passerait : il faudrait un nouveau front partout avant le Contract');
  } finally {
    psql(`drop table if exists public.${T}; notify pgrst, 'reload schema';`);
  }
});

// ── Privilèges et fonctions ───────────────────────────────────────────────────

test('privilèges : absences_motifs en lecture seule pour authenticated, rien pour anon ; fonctions sûres', () => {
  const r = psql(`select string_agg(x, ',' order by x) from (
    select 'anon:' || p || '=' || has_table_privilege('anon', 'public.absences_motifs', p) as x from unnest(array['select','insert','update','delete']) p
    union all select 'auth:' || p || '=' || has_table_privilege('authenticated', 'public.absences_motifs', p) from unnest(array['select','insert','update','delete']) p
    union all select 'rls=' || relrowsecurity from pg_class where oid = 'public.absences_motifs'::regclass
    union all select 'ecrire_auth=' || has_function_privilege('authenticated', 'public.absences_motif_ecrire()', 'execute')
    union all select 'corriger_auth=' || has_function_privilege('authenticated', 'public.absence_motif_corriger(text,text)', 'execute')
    union all select 'corriger_anon=' || has_function_privilege('anon', 'public.absence_motif_corriger(text,text)', 'execute')
    union all select 'definer=' || string_agg(proname || ':' || prosecdef || ':' || coalesce(array_to_string(proconfig, ';'), ''), '|' order by proname)
      from pg_proc where pronamespace = 'public'::regnamespace and proname in ('absences_motif_ecrire', 'absence_motif_corriger', 'absences_motif_neutre')
    union all select 'vues=' || count(*) from pg_views where schemaname = 'public' and definition ilike '%absences_motifs%'
    union all select 'policies=' || count(*) from pg_policies where tablename = 'absences_motifs'
  ) t;`);
  assert.equal(r, [
    'anon:delete=false', 'anon:insert=false', 'anon:select=false', 'anon:update=false',
    'auth:delete=false', 'auth:insert=false', 'auth:select=true', 'auth:update=false',
    'corriger_anon=false', 'corriger_auth=true',
    'definer=absence_motif_corriger:true:search_path=""|absences_motif_ecrire:true:search_path=""|absences_motif_neutre:false:search_path=""',
    'ecrire_auth=false', 'policies=1', 'rls=true', 'vues=0',
  ].sort().join(','));
  assert.equal(psql(`select public.absences_motif_neutre();`), NEUTRE, 'Contract installé : valeur neutre');
});

test('rôle de service : lit et écrit tout, le déclencheur garde la règle (motif réel recopié, valeur neutre posée)', async () => {
  const r = await service.from('absences').insert({ id: nouvelId('service'), etablissement_id: A, user_id: u.salarie.id, motif: 'formation', date_debut: '2027-08-01', date_fin: '2027-08-01' }).select().single();
  assert.ifError(r.error);
  assert.equal(r.data.motif, NEUTRE);
  const m = await service.from('absences_motifs').select('motif').eq('absence_id', r.data.id).single();
  assert.equal(m.data?.motif, 'formation');
});

// ── Migration ─────────────────────────────────────────────────────────────────

testSchema('migration : défaut d\'avant reproduit, Expand seul, Contract, rejeux, retours arrière ; données préservées', () => {
  // Chaque fichier se joue comme dans sa propre transaction : les contrôles
  // différés (clé étrangère de absences_motifs) partent à la frontière, comme à
  // la validation.
  const FRONTIERE = 'set constraints all immediate;\nset constraints all deferred;';
  const sansTransaction = (f) => `${fs.readFileSync(f, 'utf8').split(/\r?\n/).filter((l) => !/^\s*(begin|commit)\s*;\s*$/i.test(l)).join('\n')}\n${FRONTIERE}`;
  const sujet = persona('cuisiniere_b_alpha').id;
  const id = nouvelId('migration');
  const ecrite = nouvelId('migration-ecrite');
  const corrigee = nouvelId('migration-corrigee');
  const ETAT = `(to_regclass('public.absences_motifs') is not null)
    || ':' || coalesce((select case when prosrc ~ '''absence''' then 'absence' else 'null' end from pg_proc where oid = to_regprocedure('public.absences_motif_neutre()')), 'null')
    || ':' || (select count(*) from pg_trigger where tgname = 'trg_absences_motif')`;
  const REELS = `(select md5(string_agg(a.id || '=' || coalesce(m.motif, a.motif), ',' order by a.id)) from public.absences a left join public.absences_motifs m on m.absence_id = a.id where a.id not like 'essai%' or a.id = ${L(id)})`;
  const REELS_AVANT = `(select md5(string_agg(a.id || '=' || a.motif, ',' order by a.id)) from public.absences a where a.id not like 'essai%' or a.id = ${L(id)})`;
  const collegue = (etiquette) => `set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', ${L(persona('cuisinier_alpha').id)}, 'role', 'authenticated')::text, true);
select '${etiquette}=' || coalesce((select motif from public.absences where id = ${L(id)}), '-');
reset role;
select set_config('request.jwt.claims', '', true);`;
  // Phase schéma (un fichier à la fois, après les tests comportementaux) : aucune
  // relance, un verrou mortel (40P01) fait échouer le test.
  const sortie = psql(`begin isolation level repeatable read;
set local lock_timeout = '5s';
insert into public.absences (id, etablissement_id, user_id, motif, date_debut, date_fin, statut) values (${L(id)}, ${L(A)}, ${L(sujet)}, 'formation', '2027-09-01', '2027-09-02', 'acceptee');
insert into public.absences (id, etablissement_id, user_id, motif, date_debut, date_fin, statut) values (${L(corrigee)}, ${L(A)}, ${L(sujet)}, 'formation', '2027-09-05', '2027-09-05', 'acceptee');
${FRONTIERE}
select 'depart=' || ${ETAT};
select 'reels_depart=' || ${REELS};
${collegue('collegue_contract')}
${sansTransaction(CONTRACT)}
select 'rejeu_contract=' || ${ETAT};
${sansTransaction(CONTRACT_RETOUR)}
select 'expand_seul=' || ${ETAT};
${collegue('collegue_expand')}
${sansTransaction(CONTRACT_RETOUR)}
${sansTransaction(EXPAND_RETOUR)}
select 'avant=' || ${ETAT};
${collegue('collegue_avant')}
select 'reels_avant=' || ${REELS_AVANT};
${sansTransaction(EXPAND_RETOUR)}
${sansTransaction(EXPAND)}
insert into public.absences (id, etablissement_id, user_id, motif, date_debut, date_fin, statut) values (${L(ecrite)}, ${L(A)}, ${L(sujet)}, 'vacances', '2027-09-03', '2027-09-03', 'acceptee');
update public.absences set motif = 'conge' where id = ${L(corrigee)};
${FRONTIERE}
${sansTransaction(EXPAND)}
select 'expand=' || ${ETAT};
select 'rejeu_apres_ecritures=' || (select string_agg(m.motif, ',' order by m.absence_id) from public.absences_motifs m where m.absence_id in (${L(ecrite)}, ${L(corrigee)}));
select 'ecarts_apres_rejeu=' || (${ECARTS_IDENTITE});
${sansTransaction(CONTRACT)}
select 'fin=' || ${ETAT};
${collegue('collegue_fin')}
select 'reels_fin=' || ${REELS};
select 'motif_fin=' || (select motif from public.absences_motifs where absence_id = ${L(id)});
rollback;`);
  const r = Object.fromEntries(sortie.split(/\r?\n/).map((l) => /^([a-z_]+)=(.*)$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]));
  assert.equal(r.depart, 'true:absence:1', 'Expand et Contract installés dans la base locale');
  assert.equal(r.collegue_contract, NEUTRE, 'après le Contract : le collègue ne lit que la valeur neutre');
  assert.equal(r.rejeu_contract, 'true:absence:1');
  assert.equal(r.expand_seul, 'true:null:1');
  assert.equal(r.collegue_expand, 'formation', 'Expand seul : le défaut demeure tant que le Contract n\'est pas passé');
  assert.equal(r.avant, 'false:null:0', 'retour à l\'état d\'avant le lot');
  assert.equal(r.collegue_avant, 'formation', 'défaut d\'avant reproduit : le motif est lisible par un collègue');
  assert.equal(r.expand, 'true:null:1', 'Expand rejoué deux fois');
  assert.equal(r.rejeu_apres_ecritures, [[ecrite, 'vacances'], [corrigee, 'conge']].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map((x) => x[1]).join(','), 'rejeu de l\'Expand après une création et une modification : motifs gardés');
  assert.equal(r.ecarts_apres_rejeu, '0', 'rejeu de l\'Expand : chaque absence garde sa ligne confidentielle, même personne et même maison');
  assert.equal(r.fin, 'true:absence:1');
  assert.equal(r.collegue_fin, NEUTRE);
  assert.equal(r.motif_fin, 'formation');
  assert.equal(r.reels_avant, r.reels_depart, 'motifs réels identiques avant et après le lot');
  assert.equal(r.reels_fin, r.reels_depart, 'aucun motif perdu par les retours arrière et la reprise');
});
