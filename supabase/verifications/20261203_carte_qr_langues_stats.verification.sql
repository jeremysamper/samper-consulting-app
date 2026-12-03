-- ════════════════════════════════════════════════════════════════════════════
-- Plan de vérification de 20261203_carte_qr_langues_stats.sql (carte par QR,
-- lot 4, phase 2). Brief : briefs/BRIEF-CARTE-QR-LOT4-2026-12-02.md, gate 1.
--
-- Hors de supabase/migrations/ exprès : le CLI appliquerait ce fichier.
--
-- Partie A : lecture seule. Permise en production, après l'application de la
--            migration (catalogue, droits, appels de carte_publique, qui ne
--            fait que lire). Chaque ligne rendue doit porter ok = true.
--            carte_compter écrit : elle n'est jamais appelée en partie A.
-- Partie B : écrit (maisons, plats, cartes, traductions de la carte et
--            compteurs d'essai,
--            droits par request.jwt.claims). Base locale ou base jetable
--            seulement, JAMAIS en production (décision de Jérémy du
--            02.12.2026). Elle refuse de tourner si elle reconnaît la base de
--            production, crée ses propres données, puis annule tout par une
--            exception finale. L'essai complet, migration rejouée et inverse
--            compris, est supabase/essais/20261203_carte_qr_langues_stats.sql.
--
-- Couverture demandée par le brief :
--   langue (liste, fr par défaut) et groupe des cartes ....... A1, B1
--   une version par langue dans un groupe .................... A1, B1
--   fiches traduites, français en repli, maison et langue .... B2
--   traductions de la carte : lues par l'équipe, écrites avec
--   le droit de gérer les fiches, cache de l'interface ignoré  A2b, B2, B5
--   carte_publique garde sa signature, corps attendu ......... A3
--   compteurs : clé unique, aucune donnée de personne ........ A2
--   compteurs : RLS équipe, aucune écriture directe .......... A2, B4
--   carte_compter : 50 au plus, plats de la carte, source,
--   jour de Zurich, on conflict, réponse neutre .............. B3
-- ════════════════════════════════════════════════════════════════════════════


-- ─────────────────────────────────────────────────────────────────────────────
-- Partie A : lecture seule (production permise, après application)
-- ─────────────────────────────────────────────────────────────────────────────

-- A1. Langue et groupe des cartes : colonnes, liste fermée, une version par
--     langue dans un groupe. Les comptes disent où en sont les maisons.
select 'A1 langue et groupe' as controle,
       (select count(*) from public.cartes_graphiques) as cartes,
       (select count(*) from public.cartes_graphiques where langue <> 'fr') as hors_francais,
       (select count(*) from public.cartes_graphiques where groupe is not null) as reliees,
       exists (select 1 from information_schema.columns
                where table_schema = 'public' and table_name = 'cartes_graphiques'
                  and column_name = 'langue' and is_nullable = 'NO' and column_default like '''fr''%')
       and exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'cartes_graphiques'
                      and column_name = 'groupe' and is_nullable = 'YES' and data_type = 'uuid')
       and exists (select 1 from pg_constraint where conname = 'cartes_graphiques_langue_liste')
       and to_regclass('public.uq_cartes_graphiques_groupe_langue') is not null as ok;

-- A2. Compteurs : RLS, une policy de lecture, aucun droit d'écriture pour
--     l'API, clé unique à nuls non distincts, clé composée vers la carte, et
--     aucune colonne de plus que la clé et le compte.
select 'A2 compteurs' as controle,
       (select count(*) from public.carte_consultations) as lignes,
       (select relrowsecurity from pg_class where oid = 'public.carte_consultations'::regclass)
       and (select count(*) from pg_policy where polrelid = 'public.carte_consultations'::regclass) = 1
       and (select count(*) from pg_policy where polrelid = 'public.carte_consultations'::regclass and polcmd = 'r') = 1
       and not has_table_privilege('anon', 'public.carte_consultations', 'select, insert, update, delete, truncate')
       and has_table_privilege('authenticated', 'public.carte_consultations', 'select')
       and not has_table_privilege('authenticated', 'public.carte_consultations', 'insert, update, delete, truncate')
       and exists (select 1 from pg_constraint c join pg_index i on i.indexrelid = c.conindid
                    where c.conname = 'carte_consultations_cle' and i.indnullsnotdistinct)
       and exists (select 1 from pg_constraint where conname = 'carte_consultations_carte_fk' and array_length(conkey, 1) = 2)
       and (select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns
             where table_schema = 'public' and table_name = 'carte_consultations')
           = 'carte_graphique_id,etablissement_id,jour,type,source,plat_id,compte' as ok;

-- A2b. Traductions de la carte : RLS, quatre policies (lecture équipe,
--      écriture avec le droit de gérer les fiches), rien pour anon, pas de
--      TRUNCATE, clé unique par maison, langue et texte.
select 'A2b traductions de la carte' as controle,
       (select count(*) from public.carte_traductions) as lignes,
       (select relrowsecurity from pg_class where oid = 'public.carte_traductions'::regclass)
       and (select string_agg(polcmd::text, '' order by polcmd) from pg_policy where polrelid = 'public.carte_traductions'::regclass) = 'adrw'
       and (select count(*) from pg_policy where polrelid = 'public.carte_traductions'::regclass and polcmd <> 'r'
              and coalesce(pg_get_expr(polqual, polrelid), '') || coalesce(pg_get_expr(polwithcheck, polrelid), '') like '%user_peut_gerer(''recettes''%') = 3
       and not has_table_privilege('anon', 'public.carte_traductions', 'select, insert, update, delete, truncate')
       and has_table_privilege('authenticated', 'public.carte_traductions', 'select, insert, update, delete')
       and not has_table_privilege('authenticated', 'public.carte_traductions', 'truncate')
       and exists (select 1 from pg_constraint where conname = 'carte_traductions_cle' and contype = 'u') as ok;

-- A3. Une seule signature par fonction ; carte_publique garde la sienne ;
--     droits d'exécution ; security definer et search_path fixé ; corps
--     égaux à ceux du fichier de la migration (fins de ligne écartées).
select 'A3 fonctions' as controle,
       (select string_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', ' ; ' order by p.proname)
          from pg_proc p where p.pronamespace = 'public'::regnamespace
           and p.proname in ('carte_publique', 'carte_compter', 'carte_appeler', 'caisse_appel_traiter')) as signatures,
       (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace
           and p.proname in ('carte_publique', 'carte_compter', 'carte_appeler', 'caisse_appel_traiter')) = 4
       and to_regprocedure('public.carte_publique(text, text)') is not null
       and has_function_privilege('anon', 'public.carte_publique(text, text)', 'execute')
       and has_function_privilege('anon', 'public.carte_compter(text, text, jsonb)', 'execute')
       and (select bool_and(p.prosecdef and array_to_string(p.proconfig, ',') like '%search_path=public, pg_temp%')
              from pg_proc p where p.pronamespace = 'public'::regnamespace
               and p.proname in ('carte_publique', 'carte_compter'))
       and (select md5(replace(prosrc, E'\r', '')) from pg_proc
             where pronamespace = 'public'::regnamespace and proname = 'carte_publique') = '372171577e71301bc0d48d8285c9c401'
       and (select md5(replace(prosrc, E'\r', '')) from pg_proc
             where pronamespace = 'public'::regnamespace and proname = 'carte_compter') = 'e9b855feaf8ab641907af81321000c4e' as ok;

-- A4. Chaque carte publiée, sans jeton : les clés du lot 3, plus langue et
--     groupe ; chaque carte de la maison porte sa langue.
select 'A4 carte sans jeton' as controle, g.adresse, g.langue,
       r ->> 'erreur' is null
         and r ? 'pages' and r ? 'plats' and r ? 'recettes' and r ? 'accords' and r ? 'servir' and r ? 'cartes'
         and r -> 'table' = 'null'::jsonb and r -> 'appels' = 'null'::jsonb
         and r ->> 'langue' = g.langue
         and r -> 'groupe' = coalesce(to_jsonb(g.groupe), 'null'::jsonb)
         and r -> 'cartes' @> jsonb_build_array(jsonb_build_object('adresse', g.adresse, 'langue', g.langue)) as ok
  from public.cartes_graphiques g,
       lateral (select public.carte_publique(p_adresse => g.adresse) as r) x
 where g.statut = 'publiee';

-- A5. Un jeton inconnu donne exactement la réponse sans jeton.
select 'A5 jeton inconnu' as controle, g.adresse,
       public.carte_publique(p_adresse => g.adresse, p_jeton => 'AAAAAAAAAAAAAAAAAAAAAAAA')
         = public.carte_publique(p_adresse => g.adresse) as ok
  from public.cartes_graphiques g
 where g.statut = 'publiee';

-- A6. Une carte française rend les noms de ses plats tels qu'en base.
select 'A6 carte française non traduite' as controle, g.adresse,
       coalesce(bool_and(p ->> 'nom' = pl.nom), true) as ok
  from public.cartes_graphiques g
  cross join lateral jsonb_array_elements(public.carte_publique(p_adresse => g.adresse) -> 'plats') p
  join public.plats pl on pl.id = p ->> 'id'
 where g.statut = 'publiee' and g.langue = 'fr'
 group by g.adresse;


-- ─────────────────────────────────────────────────────────────────────────────
-- Partie B : base locale ou jetable seulement. Écrit, puis annule tout.
-- Suppose les migrations des lots 1, 2, 3 et de cette phase appliquées. Crée
-- ses propres maisons, personnes, tables, plats, cartes et traductions de
-- la carte (préfixe verif-l4).
-- ─────────────────────────────────────────────────────────────────────────────

begin;
set local lock_timeout = '5s';

do $verif$
declare
  e1 text := 'verif-l4-maison';
  e2 text := 'verif-l4-autre';
  u1 text := 'e1000000-0000-4000-a000-000000000001';
  u2 text := 'e1000000-0000-4000-a000-000000000002';
  u3 text := 'e1000000-0000-4000-a000-000000000003';
  g1 uuid := 'e2000000-0000-4000-a000-000000000001';
  c_fr uuid := 'e3000000-0000-4000-a000-000000000001';
  c_en uuid := 'e3000000-0000-4000-a000-000000000002';
  p_fr uuid := 'e4000000-0000-4000-a000-000000000001';
  p_en uuid := 'e4000000-0000-4000-a000-000000000002';
  j1 text;
  r_fr jsonb; r_en jsonb; r_a jsonb; r_b jsonb; r_c jsonb;
  v_n bigint;
  v_ok boolean;
  v_out text := '';
begin
  -- Garde : la base de production porte des maisons réelles.
  if exists (select 1 from public.etablissements where nom in ('Woodland Village', 'Le Rucher', 'Hôtel Panorama')) then
    raise exception 'REFUS : base de production reconnue, la partie B ne tourne que sur une base locale ou jetable';
  end if;

  -- Données d'essai.
  insert into public.etablissements (id, nom) values (e1, 'Vérif L4'), (e2, 'Vérif L4 autre');
  insert into public.profiles (id, email, prenom, role, etablissement_ids, actif) values
    (u1, 'serveur@verif.invalid', 'S', 'serveur', array[e1], true),
    (u2, 'etranger@verif.invalid', 'E', 'serveur', array[e2], true),
    (u3, 'patron@verif.invalid', 'P', 'patron', array[e1], true);
  insert into public.salle_tables (id, etablissement_id, nom) values ('verif-l4-t1', e1, 'T1');
  select jeton_qr into j1 from public.salle_tables where id = 'verif-l4-t1';
  insert into public.plats (id, etablissement_id, nom, prix_vente, description, actif) values
    ('verif-l4-p1', e1, 'Filet de bœuf', 46, 'Jus corsé.', true),
    ('verif-l4-p2', e1, 'Tarte fine', 12, null, true),
    ('verif-l4-px', e2, 'Ailleurs', 9, null, true);
  insert into public.cartes_graphiques (id, etablissement_id, nom, adresse, statut, langue, groupe) values
    (c_fr, e1, 'Carte', 'verif-l4-carte', 'publiee', 'fr', g1),
    (c_en, e1, 'Menu', 'verif-l4-menu', 'publiee', 'en', g1);
  insert into public.cartes_graphiques_pages (id, carte_graphique_id, etablissement_id, ordre, image_url, largeur, hauteur) values
    (p_fr, c_fr, e1, 0, 'https://verif.invalid/storage/v1/object/public/recette-photos/a.webp', 1200, 1700),
    (p_en, c_en, e1, 0, 'https://verif.invalid/storage/v1/object/public/recette-photos/b.webp', 1200, 1700);
  insert into public.cartes_graphiques_zones (page_id, etablissement_id, x, y, largeur, hauteur, plat_id) values
    (p_fr, e1, 0.1, 0.1, 0.5, 0.05, 'verif-l4-p1'), (p_fr, e1, 0.1, 0.2, 0.5, 0.05, 'verif-l4-p2'),
    (p_en, e1, 0.1, 0.1, 0.5, 0.05, 'verif-l4-p1'), (p_en, e1, 0.1, 0.2, 0.5, 0.05, 'verif-l4-p2');
  insert into public.carte_traductions (etablissement_id, langue, source, cible) values
    (e1, 'en', 'Filet de bœuf', 'Beef fillet'), (e1, 'en', 'Jus corsé.', 'Rich jus.'),
    (e1, 'de', 'Tarte fine', 'Feine Tarte'), (e2, 'en', 'Tarte fine', 'Elsewhere tart');
  -- Le cache du traducteur de l'interface, que toute l'équipe écrit : jamais lu
  -- par la carte publique.
  insert into public.traductions (etablissement_id, langue, source, cible) values
    (e1, 'en', 'Tarte fine', 'Interface tart')
  on conflict do nothing;

  -- B1. Une seconde version anglaise du groupe et une langue hors liste
  --     sont refusées.
  v_ok := false;
  begin
    insert into public.cartes_graphiques (etablissement_id, nom, langue, groupe) values (e1, 'Doublon', 'en', g1);
  exception when unique_violation then v_ok := true;
  end;
  if not v_ok then raise exception 'ECHEC B1 : seconde version anglaise acceptée'; end if;
  v_ok := false;
  begin
    update public.cartes_graphiques set langue = 'xx' where id = c_fr;
  exception when check_violation then v_ok := true;
  end;
  if not v_ok then raise exception 'ECHEC B1 : langue hors liste acceptée'; end if;
  v_out := v_out || '[B1] une version par langue ; liste fermée. ';

  -- B2. Fiches traduites pour la carte anglaise, le français en repli ; la
  --     française reste en français.
  execute 'set local role anon';
  r_fr := public.carte_publique('verif-l4-carte', j1);
  r_en := public.carte_publique('verif-l4-menu', j1);
  execute 'reset role';
  if r_en ->> 'langue' <> 'en' or r_en ->> 'groupe' <> g1::text
     or not (r_en -> 'plats' @> '[{"id": "verif-l4-p1", "nom": "Beef fillet", "description": "Rich jus."}]'::jsonb)
     or not (r_en -> 'plats' @> '[{"id": "verif-l4-p2", "nom": "Tarte fine"}]'::jsonb)
     or position('Interface tart' in r_en::text) > 0
     or not (r_fr -> 'plats' @> '[{"id": "verif-l4-p1", "nom": "Filet de bœuf"}]'::jsonb)
     or not (r_en -> 'cartes' @> jsonb_build_array(jsonb_build_object('adresse', 'verif-l4-carte', 'langue', 'fr', 'groupe', g1))) then
    raise exception 'ECHEC B2 : % / %', r_en -> 'plats', r_en -> 'cartes';
  end if;
  v_out := v_out || '[B2] carte anglaise traduite, repli français, autre maison, autre langue et cache de l''interface ignorés. ';

  -- B3. Compter : réponse neutre, plats de la carte, source, on conflict.
  execute 'set local role anon';
  r_a := public.carte_compter('verif-l4-carte', null,
           '[{"type":"ouverture"},{"type":"fiche","plat":"verif-l4-p1"},{"type":"fiche","plat":"verif-l4-p1"},{"type":"fiche","plat":"verif-l4-px"}]');
  r_b := public.carte_compter('verif-l4-carte', j1, '[{"type":"ouverture"}]');
  r_c := public.carte_compter('verif-l4-inconnue', j1, '[{"type":"ouverture"}]');
  perform public.carte_compter('verif-l4-carte', null, '[{"type":"ouverture"}]');
  execute 'reset role';
  if r_a <> '{"ok": true}'::jsonb or r_b <> r_a or r_c <> r_a then
    raise exception 'ECHEC B3 : réponses % % %', r_a, r_b, r_c;
  end if;
  select count(*) into v_n from public.carte_consultations where etablissement_id = e1;
  if v_n <> 3
     or (select compte from public.carte_consultations where carte_graphique_id = c_fr and type = 'ouverture' and source = 'site') <> 2
     or (select compte from public.carte_consultations where carte_graphique_id = c_fr and type = 'ouverture' and source = 'table') <> 1
     or (select compte from public.carte_consultations where carte_graphique_id = c_fr and plat_id = 'verif-l4-p1') <> 1
     or exists (select 1 from public.carte_consultations where plat_id = 'verif-l4-px')
     or exists (select 1 from public.carte_consultations where etablissement_id = e1 and jour <> (now() at time zone 'Europe/Zurich')::date) then
    raise exception 'ECHEC B3 : compteurs %', (select jsonb_agg(to_jsonb(c)) from public.carte_consultations c where etablissement_id = e1);
  end if;
  v_out := v_out || '[B3] réponse neutre ; ouverture et plat une fois par appel ; table ou site ; jour de Zurich. ';

  -- B4. Lecture par l'équipe de la maison seulement ; aucune écriture directe.
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u2, true);
  execute 'set local role authenticated';
  select count(*) into v_n from public.carte_consultations where etablissement_id = e1;
  execute 'reset role';
  if v_n <> 0 then raise exception 'ECHEC B4 : une autre maison lit % compteurs', v_n; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u1, true);
  execute 'set local role authenticated';
  select count(*) into v_n from public.carte_consultations where etablissement_id = e1;
  v_ok := false;
  begin
    update public.carte_consultations set compte = 0 where etablissement_id = e1;
  exception when insufficient_privilege then v_ok := true;
  end;
  execute 'reset role';
  if v_n <> 3 or not v_ok then raise exception 'ECHEC B4 : lecture % ou écriture permise', v_n; end if;
  v_out := v_out || '[B4] l''équipe lit ses compteurs, l''autre maison rien, aucune écriture. ';

  -- B5. Traductions de la carte : un serveur (sans le droit de gérer les
  --     fiches) n'écrit rien, le patron écrit et corrige, l'autre maison ne
  --     lit rien.
  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u1, true);
  execute 'set local role authenticated';
  select count(*) into v_n from public.carte_traductions where etablissement_id = e1;
  v_ok := false;
  begin
    insert into public.carte_traductions (etablissement_id, langue, source, cible) values (e1, 'en', 'Tarte fine', 'Planted tart');
  exception when insufficient_privilege then v_ok := true;
  end;
  update public.carte_traductions set cible = 'Planted beef' where etablissement_id = e1 and source = 'Filet de bœuf';
  delete from public.carte_traductions where etablissement_id = e1;
  execute 'reset role';
  if v_n <> 3 or not v_ok
     or (select cible from public.carte_traductions where etablissement_id = e1 and langue = 'en' and source = 'Filet de bœuf') <> 'Beef fillet'
     or (select count(*) from public.carte_traductions where etablissement_id = e1) <> 3 then
    raise exception 'ECHEC B5 : un serveur a écrit dans les traductions de la carte (lues %, refus %)', v_n, v_ok;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u3, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u3, true);
  execute 'set local role authenticated';
  insert into public.carte_traductions (etablissement_id, langue, source, cible) values (e1, 'en', 'Tarte fine', 'Thin tart');
  update public.carte_traductions set cible = 'Beef tenderloin' where etablissement_id = e1 and langue = 'en' and source = 'Filet de bœuf';
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u2, true);
  execute 'set local role authenticated';
  select count(*) into v_n from public.carte_traductions where etablissement_id = e1;
  execute 'reset role';
  if v_n <> 0
     or (select cible from public.carte_traductions where etablissement_id = e1 and langue = 'en' and source = 'Filet de bœuf') <> 'Beef tenderloin'
     or not exists (select 1 from public.carte_traductions where etablissement_id = e1 and langue = 'en' and source = 'Tarte fine') then
    raise exception 'ECHEC B5 : patron ou autre maison (%)', v_n;
  end if;
  v_out := v_out || '[B5] traductions de la carte : le serveur n''écrit rien, le patron écrit et corrige, l''autre maison ne lit rien. ';

  raise exception 'VERIFICATION OK, TOUT EST ANNULE. %', v_out;
end
$verif$;

rollback;
