-- Refonte Hôtel, lot 4, H17 : récapitulatif cuisine v2 et fin de vie des
-- vigilances (dossier du 04.12.2026, sections 16.3, 16.5, 19 et 27.4).
--
-- Expand seul, idempotent. Aucune table neuve, aucune colonne neuve : le lot 1
-- (H12) a posé vigilances, vigilance_lectures et sejours.allergies_etat.
--
-- 1. cuisine_recap(etab, jour) : ce que la cuisine et la salle doivent savoir
--    pour cuisiner et accueillir, et rien de plus (27.2 et 19). Une lecture en
--    SECURITY DEFINER : elle rend l'âge des enfants et les allergies propres à
--    chaque personne sans ouvrir sejour_occupants (lu par l'hébergement seul),
--    et permettra ensuite de réserver la lecture directe de hotes à la
--    réception et à la direction (contract, plus tard) sans priver la cuisine.
--    Ni téléphone, ni adresse, ni pièce d'identité, ni nationalité, ni tarif,
--    ni note interne, ni détail médical d'une vigilance (colonne detail).
--    Réservée à la cuisine, à la salle, à la réception et à la direction de
--    l'établissement ; les étages, la technique et le spa ne la lisent pas.
--    Les vigilances rendues sont celles destinées à la cuisine ou à la salle
--    que la personne peut lire (même règle que vigilances_select).
-- 2. vigilances_expirer() : une vigilance active passe à « expirée », sans
--    personne derrière (le déclencheur vigilances_garde refuse ce statut à une
--    session) : date de fin passée ; vigilance d'un séjour ou d'un occupant
--    quand le séjour est parti, annulé ou en no-show ; vigilance d'une fiche
--    hôte sans consentement quand l'hôte n'a plus de séjour prévu ni en
--    maison (nLPD : gardée sur la fiche seulement avec son accord).
--    Idempotente, appelée par pg_cron chaque matin.
-- 3. vigilance_lectures dans la publication Realtime : une lecture confirmée
--    par la cuisine se voit tout de suite à la réception.
-- 4. vigilances_sans_detail : la colonne detail reste vide. Chaque service
--    qui lit une vigilance lit la ligne entière (vigilances_select, Realtime) :
--    un détail médical y serait lu par les étages ou la salle. Il attendra une
--    table lue par la réception et la direction seules. Le front n'écrit plus
--    cette colonne. Si une ligne en porte déjà un, la migration échoue en
--    entier (23514) et rien n'est effacé : relire la ligne d'abord.

-- ── 1. Récapitulatif cuisine ───────────────────────────────────────────────
create or replace function public.cuisine_recap(p_etab text, p_jour date)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid text := (select auth.uid())::text;
  v_pole text;
  v_aujourdhui date := (now() at time zone 'Europe/Zurich')::date;
  v_sejours jsonb;
  v_vigilances jsonb;
  v_lectures jsonb;
begin
  if v_uid is null or p_etab is null or p_jour is null then
    raise exception 'CUISINE_RECAP_RESERVE: connexion requise' using errcode = '42501';
  end if;
  if not public.user_can_access_etab(p_etab) then
    raise exception 'CUISINE_RECAP_RESERVE: établissement hors de vos accès' using errcode = '42501';
  end if;
  v_pole := public.pole_du_role();
  if v_pole is null or v_pole not in ('cuisine', 'restaurant', 'reception', 'direction') then
    raise exception 'CUISINE_RECAP_RESERVE: le récapitulatif est lu par la cuisine, la salle, la réception et la direction' using errcode = '42501';
  end if;
  -- Hier pour un service qui finit après minuit, deux semaines devant pour
  -- préparer : jamais l'historique entier des séjours.
  if p_jour < v_aujourdhui - 1 or p_jour > v_aujourdhui + 14 then
    raise exception 'CUISINE_RECAP_JOUR: jour hors de la fenêtre du récapitulatif' using errcode = '22023';
  end if;

  with s as (
    select se.*
      from public.sejours se
     where se.etablissement_id = p_etab
       and se.statut in ('prevu', 'en_maison')
       and se.arrivee <= p_jour
       and se.depart >= p_jour
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', s.id,
           'chambre_id', s.chambre_id,
           'numero', c.numero,
           'nom_hote', s.nom_hote,
           'nb_adultes', s.nb_adultes,
           'nb_enfants', s.nb_enfants,
           'arrivee', s.arrivee,
           'depart', s.depart,
           'statut', s.statut,
           'pension', s.pension,
           'demandes_speciales', s.demandes_speciales,
           'allergies_etat', s.allergies_etat,
           'hote', case when h.id is null then null else jsonb_build_object(
             'id', h.id, 'prenom', h.prenom, 'nom', h.nom, 'allergies', h.allergies,
             'preferences', h.preferences, 'occasions', h.occasions, 'vip', h.vip) end,
           -- Âges des enfants connus (date de naissance des occupants), jamais la date.
           'ages_enfants', coalesce((
             select jsonb_agg(a.age order by a.age)
               from (select extract(year from age(p_jour, o.date_naissance))::int as age
                       from public.sejour_occupants o
                      where o.sejour_id = s.id and o.etablissement_id = p_etab and o.date_naissance is not null) a
              where a.age < 16), '[]'::jsonb),
           -- Les autres personnes du séjour qui ont leur propre fiche : prénom,
           -- nom et allergies de la fiche, rien d'autre.
           'personnes', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'hote_id', ho.id,
                      'prenom', coalesce(nullif(o.prenom, ''), ho.prenom),
                      'nom', coalesce(nullif(o.nom, ''), ho.nom),
                      'allergies', ho.allergies) order by o.created_at)
               from public.sejour_occupants o
               join public.hotes ho on ho.id = o.hote_id and ho.etablissement_id = p_etab
              where o.sejour_id = s.id and o.etablissement_id = p_etab
                and o.hote_id is distinct from s.hote_id), '[]'::jsonb),
           'tables', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'id', r.id, 'service', r.service, 'heure_arrivee', r.heure_arrivee,
                      'nb_couverts', r.nb_couverts, 'statut', r.statut, 'date_service', r.date_service)
                      order by r.heure_arrivee)
               from public.sejour_liens l
               join public.reservations r on r.id::text = l.cible_id and r.etablissement_id = p_etab
              where l.sejour_id = s.id and l.etablissement_id = p_etab
                and l.type = 'reservation' and r.date_service = p_jour), '[]'::jsonb)
         ) order by s.arrivee, c.numero), '[]'::jsonb)
    into v_sejours
    from s
    left join public.chambres c on c.id = s.chambre_id and c.etablissement_id = p_etab
    left join public.hotes h on h.id = s.hote_id and h.etablissement_id = p_etab;

  with ids as (
    select (x ->> 'id')::uuid as sejour_id,
           nullif(x ->> 'chambre_id', '')::uuid as chambre_id,
           nullif(x -> 'hote' ->> 'id', '')::uuid as hote_id
      from jsonb_array_elements(v_sejours) x
  ),
  hotes_lies as (
    select hote_id from ids where hote_id is not null
    union
    select (p ->> 'hote_id')::uuid
      from jsonb_array_elements(v_sejours) x, jsonb_array_elements(x -> 'personnes') p
  ),
  occupants_lies as (
    select o.id, o.sejour_id from public.sejour_occupants o
     where o.etablissement_id = p_etab and o.sejour_id in (select sejour_id from ids)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', v.id, 'niveau', v.niveau, 'nature', v.nature, 'cible_type', v.cible_type,
           'sejour_id', coalesce(v.sejour_id, (select ol.sejour_id from occupants_lies ol where ol.id = v.occupant_id)),
           'occupant_id', v.occupant_id, 'hote_id', v.hote_id, 'chambre_id', v.chambre_id,
           'personne', v.personne, 'allergenes', to_jsonb(v.allergenes), 'libelle', v.libelle,
           'consignes', v.consignes, 'services', to_jsonb(v.services), 'created_at', v.created_at
         ) order by v.created_at), '[]'::jsonb)
    into v_vigilances
    from public.vigilances v
   where v.etablissement_id = p_etab
     and v.statut = 'active'
     and (v.debut is null or v.debut <= p_jour)
     and (v.fin is null or v.fin >= p_jour)
     and (v.services && array['cuisine', 'restaurant']::text[])
     and (v_pole in ('reception', 'direction') or v_pole = any (v.services))
     and (v.sejour_id in (select sejour_id from ids)
       or v.occupant_id in (select id from occupants_lies)
       or v.hote_id in (select hote_id from hotes_lies)
       or v.chambre_id in (select chambre_id from ids where chambre_id is not null));

  select coalesce(jsonb_agg(jsonb_build_object(
           'vigilance_id', lc.vigilance_id, 'pole', lc.pole, 'lu_par', lc.lu_par, 'lu_at', lc.lu_at
         ) order by lc.lu_at), '[]'::jsonb)
    into v_lectures
    from public.vigilance_lectures lc
   where lc.etablissement_id = p_etab
     and lc.pole in ('cuisine', 'restaurant')
     -- Même règle que vigilance_lectures_select : la réception et la direction
     -- voient toutes les lectures, un service les siennes.
     and (v_pole in ('reception', 'direction') or lc.pole = v_pole)
     and lc.vigilance_id in (select (x ->> 'id')::uuid from jsonb_array_elements(v_vigilances) x);

  return jsonb_build_object(
    'jour', p_jour,
    'lu_at', now(),
    'sejours', v_sejours,
    'vigilances', v_vigilances,
    'lectures', v_lectures
  );
end;
$$;

comment on function public.cuisine_recap(text, date) is
  'Récapitulatif cuisine d''un jour (refonte Hôtel, lot 4) : séjours présents, personnes, âges des enfants, allergies, régimes, tables liées, vigilances destinées à la cuisine ou à la salle et leurs lectures. Donnée minimale (27.2 et 19 du dossier).';

revoke all on function public.cuisine_recap(text, date) from public, anon, authenticated;
grant execute on function public.cuisine_recap(text, date) to authenticated;

-- ── 2. Fin de vie des vigilances ───────────────────────────────────────────
create or replace function public.vigilances_expirer()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_aujourdhui date := (now() at time zone 'Europe/Zurich')::date;
  v_n integer;
begin
  -- Le déclencheur vigilances_garde n'accepte « expirée » que sans session :
  -- une personne lève une vigilance avec un motif, elle ne la fait pas expirer.
  if (select auth.uid()) is not null then
    raise exception 'VIGILANCE_EXPIRATION: l''expiration vient de la tâche du matin' using errcode = '42501';
  end if;

  update public.vigilances v
     set statut = 'expiree'
   where v.statut = 'active'
     and (
       (v.fin is not null and v.fin < v_aujourdhui)
       or (v.cible_type = 'sejour' and exists (
             select 1 from public.sejours s
              where s.id = v.sejour_id and s.statut in ('parti', 'annule', 'no_show')))
       or (v.cible_type = 'occupant' and exists (
             select 1 from public.sejour_occupants o join public.sejours s on s.id = o.sejour_id
              where o.id = v.occupant_id and s.statut in ('parti', 'annule', 'no_show')))
       or (v.cible_type = 'hote' and not v.consentement and not exists (
             select 1 from public.sejours s
              where s.hote_id = v.hote_id and s.statut in ('prevu', 'en_maison')))
     );
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function public.vigilances_expirer() from public, anon, authenticated;
grant execute on function public.vigilances_expirer() to service_role;

select cron.schedule('hotel-vigilances-expiration', '12 3,4 * * *', 'select public.vigilances_expirer()')
where not exists (select 1 from cron.job where jobname = 'hotel-vigilances-expiration');

-- ── 3. Realtime des lectures ───────────────────────────────────────────────
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'vigilance_lectures'
  ) then
    alter publication supabase_realtime add table public.vigilance_lectures;
  end if;
end $$;

-- ── 4. Pas de détail médical sur la vigilance ──────────────────────────────
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'vigilances_sans_detail' and conrelid = 'public.vigilances'::regclass
  ) then
    alter table public.vigilances add constraint vigilances_sans_detail check (detail is null);
  end if;
end $$;
