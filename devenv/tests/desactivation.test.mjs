// Comptes désactivés et retrait d'une maison (lot P0-B-20, Secure Account
// Offboarding, 03.12.2026) : un compte désactivé (profiles.actif = false) n'a
// plus aucune fonction opérationnelle, même avec un jeton délivré avant la
// désactivation ; un retrait de la maison A garde la maison B ; les
// historiques restent lisibles et corrigeables par la direction.
//
// Base locale seulement. Vrais comptes du serveur d'authentification local,
// créés et retirés par le test (MARQUE), dans les maisons de la graine
// etab-alpha et etab-beta. Chaque geste est essayé par l'API (REST, RPC,
// Storage, Realtime) avec le jeton obtenu avant la désactivation, et son effet
// relu en base. Les numéros de téléphone sont fictifs.
import fs from 'node:fs';
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { clientAnonyme, clientService, configLocale, connecter, psql, sqlTexte, testComportement as test, testSchema } from './outils.mjs';
import { MOT_DE_PASSE_LOCAL } from '../scripts/generer-donnees.mjs';

const A = 'etab-alpha';
const B = 'etab-beta';
const MARQUE = `essai-p0b20-${Date.now().toString(36)}`;
const L = sqlTexte;
const u = {}; // comptes d'essai : { id, email, client, session }
const comptes = [];
const clients = [];
const S = {}; // horaires d'essai
let service;
let patron;
let JOUR;
let DEMAIN;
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
  clients.push(client);
  const r = await client.auth.signInWithPassword({ email, password: MOT_DE_PASSE_LOCAL });
  if (r.error) throw new Error(`connexion du compte d'essai ${libelle} : ${r.error.message}`);
  return { id: uid, email, client, session: r.data.session };
}

const droits = (uid, perms) => psql(`insert into public.permissions_utilisateurs (user_id, perms) values (${L(uid)}, ${L(JSON.stringify(perms))}::jsonb)
  on conflict (user_id) do update set perms = excluded.perms;`);
const desactiver = (x) => psql(`update public.profiles set actif = false where id = ${L(x.id)};`);
const reactiver = (x) => psql(`update public.profiles set actif = true where id = ${L(x.id)};`);
const horaire = (etab, x, jour, debut, fin, extra = '') => {
  const id = nouvelId('shift');
  psql(`insert into public.shifts (id, etablissement_id, user_id, date, debut, fin${extra ? ', pointage_debut' : ''})
    values (${L(id)}, ${L(etab)}, ${L(x.id)}, ${L(jour)}, ${L(debut)}, ${L(fin)}${extra ? `, ${L(extra)}` : ''});`);
  return id;
};
const valeur = (sql) => psql(sql);

// Un client qui ne porte que ce jeton d'accès, sans renouvellement.
function avecJeton(jeton) {
  const { url, cle } = configLocale();
  return createClient(url, cle, { global: { headers: { Authorization: `Bearer ${jeton}` } }, auth: { persistSession: false, autoRefreshToken: false } });
}

// Lecture : « ok » si la ligne attendue revient, « refus » sinon (aucune ligne ou erreur).
async function lu(client, table, colonne, v, colonnes = colonne) {
  const { data, error } = await client.from(table).select(colonnes).eq(colonne, v);
  return !error && Array.isArray(data) && data.length > 0 ? 'ok' : 'refus';
}

// Appel de fonction : « ok » sans erreur, « refus » avec erreur.
async function rpc(client, nom, args) {
  const { error } = await client.rpc(nom, args);
  return error ? 'refus' : 'ok';
}

before(async () => {
  service = clientService();
  JOUR = psql(`select (now() at time zone 'Europe/Zurich')::date;`);
  DEMAIN = psql(`select (now() at time zone 'Europe/Zurich')::date + 1;`);
  patron = await connecter('patron_alpha');
  u.depart = await compteEssai('depart', 'cuisinier', [A]);
  u.collegue = await compteEssai('collegue', 'cuisinier', [A]);
  u.multi = await compteEssai('multi', 'cuisinier', [A, B]);
  u.gouv = await compteEssai('gouv', 'gouvernante', [A]);
  u.borne = await compteEssai('borne', 'cuisinier', [A]);
  u.auth = await compteEssai('auth', 'cuisinier', [A]);
  u.temps = await compteEssai('temps', 'cuisinier', [A]);
  S.dep = horaire(A, u.depart, JOUR, '08:00', '16:00');
  S.depCommence = horaire(A, u.depart, JOUR, '17:00', '22:00', '17:00');
  S.depHorsLigne = horaire(A, u.depart, JOUR, '23:00', '23:30');
  S.depEchange = horaire(A, u.depart, DEMAIN, '08:00', '16:00');
  S.col = horaire(A, u.collegue, JOUR, '08:00', '16:00');
  S.multiA = horaire(A, u.multi, JOUR, '08:00', '16:00');
  S.multiB = horaire(B, u.multi, JOUR, '08:00', '16:00');
  S.temps = horaire(A, u.temps, DEMAIN, '10:00', '11:00');
  u.depart.contrat = nouvelId('contrat');
  u.depart.absence = nouvelId('absence');
  u.depart.echange = randomUUID();
  u.depart.appel = randomUUID();
  u.depart.recu = randomUUID();
  u.depart.envoye = randomUUID();
  u.depart.journalPointage = randomUUID();
  u.depart.journalInventaire = randomUUID();
  psql(`insert into public.contrats_travail (id, etablissement_id, profile_id, debut, heures_semaine) values (${L(u.depart.contrat)}, ${L(A)}, ${L(u.depart.id)}, '2026-01-01', 42);
insert into public.absences (id, etablissement_id, user_id, motif, date_debut, date_fin, statut) values (${L(u.depart.absence)}, ${L(A)}, ${L(u.depart.id)}, 'conge', '2027-02-01', '2027-02-02', 'acceptee');
insert into public.private_messages (id, sender_id, recipient_id, message) values
  (${L(u.depart.recu)}, ${L(u.collegue.id)}, ${L(u.depart.id)}, 'Message reçu, essai'),
  (${L(u.depart.envoye)}, ${L(u.depart.id)}, ${L(u.collegue.id)}, 'Message envoyé, essai');
insert into public.user_settings (user_id, key, value) values (${L(u.depart.id)}::uuid, ${L(MARQUE)}, '{"essai": 1}'::jsonb);
insert into public.profile_contacts (user_id, tel) values (${L(u.depart.id)}, '+41 00 000 00 00');
insert into public.appels (id, appelant_id, appele_id, etat, repondu_a) values (${L(u.depart.appel)}, ${L(u.depart.id)}, ${L(u.collegue.id)}, 'en_cours', now());
insert into public.echanges_horaires (id, etablissement_id, shift_id, demandeur, statut) values (${L(u.depart.echange)}, ${L(A)}, ${L(S.depEchange)}, ${L(u.depart.id)}, 'propose');
insert into public.pointages_offline (client_uuid, shift_id, user_id, etablissement_id, type_pointage, event_at, applied) values (${L(u.depart.journalPointage)}, ${L(S.dep)}, ${L(u.depart.id)}, ${L(A)}, 'arrivee', now() - interval '1 day', false);
insert into public.inventaire_saisies_offline (client_uuid, inventaire_id, ligne_id, stock_reel, compte_le, user_id, etablissement_id, applique) values (${L(u.depart.journalInventaire)}, ${L(nouvelId('inv'))}, 'ligne', 1, now(), ${L(u.depart.id)}, ${L(A)}, false);`);
});

after(async () => {
  // Canaux retirés et sockets du temps réel fermés : sans cela le processus de
  // test reste ouvert après le dernier test.
  for (const client of [...clients, patron].filter(Boolean)) {
    await client.removeAllChannels?.();
    client.realtime?.disconnect?.();
  }
  const vocaux = (await service.storage.from('messages-vocaux').list(u.depart?.id ?? 'aucun')).data ?? [];
  if (vocaux.length) await service.storage.from('messages-vocaux').remove(vocaux.map((f) => `${u.depart.id}/${f.name}`));
  const ids = comptes.map(L).join(',') || `''`;
  psql(`delete from public.bornes_pointage where nom like ${L(`${MARQUE}%`)};
do $menage$
declare t record; passe int := 0; restes int;
begin
  loop
    passe := passe + 1;
    restes := 0;
    for t in select c.table_name, c.column_name from information_schema.columns c
               join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
              where c.table_schema = 'public' and c.table_name <> 'profiles'
                and c.column_name in ('user_id', 'profile_id', 'sender_id', 'recipient_id', 'appelant_id', 'appele_id', 'demandeur', 'repreneur') loop
      begin
        execute format('delete from public.%I where %I::text in (${ids.replace(/'/g, "''")})', t.table_name, t.column_name);
      exception when foreign_key_violation then restes := restes + 1;
      end;
    end loop;
    exit when restes = 0 or passe > 6;
  end loop;
end $menage$;
delete from public.profiles where id in (${ids});`);
  for (const uid of comptes) await service.auth.admin.deleteUser(uid);
  const restes = psql(`select (select count(*) from public.profiles where email like ${L(`${MARQUE}%`)})
    + (select count(*) from auth.users where email like ${L(`${MARQUE}%`)})
    + (select count(*) from public.shifts where id like ${L(`${MARQUE}%`)})
    + (select count(*) from public.contrats_travail where id like ${L(`${MARQUE}%`)})
    + (select count(*) from public.absences where id like ${L(`${MARQUE}%`)})
    + (select count(*) from public.bornes_pointage where nom like ${L(`${MARQUE}%`)});`);
  assert.equal(restes, '0', 'aucun compte, horaire, contrat, absence ni borne d\'essai ne reste');
});

// ── Matrice : compte désactivé, jeton délivré avant la désactivation ─────────

test('compte désactivé : matrice REST et RPC avec le jeton d\'avant la désactivation ; aucune fonction opérationnelle, sa propre fiche reste lisible (P0-B-20)', async (t) => {
  const c = u.depart.client;
  const actif = {
    'lire son horaire du jour': await lu(c, 'shifts', 'id', S.dep),
    'lire le planning d\'un collègue': await lu(c, 'shifts', 'id', S.col),
    'lire son absence': await lu(c, 'absences', 'id', u.depart.absence),
    'lire son contrat': await lu(c, 'contrats_travail', 'id', u.depart.contrat),
    'lire ses messages': await lu(c, 'private_messages', 'id', u.depart.recu),
    'lire ses appels': await lu(c, 'appels', 'id', u.depart.appel),
    'lire ses préférences': await lu(c, 'user_settings', 'key', MARQUE),
    'lire son téléphone': await lu(c, 'profile_contacts', 'user_id', u.depart.id),
    'lire son journal de pointage hors ligne': await lu(c, 'pointages_offline', 'client_uuid', u.depart.journalPointage),
    'lire son journal d\'inventaire hors ligne': await lu(c, 'inventaire_saisies_offline', 'client_uuid', u.depart.journalInventaire),
    'lire sa propre fiche': await lu(c, 'profiles', 'id', u.depart.id),
  };
  for (const [geste, r] of Object.entries(actif)) assert.equal(r, 'ok', `témoin, compte actif : ${geste}`);

  desactiver(u.depart);
  const m = {};
  for (const geste of Object.keys(actif)) m[geste] = null;
  m['lire son horaire du jour'] = await lu(c, 'shifts', 'id', S.dep);
  m['lire le planning d\'un collègue'] = await lu(c, 'shifts', 'id', S.col);
  m['lire son absence'] = await lu(c, 'absences', 'id', u.depart.absence);
  m['lire son contrat'] = await lu(c, 'contrats_travail', 'id', u.depart.contrat);
  m['lire ses messages'] = await lu(c, 'private_messages', 'id', u.depart.recu);
  m['lire ses appels'] = await lu(c, 'appels', 'id', u.depart.appel);
  m['lire ses préférences'] = await lu(c, 'user_settings', 'key', MARQUE);
  m['lire son téléphone'] = await lu(c, 'profile_contacts', 'user_id', u.depart.id);
  m['lire son journal de pointage hors ligne'] = await lu(c, 'pointages_offline', 'client_uuid', u.depart.journalPointage);
  m['lire son journal d\'inventaire hors ligne'] = await lu(c, 'inventaire_saisies_offline', 'client_uuid', u.depart.journalInventaire);
  m['lire sa propre fiche'] = await lu(c, 'profiles', 'id', u.depart.id);
  m['lire les fiches des collègues'] = await lu(c, 'profiles', 'id', u.collegue.id);

  // Écritures : l'effet est relu en base.
  await c.from('profiles').update({ prenom: 'Renomme' }).eq('id', u.depart.id);
  m['changer son prénom'] = valeur(`select prenom from public.profiles where id = ${L(u.depart.id)};`) === 'Renomme' ? 'ok' : 'refus';
  await c.from('profiles').update({ actif: true }).eq('id', u.depart.id);
  m['se réactiver lui-même'] = valeur(`select actif from public.profiles where id = ${L(u.depart.id)};`) === 't' ? 'ok' : 'refus';
  await c.from('user_settings').upsert({ user_id: u.depart.id, key: MARQUE, value: { essai: 2 } });
  m['écrire ses préférences'] = valeur(`select value->>'essai' from public.user_settings where user_id = ${L(u.depart.id)}::uuid and key = ${L(MARQUE)};`) === '2' ? 'ok' : 'refus';
  await c.from('profile_contacts').update({ tel: '+41 00 000 00 01' }).eq('user_id', u.depart.id);
  m['changer son téléphone'] = valeur(`select tel from public.profile_contacts where user_id = ${L(u.depart.id)};`) === '+41 00 000 00 01' ? 'ok' : 'refus';
  await c.from('private_messages').update({ read_at: new Date().toISOString() }).eq('id', u.depart.recu);
  m['marquer un message lu'] = valeur(`select read_at is not null from public.private_messages where id = ${L(u.depart.recu)};`) === 't' ? 'ok' : 'refus';
  await c.from('private_messages').delete().eq('id', u.depart.envoye);
  m['supprimer un message envoyé'] = valeur(`select count(*) from public.private_messages where id = ${L(u.depart.envoye)};`) === '0' ? 'ok' : 'refus';
  const envoi = await c.from('private_messages').insert({ sender_id: u.depart.id, recipient_id: u.collegue.id, message: 'Après départ, essai' });
  m['envoyer un message'] = envoi.error ? 'refus' : 'ok';
  const demande = await c.from('absences').insert({ id: nouvelId('demande'), etablissement_id: A, user_id: u.depart.id, motif: 'conge', date_debut: '2027-06-01', date_fin: '2027-06-01', statut: 'demande' });
  m['demander une absence'] = demande.error ? 'refus' : 'ok';
  const journal = randomUUID();
  await c.from('inventaire_saisies_offline').insert({ client_uuid: journal, inventaire_id: nouvelId('inv'), ligne_id: 'ligne', stock_reel: 3, compte_le: new Date().toISOString(), user_id: u.depart.id, etablissement_id: A, applique: false });
  m['écrire au journal d\'inventaire hors ligne'] = valeur(`select count(*) from public.inventaire_saisies_offline where client_uuid = ${L(journal)};`) === '1' ? 'ok' : 'refus';

  // Fonctions.
  await c.rpc('pointer_arrivee', { shift_id: S.dep });
  m['pointer son arrivée'] = valeur(`select pointage_debut is not null from public.shifts where id = ${L(S.dep)};`) === 't' ? 'ok' : 'refus';
  await c.rpc('pointer_depart', { shift_id: S.depCommence });
  m['pointer son départ'] = valeur(`select pointage_fin is not null from public.shifts where id = ${L(S.depCommence)};`) === 't' ? 'ok' : 'refus';
  await c.rpc('echange_retirer', { p_id: u.depart.echange });
  m['retirer son échange d\'horaire'] = valeur(`select statut from public.echanges_horaires where id = ${L(u.depart.echange)};`) === 'annule' ? 'ok' : 'refus';
  assert.equal(valeur(`select battement_a is null from public.appels where id = ${L(u.depart.appel)};`), 't', 'aucun battement avant l\'essai');
  await c.rpc('appel_battement', { p_id: u.depart.appel });
  m['entretenir un appel en cours'] = valeur(`select battement_a is not null from public.appels where id = ${L(u.depart.appel)};`) === 't' ? 'ok' : 'refus';
  const etabs = await c.rpc('current_user_etab_ids');
  m['lire ses maisons (current_user_etab_ids)'] = !etabs.error && Array.isArray(etabs.data) && etabs.data.length > 0 ? 'ok' : 'refus';

  const attendu = Object.fromEntries(Object.keys(m).map((g) => [g, g === 'lire sa propre fiche' ? 'ok' : 'refus']));
  t.diagnostic(`matrice compte désactivé : ${JSON.stringify(m)}`);
  const ecarts = Object.keys(m).filter((g) => m[g] !== attendu[g]).map((g) => `${g} : ${m[g]}`);
  assert.deepEqual(ecarts, [], 'gestes encore permis à un compte désactivé');
});

test('compte désactivé : un pointage hors ligne fait avant la désactivation et synchronisé après reste au journal sans toucher l\'horaire ; le rejeu rend « duplicate » (P0-B-20)', async () => {
  // L'essai porte sur u.temps, désactivé ici : u.depart sert à la matrice.
  const evenement = randomUUID();
  const avant = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const x = u.temps;
  desactiver(x);
  try {
    const r = await x.client.rpc('pointer_offline', { p_shift_id: S.temps, p_type: 'arrivee', p_event_at: avant, p_client_uuid: evenement });
    assert.equal(r.error, null, `l'appel ne lève pas : ${JSON.stringify(r.error)}`);
    assert.equal(r.data.status, 'not_applied', 'non appliqué à l\'horaire');
    assert.equal(r.data.shift, null, 'rien de l\'horaire ne sort');
    assert.equal(valeur(`select pointage_debut is null from public.shifts where id = ${L(S.temps)};`), 't', 'horaire intact');
    assert.equal(valeur(`select user_id || ':' || coalesce(etablissement_id, '-') || ':' || applied from public.pointages_offline where client_uuid = ${L(evenement)};`),
      `${x.id}:${A}:false`, 'le geste reste au journal, avec la personne et la maison, pour une régularisation');
    const rejeu = await x.client.rpc('pointer_offline', { p_shift_id: S.temps, p_type: 'arrivee', p_event_at: avant, p_client_uuid: evenement });
    assert.equal(rejeu.data?.status, 'duplicate', 'rejeu idempotent');
    assert.equal(rejeu.data?.shift, null);
  } finally {
    reactiver(x);
  }
  // Témoin : réactivé, le même compte pointe hors ligne normalement.
  const temoin = randomUUID();
  const r2 = await x.client.rpc('pointer_offline', { p_shift_id: S.temps, p_type: 'arrivee', p_event_at: new Date().toISOString(), p_client_uuid: temoin });
  assert.equal(r2.data?.status, 'applied', `témoin réactivé : ${JSON.stringify(r2)}`);
});

// ── Retrait d'une maison, retrait d'une permission, historiques ──────────────

test('retrait d\'une maison : A refusée, B gardée, sans déconnexion ; le pointage de l\'horaire de A est refusé (P0-B-20)', async () => {
  const c = u.multi.client;
  assert.equal(await lu(c, 'shifts', 'id', S.multiA), 'ok', 'témoin : horaire de A lisible avant le retrait');
  psql(`update public.profiles set etablissement_ids = array[${L(B)}] where id = ${L(u.multi.id)};`);
  assert.equal(await lu(c, 'shifts', 'id', S.multiA), 'refus', 'horaire de A');
  assert.equal(await lu(c, 'shifts', 'id', S.multiB), 'ok', 'horaire de B');
  await c.rpc('pointer_arrivee', { shift_id: S.multiA });
  assert.equal(valeur(`select pointage_debut is null from public.shifts where id = ${L(S.multiA)};`), 't', 'pointer l\'horaire de A après le retrait');
  const b = await c.rpc('pointer_arrivee', { shift_id: S.multiB });
  assert.equal(b.error, null, `pointer l'horaire de B : ${JSON.stringify(b.error)}`);
  assert.equal(valeur(`select pointage_debut is not null from public.shifts where id = ${L(S.multiB)};`), 't');
  assert.equal((await c.auth.getUser()).error, null, 'la session reste ouverte');
});

test('retrait d\'une permission personnelle : la gouvernante perd la correction des absences, la retrouve avec sa case (P0-B-20)', async () => {
  const c = u.gouv.client;
  const corriger = async (fin) => {
    await c.from('absences').update({ date_fin: fin }).eq('id', u.depart.absence);
    return valeur(`select date_fin from public.absences where id = ${L(u.depart.absence)};`) === fin ? 'ok' : 'refus';
  };
  assert.equal(await corriger('2027-02-03'), 'ok', 'droit planning par défaut de la gouvernante');
  droits(u.gouv.id, { 'manage:planning': false });
  try {
    assert.equal(await corriger('2027-02-04'), 'refus', 'case retirée');
  } finally {
    psql(`delete from public.permissions_utilisateurs where user_id = ${L(u.gouv.id)};`);
  }
  assert.equal(await corriger('2027-02-02'), 'ok', 'case rendue');
});

test('historiques : la direction lit les horaires, le contrat et l\'absence d\'un compte désactivé, la gouvernante corrige son absence ; rien n\'est effacé (P0-B-20)', async () => {
  desactiver(u.depart);
  assert.equal(await lu(patron, 'shifts', 'id', S.dep), 'ok', 'horaire');
  assert.equal(await lu(patron, 'contrats_travail', 'id', u.depart.contrat), 'ok', 'contrat');
  assert.equal(await lu(patron, 'absences', 'id', u.depart.absence), 'ok', 'absence');
  assert.equal(await lu(patron, 'profiles', 'id', u.depart.id), 'ok', 'fiche');
  await u.gouv.client.from('absences').update({ statut: 'acceptee', date_fin: '2027-02-05' }).eq('id', u.depart.absence);
  assert.equal(valeur(`select date_fin from public.absences where id = ${L(u.depart.absence)};`), '2027-02-05', 'correction par la gouvernante');
  psql(`update public.absences set date_fin = '2027-02-02' where id = ${L(u.depart.absence)};`);
  assert.equal(valeur(`select count(*) from public.shifts where user_id = ${L(u.depart.id)};`), '4', 'les quatre horaires restent');
  assert.equal(valeur(`select count(*) from public.private_messages where id in (${L(u.depart.recu)}, ${L(u.depart.envoye)});`), '2', 'les messages restent');
});

// ── Stockage : messages vocaux, lien signé délivré avant ─────────────────────

test('compte désactivé : ses messages vocaux ne se lisent, ne se signent ni ne se suppriment plus ; un lien signé délivré avant reste valable jusqu\'à son échéance (limite) (P0-B-20)', async (t) => {
  const x = await compteEssai('vocal', 'cuisinier', [A]);
  const chemin = `${x.id}/${randomUUID()}.webm`;
  const envoi = await x.client.storage.from('messages-vocaux').upload(chemin, new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'audio/webm' }), { contentType: 'audio/webm' });
  assert.equal(envoi.error, null, `dépôt du compte actif : ${JSON.stringify(envoi.error)}`);
  try {
    const lien = await x.client.storage.from('messages-vocaux').createSignedUrl(chemin, 120);
    assert.equal(lien.error, null, 'lien signé délivré au compte actif');
    assert.equal((await x.client.storage.from('messages-vocaux').download(chemin)).error, null, 'témoin : lecture du compte actif');
    desactiver(x);
    const m = {
      lire: (await x.client.storage.from('messages-vocaux').download(chemin)).error ? 'refus' : 'ok',
      signer: (await x.client.storage.from('messages-vocaux').createSignedUrl(chemin, 120)).error ? 'refus' : 'ok',
      deposer: (await x.client.storage.from('messages-vocaux').upload(`${x.id}/${randomUUID()}.webm`, new Blob([new Uint8Array([5])]), { contentType: 'audio/webm' })).error ? 'refus' : 'ok',
    };
    await x.client.storage.from('messages-vocaux').remove([chemin]);
    m.supprimer = (await service.storage.from('messages-vocaux').download(chemin)).error ? 'ok' : 'refus';
    const ancien = await fetch(lien.data.signedUrl);
    m.lienDelivreAvant = ancien.ok ? 'valable' : `refusé ${ancien.status}`;
    t.diagnostic(`stockage, compte désactivé : ${JSON.stringify(m)}`);
    assert.deepEqual({ lire: m.lire, signer: m.signer, deposer: m.deposer, supprimer: m.supprimer }, { lire: 'refus', signer: 'refus', deposer: 'refus', supprimer: 'refus' });
    assert.equal(m.lienDelivreAvant, 'valable', 'constat : un lien signé déjà délivré ne se révoque pas par les droits (P0-B-23, P0-B-07)');
  } finally {
    await service.storage.from('messages-vocaux').remove([chemin]);
  }
});

// ── Temps réel : abonnement ouvert avant la désactivation ────────────────────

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
const recu = (liste, type, id) => liste.some((e) => e.type === type && (e.new?.id ?? e.old?.id) === id);
async function attendreQue(condition, libelle, delaiMs = 15000) {
  const fin = Date.now() + delaiMs;
  while (!condition()) {
    if (Date.now() > fin) throw new Error(`temps réel : ${libelle}, événements attendus non reçus en ${delaiMs} ms`);
    await attendre(100);
  }
}
// Message témoin posé puis retiré entre deux autres comptes : sa suppression
// arrive à tout abonné de la table (le temps réel n'applique pas la RLS aux
// suppressions), ce qui prouve que l'abonnement est actif et que les
// événements d'avant lui sont passés.
// La même preuve pour la table des horaires (temoinHoraires) : un horaire
// témoin d'un collègue, sur un créneau que le test n'occupe pas, posé puis
// retiré.
const poserMessageTemoin = () => {
  const id = randomUUID();
  psql(`insert into public.private_messages (id, sender_id, recipient_id, message) values (${L(id)}, ${L(u.collegue.id)}, ${L(u.gouv.id)}, 'Témoin');
delete from public.private_messages where id = ${L(id)};`);
  return id;
};
const poserHoraireTemoin = () => {
  const id = horaire(A, u.collegue, DEMAIN, '02:00', '02:30');
  psql(`delete from public.shifts where id = ${L(id)};`);
  return id;
};
const temoinHoraires = (liste, delaiMs) => temoin([liste], delaiMs, poserHoraireTemoin);
async function temoin(listes, delaiMs = 60000, poser = poserMessageTemoin) {
  const fin = Date.now() + delaiMs;
  const poses = [];
  const actifs = () => listes.every((l) => poses.some((id) => recu(l, 'DELETE', id)));
  while (Date.now() < fin) {
    const id = poser();
    poses.push(id);
    const finEssai = Math.min(fin, Date.now() + 3000);
    while (Date.now() < finEssai) {
      if (actifs()) return id;
      await attendre(100);
    }
  }
  throw new Error(`temps réel : suppression témoin non reçue en ${delaiMs} ms`);
}

test('temps réel : un abonnement ouvert avant la désactivation ne reçoit plus les messages ni les horaires créés après ; la suppression ne porte que la clé ; réactivé, il reçoit de nouveau (P0-B-20)', async (t) => {
  const x = await compteEssai('abonne', 'cuisinier', [A]);
  const recus = { msg: [], horaires: [] };
  await abonner(x.client, 'private_messages', recus.msg, 'abonne-messages');
  await abonner(x.client, 'shifts', recus.horaires, 'abonne-horaires');
  // SUBSCRIBED peut arriver avant que le temps réel suive la table : chaque
  // abonnement est prouvé par son propre témoin avant l'événement attendu
  // (l'abonnement aux horaires ne l'était pas : seule étape non prouvée du
  // test, cause plausible de l'échec du passage 2 de la batterie du
  // 04.12.2026, lancé quelques secondes après le redémarrage du temps réel ;
  // jamais reproduit en 86 essais).
  await temoin([recus.msg]);
  await temoinHoraires(recus.horaires);
  // Témoins, compte actif : un message reçu et l'horaire d'un collègue arrivent.
  const avant = randomUUID();
  psql(`insert into public.private_messages (id, sender_id, recipient_id, message) values (${L(avant)}, ${L(u.collegue.id)}, ${L(x.id)}, 'Avant la désactivation');`);
  const horaireAvant = horaire(A, u.collegue, DEMAIN, '06:00', '07:00');
  await attendreQue(() => recu(recus.msg, 'INSERT', avant) && recu(recus.horaires, 'INSERT', horaireAvant), 'message et horaire reçus par le compte actif');

  desactiver(x);
  const apres = randomUUID();
  psql(`insert into public.private_messages (id, sender_id, recipient_id, message) values (${L(apres)}, ${L(u.collegue.id)}, ${L(x.id)}, 'Après la désactivation');`);
  // Un horaire ne s'attribue plus à un compte désactivé (trg_shifts_verif_affectation) :
  // l'essai porte sur l'horaire d'un collègue de la maison.
  const horaireApres = horaire(A, u.collegue, DEMAIN, '12:00', '13:00');
  psql(`update public.private_messages set read_at = now() where id = ${L(avant)};`);
  psql(`delete from public.private_messages where id = ${L(avant)};`);
  // La suppression de l'horaire témoin prouve que l'abonnement aux horaires est
  // actif et que l'horaire créé avant elle est passé.
  psql(`delete from public.shifts where id = ${L(horaireAvant)};`);
  await temoin([recus.msg]);
  await attendreQue(() => recu(recus.horaires, 'DELETE', horaireAvant), 'suppression témoin d\'un horaire');
  const m = {
    messageCreeApres: recu(recus.msg, 'INSERT', apres) ? 'reçu' : 'non reçu',
    messageModifieApres: recu(recus.msg, 'UPDATE', avant) ? 'reçu' : 'non reçu',
    horaireCreeApres: recu(recus.horaires, 'INSERT', horaireApres) ? 'reçu' : 'non reçu',
    suppression: recu(recus.msg, 'DELETE', avant) ? 'reçue' : 'non reçue',
  };
  const suppression = recus.msg.find((e) => e.type === 'DELETE' && e.old?.id === avant);
  m.champsDeLaSuppression = suppression ? Object.keys(suppression.old).sort().join(',') : '-';
  t.diagnostic(`temps réel, compte désactivé : ${JSON.stringify(m)}`);

  reactiver(x);
  const retour = randomUUID();
  psql(`insert into public.private_messages (id, sender_id, recipient_id, message) values (${L(retour)}, ${L(u.collegue.id)}, ${L(x.id)}, 'Après la réactivation');`);
  await attendreQue(() => recu(recus.msg, 'INSERT', retour), 'message reçu après la réactivation');

  assert.deepEqual({ a: m.messageCreeApres, b: m.messageModifieApres, c: m.horaireCreeApres }, { a: 'non reçu', b: 'non reçu', c: 'non reçu' }, 'rien de créé ou modifié après la désactivation');
  assert.equal(m.suppression, 'reçue', 'constat : une suppression arrive à tout abonné de la table');
  assert.equal(m.champsDeLaSuppression, 'id', 'la suppression ne porte que la clé');
});

// ── Authentification : jeton, renouvellement, bannissement, réactivation ─────

test('authentification : jeton d\'avant, renouvellement et nouvelle connexion après la désactivation n\'ouvrent rien en base ; le bannissement arrête renouvellement et connexion, sa levée rend l\'ancienne session (constats, GoTrue local) (P0-B-20)', async (t) => {
  const x = u.auth;
  const msg = (r) => (r.error ? `${r.error.status ?? ''} ${r.error.code ?? ''}`.trim() : 'ok');
  const ancienAcces = x.session.access_token;
  const ancienRefresh = x.session.refresh_token;
  const temoinHoraire = horaire(A, x, DEMAIN, '14:00', '15:00');
  assert.equal(await lu(avecJeton(ancienAcces), 'shifts', 'id', temoinHoraire), 'ok', 'témoin actif');
  const f = {};
  desactiver(x);
  try {
    f.restJetonAvant = await lu(avecJeton(ancienAcces), 'shifts', 'id', temoinHoraire);
    const r1 = await clientAnonyme().auth.refreshSession({ refresh_token: ancienRefresh });
    f.renouvellement = msg(r1);
    f.restJetonRenouvele = r1.data.session ? await lu(avecJeton(r1.data.session.access_token), 'shifts', 'id', temoinHoraire) : '-';
    const r2 = await clientAnonyme().auth.signInWithPassword({ email: x.email, password: MOT_DE_PASSE_LOCAL });
    f.nouvelleConnexion = msg(r2);
    f.restNouvelleConnexion = r2.data.session ? await lu(avecJeton(r2.data.session.access_token), 'shifts', 'id', temoinHoraire) : '-';
    f.bannir = msg(await service.auth.admin.updateUserById(x.id, { ban_duration: '876000h' }));
    f.renouvellementBanni = msg(await clientAnonyme().auth.refreshSession({ refresh_token: r1.data.session.refresh_token }));
    f.connexionBanni = msg(await clientAnonyme().auth.signInWithPassword({ email: x.email, password: MOT_DE_PASSE_LOCAL }));
    f.restJetonAvantBanni = await lu(avecJeton(ancienAcces), 'shifts', 'id', temoinHoraire);
    f.ficheJetonAvantBanni = await lu(avecJeton(ancienAcces), 'profiles', 'id', x.id);
    f.lever = msg(await service.auth.admin.updateUserById(x.id, { ban_duration: 'none' }));
    const r3 = await clientAnonyme().auth.refreshSession({ refresh_token: r1.data.session.refresh_token });
    f.ancienneSessionApresLevee = msg(r3);
    reactiver(x);
    f.restAncienneSessionApresReactivation = r3.data.session ? await lu(avecJeton(r3.data.session.access_token), 'shifts', 'id', temoinHoraire) : '-';
  } finally {
    await service.auth.admin.updateUserById(x.id, { ban_duration: 'none' });
    reactiver(x);
  }
  t.diagnostic(`authentification : ${JSON.stringify(f)}`);
  // La garde en base tient dans tous les états d'Auth.
  assert.deepEqual([f.restJetonAvant, f.restJetonRenouvele, f.restNouvelleConnexion, f.restJetonAvantBanni], ['refus', 'refus', 'refus', 'refus'], 'aucune donnée métier pour un compte désactivé, quel que soit le jeton');
  // Constats sur lesquels repose l'architecture retenue.
  assert.equal(f.renouvellement, 'ok', 'constat : Auth ignore profiles.actif, la session se renouvelle');
  assert.equal(f.nouvelleConnexion, 'ok', 'constat : Auth ignore profiles.actif, la connexion réussit (le front se déconnecte en lisant actif)');
  assert.equal(f.renouvellementBanni, '400 user_banned', 'le bannissement arrête le renouvellement');
  assert.equal(f.connexionBanni, '400 user_banned', 'le bannissement arrête la connexion');
  assert.equal(f.ficheJetonAvantBanni, 'ok', 'constat : PostgREST accepte un jeton d\'accès non expiré d\'un compte banni (seule la base refuse)');
  assert.equal(f.ancienneSessionApresLevee, 'ok', 'constat : la levée du bannissement rend l\'ancienne session (pas de révocation)');
  assert.equal(f.restAncienneSessionApresReactivation, 'ok', 'constat : réactivé, l\'ancienne session retrouve ses droits');
});

// ── Réactivation ─────────────────────────────────────────────────────────────

test('réactivation : le compte retrouve ses droits, ses historiques sont intacts ; il ne se réactive jamais lui-même (P0-B-20)', async () => {
  const c = u.depart.client;
  desactiver(u.depart);
  await c.from('profiles').update({ actif: true }).eq('id', u.depart.id);
  assert.equal(valeur(`select actif from public.profiles where id = ${L(u.depart.id)};`), 'f', 'tentative de réactivation par le collaborateur');
  reactiver(u.depart);
  assert.equal(await lu(c, 'shifts', 'id', S.dep), 'ok', 'horaire de nouveau lisible');
  assert.equal(await lu(c, 'contrats_travail', 'id', u.depart.contrat), 'ok', 'contrat de nouveau lisible');
  assert.equal(valeur(`select count(*) from public.contrats_travail where profile_id = ${L(u.depart.id)};`), '1', 'contrat intact');
});

// ── Borne de pointage ────────────────────────────────────────────────────────

// Une borne de la maison A et un code libre pour la personne x.
function borneEssai(x, nom) {
  const jeton = `${MARQUE}-${nom}-`.padEnd(64, '0');
  const borne = randomUUID();
  psql(`insert into public.bornes_pointage (id, etablissement_id, nom, jeton_empreinte) values (${L(borne)}, ${L(A)}, ${L(`${MARQUE} ${nom}`)}, public.pointage_empreinte(${L(jeton)}));`);
  let code;
  for (let i = 0; i < 50 && !code; i += 1) {
    const essai = String(1000 + Math.floor(Math.random() * 9000));
    if (valeur(`select count(*) from public.pointage_codes where etablissement_id = ${L(A)} and code_empreinte = public.pointage_empreinte(${L(`${A}:${essai}`)});`) === '0') code = essai;
  }
  psql(`insert into public.pointage_codes (user_id, etablissement_id, code_empreinte) values (${L(x.id)}, ${L(A)}, public.pointage_empreinte(${L(`${A}:${code}`)}))
    on conflict (user_id, etablissement_id) do update set code_empreinte = excluded.code_empreinte;`);
  return {
    borne,
    pointer: (extra = {}) => clientAnonyme().rpc('pointer_borne', { p_jeton: jeton, p_code: code, ...extra }).then((r) => r.data),
    journal: () => valeur(`select coalesce(string_agg(resultat || ':' || coalesce(user_id, '-'), ',' order by created_at), '') from public.bornes_pointage_essais where borne_id = ${L(borne)};`),
  };
}

test('borne : le code d\'un compte désactivé ou retiré de la maison est refusé sans toucher aux horaires, rejeu hors ligne compris ; réactivé, il pointe de nouveau (P0-B-20)', async (t) => {
  const b = borneEssai(u.borne, 'borne');
  const horairesOuverts = () => valeur(`select count(*) from public.shifts where user_id = ${L(u.borne.id)} and pointage_debut is not null;`);
  desactiver(u.borne);
  // Geste fait hors ligne avant la désactivation, rejoué après (premier appel de la borne).
  const rejeu = await b.pointer({ p_client_uuid: randomUUID(), p_event_at: new Date(Date.now() - 2 * 60 * 1000).toISOString() });
  assert.deepEqual({ ok: rejeu.ok, raison: rejeu.raison }, { ok: false, raison: 'code_faux' }, 'rejeu d\'avant la désactivation refusé, jamais intégré aux heures');
  const refus = await b.pointer();
  assert.deepEqual({ ok: refus.ok, raison: refus.raison }, { ok: false, raison: 'code_faux' }, 'compte désactivé : code refusé, sans dire pourquoi');
  assert.equal(horairesOuverts(), '0', 'aucun horaire ouvert');
  t.diagnostic(`journal de la borne, compte désactivé : ${b.journal()}`);

  reactiver(u.borne);
  psql(`update public.profiles set etablissement_ids = array[${L(B)}] where id = ${L(u.borne.id)};`);
  assert.equal((await b.pointer()).raison, 'code_faux', 'retiré de la maison A : code refusé à la borne de A');
  psql(`update public.profiles set etablissement_ids = array[${L(A)}] where id = ${L(u.borne.id)};`);
  const retour = await b.pointer();
  assert.equal(retour.ok, true, `réactivé et rattaché, son code pointe de nouveau : ${JSON.stringify(retour)}`);
  assert.equal(horairesOuverts(), '1');
});

test('P0-B : après une réactivation, l\'ancien code de borne devrait être à renouveler', { todo: 'P0-B-20, constat : le code de pointage d\'un compte désactivé reste en base, inerte pendant la désactivation (pointer_borne lit actif) et de nouveau valable dès la réactivation ; la revue demande un code à renouveler, décision de Jérémy (révocation à la désactivation ou à la réactivation)' }, async () => {
  const x = await compteEssai('code-ancien', 'cuisinier', [A]);
  const b = borneEssai(x, 'code-ancien');
  desactiver(x);
  reactiver(x);
  const r = await b.pointer();
  assert.equal(r.ok, false, `l'ancien code pointe encore après la réactivation : ${JSON.stringify(r)}`);
});

test('P0-B : la borne devrait garder la personne d\'un geste refusé pour compte désactivé, afin de pouvoir le régulariser', { todo: 'P0-B-20, constat : un geste rejoué après la désactivation est refusé en « code_faux » et le journal de la borne ne garde ni la personne ni le motif ; la preuve du travail se perd. Lien direct avec C3 (journal des pointages refusés), décision de Jérémy' }, async () => {
  const x = await compteEssai('code-journal', 'cuisinier', [A]);
  const b = borneEssai(x, 'code-journal');
  desactiver(x);
  await b.pointer({ p_client_uuid: randomUUID(), p_event_at: new Date(Date.now() - 60 * 1000).toISOString() });
  assert.match(b.journal(), new RegExp(x.id), `journal de la borne : ${b.journal()}`);
});

// ── Migration ───────────────────────────────────────────────────────────────

const fichier = (nom) => new URL(`../../supabase/migrations/${nom}`, import.meta.url);
const MIGRATION = fichier('20261203_comptes_desactives.sql');
const RETOUR = fichier('20261203_comptes_desactives.rollback.sql');
// P0-B-24-CORRECTIF, étape 3, est posé par-dessus dans la base locale : il retire
// les policies de modification des deux journaux hors ligne (deux des vingt
// policies ci-dessous). La séquence le retire d'abord et le repose à la fin,
// dans la même transaction annulée.
const INVENTAIRE_24 = fichier('20261205d_inventaire_droits_gestes.sql');
const RETOUR_24 = fichier('20261205d_inventaire_droits_gestes.rollback.sql');

testSchema('migration : rejeu idempotent, retour arrière (l\'ancienne règle revient), rejeu du retour, reprise ; aucune donnée touchée', () => {
  const sansTransaction = (f) => fs.readFileSync(f, 'utf8').split(/\r?\n/).filter((l) => !/^\s*(begin|commit)\s*;\s*$/i.test(l)).join('\n');
  const POLICES = ['contrats_travail_select', 'pm_select', 'pm_update_read', 'pm_delete', 'appels_select',
    'users_can_write_own_settings', 'profile_contacts_read', 'profile_contacts_insert_own', 'profile_contacts_update_own',
    'profile_contacts_delete_own', 'profiles_self_update', 'pointages_offline_select_own',
    'inventaire_saisies_offline_insert_own', 'inventaire_saisies_offline_select_own', 'inventaire_saisies_offline_update_own',
    'inventaire_modifs_offline_insert_own', 'inventaire_modifs_offline_select_own', 'inventaire_modifs_offline_update_own',
    'messages_vocaux_select', 'messages_vocaux_delete'];
  const FONCTIONS = ['public.peut_pointer_pour(text,text)', 'public.pointer_arrivee(text)', 'public.pointer_depart(text)',
    'public.pointer_offline(text,text,timestamp with time zone,uuid,text)', 'public.echange_retirer(uuid)', 'public.appel_battement(uuid)'];
  // Policies qui exigent un compte actif, puis fonctions corrigées.
  const ETAT = `(select count(*) from pg_policies where policyname in (${POLICES.map(L).join(', ')})
      and (coalesce(qual, '') || coalesce(with_check, '')) like '%current_user_role() AS current_user_role) <> ''''::text%')
    || ':' || (select count(*) from unnest(array[${FONCTIONS.map(L).join(', ')}]) as f
      where pg_get_functiondef(f::regprocedure) ~ '(P0-B-20|s\\.user_id = current_user_id and user_can_access_etab)')`;
  const DONNEES = `(select count(*) || ':' || md5(coalesce(string_agg(id::text || sender_id || recipient_id || coalesce(read_at::text, ''), ',' order by id), '')) from public.private_messages)
    || '|' || (select count(*) || ':' || md5(coalesce(string_agg(id || user_id || coalesce(pointage_debut::text, '') || coalesce(pointage_fin::text, ''), ',' order by id), '')) from public.shifts)`;
  const moi = randomUUID();
  const autre = randomUUID();
  const shift = nouvelId('migration');
  // Ce que voit le compte désactivé : ses messages (RLS, rôle authenticated),
  // puis s'il peut pointer son horaire (peut_pointer_pour n'est exécutable que
  // par le propriétaire des fonctions : appelée après reset role, avec le même
  // jeton simulé).
  const vu = (etiquette) => `set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', ${L(moi)}, 'role', 'authenticated')::text, true);
select '${etiquette}_messages=' || (select count(*) from public.private_messages where recipient_id = ${L(moi)});
reset role;
select '${etiquette}_pointe=' || public.peut_pointer_pour(${L(moi)}, ${L(A)});
select set_config('request.jwt.claims', '', true);`;
  const vuPar = (r, etiquette) => `${r[`${etiquette}_messages`]}:${r[`${etiquette}_pointe`]}`;
  // Phase schéma (un fichier à la fois, après les tests comportementaux) : aucune
  // relance, un verrou mortel (40P01) fait échouer le test.
  const sortie = psql(`begin;
select 'avec_correctif=' || ${ETAT};
${sansTransaction(RETOUR_24)}
set local search_path to default;
insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif) values
  (${L(moi)}, ${L(`${MARQUE}-migration@essai.test`)}, 'Essai', 'migration', 'cuisinier', array[${L(A)}]::text[], true),
  (${L(autre)}, ${L(`${MARQUE}-migration-autre@essai.test`)}, 'Essai', 'migration autre', 'cuisinier', array[${L(A)}]::text[], true);
insert into public.private_messages (sender_id, recipient_id, message) values (${L(autre)}, ${L(moi)}, 'Essai migration');
insert into public.shifts (id, etablissement_id, user_id, date, debut, fin) values (${L(shift)}, ${L(A)}, ${L(moi)}, current_date, '09:00', '17:00');
update public.profiles set actif = false where id = ${L(moi)};
select 'depart=' || ${ETAT};
select 'donnees=' || ${DONNEES};
${sansTransaction(MIGRATION)}
select 'rejeu=' || ${ETAT};
${vu('avec')}
${sansTransaction(RETOUR)}
select 'retour=' || ${ETAT};
${vu('sans')}
${sansTransaction(RETOUR)}
select 'retour_rejeu=' || ${ETAT};
${sansTransaction(MIGRATION)}
select 'reprise=' || ${ETAT};
${vu('reprise_vu')}
update public.profiles set actif = true where id = ${L(moi)};
${vu('reactive')}
update public.profiles set actif = false where id = ${L(moi)};
select 'donnees_fin=' || ${DONNEES};
${sansTransaction(INVENTAIRE_24)}
set local search_path to default;
select 'reprise_correctif=' || ${ETAT};
rollback;`);
  const r = Object.fromEntries(sortie.split(/\r?\n/).map((l) => /^([a-z_]+)=(.*)$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]));
  assert.equal(r.avec_correctif, '18:6', 'base locale : P0-B-20 puis P0-B-24 (étape 3, journaux en insertion seule)');
  assert.equal(r.depart, '20:6', 'migration installée dans la base locale, P0-B-24 retiré');
  assert.equal(r.rejeu, '20:6');
  assert.equal(vuPar(r, 'avec'), '0:false', 'avec la migration, le compte désactivé ne lit plus ses messages et ne pointe plus');
  assert.equal(r.retour, '0:0');
  assert.equal(vuPar(r, 'sans'), '1:true', 'sans elle, il les lit et pointe (comportement d\'avant)');
  assert.equal(r.retour_rejeu, '0:0');
  assert.equal(r.reprise, '20:6');
  assert.equal(vuPar(r, 'reprise_vu'), '0:false', 'reprise : la garde revient');
  assert.equal(vuPar(r, 'reactive'), '1:true', 'réactivé, il retrouve ses messages et son pointage');
  assert.equal(r.donnees_fin, r.donnees, 'ni l\'aller ni le retour ne touchent aux messages ni aux horaires');
  assert.equal(r.reprise_correctif, r.avec_correctif, 'P0-B-24 reposé : état installé');
  assert.equal(psql(`select ${ETAT};`), r.avec_correctif, 'état d\'origine après l\'annulation');
  assert.equal(psql(`select count(*) from public.profiles where id in (${L(moi)}, ${L(autre)});`), '0');
});
