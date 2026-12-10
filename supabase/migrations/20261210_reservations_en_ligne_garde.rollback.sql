-- ============================================================================
-- Retour arrière de 20261210_reservations_en_ligne_garde.sql
-- ============================================================================
-- Ordre : d'abord republier spa-mailer à l'état du commit 473a9920 (correctif
-- de la réservation de table, sans ce lot), qui n'appelle pas
-- demande_en_ligne_admettre ; ensuite seulement ce fichier. Dans l'autre ordre,
-- chaque réservation en ligne échoue entre les deux gestes. Ne pas republier
-- 6ccc76f1 (v17) : la réservation de table y lève une erreur à chaque appel.
-- Si 20261210b_demandes_en_ligne_suivi est en place, jouer d'abord son retour
-- arrière : la garde ci-dessous refuse sinon. Elle refuse aussi quand les deux
-- fonctions ne portent ni les corps de 20261210 ni déjà ceux que ce fichier
-- remet (une migration plus récente les a changées). Les empreintes ignorent
-- les retours chariot : un corps posé depuis une copie en CRLF est reconnu.
-- Le fichier porte begin et commit : le jouer tel quel (éditeur SQL ou
-- db query -f), sans l'envelopper dans un bloc DO.
-- spa_reserver_en_ligne est remise à l'identique de sa version en base au
-- 10.12.2026 (relevée par pg_get_functiondef).
-- ============================================================================

begin;

-- Garde d'ordre : rien ne change si l'état de départ n'est pas celui attendu.
do $garde$
declare
  v_spa text;
  v_adm text;
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'demande_en_ligne_inscrire')
     or exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'spa_demandes_en_ligne'
                   and column_name = 'issue') then
    raise exception 'Retour arrière refusé : jouer d''abord 20261210b_demandes_en_ligne_suivi.rollback.sql.';
  end if;
  select md5(replace(p.prosrc, E'\r', '')) into v_spa from pg_proc p
   where p.oid = to_regprocedure('public.spa_reserver_en_ligne(text, text, date, time, text, text, text, text, date, boolean, text)');
  if v_spa is null or v_spa not in ('bab04f078186ee8900c275dd748e5eb7', '077e98aa4f52d40f25ed83615516b369') then
    raise exception 'Retour arrière refusé : spa_reserver_en_ligne ne porte ni le corps de 20261210 ni celui d''avant (md5 %).', coalesce(v_spa, 'absente');
  end if;
  select md5(replace(p.prosrc, E'\r', '')) into v_adm from pg_proc p
   where p.oid = to_regprocedure('public.demande_en_ligne_admettre(text, text, text, integer, integer, integer, integer)');
  if v_adm is not null and v_adm <> '2b84eaa9afe62f72d1da7cb8d3cb7c99' then
    raise exception 'Retour arrière refusé : demande_en_ligne_admettre a changé depuis 20261210 (md5 %).', v_adm;
  end if;
end $garde$;

create or replace function public.spa_reserver_en_ligne(p_etab text, p_soin text, p_date date, p_heure time without time zone, p_prenom text, p_nom text, p_email text, p_telephone text, p_date_naissance date, p_consentement boolean, p_message text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public', 'pg_temp'
as $function$
declare
  v_params   public.spa_parametres%rowtype;
  v_soin     public.spa_soins%rowtype;
  v_debut    integer;
  v_fin      integer;
  v_libres   text[];
  v_sans     integer;
  v_prat     text;
  v_client   text;
  v_res      text;
  v_email    text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_plages   jsonb;
  v_ok       boolean := false;
  v_plage    jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('spa-en-ligne:' || p_etab || ':' || p_date::text));

  select * into v_params from public.spa_parametres
   where etablissement_id = p_etab and en_ligne_actif;
  if not found then return jsonb_build_object('erreur', 'ferme'); end if;

  select * into v_soin from public.spa_soins
   where id = p_soin and etablissement_id = p_etab and actif and en_ligne;
  if not found then return jsonb_build_object('erreur', 'soin'); end if;

  v_debut := extract(hour from p_heure)::int * 60 + extract(minute from p_heure)::int;
  v_fin   := v_debut + v_soin.duree_min;

  v_plages := coalesce(v_params.horaires -> extract(isodow from p_date)::int::text, '[]'::jsonb);
  for v_plage in select * from jsonb_array_elements(v_plages) loop
    if v_debut >= (split_part(v_plage->>'de', ':', 1)::int * 60 + split_part(v_plage->>'de', ':', 2)::int)
       and v_fin <= (split_part(v_plage->>'a', ':', 1)::int * 60 + split_part(v_plage->>'a', ':', 2)::int) then
      v_ok := true;
    end if;
  end loop;
  if not v_ok then return jsonb_build_object('erreur', 'horaire'); end if;

  select array_agg(p order by ord) into v_libres
    from unnest(v_params.praticiens_en_ligne) with ordinality as t(p, ord)
   where not exists (
     select 1 from public.spa_reservations r
      where r.etablissement_id = p_etab
        and r.date_rdv = p_date
        and r.statut not in ('annulee', 'absent')
        and lower(btrim(coalesce(r.praticien, ''))) = lower(btrim(t.p))
        and (extract(hour from r.heure_debut)::int * 60 + extract(minute from r.heure_debut)::int) < v_fin
        and (extract(hour from r.heure_debut)::int * 60 + extract(minute from r.heure_debut)::int + r.duree_min) > v_debut
   );

  select count(*) into v_sans from public.spa_reservations r
   where r.etablissement_id = p_etab
     and r.date_rdv = p_date
     and r.statut not in ('annulee', 'absent')
     and btrim(coalesce(r.praticien, '')) = ''
     and (extract(hour from r.heure_debut)::int * 60 + extract(minute from r.heure_debut)::int) < v_fin
     and (extract(hour from r.heure_debut)::int * 60 + extract(minute from r.heure_debut)::int + r.duree_min) > v_debut;

  if coalesce(array_length(v_libres, 1), 0) - v_sans <= 0 then
    return jsonb_build_object('erreur', 'creneau_pris');
  end if;
  v_prat := v_libres[1];

  if v_email is not null then
    select id into v_client from public.spa_clients
     where etablissement_id = p_etab and email = v_email
     order by archive, created_at
     limit 1;
  end if;

  if v_client is null then
    insert into public.spa_clients (etablissement_id, prenom, nom, email, telephone, date_naissance, consentement_marketing)
    values (p_etab, nullif(btrim(p_prenom), ''), nullif(btrim(p_nom), ''), v_email,
            nullif(btrim(p_telephone), ''), p_date_naissance, coalesce(p_consentement, false))
    returning id into v_client;
  else
    update public.spa_clients set
      telephone              = coalesce(telephone, nullif(btrim(p_telephone), '')),
      date_naissance         = coalesce(date_naissance, p_date_naissance),
      consentement_marketing = consentement_marketing or coalesce(p_consentement, false),
      archive                = false
     where id = v_client;
  end if;

  insert into public.spa_reservations
    (etablissement_id, client_id, soin_id, soin_libelle, date_rdv, heure_debut, duree_min,
     praticien, statut, notes, origine)
  values
    (p_etab, v_client, v_soin.id, v_soin.nom, p_date, p_heure, v_soin.duree_min,
     v_prat, 'demande', nullif(btrim(coalesce(p_message, '')), ''), 'en_ligne')
  returning id into v_res;

  return jsonb_build_object('reservation_id', v_res, 'client_id', v_client, 'praticien', v_prat);
end $function$;

revoke all on function public.spa_reserver_en_ligne(text, text, date, time, text, text, text, text, date, boolean, text)
  from public, anon, authenticated;
grant execute on function public.spa_reserver_en_ligne(text, text, date, time, text, text, text, text, date, boolean, text)
  to service_role;

drop function if exists public.demande_en_ligne_admettre(text, text, text, integer, integer, integer, integer);
drop index if exists public.idx_spa_demandes_etab;

commit;
