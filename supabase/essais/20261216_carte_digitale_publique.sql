-- ============================================================================
-- Essai de 20261216_carte_digitale_publique.sql, sur une base jetable sans réseau :
--   bash supabase/essais/jouer.sh <schema.sql> supabase/essais/20261216_carte_digitale_publique.sql \
--     supabase/migrations/20261216_carte_digitale_publique.sql \
--     supabase/migrations/20261216_carte_digitale_publique.rollback.sql \
--     supabase/essais/20261216_carte_digitale.prerequis.sql \
--     supabase/essais/20261216_carte_digitale_publique.prerequis.sql \
--     supabase/migrations/20261216_qr_permanents.sql \
--     supabase/migrations/20261216_qr_maintenance.sql \
--     supabase/migrations/20261216_carte_digitale.sql \
--     supabase/migrations/20261216_carte_digitale_publique_cible.sql \
--     supabase/migrations/20261216_carte_digitale_publique_cible.rollback.sql
-- <schema.sql> : export du schéma de la prod du 02.12.2026 (hors dépôt).
-- Prérequis, tous en production et absents de l'export : user_peut_ouvrir
-- (:extra1), carte_traductions (:extra2), lots 1 et 2 de la carte digitale
-- (:extra3 à :extra5). Le correctif D-6 du brief amendé (:extra6) se joue
-- après la migration, son inverse (:extra7) avant celui de la migration.
-- L'essai compare les empreintes des prérequis à celles de la prod
-- (relevées le 16.12.2026 en lecture seule, retours chariot retirés).
-- Jamais sur la prod : l'essai refuse de tourner s'il reconnaît une maison
-- réelle. La migration est jouée sous postgres, comme en prod. Les appels
-- passent sous des personnes (request.jwt.claims, rôle authenticated) ou sous
-- anon ; les contrôles se lisent sous le superutilisateur. Un appel et sa
-- relecture ne partagent jamais la même requête.
--
-- Maisons : A (consultant, patron, resp_cuisine, cuisinier, serveur), B
-- (consultant, patron), C (inactive), D (sans version en ligne), E (carte
-- au plafond de taille).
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

\set consultant  'a0000000-0000-4000-a000-000000000001'
\set patron_a    'a0000000-0000-4000-a000-000000000002'
\set resp_a      'a0000000-0000-4000-a000-000000000003'
\set cuisinier_a 'a0000000-0000-4000-a000-000000000004'
\set serveur_a   'a0000000-0000-4000-a000-000000000005'
\set patron_b    'a0000000-0000-4000-a000-000000000006'

-- Prérequis de la prod absents de l'export, dans l'ordre de la prod.
\i :extra1
begin;
set local role postgres;
\i :extra2
\i :extra3
\i :extra4
\i :extra5
commit;

create schema essai;
grant usage on schema essai to authenticated, anon;
create table essai.resultats (n serial primary key, nom text not null, ok boolean, detail text);
create table essai.memo (cle text primary key, valeur text);

create function essai.verifier(p_nom text, p_ok boolean, p_detail text default null) returns void
language sql security definer as $f$
  insert into essai.resultats (nom, ok, detail) values (p_nom, p_ok, p_detail);
$f$;

create function essai.noter(p_cle text, p_valeur text) returns void language sql as $f$
  insert into essai.memo (cle, valeur) values (p_cle, p_valeur)
  on conflict (cle) do update set valeur = excluded.valeur;
$f$;

create function essai.m(p_cle text) returns text language sql stable as $f$
  select valeur from essai.memo where cle = p_cle;
$f$;
create function essai.j(p_cle text) returns jsonb language sql stable as $f$
  select valeur::jsonb from essai.memo where cle = p_cle;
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

create function essai.etat(p_r jsonb) returns text language sql immutable as $f$
  select coalesce(p_r ->> 'erreur', 'ok');
$f$;

-- Nombre de lignes touchées par une écriture sous une personne : {"n": ...}.
create function essai.ecrire(p_uid text, p_sql text) returns jsonb language sql as $f$
  select essai.sous(p_uid, format('with w as (%s returning 1) select jsonb_build_object(''n'', count(*)) from w', p_sql));
$f$;
create function essai.n(p_r jsonb) returns int language sql immutable as $f$
  select (p_r ->> 'n')::int;
$f$;

-- Lecture publique sous anon.
create function essai.carte(p_espace text, p_langue text default 'fr') returns jsonb language sql as $f$
  select essai.sous(null, format('select public.carte_digitale_publique(%L, %L)', p_espace, p_langue));
$f$;
-- Résolution sous anon.
create function essai.qr(p_espace text, p_code text, p_compter boolean default true, p_source text default 'qr') returns jsonb language sql as $f$
  select essai.sous(null, format('select public.qr_resoudre(%L, %L, %L, %L)', p_espace, p_code, p_compter, p_source));
$f$;

-- Clés d'un objet, triées.
create function essai.cles(p jsonb) returns text[] language sql immutable as $f$
  select coalesce(array_agg(k collate "C" order by k collate "C"), '{}') from jsonb_object_keys(p) k;
$f$;
-- Toutes les clés d'objet d'un document, à toute profondeur.
create function essai.toutes_cles(p jsonb) returns text[] language sql immutable as $f$
  select coalesce(array_agg(distinct k), '{}')
    from jsonb_path_query(p, 'strict $.** ? (@.type() == "object")') o, jsonb_object_keys(o) k;
$f$;

-- Objets de la migration.
create function essai.objets_presents() returns int language sql stable as $f$
  select (select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace
            and p.proname in ('carte_digitale_publique', 'carte_digitale_identite_valide'))
       + (select count(*)::int from pg_attribute a where a.attrelid = 'public.espaces_publics'::regclass
            and a.attname = 'identite' and not a.attisdropped)
       + (select count(*)::int from pg_constraint c where c.conname = 'espaces_publics_identite_forme');
$f$;
create function essai.md5f(p_fn text) returns text language sql stable as $f$
  select md5(replace(pg_get_functiondef(p_fn::regprocedure), chr(13), ''));
$f$;
create function essai.md5c(p_rel text, p_con text) returns text language sql stable as $f$
  select md5(pg_get_constraintdef(c.oid)) from pg_constraint c where c.conrelid = p_rel::regclass and c.conname = p_con;
$f$;

-- Contenu d'une version : un volet, une rubrique, les articles donnés.
create function essai.art(p_id text, p_plat text, p_nom text, p_descr text default null, p_prix jsonb default '[]') returns jsonb
language sql immutable as $f$
  select jsonb_build_object('id', p_id, 'plat_id', p_plat, 'nom', p_nom, 'description', p_descr,
    'prix', p_prix, 'photo', null, 'regimes', '[]'::jsonb, 'en_avant', false);
$f$;
create function essai.contenu(p_volet text, p_rub text, p_titre_volet text, p_articles jsonb) returns jsonb
language sql immutable as $f$
  select jsonb_build_object('volets', jsonb_build_array(jsonb_build_object(
    'id', p_volet, 'titre', p_titre_volet, 'du', null, 'au', null,
    'rubriques', jsonb_build_array(jsonb_build_object('id', p_rub, 'titre', 'Plats', 'articles', p_articles)))));
$f$;

-- ----------------------------------------------------------------------------
-- 0. Prérequis : mêmes corps et mêmes contraintes qu'en prod.
-- ----------------------------------------------------------------------------
select essai.verifier('prérequis identique à la prod : ' || x.fn, essai.md5f(x.fn) = x.md5, essai.md5f(x.fn))
  from (values
    ('public.current_user_role()',                                 '179dbbe42b89e2a5404395dfc3059381'),
    ('public.user_can_access_etab(text)',                          'c4dfa112d17e88a26d72b24f006434d2'),
    ('public.user_peut_gerer(text, text[])',                       'a480502176299937c63444fc20b49dae'),
    ('public.user_peut_ouvrir(text, text[])',                      '36c2a1c68645006eb0040540e2c3a208'),
    ('public.qr_resoudre(text, text, boolean, text)',              '3e7a04cbf50eb0c29db4584d798e628a'),
    ('public.qr_mot_valide(text)',                                 'c025af0a5ac2c3eb486eec8986e24145'),
    ('public.qr_url_valide(text)',                                 '9588aeb3c434431dfea1213f3ffab387'),
    ('public.qr_jour_zurich(timestamptz)',                         'e7ae6eb241ffc38104e442381a68e1ce'),
    ('public.qr_liens_journal()',                                  'afb0d94f3758ce6c9b2c810bb0c918e0'),
    ('public.qr_liens_garde()',                                    'd85988cfde3a8a40e334d52997f81936'),
    ('public.espaces_publics_garde()',                             '8963a76a39e2168e8a70d8b7718f3f2e'),
    ('public.carte_digitale_jour_zurich(timestamptz)',             '05a8dca436d2301eb230cf249ba2390d'),
    ('public.carte_digitale_contenu_valide(jsonb)',                '79453ce9a4e5f723dff5671f04ecfb3f')
  ) as x(fn, md5) \g /dev/null

select essai.verifier('contrainte identique à la prod : ' || x.rel || '.' || x.con, essai.md5c(x.rel, x.con) = x.md5, essai.md5c(x.rel, x.con))
  from (values
    ('public.qr_liens',          'qr_liens_type_cible',        '7dc7642c2a3fe76d2f83a05a8ea3cd4c'),
    ('public.qr_liens',          'qr_liens_cible_url',         '280d15e32a85d87660d5d29e73da8e75'),
    ('public.espaces_publics',   'espaces_publics_site_forme', 'bf6983426dd66d63913ca299697d611a'),
    ('public.carte_traductions', 'carte_traductions_cle',      '889a8ee99c9ce046b8879051e66ed67b'),
    ('public.carte_traductions', 'carte_traductions_langue',   '257d622479df6a839fb3086a67222f61'),
    ('public.carte_traductions', 'carte_traductions_taille',   '7a04b49ab8c869ce415b4bb5ca0d708e')
  ) as x(rel, con, md5) \g /dev/null

select essai.verifier('politique identique à la prod : ' || x.pol,
  (select md5(coalesce(qual, '') || '|' || coalesce(with_check, '')) from pg_policies
    where schemaname = 'public' and tablename || '.' || policyname = x.pol) = x.md5)
  from (values
    ('carte_traductions.carte_traductions_ajout',  'f14bc1bf6b2ffb56265951ad21b0ea93'),
    ('carte_traductions.carte_traductions_lecture', '2f07854eb4e59fd9bf704e5e25d5efed'),
    ('carte_traductions.carte_traductions_modif',  '6a54350dd0e20d57b65e9c4d52de40d0'),
    ('carte_traductions.carte_traductions_suppr',  'e8bb33a31a885facd0c576b40fa62e76'),
    ('espaces_publics.espaces_publics_update',     'db76231bda92296c7c173943fd276bed'),
    ('espaces_publics.espaces_publics_select',     '2f07854eb4e59fd9bf704e5e25d5efed')
  ) as x(pol, md5) \g /dev/null

-- ----------------------------------------------------------------------------
-- 1. Maisons, personnes, plats, recettes, caisse, liens.
-- ----------------------------------------------------------------------------
select public.carte_digitale_jour_zurich(now()) as jour,
       public.carte_digitale_jour_zurich(now()) - 1 as hier,
       public.carte_digitale_jour_zurich(now()) + 1 as demain,
       public.carte_digitale_jour_zurich(now()) + 2 as apres_demain \gset
select essai.noter('jour', :'jour') \g /dev/null

insert into public.etablissements (id, nom, actif, logo_url) values
  ('essai-a', 'Maison A', true,  'https://stockage.example.ch/logo-a.png'),
  ('essai-b', 'Maison B', true,  'javascript:alert(1)'),
  ('essai-c', 'Maison C', false, null),
  ('essai-d', 'Maison D', true,  null),
  ('essai-e', 'Maison E', true,  null);
insert into public.profiles (id, email, prenom, role, etablissement_ids, actif) values
  (:'consultant',  'consultant@essai.invalid',  'Consultant',  'consultant',   array['essai-a', 'essai-b'], true),
  (:'patron_a',    'patron-a@essai.invalid',    'Patron A',    'patron',       array['essai-a'],            true),
  (:'resp_a',      'resp-a@essai.invalid',      'Resp A',      'resp_cuisine', array['essai-a'],            true),
  (:'cuisinier_a', 'cuisinier-a@essai.invalid', 'Cuisinier A', 'cuisinier',    array['essai-a'],            true),
  (:'serveur_a',   'serveur-a@essai.invalid',   'Serveur A',   'serveur',      array['essai-a'],            true),
  (:'patron_b',    'patron-b@essai.invalid',    'Patron B',    'patron',       array['essai-b'],            true);
select essai.noter('consultant', :'consultant'), essai.noter('patron_a', :'patron_a'), essai.noter('resp_a', :'resp_a'),
       essai.noter('cuisinier_a', :'cuisinier_a'), essai.noter('serveur_a', :'serveur_a'),
       essai.noter('patron_b', :'patron_b') \g /dev/null

insert into public.plats (id, etablissement_id, nom, categorie, actif) values
  ('plat-a1', 'essai-a', 'Tartare', 'Plats', true),
  ('plat-a2', 'essai-a', 'Rösti', 'Plats', true),
  ('plat-a3', 'essai-a', 'Bouillon', 'Plats', true),
  ('plat-a4', 'essai-a', 'Hors carte', 'Plats', true),
  ('plat-b1', 'essai-b', 'Fondue', 'Plats', true);
insert into public.recettes (id, etablissement_id, nom, statut, allergenes_ids, masquee) values
  ('rec-a1', 'essai-a', 'Sauce', null, array['gluten', 'lait'], false),
  ('rec-a2', 'essai-a', 'Ancienne sauce', 'archivée', array['oeufs'], false),
  ('rec-a3', 'essai-a', 'Fond cachée', 'validée', null, true),
  ('rec-b1', 'essai-b', 'Fromage', null, array['celeri'], false);
insert into public.plat_recettes (id, plat_id, recette_id, ordre) values
  ('pr-1', 'plat-a1', 'rec-a1', 1),
  ('pr-2', 'plat-a1', 'rec-a2', 2),
  ('pr-3', 'plat-a2', 'rec-a3', 1),
  ('pr-4', 'plat-b1', 'rec-b1', 1);

-- Caisse : a1 en rupture du jour, a2 compteur du jour à 0, a3 compteur du
-- jour à 3 et rupture d'hier, a4 épuisé durable mais absent de la carte, b1
-- épuisé durable (autre maison).
insert into public.caisse_boutons (etablissement_id, plat_id, rupture_le, epuise_durable, portions_le, portions_restantes) values
  ('essai-a', 'plat-a1', :'jour'::date, false, null, null),
  ('essai-a', 'plat-a2', null, false, :'jour'::date, 0),
  ('essai-a', 'plat-a3', :'hier'::date, false, :'jour'::date, 3),
  ('essai-a', 'plat-a4', null, true, null, null),
  ('essai-b', 'plat-b1', null, true, null, null);

insert into public.espaces_publics (etablissement_id, espace, site_officiel) values
  ('essai-a', 'maison-a', 'https://a.example.ch/'),
  ('essai-b', 'maison-b', null),
  ('essai-c', 'maison-c', 'https://c.example.ch/'),
  ('essai-d', 'maison-d', null),
  ('essai-e', 'maison-e', null);
insert into public.qr_liens (etablissement_id, code, nom, type_cible, cible_url, actif, maintenance) values
  ('essai-a', 'carte',       'Carte',       'url', 'https://a.example.ch/carte', true, false),
  ('essai-a', 'reservation', 'Réservation', 'url', 'https://a.example.ch/resa',  true, false),
  ('essai-b', 'carte',       'Carte',       'url', 'https://b.example.ch/carte', true, false),
  ('essai-b', 'reservation', 'Réservation', 'url', 'https://b.example.ch/resa',  true, true),
  ('essai-c', 'carte',       'Carte',       'url', 'https://c.example.ch/carte', true, false),
  ('essai-d', 'carte',       'Carte',       'url', 'https://d.example.ch/carte', true, false);

-- ----------------------------------------------------------------------------
-- 2. Versions, états, suggestions, traductions. Les dates passées se posent
--    sans les déclencheurs (mode replica du superutilisateur).
-- ----------------------------------------------------------------------------
select essai.noter('art1', '11111111-1111-4111-8111-000000000001'),
       essai.noter('art2', '11111111-1111-4111-8111-000000000002'),
       essai.noter('art3', '11111111-1111-4111-8111-000000000003'),
       essai.noter('art4', '11111111-1111-4111-8111-000000000004'),
       essai.noter('art5', '11111111-1111-4111-8111-000000000005'),
       essai.noter('art_arch', '11111111-1111-4111-8111-000000000009'),
       essai.noter('art_b', '22222222-2222-4222-8222-000000000001') \g /dev/null

select essai.noter('contenu_a', essai.contenu(
  '11111111-1111-4111-8111-0000000000a1', '11111111-1111-4111-8111-0000000000b1', 'La carte',
  jsonb_build_array(
    essai.art(essai.m('art1'), 'plat-a1', 'Tartare', ' Couteau ', '[{"libelle": "Grande", "chf": 42}]'),
    essai.art(essai.m('art2'), 'plat-a2', 'Rösti', null),
    essai.art(essai.m('art3'), null, 'Café', null, '[{"libelle": "", "chf": 4.5}]'),
    essai.art(essai.m('art4'), 'plat-b1', 'Plat d''une autre maison', null),
    essai.art(essai.m('art5'), 'plat-inconnu', 'Plat inconnu', null)))::text) \g /dev/null

set session_replication_role = replica;
insert into public.cartes_digitales (id, etablissement_id, titre, contenu, mise_en_ligne_le) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'essai-a', 'Ancienne',
     essai.contenu('11111111-1111-4111-8111-0000000000a9', '11111111-1111-4111-8111-0000000000b9', 'Ancienne carte',
       jsonb_build_array(essai.art(essai.m('art_arch'), 'plat-a4', 'Plat archivé'))), now() - interval '2 days'),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'essai-a', 'Carte d''hiver', essai.j('contenu_a'), now() - interval '1 hour'),
  ('aaaaaaaa-0000-4000-8000-000000000003', 'essai-a', 'Future',
     essai.contenu('11111111-1111-4111-8111-0000000000a8', '11111111-1111-4111-8111-0000000000b8', 'Future',
       jsonb_build_array(essai.art('11111111-1111-4111-8111-000000000008', null, 'Plat futur'))), now() + interval '1 day'),
  ('aaaaaaaa-0000-4000-8000-000000000004', 'essai-a', 'Brouillon',
     essai.contenu('11111111-1111-4111-8111-0000000000a7', '11111111-1111-4111-8111-0000000000b7', 'Brouillon',
       jsonb_build_array(essai.art('11111111-1111-4111-8111-000000000007', null, 'Plat brouillon'))), null),
  ('bbbbbbbb-0000-4000-8000-000000000001', 'essai-b', 'Carte B',
     essai.contenu('22222222-2222-4222-8222-0000000000a1', '22222222-2222-4222-8222-0000000000b1', 'Carte B',
       jsonb_build_array(essai.art(essai.m('art_b'), 'plat-b1', 'Fondue'))), now() - interval '3 hours'),
  ('cccccccc-0000-4000-8000-000000000001', 'essai-c', 'Carte C',
     essai.contenu('33333333-3333-4333-8333-0000000000a1', '33333333-3333-4333-8333-0000000000b1', 'Carte C',
       jsonb_build_array(essai.art('33333333-3333-4333-8333-000000000001', null, 'Plat C'))), now() - interval '3 hours'),
  ('dddddddd-0000-4000-8000-000000000001', 'essai-d', 'Carte D programmée',
     essai.contenu('44444444-4444-4444-8444-0000000000a1', '44444444-4444-4444-8444-0000000000b1', 'Carte D',
       jsonb_build_array(essai.art('44444444-4444-4444-8444-000000000001', null, 'Plat D'))), now() + interval '2 hours');

-- États : art1 épuisé aujourd'hui ; art2 épuisé hier et masqué ; l'article
-- de la version archivée épuisé aujourd'hui (hors version en ligne) ; une
-- ligne de B sous l'identifiant de art1.
insert into public.carte_digitale_etats (etablissement_id, article_id, plat_id, epuise_le, masque) values
  ('essai-a', essai.m('art1')::uuid, 'plat-a1', :'jour'::date, false),
  ('essai-a', essai.m('art2')::uuid, 'plat-a2', :'hier'::date, true),
  ('essai-a', essai.m('art_arch')::uuid, null, :'jour'::date, false),
  ('essai-b', essai.m('art1')::uuid, null, :'jour'::date, true);

-- Suggestions de A : s1 (ordre 2) et s2 (ordre 1, plat a3) du jour, s3 à
-- venir, s4 passée ; une suggestion du jour pour B.
insert into public.carte_digitale_suggestions (id, etablissement_id, titre, description, prix_chf, plat_id, du, au, ordre) values
  ('5a000000-0000-4000-8000-000000000001', 'essai-a', 'Zeste', 'Tarte au citron', 9.5, null, :'hier'::date, :'demain'::date, 2),
  ('5a000000-0000-4000-8000-000000000002', 'essai-a', 'Bouillon', null, null, 'plat-a3', :'jour'::date, :'jour'::date, 1),
  ('5a000000-0000-4000-8000-000000000003', 'essai-a', 'À venir', null, null, null, :'demain'::date, :'apres_demain'::date, 0),
  ('5a000000-0000-4000-8000-000000000004', 'essai-a', 'Passée', null, null, null, :'hier'::date, :'hier'::date, 0),
  ('5b000000-0000-4000-8000-000000000001', 'essai-b', 'Suggestion B', null, null, null, :'jour'::date, :'jour'::date, 0);
set session_replication_role = origin;

-- Traductions : A en (cinq textes de la version et des suggestions du jour,
-- un texte de l'archive, une cible blanche), A de (un texte), B en (un texte
-- aussi présent dans la version de A).
insert into public.carte_traductions (etablissement_id, langue, source, cible) values
  ('essai-a', 'en', 'Tartare', 'Beef tartare'),
  ('essai-a', 'en', 'Couteau', 'Knife-cut'),
  ('essai-a', 'en', 'Grande', 'Large'),
  ('essai-a', 'en', 'Zeste', 'Zest'),
  ('essai-a', 'en', 'La carte', 'The menu'),
  ('essai-a', 'en', 'Plat archivé', 'Archived dish'),
  ('essai-a', 'en', 'À venir', 'Coming soon'),
  ('essai-a', 'en', 'Rösti', '   '),
  ('essai-a', 'de', 'Tartare', 'Tatar'),
  ('essai-b', 'en', 'Café', 'Coffee from B');

-- ----------------------------------------------------------------------------
-- 3. Migration, deux fois (idempotence), sous postgres comme en prod.
-- ----------------------------------------------------------------------------
select essai.verifier('départ : aucun objet de la migration', essai.objets_presents() = 0, essai.objets_presents()::text) \g /dev/null
begin;
set local role postgres;
\i :migration
\i :extra6
commit;
select essai.verifier('migration et correctif appliqués : 2 fonctions, 1 colonne, 1 contrainte, sans cible_url nulle imposée', essai.objets_presents() = 4, essai.objets_presents()::text) \g /dev/null
begin;
set local role postgres;
\i :migration
\i :extra6
commit;
select essai.verifier('migration rejouée : acceptée, mêmes objets', essai.objets_presents() = 4, essai.objets_presents()::text) \g /dev/null
select essai.verifier('correctif : aucune contrainte cible_url nulle, garde du type url inchangée',
  not exists (select 1 from pg_constraint where conname = 'qr_liens_cible_carte_digitale')
  and essai.md5c('public.qr_liens', 'qr_liens_cible_url') = '280d15e32a85d87660d5d29e73da8e75') \g /dev/null

-- ----------------------------------------------------------------------------
-- 4. Relecture statique.
-- ----------------------------------------------------------------------------
select essai.verifier('carte_digitale_publique : security definer, stable, search_path fixé, propriétaire postgres',
  (select p.prosecdef and p.provolatile = 's' and p.proconfig = array['search_path=public, pg_temp']
          and pg_get_userbyid(p.proowner) = 'postgres'
     from pg_proc p where p.oid = 'public.carte_digitale_publique(text, text)'::regprocedure),
  (select row(p.prosecdef, p.provolatile, p.proconfig, pg_get_userbyid(p.proowner))::text
     from pg_proc p where p.oid = 'public.carte_digitale_publique(text, text)'::regprocedure)) \g /dev/null

select essai.verifier('carte_digitale_publique : exécutable par anon, authenticated et service_role seulement',
  (select array_agg(a.grantee::regrole::text order by a.grantee::regrole::text)
     from pg_proc p, aclexplode(p.proacl) a
    where p.oid = 'public.carte_digitale_publique(text, text)'::regprocedure and a.privilege_type = 'EXECUTE'
      and a.grantee <> 0) = array['anon', 'authenticated', 'postgres', 'service_role']
  and not has_function_privilege('public', 'public.carte_digitale_publique(text, text)', 'EXECUTE'),
  (select proacl::text from pg_proc where oid = 'public.carte_digitale_publique(text, text)'::regprocedure)) \g /dev/null

select essai.verifier('carte_digitale_identite_valide : ni anon ni public ; authenticated oui',
  not has_function_privilege('anon', 'public.carte_digitale_identite_valide(jsonb)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.carte_digitale_identite_valide(jsonb)', 'EXECUTE')
  and (select p.provolatile = 'i' and not p.prosecdef from pg_proc p
        where p.oid = 'public.carte_digitale_identite_valide(jsonb)'::regprocedure)) \g /dev/null

select essai.verifier('anon : les deux portes du chantier et aucune autre fonction qr_ ou carte_digitale',
  (select array_agg(p.proname::text order by p.proname)
     from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and (p.proname like 'qr\_%' or p.proname like 'carte\_digitale%' or p.proname like 'cartes\_digitales%'
           or p.proname like 'espaces\_publics%')
      and has_function_privilege('anon', p.oid, 'EXECUTE')) = array['carte_digitale_publique', 'qr_resoudre'],
  (select string_agg(p.proname, ', ') from pg_proc p
    where p.pronamespace = 'public'::regnamespace and (p.proname like 'qr\_%' or p.proname like 'carte\_digitale%')
      and has_function_privilege('anon', p.oid, 'EXECUTE'))) \g /dev/null

select essai.verifier('qr_resoudre : droits inchangés (anon, authenticated, service_role)',
  has_function_privilege('anon', 'public.qr_resoudre(text, text, boolean, text)', 'EXECUTE')
  and (select p.prosecdef and p.provolatile = 'v' from pg_proc p
        where p.oid = 'public.qr_resoudre(text, text, boolean, text)'::regprocedure)
  and (select count(*) from pg_proc where proname = 'qr_resoudre') = 1) \g /dev/null

select essai.verifier('identite : modifiable par authenticated (droit de colonne), rien pour anon',
  has_column_privilege('authenticated', 'public.espaces_publics', 'identite', 'UPDATE')
  and has_column_privilege('authenticated', 'public.espaces_publics', 'identite', 'SELECT')
  and not has_column_privilege('anon', 'public.espaces_publics', 'identite', 'SELECT')
  and not has_table_privilege('anon', 'public.espaces_publics', 'SELECT')) \g /dev/null

select essai.verifier('politiques d''espaces_publics inchangées (aucune neuve)',
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'espaces_publics') = 3) \g /dev/null

-- ----------------------------------------------------------------------------
-- 5. Lecture anonyme de la carte de A.
-- ----------------------------------------------------------------------------
select essai.noter('rA', essai.carte('maison-a')::text) \g /dev/null

select essai.verifier('A fr : statut ok', essai.j('rA') ->> 'statut' = 'ok', essai.m('rA')) \g /dev/null
select essai.verifier('A fr : clés de premier niveau exactes',
  essai.cles(essai.j('rA')) = array['allergenes', 'epuises_caisse', 'espace', 'etats', 'identite', 'jour', 'langue',
                                    'maison', 'statut', 'suggestions', 'traductions', 'version'],
  essai.cles(essai.j('rA'))::text) \g /dev/null
select essai.verifier('A fr : espace, langue, jour de Zurich',
  essai.j('rA') ->> 'espace' = 'maison-a' and essai.j('rA') ->> 'langue' = 'fr'
  and essai.j('rA') ->> 'jour' = essai.m('jour')) \g /dev/null
select essai.verifier('A fr : maison (nom, site, logo valide, réservation active)',
  essai.j('rA') -> 'maison' = '{"nom": "Maison A", "site": "https://a.example.ch/", "logo": "https://stockage.example.ch/logo-a.png", "reservation": true}'::jsonb,
  (essai.j('rA') -> 'maison')::text) \g /dev/null
select essai.verifier('A fr : identité nulle par défaut', jsonb_typeof(essai.j('rA') -> 'identite') = 'null') \g /dev/null
select essai.verifier('A fr : la version en ligne, et seulement elle (ni archive, ni programmée, ni brouillon)',
  essai.cles(essai.j('rA') -> 'version') = array['contenu', 'id', 'mise_en_ligne_le', 'titre']
  and essai.j('rA') #>> '{version,id}' = 'aaaaaaaa-0000-4000-8000-000000000002'
  and essai.j('rA') #>> '{version,titre}' = 'Carte d''hiver'
  and essai.j('rA') #> '{version,contenu}' = essai.j('contenu_a')
  and (essai.j('rA') #>> '{version,mise_en_ligne_le}')::timestamptz
      = (select mise_en_ligne_le from public.cartes_digitales where id = 'aaaaaaaa-0000-4000-8000-000000000002'),
  ((essai.j('rA') -> 'version') - 'contenu')::text) \g /dev/null
select essai.verifier('A fr : aucun texte d''une autre version',
  position('Plat archivé' in essai.m('rA')) = 0 and position('Plat futur' in essai.m('rA')) = 0
  and position('Plat brouillon' in essai.m('rA')) = 0 and position('Fondue' in essai.m('rA')) = 0) \g /dev/null
select essai.verifier('A fr : états des articles de la version seulement, épuisé selon le jour',
  essai.j('rA') -> 'etats' = jsonb_build_object(
    essai.m('art1'), '{"epuise": true, "masque": false}'::jsonb,
    essai.m('art2'), '{"epuise": false, "masque": true}'::jsonb),
  (essai.j('rA') -> 'etats')::text) \g /dev/null
select essai.verifier('A fr : épuisés de la caisse (rupture du jour, compteur à 0), rien hors carte ni d''une autre maison',
  essai.j('rA') -> 'epuises_caisse' = '["plat-a1", "plat-a2"]'::jsonb, (essai.j('rA') -> 'epuises_caisse')::text) \g /dev/null
select essai.verifier('A fr : suggestions du jour, par ordre, cinq clés',
  (select array_agg(s ->> 'id' order by n) from jsonb_array_elements(essai.j('rA') -> 'suggestions') with ordinality x(s, n))
    = array['5a000000-0000-4000-8000-000000000002', '5a000000-0000-4000-8000-000000000001']
  and not exists (select 1 from jsonb_array_elements(essai.j('rA') -> 'suggestions') s
                   where essai.cles(s) <> array['description', 'id', 'plat_id', 'prix_chf', 'titre'])
  and essai.j('rA') -> 'suggestions' -> 1 = '{"id": "5a000000-0000-4000-8000-000000000001", "titre": "Zeste", "description": "Tarte au citron", "prix_chf": 9.5, "plat_id": null}'::jsonb,
  (essai.j('rA') -> 'suggestions')::text) \g /dev/null
select essai.verifier('A fr : allergènes (plats de la maison cités, recettes non archivées, cachées comprises)',
  essai.j('rA') -> 'allergenes' = '{"plats": {"plat-a1": ["rec-a1", "rec-a2"], "plat-a2": ["rec-a3"], "plat-a3": []},
                                    "recettes": {"rec-a1": ["gluten", "lait"], "rec-a3": []}}'::jsonb,
  (essai.j('rA') -> 'allergenes')::text) \g /dev/null
select essai.verifier('A fr : traductions vides en français', essai.j('rA') -> 'traductions' = '{}'::jsonb) \g /dev/null
select essai.verifier('A fr : aucune clé interne, à toute profondeur',
  not (essai.toutes_cles(essai.j('rA')) && array['notes', 'cree_par', 'cree_le', 'modifie_par', 'modifie_le',
       'etablissement_id', 'cout', 'cout_matiere', 'marge', 'prix_achat', 'prix_vente', 'fournisseur', 'stock',
       'portions_restantes', 'portions_le', 'rupture_le', 'epuise_le', 'epuise_durable', 'restauree_de',
       'created_by', 'updated_by', 'nombre', 'cible_url', 'email', 'adresse', 'tel']),
  essai.toutes_cles(essai.j('rA'))::text) \g /dev/null

-- Sous une personne connectée : la même réponse.
select essai.noter('rA_auth', essai.sous(essai.m('serveur_a'), 'select public.carte_digitale_publique(''maison-a'')')::text) \g /dev/null
select essai.verifier('authenticated : même réponse que l''anonyme', essai.j('rA_auth') = essai.j('rA')) \g /dev/null

-- ----------------------------------------------------------------------------
-- 6. Langues.
-- ----------------------------------------------------------------------------
select essai.noter('rA_en', essai.carte('maison-a', 'en')::text) \g /dev/null
select essai.verifier('A en : traductions des textes de la version et des suggestions du jour, cible non blanche, rien de B',
  essai.j('rA_en') -> 'traductions' = '{"Tartare": "Beef tartare", "Couteau": "Knife-cut", "Grande": "Large",
                                        "Zeste": "Zest", "La carte": "The menu"}'::jsonb,
  (essai.j('rA_en') -> 'traductions')::text) \g /dev/null
select essai.verifier('A en : même carte que fr, langue en',
  essai.j('rA_en') - 'traductions' - 'langue' = essai.j('rA') - 'traductions' - 'langue'
  and essai.j('rA_en') ->> 'langue' = 'en') \g /dev/null
select essai.noter('rA_de', essai.carte('maison-a', 'de')::text) \g /dev/null
select essai.verifier('A de : traductions allemandes seulement',
  essai.j('rA_de') -> 'traductions' = '{"Tartare": "Tatar"}'::jsonb, (essai.j('rA_de') -> 'traductions')::text) \g /dev/null
select essai.verifier('langue refusée (it, FR, vide, nulle) : introuvable',
  essai.carte('maison-a', 'it') = '{"statut": "introuvable"}'::jsonb
  and essai.carte('maison-a', 'FR') = '{"statut": "introuvable"}'::jsonb
  and essai.carte('maison-a', '') = '{"statut": "introuvable"}'::jsonb
  and essai.sous(null, 'select public.carte_digitale_publique(''maison-a'', null)') = '{"statut": "introuvable"}'::jsonb) \g /dev/null
select essai.verifier('langue par défaut : fr',
  essai.sous(null, 'select public.carte_digitale_publique(''maison-a'')') -> 'langue' = '"fr"'::jsonb) \g /dev/null

-- ----------------------------------------------------------------------------
-- 7. Espaces : inconnu, mal formé, maison inactive, sans version, autre maison.
-- ----------------------------------------------------------------------------
select essai.verifier('espace ' || coalesce(x.e, 'nul') || ' : introuvable',
  essai.sous(null, format('select public.carte_digitale_publique(%L)', x.e)) = '{"statut": "introuvable"}'::jsonb,
  essai.sous(null, format('select public.carte_digitale_publique(%L)', x.e))::text)
  from (values ('inconnu'), ('a'), ('-maison'), ('maison a'), ('../maison-a'), ('maison-a/en'), (null), (''),
               (repeat('m', 41)), ('maison-c')) as x(e) \g /dev/null
select essai.verifier('espace en majuscules : ramené en minuscules',
  essai.carte('MAISON-A') = essai.j('rA')) \g /dev/null
select essai.verifier('maison sans version en ligne (programmée seulement) : vide, nom et site',
  essai.carte('maison-d') = '{"statut": "vide", "maison": {"nom": "Maison D", "site": null}}'::jsonb,
  essai.carte('maison-d')::text) \g /dev/null

select essai.noter('rB', essai.carte('maison-b', 'en')::text) \g /dev/null
select essai.verifier('B : sa version, aucun état ni texte de A, logo refusé, réservation en maintenance',
  essai.j('rB') #>> '{version,id}' = 'bbbbbbbb-0000-4000-8000-000000000001'
  and essai.j('rB') -> 'etats' = '{}'::jsonb
  and essai.j('rB') -> 'maison' = '{"nom": "Maison B", "site": null, "logo": null, "reservation": false}'::jsonb
  and essai.j('rB') -> 'epuises_caisse' = '["plat-b1"]'::jsonb
  and essai.j('rB') -> 'allergenes' = '{"plats": {"plat-b1": ["rec-b1"]}, "recettes": {"rec-b1": ["celeri"]}}'::jsonb
  and (essai.j('rB') -> 'suggestions') = '[{"id": "5b000000-0000-4000-8000-000000000001", "titre": "Suggestion B", "description": null, "prix_chf": null, "plat_id": null}]'::jsonb
  and essai.j('rB') -> 'traductions' = '{}'::jsonb
  and position('Tartare' in essai.m('rB')) = 0,
  essai.m('rB')) \g /dev/null

-- ----------------------------------------------------------------------------
-- 8. Le lendemain à Zurich : épuisés et suggestions tombent seuls.
--    Le jour de Zurich est remplacé le temps d'une transaction annulée.
-- ----------------------------------------------------------------------------
begin;
create or replace function public.carte_digitale_jour_zurich(p_instant timestamptz)
returns date language sql stable set search_path to 'pg_catalog', 'pg_temp'
as $x$ select (p_instant at time zone 'Europe/Zurich')::date + 1; $x$;
select essai.carte('maison-a')::text as lendemain \gset
rollback;
select essai.noter('rA_lendemain', :'lendemain') \g /dev/null
select essai.verifier('lendemain : plus aucun épuisé (carte et caisse), masqué gardé, suggestions du lendemain',
  essai.j('rA_lendemain') ->> 'jour' = (essai.m('jour')::date + 1)::text
  and essai.j('rA_lendemain') -> 'etats' = jsonb_build_object(
    essai.m('art1'), '{"epuise": false, "masque": false}'::jsonb,
    essai.m('art2'), '{"epuise": false, "masque": true}'::jsonb)
  and essai.j('rA_lendemain') -> 'epuises_caisse' = '[]'::jsonb
  and (select array_agg(s ->> 'titre' order by n) from jsonb_array_elements(essai.j('rA_lendemain') -> 'suggestions') with ordinality x(s, n))
      = array['À venir', 'Zeste'],
  essai.m('rA_lendemain')) \g /dev/null
select essai.verifier('lendemain : le jour de Zurich est rétabli après l''annulation',
  essai.md5f('public.carte_digitale_jour_zurich(timestamptz)') = '05a8dca436d2301eb230cf249ba2390d') \g /dev/null

-- ----------------------------------------------------------------------------
-- 9. L'anonyme ne lit aucune table directement.
-- ----------------------------------------------------------------------------
select essai.verifier('anon : lecture directe refusée ou vide sur ' || t,
  essai.etat(essai.sous(null, format('select to_jsonb(count(*)) from public.%I', t))) = '42501'
  or essai.sous(null, format('select to_jsonb(count(*)) from public.%I', t)) = '0'::jsonb,
  essai.sous(null, format('select to_jsonb(count(*)) from public.%I', t))::text)
  from unnest(array['cartes_digitales', 'cartes_digitales_versions', 'carte_digitale_etats', 'carte_digitale_suggestions',
                    'carte_traductions', 'espaces_publics', 'qr_liens', 'caisse_boutons', 'recettes', 'plat_recettes']) t \g /dev/null
select essai.verifier('anon : aucun passage compté par la lecture de la carte',
  (select count(*) from public.qr_passages) = 0) \g /dev/null

-- ----------------------------------------------------------------------------
-- 10. Identité de la maison.
-- ----------------------------------------------------------------------------
select essai.noter('r', essai.ecrire(essai.m('patron_a'),
  $$update public.espaces_publics set identite = '{"police": "serif-carte", "papier": "#fbf8f1", "encre": "#1d1d1b", "accent": "#7a2e1f"}' where etablissement_id = 'essai-a'$$)::text) \g /dev/null
select essai.verifier('identité : patron de A accepté', essai.n(essai.j('r')) = 1, essai.m('r')) \g /dev/null
select essai.verifier('identité : rendue par la carte publique',
  essai.carte('maison-a') -> 'identite' = '{"police": "serif-carte", "papier": "#fbf8f1", "encre": "#1d1d1b", "accent": "#7a2e1f"}'::jsonb) \g /dev/null
select essai.noter('r', essai.ecrire(essai.m('consultant'),
  $$update public.espaces_publics set identite = '{"police": "grotesque", "papier": "#ffffff", "encre": "#000000", "accent": "#003042"}' where etablissement_id = 'essai-a'$$)::text) \g /dev/null
select essai.verifier('identité : consultant accepté', essai.n(essai.j('r')) = 1, essai.m('r')) \g /dev/null

select essai.noter('id_avant', (select identite::text from public.espaces_publics where etablissement_id = 'essai-a')) \g /dev/null
select essai.verifier('identité : ' || x.qui || ' refusé (aucune ligne)',
  essai.n(essai.ecrire(essai.m(x.qui),
    $$update public.espaces_publics set identite = '{"police": "pirate", "papier": "#000000", "encre": "#000000", "accent": "#000000"}' where etablissement_id = 'essai-a'$$)) = 0)
  from (values ('resp_a'), ('cuisinier_a'), ('serveur_a'), ('patron_b')) as x(qui) \g /dev/null
select essai.verifier('identité : anonyme refusé (42501)',
  essai.etat(essai.ecrire(null,
    $$update public.espaces_publics set identite = null where etablissement_id = 'essai-a'$$)) = '42501') \g /dev/null
select essai.verifier('identité : inchangée après les refus',
  (select identite::text from public.espaces_publics where etablissement_id = 'essai-a') = essai.m('id_avant')) \g /dev/null

select essai.verifier('identité refusée (23514) : ' || x.nom,
  essai.etat(essai.ecrire(essai.m('patron_a'), format(
    $$update public.espaces_publics set identite = %L::jsonb where etablissement_id = 'essai-a'$$, x.v))) = '23514',
  essai.ecrire(essai.m('patron_a'), format(
    $$update public.espaces_publics set identite = %L::jsonb where etablissement_id = 'essai-a'$$, x.v))::text)
  from (values
    ('trois clés',          '{"police": "a", "papier": "#ffffff", "encre": "#000000"}'),
    ('cinq clés',           '{"police": "a", "papier": "#ffffff", "encre": "#000000", "accent": "#000000", "logo": "x"}'),
    ('clé inconnue',        '{"police": "a", "papier": "#ffffff", "encre": "#000000", "fond": "#000000"}'),
    ('hex en majuscules',   '{"police": "a", "papier": "#FFFFFF", "encre": "#000000", "accent": "#000000"}'),
    ('hex court',           '{"police": "a", "papier": "#fff", "encre": "#000000", "accent": "#000000"}'),
    ('hex sans dièse',      '{"police": "a", "papier": "ffffff", "encre": "#000000", "accent": "#000000"}'),
    ('hex et saut de ligne', '{"police": "a", "papier": "#ffffff\n", "encre": "#000000", "accent": "#000000"}'),
    ('couleur nommée',      '{"police": "a", "papier": "white", "encre": "#000000", "accent": "#000000"}'),
    ('police majuscule',    '{"police": "Serif", "papier": "#ffffff", "encre": "#000000", "accent": "#000000"}'),
    ('police avec espace',  '{"police": "serif carte", "papier": "#ffffff", "encre": "#000000", "accent": "#000000"}'),
    ('police vide',         '{"police": "", "papier": "#ffffff", "encre": "#000000", "accent": "#000000"}'),
    ('police de 41',        '{"police": "' || repeat('a', 41) || '", "papier": "#ffffff", "encre": "#000000", "accent": "#000000"}'),
    ('police nombre',       '{"police": 12, "papier": "#ffffff", "encre": "#000000", "accent": "#000000"}'),
    ('accent nul',          '{"police": "a", "papier": "#ffffff", "encre": "#000000", "accent": null}'),
    ('objet imbriqué',      '{"police": {"x": 1}, "papier": "#ffffff", "encre": "#000000", "accent": "#000000"}'),
    ('tableau',             '["a", "#ffffff", "#000000", "#000000"]'),
    ('chaîne',              '"serif"'),
    ('null json',           'null'),
    ('objet vide',          '{}')
  ) as x(nom, v) \g /dev/null

select essai.verifier('identité acceptée : police de 40, chiffres et tirets',
  essai.n(essai.ecrire(essai.m('patron_a'), format(
    $$update public.espaces_publics set identite = %L::jsonb where etablissement_id = 'essai-a'$$,
    '{"police": "' || repeat('a', 38) || '-1", "papier": "#0a0b0c", "encre": "#ffffff", "accent": "#123abc"}'))) = 1) \g /dev/null
select essai.verifier('identité : remise à nulle par le patron',
  essai.n(essai.ecrire(essai.m('patron_a'),
    $$update public.espaces_publics set identite = null where etablissement_id = 'essai-a'$$)) = 1) \g /dev/null
select essai.verifier('identité : relue nulle',
  (select identite is null from public.espaces_publics where etablissement_id = 'essai-a')) \g /dev/null
select essai.verifier('identité : patron de B accepté sur sa maison',
  essai.n(essai.ecrire(essai.m('patron_b'),
    $$update public.espaces_publics set identite = '{"police": "b", "papier": "#ffffff", "encre": "#000000", "accent": "#000000"}' where etablissement_id = 'essai-b'$$)) = 1) \g /dev/null
select essai.verifier('identité : l''espace reste figé',
  essai.etat(essai.ecrire(essai.m('patron_a'),
    $$update public.espaces_publics set espace = 'autre' where etablissement_id = 'essai-a'$$)) = '42501') \g /dev/null

-- ----------------------------------------------------------------------------
-- 11. QR vers la carte digitale.
-- ----------------------------------------------------------------------------
select essai.verifier('qr url inchangé : ok et cible', essai.qr('maison-a', 'carte', false) = '{"statut": "ok", "cible": "https://a.example.ch/carte"}'::jsonb) \g /dev/null

select essai.verifier('type refusé (23514) : ' || x.nom,
  essai.etat(essai.ecrire(essai.m('patron_a'), format(
    $$update public.qr_liens set type_cible = %L, cible_url = %L where etablissement_id = 'essai-a' and code = 'carte'$$, x.t, x.u))) = '23514')
  from (values ('carte_imprimee', 'carte_imprimee', null),
               ('url sans adresse', 'url', null)) as x(nom, t, u) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('serveur_a'),
  $$update public.qr_liens set type_cible = 'carte_digitale' where etablissement_id = 'essai-a' and code = 'carte'$$)::text) \g /dev/null
select essai.verifier('carte_digitale : serveur refusé (aucune ligne)', essai.n(essai.j('r')) = 0, essai.m('r')) \g /dev/null
select essai.noter('r', essai.ecrire(essai.m('patron_a'),
  $$update public.qr_liens set type_cible = 'carte_digitale' where etablissement_id = 'essai-a' and code = 'carte'$$)::text) \g /dev/null
select essai.verifier('carte_digitale : patron de A accepté', essai.n(essai.j('r')) = 1, essai.m('r')) \g /dev/null
select essai.verifier('carte_digitale : historique écrit (type et cible)',
  (select h.apres ->> 'type_cible' = 'carte_digitale' and h.apres ->> 'cible_url' = 'https://a.example.ch/carte'
          and h.avant ->> 'cible_url' = 'https://a.example.ch/carte'
     from public.qr_liens_historique h join public.qr_liens l on l.id = h.lien_id
    where l.etablissement_id = 'essai-a' and l.code = 'carte' order by h.created_at desc limit 1)) \g /dev/null

select essai.verifier('qr carte_digitale avec version en ligne : ok et menu',
  essai.qr('maison-a', 'carte') = '{"statut": "ok", "menu": "maison-a"}'::jsonb, essai.qr('maison-a', 'carte', false)::text) \g /dev/null
select essai.verifier('qr carte_digitale : passage compté en qr',
  (select p.nombre from public.qr_passages p join public.qr_liens l on l.id = p.lien_id
    where l.etablissement_id = 'essai-a' and l.code = 'carte' and p.source = 'qr') = 1) \g /dev/null
select essai.verifier('qr carte_digitale depuis la carte : compté en carte',
  essai.qr('maison-a', 'CARTE', true, 'carte') = '{"statut": "ok", "menu": "maison-a"}'::jsonb) \g /dev/null
select essai.verifier('qr carte_digitale : passages qr 1 et carte 1',
  (select jsonb_object_agg(p.source, p.nombre) from public.qr_passages p join public.qr_liens l on l.id = p.lien_id
    where l.etablissement_id = 'essai-a' and l.code = 'carte') = '{"qr": 1, "carte": 1}'::jsonb) \g /dev/null
select essai.verifier('qr carte_digitale sans compter : aucun passage de plus',
  essai.qr('maison-a', 'carte', false) = '{"statut": "ok", "menu": "maison-a"}'::jsonb
  and (select sum(p.nombre) from public.qr_passages p) = 2) \g /dev/null

update public.qr_liens set maintenance = true where etablissement_id = 'essai-a' and code = 'carte';
select essai.verifier('qr carte_digitale en maintenance : maintenance (priorité gardée)',
  essai.qr('maison-a', 'carte') = '{"statut": "maintenance", "site": "https://a.example.ch/"}'::jsonb) \g /dev/null
update public.qr_liens set maintenance = false, actif = false where etablissement_id = 'essai-a' and code = 'carte';
select essai.verifier('qr carte_digitale désactivé : inactif (priorité gardée)',
  essai.qr('maison-a', 'carte') = '{"statut": "inactif", "site": "https://a.example.ch/"}'::jsonb) \g /dev/null
update public.qr_liens set actif = true where etablissement_id = 'essai-a' and code = 'carte';
select essai.verifier('qr : aucun passage compté en maintenance ni désactivé',
  (select sum(p.nombre) from public.qr_passages p) = 2) \g /dev/null

select essai.noter('r', essai.ecrire(essai.m('patron_a'),
  $$update public.qr_liens set type_cible = 'url' where etablissement_id = 'essai-a' and code = 'carte'$$)::text) \g /dev/null
select essai.verifier('retour à l''adresse web d''un geste : accepté', essai.n(essai.j('r')) = 1, essai.m('r')) \g /dev/null
select essai.verifier('retour à l''adresse web : la cible gardée sert',
  essai.qr('maison-a', 'carte', false) = '{"statut": "ok", "cible": "https://a.example.ch/carte"}'::jsonb) \g /dev/null
select essai.verifier('carte_digitale sans adresse : accepté aussi',
  essai.n(essai.ecrire(essai.m('patron_a'),
    $$update public.qr_liens set type_cible = 'carte_digitale', cible_url = null where etablissement_id = 'essai-a' and code = 'carte'$$)) = 1) \g /dev/null
select essai.verifier('carte_digitale sans adresse : ok et menu',
  essai.qr('maison-a', 'carte', false) = '{"statut": "ok", "menu": "maison-a"}'::jsonb) \g /dev/null

update public.qr_liens set type_cible = 'carte_digitale', cible_url = null where etablissement_id = 'essai-d' and code = 'carte';
select essai.verifier('qr carte_digitale sans version en ligne (programmée seulement) : inactif, rien compté',
  essai.qr('maison-d', 'carte') = '{"statut": "inactif"}'::jsonb
  and (select sum(p.nombre) from public.qr_passages p) = 2) \g /dev/null
update public.qr_liens set type_cible = 'carte_digitale', cible_url = null where etablissement_id = 'essai-c' and code = 'carte';
select essai.verifier('qr carte_digitale d''une maison inactive : inactif',
  essai.qr('maison-c', 'carte') = '{"statut": "inactif", "site": "https://c.example.ch/"}'::jsonb) \g /dev/null
select essai.verifier('qr : codes et espaces inconnus inchangés',
  essai.qr('maison-a', 'inconnu') = '{"statut": "introuvable", "site": "https://a.example.ch/"}'::jsonb
  and essai.qr('inconnu', 'carte') = '{"statut": "introuvable"}'::jsonb
  and essai.qr('maison-a', 'reservation', false) = '{"statut": "ok", "cible": "https://a.example.ch/resa"}'::jsonb) \g /dev/null
select essai.verifier('qr : source inconnue refusée (22023)',
  essai.etat(essai.qr('maison-a', 'carte', true, 'autre')) = '22023') \g /dev/null

-- ----------------------------------------------------------------------------
-- 12. Plafond de 512 Ko : traductions retirées, puis vide.
-- ----------------------------------------------------------------------------
select essai.noter('contenu_e', jsonb_build_object('volets', jsonb_build_array(jsonb_build_object(
  'id', '55555555-5555-4555-8555-0000000000a1', 'titre', 'Grande carte', 'du', null, 'au', null,
  'rubriques', (select jsonb_agg(jsonb_build_object(
      'id', format('55555555-5555-4555-8555-%s', lpad(r::text, 12, '0')), 'titre', 'Rubrique ' || r,
      'articles', (select jsonb_agg(essai.art(format('55555555-5555-4555-9555-%s', lpad((r * 1000 + i)::text, 12, '0')),
                                              null, 'Article ' || r || '-' || i,
                                              rpad(r || '-' || i || ' ', 600, 'x')))
                     from generate_series(1, 125) i)))
    from generate_series(1, 4) r))))::text) \g /dev/null
select essai.verifier('plafond : contenu de plus de 360 Ko accepté par la forme',
  octet_length(essai.m('contenu_e')) > 368640 and public.carte_digitale_contenu_valide(essai.j('contenu_e')),
  octet_length(essai.m('contenu_e'))::text) \g /dev/null
set session_replication_role = replica;
insert into public.cartes_digitales (id, etablissement_id, titre, contenu, mise_en_ligne_le) values
  ('eeeeeeee-0000-4000-8000-000000000001', 'essai-e', 'Grande', essai.j('contenu_e'), now() - interval '1 hour');
set session_replication_role = origin;
insert into public.carte_traductions (etablissement_id, langue, source, cible)
  select 'essai-e', 'en', btrim(a ->> 'description'), rpad('en ' || (a ->> 'nom') || ' ', 600, 'y')
    from jsonb_path_query(essai.j('contenu_e'), '$.volets[*].rubriques[*].articles[*]') a;

select essai.noter('rE_fr', essai.carte('maison-e')::text) \g /dev/null
select essai.noter('rE_en', essai.carte('maison-e', 'en')::text) \g /dev/null
select essai.verifier('plafond : fr sous 512 Ko, en entier',
  essai.j('rE_fr') ->> 'statut' = 'ok' and octet_length(essai.j('rE_fr')::text) <= 524288,
  octet_length(essai.j('rE_fr')::text)::text) \g /dev/null
select essai.verifier('plafond : en au-delà de 512 Ko avec traductions, rendu sans traductions',
  essai.j('rE_en') ->> 'statut' = 'ok' and essai.j('rE_en') -> 'traductions' = '{}'::jsonb
  and octet_length(essai.j('rE_en')::text) <= 524288
  and (select count(*) from public.carte_traductions where etablissement_id = 'essai-e') = 500,
  octet_length(essai.j('rE_en')::text)::text) \g /dev/null

set session_replication_role = replica;
insert into public.carte_digitale_suggestions (etablissement_id, titre, description, du, au, ordre)
  select 'essai-e', rpad('Suggestion ' || i || ' ', 120, 's'), rpad('', 400, 'd'), :'jour'::date, :'jour'::date, i
    from generate_series(1, 300) i;
set session_replication_role = origin;
select essai.verifier('plafond : toujours au-delà sans traductions, statut vide',
  essai.carte('maison-e') = '{"statut": "vide", "maison": {"nom": "Maison E", "site": null}}'::jsonb,
  left(essai.carte('maison-e')::text, 200)) \g /dev/null
delete from public.carte_digitale_suggestions where etablissement_id = 'essai-e';

-- ----------------------------------------------------------------------------
-- 13. Retour arrière : refusé tant qu'un lien mène à la carte digitale,
--     puis deux fois, puis un aller et retour de plus.
-- ----------------------------------------------------------------------------
\set ON_ERROR_STOP 0
begin;
set local role postgres;
\i :extra7
\i :inverse
commit;
\set ON_ERROR_STOP 1
select essai.verifier('retour arrière refusé avec des liens carte_digitale : rien retiré',
  essai.objets_presents() = 4) \g /dev/null

update public.qr_liens set type_cible = 'url', cible_url = 'https://a.example.ch/carte' where etablissement_id = 'essai-a' and code = 'carte';
update public.qr_liens set type_cible = 'url', cible_url = 'https://c.example.ch/carte' where etablissement_id = 'essai-c' and code = 'carte';
update public.qr_liens set type_cible = 'url', cible_url = 'https://d.example.ch/carte' where etablissement_id = 'essai-d' and code = 'carte';

begin;
set local role postgres;
\i :extra7
\i :inverse
commit;
select essai.verifier('retour arrière : plus aucun objet de la migration', essai.objets_presents() = 0, essai.objets_presents()::text) \g /dev/null
select essai.verifier('retour arrière : qr_resoudre et type_cible identiques à la prod',
  essai.md5f('public.qr_resoudre(text, text, boolean, text)') = '3e7a04cbf50eb0c29db4584d798e628a'
  and essai.md5c('public.qr_liens', 'qr_liens_type_cible') = '7dc7642c2a3fe76d2f83a05a8ea3cd4c'
  and has_function_privilege('anon', 'public.qr_resoudre(text, text, boolean, text)', 'EXECUTE'),
  essai.md5f('public.qr_resoudre(text, text, boolean, text)')) \g /dev/null
select essai.verifier('retour arrière : qr url rend la même réponse',
  essai.qr('maison-a', 'carte', false) = '{"statut": "ok", "cible": "https://a.example.ch/carte"}'::jsonb) \g /dev/null
begin;
set local role postgres;
\i :extra7
\i :inverse
commit;
select essai.verifier('retour arrière rejoué : accepté', essai.objets_presents() = 0) \g /dev/null
begin;
set local role postgres;
\i :migration
\i :extra6
commit;
select essai.verifier('migration reposée après le retour arrière, identités nulles',
  essai.objets_presents() = 4 and (select count(*) from public.espaces_publics where identite is not null) = 0) \g /dev/null
begin;
set local role postgres;
\i :extra7
\i :inverse
commit;
select essai.verifier('fin : état de départ', essai.objets_presents() = 0) \g /dev/null

-- ----------------------------------------------------------------------------
-- Résultats
-- ----------------------------------------------------------------------------
\pset format aligned
\pset border 1
\pset null '-'
select n, case when ok then 'OK' else 'ÉCHEC' end as res, nom from essai.resultats order by n;
select n, nom, detail from essai.resultats where ok is not true order by n;
select count(*) filter (where ok is not true) = 0 as tout_ok,
       count(*) as total, count(*) filter (where ok) as reussis from essai.resultats \gset
\echo :reussis / :total
\if :tout_ok
  \echo 'ESSAI RÉUSSI'
\else
  \echo 'ESSAI EN ÉCHEC'
  do $f$ begin raise exception 'essai en échec'; end $f$;
\endif
