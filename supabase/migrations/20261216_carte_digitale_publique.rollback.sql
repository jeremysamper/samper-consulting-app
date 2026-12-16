-- ============================================================================
-- Retour arrière de 20261216_carte_digitale_publique.sql
--
-- À jouer après le retrait du front du lot 3b (page /menu/, choix de la
-- destination « La carte digitale », réglage de l'identité) : il lit la
-- colonne identite et écrit le type carte_digitale.
--
-- Refuse de tourner tant qu'un lien est de type carte_digitale : le repasser
-- d'abord en adresse web dans Réglages (l'historique garde l'ancienne cible).
-- Perte : les identités choisies (colonne identite).
-- qr_resoudre reprend le corps de 20261216_qr_maintenance.sql, à l'octet près.
-- Idempotent.
-- ============================================================================

do $garde$
begin
  if exists (select 1 from public.qr_liens where type_cible <> 'url') then
    raise exception 'Retour arrière refusé : un lien permanent mène encore à la carte digitale ; le repasser en adresse web d''abord'
      using errcode = '55000';
  end if;
end $garde$;

drop function if exists public.carte_digitale_publique(text, text);

-- Résolution : corps de 20261216_qr_maintenance.sql.
create or replace function public.qr_resoudre(
  p_espace  text,
  p_code    text,
  p_compter boolean default true,
  p_source  text default 'qr'
)
returns jsonb
language plpgsql
volatile
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_espace text := lower(p_espace);
  v_code   text := lower(p_code);
  v_etab   text;
  v_site   text;
  v_actif  boolean;
  v_lien   public.qr_liens%rowtype;
begin
  if p_source is null or p_source not in ('qr', 'carte') then
    raise exception 'Source de passage inconnue' using errcode = '22023';
  end if;

  if not public.qr_mot_valide(v_espace) or not public.qr_mot_valide(v_code) then
    return jsonb_build_object('statut', 'introuvable');
  end if;

  select e.etablissement_id, e.site_officiel, coalesce(et.actif, true)
    into v_etab, v_site, v_actif
    from public.espaces_publics e
    join public.etablissements et on et.id = e.etablissement_id
   where e.espace = v_espace;
  if v_etab is null then
    return jsonb_build_object('statut', 'introuvable');
  end if;

  select l.* into v_lien
    from public.qr_liens l
   where l.etablissement_id = v_etab and l.code = v_code;
  if v_lien.id is null then
    return jsonb_strip_nulls(jsonb_build_object('statut', 'introuvable', 'site', v_site));
  end if;

  if not v_lien.actif or not v_actif or v_lien.type_cible <> 'url' or v_lien.cible_url is null then
    return jsonb_strip_nulls(jsonb_build_object('statut', 'inactif', 'site', v_site));
  end if;

  if v_lien.maintenance then
    return jsonb_strip_nulls(jsonb_build_object('statut', 'maintenance', 'site', v_site));
  end if;

  if coalesce(p_compter, false) then
    insert into public.qr_passages as p (lien_id, etablissement_id, jour, source, nombre)
    values (v_lien.id, v_etab, public.qr_jour_zurich(now()), p_source, 1)
    on conflict (lien_id, etablissement_id, jour, source)
    do update set nombre = p.nombre + 1;
  end if;

  return jsonb_build_object('statut', 'ok', 'cible', v_lien.cible_url);
end;
$function$;

comment on function public.qr_resoudre(text, text, boolean, text) is
  'Résolution d''un lien permanent jouanet.com/q/<espace>/<code>, seule fonction exécutable par anon. Rend {statut: ok, cible} | {statut: inactif, site?} | {statut: maintenance, site?} | {statut: introuvable, site?}. Compte le passage (lien, jour de Zurich, source qr|carte) quand p_compter est vrai et le statut ok. Appel par POST.';

alter table public.qr_liens
  drop constraint if exists qr_liens_cible_carte_digitale;
alter table public.qr_liens
  drop constraint if exists qr_liens_type_cible;
alter table public.qr_liens
  add constraint qr_liens_type_cible check (type_cible in ('url'));
comment on column public.qr_liens.type_cible is null;

alter table public.espaces_publics
  drop constraint if exists espaces_publics_identite_forme;
alter table public.espaces_publics
  drop column if exists identite;

drop function if exists public.carte_digitale_identite_valide(jsonb);
