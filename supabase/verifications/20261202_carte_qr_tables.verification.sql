-- ════════════════════════════════════════════════════════════════════════════
-- Plan de vérification de 20261202_carte_qr_tables.sql (carte par QR, lot 2)
-- Brief : briefs/BRIEF-CARTE-QR-LOT2-2026-12-02.md, gate 1.
--
-- Hors de supabase/migrations/ exprès : le CLI appliquerait ce fichier.
--
-- Partie A : lecture seule. Permise en production, après l'application de la
--            migration (catalogue, droits, appels de fonctions qui ne font
--            que lire). Chaque ligne rendue doit porter ok = true.
-- Partie B : écrit (données d'essai, droits par request.jwt.claims). Base
--            locale du chantier P0-A seulement (devenv/), JAMAIS en
--            production (décision de Jérémy du 02.12.2026). Elle refuse de
--            tourner si elle reconnaît la base de production, puis annule
--            tout par une exception finale.
--
-- Couverture demandée par le brief :
--   jeton rempli pour chaque table ....................... A1, B1
--   anon ne lit pas jeton_qr ............................. A2, B2
--   carte_publique(adresse) répond comme avant ........... A4, B3
--   carte_publique(adresse, bon jeton) rend la table ..... B3
--   jeton d'une autre maison : pas de table .............. B3
--   commande_qr_envoyer à l'ancienne marche encore ....... B5
--   avec un jeton, elle reconnaît la table ............... B5
--   commande éteinte = refus ............................. B6
--   en plus : Changer le QR, garde du jeton, signatures .. A3, B7
-- ════════════════════════════════════════════════════════════════════════════


-- ─────────────────────────────────────────────────────────────────────────────
-- Partie A : lecture seule (production permise, après application)
-- ─────────────────────────────────────────────────────────────────────────────

-- A1. Chaque table a un jeton bien formé, unique ; colonne non nulle.
select 'A1 jetons' as controle,
       count(*) as tables,
       count(*) filter (where jeton_qr ~ '^[A-Za-z0-9_-]{22,64}$') as bien_formes,
       count(distinct jeton_qr) as distincts,
       count(*) = count(*) filter (where jeton_qr ~ '^[A-Za-z0-9_-]{22,64}$')
         and count(*) = count(distinct jeton_qr)
         and (select is_nullable = 'NO' from information_schema.columns
               where table_schema = 'public' and table_name = 'salle_tables' and column_name = 'jeton_qr') as ok
  from public.salle_tables;

-- A2. Les anonymes n'ont aucun droit sur salle_tables, jeton_qr, ni sur les
--     fonctions du jeton ; les fonctions publiques restent ouvertes.
select 'A2 droits anon' as controle,
       not has_table_privilege('anon', 'public.salle_tables', 'select')
       and not has_column_privilege('anon', 'public.salle_tables', 'jeton_qr', 'select')
       and not has_function_privilege('anon', 'public.salle_table_changer_qr(text)', 'execute')
       and not has_function_privilege('anon', 'public.salle_table_jeton_neuf()', 'execute')
       and has_function_privilege('anon', 'public.carte_publique(text, text)', 'execute')
       and has_function_privilege('anon', 'public.commande_qr_carte(text, text)', 'execute')
       and has_function_privilege('anon', 'public.commande_qr_envoyer(text, text, boolean, text, jsonb, text, text)', 'execute')
       and has_function_privilege('authenticated', 'public.salle_table_changer_qr(text)', 'execute') as ok;

-- A3. Une seule signature par fonction, déclencheur de garde en place,
--     contrainte et index unique présents.
select 'A3 objets' as controle,
       (select string_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', ' ; ' order by p.proname)
          from pg_proc p where p.pronamespace = 'public'::regnamespace
           and p.proname in ('carte_publique', 'commande_qr_carte', 'commande_qr_envoyer',
                             'salle_table_changer_qr', 'salle_table_jeton_neuf', 'salle_tables_jeton_qr_garde')) as signatures,
       (select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace
           and p.proname in ('carte_publique', 'commande_qr_carte', 'commande_qr_envoyer')) = 3
       and exists (select 1 from pg_trigger where tgname = 'trg_salle_tables_jeton_qr' and tgrelid = 'public.salle_tables'::regclass)
       and exists (select 1 from pg_constraint where conname = 'salle_tables_jeton_qr_forme')
       and to_regclass('public.uq_salle_tables_jeton_qr') is not null as ok;

-- A4. L'appel d'aujourd'hui, par nom et sans jeton, répond comme avant :
--     mêmes clés que le lot 1, plus « table » et « commande » à null.
--     Fonctions stables, en lecture seule. Une ligne par carte publiée.
select 'A4 carte sans jeton' as controle, g.adresse,
       r ->> 'erreur' as erreur,
       r -> 'table' as table_rendue,
       r -> 'commande' as commande_rendue,
       r ->> 'erreur' is null and r -> 'table' = 'null'::jsonb and r -> 'commande' = 'null'::jsonb
         and r ? 'pages' and r ? 'plats' and r ? 'recettes' and r ? 'accords' as ok
  from public.cartes_graphiques g,
       lateral (select public.carte_publique(p_adresse => g.adresse) as r) x
 where g.statut = 'publiee';

-- A5. Un jeton inconnu donne exactement la réponse sans jeton.
select 'A5 jeton inconnu' as controle, g.adresse,
       public.carte_publique(p_adresse => g.adresse, p_jeton => 'AAAAAAAAAAAAAAAAAAAAAAAA')
         = public.carte_publique(p_adresse => g.adresse) as ok
  from public.cartes_graphiques g
 where g.statut = 'publiee';

-- A6. La commande par QR, appel d'aujourd'hui : « table » à null, le reste
--     inchangé (ouverte ou fermée selon l'heure).
select 'A6 commande sans jeton' as controle, q.slug,
       r ->> 'ouvert' as ouvert,
       r -> 'table' = 'null'::jsonb and r ->> 'erreur' is null as ok
  from public.caisse_commande_qr_parametres q,
       lateral (select public.commande_qr_carte(p_slug => q.slug) as r) x
 where q.actif and q.slug is not null;


-- ─────────────────────────────────────────────────────────────────────────────
-- Partie B : base locale seulement (devenv/). Écrit, puis annule tout.
-- Suppose les migrations des lots 1 et 2 appliquées et un seed qui porte :
-- une maison avec la commande par QR et une table active, une autre maison
-- avec une table active, un article ouvert au QR, et des profils consultant,
-- hote et cuisinier sur la première maison.
-- ─────────────────────────────────────────────────────────────────────────────

begin;
set local lock_timeout = '5s';

do $verif$
declare
  e1 text; e2 text; v_slug text; v_cats uuid[];
  t1_id text; t1_nom text; t1_jeton text; t1_salle text;
  t2_id text; t2_jeton text;
  v_plat text; v_format uuid; v_lignes jsonb;
  r_a jsonb; r_b jsonb; r_c jsonb; r_d jsonb; r_e jsonb;
  v_out text := '';
  v_sig text;
  v_n int;
  v_ok boolean;
  v_neuf text; v_ins text;
  v_cuisinier text; v_consultant text; v_hote text; v_hote_res text;
begin
  -- Garde : la base de production porte des maisons réelles.
  if exists (select 1 from public.etablissements where nom in ('Woodland Village', 'Le Rucher', 'Hôtel Panorama')) then
    raise exception 'REFUS : base de production reconnue, la partie B ne tourne que sur la base locale';
  end if;

  -- Données du seed.
  select q.etablissement_id, q.slug, q.categories into e1, v_slug, v_cats
    from public.caisse_commande_qr_parametres q where q.actif and q.slug is not null
   order by q.etablissement_id limit 1;
  if e1 is null then raise exception 'SEED : aucune maison avec la commande par QR'; end if;
  update public.caisse_commande_qr_parametres set plages = '[]'::jsonb where etablissement_id = e1;  -- ouverte toute la journée
  select st.id, st.nom, st.jeton_qr, st.salle_id into t1_id, t1_nom, t1_jeton, t1_salle
    from public.salle_tables st left join public.salles s on s.id = st.salle_id
   where st.etablissement_id = e1 and coalesce(st.actif, true) and (st.salle_id is null or coalesce(s.actif, true))
     and (select count(*) from public.salle_tables x where x.etablissement_id = e1 and lower(btrim(x.nom)) = lower(btrim(st.nom))) = 1
   order by st.id limit 1;
  select st.etablissement_id, st.id, st.jeton_qr into e2, t2_id, t2_jeton
    from public.salle_tables st where st.etablissement_id <> e1 and coalesce(st.actif, true) order by st.id limit 1;
  if t1_id is null or t2_id is null then raise exception 'SEED : tables manquantes'; end if;
  select a.plat_id into v_plat from public.caisse_qr_articles(e1, v_cats) a order by a.plat_id limit 1;
  if v_plat is null then raise exception 'SEED : aucun article ouvert au QR'; end if;
  update public.caisse_boutons set rupture_le = null where plat_id = v_plat and etablissement_id = e1;
  select min(f.id::text)::uuid into v_format from public.plat_formats f where f.plat_id = v_plat and f.etablissement_id = e1;
  v_lignes := case when v_format is null
                then jsonb_build_array(jsonb_build_object('plat_id', v_plat, 'quantite', 1))
                else jsonb_build_array(jsonb_build_object('plat_id', v_plat, 'quantite', 1, 'format_id', v_format)) end;

  -- B1. Jetons remplis, bien formés, uniques.
  select count(*) into v_n from public.salle_tables;
  if exists (select 1 from public.salle_tables where jeton_qr is null or jeton_qr !~ '^[A-Za-z0-9_-]{22,64}$')
     or (select count(distinct jeton_qr) from public.salle_tables) <> v_n then
    raise exception 'ECHEC B1';
  end if;
  v_out := v_out || format('[B1] %s tables, jetons bons et uniques. ', v_n);

  -- B2. Anon ne lit pas jeton_qr.
  execute 'set local role anon';
  begin
    perform jeton_qr from public.salle_tables limit 1;
    v_ok := false;
  exception when insufficient_privilege then
    v_ok := true;
  end;
  execute 'reset role';
  if not v_ok then raise exception 'ECHEC B2 : anon a lu jeton_qr'; end if;
  v_out := v_out || '[B2] anon refusé sur jeton_qr. ';

  -- B3. Carte publique : sans jeton comme avant ; bon jeton, la table et la
  --     commande ; jeton étranger, inconnu ou malveillant : réponse sans jeton.
  insert into public.cartes_graphiques (etablissement_id, nom, adresse, statut, publiee_le)
  values (e1, 'Vérification lot 2', 'verif-lot2-qr', 'publiee', now());
  execute 'set local role anon';
  r_a := public.carte_publique(p_adresse => 'verif-lot2-qr');
  r_b := public.carte_publique(p_adresse => 'verif-lot2-qr', p_jeton => t1_jeton);
  r_c := public.carte_publique(p_adresse => 'verif-lot2-qr', p_jeton => t2_jeton);
  r_d := public.carte_publique(p_adresse => 'verif-lot2-qr', p_jeton => 'AAAAAAAAAAAAAAAAAAAAAAAA');
  r_e := public.carte_publique(p_adresse => 'verif-lot2-qr', p_jeton => 'x'' or 1=1 --');
  execute 'reset role';
  if r_a ->> 'erreur' is not null or r_a -> 'table' <> 'null'::jsonb or r_a -> 'commande' <> 'null'::jsonb then
    raise exception 'ECHEC B3a : %', r_a;
  end if;
  if r_b ->> 'table' is distinct from t1_nom or r_b ->> 'commande' is distinct from v_slug then
    raise exception 'ECHEC B3b : % %', r_b -> 'table', r_b -> 'commande';
  end if;
  if r_c <> r_a or r_d <> r_a or r_e <> r_a then raise exception 'ECHEC B3c : jeton étranger'; end if;
  v_out := v_out || '[B3] carte : sans jeton ni table ni commande ; bon jeton, table et commande ; jeton étranger identique à sans jeton. ';

  -- B4. Page de commande : la table avec le jeton, rien avec un jeton étranger.
  execute 'set local role anon';
  r_a := public.commande_qr_carte(p_slug => v_slug);
  r_b := public.commande_qr_carte(p_slug => v_slug, p_jeton => t1_jeton);
  r_c := public.commande_qr_carte(p_slug => v_slug, p_jeton => t2_jeton);
  execute 'reset role';
  if r_a ->> 'ouvert' is distinct from 'true' or r_a -> 'table' <> 'null'::jsonb then raise exception 'ECHEC B4a : %', r_a; end if;
  if r_b ->> 'table' is distinct from t1_nom then raise exception 'ECHEC B4b'; end if;
  if r_c <> r_a then raise exception 'ECHEC B4c'; end if;
  v_out := v_out || '[B4] commande_qr_carte : table avec le jeton seulement. ';

  -- B5. Envoi : l'appel d'aujourd'hui (6 paramètres, par nom) ; avec le
  --     jeton, la table reconnue et « au bar » ignoré ; jeton étranger ou mal
  --     formé refusé comme une table inconnue.
  execute 'set local role anon';
  r_a := public.commande_qr_envoyer(p_slug => v_slug, p_table => t1_nom, p_au_bar => false, p_prenom => 'Vérif',
                                    p_lignes => v_lignes, p_appareil => gen_random_uuid()::text);
  r_b := public.commande_qr_envoyer(p_slug => v_slug, p_table => null, p_au_bar => true, p_prenom => 'Vérif',
                                    p_lignes => v_lignes, p_appareil => gen_random_uuid()::text, p_jeton => t1_jeton);
  r_c := public.commande_qr_envoyer(p_slug => v_slug, p_table => t1_nom, p_au_bar => false, p_prenom => 'Vérif',
                                    p_lignes => v_lignes, p_appareil => gen_random_uuid()::text, p_jeton => t2_jeton);
  r_d := public.commande_qr_envoyer(p_slug => v_slug, p_table => t1_nom, p_au_bar => false, p_prenom => 'Vérif',
                                    p_lignes => v_lignes, p_appareil => gen_random_uuid()::text, p_jeton => 'abc');
  execute 'reset role';
  if r_a ->> 'ok' is distinct from 'true' then raise exception 'ECHEC B5a (appel d''aujourd''hui) : %', r_a; end if;
  if r_b ->> 'ok' is distinct from 'true' then raise exception 'ECHEC B5b (jeton) : %', r_b; end if;
  if r_c ->> 'erreur' is distinct from 'table' or r_d ->> 'erreur' is distinct from 'table' then raise exception 'ECHEC B5c : % %', r_c, r_d; end if;
  select count(*) into v_n from public.caisse_commandes_qr
   where etablissement_id = e1 and table_id = t1_id and table_nom = t1_nom and not au_bar
     and prenom = 'Vérif' and statut = 'a_valider' and created_at = now();
  if v_n <> 2 then raise exception 'ECHEC B5d : % commande(s) sur la table', v_n; end if;
  v_out := v_out || '[B5] envoi : appel d''aujourd''hui accepté ; jeton reconnu, au bar ignoré, à valider au bar ; jeton étranger refusé. ';

  -- B6. Commande éteinte : refus avec ou sans jeton ; la carte garde la table
  --     et ne donne plus l'adresse de la commande.
  update public.caisse_commande_qr_parametres set actif = false where etablissement_id = e1;
  execute 'set local role anon';
  r_a := public.commande_qr_envoyer(p_slug => v_slug, p_table => t1_nom, p_au_bar => false, p_prenom => 'Vérif',
                                    p_lignes => v_lignes, p_appareil => gen_random_uuid()::text);
  r_b := public.commande_qr_envoyer(p_slug => v_slug, p_table => null, p_au_bar => false, p_prenom => 'Vérif',
                                    p_lignes => v_lignes, p_appareil => gen_random_uuid()::text, p_jeton => t1_jeton);
  r_c := public.carte_publique(p_adresse => 'verif-lot2-qr', p_jeton => t1_jeton);
  execute 'reset role';
  if r_a ->> 'erreur' is distinct from 'introuvable' or r_b ->> 'erreur' is distinct from 'introuvable' then raise exception 'ECHEC B6 : % %', r_a, r_b; end if;
  if r_c -> 'commande' <> 'null'::jsonb or r_c ->> 'table' is distinct from t1_nom then raise exception 'ECHEC B6b'; end if;
  v_out := v_out || '[B6] commande éteinte : refus, la carte garde la table sans commande. ';

  -- B7. Changer le QR : cuisinier refusé ; consultant, jeton neuf ; l'ancien
  --     QR ne nomme plus la table ; un jeton écrit à la main est refusé ; un
  --     jeton choisi à la création est remplacé par la base.
  select id into v_cuisinier from public.profiles where role = 'cuisinier' and e1 = any(etablissement_ids) order by id limit 1;
  select id into v_consultant from public.profiles where role = 'consultant' and e1 = any(etablissement_ids) order by id limit 1;
  select id into v_hote from public.profiles where role = 'hote' and e1 = any(etablissement_ids) order by id limit 1;
  if v_cuisinier is null or v_consultant is null then raise exception 'SEED : profils cuisinier et consultant manquants'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_cuisinier, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    perform public.salle_table_changer_qr(t1_id);
    v_ok := false;
  exception when insufficient_privilege then
    v_ok := true;
  end;
  execute 'reset role';
  if not v_ok or (select jeton_qr from public.salle_tables where id = t1_id) <> t1_jeton then
    raise exception 'ECHEC B7a : un cuisinier a changé le QR';
  end if;

  v_hote_res := 'sans profil hote dans le seed';
  if v_hote is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', v_hote, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
    begin
      perform public.salle_table_changer_qr(t2_id);
      v_hote_res := 'autorisé sur une table d''une autre maison (normal seulement si ce profil a aussi accès à cette maison)';
    exception when insufficient_privilege then
      v_hote_res := 'refusé sur une table d''une autre maison';
    end;
    execute 'reset role';
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_consultant, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v_neuf := public.salle_table_changer_qr(t1_id);
  begin
    update public.salle_tables set jeton_qr = 'BBBBBBBBBBBBBBBBBBBBBBBB' where id = t1_id;
    v_ok := false;
  exception when insufficient_privilege then
    v_ok := true;
  end;
  insert into public.salle_tables (etablissement_id, nom, salle_id, jeton_qr)
  values (e1, 'Vérif QR', t1_salle, 'CCCCCCCCCCCCCCCCCCCCCCCC')
  returning jeton_qr into v_ins;
  execute 'reset role';
  if v_neuf is null or v_neuf = t1_jeton or v_neuf !~ '^[A-Za-z0-9_-]{22,64}$' then raise exception 'ECHEC B7b : %', v_neuf; end if;
  if not v_ok then raise exception 'ECHEC B7c : jeton écrit à la main'; end if;
  if v_ins = 'CCCCCCCCCCCCCCCCCCCCCCCC' or v_ins !~ '^[A-Za-z0-9_-]{22,64}$' then raise exception 'ECHEC B7d : jeton choisi gardé'; end if;
  execute 'set local role anon';
  r_a := public.carte_publique(p_adresse => 'verif-lot2-qr', p_jeton => t1_jeton);
  r_b := public.carte_publique(p_adresse => 'verif-lot2-qr', p_jeton => v_neuf);
  execute 'reset role';
  if r_a -> 'table' <> 'null'::jsonb or r_b ->> 'table' is distinct from t1_nom then raise exception 'ECHEC B7e'; end if;
  v_out := v_out || format('[B7] changer le QR : cuisinier refusé ; hote %s ; consultant, jeton neuf ; ancien QR sans table ; jeton à la main refusé ; jeton choisi remplacé. ', v_hote_res);

  select string_agg(p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', ' ; ' order by p.proname) into v_sig
    from pg_proc p where p.pronamespace = 'public'::regnamespace
     and p.proname in ('carte_publique', 'commande_qr_carte', 'commande_qr_envoyer', 'salle_table_changer_qr', 'salle_table_jeton_neuf');
  raise exception 'VERIFICATION OK, TOUT EST ANNULE. % [signatures] %', v_out, v_sig;
end
$verif$;

rollback;
