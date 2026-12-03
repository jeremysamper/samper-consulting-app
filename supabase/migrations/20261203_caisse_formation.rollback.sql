-- Retour arrière de 20261203_caisse_formation.sql (à jouer à la main, jamais
-- par supabase db push). Les maisons en formation repartent en mode normal :
-- leurs tickets de test restent et partent avec la purge de 24 heures.
begin;

drop function if exists public.caisse_formation_regler(text, boolean);

drop trigger if exists trg_caisse_ticket_formation on public.caisse_tickets;
drop function if exists public.caisse_ticket_formation();

-- Corps v6 de caisse_test_actif (20261110_caisse_v6.sql, section 3).
create or replace function public.caisse_test_actif(p_etablissement_id text, p_poste text, p_cle text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_action text;
  v_quand  timestamptz;
  v_cle    text;
begin
  if p_etablissement_id is null
     or nullif(btrim(coalesce(p_poste, '')), '') is null
     or nullif(btrim(coalesce(p_cle, '')), '') is null then
    return false;
  end if;
  select j.action, j.created_at, j.poste_cle into v_action, v_quand, v_cle
    from public.caisse_tests_journal j
   where j.etablissement_id = p_etablissement_id
     and j.poste = p_poste
     and j.action in ('entree', 'sortie')
   order by j.created_at desc, j.id desc
   limit 1;
  return coalesce(
    v_action = 'entree'
    and v_quand > now() - interval '24 hours'
    and v_cle = encode(sha256(convert_to(p_cle, 'UTF8')), 'hex'),
    false);
end;
$$;

revoke all on function public.caisse_test_actif(text, text, text) from public, anon, authenticated;

delete from public.caisse_tests_journal where action in ('formation_debut', 'formation_fin');
alter table public.caisse_tests_journal drop constraint if exists caisse_tests_journal_action_check;
alter table public.caisse_tests_journal
  add constraint caisse_tests_journal_action_check
  check (action in ('entree', 'sortie', 'purge'));

drop table if exists public.caisse_formation;

commit;
