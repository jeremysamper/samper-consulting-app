-- ============================================================================
-- Retour arrière de 20261216_carte_digitale_publique_cible.sql
--
-- Remet la contrainte qr_liens_cible_carte_digitale (cible_url nulle pour
-- carte_digitale). Refuse de tourner tant qu'un lien carte_digitale garde une
-- adresse : le repasser en adresse web d'abord. Idempotent.
-- ============================================================================

do $garde$
begin
  if exists (select 1 from public.qr_liens where type_cible = 'carte_digitale' and cible_url is not null) then
    raise exception 'Retour arrière refusé : un lien carte_digitale garde une adresse ; le repasser en adresse web d''abord'
      using errcode = '55000';
  end if;
end $garde$;

alter table public.qr_liens
  drop constraint if exists qr_liens_cible_carte_digitale;
alter table public.qr_liens
  add constraint qr_liens_cible_carte_digitale check (type_cible <> 'carte_digitale' or cible_url is null);

comment on column public.qr_liens.type_cible is
  'url : le QR mène à cible_url ; carte_digitale : le QR mène à la version en ligne de la carte digitale de la maison (/menu/<espace>), cible_url nulle.';
