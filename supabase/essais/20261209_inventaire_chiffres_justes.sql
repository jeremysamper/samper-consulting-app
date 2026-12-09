-- ============================================================================
-- Essai de 20261209_inventaire_chiffres_justes.sql, sur une base jetable sans
-- réseau :
--   bash supabase/essais/jouer.sh <schema.sql> supabase/essais/20261209_inventaire_chiffres_justes.sql \
--     supabase/migrations/20261209_inventaire_chiffres_justes.sql \
--     supabase/migrations/20261209_inventaire_chiffres_justes.rollback.sql
-- <schema.sql> : export du schéma de la prod du 02.12.2026 ; les trois
-- fonctions de comptage y portent le corps relu en prod le 09.12.2026
-- (empreintes vérifiées ci-dessous).
-- Jamais sur la prod : l'essai refuse de tourner s'il reconnaît une maison
-- réelle. Les appels passent par les vraies fonctions, sous des personnes
-- (request.jwt.claims, rôle authenticated) comme l'app ; les contrôles se
-- lisent sous le superutilisateur, qui voit tout. Un appel et sa relecture ne
-- partagent jamais la même requête.
--
-- Ordre : état de départ (les appels du front en ligne passent sur les
-- fonctions d'aujourd'hui, leurs trois défauts en témoin), gardes de la
-- migration, migration, chaque ligne du contrat, migration une seconde fois,
-- gardes du retour arrière, retour arrière, état de départ, puis un aller et
-- retour de plus. L'essai finit sur l'état de départ.
-- ============================================================================
\set ON_ERROR_STOP 1
\pset pager off
set client_min_messages = warning;

do $f$
begin
  if exists (select 1 from public.etablissements where nom in ('Woodland Village', 'Le Rucher d''Evolène', 'Hôtel Panorama')) then
    raise exception 'REFUS : base de production reconnue, l''essai ne tourne que sur une base jetable';
  end if;
end $f$;

-- Personnes (identifiants uuid : auth.uid() caste le sub du jeton).
\set cuisinier 'c0000000-0000-4000-a000-000000000001'
\set resp      'c0000000-0000-4000-a000-000000000002'
\set etranger  'c0000000-0000-4000-a000-000000000003'

-- Les trois fonctions et leur empreinte en prod (md5 de prosrc sans retour
-- chariot, relevé le 09.12.2026).
\set sig_saisie 'public.inventaire_saisir_stock(text, text, numeric, timestamptz, uuid)'
\set sig_zone   'public.inventaire_saisir_stock_zone(text, text, text, numeric, timestamptz, uuid)'
\set sig_modif  'public.inventaire_modifier_ligne(text, text, text, jsonb, timestamptz, uuid)'
\set md5_saisie '9573a63565bd6153fb418bc91651b4b6'
\set md5_zone   '88ffa0c9074abe154fea4a5ab40cd5c0'
\set md5_modif  '99507e992efb6a8d7e660263ffd19a66'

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

-- Les trois appels du front, tels que l'app les envoie.
create function essai.saisir(p_uid text, p_inv text, p_ligne text, p_q numeric, p_le timestamptz, p_uuid uuid default gen_random_uuid())
returns jsonb language sql as $f$
  select essai.sous(p_uid, format('select public.inventaire_saisir_stock(%L, %L, %L::numeric, %L::timestamptz, %L::uuid)',
    p_inv, p_ligne, p_q, p_le, p_uuid));
$f$;

create function essai.saisir_zone(p_uid text, p_inv text, p_ligne text, p_zone text, p_q numeric, p_le timestamptz, p_uuid uuid default gen_random_uuid())
returns jsonb language sql as $f$
  select essai.sous(p_uid, format('select public.inventaire_saisir_stock_zone(%L, %L, %L, %L::numeric, %L::timestamptz, %L::uuid)',
    p_inv, p_ligne, p_zone, p_q, p_le, p_uuid));
$f$;

create function essai.modifier(p_uid text, p_inv text, p_ligne text, p_op text, p_val jsonb, p_le timestamptz, p_uuid uuid default gen_random_uuid())
returns jsonb language sql as $f$
  select essai.sous(p_uid, format('select public.inventaire_modifier_ligne(%L, %L, %L, %L::jsonb, %L::timestamptz, %L::uuid)',
    p_inv, p_ligne, p_op, p_val, p_le, p_uuid));
$f$;

-- Lectures (superutilisateur).
create function essai.inv(p_inv text) returns jsonb language sql stable as $f$
  select to_jsonb(i) from public.inventaires i where i.id = p_inv;
$f$;

create function essai.ligne(p_inv text, p_ligne text) returns jsonb language sql stable as $f$
  select elem
    from public.inventaires i, jsonb_array_elements(i.lignes) as elem
   where i.id = p_inv and elem ->> 'id' = p_ligne
   limit 1;
$f$;

create function essai.md5f(p_sig text) returns text language sql stable as $f$
  select md5(replace(p.prosrc, E'\r', '')) from pg_proc p where p.oid = to_regprocedure(p_sig);
$f$;

create function essai.empreintes() returns text language sql stable as $f$
  select essai.md5f('public.inventaire_saisir_stock(text, text, numeric, timestamptz, uuid)')
      || ' ' || essai.md5f('public.inventaire_saisir_stock_zone(text, text, text, numeric, timestamptz, uuid)')
      || ' ' || essai.md5f('public.inventaire_modifier_ligne(text, text, text, jsonb, timestamptz, uuid)');
$f$;

create function essai.corps_de_la_prod() returns boolean language sql stable as $f$
  select essai.empreintes() = '9573a63565bd6153fb418bc91651b4b6 88ffa0c9074abe154fea4a5ab40cd5c0 99507e992efb6a8d7e660263ffd19a66';
$f$;

-- Droits et forme des trois fonctions, comme en prod : authenticated oui, anon
-- et public non, security invoker, search_path posé, propriétaire postgres,
-- retour jsonb.
create function essai.droits_ok() returns boolean language sql stable as $f$
  select count(*) = 3
     and bool_and(has_function_privilege('authenticated', p.oid, 'execute'))
     and bool_and(not has_function_privilege('anon', p.oid, 'execute'))
     and bool_and(p.proacl is not null and not exists (select 1 from aclexplode(p.proacl) as x where x.grantee = 0))
     and bool_and(not p.prosecdef)
     and bool_and(p.proconfig is not null and 'search_path=public, pg_temp' = any (p.proconfig))
     and bool_and(pg_get_userbyid(p.proowner) = 'postgres')
     and bool_and(p.prorettype = 'jsonb'::regtype)
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('inventaire_saisir_stock', 'inventaire_saisir_stock_zone', 'inventaire_modifier_ligne');
$f$;

-- Un corps touché (un commentaire en plus), pour éprouver les gardes d'état ;
-- la définition d'origine est gardée pour la remettre.
create function essai.toucher(p_sig text) returns void language plpgsql as $f$
declare
  v_def  text := pg_get_functiondef(to_regprocedure(p_sig));
  v_neuf text;
begin
  -- \r? : le corps porte des retours chariot quand le fichier de la migration
  -- sort d'un checkout Windows (fins de ligne CRLF).
  v_neuf := regexp_replace(v_def, E'(\r?\n)begin(\r?\n)', E'\\1begin\\2  -- corps touche par l''essai\\2');
  if v_neuf = v_def then
    raise exception 'essai : le corps de % n''a pas été touché', p_sig;
  end if;
  perform essai.noter('def_d_origine', v_def);
  execute v_neuf;
  perform essai.noter('md5_touche', essai.md5f(p_sig));
end $f$;

create function essai.remettre() returns void language plpgsql as $f$
begin
  execute essai.m('def_d_origine');
end $f$;

-- Instant de référence de tout l'essai, à la seconde (compteLe s'écrit à la
-- seconde). Tous les instants en dérivent : l'essai rend le même résultat à
-- toute heure.
select essai.noter('t0', date_trunc('second', now())::text) \g /dev/null
select essai.noter('cuisinier', :'cuisinier'), essai.noter('resp', :'resp'), essai.noter('etranger', :'etranger') \g /dev/null

create function essai.t0() returns timestamptz language sql stable as $f$
  select valeur::timestamptz from essai.memo where cle = 't0';
$f$;

-- Jour de Zurich d'un instant ; écriture d'un instant comme les fonctions.
create function essai.jour(p timestamptz) returns date language sql stable as $f$
  select (p at time zone 'Europe/Zurich')::date;
$f$;

create function essai.iso(p timestamptz) returns text language sql stable as $f$
  select to_char(p at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
$f$;

-- Une ligne d'inventaire comme en prod : écart et valeur cohérents avec la
-- quantité et le prix (p_reel nul = ligne non comptée ; p_unite nul = sans unité).
create function essai.l(p_id text, p_unite text, p_prix numeric, p_reel numeric, p_theo numeric default 0, p_plus jsonb default '{}'::jsonb)
returns jsonb language sql stable as $f$
  select jsonb_build_object('id', p_id, 'produit', 'Produit ' || p_id, 'categorie', 'Essai',
                            'prixUnit', p_prix, 'stockTheo', p_theo, 'precedent', 0)
      || case when p_unite is null then '{}'::jsonb else jsonb_build_object('unite', p_unite) end
      || case when p_reel is null
              then jsonb_build_object('stockReel', null, 'ecart', null, 'valeur', 0, 'ecartValeur', 0)
              else jsonb_build_object('stockReel', p_reel, 'ecart', round(p_reel - p_theo, 2),
                                      'valeur', round(p_reel * p_prix, 2),
                                      'ecartValeur', round((p_reel - p_theo) * p_prix, 2)) end
      || p_plus;
$f$;

-- Un inventaire posé sous le superutilisateur, avec son jour de création, sa
-- date et son heure de dernière écriture (p_maj, par défaut la création).
create function essai.creer_inv(p_id text, p_statut text, p_cree timestamptz, p_date date, p_lignes jsonb, p_maj timestamptz default null)
returns void language sql as $f$
  insert into public.inventaires (id, etablissement_id, "date", statut, valide_par, valeur_totale, lignes, created_at, updated_at, nom)
  values (p_id, 'etab-inv', p_date, p_statut, case when p_statut = 'validé' then 'Chef' end,
          (select coalesce(round(sum(case when jsonb_typeof(elem -> 'valeur') = 'number' then (elem ->> 'valeur')::numeric else 0 end), 2), 0)
             from jsonb_array_elements(p_lignes) as elem),
          p_lignes, p_cree, coalesce(p_maj, p_cree), 'Essai ' || p_id);
$f$;

-- Maisons et personnes. Les points sont allumés dans la maison de l'essai :
-- « aucun point versé » se lit sur un registre qui pourrait en recevoir.
insert into public.etablissements (id, nom, modules_actifs) values
  ('etab-inv',   'Maison inventaire', array['inventaire']),
  ('etab-autre', 'Maison autre',      array['inventaire']);
insert into public.profiles (id, email, prenom, role, etablissement_ids, actif) values
  (:'cuisinier', 'cuisinier@essai.invalid', 'Cuisinier', 'cuisinier',    array['etab-inv'],   true),
  (:'resp',      'resp@essai.invalid',      'Resp',      'resp_cuisine', array['etab-inv'],   true),
  (:'etranger',  'etranger@essai.invalid',  'Etranger',  'cuisinier',    array['etab-autre'], true);
insert into public.points_reglages (etablissement_id, actif) values ('etab-inv', true);

-- ----------------------------------------------------------------------------
-- Jeu commun : les appels du front en ligne, sur les fonctions d'avant
-- (p_neuf faux) comme sur celles de la migration (p_neuf vrai). Seule
-- différence attendue : la clé regles = 2, et la ligne rendue par une
-- modification appliquée.
-- ----------------------------------------------------------------------------
create function essai.jeu_commun(p_jeu text, p_neuf boolean) returns void language plpgsql as $f$
declare
  v_t   timestamptz := essai.t0();
  k_cui text := essai.m('cuisinier');
  k_etr text := essai.m('etranger');
  v_i   text := 'inv-' || p_jeu || '-cpt';
  v_reg jsonb := case when p_neuf then '{"regles": 2}'::jsonb else '{}'::jsonb end;
  v_r   jsonb;
  v_w   jsonb;
  v_u   uuid;
  v_u2  uuid;
begin
  perform essai.creer_inv(v_i, 'en cours', v_t, essai.jour(v_t), jsonb_build_array(
    essai.l('x', 'kg', 10, null),
    essai.l('y', 'kg', 4, null, 0, '{"zone": "A", "zones": ["A", "B"]}'::jsonb),
    essai.l('u', 'kg', 28.6, 0.25, 0, jsonb_build_object('compteLe', essai.iso(v_t - interval '1 hour'))),
    essai.l('s', 'kg', 2, 1, 0, jsonb_build_object('compteLe', essai.iso(v_t - interval '1 hour')))));

  -- Saisie d'une quantité.
  v_u := gen_random_uuid();
  v_r := essai.saisir(k_cui, v_i, 'x', 2.5, v_t, v_u);
  perform essai.verifier(p_jeu || ' : saisie appliquée, inventaire rendu, ligne et total recalculés, date gardée, journal appliqué',
    (v_r - 'inventaire') = ('{"status": "applied"}'::jsonb || v_reg)
    and v_r #>> '{inventaire,id}' = v_i
    and (essai.ligne(v_i, 'x') ->> 'stockReel')::numeric = 2.5
    and (essai.ligne(v_i, 'x') ->> 'valeur')::numeric = 25
    and (essai.ligne(v_i, 'x') ->> 'ecart')::numeric = 2.5
    and essai.ligne(v_i, 'x') ->> 'compteLe' = essai.iso(v_t)
    and (essai.inv(v_i) ->> 'valeur_totale')::numeric = 34.15
    and (essai.inv(v_i) ->> 'date')::date = essai.jour(v_t)
    and (select s.applique from public.inventaire_saisies_offline s where s.client_uuid = v_u),
    left(v_r::text, 300));

  v_r := essai.saisir(k_cui, v_i, 'x', 7, v_t, v_u);
  perform essai.verifier(p_jeu || ' : même saisie rejouée (même client_uuid) : duplicate, rien de changé',
    v_r = ('{"status": "duplicate"}'::jsonb || v_reg)
    and (essai.ligne(v_i, 'x') ->> 'stockReel')::numeric = 2.5, v_r::text);

  v_u2 := gen_random_uuid();
  v_r := essai.saisir(k_cui, v_i, 'x', 9, v_t - interval '1 hour', v_u2);
  perform essai.verifier(p_jeu || ' : saisie plus ancienne que celle en base : stale avec les deux heures, ligne gardée, journal non appliqué',
    ((v_r - 'compteLeEnBase') - 'compteLeSoumis') = ('{"status": "stale"}'::jsonb || v_reg)
    and v_r ? 'compteLeEnBase' and v_r ? 'compteLeSoumis'
    and (essai.ligne(v_i, 'x') ->> 'stockReel')::numeric = 2.5
    and (select not s.applique from public.inventaire_saisies_offline s where s.client_uuid = v_u2), v_r::text);

  v_u2 := gen_random_uuid();
  v_r := essai.saisir(k_cui, v_i, 'absente', 1, v_t, v_u2);
  perform essai.verifier(p_jeu || ' : ligne absente : not_applied, ligne_absente, journal non appliqué',
    v_r = ('{"status": "not_applied", "raison": "ligne_absente"}'::jsonb || v_reg)
    and (select not s.applique from public.inventaire_saisies_offline s where s.client_uuid = v_u2), v_r::text);

  v_u2 := gen_random_uuid();
  v_r := essai.saisir(k_cui, 'inv-inconnu', 'x', 1, v_t, v_u2);
  v_w := essai.saisir(k_etr, v_i, 'x', 1, v_t);
  perform essai.verifier(p_jeu || ' : inventaire inconnu, ou d''une autre maison : not_applied, inventaire_absent, rien au journal',
    v_r = ('{"status": "not_applied", "raison": "inventaire_absent"}'::jsonb || v_reg)
    and v_w = v_r
    and not exists (select 1 from public.inventaire_saisies_offline s where s.client_uuid = v_u2)
    and (essai.ligne(v_i, 'x') ->> 'stockReel')::numeric = 2.5, v_r::text || ' / ' || v_w::text);

  -- Saisie par zone.
  v_r := essai.saisir_zone(k_cui, v_i, 'y', 'A', 1.5, v_t);
  v_w := essai.saisir_zone(k_cui, v_i, 'y', 'B', 0.5, v_t);
  perform essai.verifier(p_jeu || ' : saisie par zone : appliquée, quantité et heure par zone, total de la ligne et de l''inventaire',
    (v_r - 'inventaire') = ('{"status": "applied"}'::jsonb || v_reg)
    and (v_w - 'inventaire') = ('{"status": "applied"}'::jsonb || v_reg)
    and (essai.ligne(v_i, 'y') #>> '{parZone,A,q}')::numeric = 1.5
    and essai.ligne(v_i, 'y') #>> '{parZone,A,le}' = essai.iso(v_t)
    and (essai.ligne(v_i, 'y') #>> '{parZone,B,q}')::numeric = 0.5
    and (essai.ligne(v_i, 'y') ->> 'stockReel')::numeric = 2
    and (essai.ligne(v_i, 'y') ->> 'valeur')::numeric = 8
    and (essai.inv(v_i) ->> 'valeur_totale')::numeric = 42.15, left(v_w::text, 300));

  -- Modifications d'une ligne.
  v_u := gen_random_uuid();
  v_r := essai.modifier(k_cui, v_i, 'n', 'ajout',
    '{"produit": "Nouveau", "categorie": "Essai", "unite": "kg", "prixUnit": 3, "stockReel": null}'::jsonb, v_t, v_u);
  perform essai.verifier(p_jeu || ' : ajout d''une ligne : appliqué, ligne écrite, journal appliqué',
    (v_r - 'ligne') = ('{"status": "applied"}'::jsonb || v_reg)
    and (v_r ? 'ligne') = p_neuf
    and (not p_neuf or v_r -> 'ligne' = essai.ligne(v_i, 'n'))
    and essai.ligne(v_i, 'n') ->> 'produit' = 'Nouveau'
    and (select m.applique from public.inventaire_modifs_offline m where m.client_uuid = v_u), v_r::text);

  v_r := essai.modifier(k_cui, v_i, 'n', 'ajout', '{"produit": "Encore"}'::jsonb, v_t);
  v_w := essai.modifier(k_cui, v_i, 'n', 'ajout', '{"produit": "Rejoue"}'::jsonb, v_t, v_u);
  perform essai.verifier(p_jeu || ' : ajout d''une ligne déjà là : applied et deja_presente ; même client_uuid rejoué : duplicate',
    v_r = ('{"status": "applied", "raison": "deja_presente"}'::jsonb || v_reg)
    and v_w = ('{"status": "duplicate"}'::jsonb || v_reg)
    and essai.ligne(v_i, 'n') ->> 'produit' = 'Nouveau', v_r::text || ' / ' || v_w::text);

  v_r := essai.modifier(k_cui, v_i, 'absente', 'maj', '{"produit": "X"}'::jsonb, v_t);
  v_w := essai.modifier(k_cui, 'inv-inconnu', 'x', 'maj', '{"produit": "X"}'::jsonb, v_t);
  perform essai.verifier(p_jeu || ' : modification d''une ligne absente, ou d''un inventaire inconnu : not_applied et sa raison',
    v_r = ('{"status": "not_applied", "raison": "ligne_absente"}'::jsonb || v_reg)
    and v_w = ('{"status": "not_applied", "raison": "inventaire_absent"}'::jsonb || v_reg), v_r::text || ' / ' || v_w::text);

  v_r := essai.modifier(k_cui, v_i, 'n', 'maj', '{"produit": "Renomme", "categorie": "Autre"}'::jsonb, v_t);
  perform essai.verifier(p_jeu || ' : maj du nom et de la catégorie : appliquée',
    (v_r - 'ligne') = ('{"status": "applied"}'::jsonb || v_reg)
    and essai.ligne(v_i, 'n') ->> 'produit' = 'Renomme'
    and essai.ligne(v_i, 'n') ->> 'categorie' = 'Autre', v_r::text);

  v_r := essai.modifier(k_cui, v_i, 's', 'annuler_saisie', '{}'::jsonb, v_t - interval '2 hours');
  v_w := essai.modifier(k_cui, v_i, 's', 'annuler_saisie', '{}'::jsonb, v_t);
  perform essai.verifier(p_jeu || ' : annuler une saisie : stale si plus ancienne que le comptage, sinon appliquée et quantité vidée',
    v_r = ('{"status": "stale"}'::jsonb || v_reg)
    and (v_w - 'ligne') = ('{"status": "applied"}'::jsonb || v_reg)
    and jsonb_typeof(essai.ligne(v_i, 's') -> 'stockReel') = 'null'
    and (essai.ligne(v_i, 's') ->> 'valeur')::numeric = 0, v_r::text || ' / ' || v_w::text);

  v_r := essai.modifier(k_cui, v_i, 's', 'suppression', '{}'::jsonb, v_t);
  perform essai.verifier(p_jeu || ' : suppression d''une ligne : appliquée, ligne retirée, total recalculé',
    v_r = ('{"status": "applied"}'::jsonb || v_reg)
    and essai.ligne(v_i, 's') is null
    and (essai.inv(v_i) ->> 'valeur_totale')::numeric = 40.15, v_r::text);

  -- Arguments invalides : toujours une exception, comme avant.
  v_r := essai.saisir(k_cui, v_i, 'x', 1, v_t, null);
  v_w := essai.saisir(k_cui, v_i, 'x', -1, v_t);
  perform essai.verifier(p_jeu || ' : arguments invalides : exception gardée (client_uuid absent, quantité négative)',
    v_r ->> 'message' = 'client_uuid et compte_le sont requis'
    and v_w ->> 'message' = 'Quantité invalide : -1', v_r::text || ' / ' || v_w::text);

  v_r := essai.saisir_zone(k_cui, v_i, 'y', '  ', 1, v_t);
  v_w := essai.modifier(k_cui, v_i, 'x', 'renommer', '{}'::jsonb, v_t);
  perform essai.verifier(p_jeu || ' : arguments invalides : exception gardée (zone vide, opération inconnue)',
    v_r ->> 'message' = 'Zone requise'
    and v_w ->> 'message' = 'Opération inconnue : renommer', v_r::text || ' / ' || v_w::text);
end $f$;

-- ----------------------------------------------------------------------------
-- Jeu des défauts : ce que les fonctions d'avant laissent passer (A6, A1, A2).
-- Témoin : les mêmes cas du contrat échoueraient sur elles.
-- ----------------------------------------------------------------------------
create function essai.jeu_defauts(p_jeu text) returns void language plpgsql as $f$
declare
  v_t   timestamptz := essai.t0();
  k_cui text := essai.m('cuisinier');
  v_iv  text := 'inv-' || p_jeu || '-val';
  v_i30 text := 'inv-' || p_jeu || '-d30';
  v_ic  text := 'inv-' || p_jeu || '-conv';
  v_j30 date := essai.jour(essai.t0() - interval '30 days');
  v_r   jsonb;
  v_w   jsonb;
  v_a   jsonb;
begin
  perform essai.creer_inv(v_iv, 'validé', v_t - interval '3 days', essai.jour(v_t - interval '3 days'), jsonb_build_array(
    essai.l('x', 'kg', 10, 1, 0, jsonb_build_object('compteLe', essai.iso(v_t - interval '3 days'))),
    essai.l('y', 'kg', 4, 2, 0, jsonb_build_object('zone', 'A', 'zones', jsonb_build_array('A', 'B'),
      'compteLe', essai.iso(v_t - interval '3 days'),
      'parZone', jsonb_build_object('A', jsonb_build_object('q', 2, 'le', essai.iso(v_t - interval '3 days')))))),
    v_t - interval '2 days');
  v_a := essai.inv(v_iv);
  v_r := essai.saisir(k_cui, v_iv, 'x', 9, v_t);
  v_w := essai.saisir_zone(k_cui, v_iv, 'y', 'B', 3, v_t);
  perform essai.verifier(p_jeu || ' : défaut A6 d''avant : une quantité entre dans un inventaire validé (saisie et saisie par zone)',
    v_r ->> 'status' = 'applied' and v_w ->> 'status' = 'applied'
    and (essai.ligne(v_iv, 'x') ->> 'stockReel')::numeric = 9
    and (essai.ligne(v_iv, 'y') #>> '{parZone,B,q}')::numeric = 3
    and essai.inv(v_iv) is distinct from v_a
    and essai.inv(v_iv) ->> 'statut' = 'validé', left(v_r::text, 200));

  v_r := essai.modifier(k_cui, v_iv, 'x', 'maj', '{"unite": "g"}'::jsonb, v_t);
  perform essai.verifier(p_jeu || ' : modifier une ligne d''un inventaire validé : not_applied, inventaire_valide (déjà le cas avant)',
    v_r = '{"status": "not_applied", "raison": "inventaire_valide"}'::jsonb, v_r::text);

  perform essai.creer_inv(v_i30, 'en cours', v_t - interval '30 days', v_j30, jsonb_build_array(essai.l('a', 'kg', 10, null)));
  v_r := essai.saisir(k_cui, v_i30, 'a', 2, v_t);
  perform essai.verifier(p_jeu || ' : défaut A1 d''avant : la première saisie ne pose pas la date (inventaire créé il y a 30 jours)',
    (v_r - 'inventaire') = '{"status": "applied"}'::jsonb
    and (essai.inv(v_i30) ->> 'date')::date = v_j30, left(v_r::text, 200));

  perform essai.creer_inv(v_ic, 'en cours', v_t, essai.jour(v_t), jsonb_build_array(essai.l('fra', 'kg', 28.6, 0.25)));
  v_r := essai.modifier(k_cui, v_ic, 'fra', 'maj', '{"unite": "g"}'::jsonb, v_t);
  perform essai.verifier(p_jeu || ' : défaut A2 d''avant : { unite } seul change le nom de l''unité sans rien convertir (0,25 g à 28,60)',
    v_r = '{"status": "applied"}'::jsonb
    and essai.ligne(v_ic, 'fra') ->> 'unite' = 'g'
    and (essai.ligne(v_ic, 'fra') ->> 'stockReel')::numeric = 0.25
    and (essai.ligne(v_ic, 'fra') ->> 'prixUnit')::numeric = 28.6, essai.ligne(v_ic, 'fra')::text);
end $f$;

-- ----------------------------------------------------------------------------
-- Jeu du contrat : chaque ligne du contrat d'arrivée (A6, A1, A2) et les cas
-- chiffrés du brief, sur les fonctions de la migration.
-- ----------------------------------------------------------------------------
create function essai.jeu_contrat(p_jeu text) returns void language plpgsql as $f$
declare
  v_t     timestamptz := essai.t0();
  k_cui   text := essai.m('cuisinier');
  k_resp  text := essai.m('resp');
  k_etr   text := essai.m('etranger');
  v_iv    text := 'inv-' || p_jeu || '-val';
  v_ic    text := 'inv-' || p_jeu || '-conv';
  v_id    text;
  v_j     date := essai.jour(essai.t0());
  v_j2    date := essai.jour(essai.t0() - interval '2 days');
  v_j30   date := essai.jour(essai.t0() - interval '30 days');
  v_2330  timestamptz := (date_trunc('day', essai.t0() at time zone 'UTC') at time zone 'UTC') - interval '30 minutes';
  k_refus constant jsonb := '{"status": "not_applied", "raison": "inventaire_valide", "regles": 2}';
  v_r     jsonb;
  v_w     jsonb;
  v_a     jsonb;
  v_l     jsonb;
  v_u     uuid;
  v_u2    uuid;
  v_n     bigint;
  v_tot   numeric;
begin
  -- ------------------------------------------------------------------ A6 --
  perform essai.creer_inv(v_iv, 'validé', v_t - interval '3 days', essai.jour(v_t - interval '3 days'), jsonb_build_array(
    essai.l('x', 'kg', 10, 1, 0, jsonb_build_object('compteLe', essai.iso(v_t - interval '3 days'))),
    essai.l('y', 'kg', 4, 2, 0, jsonb_build_object('zone', 'A', 'zones', jsonb_build_array('A', 'B'),
      'compteLe', essai.iso(v_t - interval '3 days'),
      'parZone', jsonb_build_object('A', jsonb_build_object('q', 2, 'le', essai.iso(v_t - interval '3 days')))))),
    v_t - interval '2 days');
  v_a := essai.inv(v_iv);
  select count(*) into v_n from public.points_mouvements;

  v_u := gen_random_uuid();
  v_r := essai.saisir(k_cui, v_iv, 'x', 9, v_t, v_u);
  perform essai.verifier(p_jeu || ' : A6 saisie dans un inventaire validé : not_applied, inventaire_valide, sans exception',
    v_r = k_refus, v_r::text);
  perform essai.verifier(p_jeu || ' : A6 saisie refusée : la ligne de la table est identique (lignes, valeur_totale, date, updated_at)',
    essai.inv(v_iv) = v_a
    and (essai.inv(v_iv) ->> 'updated_at')::timestamptz = v_t - interval '2 days'
    and (essai.ligne(v_iv, 'x') ->> 'stockReel')::numeric = 1, essai.inv(v_iv) ->> 'updated_at');
  perform essai.verifier(p_jeu || ' : A6 saisie refusée : gardée au journal, non appliquée ; aucun point versé',
    (select not s.applique and s.stock_reel = 9 and s.user_id = k_cui
       from public.inventaire_saisies_offline s where s.client_uuid = v_u)
    and (select count(*) from public.points_mouvements) = v_n);

  v_u2 := gen_random_uuid();
  v_r := essai.saisir_zone(k_cui, v_iv, 'y', 'B', 3, v_t, v_u2);
  perform essai.verifier(p_jeu || ' : A6 saisie par zone dans un inventaire validé : not_applied, inventaire_valide, ligne identique, journal non appliqué',
    v_r = k_refus
    and essai.inv(v_iv) = v_a
    and (select not s.applique and s.zone = 'B' from public.inventaire_saisies_offline s where s.client_uuid = v_u2)
    and (select count(*) from public.points_mouvements) = v_n, v_r::text);

  v_r := essai.saisir(k_cui, v_iv, 'x', 9, v_t, v_u);
  v_w := essai.saisir(k_cui, v_iv, 'absente', 1, v_t);
  perform essai.verifier(p_jeu || ' : A6 saisie refusée rejouée (même client_uuid) : duplicate ; ligne absente d''un inventaire validé : inventaire_valide',
    v_r = '{"status": "duplicate", "regles": 2}'::jsonb
    and v_w = k_refus
    and essai.inv(v_iv) = v_a, v_r::text || ' / ' || v_w::text);

  v_u2 := gen_random_uuid();
  v_r := essai.saisir(k_etr, v_iv, 'x', 1, v_t, v_u2);
  perform essai.verifier(p_jeu || ' : A6 inventaire validé d''une autre maison : inventaire_absent, rien au journal',
    v_r = '{"status": "not_applied", "raison": "inventaire_absent", "regles": 2}'::jsonb
    and not exists (select 1 from public.inventaire_saisies_offline s where s.client_uuid = v_u2), v_r::text);

  v_u2 := gen_random_uuid();
  v_r := essai.modifier(k_cui, v_iv, 'x', 'maj', '{"unite": "g"}'::jsonb, v_t, v_u2);
  perform essai.verifier(p_jeu || ' : A6 modifier une ligne d''un inventaire validé : not_applied, inventaire_valide, rien d''écrit',
    v_r = k_refus
    and essai.inv(v_iv) = v_a
    and not exists (select 1 from public.inventaire_modifs_offline m where m.client_uuid = v_u2), v_r::text);

  -- ------------------------------------------------------------------ A1 --
  v_id := 'inv-' || p_jeu || '-d30';
  perform essai.creer_inv(v_id, 'en cours', v_t - interval '30 days', v_j30, jsonb_build_array(
    essai.l('a', 'kg', 10, null), essai.l('b', 'kg', 5, null)));
  v_r := essai.saisir(k_cui, v_id, 'absente', 1, v_t - interval '2 days');
  perform essai.verifier(p_jeu || ' : A1 saisie refusée (ligne absente) dans un inventaire vide : la date ne bouge pas',
    v_r = '{"status": "not_applied", "raison": "ligne_absente", "regles": 2}'::jsonb
    and (essai.inv(v_id) ->> 'date')::date = v_j30, v_r::text);

  v_r := essai.saisir(k_cui, v_id, 'a', 2, v_t - interval '2 days');
  perform essai.verifier(p_jeu || ' : A1 inventaire créé il y a 30 jours, vide : la première saisie pose la date au jour du comptage et rend datePosee',
    ((v_r - 'inventaire') - 'datePosee') = '{"status": "applied", "regles": 2}'::jsonb
    and v_r ->> 'datePosee' = to_char(v_j2, 'YYYY-MM-DD')
    and v_r #>> '{inventaire,date}' = to_char(v_j2, 'YYYY-MM-DD')
    and (essai.inv(v_id) ->> 'date')::date = v_j2
    and v_j2 <> v_j30
    and (essai.ligne(v_id, 'a') ->> 'stockReel')::numeric = 2, left(v_r::text, 200));

  v_r := essai.saisir(k_resp, v_id, 'b', 3, v_t);
  perform essai.verifier(p_jeu || ' : A1 la saisie suivante, comptée un autre jour, ne change plus la date et ne rend pas datePosee',
    (v_r - 'inventaire') = '{"status": "applied", "regles": 2}'::jsonb
    and (essai.inv(v_id) ->> 'date')::date = v_j2
    and v_j <> v_j2, left(v_r::text, 200));

  v_r := essai.modifier(k_cui, v_id, 'a', 'annuler_saisie', '{}'::jsonb, v_t);
  v_w := essai.modifier(k_cui, v_id, 'b', 'annuler_saisie', '{}'::jsonb, v_t);
  v_a := essai.saisir(k_cui, v_id, 'a', 4, v_t);
  perform essai.verifier(p_jeu || ' : A1 toutes les saisies annulées, puis une saisie : c''est de nouveau la première, la date est posée',
    v_r ->> 'status' = 'applied' and v_w ->> 'status' = 'applied'
    and v_a ->> 'datePosee' = to_char(v_j, 'YYYY-MM-DD')
    and (essai.inv(v_id) ->> 'date')::date = v_j, left(v_a::text, 200));

  v_id := 'inv-' || p_jeu || '-jour';
  perform essai.creer_inv(v_id, 'en cours', date_trunc('day', v_t at time zone 'Europe/Zurich') at time zone 'Europe/Zurich',
    v_j - 1, jsonb_build_array(essai.l('a', 'kg', 10, null)));
  v_r := essai.saisir(k_cui, v_id, 'a', 2, v_t);
  perform essai.verifier(p_jeu || ' : A1 inventaire créé le jour même avec la date d''hier : la date reste',
    (v_r - 'inventaire') = '{"status": "applied", "regles": 2}'::jsonb
    and (essai.inv(v_id) ->> 'date')::date = v_j - 1, left(v_r::text, 200));

  v_id := 'inv-' || p_jeu || '-2330';
  perform essai.creer_inv(v_id, 'en cours', v_t - interval '30 days', v_j30, jsonb_build_array(essai.l('a', 'kg', 10, null)));
  v_r := essai.saisir(k_cui, v_id, 'a', 2, v_2330);
  perform essai.verifier(p_jeu || ' : A1 comptage à 23 h 30 UTC : le jour retenu est le lendemain, celui de Zurich',
    v_r ->> 'status' = 'applied'
    and to_char(v_2330 at time zone 'UTC', 'HH24:MI') = '23:30'
    and v_r ->> 'datePosee' = to_char((v_2330 at time zone 'UTC')::date + 1, 'YYYY-MM-DD')
    and (essai.inv(v_id) ->> 'date')::date = (v_2330 at time zone 'UTC')::date + 1,
    'comptage ' || essai.iso(v_2330) || ', date posée ' || coalesce(v_r ->> 'datePosee', 'aucune'));

  v_id := 'inv-' || p_jeu || '-futur';
  perform essai.creer_inv(v_id, 'en cours', v_t - interval '30 days', v_j30, jsonb_build_array(
    essai.l('a', 'kg', 10, null), essai.l('b', 'kg', 5, null)));
  v_r := essai.saisir(k_cui, v_id, 'a', 2, v_t + interval '3 days');
  v_w := essai.saisir(k_cui, v_id, 'b', 2, v_t);
  -- La saisie par zone porte sa propre copie des gardes de date : même horloge
  -- en avance, sur un inventaire à elle.
  perform essai.creer_inv(v_id || 'z', 'en cours', v_t - interval '30 days', v_j30, jsonb_build_array(
    essai.l('c', 'kg', 4, null, 0, '{"zone": "A", "zones": ["A", "B"]}'::jsonb)));
  v_a := essai.saisir_zone(k_cui, v_id || 'z', 'c', 'A', 2, v_t + interval '3 days');
  perform essai.verifier(p_jeu || ' : A1 horloge de l''appareil en avance de trois jours : la saisie passe sans poser la date, par zone aussi ; la suivante ne la pose plus',
    (v_r - 'inventaire') = '{"status": "applied", "regles": 2}'::jsonb
    and (v_w - 'inventaire') = '{"status": "applied", "regles": 2}'::jsonb
    and (essai.inv(v_id) ->> 'date')::date = v_j30
    and (v_a - 'inventaire') = '{"status": "applied", "regles": 2}'::jsonb
    and (essai.inv(v_id || 'z') ->> 'date')::date = v_j30, left(v_r::text, 100) || ' / ' || left(v_a::text, 100));

  v_id := 'inv-' || p_jeu || '-passe';
  perform essai.creer_inv(v_id, 'en cours', v_t - interval '2 days', v_j2, jsonb_build_array(essai.l('a', 'kg', 10, null)));
  v_r := essai.saisir(k_cui, v_id, 'a', 2, v_t - interval '5 days');
  perform essai.creer_inv(v_id || 'z', 'en cours', v_t - interval '2 days', v_j2, jsonb_build_array(
    essai.l('c', 'kg', 4, null, 0, '{"zone": "A", "zones": ["A", "B"]}'::jsonb)));
  v_a := essai.saisir_zone(k_cui, v_id || 'z', 'c', 'A', 2, v_t - interval '5 days');
  perform essai.verifier(p_jeu || ' : A1 comptage daté d''avant la création (horloge en retard) : la date reste, par zone aussi',
    (v_r - 'inventaire') = '{"status": "applied", "regles": 2}'::jsonb
    and (essai.inv(v_id) ->> 'date')::date = v_j2
    and (v_a - 'inventaire') = '{"status": "applied", "regles": 2}'::jsonb
    and (essai.inv(v_id || 'z') ->> 'date')::date = v_j2, left(v_r::text, 100) || ' / ' || left(v_a::text, 100));

  v_id := 'inv-' || p_jeu || '-zone';
  perform essai.creer_inv(v_id, 'en cours', v_t - interval '30 days', v_j30, jsonb_build_array(
    essai.l('c', 'kg', 4, null, 0, '{"zone": "A", "zones": ["A", "B"]}'::jsonb)));
  -- Comptée la veille à 23 h 30 UTC, comme la saisie simple plus haut : la saisie
  -- par zone porte sa propre copie de la règle du jour, elle se prouve à part.
  -- La zone suivante est comptée un autre jour que la date posée : sans cela,
  -- « ne la change plus » ne prouverait rien.
  v_r := essai.saisir_zone(k_cui, v_id, 'c', 'A', 4, v_2330 - interval '24 hours');
  v_w := essai.saisir_zone(k_cui, v_id, 'c', 'B', 1, v_t);
  perform essai.verifier(p_jeu || ' : A1 première saisie par zone, comptée à 23 h 30 UTC : pose la date au jour de Zurich et rend datePosee ; la zone suivante, comptée un autre jour, ne la change plus',
    ((v_r - 'inventaire') - 'datePosee') = '{"status": "applied", "regles": 2}'::jsonb
    and to_char((v_2330 - interval '24 hours') at time zone 'UTC', 'HH24:MI') = '23:30'
    and v_r ->> 'datePosee' = to_char((v_2330 at time zone 'UTC')::date, 'YYYY-MM-DD')
    and v_r #>> '{inventaire,date}' = to_char((v_2330 at time zone 'UTC')::date, 'YYYY-MM-DD')
    and (v_w - 'inventaire') = '{"status": "applied", "regles": 2}'::jsonb
    and (essai.inv(v_id) ->> 'date')::date = (v_2330 at time zone 'UTC')::date
    and v_j <> (v_2330 at time zone 'UTC')::date
    and (essai.ligne(v_id, 'c') ->> 'stockReel')::numeric = 5,
    'comptage ' || essai.iso(v_2330 - interval '24 hours') || ', date posée ' || coalesce(v_r ->> 'datePosee', 'aucune')
      || ', zone suivante ' || left((v_w - 'inventaire')::text, 80));

  v_id := 'inv-' || p_jeu || '-deja';
  perform essai.creer_inv(v_id, 'en cours', v_t - interval '30 days', v_j30, jsonb_build_array(
    essai.l('a', 'kg', 10, 1, 0, jsonb_build_object('compteLe', essai.iso(v_t - interval '30 days'))),
    essai.l('b', 'kg', 5, null)));
  v_r := essai.saisir(k_cui, v_id, 'b', 2, v_t);
  perform essai.verifier(p_jeu || ' : A1 inventaire qui porte déjà une ligne comptée : la date reste',
    (v_r - 'inventaire') = '{"status": "applied", "regles": 2}'::jsonb
    and (essai.inv(v_id) ->> 'date')::date = v_j30, left(v_r::text, 200));

  v_id := 'inv-' || p_jeu || '-egal';
  perform essai.creer_inv(v_id, 'en cours', v_t - interval '30 days', v_j, jsonb_build_array(essai.l('a', 'kg', 10, null)));
  v_r := essai.saisir(k_cui, v_id, 'a', 2, v_t);
  perform essai.verifier(p_jeu || ' : A1 date déjà au jour du comptage : rien à poser, pas de datePosee',
    (v_r - 'inventaire') = '{"status": "applied", "regles": 2}'::jsonb
    and (essai.inv(v_id) ->> 'date')::date = v_j, left(v_r::text, 200));

  v_id := 'inv-' || p_jeu || '-perime';
  perform essai.creer_inv(v_id, 'en cours', v_t - interval '30 days', v_j30, jsonb_build_array(
    essai.l('a', 'kg', 10, null, 0, jsonb_build_object('compteLe', essai.iso(v_t)))));
  v_r := essai.saisir(k_cui, v_id, 'a', 2, v_t - interval '2 days');
  perform essai.verifier(p_jeu || ' : A1 première saisie périmée (stale) : la date ne bouge pas',
    v_r ->> 'status' = 'stale' and (v_r ->> 'regles')::int = 2
    and (essai.inv(v_id) ->> 'date')::date = v_j30, v_r::text);

  -- ------------------------------------------------------------------ A2 --
  perform essai.creer_inv(v_ic, 'en cours', v_t, v_j, jsonb_build_array(
    essai.l('fra', 'kg', 28.6, 0.25, 0, jsonb_build_object('precedent', 0.4, 'zone', 'Chambre froide',
      'compteLe', essai.iso(v_t - interval '1 hour'))),
    essai.l('pdt', 'kg', 1.48, 0.5),
    essai.l('sel', 'kg', 2.4, 3, 1),
    essai.l('bro', 'kg', 4.9, 2),
    essai.l('oeu', 'kg', 6, 3),
    essai.l('car', 'kg', 1.9, 4, 5),
    essai.l('zon', 'kg', 10, 2.25, 2, jsonb_build_object('precedent', 3, 'zone', 'A', 'zones', jsonb_build_array('A', 'B'),
      'parZone', jsonb_build_object(
        'A', jsonb_build_object('q', 1.5, 'le', essai.iso(v_t - interval '2 hours')),
        'B', jsonb_build_object('q', 0.75, 'le', essai.iso(v_t - interval '1 hour'))),
      'precedentParZone', jsonb_build_object('A', 2, 'B', 1),
      'compteLe', essai.iso(v_t - interval '1 hour'))),
    essai.l('lai', 'L', 1.6, 1.5),
    essai.l('pce', 'pce', 0.3, 12),
    essai.l('vid', 'kg', 12.5, null, 4),
    essai.l('btl', 'btl', 18, 6),
    essai.l('far', 'kg', 1.1, 5),
    essai.l('sans', null, 5, 2),
    essai.l('fin', 'kg', 1.23456789, 0.333),
    essai.l('mono', 'kg', 8, 0.25, 0, jsonb_build_object('zone', 'A', 'compteLe', essai.iso(v_t - interval '1 hour')))));

  -- Framboise : même famille, { unite } seul, aller puis retour.
  v_tot := (essai.inv(v_ic) ->> 'valeur_totale')::numeric;
  v_r := essai.modifier(k_cui, v_ic, 'fra', 'maj', '{"unite": "g"}'::jsonb, v_t);
  v_l := essai.ligne(v_ic, 'fra');
  perform essai.verifier(p_jeu || ' : A2 Framboise, { unite: g } seul : 0,25 kg à 28,60 = 7,15 devient 250 g à 0,0286 = 7,15',
    (v_r - 'ligne') = '{"status": "applied", "regles": 2}'::jsonb
    and v_r -> 'ligne' = v_l
    and v_l ->> 'unite' = 'g' and v_l ->> 'stockReel' = '250' and v_l ->> 'prixUnit' = '0.0286'
    and (v_l ->> 'valeur')::numeric = 7.15 and (v_l ->> 'precedent')::numeric = 400
    and (v_l ->> 'ecart')::numeric = 250 and (v_l ->> 'ecartValeur')::numeric = 7.15
    and v_l ->> 'zone' = 'Chambre froide' and v_l ->> 'compteLe' = essai.iso(v_t - interval '1 hour')
    and (essai.inv(v_ic) ->> 'valeur_totale')::numeric = v_tot, v_l::text);

  v_r := essai.modifier(k_cui, v_ic, 'fra', 'maj', '{"unite": "kg"}'::jsonb, v_t);
  v_l := essai.ligne(v_ic, 'fra');
  perform essai.verifier(p_jeu || ' : A2 Framboise, retour { unite: kg } : 0,25 kg à 28,60 = 7,15, au chiffre près',
    v_r ->> 'status' = 'applied'
    and v_l ->> 'unite' = 'kg' and v_l ->> 'stockReel' = '0.25' and v_l ->> 'prixUnit' = '28.6'
    and (v_l ->> 'valeur')::numeric = 7.15 and (v_l ->> 'precedent')::numeric = 0.4
    and (essai.inv(v_ic) ->> 'valeur_totale')::numeric = v_tot, v_l::text);

  -- Pomme de terre : le cas qui casse avec un prix à 4 décimales.
  v_r := essai.modifier(k_cui, v_ic, 'pdt', 'maj', '{"unite": "g"}'::jsonb, v_t);
  v_l := essai.ligne(v_ic, 'pdt');
  perform essai.verifier(p_jeu || ' : A2 Pomme de terre : 0,5 kg à 1,48 = 0,74 devient 500 g à 0,00148 = 0,74',
    v_r ->> 'status' = 'applied'
    and v_l ->> 'unite' = 'g' and v_l ->> 'stockReel' = '500' and v_l ->> 'prixUnit' = '0.00148'
    and (v_l ->> 'valeur')::numeric = 0.74
    and (essai.inv(v_ic) ->> 'valeur_totale')::numeric = v_tot, v_l::text);
  perform essai.verifier(p_jeu || ' : A2 témoin : un prix arrondi à 4 décimales donnerait 0,75 (le cas échoue avec cet arrondi)',
    round(500 * round(1.48 * 0.001, 4), 2) = 0.75
    and round(500 * (v_l ->> 'prixUnit')::numeric, 2) = 0.74
    and round((v_l ->> 'prixUnit')::numeric, 4) <> (v_l ->> 'prixUnit')::numeric, v_l ->> 'prixUnit');

  v_r := essai.saisir(k_cui, v_ic, 'pdt', 600, v_t);
  perform essai.verifier(p_jeu || ' : A2 une saisie sur la ligne convertie compte avec le prix fin : 600 g à 0,00148 = 0,89',
    (v_r - 'inventaire') = '{"status": "applied", "regles": 2}'::jsonb
    and (essai.ligne(v_ic, 'pdt') ->> 'valeur')::numeric = 0.89, essai.ligne(v_ic, 'pdt')::text);

  -- Prix à 8 décimales : gardé entier (bien plus de 6 décimales), aller et retour.
  v_tot := (essai.inv(v_ic) ->> 'valeur_totale')::numeric;
  v_r := essai.modifier(k_cui, v_ic, 'fin', 'maj', '{"unite": "g"}'::jsonb, v_t);
  v_l := essai.ligne(v_ic, 'fin');
  v_w := essai.modifier(k_cui, v_ic, 'fin', 'maj', '{"unite": "kg"}'::jsonb, v_t);
  perform essai.verifier(p_jeu || ' : A2 prix à 8 décimales : 0,333 kg à 1,23456789 devient 333 g à 0,00123456789, valeur 0,41, puis retour exact',
    v_r ->> 'status' = 'applied' and v_w ->> 'status' = 'applied'
    and v_l ->> 'stockReel' = '333' and v_l ->> 'prixUnit' = '0.00123456789' and (v_l ->> 'valeur')::numeric = 0.41
    and essai.ligne(v_ic, 'fin') ->> 'stockReel' = '0.333'
    and essai.ligne(v_ic, 'fin') ->> 'prixUnit' = '1.23456789'
    and (essai.ligne(v_ic, 'fin') ->> 'valeur')::numeric = 0.41
    and (essai.inv(v_ic) ->> 'valeur_totale')::numeric = v_tot, v_l::text);

  -- Autre famille, sans prix : prix vidé, quantité gardée.
  v_tot := (essai.inv(v_ic) ->> 'valeur_totale')::numeric;
  v_r := essai.modifier(k_cui, v_ic, 'sel', 'maj', '{"unite": "pcs"}'::jsonb, v_t);
  v_l := essai.ligne(v_ic, 'sel');
  perform essai.verifier(p_jeu || ' : A2 kg vers pcs sans prix : prix 0, quantité gardée, valeur 0, total diminué d''autant',
    v_r ->> 'status' = 'applied'
    and v_l ->> 'unite' = 'pcs' and (v_l ->> 'prixUnit')::numeric = 0 and (v_l ->> 'stockReel')::numeric = 3
    and (v_l ->> 'stockTheo')::numeric = 1 and (v_l ->> 'ecart')::numeric = 2
    and (v_l ->> 'valeur')::numeric = 0 and (v_l ->> 'ecartValeur')::numeric = 0
    and (essai.inv(v_ic) ->> 'valeur_totale')::numeric = v_tot - 7.2, v_l::text);

  -- Même famille, avec prix : quantités converties, prix tel que donné.
  v_r := essai.modifier(k_cui, v_ic, 'bro', 'maj', '{"unite": "g", "prixUnit": 0.005}'::jsonb, v_t);
  v_l := essai.ligne(v_ic, 'bro');
  perform essai.verifier(p_jeu || ' : A2 unite et prixUnit, même famille : quantité convertie (2 kg = 2000 g), prix tel que donné (0,005)',
    v_r ->> 'status' = 'applied'
    and v_l ->> 'unite' = 'g' and (v_l ->> 'stockReel')::numeric = 2000 and (v_l ->> 'prixUnit')::numeric = 0.005
    and (v_l ->> 'valeur')::numeric = 10, v_l::text);

  -- Autre famille, avec prix : prix tel que donné, quantité gardée.
  v_r := essai.modifier(k_cui, v_ic, 'oeu', 'maj', '{"unite": "pcs", "prixUnit": 0.45}'::jsonb, v_t);
  v_l := essai.ligne(v_ic, 'oeu');
  perform essai.verifier(p_jeu || ' : A2 unite et prixUnit, autre famille : prix tel que donné (0,45), quantité gardée (3)',
    v_r ->> 'status' = 'applied'
    and v_l ->> 'unite' = 'pcs' and (v_l ->> 'stockReel')::numeric = 3 and (v_l ->> 'prixUnit')::numeric = 0.45
    and (v_l ->> 'valeur')::numeric = 1.35, v_l::text);

  -- Unité égale à l'actuelle : rien ne change.
  v_a := essai.ligne(v_ic, 'car');
  v_tot := (essai.inv(v_ic) ->> 'valeur_totale')::numeric;
  v_r := essai.modifier(k_cui, v_ic, 'car', 'maj', '{"unite": "kg"}'::jsonb, v_t);
  perform essai.verifier(p_jeu || ' : A2 unite égale à l''actuelle : la ligne est identique, le total aussi',
    v_r ->> 'status' = 'applied'
    and essai.ligne(v_ic, 'car') = v_a
    and (essai.inv(v_ic) ->> 'valeur_totale')::numeric = v_tot, essai.ligne(v_ic, 'car')::text);

  -- Produit à plusieurs zones : toutes les quantités suivent.
  v_r := essai.modifier(k_cui, v_ic, 'zon', 'maj', '{"unite": "g"}'::jsonb, v_t);
  v_l := essai.ligne(v_ic, 'zon');
  perform essai.verifier(p_jeu || ' : A2 produit à deux zones : stockReel, quantités par zone, stockTheo, precedent et precedentParZone convertis, heures gardées, valeur inchangée',
    v_r ->> 'status' = 'applied'
    and v_l ->> 'unite' = 'g' and (v_l ->> 'prixUnit')::numeric = 0.01
    and (v_l ->> 'stockReel')::numeric = 2250 and (v_l ->> 'stockTheo')::numeric = 2000 and (v_l ->> 'precedent')::numeric = 3000
    and (v_l #>> '{parZone,A,q}')::numeric = 1500 and v_l #>> '{parZone,A,le}' = essai.iso(v_t - interval '2 hours')
    and (v_l #>> '{parZone,B,q}')::numeric = 750 and v_l #>> '{parZone,B,le}' = essai.iso(v_t - interval '1 hour')
    and (v_l #>> '{precedentParZone,A}')::numeric = 2000 and (v_l #>> '{precedentParZone,B}')::numeric = 1000
    and (v_l ->> 'valeur')::numeric = 22.5 and (v_l ->> 'ecart')::numeric = 250 and (v_l ->> 'ecartValeur')::numeric = 2.5
    and v_l -> 'zones' = '["A", "B"]'::jsonb
    and (essai.inv(v_ic) ->> 'valeur_totale')::numeric = v_tot, v_l::text);

  -- Volume : L, l et ml.
  v_r := essai.modifier(k_cui, v_ic, 'lai', 'maj', '{"unite": "ml"}'::jsonb, v_t);
  v_l := essai.ligne(v_ic, 'lai');
  v_w := essai.modifier(k_cui, v_ic, 'lai', 'maj', '{"unite": "l"}'::jsonb, v_t);
  v_a := essai.ligne(v_ic, 'lai');
  perform essai.verifier(p_jeu || ' : A2 volume : 1,5 L à 1,60 devient 1500 ml à 0,0016, puis 1,5 l à 1,60 ; valeur 2,40 gardée',
    v_r ->> 'status' = 'applied' and v_w ->> 'status' = 'applied'
    and v_l ->> 'unite' = 'ml' and v_l ->> 'stockReel' = '1500' and v_l ->> 'prixUnit' = '0.0016' and (v_l ->> 'valeur')::numeric = 2.4
    and v_a ->> 'unite' = 'l' and v_a ->> 'stockReel' = '1.5' and v_a ->> 'prixUnit' = '1.6' and (v_a ->> 'valeur')::numeric = 2.4,
    v_l::text || ' / ' || v_a::text);

  v_r := essai.modifier(k_cui, v_ic, 'lai', 'maj', '{"unite": "L"}'::jsonb, v_t);
  v_l := essai.ligne(v_ic, 'pce');
  v_w := essai.modifier(k_cui, v_ic, 'pce', 'maj', '{"unite": "pcs"}'::jsonb, v_t);
  perform essai.verifier(p_jeu || ' : A2 deux écritures de la même unité (l et L, pce et pcs) : seul le nom change',
    v_r ->> 'status' = 'applied' and v_w ->> 'status' = 'applied'
    and essai.ligne(v_ic, 'lai') = (v_a || '{"unite": "L"}'::jsonb)
    and essai.ligne(v_ic, 'pce') = (v_l || '{"unite": "pcs"}'::jsonb)
    and (essai.ligne(v_ic, 'pce') ->> 'prixUnit')::numeric = 0.3
    and (essai.ligne(v_ic, 'pce') ->> 'stockReel')::numeric = 12, essai.ligne(v_ic, 'pce')::text);

  -- Ligne non comptée : le prix et le stock théorique suivent, la quantité reste vide.
  v_r := essai.modifier(k_cui, v_ic, 'vid', 'maj', '{"unite": "g"}'::jsonb, v_t);
  v_l := essai.ligne(v_ic, 'vid');
  perform essai.verifier(p_jeu || ' : A2 ligne non comptée, kg vers g : prix converti (0,0125), stock théorique converti, quantité toujours vide',
    v_r ->> 'status' = 'applied'
    and v_l ->> 'unite' = 'g' and v_l ->> 'prixUnit' = '0.0125' and (v_l ->> 'stockTheo')::numeric = 4000
    and jsonb_typeof(v_l -> 'stockReel') = 'null' and (v_l ->> 'valeur')::numeric = 0, v_l::text);

  -- Unités seules dans leur famille, et familles différentes.
  v_r := essai.modifier(k_cui, v_ic, 'btl', 'maj', '{"unite": "cs"}'::jsonb, v_t);
  v_w := essai.modifier(k_cui, v_ic, 'far', 'maj', '{"unite": "L"}'::jsonb, v_t);
  perform essai.verifier(p_jeu || ' : A2 btl vers cs (unités seules) et kg vers L (masse vers volume) : autre famille, prix 0, quantité gardée',
    v_r ->> 'status' = 'applied' and v_w ->> 'status' = 'applied'
    and essai.ligne(v_ic, 'btl') ->> 'unite' = 'cs' and (essai.ligne(v_ic, 'btl') ->> 'prixUnit')::numeric = 0
    and (essai.ligne(v_ic, 'btl') ->> 'stockReel')::numeric = 6 and (essai.ligne(v_ic, 'btl') ->> 'valeur')::numeric = 0
    and essai.ligne(v_ic, 'far') ->> 'unite' = 'L' and (essai.ligne(v_ic, 'far') ->> 'prixUnit')::numeric = 0
    and (essai.ligne(v_ic, 'far') ->> 'stockReel')::numeric = 5 and (essai.ligne(v_ic, 'far') ->> 'valeur')::numeric = 0,
    essai.ligne(v_ic, 'btl')::text || ' / ' || essai.ligne(v_ic, 'far')::text);

  -- Ligne sans unité : une unité posée ne convertit rien et ne vide rien.
  v_r := essai.modifier(k_cui, v_ic, 'sans', 'maj', '{"unite": "g"}'::jsonb, v_t);
  v_l := essai.ligne(v_ic, 'sans');
  perform essai.verifier(p_jeu || ' : A2 ligne sans unité qui en reçoit une : ni conversion ni prix vidé',
    v_r ->> 'status' = 'applied'
    and v_l ->> 'unite' = 'g' and (v_l ->> 'prixUnit')::numeric = 5 and (v_l ->> 'stockReel')::numeric = 2
    and (v_l ->> 'valeur')::numeric = 10, v_l::text);

  -- Unité et zones dans la même modification : la conversion passe avant les zones.
  v_r := essai.modifier(k_cui, v_ic, 'mono', 'maj', '{"unite": "g", "zones": ["A", "B"]}'::jsonb, v_t);
  v_l := essai.ligne(v_ic, 'mono');
  perform essai.verifier(p_jeu || ' : A2 unite et zones ensemble : la quantité rangée dans la zone est la quantité convertie (250 g)',
    v_r ->> 'status' = 'applied'
    and v_l ->> 'unite' = 'g' and (v_l ->> 'prixUnit')::numeric = 0.008 and (v_l ->> 'stockReel')::numeric = 250
    and (v_l #>> '{parZone,A,q}')::numeric = 250 and v_l #>> '{parZone,A,le}' = essai.iso(v_t - interval '1 hour')
    and v_l -> 'zones' = '["A", "B"]'::jsonb and v_l ->> 'zone' = 'A'
    and (v_l ->> 'valeur')::numeric = 2, v_l::text);

  perform essai.verifier(p_jeu || ' : A2 après toutes ces modifications, valeur_totale égale la somme des valeurs des lignes',
    (essai.inv(v_ic) ->> 'valeur_totale')::numeric
      = (select round(sum((elem ->> 'valeur')::numeric), 2) from jsonb_array_elements(essai.inv(v_ic) -> 'lignes') as elem),
    essai.inv(v_ic) ->> 'valeur_totale');

  -- Anonyme : aucune des trois fonctions.
  v_r := essai.saisir(null, v_ic, 'fra', 1, v_t);
  v_w := essai.saisir_zone(null, v_ic, 'zon', 'A', 1, v_t);
  v_a := essai.modifier(null, v_ic, 'fra', 'maj', '{"unite": "g"}'::jsonb, v_t);
  perform essai.verifier(p_jeu || ' : un appel anonyme est refusé par le privilège (42501) sur les trois fonctions',
    essai.etat(v_r) = '42501' and essai.etat(v_w) = '42501' and essai.etat(v_a) = '42501',
    v_r::text || ' / ' || v_w::text || ' / ' || v_a::text);
end $f$;

-- ----------------------------------------------------------------------------
-- 1. État de départ : la base jetable porte les fonctions de la prod, et les
--    appels du front en ligne passent.
-- ----------------------------------------------------------------------------
select essai.verifier('départ : les trois fonctions portent le corps relevé en prod le 09.12.2026 (md5 de prosrc)',
  essai.corps_de_la_prod(), essai.empreintes()) \g /dev/null
select essai.verifier('départ : trois fonctions inventaire_*, une signature chacune (la requête du gate B5)',
  (select count(*) from (select proname, count(*) as n from pg_proc where proname like 'inventaire_%' group by 1) as x where x.n = 1) = 3
  and (select count(*) from pg_proc where proname like 'inventaire_%') = 3) \g /dev/null
select essai.jeu_commun('départ 1', false) \g /dev/null
select essai.jeu_defauts('départ 1') \g /dev/null

-- ----------------------------------------------------------------------------
-- 2. Gardes de la migration, sur l'état de départ. La migration est jouée par
--    un second psql, en une transaction, comme elle le sera en prod : son
--    message et son code de sortie reviennent ici.
-- ----------------------------------------------------------------------------
select essai.toucher(:'sig_modif') \g /dev/null
\set refus `psql -U supabase_admin -d postgres -X -q -1 -v ON_ERROR_STOP=1 -f :'migration' 2>&1; echo "code=$?"`
select essai.verifier('garde de la migration : un corps inconnu est refusé (REFUS), rien n''est remplacé',
  :'refus' like '%REFUS : public.inventaire_modifier_ligne(text, text, text, jsonb, timestamptz, uuid) porte un corps inconnu%'
  and :'refus' like '%code=3'
  and essai.md5f(:'sig_saisie') = :'md5_saisie' and essai.md5f(:'sig_zone') = :'md5_zone'
  and essai.md5f(:'sig_modif') = essai.m('md5_touche') and essai.m('md5_touche') <> :'md5_modif', :'refus') \g /dev/null
select essai.remettre() \g /dev/null
select essai.verifier('garde de la migration : corps remis, les trois empreintes sont de nouveau celles de la prod',
  essai.corps_de_la_prod(), essai.empreintes()) \g /dev/null

create function public.inventaire_modifier_ligne(p_intrus text) returns text language sql as $f$ select p_intrus $f$;
\set refus `psql -U supabase_admin -d postgres -X -q -1 -v ON_ERROR_STOP=1 -f :'migration' 2>&1; echo "code=$?"`
select essai.verifier('garde de la migration : une seconde signature du même nom est refusée, rien n''est remplacé',
  :'refus' like '%REFUS : il faut exactement une signature par fonction%'
  and :'refus' like '%code=3'
  and essai.corps_de_la_prod(), :'refus') \g /dev/null
drop function public.inventaire_modifier_ligne(text);

-- ----------------------------------------------------------------------------
-- 3. Migration, puis chaque ligne du contrat.
-- ----------------------------------------------------------------------------
begin;
\i :migration
commit;
select essai.noter('apres', essai.empreintes()) \g /dev/null
select essai.verifier('migration : les trois corps sont remplacés',
  essai.md5f(:'sig_saisie') <> :'md5_saisie' and essai.md5f(:'sig_zone') <> :'md5_zone'
  and essai.md5f(:'sig_modif') <> :'md5_modif', essai.empreintes()) \g /dev/null
select essai.verifier('migration : toujours trois fonctions, une signature chacune (la requête du gate B5)',
  (select count(*) from (select proname, count(*) as n from pg_proc where proname like 'inventaire_%' group by 1) as x where x.n = 1) = 3
  and (select count(*) from pg_proc where proname like 'inventaire_%') = 3) \g /dev/null
select essai.verifier('migration : droits et forme gardés (authenticated seul, ni anon ni public, security invoker, search_path, propriétaire, retour jsonb)',
  essai.droits_ok()) \g /dev/null
select essai.jeu_commun('arrivée 1', true) \g /dev/null
select essai.jeu_contrat('arrivée 1') \g /dev/null

-- ----------------------------------------------------------------------------
-- 4. Migration une seconde fois (rejouable), et le contrat de nouveau.
-- ----------------------------------------------------------------------------
begin;
\i :migration
commit;
select essai.verifier('migration rejouée : acceptée, corps identiques à ceux du premier passage, droits gardés',
  essai.empreintes() = essai.m('apres') and essai.droits_ok(), essai.empreintes()) \g /dev/null
select essai.jeu_commun('arrivée 2', true) \g /dev/null
select essai.jeu_contrat('arrivée 2') \g /dev/null

-- ----------------------------------------------------------------------------
-- 5. Gardes sur l'état d'arrivée : un corps inconnu arrête le retour arrière
--    comme la migration.
-- ----------------------------------------------------------------------------
select essai.toucher(:'sig_saisie') \g /dev/null
\set refus `psql -U supabase_admin -d postgres -X -q -v ON_ERROR_STOP=1 -f :'inverse' 2>&1; echo "code=$?"`
select essai.verifier('garde du retour arrière : un corps inconnu est refusé (REFUS), rien n''est remis',
  :'refus' like '%REFUS : public.inventaire_saisir_stock(text, text, numeric, timestamptz, uuid) porte un corps inconnu%'
  and :'refus' like '%code=3'
  and essai.md5f(:'sig_saisie') = essai.m('md5_touche')
  and essai.md5f(:'sig_zone') = split_part(essai.m('apres'), ' ', 2)
  and essai.md5f(:'sig_modif') = split_part(essai.m('apres'), ' ', 3), :'refus') \g /dev/null
\set refus `psql -U supabase_admin -d postgres -X -q -1 -v ON_ERROR_STOP=1 -f :'migration' 2>&1; echo "code=$?"`
select essai.verifier('garde de la migration, sur l''état d''arrivée : un corps inconnu est refusé aussi',
  :'refus' like '%REFUS : public.inventaire_saisir_stock(text, text, numeric, timestamptz, uuid) porte un corps inconnu%'
  and :'refus' like '%code=3'
  and essai.md5f(:'sig_saisie') = essai.m('md5_touche'), :'refus') \g /dev/null
select essai.remettre() \g /dev/null
select essai.verifier('gardes : corps remis, les trois empreintes sont de nouveau celles de la migration',
  essai.empreintes() = essai.m('apres'), essai.empreintes()) \g /dev/null

-- ----------------------------------------------------------------------------
-- 6. Retour arrière, puis l'état de départ de nouveau.
-- ----------------------------------------------------------------------------
\i :inverse
select essai.verifier('retour arrière : les trois fonctions reprennent le corps de la prod, droits gardés',
  essai.corps_de_la_prod() and essai.droits_ok(), essai.empreintes()) \g /dev/null
select essai.jeu_commun('départ 2', false) \g /dev/null
select essai.jeu_defauts('départ 2') \g /dev/null

-- Ce que le lot A a écrit reste lisible par les fonctions d'avant : une saisie
-- sur une ligne convertie (g à 0,00148) compte juste.
select essai.saisir(:'cuisinier', 'inv-arrivée 1-conv', 'pdt', 700, essai.t0()) as r \gset apres_retour_
select essai.verifier('retour arrière : la fonction d''avant compte juste sur une ligne convertie par le lot A (700 g à 0,00148 = 1,04)',
  ((:'apres_retour_r'::jsonb) - 'inventaire') = '{"status": "applied"}'::jsonb
  and (essai.ligne('inv-arrivée 1-conv', 'pdt') ->> 'valeur')::numeric = 1.04,
  essai.ligne('inv-arrivée 1-conv', 'pdt')::text) \g /dev/null

\i :inverse
select essai.verifier('retour arrière rejoué : accepté, toujours le corps de la prod',
  essai.corps_de_la_prod() and essai.droits_ok(), essai.empreintes()) \g /dev/null

-- ----------------------------------------------------------------------------
-- 7. Un aller et retour de plus : la migration s'applique après un retour
--    arrière, et l'essai finit sur l'état de départ.
-- ----------------------------------------------------------------------------
begin;
\i :migration
commit;
select essai.verifier('migration appliquée de nouveau après le retour arrière : mêmes corps qu''au premier passage',
  essai.empreintes() = essai.m('apres') and essai.droits_ok(), essai.empreintes()) \g /dev/null
select essai.jeu_commun('arrivée 3', true) \g /dev/null
select essai.jeu_contrat('arrivée 3') \g /dev/null
\i :inverse
select essai.verifier('fin : état de départ (corps de la prod, droits gardés), aucun point versé de tout l''essai',
  essai.corps_de_la_prod() and essai.droits_ok()
  and (select count(*) from public.points_mouvements) = 0, essai.empreintes()) \g /dev/null

-- ----------------------------------------------------------------------------
-- Résultats
-- ----------------------------------------------------------------------------
\pset format aligned
\pset border 1
\pset null '-'
select n, case when ok then 'OK' else 'ÉCHEC' end as res, nom from essai.resultats order by n;
select n, nom, detail from essai.resultats where ok is not true order by n;
select essai.m('apres') as apres \gset
\echo 'empreintes des corps de la migration (saisie, zone, modification) :' :apres
select count(*) filter (where ok is not true) = 0 as tout_ok,
       count(*) as total, count(*) filter (where ok) as reussis from essai.resultats \gset
\echo :reussis / :total
\if :tout_ok
  \echo 'ESSAI RÉUSSI'
\else
  \echo 'ESSAI EN ÉCHEC'
  do $f$ begin raise exception 'essai en échec'; end $f$;
\endif
