// Reproductions locales du lot P0-B1 (dossier de lancement du 03.12.2026,
// docs/human-intelligence/P0-B1-PLAN-2026-12-03.md). Rien n'est corrigé ici.
//
// Deux sortes de tests :
// - « P0-B : ... » marqués todo : ils décrivent l'état attendu et échouent
//   aujourd'hui. Ils restent visibles dans le bilan jusqu'au correctif réel ;
//   ils ne deviennent de vrais tests qu'une fois le défaut corrigé.
// - Les autres passent aujourd'hui et doivent continuer de passer après les
//   correctifs : ils gardent les comportements légitimes et les constats sur
//   lesquels le plan s'appuie (pg_net non exposé par l'API, appelants connus).
//
// Les écritures passent par la base locale seulement : transaction annulée
// pour les essais en SQL, remise en état immédiate pour les essais par l'API.
import { before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { connecter, clientAnonyme, persona, psql, sqlTexte, testComportement as test, testSchema } from './outils.mjs';
import { verdictPreview } from '../../scripts/garde-preview.mjs';

const A = 'etab-alpha';
const c = {};

before(async () => {
  for (const cle of ['consultant', 'patron_alpha', 'cuisinier_alpha']) c[cle] = await connecter(cle);
  c.anonyme = clientAnonyme();
});

/** Lignes « a,b,c » d'une sortie psql (les étiquettes BEGIN, DELETE, ROLLBACK sont écartées). */
const lignesChiffrees = (sortie) => sortie.split(/\r?\n/).filter((l) => /^\d+(,\d+)*$/.test(l));

// ---------------------------------------------------------------------------
// P0-B-01 : historiques RH à la suppression d'un compte
// ---------------------------------------------------------------------------

// Corrigé par P0-B-01 (migration 20261203_historiques_rh_restrict) : la
// suppression est refusée, l'historique reste. Détail : cycle-de-vie.test.mjs.
test('supprimer un compte qui a un historique est refusé : horaires, pointages, absences et contrats restent (P0-B-01)', () => {
  const id = sqlTexte(persona('cuisinier_alpha').id);
  const compte = `select (select count(*) from public.shifts where user_id = ${id})
    || ',' || (select count(*) from public.shifts where user_id = ${id} and pointage_debut is not null)
    || ',' || (select count(*) from public.absences where user_id = ${id})
    || ',' || (select count(*) from public.contrats_travail where profile_id = ${id})
    || ',' || (select count(*) from public.profiles where id = ${id});`;
  const essai = `do $essai$ begin
  delete from public.profiles where id = ${id};
exception when foreign_key_violation then null;
end $essai$;`;
  const [avant, apres] = lignesChiffrees(psql(`begin;\n${compte}\n${essai}\n${compte}\nrollback;`));
  assert.ok(avant && apres, 'deux relevés attendus');
  assert.ok(avant.split(',').every((n) => Number(n) > 0), `le persona a un historique : ${avant}`);
  assert.equal(apres, avant, `horaires, pointages, absences, contrats, profil avant ${avant}, après l'essai de suppression ${apres}`);
});

// ---------------------------------------------------------------------------
// P0-B-02 : affectations entre maisons
// ---------------------------------------------------------------------------

// Corrigé par P0-B-02 (déclencheur trg_shifts_verif_affectation) : la policy
// shifts_update ne contrôle toujours pas la personne visée, le déclencheur le
// fait pour tous les chemins. Détail : affectations.test.mjs.
test('affectations : un horaire ne peut pas être réattribué à une personne d\'une autre maison (P0-B-02)', async () => {
  const { data } = await c.patron_alpha.from('shifts').select('id, user_id').eq('etablissement_id', A).eq('user_id', persona('cuisinier_alpha').id).order('id').limit(1);
  assert.equal(data?.length, 1, 'un horaire du cuisinier d\'Alpha existe');
  const { id, user_id: titulaire } = data[0];
  try {
    const { error } = await c.patron_alpha.from('shifts').update({ user_id: persona('cuisinier_beta').id }).eq('id', id);
    assert.equal(error?.details, 'HORAIRE_HORS_ETABLISSEMENT', `réattribution à une personne de Bêta : ${JSON.stringify(error)}`);
    // La base fait foi : une ligne absente du retour de l'API n'est pas une écriture refusée.
    const enBase = psql(`select user_id from public.shifts where id = ${sqlTexte(id)};`);
    assert.equal(enBase, titulaire, `horaire ${id} réattribué à une personne de Bêta`);
  } finally {
    psql(`update public.shifts set user_id = ${sqlTexte(titulaire)} where id = ${sqlTexte(id)} and user_id is distinct from ${sqlTexte(titulaire)};`);
  }
});

// La policy contrats_travail_update ne contrôle pas la personne, mais la colonne
// profile_id n'est pas dans les colonnes modifiables par authenticated (droit
// par colonne) : la réattribution est refusée. Ce test garde cette protection.
test('affectations : un contrat ne peut pas être réattribué à une personne d\'une autre maison (droit de colonne)', async () => {
  assert.equal(psql(`select has_column_privilege('authenticated', 'public.contrats_travail', 'profile_id', 'update');`), 'f');
  const { data } = await c.patron_alpha.from('contrats_travail').select('id, profile_id').eq('etablissement_id', A).eq('profile_id', persona('cuisinier_alpha').id).limit(1);
  assert.equal(data?.length, 1, 'un contrat du cuisinier d\'Alpha existe');
  const { id, profile_id: titulaire } = data[0];
  try {
    await c.patron_alpha.from('contrats_travail').update({ profile_id: persona('cuisinier_beta').id }).eq('id', id);
    const enBase = psql(`select profile_id from public.contrats_travail where id = ${sqlTexte(id)};`);
    assert.equal(enBase, titulaire, `contrat ${id} réattribué à une personne de Bêta`);
  } finally {
    psql(`update public.contrats_travail set profile_id = ${sqlTexte(titulaire)} where id = ${sqlTexte(id)} and profile_id is distinct from ${sqlTexte(titulaire)};`);
  }
});

// ---------------------------------------------------------------------------
// P0-B-17 : la policy profiles_consultant_all ne regarde pas la maison
// ---------------------------------------------------------------------------

test('P0-B : un consultant ne devrait pas pouvoir modifier le profil d\'une maison qui ne lui est pas rattachée', { todo: 'P0-B-17, policy profiles_consultant_all (rôle seul, aucune maison)' }, () => {
  const sortie = psql(`begin;
    insert into public.etablissements (id, nom) values ('etab-gamma-essai', 'Maison Gamma (essai local)');
    insert into public.profiles (id, email, role, etablissement_ids, actif) values ('00000000-0000-4000-8000-0000000000f1', 'essai@gamma.test', 'cuisinier', array['etab-gamma-essai'], true);
    set local role authenticated;
    select set_config('request.jwt.claims', ${sqlTexte(JSON.stringify({ sub: persona('consultant').id, role: 'authenticated' }))}, true) is not null;
    with m as (update public.profiles set nom = 'modifié hors de ses maisons' where id = '00000000-0000-4000-8000-0000000000f1' returning 1) select count(*) from m;
    rollback;`);
  const [modifies] = lignesChiffrees(sortie);
  assert.equal(modifies, '0', `profil de Gamma modifié par un consultant d'Alpha et Bêta (${modifies} ligne)`);
});

// ---------------------------------------------------------------------------
// P0-B-13 : pg_net
// ---------------------------------------------------------------------------

test('P0-B : anon et authenticated ne devraient pas pouvoir exécuter net.http_post, net.http_get ni net.http_delete', { todo: 'P0-B-13 ; en production le droit vient de PUBLIC, accordé par supabase_admin : postgres ne peut pas le retirer' }, () => {
  const ouverts = psql(`select coalesce(string_agg(r || ':' || p.proname, ' ' order by r, p.proname), '') from pg_proc p cross join unnest(array['anon', 'authenticated']) r
    where p.pronamespace = 'net'::regnamespace and p.proname in ('http_post', 'http_get', 'http_delete') and has_function_privilege(r, p.oid, 'execute');`);
  assert.equal(ouverts, '', `exécutables : ${ouverts}`);
});

test('P0-B : la file et les réponses de pg_net ne devraient être ni lisibles ni modifiables par anon et authenticated', { todo: 'P0-B-13 ; tous les droits accordés à PUBLIC par supabase_admin, en local comme en production' }, () => {
  const ouverts = psql(`select coalesce(string_agg(r || ':' || c.relname || ':' || d, ' ' order by r, c.relname, d), '') from pg_class c
    cross join unnest(array['anon', 'authenticated']) r cross join unnest(array['select', 'insert', 'update', 'delete', 'truncate']) d
    where c.relnamespace = 'net'::regnamespace and c.relkind = 'r' and has_table_privilege(r, c.oid, d);`);
  assert.equal(ouverts, '', `droits ouverts : ${ouverts}`);
});

test('P0-B : les fonctions de pg_net de la base locale devraient avoir les attributs relevés en production', { todo: 'P0-B2, écarts entre local et production : en local SECURITY DEFINER et droits nommés (pg_net 0.20.4), en production SECURITY INVOKER et droits par défaut (pg_net 0.20.0)' }, () => {
  const local = psql(`select string_agg(p.proname || ':' || p.prosecdef || ':' || (p.proacl is null), ' ' order by p.proname) from pg_proc p
    where p.pronamespace = 'net'::regnamespace and p.proname in ('http_post', 'http_get', 'http_delete');`);
  // Relevé de production du 03.12.2026 (pg_proc, lecture seule) : aucune des trois n'est SECURITY DEFINER, proacl nul.
  assert.equal(local, 'http_delete:false:true http_get:false:true http_post:false:true');
});

test('pg_net : le schéma net n\'est pas exposé par l\'API, ni à anon ni à un compte connecté', async () => {
  for (const [qui, client] of [['anon', c.anonyme], ['cuisinier', c.cuisinier_alpha]]) {
    const appel = await client.schema('net').rpc('http_post', { url: 'http://destination-factice.invalid/' });
    assert.equal(appel.error?.code, 'PGRST106', `${qui} : appel direct de net.http_post refusé par l'API`);
    const lecture = await client.schema('net').from('http_request_queue').select('id').limit(1);
    assert.equal(lecture.error?.code, 'PGRST106', `${qui} : lecture de la file refusée par l'API`);
  }
  assert.equal(psql(`select count(*) from pg_publication_tables where schemaname = 'net';`), '0', 'aucune table de net publiée en temps réel');
});

test('pg_net : seuls deux déclencheurs SECURITY DEFINER de postgres appellent net.http_* (comme en production)', () => {
  const appelants = psql(`select string_agg(p.oid::regprocedure::text || ':' || p.prosecdef || ':' || pg_get_userbyid(p.proowner)
      || ':' || has_function_privilege('anon', p.oid, 'execute') || ':' || has_function_privilege('authenticated', p.oid, 'execute'), ' ' order by 1)
    from pg_proc p where p.prosrc ~* 'net\\.http_(post|get|delete)' and p.pronamespace = 'public'::regnamespace;`);
  assert.equal(appelants, 'caisse_ligne_pret_avis():true:postgres:false:false push_nouvelle_resa():true:postgres:false:false');
  const sqlDynamique = psql(`select count(*) from pg_proc p join pg_language l on l.oid = p.prolang
    where p.pronamespace = 'public'::regnamespace and l.lanname = 'plpgsql' and not p.prosecdef and p.prosrc ~* '\\mexecute\\M'
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'));`);
  assert.equal(sqlDynamique, '0', 'aucune fonction SECURITY INVOKER ouverte à l\'API n\'exécute de SQL dynamique');
});

testSchema('pg_net : postgres ne peut ni retirer ni désactiver un déclencheur posé sur la file (seul son corps se remplace)', () => {
  assert.throws(() => psql('begin; alter table net.http_request_queue disable trigger pg_net_liste_blanche; rollback;'), /must be owner/);
  assert.throws(() => psql('begin; drop trigger pg_net_liste_blanche on net.http_request_queue; rollback;'), /must be owner/);
  assert.equal(psql(`select pg_get_userbyid(relowner) from pg_class where oid = 'net.http_request_queue'::regclass;`), 'supabase_admin');
});

// ---------------------------------------------------------------------------
// P0-B-04 : fonctions SECURITY DEFINER ouvertes à anon
// ---------------------------------------------------------------------------

test('inventaire : fonctions SECURITY DEFINER ouvertes à anon dans la base synchronisée (snapshot du 02.12.2026 et manifeste)', () => {
  const liste = psql(`select string_agg(p.proname, ' ' order by p.proname) from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prosecdef and has_function_privilege('anon', p.oid, 'execute');`);
  // Le snapshot en comptait dix (borne de pointage, carte et commande par QR, demandes en chambre, réservation de table).
  // Lot P0-B1-E2 : la base synchronisée en compte douze, comme la production depuis les lots 3 et 4 de la carte par QR
  // (relevé du 03.12.2026). Revue des deux ajouts : carte_appeler (20261202b_carte_qr_service, jeton de table
  // obligatoire, plafonds) et carte_compter (20261203_carte_qr_langues_stats, compteurs agrégés, aucune donnée
  // personnelle). carte_publique, commande_qr_carte et commande_qr_envoyer exigent désormais le jeton de la table
  // (20261202_carte_qr_tables). Aucun droit corrigé : la revue fonction par fonction reste celle de P0-B-04.
  // Ce test échouera à chaque migration qui ouvre ou ferme une fonction à anon, et la liste sera revue.
  assert.equal(liste, 'borne_etat carte_appeler carte_compter carte_publique commande_qr_carte commande_qr_envoyer demande_chambre_envoyer demande_chambre_ouvrir demande_chambre_suivi pointer_borne table_en_ligne_plan table_en_ligne_questions');
});

// ---------------------------------------------------------------------------
// P0-B-16 : environnements (previews et commandes de développement)
// ---------------------------------------------------------------------------

// Lot B1-E1 : la logique de la garde est corrigée en local (scripts/garde-preview.mjs
// refuse toute preview, devenv/tests/preview.test.mjs), mais elle n'est branchée
// nulle part tant que vercel.json ne change pas (diffs A et B, décision de
// Jérémy). Le défaut reste donc réel : ce test vérifie la logique ET son
// branchement, et reste todo jusqu'au diff appliqué.
test('P0-B : une preview d\'une branche quelconque ne devrait pas se construire sur la base de production', { todo: 'P0-B-16, décision 01 de l\'architecte : logique corrigée en local (lot B1-E1), branchement dans vercel.json en attente de Jérémy (diffs A et B)' }, () => {
  const preview = { VERCEL: '1', VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'feat/branche-metier-quelconque' };
  assert.ok(verdictPreview({ ...preview, VITE_SUPABASE_URL: 'https://ppmtoiqgajwcdkbnrcll.supabase.co' }), 'preview sur la base de production acceptée');
  assert.ok(verdictPreview(preview), 'preview sans variable (repli de src/services/supabase.js, donc la production) acceptée');
  const vercel = JSON.parse(fs.readFileSync('vercel.json', 'utf8'));
  assert.match(vercel.buildCommand, /garde-preview\.mjs/, 'la commande de build de vercel.json ne lance pas la garde (diff B non appliqué)');
  assert.deepEqual(vercel.git?.deploymentEnabled, { '**': false, main: true }, 'vercel.json ne limite pas les déploiements à main (diff A non appliqué)');
});

// La garde de Vite (todo « Vite en développement ne devrait pas démarrer sans
// cible explicite ») est corrigée en local par le lot B1-E1 : ses vrais tests
// sont dans devenv/tests/cible.test.mjs.
