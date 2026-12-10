-- ============================================================================
-- Réservations en ligne (spa et tables) : garde des demandes, fiches clients
-- ============================================================================
-- 1. demande_en_ligne_admettre : les plafonds des demandes reçues du site (par
--    adresse IP hachée, par e-mail, par maison) sont comptés et la demande est
--    inscrite au journal spa_demandes_en_ligne d'un seul geste, sous verrou par
--    maison. Appelée par l'Edge Function spa-mailer, service role seul.
-- 2. spa_reserver_en_ligne : une fiche client qui existait avant l'appel n'est
--    plus désarchivée, et son accord pour les actualités n'est plus touché.
--    Une fiche créée par l'appel ne reçoit l'accord que si aucune fiche de la
--    maison, archivée comprise, ne porte déjà cette adresse.
--
-- Compatible avec spa-mailer v17 en ligne : même signature pour
-- spa_reserver_en_ligne, fonction neuve pas encore appelée. Ordre : cette
-- migration, puis le déploiement de spa-mailer qui appelle la fonction neuve.
-- Retour arrière : 20261210_reservations_en_ligne_garde.rollback.sql.
-- ============================================================================

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Journal des demandes : index par maison (plafonds par maison, clé
--    étrangère etablissement_id).
-- ─────────────────────────────────────────────────────────────────────────────
create index if not exists idx_spa_demandes_etab
  on public.spa_demandes_en_ligne (etablissement_id, created_at desc);

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Admission d'une demande
-- ─────────────────────────────────────────────────────────────────────────────
-- Réponse : 'ok' (admise, inscrite au journal), 'maison', 'ip' ou 'email'
-- (plafond atteint, rien d'inscrit), 'invalide' (arguments refusés).
-- p_ip_hash null : la passerelle n'a pas donné d'adresse, pas de plafond par IP.
-- Un plafond à 0 ferme l'admission.
create or replace function public.demande_en_ligne_admettre(
  p_etablissement_id     text,
  p_ip_hash              text,
  p_email                text,
  p_plafond_ip_heure     integer default 5,
  p_plafond_email_jour   integer default 3,
  p_plafond_maison_heure integer default 30,
  p_plafond_maison_jour  integer default 100
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_heure integer;
  v_jour  integer;
  v_n     integer;
begin
  if nullif(btrim(coalesce(p_etablissement_id, '')), '') is null
     or v_email is null
     or (p_ip_hash is not null and p_ip_hash !~ '^[0-9a-f]{64}$') then
    return 'invalide';
  end if;

  -- Une admission à la fois par maison : deux demandes simultanées ne passent
  -- pas toutes deux sous le plafond.
  perform pg_advisory_xact_lock(hashtext('demandes_en_ligne:' || p_etablissement_id));

  select count(*) filter (where d.created_at > now() - interval '1 hour'), count(*)
    into v_heure, v_jour
    from public.spa_demandes_en_ligne d
   where d.etablissement_id = p_etablissement_id
     and d.created_at > now() - interval '24 hours';
  if v_heure >= greatest(coalesce(p_plafond_maison_heure, 30), 0)
     or v_jour >= greatest(coalesce(p_plafond_maison_jour, 100), 0) then
    return 'maison';
  end if;

  if p_ip_hash is not null then
    select count(*) into v_n
      from public.spa_demandes_en_ligne d
     where d.ip_hash = p_ip_hash
       and d.created_at > now() - interval '1 hour';
    if v_n >= greatest(coalesce(p_plafond_ip_heure, 5), 0) then
      return 'ip';
    end if;
  end if;

  select count(*) into v_n
    from public.spa_demandes_en_ligne d
   where d.email = v_email
     and d.created_at > now() - interval '24 hours';
  if v_n >= greatest(coalesce(p_plafond_email_jour, 3), 0) then
    return 'email';
  end if;

  insert into public.spa_demandes_en_ligne (etablissement_id, ip_hash, email)
  values (p_etablissement_id, p_ip_hash, v_email);
  return 'ok';
end $$;

revoke all on function public.demande_en_ligne_admettre(text, text, text, integer, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.demande_en_ligne_admettre(text, text, text, integer, integer, integer, integer)
  to service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Réservation atomique du spa : fiche client
-- ─────────────────────────────────────────────────────────────────────────────
-- Reprise de la version en base au 10.12.2026 (20260928), seule la recherche et
-- la mise à jour de la fiche client changent.
create or replace function public.spa_reserver_en_ligne(
  p_etab            text,
  p_soin            text,
  p_date            date,
  p_heure           time,
  p_prenom          text,
  p_nom             text,
  p_email           text,
  p_telephone       text,
  p_date_naissance  date,
  p_consentement    boolean,
  p_message         text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_params   public.spa_parametres%rowtype;
  v_soin     public.spa_soins%rowtype;
  v_debut    integer;
  v_fin      integer;
  v_libres   text[];
  v_sans     integer;
  v_prat     text;
  v_client   text;
  v_connue   boolean := false;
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

  -- Le créneau doit tenir dans une plage d'ouverture du jour.
  v_plages := coalesce(v_params.horaires -> extract(isodow from p_date)::int::text, '[]'::jsonb);
  for v_plage in select * from jsonb_array_elements(v_plages) loop
    if v_debut >= (split_part(v_plage->>'de', ':', 1)::int * 60 + split_part(v_plage->>'de', ':', 2)::int)
       and v_fin <= (split_part(v_plage->>'a', ':', 1)::int * 60 + split_part(v_plage->>'a', ':', 2)::int) then
      v_ok := true;
    end if;
  end loop;
  if not v_ok then return jsonb_build_object('erreur', 'horaire'); end if;

  -- Praticiens en ligne libres sur toute la durée.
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

  -- Client. Une fiche active qui porte cette adresse reçoit la réservation : on
  -- y complète le téléphone et la date de naissance s'ils manquent, sans
  -- toucher à l'accord pour les actualités ni à l'archivage (une fiche archivée
  -- reste archivée). Sinon une fiche est créée ; elle ne reçoit l'accord que si
  -- aucune fiche de la maison, archivée comprise, ne porte déjà cette adresse :
  -- une adresse désinscrite le reste.
  if v_email is not null then
    select id into v_client from public.spa_clients
     where etablissement_id = p_etab and email = v_email and not archive
     order by created_at
     limit 1;
    select exists (
      select 1 from public.spa_clients
       where etablissement_id = p_etab and email = v_email
    ) into v_connue;
  end if;

  if v_client is null then
    insert into public.spa_clients (etablissement_id, prenom, nom, email, telephone, date_naissance, consentement_marketing)
    values (p_etab, nullif(btrim(p_prenom), ''), nullif(btrim(p_nom), ''), v_email,
            nullif(btrim(p_telephone), ''), p_date_naissance,
            coalesce(p_consentement, false) and v_email is not null and not coalesce(v_connue, false))
    returning id into v_client;
  else
    update public.spa_clients set
      telephone      = coalesce(telephone, nullif(btrim(p_telephone), '')),
      date_naissance = coalesce(date_naissance, p_date_naissance)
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
end $$;

revoke all on function public.spa_reserver_en_ligne(text, text, date, time, text, text, text, text, date, boolean, text)
  from public, anon, authenticated;
grant execute on function public.spa_reserver_en_ligne(text, text, date, time, text, text, text, text, date, boolean, text)
  to service_role;
