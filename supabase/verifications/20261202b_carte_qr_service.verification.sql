-- ════════════════════════════════════════════════════════════════════════════
-- Plan de vérification de 20261202b_carte_qr_service.sql (carte par QR, lot 3)
-- Brief : briefs/BRIEF-CARTE-QR-LOT3-2026-12-02.md, gate 1.
--
-- Hors de supabase/migrations/ exprès : le CLI appliquerait ce fichier.
--
-- Partie A : lecture seule. Permise en production, après l'application de la
--            migration (catalogue, droits, appels de carte_publique, qui ne
--            fait que lire). Chaque ligne rendue doit porter ok = true.
--            carte_appeler écrit : elle n'est jamais appelée en partie A.
-- Partie B : écrit (maisons, tables, cartes et appels d'essai, droits par
--            request.jwt.claims). Base locale ou base jetable seulement,
--            JAMAIS en production (décision de Jérémy du 02.12.2026). Elle
--            refuse de tourner si elle reconnaît la base de production, crée
--            ses propres données, puis annule tout par une exception finale.
--            L'essai complet, migration rejouée et inverse compris, est
--            supabase/essais/20261202b_carte_qr_service.sql.
--
-- Couverture demandée par le brief :
--   deux interrupteurs, éteints pour toutes les maisons ..... A1, B1
--   éteint : aucun geste sur la carte, refus en base ........ A4, B2
--   table des appels : RLS équipe, aucune écriture directe .. A2, B5
--   jeton actif de la maison exigé, réponse neutre .......... B2
--   un appel ouvert par table et type (« déjà prévenu ») .... B3
--   plafonds par appareil et par maison ..................... B4
--   expiration à 30 minutes ................................. B6
--   « C'est fait » par l'équipe de la caisse ................ B5
--   carte selon l'heure (plages, carte demandée sinon) ...... A4, B7
--   carte_publique garde sa signature, signatures uniques ... A3
-- ════════════════════════════════════════════════════════════════════════════


-- ─────────────────────────────────────────────────────────────────────────────
-- Partie A : lecture seule (production permise, après application)
-- ─────────────────────────────────────────────────────────────────────────────

-- A1. Les deux interrupteurs existent, non nuls, éteints par défaut, et
--     aucune maison ne les a allumés ; les plages des cartes sont vides.
select 'A1 interrupteurs et plages' as controle,
       (select count(*) from public.caisse_commande_qr_parametres where appel_serveur or demande_addition) as maisons_allumees,
       (select count(*) from public.cartes_graphiques where plages <> '[]'::jsonb) as cartes_a_plages,
       (select count(*) from information_schema.columns
         where table_schema = 'public' and table_name = 'caisse_commande_qr_parametres'
           and column_name in ('appel_serveur', 'demande_addition')
           and is_nullable = 'NO' and column_default = 'false') = 2
       and exists (select 1 from information_schema.columns
                    where table_schema = 'public' and table_name = 'cartes_graphiques'
                      and column_name = 'plages' and is_nullable = 'NO')
       and exists (select 1 from pg_constraint where conname = 'cartes_graphiques_plages_forme')
       and not exists (select 1 from public.caisse_commande_qr_parametres where appel_serveur or demande_addition) as ok;

-- A2. Table des appels : RLS, une policy de lecture, aucun droit d'écriture
--     pour l'API, sources fermées, temps réel publié, index d'unicité.
select 'A2 table des appels' as controle,
       (select relrowsecurity from pg_class where oid = 'public.caisse_appels_table'::regclass)
       and (select relrowsecurity from pg_class where oid = 'public.caisse_appels_table_sources'::regclass)
       and (select count(*) from pg_policy where polrelid = 'public.caisse_appels_table'::regclass and polcmd = 'r') = 1
       and (select count(*) from pg_policy where polrelid = 'public.caisse_appels_table'::regclass) = 1
       and not has_table_privilege('anon', 'public.caisse_appels_table', 'select, insert, update, delete, truncate')
       and has_table_privilege('authenticated', 'public.caisse_appels_table', 'select')
       and not has_table_privilege('authenticated', 'public.caisse_appels_table', 'insert, update, delete, truncate')
       and not has_table_privilege('anon', 'public.caisse_appels_table_sources', 'select, insert, update, delete, truncate')
       and not has_table_privilege('authenticated', 'public.caisse_appels_table_sources', 'select, insert, update, delete, truncate')
       and exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'caisse_appels_table')
       and to_regclass('public.uq_caisse_appels_table_ouvert') is not null as ok;

-- A3. Une seule signature par fonction ; carte_publique garde la sienne ;
--     droits d'exécution ; security definer et search_path fixé.
select 'A3 fonctions' as controle,
       (select string_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', ' ; ' order by p.proname)
          from pg_proc p where p.pronamespace = 'public'::regnamespace
           and p.proname in ('carte_publique', 'carte_appeler', 'caisse_appel_traiter')) as signatures,
       (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace
           and p.proname in ('carte_publique', 'carte_appeler', 'caisse_appel_traiter')) = 3
       and to_regprocedure('public.carte_publique(text, text)') is not null
       and has_function_privilege('anon', 'public.carte_publique(text, text)', 'execute')
       and has_function_privilege('anon', 'public.carte_appeler(text, text, text, text)', 'execute')
       and not has_function_privilege('anon', 'public.caisse_appel_traiter(uuid)', 'execute')
       and has_function_privilege('authenticated', 'public.caisse_appel_traiter(uuid)', 'execute')
       and (select bool_and(p.prosecdef and array_to_string(p.proconfig, ',') like '%search_path=public, pg_temp%')
              from pg_proc p where p.pronamespace = 'public'::regnamespace
               and p.proname in ('carte_publique', 'carte_appeler', 'caisse_appel_traiter')) as ok;

-- A4. Chaque carte publiée, appel d'aujourd'hui sans jeton : les clés du
--     lot 2, plus adresse, servir (la carte elle-même tant qu'aucune plage
--     n'est posée), cartes (la liste de sa maison), appels à null.
select 'A4 carte sans jeton' as controle, g.adresse,
       r ->> 'servir' as servir,
       jsonb_array_length(r -> 'cartes') as cartes_maison,
       r ->> 'erreur' is null
         and r ? 'pages' and r ? 'plats' and r ? 'recettes' and r ? 'accords'
         and r -> 'table' = 'null'::jsonb and r -> 'commande' = 'null'::jsonb
         and r -> 'appels' = 'null'::jsonb
         and r ->> 'adresse' = g.adresse
         and r ->> 'servir' = g.adresse
         and r -> 'cartes' @> jsonb_build_array(jsonb_build_object('adresse', g.adresse, 'nom', g.nom)) as ok
  from public.cartes_graphiques g,
       lateral (select public.carte_publique(p_adresse => g.adresse) as r) x
 where g.statut = 'publiee';

-- A5. Un jeton inconnu donne exactement la réponse sans jeton.
select 'A5 jeton inconnu' as controle, g.adresse,
       public.carte_publique(p_adresse => g.adresse, p_jeton => 'AAAAAAAAAAAAAAAAAAAAAAAA')
         = public.carte_publique(p_adresse => g.adresse) as ok
  from public.cartes_graphiques g
 where g.statut = 'publiee';

-- A6. Aucun appel enregistré tant qu'aucune maison n'a allumé un geste.
select 'A6 aucun appel' as controle,
       (select count(*) from public.caisse_appels_table) as appels,
       (select count(*) from public.caisse_appels_table) = 0
         or exists (select 1 from public.caisse_commande_qr_parametres where appel_serveur or demande_addition) as ok;


-- ─────────────────────────────────────────────────────────────────────────────
-- Partie B : base locale ou jetable seulement. Écrit, puis annule tout.
-- Suppose les migrations des lots 1, 2 et 3 appliquées. Crée ses propres
-- maisons, personnes, tables et cartes (préfixe verif-l3).
-- ─────────────────────────────────────────────────────────────────────────────

begin;
set local lock_timeout = '5s';

do $verif$
declare
  e1 text := 'verif-l3-maison';
  e2 text := 'verif-l3-autre';
  u_serveur text := 'e0000000-0000-4000-a000-000000000001';
  u_cuisinier text := 'e0000000-0000-4000-a000-000000000002';
  u_etranger text := 'e0000000-0000-4000-a000-000000000003';
  j1 text; j2 text; j3 text; j_autre text;
  app1 text := 'f0000000-0000-4000-a000-000000000001';
  app2 text := 'f0000000-0000-4000-a000-000000000002';
  app3 text := 'f0000000-0000-4000-a000-000000000003';
  r_a jsonb; r_b jsonb; r_c jsonb; r_d jsonb; r_e jsonb;
  v_id uuid;
  v_n int;
  v_ok boolean;
  h_m1 text; h_p1 text; h_p2 text; h_p3 text;
  v_couvre jsonb; v_hors jsonb;
  v_out text := '';
begin
  -- Garde : la base de production porte des maisons réelles.
  if exists (select 1 from public.etablissements where nom in ('Woodland Village', 'Le Rucher', 'Hôtel Panorama')) then
    raise exception 'REFUS : base de production reconnue, la partie B ne tourne que sur une base locale ou jetable';
  end if;

  -- Données d'essai.
  insert into public.etablissements (id, nom) values (e1, 'Vérif L3'), (e2, 'Vérif L3 autre');
  insert into public.profiles (id, email, prenom, role, etablissement_ids, actif) values
    (u_serveur, 'serveur@verif.invalid', 'S', 'serveur', array[e1], true),
    (u_cuisinier, 'cuisinier@verif.invalid', 'C', 'cuisinier', array[e1], true),
    (u_etranger, 'etranger@verif.invalid', 'E', 'serveur', array[e2], true);
  insert into public.salle_tables (id, etablissement_id, nom)
  select 'verif-l3-t' || i, e1, 'T' || i from generate_series(1, 3) i;
  insert into public.salle_tables (id, etablissement_id, nom) values ('verif-l3-ta', e2, 'TA');
  select jeton_qr into j1 from public.salle_tables where id = 'verif-l3-t1';
  select jeton_qr into j2 from public.salle_tables where id = 'verif-l3-t2';
  select jeton_qr into j3 from public.salle_tables where id = 'verif-l3-t3';
  select jeton_qr into j_autre from public.salle_tables where id = 'verif-l3-ta';
  insert into public.cartes_graphiques (etablissement_id, nom, adresse, statut, created_at) values
    (e1, 'Midi', 'verif-l3-midi', 'publiee', now() - interval '2 days'),
    (e1, 'Soir', 'verif-l3-soir', 'publiee', now() - interval '1 day'),
    (e2, 'Autre', 'verif-l3-autre', 'publiee', now());
  insert into public.caisse_commande_qr_parametres (etablissement_id, actif) values (e1, false);

  -- B1. Interrupteurs éteints par défaut : la carte d'une table dit « non ».
  execute 'set local role anon';
  r_a := public.carte_publique('verif-l3-midi', j1);
  r_b := public.carte_publique('verif-l3-midi');
  execute 'reset role';
  if r_a -> 'appels' <> '{"serveur": false, "addition": false}'::jsonb or r_b -> 'appels' <> 'null'::jsonb then
    raise exception 'ECHEC B1 : % %', r_a -> 'appels', r_b -> 'appels';
  end if;
  v_out := v_out || '[B1] gestes éteints par défaut ; null sans jeton. ';

  -- B2. Éteint, jeton faux, autre maison : la même réponse neutre, rien d'écrit.
  execute 'set local role anon';
  r_a := public.carte_appeler('verif-l3-midi', j1, 'serveur', app1);
  r_b := public.carte_appeler('verif-l3-midi', 'AAAAAAAAAAAAAAAAAAAAAAAA', 'serveur', app1);
  r_c := public.carte_appeler('verif-l3-midi', j_autre, 'serveur', app1);
  r_d := public.carte_appeler('verif-l3-inconnue', j1, 'serveur', app1);
  execute 'reset role';
  if r_a <> '{"erreur": "indisponible"}'::jsonb or r_b <> r_a or r_c <> r_a or r_d <> r_a then
    raise exception 'ECHEC B2 : % % % %', r_a, r_b, r_c, r_d;
  end if;
  if exists (select 1 from public.caisse_appels_table where etablissement_id = e1) then
    raise exception 'ECHEC B2 : appel écrit';
  end if;
  v_out := v_out || '[B2] réponse neutre identique. ';

  -- B3. Allumés : un appel, puis « déjà prévenu » ; l'addition à côté.
  update public.caisse_commande_qr_parametres set appel_serveur = true, demande_addition = true where etablissement_id = e1;
  execute 'set local role anon';
  r_a := public.carte_appeler('verif-l3-midi', j1, 'serveur', app1);
  r_b := public.carte_appeler('verif-l3-soir', j1, 'serveur', app2);
  r_c := public.carte_appeler('verif-l3-midi', j1, 'addition', app2);
  execute 'reset role';
  if r_a <> '{"ok": true}'::jsonb or r_b <> '{"ok": true, "deja": true}'::jsonb or r_c <> '{"ok": true}'::jsonb then
    raise exception 'ECHEC B3 : % % %', r_a, r_b, r_c;
  end if;
  v_out := v_out || '[B3] appel, déjà prévenu, addition. ';

  -- B4. Plafond de l'appareil (deux par minute) ; plafond de la maison
  --     (vingt par minute, appels traités posés à la main).
  execute 'set local role anon';
  r_a := public.carte_appeler('verif-l3-midi', j2, 'serveur', app3);
  r_b := public.carte_appeler('verif-l3-midi', j2, 'addition', app3);
  r_c := public.carte_appeler('verif-l3-midi', j3, 'serveur', app3);
  execute 'reset role';
  if r_a ->> 'ok' is distinct from 'true' or r_b ->> 'ok' is distinct from 'true' or r_c ->> 'erreur' is distinct from 'trop_vite' then
    raise exception 'ECHEC B4a : % % %', r_a, r_b, r_c;
  end if;
  insert into public.caisse_appels_table (etablissement_id, table_id, table_nom, type, traite_at)
  select e1, 'verif-l3-t3', 'T3', 'serveur', now() from generate_series(1, 16);
  execute 'set local role anon';
  r_d := public.carte_appeler('verif-l3-midi', j3, 'serveur', gen_random_uuid()::text);
  execute 'reset role';
  if r_d ->> 'erreur' is distinct from 'occupe' then raise exception 'ECHEC B4b : %', r_d; end if;
  delete from public.caisse_appels_table where table_id = 'verif-l3-t3';
  v_out := v_out || '[B4] trop vite à 3 par appareil, occupé à 20 par maison. ';

  -- B5. Lecture et « C'est fait » : équipe de la maison seulement.
  select id into v_id from public.caisse_appels_table where table_id = 'verif-l3-t1' and type = 'serveur' and traite_at is null;
  v_ok := false;
  execute 'set local role anon';
  begin
    perform 1 from public.caisse_appels_table;
  exception when insufficient_privilege then v_ok := true;
  end;
  execute 'reset role';
  if not v_ok then raise exception 'ECHEC B5a : anon lit les appels'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', u_etranger, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u_etranger, true);
  execute 'set local role authenticated';
  select count(*) into v_n from public.caisse_appels_table where etablissement_id = e1;
  v_ok := false;
  begin
    perform public.caisse_appel_traiter(v_id);
  exception when insufficient_privilege then v_ok := true;
  end;
  execute 'reset role';
  if v_n <> 0 or not v_ok then raise exception 'ECHEC B5b : autre maison % %', v_n, v_ok; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', u_cuisinier, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u_cuisinier, true);
  execute 'set local role authenticated';
  v_ok := false;
  begin
    perform public.caisse_appel_traiter(v_id);
  exception when insufficient_privilege then v_ok := true;
  end;
  begin
    insert into public.caisse_appels_table (etablissement_id, table_id, table_nom, type) values (e1, 'verif-l3-t2', 'T2', 'serveur');
    v_ok := false;
  exception when insufficient_privilege then null;
  end;
  execute 'reset role';
  if not v_ok then raise exception 'ECHEC B5c : cuisinier ou écriture directe'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', u_serveur, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u_serveur, true);
  execute 'set local role authenticated';
  select count(*) into v_n from public.caisse_appels_table where etablissement_id = e1 and traite_at is null;
  r_a := public.caisse_appel_traiter(v_id);
  r_b := public.caisse_appel_traiter(v_id);
  execute 'reset role';
  if v_n < 2 or r_a <> '{"ok": true}'::jsonb or r_b <> '{"deja": true, "expire": false}'::jsonb then
    raise exception 'ECHEC B5d : % % %', v_n, r_a, r_b;
  end if;
  if not exists (select 1 from public.caisse_appels_table where id = v_id and traite_par = u_serveur and traite_at is not null) then
    raise exception 'ECHEC B5e : traité par';
  end if;
  v_out := v_out || '[B5] anon ne lit pas, autre maison ne voit rien, cuisinier refusé, serveur : fait puis déjà fait. ';

  -- B6. Expiration : un appel de plus de 30 minutes est fermé d'office.
  delete from public.caisse_appels_table_sources where etablissement_id = e1;
  select id into v_id from public.caisse_appels_table where table_id = 'verif-l3-t1' and type = 'addition' and traite_at is null;
  update public.caisse_appels_table set created_at = now() - interval '31 minutes' where id = v_id;
  execute 'set local role anon';
  r_a := public.carte_appeler('verif-l3-midi', j1, 'addition', app1);
  execute 'reset role';
  if r_a <> '{"ok": true}'::jsonb
     or not exists (select 1 from public.caisse_appels_table where id = v_id and expire and traite_at is not null) then
    raise exception 'ECHEC B6 : %', r_a;
  end if;
  v_out := v_out || '[B6] expiré à 30 minutes, la table rappelle. ';

  -- B7. Carte selon l'heure.
  h_m1 := to_char((now() at time zone 'Europe/Zurich') - interval '1 hour', 'HH24:MI');
  h_p1 := to_char((now() at time zone 'Europe/Zurich') + interval '1 hour', 'HH24:MI');
  h_p2 := to_char((now() at time zone 'Europe/Zurich') + interval '2 hours', 'HH24:MI');
  h_p3 := to_char((now() at time zone 'Europe/Zurich') + interval '3 hours', 'HH24:MI');
  v_couvre := jsonb_build_array(jsonb_build_object('de', h_m1, 'a', h_p1));
  v_hors := jsonb_build_array(jsonb_build_object('de', h_p2, 'a', h_p3));
  update public.cartes_graphiques set plages = v_couvre where adresse = 'verif-l3-midi';
  update public.cartes_graphiques set plages = v_hors where adresse = 'verif-l3-soir';
  r_a := public.carte_publique('verif-l3-soir', j1);
  r_b := public.carte_publique('verif-l3-midi');
  update public.cartes_graphiques set plages = v_hors where adresse = 'verif-l3-midi';
  update public.cartes_graphiques set plages = v_couvre where adresse = 'verif-l3-autre';
  r_c := public.carte_publique('verif-l3-soir');
  update public.cartes_graphiques set plages = '[]'::jsonb where adresse = 'verif-l3-midi';
  update public.cartes_graphiques set plages = v_couvre where adresse = 'verif-l3-soir';
  r_d := public.carte_publique('verif-l3-midi');
  r_e := public.carte_publique('verif-l3-soir');
  if r_a ->> 'servir' is distinct from 'verif-l3-midi' or r_a ->> 'table' is distinct from 'T1'
     or r_b ->> 'servir' is distinct from 'verif-l3-midi'
     or r_c ->> 'servir' is distinct from 'verif-l3-soir'
     or r_d ->> 'servir' is distinct from 'verif-l3-midi'
     or r_e ->> 'servir' is distinct from 'verif-l3-soir'
     or r_a -> 'cartes' <> '[{"nom": "Midi", "adresse": "verif-l3-midi"}, {"nom": "Soir", "adresse": "verif-l3-soir"}]'::jsonb then
    raise exception 'ECHEC B7 : % % % % % %', r_a ->> 'servir', r_b ->> 'servir', r_c ->> 'servir', r_d ->> 'servir', r_e ->> 'servir', r_a -> 'cartes';
  end if;
  v_ok := false;
  begin
    update public.cartes_graphiques set plages = '[{"de":"25:00","a":"10:00"}]' where adresse = 'verif-l3-midi';
  exception when check_violation then v_ok := true;
  end;
  if not v_ok then raise exception 'ECHEC B7b : plage fausse acceptée'; end if;
  v_out := v_out || '[B7] la carte qui couvre l''heure est servie ; sinon la carte demandée ; plage fausse refusée. ';

  raise exception 'VERIFICATION OK, TOUT EST ANNULE. %', v_out;
end
$verif$;

rollback;
