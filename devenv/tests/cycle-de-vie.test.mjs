// Cycle de vie des comptes (lot P0-B-01, 03.12.2026) : ce que la base garde
// quand une personne quitte l'équipe, par suppression ou par désactivation.
//
// Base locale seulement. Les essais sur les personas du jeu de données se font
// dans des transactions annulées (psql). Les essais par l'API, qui ne peuvent
// pas s'annuler, portent sur des comptes d'essai créés ici (adresse en MARQUE)
// et retirés à la fin avec l'historique d'essai qu'on leur a posé : les
// fichiers de test tournent en parallèle, les personas partagés ne sont
// jamais modifiés hors transaction.
//
// delete-user n'est pas exécutée : le runtime Edge local télécharge ses
// dépendances par le réseau. Ses appels sont rejoués dans le même ordre avec
// le client de service local (test de contrat) ; le parcours réel de la
// fonction n'est pas vérifié ici.
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { connecter, clientAnonyme, clientService, persona, psql, sqlTexte, testComportement as test, testSchema } from './outils.mjs';
import { MOT_DE_PASSE_LOCAL } from '../scripts/generer-donnees.mjs';

const A = 'etab-alpha';
const B = 'etab-beta';
const MARQUE = `essai-cycle-${Date.now().toString(36)}`;
const MIGRATION = new URL('../../supabase/migrations/20261203_historiques_rh_restrict.sql', import.meta.url);
const RETOUR = new URL('../../supabase/migrations/20261203_historiques_rh_restrict.rollback.sql', import.meta.url);
const DELETE_USER = new URL('../../supabase/functions/delete-user/index.ts', import.meta.url);

// Les sept clés d'historique passées en RESTRICT par la migration.
const RESTRICT = [
  ['shifts', 'user_id', 'shifts_user_id_fkey'],
  ['absences', 'user_id', 'absences_user_id_fkey'],
  ['contrats_travail', 'profile_id', 'contrats_travail_profile_id_fkey'],
  ['salaires_estimes', 'profile_id', 'salaires_estimes_profile_id_fkey'],
  ['points_mouvements', 'user_id', 'points_mouvements_user_id_fkey'],
  ['points_commandes', 'user_id', 'points_commandes_user_id_fkey'],
  ['passation_lectures', 'user_id', 'passation_lectures_user_id_fkey'],
];
const NOMS_RESTRICT = RESTRICT.map(([, , nom]) => nom);

// Clés vers profiles en CASCADE ou RESTRICT attendues après la migration
// (relevé local d'avant : 19 CASCADE, 20 NO ACTION, 35 SET NULL). Les trois
// clés de remplacement_demandes et remplacement_propositions viennent de RH-R1
// (20261205_rh_remplacement, origin/main, en production le 05.12.2026), en
// RESTRICT par leur propre migration (étape 0 de QA-P).
const CLES_ATTENDUES = [
  'absences.user_id:r', 'appels.appelant_id:c', 'appels.appele_id:c', 'caisse_prets_avis.destinataire:c',
  'contrats_travail.profile_id:r', 'passation_lectures.user_id:r', 'permissions_utilisateurs.user_id:c',
  'planning_groupe_membres.user_id:c', 'planning_masques.user_id:c', 'pointage_codes.user_id:c',
  'pointage_codes_refus.user_id:c', 'pointage_postes.user_id:c', 'points_commandes.user_id:r',
  'points_mouvements.user_id:r', 'private_messages.recipient_id:c', 'private_messages.sender_id:c',
  'profile_contacts.user_id:c', 'remplacement_demandes.absent_id:r', 'remplacement_demandes.remplacant_id:r',
  'remplacement_propositions.candidat_id:r', 'salaires_estimes.profile_id:r', 'shifts.user_id:r',
].join(',');

const c = {};
const essai = {};
const comptes = [];
let service;
let documentEssai = null;

const tableauSql = (v) => `array[${v.map(sqlTexte).join(', ')}]::text[]`;

/** Modes des sept clés, dans l'ordre des noms de contrainte (« rrrrrrr » après la migration). */
const TYPES = `(select string_agg(c.confdeltype::text, '' order by c.conname) from pg_constraint c
  where c.contype = 'f' and c.confrelid = 'public.profiles'::regclass and c.conname in (${NOMS_RESTRICT.map(sqlTexte).join(', ')}))`;
/** Empreinte du corps de handle_user_delete, fins de ligne ramenées à LF. */
const CORPS = `(select md5(replace(prosrc, E'\\r', '')) from pg_proc where oid = 'public.handle_user_delete()'::regprocedure)`;
const CORPS_SNAPSHOT = 'ffd278622ef64f823a03be4608400568';

/** Contenu de l'historique d'une personne : nombre de lignes et empreinte de leur contenu, table par table. */
const empreinteSql = (idSql) => `${RESTRICT.map(([t, col]) => `(select '${t}:' || count(*) || ':' || coalesce(md5(string_agg(row_to_json(x)::text, ',' order by x.id::text)), '-') from public.${t} x where x.${col} = ${idSql})`).join(` || ' ' || `)}
  || ' profil:' || (select count(*) from public.profiles where id = ${idSql})
  || ' auth:' || (select count(*) from auth.users where id::text = ${idSql})`;
const empreinte = (id) => psql(`select ${empreinteSql(sqlTexte(id))};`);
const compteDe = (emp, cle) => Number(new RegExp(`(?:^| )${cle}:(\\d+)`).exec(emp)?.[1]);

/** Valeurs « nom=valeur » d'une sortie psql ; les étiquettes de commande (BEGIN, INSERT 0 1...) sont écartées. */
function releve(sortie) {
  const r = {};
  for (const l of sortie.split(/\r?\n/)) {
    const m = /^([a-z_0-9]+)=(.*)$/.exec(l);
    if (m) r[m[1]] = m[2];
  }
  return r;
}

/** Fonctions d'essai de la session psql : elles rendent le refus au lieu de le lever. */
const FONCTIONS_ESSAI = `
create function pg_temp.essai_suppression(p_id text) returns text language plpgsql as $f$
declare v text;
begin
  delete from public.profiles where id = p_id;
  return case when found then 'supprime' else 'absent' end;
exception when foreign_key_violation then
  get stacked diagnostics v = constraint_name;
  return 'refus:' || v;
end $f$;
create function pg_temp.essai_suppression_auth(p_id uuid) returns text language plpgsql as $f$
declare m text;
begin
  delete from auth.users where id = p_id;
  return case when found then 'supprime' else 'absent' end;
exception when foreign_key_violation then
  get stacked diagnostics m = message_text;
  return 'refus:' || m;
end $f$;`;

/** Texte d'une migration sans ses lignes begin; et commit;, pour la jouer dans une transaction annulée. */
const sansTransaction = (fichier) => fs.readFileSync(fichier, 'utf8').split(/\r?\n/)
  .filter((l) => !/^\s*(begin|commit)\s*;\s*$/i.test(l)).join('\n');

/** Garde des essais par l'API : sans les clés en RESTRICT, une suppression partirait pour de bon. */
function exigerRestrict() {
  const t = psql(`select ${TYPES};`);
  if (t !== 'rrrrrrr') throw new Error(`clés d'historique hors RESTRICT (${t}) : essai par l'API arrêté avant toute suppression`);
}

async function compter(client, table, filtres) {
  let q = client.from(table).select('id', { count: 'exact', head: true });
  for (const [k, v] of Object.entries(filtres)) q = q.eq(k, v);
  const { count, error } = await q;
  if (error) throw new Error(`${table} : ${error.message}`);
  return count ?? 0;
}

/** Compte d'essai : compte Auth local (si demandé), profil, et session ouverte (si demandée). */
async function creerCompte(nom, role, etabs, { auth = true, connexion = true } = {}) {
  const email = `${MARQUE}-${nom}@essai.test`;
  let id = crypto.randomUUID();
  if (auth) {
    const { data, error } = await service.auth.admin.createUser({ email, password: MOT_DE_PASSE_LOCAL, email_confirm: true });
    if (error) throw new Error(`compte d'essai ${nom} : ${error.message}`);
    id = data.user.id;
  }
  comptes.push({ id, auth });
  psql(`insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif)
    values (${sqlTexte(id)}, ${sqlTexte(email)}, 'Essai', ${sqlTexte(nom)}, ${sqlTexte(role)}, ${tableauSql(etabs)}, true);`);
  let client = null;
  if (connexion) {
    client = clientAnonyme();
    const { error } = await client.auth.signInWithPassword({ email, password: MOT_DE_PASSE_LOCAL });
    if (error) throw new Error(`connexion du compte d'essai ${nom} : ${error.message}`);
  }
  return { id, email, client };
}

/** Historique d'essai : n horaires passés (un sur deux pointé), une absence acceptée, un contrat. */
function poserHistorique(id, etab, n) {
  psql(`insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, pointage_debut, pointage_fin, note)
      select gen_random_uuid()::text, ${sqlTexte(etab)}, ${sqlTexte(id)}, current_date - g, '08:00', '16:00',
             case when g % 2 = 0 then time '08:02' end, case when g % 2 = 0 then time '16:05' end, ${sqlTexte(MARQUE)}
        from generate_series(1, ${n}) g;
    insert into public.absences (etablissement_id, user_id, motif, date_debut, date_fin, statut)
      values (${sqlTexte(etab)}, ${sqlTexte(id)}, 'conge', current_date - 30, current_date - 28, 'acceptee');
    insert into public.contrats_travail (etablissement_id, profile_id, debut)
      values (${sqlTexte(etab)}, ${sqlTexte(id)}, current_date - 200);`);
}

before(async () => {
  service = clientService();
  for (const cle of ['consultant', 'patron_alpha', 'gouvernante_beta']) c[cle] = await connecter(cle);
  c.anonyme = clientAnonyme();

  essai.cuisinier = await creerCompte('cuisinier', 'cuisinier', [A]);
  poserHistorique(essai.cuisinier.id, A, 6);
  essai.femmeDeChambre = await creerCompte('femme-de-chambre', 'femme_de_chambre', [B], { auth: false, connexion: false });
  poserHistorique(essai.femmeDeChambre.id, B, 6);
  essai.reception = await creerCompte('reception', 'receptionniste', [B]);
  essai.multisite = await creerCompte('multisite', 'cuisinier', [A, B]);
  poserHistorique(essai.multisite.id, A, 4);
  poserHistorique(essai.multisite.id, B, 4);
  essai.libre = await creerCompte('libre', 'cuisinier', [A], { connexion: false });
  essai.contrat = await creerCompte('contrat', 'cuisinier', [A], { connexion: false });

  documentEssai = `${A}/${MARQUE}-fiche.pdf`;
  const { error } = await service.storage.from('documents').upload(documentEssai, Buffer.from('%PDF-1.4\n% essai cycle de vie\n'), { contentType: 'application/pdf' });
  if (error) throw new Error(`fichier d'essai : ${error.message}`);
  // P0-B-23 : un fichier sans ligne de public.documents est fermé ; le document est enregistré.
  psql(`insert into public.documents (id, etablissement_id, type, nom, storage_path, mime_type)
    values (${sqlTexte(`${MARQUE}-fiche`)}, ${sqlTexte(A)}, 'file', 'fiche.pdf', ${sqlTexte(documentEssai)}, 'application/pdf');`);
});

after(async () => {
  // Retrait des comptes d'essai et de l'historique d'essai posé par ce fichier
  // (base locale ; aucune donnée du jeu de personas n'est visée).
  if (comptes.length) {
    const ids = comptes.map((x) => sqlTexte(x.id)).join(', ');
    psql(`delete from public.bornes_pointage where nom like ${sqlTexte(`${MARQUE}%`)};
      delete from public.shifts where user_id in (${ids});
      delete from public.absences where user_id in (${ids});
      delete from public.contrats_travail where profile_id in (${ids});
      delete from public.points_mouvements where user_id in (${ids});
      delete from public.profiles where id in (${ids});`);
    for (const x of comptes.filter((y) => y.auth)) await service.auth.admin.deleteUser(x.id);
  }
  if (documentEssai) await service.storage.from('documents').remove([documentEssai]);
  psql(`delete from public.documents where id like ${sqlTexte(`${MARQUE}%`)};
    do $$ begin if to_regclass('public.documents_fichiers_retires') is not null then delete from public.documents_fichiers_retires where storage_path like ${sqlTexte(`%${MARQUE}%`)}; end if; end $$;`);
  const motif = sqlTexte(`${MARQUE}%`);
  const restes = psql(`select (select count(*) from public.profiles where email like ${motif})
    + (select count(*) from auth.users where email like ${motif})
    + (select count(*) from public.bornes_pointage where nom like ${motif})
    + (select count(*) from storage.objects where name like ${sqlTexte(`%${MARQUE}%`)});`);
  assert.equal(restes, '0', 'comptes, bornes et fichiers d\'essai retirés');
});

// ---------------------------------------------------------------------------
// Catalogue
// ---------------------------------------------------------------------------

test('cycle de vie : les sept clés d\'historique sont en RESTRICT, les réglages courants restent en CASCADE', () => {
  const cles = psql(`select string_agg(x, ',' order by x) from (
    select c.conrelid::regclass::text || '.' || a.attname || ':' || c.confdeltype::text as x
      from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f' and c.confrelid = 'public.profiles'::regclass and c.confdeltype in ('c', 'r')) t;`);
  assert.equal(cles, CLES_ATTENDUES);
  // SET NULL et NO ACTION inchangés. RESTRICT : les sept clés de la migration
  // et les trois de RH-R1 (CLES_ATTENDUES).
  assert.equal(psql(`select string_agg(confdeltype::text || count, ',' order by confdeltype) from (
    select confdeltype, count(*) from pg_constraint where contype = 'f' and confrelid = 'public.profiles'::regclass group by 1) t;`), 'a20,c12,n35,r10');
  assert.equal(psql(`select position('P0-B-01 : historique RH conservé' in prosrc) > 0 and position('WHEN foreign_key_violation THEN' in prosrc) > 0
    from pg_proc where oid = 'public.handle_user_delete()'::regprocedure;`), 't');
});

// ---------------------------------------------------------------------------
// Suppression en SQL, dans des transactions annulées
// ---------------------------------------------------------------------------

const LIGNE = {
  shifts: (id) => `insert into public.shifts (id, etablissement_id, user_id, date, debut, fin) values (gen_random_uuid()::text, '${A}', ${id}, current_date - 3, '08:00', '16:00');`,
  absences: (id) => `insert into public.absences (etablissement_id, user_id, motif, date_debut, date_fin, statut) values ('${A}', ${id}, 'conge', current_date - 10, current_date - 8, 'acceptee');`,
  contrats_travail: (id) => `insert into public.contrats_travail (etablissement_id, profile_id, debut) values ('${A}', ${id}, current_date - 100);`,
  salaires_estimes: (id) => `insert into public.salaires_estimes (etablissement_id, profile_id, mode, montant, debut) values ('${A}', ${id}, 'mensuel', 5200, current_date - 100);`,
  points_mouvements: (id) => `insert into public.points_mouvements (etablissement_id, user_id, points, sens, libelle) values ('${A}', ${id}, 10, 'credit', 'essai P0-B-01');`,
  points_commandes: (id) => {
    const k = crypto.randomUUID();
    return `insert into public.points_cadeaux (id, etablissement_id, nom, cout) values ('${k}', '${A}', 'Essai P0-B-01', 100);
      insert into public.points_commandes (etablissement_id, user_id, cadeau_id, cout) values ('${A}', ${id}, '${k}', 100);`;
  },
  passation_lectures: (id) => {
    const p = crypto.randomUUID();
    return `insert into public.passations (id, etablissement_id, pole, jour, contenu) values ('${p}', '${A}', 'cuisine', current_date, 'Essai P0-B-01');
      insert into public.passation_lectures (etablissement_id, passation_id, user_id) values ('${A}', '${p}', ${id});`;
  },
};

test('suppression : chaque table d\'historique, seule, fait refuser la suppression du profil, contenu intact', () => {
  for (const [table, , contrainte] of RESTRICT) {
    const id = sqlTexte(`${MARQUE}-sql-${table}`);
    const r = releve(psql(`begin;
${FONCTIONS_ESSAI}
insert into public.profiles (id, email, role, etablissement_ids) values (${id}, ${sqlTexte(`${MARQUE}-sql-${table}@essai.test`)}, 'cuisinier', ${tableauSql([A])});
${LIGNE[table](id)}
select 'avant=' || ${empreinteSql(id)};
select 'essai=' || pg_temp.essai_suppression(${id});
select 'apres=' || ${empreinteSql(id)};
rollback;`));
    assert.equal(r.essai, `refus:${contrainte}`, table);
    assert.equal(compteDe(r.avant, table), 1, `${table} : une ligne posée`);
    assert.equal(r.apres, r.avant, `${table} : profil et historique inchangés`);
  }
});

test('suppression : un compte sans historique se supprime, ses réglages courants partent avec lui', () => {
  const id = sqlTexte(`${MARQUE}-sql-reglages`);
  const restes = `(select count(*) from public.permissions_utilisateurs where user_id = ${id})
    + (select count(*) from public.pointage_codes where user_id = ${id})
    + (select count(*) from public.pointage_codes_refus where user_id = ${id})
    + (select count(*) from public.profile_contacts where user_id = ${id})`;
  const r = releve(psql(`begin;
${FONCTIONS_ESSAI}
insert into public.profiles (id, email, role, etablissement_ids) values (${id}, ${sqlTexte(`${MARQUE}-sql-reglages@essai.test`)}, 'cuisinier', ${tableauSql([A])});
insert into public.permissions_utilisateurs (user_id, perms) values (${id}, '{"manage:planning": false}');
insert into public.pointage_codes (user_id, etablissement_id, code_empreinte) values (${id}, '${A}', public.pointage_empreinte('${A}:' || ${id}));
insert into public.pointage_codes_refus (user_id, etablissement_id) values (${id}, '${A}');
insert into public.profile_contacts (user_id) values (${id});
select 'avant=' || ${restes};
select 'essai=' || pg_temp.essai_suppression(${id});
select 'apres=' || ${restes} || ',' || (select count(*) from public.profiles where id = ${id});
rollback;`));
  assert.equal(r.avant, '4');
  assert.equal(r.essai, 'supprime');
  assert.equal(r.apres, '0,0');
});

test('suppression : refusée pour les personas qui ont un historique (cuisine, réception, gouvernante, étages), contenu intact', () => {
  for (const cle of ['cuisinier_alpha', 'receptionniste_beta', 'gouvernante_beta', 'femme_de_chambre_beta']) {
    const p = persona(cle);
    const id = sqlTexte(p.id);
    // Le cuisinier d'Alpha reçoit aussi une ligne dans les quatre tables que le jeu de données laisse vides.
    const ajouts = cle === 'cuisinier_alpha'
      ? ['salaires_estimes', 'points_mouvements', 'points_commandes', 'passation_lectures'].map((t) => LIGNE[t](id)).join('\n')
      : '';
    const r = releve(psql(`begin;
${FONCTIONS_ESSAI}
${ajouts}
select 'avant=' || ${empreinteSql(id)};
select 'essai=' || pg_temp.essai_suppression(${id});
select 'apres=' || ${empreinteSql(id)};
rollback;`));
    assert.match(r.essai || '', /^refus:/, `${cle} : ${r.essai}`);
    assert.ok(NOMS_RESTRICT.includes(r.essai.slice('refus:'.length)), `${cle} : refus par ${r.essai}`);
    assert.ok(compteDe(r.avant, 'shifts') > 0 && compteDe(r.avant, 'contrats_travail') > 0, `${cle} a un historique : ${r.avant}`);
    if (cle === 'cuisinier_alpha') {
      for (const [t] of RESTRICT) assert.ok(compteDe(r.avant, t) > 0, `${cle} : ${t} rempli`);
    }
    assert.match(r.avant, / profil:1 auth:1$/);
    assert.equal(r.apres, r.avant, `${cle} : historique avant ${r.avant}, après ${r.apres}`);
  }
});

testSchema('témoin : avec les clés en CASCADE (état d\'avant la migration), la même suppression effaçait l\'historique', () => {
  const id = sqlTexte(persona('cuisinier_alpha').id);
  const r = releve(psql(`begin;
${FONCTIONS_ESSAI}
${sansTransaction(RETOUR)}
select 'types=' || ${TYPES};
select 'avant=' || ${empreinteSql(id)};
select 'essai=' || pg_temp.essai_suppression(${id});
select 'apres=' || ${empreinteSql(id)};
rollback;`));
  assert.equal(r.types, 'ccccccc');
  assert.ok(compteDe(r.avant, 'shifts') > 0);
  assert.equal(r.essai, 'supprime');
  for (const [t] of RESTRICT) assert.equal(compteDe(r.apres, t), 0, `${t} effacé en cascade`);
  assert.equal(psql(`select ${TYPES};`), 'rrrrrrr', 'transaction annulée : RESTRICT toujours en place');
  assert.equal(empreinte(persona('cuisinier_alpha').id), r.avant, 'historique du persona intact après l\'annulation');
});

testSchema('retour arrière local : rejeu idempotent, retour à CASCADE et au corps du snapshot, reprise ; aucune donnée rendue', () => {
  const r = releve(psql(`begin;
select 'depart=' || ${TYPES} || ':' || ${CORPS};
${sansTransaction(MIGRATION)}
select 'rejeu=' || ${TYPES};
${sansTransaction(RETOUR)}
select 'retour=' || ${TYPES} || ':' || ${CORPS};
select 'commentaire=' || coalesce(obj_description('public.handle_user_delete()'::regprocedure, 'pg_proc'), 'aucun');
${sansTransaction(RETOUR)}
select 'retour_rejeu=' || ${TYPES};
${sansTransaction(MIGRATION)}
select 'reprise=' || ${TYPES} || ':' || (select position('P0-B-01 : historique RH conservé' in prosrc) > 0 from pg_proc where oid = 'public.handle_user_delete()'::regprocedure);
rollback;`));
  assert.match(r.depart, /^rrrrrrr:/);
  assert.notEqual(r.depart.split(':')[1], CORPS_SNAPSHOT, 'corps de la migration en place');
  assert.equal(r.rejeu, 'rrrrrrr');
  assert.equal(r.retour, `ccccccc:${CORPS_SNAPSHOT}`);
  assert.equal(r.commentaire, 'aucun');
  assert.equal(r.retour_rejeu, 'ccccccc');
  assert.equal(r.reprise, 'rrrrrrr:true');
  assert.equal(psql(`select ${TYPES} || ':' || ${CORPS};`), r.depart, 'état d\'origine après l\'annulation');
  // Limite écrite dans le fichier : le retour arrière ne récupère aucune donnée.
  assert.match(fs.readFileSync(RETOUR, 'utf8'), /LIMITE : un retour arrière de schéma ne récupère aucune donnée/);
});

// ---------------------------------------------------------------------------
// Suppression d'un compte Auth (déclencheur on_auth_user_deleted)
// ---------------------------------------------------------------------------

const declencheur = (moment) => `create trigger on_auth_user_deleted ${moment} delete on auth.users for each row execute function public.handle_user_delete();`;

testSchema('compte Auth supprimé directement : refusé s\'il porte un historique, accepté sinon (déclencheur avant ou après)', () => {
  // Le déclencheur n'existe pas dans la base reconstruite (il est documenté en
  // production) : il est posé dans la transaction annulée, aux deux moments possibles.
  const cuisinier = persona('cuisinier_alpha').id;
  for (const moment of ['before', 'after']) {
    const r = releve(psql(`begin;
${FONCTIONS_ESSAI}
${declencheur(moment)}
select 'avant=' || ${empreinteSql(sqlTexte(cuisinier))};
select 'historique=' || pg_temp.essai_suppression_auth(${sqlTexte(cuisinier)}::uuid);
select 'apres=' || ${empreinteSql(sqlTexte(cuisinier))};
select 'libre=' || pg_temp.essai_suppression_auth(${sqlTexte(essai.libre.id)}::uuid);
select 'libre_apres=' || (select count(*) from public.profiles where id = ${sqlTexte(essai.libre.id)}) || ',' || (select count(*) from auth.users where id::text = ${sqlTexte(essai.libre.id)});
rollback;`));
    assert.match(r.historique || '', /^refus:Compte .* désactivez-le plutôt que de le supprimer\.$/, `${moment} : ${r.historique}`);
    assert.equal(r.apres, r.avant, `${moment} : compte Auth, profil et historique restent`);
    assert.equal(r.libre, 'supprime', moment);
    assert.equal(r.libre_apres, '0,0', `${moment} : compte sans historique, profil retiré par le déclencheur`);
  }
  assert.match(empreinte(essai.libre.id), / profil:1 auth:1$/, 'transaction annulée');
});

testSchema('témoin : sans le changement de handle_user_delete, le compte Auth partait et le profil restait seul', () => {
  const ancienCorps = /create or replace function public\.handle_user_delete\(\)[\s\S]*?\$\$;/i.exec(fs.readFileSync(RETOUR, 'utf8'))?.[0];
  assert.ok(ancienCorps, 'corps du snapshot lu dans le retour arrière');
  const cuisinier = sqlTexte(persona('cuisinier_alpha').id);
  const r = releve(psql(`begin;
${FONCTIONS_ESSAI}
${ancienCorps}
${declencheur('after')}
select 'avant=' || ${empreinteSql(cuisinier)};
select 'essai=' || pg_temp.essai_suppression_auth(${cuisinier}::uuid);
select 'apres=' || ${empreinteSql(cuisinier)};
rollback;`));
  assert.equal(r.essai, 'supprime', 'l\'ancien corps avale le refus');
  assert.match(r.apres, / profil:1 auth:0$/, `profil orphelin : ${r.apres}`);
  assert.equal(r.apres.replace(/ auth:0$/, ''), r.avant.replace(/ auth:1$/, ''), 'historique gardé, mais le compte de connexion est parti');
});

// ---------------------------------------------------------------------------
// Suppression par l'application
// ---------------------------------------------------------------------------

test('repli du front (suppression du profil par l\'API) : refusé avec 23503 pour un compte qui a un historique, base inchangée', async () => {
  exigerRestrict();
  const id = persona('cuisinier_alpha').id;
  const avant = empreinte(id);
  // Même requête que deleteUserViaEdge (src/services/legacySupabase.js) après un échec de l'Edge Function.
  const { data, error } = await c.consultant.from('profiles').delete().eq('id', id).select('id');
  assert.equal(error?.code, '23503', JSON.stringify(error));
  assert.equal(data, null);
  assert.match(`Suppression impossible : ${error.message}`, /foreign key constraint "(shifts|absences|contrats_travail)_/);
  assert.equal(empreinte(id), avant);
  // Un patron n'a aucun droit de suppression sur profiles : 0 ligne, sans erreur.
  const patron = await c.patron_alpha.from('profiles').delete().eq('id', id).select('id');
  assert.equal(patron.error, null);
  assert.deepEqual(patron.data, []);
  assert.equal(empreinte(id), avant);
});

test('repli du front : un profil sans historique se supprime toujours', async () => {
  exigerRestrict();
  const id = `${MARQUE}-api-sans-historique`;
  psql(`insert into public.profiles (id, email, role, etablissement_ids) values (${sqlTexte(id)}, ${sqlTexte(`${id}@essai.test`)}, 'cuisinier', ${tableauSql([A])});`);
  try {
    const { data, error } = await c.consultant.from('profiles').delete().eq('id', id).select('id');
    assert.equal(error, null);
    assert.deepEqual(data, [{ id }]);
    assert.equal(psql(`select count(*) from public.profiles where id = ${sqlTexte(id)};`), '0');
  } finally {
    psql(`delete from public.profiles where id = ${sqlTexte(id)};`);
  }
});

test('contrat de delete-user : profil d\'abord, refus 23503 avant toute suppression du compte Auth', async () => {
  exigerRestrict();
  const source = fs.readFileSync(DELETE_USER, 'utf8');
  const iProfil = source.indexOf(".from('profiles').delete().eq('id', userId)");
  const iRefus = source.indexOf("delProfErr.code === '23503'");
  const i409 = source.indexOf('}, 409);', iRefus);
  const iAuth = source.indexOf('admin.auth.admin.deleteUser(userId)');
  assert.ok(iProfil > 0 && iRefus > iProfil && i409 > iRefus && iAuth > i409, 'ordre des appels de delete-user');

  // Rejeu avec le client de service local : compte qui a un historique.
  const cuisinier = persona('cuisinier_alpha').id;
  const avant = empreinte(cuisinier);
  const refus = await service.from('profiles').delete().eq('id', cuisinier);
  assert.equal(refus.error?.code, '23503', 'la fonction répondrait 409 « Désactivez-le plutôt que de le supprimer »');
  const authCuisinier = await service.auth.admin.getUserById(cuisinier);
  assert.equal(authCuisinier.data?.user?.id, cuisinier, 'compte Auth intact (deleteUser jamais atteint)');
  assert.equal(empreinte(cuisinier), avant);

  // Compte d'essai sans historique : profil, puis compte Auth.
  const libre = essai.contrat.id;
  const profil = await service.from('profiles').delete().eq('id', libre);
  assert.equal(profil.error, null);
  const compte = await service.auth.admin.deleteUser(libre);
  assert.equal(compte.error, null);
  assert.match(empreinte(libre), / profil:0 auth:0$/);
});

// ---------------------------------------------------------------------------
// Désactivation
// ---------------------------------------------------------------------------

test('désactivation : la session ouverte perd données, fonctions et fichiers ; l\'historique reste à la direction', async () => {
  const u = essai.cuisinier;
  const actif = () => psql(`select actif from public.profiles where id = ${sqlTexte(u.id)};`);
  // Témoins positifs, même session.
  assert.ok(await compter(u.client, 'shifts', { etablissement_id: A }) > 0);
  assert.equal((await u.client.rpc('current_user_role')).data, 'cuisinier');
  assert.equal((await u.client.rpc('user_can_access_etab', { etab_id: A })).data, true);
  assert.equal((await u.client.storage.from('documents').download(documentEssai)).error, null, 'fichier lu avant');
  const historique = empreinte(u.id);

  // Geste de l'écran Rôles : le consultant passe le compte en inactif.
  const desactive = await c.consultant.from('profiles').update({ actif: false }).eq('id', u.id).select('id');
  assert.equal(desactive.error, null);
  assert.equal(desactive.data?.length, 1);
  assert.equal(actif(), 'f');

  // Même session, jeton toujours valide.
  assert.equal(await compter(u.client, 'shifts', { etablissement_id: A }), 0);
  // Résidu relevé par la livraison P0-B-01 (la branche personnelle de
  // contrats_travail_select ne regardait pas actif), fermé par P0-B-20
  // (20261203_comptes_desactives) : un compte désactivé ne lit plus son contrat.
  assert.equal(await compter(u.client, 'contrats_travail', { profile_id: u.id }), 0, 'son propre contrat non plus');
  assert.equal(await compter(u.client, 'absences', { user_id: u.id }), 0, 'ses absences non');
  assert.equal((await u.client.rpc('current_user_role')).data, '');
  assert.equal((await u.client.rpc('user_can_access_etab', { etab_id: A })).data, false);
  assert.ok((await u.client.storage.from('documents').download(documentEssai)).error, 'fichier refusé après');
  // Depuis P0-B-20, profiles_self_update exige un compte actif : la ligne n'est
  // plus visible pour la modification (zéro ligne, sans erreur) ; avant, le
  // déclencheur profiles_verrou_champs_sensibles refusait en 42501.
  const auto = await u.client.from('profiles').update({ actif: true }).eq('id', u.id).select('id');
  assert.equal(auto.error, null, `réactivation par soi-même : ${JSON.stringify(auto.error)}`);
  assert.equal(auto.data?.length, 0, 'réactivation par soi-même : aucune ligne modifiée');
  assert.equal(actif(), 'f', 'toujours inactif');
  assert.equal(empreinte(u.id), historique, 'désactiver ne touche pas à l\'historique');

  // La direction garde l'historique de l'ancien collaborateur et peut le corriger.
  const { data: horaires } = await c.patron_alpha.from('shifts').select('id').eq('user_id', u.id).order('id');
  assert.equal(horaires?.length, compteDe(historique, 'shifts'));
  assert.equal(await compter(c.patron_alpha, 'absences', { user_id: u.id }), 1);
  assert.equal(await compter(c.patron_alpha, 'contrats_travail', { profile_id: u.id }), 1);
  const maj = await c.patron_alpha.from('shifts').update({ note: 'corrigé après le départ' }).eq('id', horaires[0].id).select('id');
  assert.equal(maj.data?.length, 1);
  assert.equal(psql(`select note from public.shifts where id = ${sqlTexte(horaires[0].id)};`), 'corrigé après le départ');

  // Réactivation par le consultant : l'accès revient (c'est bien actif qui ferme).
  await c.consultant.from('profiles').update({ actif: true }).eq('id', u.id);
  assert.ok(await compter(u.client, 'shifts', { etablissement_id: A }) > 0);
  assert.equal(await compter(u.client, 'contrats_travail', { profile_id: u.id }), 1, 'réactivé, il relit son contrat');
});

test('rôles hôteliers : la gouvernante garde le planning d\'une femme de chambre désactivée ; la réception désactivée perd l\'accès', async () => {
  exigerRestrict();
  const fdc = essai.femmeDeChambre;
  const desactive = await c.consultant.from('profiles').update({ actif: false }).eq('id', fdc.id).select('id');
  assert.equal(desactive.data?.length, 1);

  const { data: horaires } = await c.gouvernante_beta.from('shifts').select('id').eq('user_id', fdc.id).order('id');
  assert.equal(horaires?.length, 6, 'planning de l\'ancienne femme de chambre lu par la gouvernante');
  assert.equal(await compter(c.gouvernante_beta, 'absences', { user_id: fdc.id }), 1);
  assert.equal(await compter(c.gouvernante_beta, 'contrats_travail', { profile_id: fdc.id }), 1);
  const maj = await c.gouvernante_beta.from('shifts').update({ note: 'heures corrigées par la gouvernante' }).eq('id', horaires[0].id).select('id');
  assert.equal(maj.error, null);
  assert.equal(maj.data?.length, 1);
  assert.equal(psql(`select note from public.shifts where id = ${sqlTexte(horaires[0].id)};`), 'heures corrigées par la gouvernante');

  const historique = empreinte(fdc.id);
  const suppression = await c.consultant.from('profiles').delete().eq('id', fdc.id).select('id');
  assert.equal(suppression.error?.code, '23503');
  assert.equal(empreinte(fdc.id), historique);

  const r = essai.reception;
  assert.ok(await compter(r.client, 'shifts', { etablissement_id: B }) > 0);
  assert.equal((await r.client.rpc('user_can_access_etab', { etab_id: B })).data, true);
  await c.consultant.from('profiles').update({ actif: false }).eq('id', r.id);
  assert.equal(await compter(r.client, 'shifts', { etablissement_id: B }), 0);
  assert.equal((await r.client.rpc('user_can_access_etab', { etab_id: B })).data, false);
  assert.equal((await r.client.rpc('current_user_role')).data, '');
});

test('multisite : quitter Alpha ferme Alpha (données et borne) et garde Bêta ; l\'historique d\'Alpha reste à Alpha', async () => {
  exigerRestrict();
  const m = essai.multisite;
  const code = String(1000 + crypto.randomInt(9000));
  const jetons = {};
  for (const etab of [A, B]) {
    jetons[etab] = crypto.randomBytes(32).toString('hex');
    psql(`insert into public.bornes_pointage (etablissement_id, nom, jeton_empreinte)
      values (${sqlTexte(etab)}, ${sqlTexte(`${MARQUE}-${etab}`)}, public.pointage_empreinte(${sqlTexte(jetons[etab])}));
      insert into public.pointage_codes (user_id, etablissement_id, code_empreinte)
      values (${sqlTexte(m.id)}, ${sqlTexte(etab)}, public.pointage_empreinte(${sqlTexte(`${etab}:${code}`)}));`);
  }
  const pointer = async (etab) => (await c.anonyme.rpc('pointer_borne', { p_jeton: jetons[etab], p_code: code })).data;
  const historiqueAlpha = () => psql(`select count(*) || ':' || md5(string_agg(row_to_json(s)::text, ',' order by s.id)) from public.shifts s
    where s.user_id = ${sqlTexte(m.id)} and s.etablissement_id = '${A}';`);

  assert.ok(await compter(m.client, 'shifts', { etablissement_id: A }) > 0);
  assert.ok(await compter(m.client, 'shifts', { etablissement_id: B }) > 0);
  const arrivee = await pointer(A);
  assert.equal(arrivee?.ok, true, `borne d'Alpha avant le départ : ${JSON.stringify(arrivee)}`);
  const alphaAvant = historiqueAlpha();

  // Départ d'Alpha : le consultant retire la maison du profil.
  const depart = await c.consultant.from('profiles').update({ etablissement_ids: [B] }).eq('id', m.id).select('etablissement_ids');
  assert.deepEqual(depart.data?.[0]?.etablissement_ids, [B]);

  assert.equal(await compter(m.client, 'shifts', { etablissement_id: A }), 0, 'Alpha fermée');
  assert.ok(await compter(m.client, 'shifts', { etablissement_id: B }) > 0, 'Bêta gardée');
  assert.equal((await m.client.rpc('user_can_access_etab', { etab_id: A })).data, false);
  assert.equal((await m.client.rpc('user_can_access_etab', { etab_id: B })).data, true);
  assert.equal((await pointer(A))?.raison, 'code_faux', 'borne d\'Alpha refuse le code');
  const bornesBeta = await pointer(B);
  assert.equal(bornesBeta?.ok, true, `borne de Bêta accepte : ${JSON.stringify(bornesBeta)}`);

  assert.equal(historiqueAlpha(), alphaAvant, 'historique d\'Alpha intact');
  assert.equal(`${await compter(c.patron_alpha, 'shifts', { user_id: m.id })}`, alphaAvant.split(':')[0], 'lu par le patron d\'Alpha');
  // Le patron d'Alpha corrige encore un horaire passé de la personne partie
  // (à garder vert par P0-B-02 : contrôler la personne visée seulement quand elle change).
  const { data: passes } = await c.patron_alpha.from('shifts').select('id').eq('user_id', m.id).lt('date', new Date().toISOString().slice(0, 10)).order('id').limit(1);
  const correction = await c.patron_alpha.from('shifts').update({ note: 'corrigé après le départ d\'Alpha' }).eq('id', passes?.[0]?.id).select('id');
  assert.equal(correction.data?.length, 1, `correction après le départ : ${JSON.stringify(correction.error)}`);
  assert.equal(psql(`select note from public.shifts where id = ${sqlTexte(passes[0].id)};`), 'corrigé après le départ d\'Alpha');

  // Départ complet : désactivation, la borne de Bêta refuse aussi.
  await c.consultant.from('profiles').update({ actif: false }).eq('id', m.id);
  assert.equal((await pointer(B))?.raison, 'code_faux', 'borne de Bêta refuse un compte inactif');
  const suppression = await c.consultant.from('profiles').delete().eq('id', m.id).select('id');
  assert.equal(suppression.error?.code, '23503');
});
