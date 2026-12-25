-- Retour arrière de 20261225_connexion_masques_planning.sql : la connexion et
-- la borne ne lisent plus que connexion_masques. Les personnes masquées dans le
-- Planning s'affichent de nouveau. Aucune ligne n'est touchée. Rejouable.

create or replace function public.mode_pin_personne_visible(p_user_id text, p_etablissement_id text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select public.mode_pin_personne_admise(p_user_id, p_etablissement_id, null)
     and not exists (select 1 from public.connexion_masques m
                      where m.etablissement_id = p_etablissement_id and m.user_id = p_user_id);
$fn$;

revoke all on function public.mode_pin_personne_visible(text, text) from public, anon, authenticated, service_role;

comment on table public.planning_masques is
  'Personnes masquées du Planning & Pointage d''un établissement (affichage seulement). Réglé par le consultant et le patron.';
