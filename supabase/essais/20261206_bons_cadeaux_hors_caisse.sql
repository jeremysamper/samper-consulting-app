-- ============================================================================
-- Essai de 20261206_bons_cadeaux_hors_caisse.sql, sur une base jetable sans
-- réseau :
--   bash supabase/essais/jouer.sh <schema.sql> supabase/essais/20261206_bons_cadeaux_hors_caisse.sql \
--     supabase/migrations/20261206_bons_cadeaux_hors_caisse.sql \
--     supabase/migrations/20261206_bons_cadeaux_hors_caisse.rollback.sql
-- <schema.sql> : export du schéma de la prod du 02.12.2026 (les bons cadeaux
-- y sont depuis le 19.11, inchangés depuis : empreintes relues en prod le
-- 03.12.2026 et vérifiées ci-dessous).
-- Jamais sur la prod : l'essai refuse de tourner s'il reconnaît une maison
-- réelle. Les appels passent par les vraies fonctions, sous des personnes
-- (request.jwt.claims, rôle authenticated) comme l'app ; les contrôles se
-- lisent sous le superutilisateur, qui voit tout.
-- ============================================================================
\set ON_ERROR_STOP 1
\pset pager off
set client_min_messages = warning;
set check_function_bodies = off;

do $f$
begin
  if exists (select 1 from public.etablissements where nom in ('Woodland Village', 'Le Rucher d''Evolène', 'Hôtel Panorama')) then
    raise exception 'REFUS : base de production reconnue, l''essai ne tourne que sur une base jetable';
  end if;
end $f$;

-- Personnes (identifiants uuid : auth.uid() caste le sub du jeton).
\set consultant 'c0000000-0000-4000-a000-000000000001'
\set patron     'c0000000-0000-4000-a000-000000000002'
\set serveur    'c0000000-0000-4000-a000-000000000003'
\set cuisinier  'c0000000-0000-4000-a000-000000000004'
\set hote       'c0000000-0000-4000-a000-000000000005'
\set hote_oui   'c0000000-0000-4000-a000-000000000006'
\set serveur_non 'c0000000-0000-4000-a000-000000000007'
\set inactif    'c0000000-0000-4000-a000-000000000008'
\set etranger   'c0000000-0000-4000-a000-000000000009'
\set serveur_c  'c0000000-0000-4000-a000-000000000010'
\set patron_c   'c0000000-0000-4000-a000-000000000011'
\set resp       'c0000000-0000-4000-a000-000000000012'

create schema essai;
grant usage on schema essai to authenticated, anon;
create table essai.resultats (n serial primary key, nom text not null, ok boolean, detail text);
create table essai.memo (cle text primary key, valeur text);

create function essai.verifier(p_nom text, p_ok boolean, p_detail text default null) returns void
language sql security definer as $f$
  insert into essai.resultats (nom, ok, detail) values (p_nom, p_ok, p_detail);
$f$;

-- Une requête sous une personne (ou anon si p_uid est nul) : le jsonb rendu,
-- ou {"erreur": sqlstate, "message": ...}.
create function essai.sous(p_uid text, p_sql text) returns jsonb language plpgsql as $f$
declare
  v jsonb;
begin
  if p_uid is null then
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    perform set_config('request.jwt.claim.sub', '', true);
    execute 'set local role anon';
  else
    perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', p_uid, true);
    execute 'set local role authenticated';
  end if;
  begin
    execute p_sql into v;
  exception when others then
    v := jsonb_build_object('erreur', sqlstate, 'message', sqlerrm);
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  return v;
end $f$;

-- Le code d'erreur d'un appel, ou « ok ».
create function essai.etat(p_r jsonb) returns text language sql immutable as $f$
  select coalesce(p_r ->> 'erreur', 'ok');
$f$;

create function essai.m(p_cle text) returns text language sql stable as $f$
  select valeur from essai.memo where cle = p_cle;
$f$;

create function essai.vus(p_uid text, p_table text, p_etab text) returns bigint language plpgsql as $f$
declare
  v_n bigint;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', p_uid, true);
  execute 'set local role authenticated';
  execute format('select count(*) from public.%I where etablissement_id = %L', p_table, p_etab) into v_n;
  execute 'reset role';
  return v_n;
end $f$;

create function essai.mvt(p_id text) returns public.caisse_bons_cadeaux_mouvements language sql stable as $f$
  select * from public.caisse_bons_cadeaux_mouvements where id = p_id::uuid;
$f$;

create function essai.bon(p_id text) returns public.caisse_bons_cadeaux language sql stable as $f$
  select * from public.caisse_bons_cadeaux where id = p_id::uuid;
$f$;

-- Maisons :
--   etab-sans  : bons cadeaux sans la caisse (le cas du chantier) ;
--   etab-autre : une autre maison sans caisse ;
--   etab-avec  : la Caisse Jouanet et le module bons cadeaux ;
--   etab-null  : jamais réglée (NULL = tous les modules non opt-in, caisse comprise) ;
--   etab-off   : sans le module bons cadeaux.
insert into public.etablissements (id, nom, modules_actifs) values
  ('etab-sans',  'Maison sans caisse', array['planning', 'bons_cadeaux']),
  ('etab-autre', 'Maison autre',       array['bons_cadeaux']),
  ('etab-avec',  'Maison avec caisse', array['caisse', 'bons_cadeaux']),
  ('etab-null',  'Maison jamais reglee', null),
  ('etab-off',   'Maison sans module', array['planning']);
insert into public.profiles (id, email, prenom, role, etablissement_ids, actif) values
  (:'consultant',  'consultant@essai.invalid',  'Consultant', 'consultant',   array['etab-sans', 'etab-avec', 'etab-null', 'etab-off'], true),
  (:'patron',      'patron@essai.invalid',      'Patron',     'patron',       array['etab-sans'], true),
  (:'serveur',     'serveur@essai.invalid',     'Serveur',    'serveur',      array['etab-sans'], true),
  (:'cuisinier',   'cuisinier@essai.invalid',   'Cuisinier',  'cuisinier',    array['etab-sans'], true),
  (:'hote',        'hote@essai.invalid',        'Hote',       'hote',         array['etab-sans'], true),
  (:'hote_oui',    'hote.oui@essai.invalid',    'HoteOui',    'hote',         array['etab-sans'], true),
  (:'serveur_non', 'serveur.non@essai.invalid', 'ServeurNon', 'serveur',      array['etab-sans'], true),
  (:'inactif',     'inactif@essai.invalid',     'Inactif',    'serveur',      array['etab-sans'], false),
  (:'etranger',    'etranger@essai.invalid',    'Etranger',   'serveur',      array['etab-autre'], true),
  (:'serveur_c',   'serveur.c@essai.invalid',   'ServeurC',   'serveur',      array['etab-avec', 'etab-null'], true),
  (:'patron_c',    'patron.c@essai.invalid',    'PatronC',    'patron',       array['etab-avec'], true),
  (:'resp',        'resp@essai.invalid',        'Resp',       'resp_cuisine', array['etab-sans'], true);
-- Écarts personnels (Rôles & accès) et un réglage de rôle.
insert into public.permissions_utilisateurs (user_id, perms) values
  (:'hote_oui',    '{"bons_cadeaux": true}'::jsonb),
  (:'serveur_non', '{"bons_cadeaux": false}'::jsonb)
on conflict (user_id) do update set perms = excluded.perms;

-- ----------------------------------------------------------------------------
-- 0. La base jetable porte les fonctions de la prod, et l'état d'avant.
-- ----------------------------------------------------------------------------
select essai.verifier('avant : emettre, annuler, prolonger, caisse_peut_utiliser sont ceux de la prod (empreintes du 03.12.2026)',
  (select md5(replace(prosrc, E'\r', '')) from pg_proc where oid = 'public.caisse_bon_cadeau_emettre(text, numeric, text, text, text, text, date, text)'::regprocedure) = '0c1ff2cd11dce21eb97e8f4f9b8bd2cd'
  and (select md5(replace(prosrc, E'\r', '')) from pg_proc where oid = 'public.caisse_bon_cadeau_annuler(uuid, text, text, text)'::regprocedure) = '0c51227b96ccced659d617087cebfb78'
  and (select md5(replace(prosrc, E'\r', '')) from pg_proc where oid = 'public.caisse_bon_cadeau_prolonger(uuid, date)'::regprocedure) = '451400a9fce24d3f237a2ea275ce17bf'
  and (select md5(replace(prosrc, E'\r', '')) from pg_proc where oid = 'public.caisse_peut_utiliser(text)'::regprocedure) = 'f57d40082f23168e5bd0d23fe64069e7') \g /dev/null

-- Un bon vendu à la caisse avant la migration (maison avec caisse), comme
-- celui qui existe en prod.
select essai.sous(:'patron_c', $q$select public.caisse_bon_cadeau_emettre('etab-avec', 80, 'Avant Migration', '+41 79 000 00 01', 'especes')$q$) as r \gset avant_
insert into essai.memo values
  ('b0', (:'avant_r'::jsonb) ->> 'id'),
  ('jour0', (:'avant_r'::jsonb) ->> 'jour_exploitation'),
  ('src_annuler', (select md5(replace(prosrc, E'\r', '')) from pg_proc where oid = 'public.caisse_bon_cadeau_annuler(uuid, text, text, text)'::regprocedure));
insert into essai.memo values
  ('totaux_avec_avant', public.caisse_totaux_jour('etab-avec', essai.m('jour0')::date)::text);
select essai.verifier('avant : vente de bon à la caisse comptée dans la clôture du jour',
  essai.etat(:'avant_r'::jsonb) = 'ok'
  and (essai.m('totaux_avec_avant')::jsonb #>> '{bons_cadeaux,vendus,nombre}')::int = 1
  and (essai.m('totaux_avec_avant')::jsonb #>> '{especes,attendues}')::numeric = 80, :'avant_r') \g /dev/null
select essai.verifier('avant : un serveur de la maison sans caisse ne lit aucun bon d''une autre maison',
  essai.vus(:'serveur', 'caisse_bons_cadeaux', 'etab-avec') = 0) \g /dev/null

-- ----------------------------------------------------------------------------
-- 1. Migration, jouée deux fois (rejouable).
-- ----------------------------------------------------------------------------
begin;
\i :migration
commit;
begin;
\i :migration
commit;
select essai.verifier('migration rejouée deux fois sans erreur', true) \g /dev/null

-- ----------------------------------------------------------------------------
-- 2. Catalogue et privilèges.
-- ----------------------------------------------------------------------------
select essai.verifier('registre : externe non nul à false, ref_externe et origine_id nullables, lignes existantes à false',
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'caisse_bons_cadeaux_mouvements'
           and column_name = 'externe' and is_nullable = 'NO' and column_default = 'false')
  and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'caisse_bons_cadeaux_mouvements'
               and column_name = 'ref_externe' and is_nullable = 'YES')
  and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'caisse_bons_cadeaux_mouvements'
               and column_name = 'origine_id' and is_nullable = 'YES' and data_type = 'uuid')
  and not exists (select 1 from public.caisse_bons_cadeaux_mouvements where externe)) \g /dev/null
select essai.verifier('registre : trois contraintes, index unique partiel sur origine_id, index par date',
  (select count(*) from pg_constraint where conname in ('caisse_bons_mvt_ref_externe', 'caisse_bons_mvt_externe', 'caisse_bons_mvt_origine')) = 3
  and (select indisunique from pg_index where indexrelid = 'public.uq_caisse_bons_mvt_origine'::regclass)
  and to_regclass('public.idx_caisse_bons_mvt_etab_cree') is not null) \g /dev/null
select essai.verifier('lecture : les deux policies passent par bons_cadeaux_lecteur, aucune autre policy',
  (select count(*) from pg_policy where polrelid in ('public.caisse_bons_cadeaux'::regclass, 'public.caisse_bons_cadeaux_mouvements'::regclass)) = 2
  and (select count(*) from pg_policy where polrelid in ('public.caisse_bons_cadeaux'::regclass, 'public.caisse_bons_cadeaux_mouvements'::regclass)
         and polcmd = 'r' and pg_get_expr(polqual, polrelid) = 'bons_cadeaux_lecteur(etablissement_id)') = 2) \g /dev/null
select essai.verifier('privilèges : trois RPC et le lecteur pour authenticated, rien pour anon, helpers internes fermés',
  has_function_privilege('authenticated', 'public.bon_cadeau_vendre_hors_caisse(text, numeric, text, text, text, date, text)', 'execute')
  and has_function_privilege('authenticated', 'public.bon_cadeau_utiliser_hors_caisse(uuid, numeric, text)', 'execute')
  and has_function_privilege('authenticated', 'public.bon_cadeau_annuler_utilisation(uuid, text)', 'execute')
  and has_function_privilege('authenticated', 'public.bons_cadeaux_lecteur(text)', 'execute')
  and has_function_privilege('authenticated', 'public.caisse_bon_cadeau_annuler(uuid, text, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.bon_cadeau_vendre_hors_caisse(text, numeric, text, text, text, date, text)', 'execute')
  and not has_function_privilege('anon', 'public.bon_cadeau_utiliser_hors_caisse(uuid, numeric, text)', 'execute')
  and not has_function_privilege('anon', 'public.bon_cadeau_annuler_utilisation(uuid, text)', 'execute')
  and not has_function_privilege('anon', 'public.caisse_bon_cadeau_annuler(uuid, text, text, text)', 'execute')
  and not has_function_privilege('authenticated', 'public.bons_cadeaux_peut_utiliser(text)', 'execute')
  and not has_function_privilege('authenticated', 'public.bons_cadeaux_hors_caisse(text)', 'execute')
  and not has_function_privilege('anon', 'public.bons_cadeaux_peut_utiliser(text)', 'execute')) \g /dev/null
select essai.verifier('aucune surcharge : un seul caisse_bon_cadeau_emettre et un seul caisse_bon_cadeau_annuler',
  (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'caisse_bon_cadeau_emettre') = 1
  and (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'caisse_bon_cadeau_annuler') = 1
  and (select md5(replace(prosrc, E'\r', '')) from pg_proc where oid = 'public.caisse_bon_cadeau_emettre(text, numeric, text, text, text, text, date, text)'::regprocedure) = '0c1ff2cd11dce21eb97e8f4f9b8bd2cd') \g /dev/null
select essai.verifier('règle (d) : hors caisse vrai seulement pour les maisons sans caisse qui ont le module',
  public.bons_cadeaux_hors_caisse('etab-sans') and public.bons_cadeaux_hors_caisse('etab-autre')
  and not public.bons_cadeaux_hors_caisse('etab-avec') and not public.bons_cadeaux_hors_caisse('etab-null')
  and not public.bons_cadeaux_hors_caisse('etab-off') and not public.bons_cadeaux_hors_caisse('inconnue')
  and not public.bons_cadeaux_hors_caisse(null)) \g /dev/null

-- ----------------------------------------------------------------------------
-- 3. Vendre hors caisse.
-- ----------------------------------------------------------------------------
select essai.sous(:'serveur', $q$select public.bon_cadeau_vendre_hors_caisse('etab-sans', 100, 'Anna  Muster', '+41 79 111 22 33')$q$) as r \gset v1_
select essai.sous(:'serveur', $q$select public.bon_cadeau_vendre_hors_caisse('etab-sans', 50, 'Ben', '079 222 33 44', ' LS-1234 ', null, 'Joyeux anniversaire')$q$) as r \gset v2_
insert into essai.memo values ('b1', (:'v1_r'::jsonb) ->> 'id'), ('m1', (:'v1_r'::jsonb) ->> 'mouvement_id'),
                              ('b2', (:'v2_r'::jsonb) ->> 'id'), ('m2', (:'v2_r'::jsonb) ->> 'mouvement_id');
select essai.verifier('vendre : serveur, maison sans caisse : bon actif au montant, nom nettoyé, vendeur posé par le serveur',
  essai.etat(:'v1_r'::jsonb) = 'ok'
  and (essai.bon(essai.m('b1'))).solde = 100 and (essai.bon(essai.m('b1'))).statut = 'actif'
  and (essai.bon(essai.m('b1'))).nom = 'Anna Muster' and (essai.bon(essai.m('b1'))).emis_par = :'serveur', :'v1_r') \g /dev/null
select essai.verifier('vendre : mouvement hors caisse, moyen autre « Caisse de la maison », sans ticket ni jour, sans référence',
  (essai.mvt(essai.m('m1'))).genre = 'emission' and (essai.mvt(essai.m('m1'))).externe
  and (essai.mvt(essai.m('m1'))).moyen = 'autre' and (essai.mvt(essai.m('m1'))).libelle = 'Caisse de la maison'
  and (essai.mvt(essai.m('m1'))).ticket_id is null and (essai.mvt(essai.m('m1'))).jour_exploitation is null
  and (essai.mvt(essai.m('m1'))).ref_externe is null and (essai.mvt(essai.m('m1'))).par = :'serveur'
  and (essai.mvt(essai.m('m1'))).montant = 100) \g /dev/null
select essai.verifier('vendre : référence facultative nettoyée et gardée, message gardé',
  essai.etat(:'v2_r'::jsonb) = 'ok' and (essai.mvt(essai.m('m2'))).ref_externe = 'LS-1234'
  and (essai.bon(essai.m('b2'))).message = 'Joyeux anniversaire', :'v2_r') \g /dev/null
select essai.verifier('vendre : défauts du code (patron, resp_cuisine, consultant oui ; cuisinier, hôte non)',
  essai.etat(essai.sous(:'patron', $q$select public.bon_cadeau_vendre_hors_caisse('etab-sans', 20, 'P', '0791112233')$q$)) = 'ok'
  and essai.etat(essai.sous(:'resp', $q$select public.bon_cadeau_vendre_hors_caisse('etab-sans', 20, 'R', '0791112233')$q$)) = 'ok'
  and essai.etat(essai.sous(:'consultant', $q$select public.bon_cadeau_vendre_hors_caisse('etab-sans', 20, 'C', '0791112233')$q$)) = 'ok'
  and essai.etat(essai.sous(:'cuisinier', $q$select public.bon_cadeau_vendre_hors_caisse('etab-sans', 20, 'K', '0791112233')$q$)) = '42501'
  and essai.etat(essai.sous(:'hote', $q$select public.bon_cadeau_vendre_hors_caisse('etab-sans', 20, 'H', '0791112233')$q$)) = '42501') \g /dev/null
select essai.verifier('vendre : écart personnel (hôte autorisé oui, serveur retiré non)',
  essai.etat(essai.sous(:'hote_oui', $q$select public.bon_cadeau_vendre_hors_caisse('etab-sans', 20, 'HO', '0791112233')$q$)) = 'ok'
  and essai.etat(essai.sous(:'serveur_non', $q$select public.bon_cadeau_vendre_hors_caisse('etab-sans', 20, 'SN', '0791112233')$q$)) = '42501') \g /dev/null
update public.permissions set perms = perms || '{"bons_cadeaux": false}'::jsonb where role_key = 'resp_cuisine';
insert into public.permissions (role_key, perms) select 'resp_cuisine', '{"bons_cadeaux": false}'::jsonb
 where not exists (select 1 from public.permissions where role_key = 'resp_cuisine');
select essai.verifier('vendre : réglage du rôle (resp_cuisine retiré dans Rôles & accès) refusé',
  essai.etat(essai.sous(:'resp', $q$select public.bon_cadeau_vendre_hors_caisse('etab-sans', 20, 'R2', '0791112233')$q$)) = '42501') \g /dev/null
update public.permissions set perms = perms - 'bons_cadeaux' where role_key = 'resp_cuisine';
select essai.verifier('vendre : compte désactivé, compte d''une autre maison, anonyme : refusés',
  essai.etat(essai.sous(:'inactif', $q$select public.bon_cadeau_vendre_hors_caisse('etab-sans', 20, 'I', '0791112233')$q$)) = '42501'
  and essai.etat(essai.sous(:'etranger', $q$select public.bon_cadeau_vendre_hors_caisse('etab-sans', 20, 'E', '0791112233')$q$)) = '42501'
  and essai.etat(essai.sous(null, $q$select public.bon_cadeau_vendre_hors_caisse('etab-sans', 20, 'A', '0791112233')$q$)) = '42501') \g /dev/null
select essai.verifier('vendre : maison avec la caisse refusée (P0001), maison jamais réglée ou sans module refusée (droit)',
  essai.sous(:'serveur_c', $q$select public.bon_cadeau_vendre_hors_caisse('etab-avec', 20, 'SC', '0791112233')$q$) ->> 'message' = 'bons: la maison encaisse avec la caisse Jouanet'
  and essai.etat(essai.sous(:'consultant', $q$select public.bon_cadeau_vendre_hors_caisse('etab-null', 20, 'CN', '0791112233')$q$)) = '42501'
  and essai.etat(essai.sous(:'consultant', $q$select public.bon_cadeau_vendre_hors_caisse('etab-off', 20, 'CO', '0791112233')$q$)) = '42501') \g /dev/null
select essai.verifier('vendre : montants, téléphone, validité et référence contrôlés comme à la caisse',
  essai.sous(:'serveur', $q$select public.bon_cadeau_vendre_hors_caisse('etab-sans', 12.34, 'X', '0791112233')$q$) ->> 'message' = 'caisse: bon cadeau, montant invalide'
  and essai.sous(:'serveur', $q$select public.bon_cadeau_vendre_hors_caisse('etab-sans', 0, 'X', '0791112233')$q$) ->> 'message' = 'caisse: bon cadeau, montant invalide'
  and essai.sous(:'serveur', $q$select public.bon_cadeau_vendre_hors_caisse('etab-sans', 5000.05, 'X', '0791112233')$q$) ->> 'message' = 'caisse: bon cadeau, montant invalide'
  and essai.sous(:'serveur', $q$select public.bon_cadeau_vendre_hors_caisse('etab-sans', 20, 'X', 'abc')$q$) ->> 'message' = 'caisse: bon cadeau, telephone invalide'
  and essai.sous(:'serveur', $q$select public.bon_cadeau_vendre_hors_caisse('etab-sans', 20, 'X', '0791112233', repeat('r', 41))$q$) ->> 'message' = 'bons: reference du ticket trop longue'
  and essai.sous(:'serveur', $q$select public.bon_cadeau_vendre_hors_caisse('etab-sans', 20, 'X', '0791112233', null, current_date - 1)$q$) ->> 'message' = 'caisse: bon cadeau, validite invalide') \g /dev/null
select essai.sous(:'patron', $q$with x as (insert into public.caisse_bons_cadeaux_mouvements (bon_id, etablissement_id, genre, montant, externe) values ('$q$ || essai.m('b1') || $q$', 'etab-sans', 'recredit', 10, true) returning id) select to_jsonb(x) from x$q$) as r \gset ins_
-- La mise à jour : refusée par le privilège en prod (SELECT seul pour
-- authenticated) ; la base jetable peut porter les privilèges par défaut de
-- l'image en plus de ceux du dump, et alors la RLS (aucune policy
-- d'écriture) ne laisse passer aucune ligne. Les deux issues protègent.
select coalesce(essai.sous(:'patron', $q$with x as (update public.caisse_bons_cadeaux set solde = 1 where etablissement_id = 'etab-sans' returning id) select to_jsonb(x) from x limit 1$q$), '{"lignes": 0}'::jsonb) as r \gset upd_
select essai.verifier('vendre : l''API n''écrit toujours rien directement dans les deux tables (insertion refusée, mise à jour refusée ou sans ligne)',
  essai.etat(:'ins_r'::jsonb) = '42501' and (essai.etat(:'upd_r'::jsonb) = '42501' or :'upd_r'::jsonb = '{"lignes": 0}'::jsonb),
  :'ins_r' || ' / ' || :'upd_r' || ' / privilège update de la base jetable : '
    || has_table_privilege('authenticated', 'public.caisse_bons_cadeaux', 'update')::text) \g /dev/null
select essai.verifier('vendre : rien n''a été écrit par ces deux essais',
  (essai.bon(essai.m('b1'))).solde = 100 and not exists (select 1 from public.caisse_bons_cadeaux_mouvements where genre = 'recredit' and montant = 10)) \g /dev/null

-- ----------------------------------------------------------------------------
-- 4. Lecture.
-- ----------------------------------------------------------------------------
select essai.verifier('lecture : serveur de la maison sans caisse lit ses bons et son registre (droit bons seul)',
  essai.vus(:'serveur', 'caisse_bons_cadeaux', 'etab-sans') >= 2 and essai.vus(:'serveur', 'caisse_bons_cadeaux_mouvements', 'etab-sans') >= 2) \g /dev/null
select essai.verifier('lecture : cuisinier, hôte, désactivé, serveur retiré : rien ; autre maison : rien',
  essai.vus(:'cuisinier', 'caisse_bons_cadeaux', 'etab-sans') = 0
  and essai.vus(:'hote', 'caisse_bons_cadeaux', 'etab-sans') = 0
  and essai.vus(:'inactif', 'caisse_bons_cadeaux', 'etab-sans') = 0
  and essai.vus(:'etranger', 'caisse_bons_cadeaux', 'etab-sans') = 0
  and essai.vus(:'etranger', 'caisse_bons_cadeaux_mouvements', 'etab-sans') = 0) \g /dev/null
select essai.verifier('lecture : serveur au droit bons retiré mais au droit caisse lit encore (droit caisse OU bons, voulu)',
  essai.vus(:'serveur_non', 'caisse_bons_cadeaux', 'etab-sans') >= 2) \g /dev/null
select essai.verifier('lecture : maison avec caisse inchangée (serveur de la caisse lit le bon d''avant)',
  essai.vus(:'serveur_c', 'caisse_bons_cadeaux', 'etab-avec') = 1 and essai.vus(:'serveur_c', 'caisse_bons_cadeaux_mouvements', 'etab-avec') = 1) \g /dev/null

-- ----------------------------------------------------------------------------
-- 5. Utiliser hors caisse.
-- ----------------------------------------------------------------------------
select essai.sous(:'serveur', $q$select public.bon_cadeau_utiliser_hors_caisse('$q$ || essai.m('b1') || $q$', 30, '  T-1 ')$q$) as r \gset u1_
insert into essai.memo values ('u1', (:'u1_r'::jsonb) ->> 'mouvement_id');
select essai.verifier('utiliser : 30 sur 100, solde 70, mouvement hors caisse avec la référence, sans ticket ni jour',
  essai.etat(:'u1_r'::jsonb) = 'ok'
  and (essai.bon(essai.m('b1'))).solde = 70 and (essai.bon(essai.m('b1'))).statut = 'actif'
  and (essai.mvt(essai.m('u1'))).genre = 'utilisation' and (essai.mvt(essai.m('u1'))).externe
  and (essai.mvt(essai.m('u1'))).ref_externe = 'T-1' and (essai.mvt(essai.m('u1'))).montant = 30
  and (essai.mvt(essai.m('u1'))).ticket_id is null and (essai.mvt(essai.m('u1'))).jour_exploitation is null
  and (essai.mvt(essai.m('u1'))).par = :'serveur', :'u1_r') \g /dev/null
select essai.verifier('utiliser : référence obligatoire (absente, vide, blanche), longueur bornée',
  essai.sous(:'serveur', $q$select public.bon_cadeau_utiliser_hors_caisse('$q$ || essai.m('b1') || $q$', 5, null)$q$) ->> 'message' = 'bons: reference du ticket obligatoire'
  and essai.sous(:'serveur', $q$select public.bon_cadeau_utiliser_hors_caisse('$q$ || essai.m('b1') || $q$', 5, '')$q$) ->> 'message' = 'bons: reference du ticket obligatoire'
  and essai.sous(:'serveur', $q$select public.bon_cadeau_utiliser_hors_caisse('$q$ || essai.m('b1') || $q$', 5, '   ')$q$) ->> 'message' = 'bons: reference du ticket obligatoire'
  and essai.sous(:'serveur', $q$select public.bon_cadeau_utiliser_hors_caisse('$q$ || essai.m('b1') || $q$', 5, repeat('t', 41))$q$) ->> 'message' = 'bons: reference du ticket trop longue'
  and (essai.bon(essai.m('b1'))).solde = 70) \g /dev/null
select essai.verifier('utiliser : montant nul, négatif ou au-delà du solde refusé',
  essai.sous(:'serveur', $q$select public.bon_cadeau_utiliser_hors_caisse('$q$ || essai.m('b1') || $q$', 0, 'T')$q$) ->> 'message' = 'caisse: bon cadeau, solde insuffisant'
  and essai.sous(:'serveur', $q$select public.bon_cadeau_utiliser_hors_caisse('$q$ || essai.m('b1') || $q$', -5, 'T')$q$) ->> 'message' = 'caisse: bon cadeau, solde insuffisant'
  and essai.sous(:'serveur', $q$select public.bon_cadeau_utiliser_hors_caisse('$q$ || essai.m('b1') || $q$', 70.01, 'T')$q$) ->> 'message' = 'caisse: bon cadeau, solde insuffisant'
  and (essai.bon(essai.m('b1'))).solde = 70) \g /dev/null
select essai.verifier('utiliser : cuisinier, désactivé, autre maison, anonyme, bon inconnu : refusés sans rien dire du bon',
  essai.etat(essai.sous(:'cuisinier', $q$select public.bon_cadeau_utiliser_hors_caisse('$q$ || essai.m('b1') || $q$', 5, 'T')$q$)) = '42501'
  and essai.etat(essai.sous(:'inactif', $q$select public.bon_cadeau_utiliser_hors_caisse('$q$ || essai.m('b1') || $q$', 5, 'T')$q$)) = '42501'
  and essai.etat(essai.sous(:'etranger', $q$select public.bon_cadeau_utiliser_hors_caisse('$q$ || essai.m('b1') || $q$', 5, 'T')$q$)) = '42501'
  and essai.etat(essai.sous(null, $q$select public.bon_cadeau_utiliser_hors_caisse('$q$ || essai.m('b1') || $q$', 5, 'T')$q$)) = '42501'
  and essai.etat(essai.sous(:'serveur', $q$select public.bon_cadeau_utiliser_hors_caisse('d0000000-0000-4000-a000-000000000000', 5, 'T')$q$)) = '42501'
  and (essai.bon(essai.m('b1'))).solde = 70) \g /dev/null
select essai.verifier('utiliser : bon de la maison avec caisse refusé hors caisse (P0001)',
  essai.sous(:'serveur_c', $q$select public.bon_cadeau_utiliser_hors_caisse('$q$ || essai.m('b0') || $q$', 5, 'T')$q$) ->> 'message' = 'bons: la maison encaisse avec la caisse Jouanet'
  and (essai.bon(essai.m('b0'))).solde = 80) \g /dev/null
select essai.sous(:'serveur', $q$select public.bon_cadeau_utiliser_hors_caisse('$q$ || essai.m('b1') || $q$', 70, 'T-2')$q$) as r \gset u2_
insert into essai.memo values ('u2', (:'u2_r'::jsonb) ->> 'mouvement_id');
select essai.verifier('utiliser : le reste (70) épuise le bon ; une nouvelle utilisation est refusée',
  essai.etat(:'u2_r'::jsonb) = 'ok'
  and (essai.bon(essai.m('b1'))).solde = 0 and (essai.bon(essai.m('b1'))).statut = 'epuise'
  and essai.sous(:'serveur', $q$select public.bon_cadeau_utiliser_hors_caisse('$q$ || essai.m('b1') || $q$', 1, 'T')$q$) ->> 'message' = 'caisse: bon cadeau epuise', :'u2_r') \g /dev/null
update public.caisse_bons_cadeaux set valable_jusqu_au = (now() at time zone 'Europe/Zurich')::date - 1 where id = essai.m('b2')::uuid;
select essai.verifier('utiliser : bon échu refusé',
  essai.sous(:'serveur', $q$select public.bon_cadeau_utiliser_hors_caisse('$q$ || essai.m('b2') || $q$', 5, 'T')$q$) ->> 'message' = 'caisse: bon cadeau echu') \g /dev/null
update public.caisse_bons_cadeaux set valable_jusqu_au = (now() at time zone 'Europe/Zurich')::date where id = essai.m('b2')::uuid;
-- L'appel, puis la relecture dans une autre requête : une fonction stable
-- lit l'instantané de sa requête, sans l'écriture faite dans la même.
select essai.sous(:'serveur', $q$select public.bon_cadeau_utiliser_hors_caisse('$q$ || essai.m('b2') || $q$', 5, 'T-3')$q$) as r \gset u3_
select essai.verifier('utiliser : valable jusqu''à aujourd''hui accepté',
  essai.etat(:'u3_r'::jsonb) = 'ok' and (essai.bon(essai.m('b2'))).solde = 45, :'u3_r') \g /dev/null

-- ----------------------------------------------------------------------------
-- 6. Annuler une utilisation.
-- ----------------------------------------------------------------------------
select essai.verifier('annuler une utilisation : serveur, resp_cuisine, patron d''une autre maison refusés',
  essai.etat(essai.sous(:'serveur', $q$select public.bon_cadeau_annuler_utilisation('$q$ || essai.m('u2') || $q$', 'Erreur de montant')$q$)) = '42501'
  and essai.etat(essai.sous(:'resp', $q$select public.bon_cadeau_annuler_utilisation('$q$ || essai.m('u2') || $q$', 'Erreur de montant')$q$)) = '42501'
  and essai.etat(essai.sous(:'patron_c', $q$select public.bon_cadeau_annuler_utilisation('$q$ || essai.m('u2') || $q$', 'Erreur de montant')$q$)) = '42501'
  and essai.etat(essai.sous(:'patron', $q$select public.bon_cadeau_annuler_utilisation('d0000000-0000-4000-a000-000000000000', 'Erreur de montant')$q$)) = '42501') \g /dev/null
select essai.verifier('annuler une utilisation : motif de 3 caractères au moins, une émission ne s''annule pas ici',
  essai.sous(:'patron', $q$select public.bon_cadeau_annuler_utilisation('$q$ || essai.m('u2') || $q$', 'ab')$q$) ->> 'message' = 'caisse: motif invalide (3 a 300 caracteres)'
  and essai.sous(:'patron', $q$select public.bon_cadeau_annuler_utilisation('$q$ || essai.m('m1') || $q$', 'Erreur de montant')$q$) ->> 'message' = 'bons: seule une utilisation hors caisse s''annule ici') \g /dev/null
select essai.sous(:'patron', $q$select public.bon_cadeau_annuler_utilisation('$q$ || essai.m('u2') || $q$', '  Ticket T-2 annule chez nous ')$q$) as r \gset a1_
insert into essai.memo values ('r1', (:'a1_r'::jsonb) ->> 'mouvement_id');
select essai.verifier('annuler une utilisation : patron, le bon épuisé redevient actif à 70, recrédit lié à l''utilisation',
  essai.etat(:'a1_r'::jsonb) = 'ok'
  and (essai.bon(essai.m('b1'))).solde = 70 and (essai.bon(essai.m('b1'))).statut = 'actif'
  and (essai.mvt(essai.m('r1'))).genre = 'recredit' and (essai.mvt(essai.m('r1'))).externe
  and (essai.mvt(essai.m('r1'))).origine_id = essai.m('u2')::uuid and (essai.mvt(essai.m('r1'))).montant = 70
  and (essai.mvt(essai.m('r1'))).ref_externe = 'T-2' and (essai.mvt(essai.m('r1'))).detail = 'Ticket T-2 annule chez nous'
  and (essai.mvt(essai.m('r1'))).par = :'patron' and (essai.mvt(essai.m('r1'))).jour_exploitation is null, :'a1_r') \g /dev/null
select essai.verifier('annuler une utilisation : une seule fois (RPC, puis index unique)',
  essai.sous(:'consultant', $q$select public.bon_cadeau_annuler_utilisation('$q$ || essai.m('u2') || $q$', 'Encore une fois')$q$) ->> 'message' = 'bons: utilisation deja annulee'
  and (essai.bon(essai.m('b1'))).solde = 70) \g /dev/null
do $f$
begin
  insert into public.caisse_bons_cadeaux_mouvements (bon_id, etablissement_id, genre, montant, externe, origine_id)
  values (essai.m('b1')::uuid, 'etab-sans', 'recredit', 70, true, essai.m('u2')::uuid);
  perform essai.verifier('annuler une utilisation : index unique', false, 'second recrédit accepté');
exception when unique_violation then
  perform essai.verifier('annuler une utilisation : index unique (second recrédit refusé même en superutilisateur)', true);
end $f$;
do $f$
declare
  v_id uuid;
begin
  -- Une utilisation de la caisse Jouanet (externe = false) ne s'annule pas ici.
  insert into public.caisse_bons_cadeaux_mouvements (bon_id, etablissement_id, genre, montant)
  values (essai.m('b0')::uuid, 'etab-avec', 'utilisation', 1) returning id into v_id;
  insert into essai.memo values ('u_caisse', v_id::text);
end $f$;
select essai.verifier('annuler une utilisation : une utilisation de la caisse Jouanet refusée',
  essai.sous(:'consultant', $q$select public.bon_cadeau_annuler_utilisation('$q$ || essai.m('u_caisse') || $q$', 'Pas ici')$q$) ->> 'message' = 'bons: seule une utilisation hors caisse s''annule ici') \g /dev/null
delete from public.caisse_bons_cadeaux_mouvements where id = essai.m('u_caisse')::uuid;
do $f$
begin
  begin
    update public.caisse_bons_cadeaux_mouvements set jour_exploitation = current_date where id = essai.m('u1')::uuid;
    perform essai.verifier('contrainte externe : jour posé sur une ligne hors caisse', false);
  exception when check_violation then
    perform essai.verifier('contrainte externe : jour refusé sur une ligne hors caisse', true);
  end;
  begin
    update public.caisse_bons_cadeaux_mouvements set origine_id = essai.m('u1')::uuid where id = essai.m('m1')::uuid;
    perform essai.verifier('contrainte origine : origine posée sur une émission', false);
  exception when check_violation then
    perform essai.verifier('contrainte origine : origine refusée hors recrédit', true);
  end;
end $f$;

-- ----------------------------------------------------------------------------
-- 7. Annuler un bon (reprise) et prolonger (inchangé).
-- ----------------------------------------------------------------------------
select essai.sous(:'serveur', $q$select public.bon_cadeau_vendre_hors_caisse('etab-sans', 40, 'A Annuler', '0793334455')$q$) as r \gset v3_
insert into essai.memo values ('b3', (:'v3_r'::jsonb) ->> 'id');
select essai.verifier('annuler un bon : serveur refusé',
  essai.etat(essai.sous(:'serveur', $q$select public.caisse_bon_cadeau_annuler('$q$ || essai.m('b3') || $q$', 'Erreur de vente')$q$)) = '42501') \g /dev/null
select essai.sous(:'patron', $q$select public.caisse_bon_cadeau_annuler('$q$ || essai.m('b3') || $q$', 'Erreur de vente', 'especes')$q$) as r \gset an_
select essai.verifier('annuler un bon vendu hors caisse : rendu hors caisse, moyen « Caisse de la maison » (espèces ignorées), sans jour',
  essai.etat(:'an_r'::jsonb) = 'ok'
  and (essai.bon(essai.m('b3'))).statut = 'annule' and (essai.bon(essai.m('b3'))).solde = 0
  and exists (select 1 from public.caisse_bons_cadeaux_mouvements m where m.bon_id = essai.m('b3')::uuid and m.genre = 'annulation'
               and m.externe and m.moyen = 'autre' and m.libelle = 'Caisse de la maison' and m.jour_exploitation is null
               and m.montant = 40 and m.detail = 'Erreur de vente' and m.par = :'patron'), :'an_r') \g /dev/null
select essai.verifier('annuler un bon : un bon déjà utilisé hors caisse ne s''annule plus',
  essai.sous(:'patron', $q$select public.caisse_bon_cadeau_annuler('$q$ || essai.m('b2') || $q$', 'Erreur de vente')$q$) ->> 'message' = 'caisse: bon cadeau deja utilise, il ne s''annule plus') \g /dev/null
select essai.sous(:'patron', $q$select public.caisse_bon_cadeau_prolonger('$q$ || essai.m('b2') || $q$', null)$q$) as r \gset pr_
select essai.verifier('prolonger : patron sur un bon hors caisse, inchangé',
  essai.etat(:'pr_r'::jsonb) = 'ok' and (essai.bon(essai.m('b2'))).valable_jusqu_au is null, :'pr_r') \g /dev/null

-- ----------------------------------------------------------------------------
-- 8. La caisse Jouanet est inchangée, et les mouvements hors caisse n'entrent
-- jamais dans une clôture.
-- ----------------------------------------------------------------------------
select essai.verifier('clôture : maison avec caisse, totaux du jour identiques à ceux d''avant la migration',
  public.caisse_totaux_jour('etab-avec', essai.m('jour0')::date) = essai.m('totaux_avec_avant')::jsonb) \g /dev/null
select essai.verifier('clôture : maison sans caisse, aucun bon vendu, rendu ni espèce compté au jour (externes exclus)',
  (public.caisse_totaux_jour('etab-sans', essai.m('jour0')::date) #>> '{bons_cadeaux,vendus,nombre}')::int = 0
  and (public.caisse_totaux_jour('etab-sans', essai.m('jour0')::date) #>> '{bons_cadeaux,rendus,nombre}')::int = 0
  and (public.caisse_totaux_jour('etab-sans', essai.m('jour0')::date) #>> '{especes,attendues}')::numeric = 0
  and (public.caisse_totaux_jour('etab-sans', (now() at time zone 'Europe/Zurich')::date) #>> '{bons_cadeaux,vendus,nombre}')::int = 0) \g /dev/null
select essai.sous(:'patron_c', $q$select public.caisse_bon_cadeau_emettre('etab-avec', 25, 'Apres Migration', '+41 79 000 00 02', 'carte')$q$) as r \gset c2_
select essai.verifier('caisse : la vente à la caisse marche comme avant (jour posé, pas externe, comptée)',
  essai.etat(:'c2_r'::jsonb) = 'ok'
  and exists (select 1 from public.caisse_bons_cadeaux_mouvements m where m.bon_id = ((:'c2_r'::jsonb) ->> 'id')::uuid
               and m.genre = 'emission' and not m.externe and m.jour_exploitation is not null and m.moyen = 'carte')
  and (public.caisse_totaux_jour('etab-avec', ((:'c2_r'::jsonb) ->> 'jour_exploitation')::date) #>> '{bons_cadeaux,vendus,nombre}')::int
      = case when (:'c2_r'::jsonb) ->> 'jour_exploitation' = essai.m('jour0') then 2 else 1 end, :'c2_r') \g /dev/null
select essai.sous(:'patron_c', $q$select public.caisse_bon_cadeau_annuler('$q$ || essai.m('b0') || $q$', 'Erreur de caisse')$q$) as r \gset c3_
select essai.verifier('caisse : annuler un bon vendu à la caisse inscrit le rendu au jour, en espèces, comme avant',
  essai.etat(:'c3_r'::jsonb) = 'ok'
  and exists (select 1 from public.caisse_bons_cadeaux_mouvements m where m.bon_id = essai.m('b0')::uuid and m.genre = 'annulation'
               and not m.externe and m.jour_exploitation is not null and m.moyen = 'especes' and m.montant = 80), :'c3_r') \g /dev/null

-- ----------------------------------------------------------------------------
-- 9. Retour arrière : refusé tant qu'il existe des mouvements hors caisse,
-- puis joué, puis la migration de nouveau.
-- ----------------------------------------------------------------------------
\set ON_ERROR_STOP 0
\i :inverse
\set ON_ERROR_STOP 1
select essai.verifier('retour arrière refusé tant que des mouvements hors caisse existent (rien retiré)',
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'caisse_bons_cadeaux_mouvements' and column_name = 'externe')
  and to_regprocedure('public.bon_cadeau_utiliser_hors_caisse(uuid, numeric, text)') is not null) \g /dev/null
delete from public.caisse_bons_cadeaux_mouvements where externe;
delete from public.caisse_bons_cadeaux b where not exists (select 1 from public.caisse_bons_cadeaux_mouvements m where m.bon_id = b.id);
\i :inverse
select essai.verifier('retour arrière : colonnes, contraintes, index, RPC et helpers retirés ; lecture par le droit caisse',
  not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'caisse_bons_cadeaux_mouvements'
               and column_name in ('externe', 'ref_externe', 'origine_id'))
  and to_regclass('public.uq_caisse_bons_mvt_origine') is null and to_regclass('public.idx_caisse_bons_mvt_etab_cree') is null
  and to_regprocedure('public.bon_cadeau_vendre_hors_caisse(text, numeric, text, text, text, date, text)') is null
  and to_regprocedure('public.bon_cadeau_utiliser_hors_caisse(uuid, numeric, text)') is null
  and to_regprocedure('public.bon_cadeau_annuler_utilisation(uuid, text)') is null
  and to_regprocedure('public.bons_cadeaux_lecteur(text)') is null
  and to_regprocedure('public.bons_cadeaux_peut_utiliser(text)') is null
  and to_regprocedure('public.bons_cadeaux_hors_caisse(text)') is null
  and (select count(*) from pg_policy where polrelid in ('public.caisse_bons_cadeaux'::regclass, 'public.caisse_bons_cadeaux_mouvements'::regclass)
         and pg_get_expr(polqual, polrelid) = 'caisse_tpe_lecteur(etablissement_id)') = 2) \g /dev/null
select essai.verifier('retour arrière : caisse_bon_cadeau_annuler reprend le corps de la prod',
  (select md5(replace(prosrc, E'\r', '')) from pg_proc where oid = 'public.caisse_bon_cadeau_annuler(uuid, text, text, text)'::regprocedure) = essai.m('src_annuler')) \g /dev/null
begin;
\i :migration
commit;
select essai.verifier('migration appliquée de nouveau après le retour arrière ; vente hors caisse possible',
  essai.etat(essai.sous(:'serveur', $q$select public.bon_cadeau_vendre_hors_caisse('etab-sans', 10, 'Encore', '0791112233')$q$)) = 'ok') \g /dev/null

-- ----------------------------------------------------------------------------
-- Résultats
-- ----------------------------------------------------------------------------
\pset format aligned
\pset border 1
\pset null '-'
select n, case when ok then 'OK' else 'ÉCHEC' end as res, nom, left(detail, 160) as detail from essai.resultats order by n;
select count(*) filter (where ok is not true) = 0 as tout_ok,
       count(*) as total, count(*) filter (where ok) as reussis from essai.resultats \gset
\echo :reussis / :total
\if :tout_ok
  \echo 'ESSAI RÉUSSI'
\else
  \echo 'ESSAI EN ÉCHEC'
  do $f$ begin raise exception 'essai en échec'; end $f$;
\endif
