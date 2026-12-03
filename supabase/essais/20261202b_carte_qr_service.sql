-- ============================================================================
-- Essai de 20261202b_carte_qr_service.sql (carte par QR, lot 3), sur une base
-- jetable sans réseau :
--   cat <schema.sql> supabase/migrations/20261202_carte_qr_tables.sql > <schema-lot2.sql>
--   bash supabase/essais/jouer.sh <schema-lot2.sql> supabase/essais/20261202b_carte_qr_service.sql \
--     supabase/migrations/20261202b_carte_qr_service.sql \
--     supabase/migrations/20261202b_carte_qr_service.rollback.sql
-- (l'export du schéma du 02.12.2026 précède le lot 2 : il est ajouté devant.)
-- Jamais sur la prod : l'essai refuse de tourner s'il reconnaît une maison
-- réelle. Les appels passent par les vraies fonctions, sous le rôle anon pour
-- la carte et sous des personnes de la maison (request.jwt.claims, rôle
-- authenticated) pour la caisse, comme l'app.
-- ============================================================================
\set ON_ERROR_STOP 1
\pset pager off
set client_min_messages = warning;

do $f$
begin
  if exists (select 1 from public.etablissements where nom in ('Woodland Village', 'Le Rucher', 'Hôtel Panorama')) then
    raise exception 'REFUS : base de production reconnue, l''essai ne tourne que sur une base jetable';
  end if;
end $f$;

\set serveur   'c0000000-0000-4000-a000-000000000001'
\set cuisinier 'c0000000-0000-4000-a000-000000000002'
\set etranger  'c0000000-0000-4000-a000-000000000003'
\set app1      'd0000000-0000-4000-a000-000000000001'
\set app2      'd0000000-0000-4000-a000-000000000002'
\set app3      'd0000000-0000-4000-a000-000000000003'

create schema essai;
grant usage on schema essai to authenticated;
create table essai.resultats (n serial primary key, nom text not null, ok boolean, detail text);
create table essai.memo (cle text primary key, valeur text);

create function essai.comme(p_uid text) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, false);
  perform set_config('request.jwt.claim.sub', p_uid, false);
  perform set_config('role', 'authenticated', false);
end $f$;
grant execute on function essai.comme(text) to authenticated;

create function essai.anonyme() returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', false);
  perform set_config('request.jwt.claim.sub', '', false);
  perform set_config('role', 'anon', false);
end $f$;

create function essai.verifier(p_nom text, p_ok boolean, p_detail text default null) returns void
language sql security definer as $f$
  insert into essai.resultats (nom, ok, detail) values (p_nom, p_ok, p_detail);
$f$;
grant execute on function essai.verifier(text, boolean, text) to authenticated;

-- Exécute une requête sous un rôle (anon ou une personne) et rend « ok » ou
-- le code d'erreur : pour les refus attendus.
create function essai.essayer(p_uid text, p_sql text) returns text language plpgsql as $f$
declare
  v_etat text;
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
    execute p_sql;
    v_etat := 'ok';
  exception when others then
    v_etat := sqlstate || ' ' || sqlerrm;
  end;
  execute 'reset role';
  return v_etat;
end $f$;

create function essai.m(p_cle text) returns text language sql stable as $f$
  select valeur from essai.memo where cle = p_cle;
$f$;

-- Deux maisons, leurs personnes, une salle, des tables (jeton posé par le
-- lot 2), des cartes publiées.
insert into public.etablissements (id, nom) values ('etab-essai', 'Maison Essai'), ('etab-autre', 'Maison Autre');
insert into public.profiles (id, email, prenom, role, etablissement_ids, actif) values
  (:'serveur',   'serveur@essai.invalid',   'Serveur',   'serveur',   array['etab-essai'], true),
  (:'cuisinier', 'cuisinier@essai.invalid', 'Cuisinier', 'cuisinier', array['etab-essai'], true),
  (:'etranger',  'etranger@essai.invalid',  'Etranger',  'serveur',   array['etab-autre'], true);
insert into public.salles (id, etablissement_id, nom) values ('salle-essai', 'etab-essai', 'Salle');
insert into public.salle_tables (id, etablissement_id, nom, salle_id)
select 'tb-' || i, 'etab-essai', 'Table ' || i, 'salle-essai' from generate_series(1, 12) i;
insert into public.salle_tables (id, etablissement_id, nom) values ('tb-autre', 'etab-autre', 'Table A');
insert into public.cartes_graphiques (etablissement_id, nom, adresse, statut, created_at) values
  ('etab-essai', 'Midi', 'essai-midi', 'publiee', now() - interval '2 days'),
  ('etab-essai', 'Soir', 'essai-soir', 'publiee', now() - interval '1 day'),
  ('etab-essai', 'Brouillon', 'essai-brouillon', 'brouillon', now()),
  ('etab-autre', 'Autre', 'autre-carte', 'publiee', now());
insert into public.caisse_commande_qr_parametres (etablissement_id, actif, slug) values ('etab-essai', false, null);

select jeton_qr as j1 from public.salle_tables where id = 'tb-1' \gset
select jeton_qr as j2 from public.salle_tables where id = 'tb-2' \gset
select jeton_qr as j3 from public.salle_tables where id = 'tb-3' \gset
select jeton_qr as jautre from public.salle_tables where id = 'tb-autre' \gset

-- Avant la migration : la réponse du lot 2 et le corps de sa fonction.
insert into essai.memo values
  ('r0', public.carte_publique('essai-midi', :'j1')::text),
  ('r0_sans', public.carte_publique('essai-midi')::text),
  ('src_lot2', (select md5(replace(prosrc, E'\r', '')) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'carte_publique'));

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
-- 2. Catalogue et droits.
-- ----------------------------------------------------------------------------
select essai.verifier('interrupteurs : colonnes non nulles, éteintes par défaut et partout',
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'caisse_commande_qr_parametres'
      and column_name in ('appel_serveur', 'demande_addition') and is_nullable = 'NO' and column_default = 'false') = 2
  and not exists (select 1 from public.caisse_commande_qr_parametres where appel_serveur or demande_addition)) \g /dev/null
select essai.verifier('plages des cartes : colonne vide par défaut, contrainte posée',
  not exists (select 1 from public.cartes_graphiques where plages <> '[]'::jsonb)
  and exists (select 1 from pg_constraint where conname = 'cartes_graphiques_plages_forme')) \g /dev/null
select essai.verifier('appels : RLS, une policy de lecture, index d''un appel ouvert par table et type',
  (select relrowsecurity from pg_class where oid = 'public.caisse_appels_table'::regclass)
  and (select relrowsecurity from pg_class where oid = 'public.caisse_appels_table_sources'::regclass)
  and (select count(*) from pg_policy where polrelid = 'public.caisse_appels_table'::regclass) = 1
  and (select count(*) from pg_policy where polrelid = 'public.caisse_appels_table_sources'::regclass) = 0
  and to_regclass('public.uq_caisse_appels_table_ouvert') is not null) \g /dev/null
select essai.verifier('appels : anon n''a rien, authenticated lit seulement, les sources sont fermées',
  not has_table_privilege('anon', 'public.caisse_appels_table', 'select, insert, update, delete, truncate')
  and not has_table_privilege('anon', 'public.caisse_appels_table_sources', 'select, insert, update, delete, truncate')
  and has_table_privilege('authenticated', 'public.caisse_appels_table', 'select')
  and not has_table_privilege('authenticated', 'public.caisse_appels_table', 'insert, update, delete, truncate')
  and not has_table_privilege('authenticated', 'public.caisse_appels_table_sources', 'select, insert, update, delete, truncate')) \g /dev/null
select essai.verifier('fonctions : une signature chacune, carte_appeler ouverte à anon, caisse_appel_traiter à l''équipe',
  (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'carte_publique') = 1
  and (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'carte_appeler') = 1
  and (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'caisse_appel_traiter') = 1
  and has_function_privilege('anon', 'public.carte_publique(text, text)', 'execute')
  and has_function_privilege('anon', 'public.carte_appeler(text, text, text, text)', 'execute')
  and not has_function_privilege('anon', 'public.caisse_appel_traiter(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.caisse_appel_traiter(uuid)', 'execute')) \g /dev/null
select essai.verifier('temps réel : caisse_appels_table publiée',
  not exists (select 1 from pg_publication where pubname = 'supabase_realtime')
  or exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'caisse_appels_table'),
  (select string_agg(pubname, ',') from pg_publication)) \g /dev/null

-- ----------------------------------------------------------------------------
-- 3. carte_publique : même réponse qu'au lot 2, plus quatre clés.
-- ----------------------------------------------------------------------------
select essai.anonyme() \g /dev/null
select public.carte_publique('essai-midi', :'j1') as r1,
       public.carte_publique('essai-midi') as r1_sans,
       public.carte_publique('essai-midi', 'AAAAAAAAAAAAAAAAAAAAAAAA') as r1_faux,
       public.carte_publique('essai-midi', :'jautre') as r1_autre \gset
reset role;
select essai.verifier('carte avec jeton : la réponse du lot 2 est intacte',
  (:'r1'::jsonb - array['adresse', 'servir', 'cartes', 'appels']) = essai.m('r0')::jsonb) \g /dev/null
select essai.verifier('carte sans jeton : la réponse du lot 2 est intacte',
  (:'r1_sans'::jsonb - array['adresse', 'servir', 'cartes', 'appels']) = essai.m('r0_sans')::jsonb) \g /dev/null
select essai.verifier('carte avec jeton : table, gestes éteints, adresse et carte servie',
  :'r1'::jsonb ->> 'table' = 'Table 1'
  and :'r1'::jsonb -> 'appels' = '{"serveur": false, "addition": false}'::jsonb
  and :'r1'::jsonb ->> 'adresse' = 'essai-midi' and :'r1'::jsonb ->> 'servir' = 'essai-midi',
  :'r1'::jsonb ->> 'appels') \g /dev/null
select essai.verifier('carte sans jeton : ni table, ni commande, ni gestes',
  :'r1_sans'::jsonb -> 'table' = 'null'::jsonb and :'r1_sans'::jsonb -> 'commande' = 'null'::jsonb
  and :'r1_sans'::jsonb -> 'appels' = 'null'::jsonb) \g /dev/null
select essai.verifier('jeton faux ou d''une autre maison : la réponse sans jeton, à l''octet',
  :'r1_faux'::jsonb = :'r1_sans'::jsonb and :'r1_autre'::jsonb = :'r1_sans'::jsonb) \g /dev/null
select essai.verifier('cartes de la maison : les deux publiées, ni brouillon ni autre maison, la plus ancienne d''abord',
  :'r1'::jsonb -> 'cartes' = '[{"nom": "Midi", "adresse": "essai-midi"}, {"nom": "Soir", "adresse": "essai-soir"}]'::jsonb,
  :'r1'::jsonb ->> 'cartes') \g /dev/null

-- ----------------------------------------------------------------------------
-- 4. carte_appeler, gestes éteints : une seule réponse neutre.
-- ----------------------------------------------------------------------------
select essai.anonyme() \g /dev/null
select public.carte_appeler('essai-midi', :'j1', 'serveur', :'app1') as n_eteint,
       public.carte_appeler('essai-midi', 'AAAAAAAAAAAAAAAAAAAAAAAA', 'serveur', :'app1') as n_faux,
       public.carte_appeler('essai-midi', :'jautre', 'serveur', :'app1') as n_autre,
       public.carte_appeler('essai-brouillon', :'j1', 'serveur', :'app1') as n_brouillon,
       public.carte_appeler('inconnue', :'j1', 'serveur', :'app1') as n_inconnue,
       public.carte_appeler('essai-midi', null, 'serveur', :'app1') as n_sans,
       public.carte_appeler('essai-midi', :'j1', 'dessert', :'app1') as n_type,
       public.carte_appeler('essai-midi', :'j1', 'serveur', 'pas-un-appareil') as n_appareil \gset
reset role;
select essai.verifier('éteint, jeton faux, autre maison, brouillon, adresse inconnue, sans jeton : même réponse',
  :'n_eteint'::jsonb = '{"erreur": "indisponible"}'::jsonb
  and :'n_faux'::jsonb = :'n_eteint'::jsonb and :'n_autre'::jsonb = :'n_eteint'::jsonb
  and :'n_brouillon'::jsonb = :'n_eteint'::jsonb and :'n_inconnue'::jsonb = :'n_eteint'::jsonb
  and :'n_sans'::jsonb = :'n_eteint'::jsonb, :'n_eteint') \g /dev/null
select essai.verifier('geste ou appareil mal formé : refusé avant toute lecture',
  :'n_type'::jsonb ->> 'erreur' = 'type' and :'n_appareil'::jsonb ->> 'erreur' = 'appareil') \g /dev/null
select essai.verifier('aucun appel écrit tant que les gestes sont éteints',
  not exists (select 1 from public.caisse_appels_table)) \g /dev/null

-- ----------------------------------------------------------------------------
-- 5. Appel du serveur allumé, puis demande d'addition.
-- ----------------------------------------------------------------------------
update public.caisse_commande_qr_parametres set appel_serveur = true where etablissement_id = 'etab-essai';
select essai.anonyme() \g /dev/null
select public.carte_publique('essai-midi', :'j1') -> 'appels' as g1,
       public.carte_appeler('essai-midi', :'j1', 'serveur', :'app1') as a1,
       public.carte_appeler('essai-soir', :'j1', 'serveur', :'app2') as a1_bis,
       public.carte_appeler('essai-midi', :'j1', 'addition', :'app2') as a1_add \gset
reset role;
select essai.verifier('carte : le geste allumé seulement',
  :'g1'::jsonb = '{"serveur": true, "addition": false}'::jsonb, :'g1') \g /dev/null
select essai.verifier('premier appel du serveur : ok', :'a1'::jsonb = '{"ok": true}'::jsonb, :'a1') \g /dev/null
select essai.verifier('second appel du serveur, depuis une autre carte : déjà prévenu',
  :'a1_bis'::jsonb = '{"ok": true, "deja": true}'::jsonb, :'a1_bis') \g /dev/null
select essai.verifier('addition éteinte : réponse neutre', :'a1_add'::jsonb = '{"erreur": "indisponible"}'::jsonb) \g /dev/null

update public.caisse_commande_qr_parametres set demande_addition = true where etablissement_id = 'etab-essai';
select essai.anonyme() \g /dev/null
select public.carte_appeler('essai-midi', :'j1', 'addition', :'app2') as a2 \gset
reset role;
select essai.verifier('demande d''addition : ok, à côté de l''appel du serveur', :'a2'::jsonb = '{"ok": true}'::jsonb, :'a2') \g /dev/null
select essai.verifier('deux appels ouverts sur la table 1, nom de table et sources gardés',
  (select count(*) from public.caisse_appels_table where table_id = 'tb-1' and traite_at is null and table_nom = 'Table 1') = 2
  and (select count(*) from public.caisse_appels_table_sources s join public.caisse_appels_table a on a.id = s.appel_id
        where a.table_id = 'tb-1' and s.appareil in (:'app1', :'app2')) = 2) \g /dev/null

select essai.verifier('anon ne lit pas les appels',
  essai.essayer(null, 'select 1 from public.caisse_appels_table') like '42501%') \g /dev/null
select essai.verifier('authenticated n''écrit pas un appel à la main',
  essai.essayer(:'serveur', $q$insert into public.caisse_appels_table (etablissement_id, table_id, table_nom, type) values ('etab-essai', 'tb-5', 'Table 5', 'serveur')$q$) like '42501%') \g /dev/null
select essai.comme(:'serveur') \g /dev/null
select count(*) as vus_maison from public.caisse_appels_table \gset
reset role;
select essai.comme(:'etranger') \g /dev/null
select count(*) as vus_autre from public.caisse_appels_table \gset
reset role;
select essai.verifier('l''équipe de la maison voit ses appels, une autre maison ne voit rien',
  :vus_maison = 2 and :vus_autre = 0, :vus_maison || ' / ' || :vus_autre) \g /dev/null

-- ----------------------------------------------------------------------------
-- 6. Plafonds.
-- ----------------------------------------------------------------------------
select essai.anonyme() \g /dev/null
select public.carte_appeler('essai-midi', :'j2', 'serveur', :'app3') as p1,
       public.carte_appeler('essai-midi', :'j2', 'addition', :'app3') as p2,
       public.carte_appeler('essai-midi', :'j3', 'serveur', :'app3') as p3 \gset
reset role;
select essai.verifier('appareil : deux appels par minute, le troisième refusé',
  :'p1'::jsonb ->> 'ok' = 'true' and :'p2'::jsonb ->> 'ok' = 'true' and :'p3'::jsonb ->> 'erreur' = 'trop_vite', :'p3') \g /dev/null

-- Source réseau : dix appels par minute depuis la même adresse, appareils
-- différents (un Wi-Fi partagé).
-- Les jetons sont lus avant : anon ne lit pas salle_tables.
select string_agg(jeton_qr, ',' order by id) as jetons_src from public.salle_tables
 where id in ('tb-4', 'tb-5', 'tb-6', 'tb-7', 'tb-8') \gset
select jeton_qr as j11 from public.salle_tables where id = 'tb-11' \gset
select set_config('request.headers', '{"cf-connecting-ip":"203.0.113.9"}', false) \g /dev/null
select essai.anonyme() \g /dev/null
select count(*) filter (where (r ->> 'ok') = 'true') as src_ok
  from (select public.carte_appeler('essai-midi', j.jeton, x.t, gen_random_uuid()::text) as r
          from unnest(string_to_array(:'jetons_src', ',')) j(jeton)
               cross join (values ('serveur'), ('addition')) x(t)) q \gset
select public.carte_appeler('essai-midi', :'j3', 'addition', gen_random_uuid()::text) as src_11 \gset
reset role;
select set_config('request.headers', '', false) \g /dev/null
select essai.verifier('source réseau : dix appels par minute, le onzième refusé',
  :src_ok = 10 and :'src_11'::jsonb ->> 'erreur' = 'trop_vite', :src_ok || ' ' || :'src_11') \g /dev/null

-- Maison : vingt appels par minute (appels traités posés à la main pour
-- compter juste).
insert into public.caisse_appels_table (etablissement_id, table_id, table_nom, type, traite_at)
select 'etab-essai', 'tb-12', 'Table 12', 'serveur', now() from generate_series(1, 7);
select essai.anonyme() \g /dev/null
select public.carte_appeler('essai-midi', :'j11', 'serveur', gen_random_uuid()::text) as m1 \gset
reset role;
select essai.verifier('maison : vingt appels par minute, au-delà « occupé »',
  :'m1'::jsonb ->> 'erreur' = 'occupe',
  (select count(*) from public.caisse_appels_table where created_at > now() - interval '1 minute')::text || ' ' || :'m1') \g /dev/null
delete from public.caisse_appels_table where table_id = 'tb-12';
delete from public.caisse_appels_table_sources;  -- les plafonds de l'appareil et de la source repartent à zéro

-- ----------------------------------------------------------------------------
-- 7. « C'est fait ».
-- ----------------------------------------------------------------------------
select id as appel1 from public.caisse_appels_table where table_id = 'tb-1' and type = 'serveur' and traite_at is null \gset
select essai.verifier('anon ne marque pas un appel',
  essai.essayer(null, format('select public.caisse_appel_traiter(%L)', :'appel1')) like '42501%') \g /dev/null
select essai.verifier('sans le droit caisse (cuisinier) : refusé',
  essai.essayer(:'cuisinier', format('select public.caisse_appel_traiter(%L)', :'appel1')) like '42501%') \g /dev/null
select essai.verifier('une autre maison : refusé',
  essai.essayer(:'etranger', format('select public.caisse_appel_traiter(%L)', :'appel1')) like '42501%') \g /dev/null
select essai.comme(:'serveur') \g /dev/null
select public.caisse_appel_traiter(:'appel1') as f1 \gset
select public.caisse_appel_traiter(:'appel1') as f2 \gset
reset role;
select essai.verifier('le serveur de la maison : c''est fait, puis déjà fait',
  :'f1'::jsonb = '{"ok": true}'::jsonb and :'f2'::jsonb = '{"deja": true, "expire": false}'::jsonb, :'f1' || ' ' || :'f2') \g /dev/null
select essai.verifier('traité par et traité le posés',
  traite_par = :'serveur' and traite_at is not null and not expire, traite_par)
  from public.caisse_appels_table where id = :'appel1' \g /dev/null
select essai.verifier('appel inconnu : introuvable',
  essai.essayer(:'serveur', 'select public.caisse_appel_traiter(gen_random_uuid())') like '%appel: introuvable%') \g /dev/null
select essai.anonyme() \g /dev/null
select public.carte_appeler('essai-midi', :'j1', 'serveur', :'app1') as a3 \gset
reset role;
select essai.verifier('après « C''est fait », la table peut rappeler', :'a3'::jsonb = '{"ok": true}'::jsonb, :'a3') \g /dev/null

-- ----------------------------------------------------------------------------
-- 8. Expiration à 30 minutes.
-- ----------------------------------------------------------------------------
select id as appel_vieux from public.caisse_appels_table where table_id = 'tb-1' and type = 'addition' and traite_at is null \gset
update public.caisse_appels_table set created_at = now() - interval '31 minutes' where id = :'appel_vieux';
select essai.anonyme() \g /dev/null
select public.carte_appeler('essai-midi', :'j1', 'addition', :'app2') as e1 \gset
reset role;
select essai.verifier('un appel de plus de 30 minutes est fermé d''office, la table peut rappeler',
  :'e1'::jsonb = '{"ok": true}'::jsonb
  and (select expire and traite_at is not null and traite_par is null from public.caisse_appels_table where id = :'appel_vieux'),
  :'e1') \g /dev/null
select essai.comme(:'serveur') \g /dev/null
select public.caisse_appel_traiter(:'appel_vieux') as e2 \gset
reset role;
select essai.verifier('« C''est fait » sur un appel expiré : déjà fermé', :'e2'::jsonb = '{"deja": true, "expire": true}'::jsonb, :'e2') \g /dev/null

-- ----------------------------------------------------------------------------
-- 9. La carte selon l'heure.
-- ----------------------------------------------------------------------------
select to_char((now() at time zone 'Europe/Zurich') - interval '1 hour', 'HH24:MI') as h_m1,
       to_char((now() at time zone 'Europe/Zurich') + interval '1 hour', 'HH24:MI') as h_p1,
       to_char((now() at time zone 'Europe/Zurich') + interval '2 hours', 'HH24:MI') as h_p2,
       to_char((now() at time zone 'Europe/Zurich') + interval '3 hours', 'HH24:MI') as h_p3 \gset
\set couvre '[{"de": "' :h_m1 '", "a": "' :h_p1 '"}]'
\set hors   '[{"de": "' :h_p2 '", "a": "' :h_p3 '"}]'
\set servir_de 'select public.carte_publique(''essai-midi'') ->> ''servir'' as s_midi, public.carte_publique(''essai-soir'') ->> ''servir'' as s_soir'

update public.cartes_graphiques set plages = :'couvre'::jsonb where adresse = 'essai-midi';
update public.cartes_graphiques set plages = :'hors'::jsonb where adresse = 'essai-soir';
:servir_de \gset
select essai.verifier('midi couvre l''heure : l''adresse du soir sert le midi', :'s_midi' = 'essai-midi' and :'s_soir' = 'essai-midi', :'s_midi' || ' ' || :'s_soir') \g /dev/null

update public.cartes_graphiques set plages = :'hors'::jsonb where adresse = 'essai-midi';
update public.cartes_graphiques set plages = :'couvre'::jsonb where adresse = 'essai-soir';
:servir_de \gset
select essai.verifier('soir couvre l''heure : l''adresse du midi sert le soir', :'s_midi' = 'essai-soir' and :'s_soir' = 'essai-soir', :'s_midi' || ' ' || :'s_soir') \g /dev/null

update public.cartes_graphiques set plages = :'hors'::jsonb where adresse in ('essai-midi', 'essai-soir');
update public.cartes_graphiques set plages = :'couvre'::jsonb where adresse = 'autre-carte';
:servir_de \gset
select essai.verifier('aucune plage ne couvre (une autre maison ne compte pas) : chaque adresse sert sa carte',
  :'s_midi' = 'essai-midi' and :'s_soir' = 'essai-soir', :'s_midi' || ' ' || :'s_soir') \g /dev/null

update public.cartes_graphiques set plages = '[]'::jsonb where adresse = 'essai-midi';
update public.cartes_graphiques set plages = :'couvre'::jsonb where adresse = 'essai-soir';
:servir_de \gset
select essai.verifier('carte demandée sans plage : elle s''affiche, même quand une autre couvre l''heure',
  :'s_midi' = 'essai-midi' and :'s_soir' = 'essai-soir', :'s_midi' || ' ' || :'s_soir') \g /dev/null

update public.cartes_graphiques set plages = :'hors'::jsonb where adresse = 'essai-soir';
:servir_de \gset
select essai.verifier('carte demandée hors de ses plages, aucune autre plage : elle s''affiche',
  :'s_midi' = 'essai-midi' and :'s_soir' = 'essai-soir', :'s_midi' || ' ' || :'s_soir') \g /dev/null

do $f$
declare
  v_heure boolean := false;
  v_nombre boolean := false;
  v_objet boolean := false;
begin
  begin
    update public.cartes_graphiques set plages = '[{"de":"25:00","a":"10:00"}]' where adresse = 'essai-midi';
  exception when check_violation then v_heure := true;
  end;
  begin
    update public.cartes_graphiques
       set plages = '[{"de":"08:00","a":"09:00"},{"de":"10:00","a":"11:00"},{"de":"12:00","a":"13:00"},{"de":"14:00","a":"15:00"},{"de":"16:00","a":"17:00"}]'
     where adresse = 'essai-midi';
  exception when check_violation then v_nombre := true;
  end;
  begin
    update public.cartes_graphiques set plages = '{"de":"08:00","a":"09:00"}' where adresse = 'essai-midi';
  exception when check_violation then v_objet := true;
  end;
  perform essai.verifier('plages refusées par la base : heure fausse, cinq plages, pas une liste',
    v_heure and v_nombre and v_objet, format('%s %s %s', v_heure, v_nombre, v_objet));
end $f$;

-- ----------------------------------------------------------------------------
-- 10. Inverse, puis la migration de nouveau.
-- ----------------------------------------------------------------------------
update public.cartes_graphiques set plages = '[]'::jsonb;
begin;
\i :inverse
commit;
select essai.verifier('inverse : fonctions, tables, plages et interrupteurs retirés',
  to_regprocedure('public.carte_appeler(text, text, text, text)') is null
  and to_regprocedure('public.caisse_appel_traiter(uuid)') is null
  and to_regclass('public.caisse_appels_table') is null
  and to_regclass('public.caisse_appels_table_sources') is null
  and not exists (select 1 from information_schema.columns where table_schema = 'public'
                   and ((table_name = 'cartes_graphiques' and column_name = 'plages')
                     or (table_name = 'caisse_commande_qr_parametres' and column_name in ('appel_serveur', 'demande_addition'))))) \g /dev/null
-- Fins de ligne écartées : la copie de travail du lot 2 est en CRLF
-- (autocrlf), la prod et l'inverse en LF.
select essai.verifier('inverse : carte_publique reprend le corps du lot 2 (fins de ligne écartées)',
  (select md5(replace(prosrc, E'\r', '')) from pg_proc where pronamespace = 'public'::regnamespace and proname = 'carte_publique') = essai.m('src_lot2')) \g /dev/null
select essai.verifier('inverse : la carte répond exactement comme avant le lot 3',
  public.carte_publique('essai-midi', :'j1') = essai.m('r0')::jsonb
  and public.carte_publique('essai-midi') = essai.m('r0_sans')::jsonb) \g /dev/null

begin;
\i :migration
commit;
select essai.verifier('migration appliquée de nouveau après l''inverse : gestes éteints, carte servie',
  public.carte_publique('essai-midi', :'j1') -> 'appels' = '{"serveur": false, "addition": false}'::jsonb
  and public.carte_publique('essai-soir') ->> 'servir' = 'essai-soir') \g /dev/null

-- ----------------------------------------------------------------------------
-- Résultats
-- ----------------------------------------------------------------------------
\pset format aligned
\pset border 1
\pset null '-'
select n, case when ok then 'OK' else 'ÉCHEC' end as res, nom, detail from essai.resultats order by n;
select count(*) filter (where ok is not true) = 0 as tout_ok,
       count(*) as total, count(*) filter (where ok) as reussis from essai.resultats \gset
\echo :reussis / :total
\if :tout_ok
  \echo 'ESSAI RÉUSSI'
\else
  \echo 'ESSAI EN ÉCHEC'
  do $f$ begin raise exception 'essai en échec'; end $f$;
\endif
