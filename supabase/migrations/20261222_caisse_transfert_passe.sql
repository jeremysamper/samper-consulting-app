-- ============================================================================
-- Caisse : une table transférée garde son bon juste au passe (22.12.2026).
--
-- PAS ENCORE APPLIQUÉE. À jouer d'abord sur une base jetable sans réseau :
--   bash supabase/essais/jouer.sh <schema.sql> supabase/essais/20261222_caisse_transfert_passe.sql \
--     supabase/migrations/20261222_caisse_transfert_passe.sql supabase/migrations/20261222_caisse_transfert_passe.rollback.sql
-- puis hors service. Aucun essai sur la base de production.
--
-- Constat : kds_orders.table_no est écrit une fois, à l'envoi
-- (caisse_bon_interne). Un ticket déplacé d'une table à une autre
-- (caisse_tickets.table_id) gardait l'ancien numéro sur ses bons déjà partis :
-- le plat sortait vers la table quittée.
--
--   trg_caisse_ticket_transfert_kds : au changement de table d'un ticket
--     ouvert, ses bons encore ouverts prennent le libellé qu'aurait un envoi
--     neuf (même règle que caisse_bon_interne, 20261125_panel_lot01). Les bons
--     finis ou fermés gardent leur numéro : ils disent ce qui s'est passé.
--
-- Additive : aucune fonction existante n'est réécrite, le front déployé marche
-- avec ou sans ce fichier. Ne lève jamais : un transfert ne peut pas échouer
-- à cause du passe.
-- Inverse : 20261222_caisse_transfert_passe.rollback.sql
-- ============================================================================

set local lock_timeout = '3s';

-- SECURITY DEFINER : la salle déplace un ticket sans droit d'écriture sur
-- kds_orders, comme pour l'envoi d'un bon.
create or replace function public.caisse_ticket_transfert_kds()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
set lock_timeout = '300ms'
as $$
declare
  v_table_nom text;
  v_libelle   text;
begin
  begin
    select st.nom into v_table_nom
      from public.salle_tables st
     where st.id = new.table_id
       and st.etablissement_id = new.etablissement_id;

    if new.table_id is null and not new.test and new.retrait_numero is not null then
      v_libelle := public.caisse_libelle_retrait(false, new.retrait_numero, new.retrait_nom, new.a_emporter, new.retrait_heure);
    else
      v_libelle := case when new.test then 'TEST ' else '' end || coalesce(v_table_nom, 'Direct');
    end if;

    update public.kds_orders o
       set table_no = v_libelle
     where o.etablissement_id = new.etablissement_id
       and o.ls_check_uuid like 'caisse:' || new.id || ':%'
       and o.status = 'open'
       and o.completed_at is null
       and o.table_no is distinct from v_libelle;
  exception when others then
    raise warning 'caisse_ticket_transfert_kds: bons du ticket % laisses tels quels : %', new.id, sqlerrm;
  end;
  return null;
end;
$$;

revoke all on function public.caisse_ticket_transfert_kds() from public, anon, authenticated;

drop trigger if exists trg_caisse_ticket_transfert_kds on public.caisse_tickets;
create trigger trg_caisse_ticket_transfert_kds
  after update of table_id on public.caisse_tickets
  for each row
  when (new.statut = 'ouvert' and old.table_id is distinct from new.table_id)
  execute function public.caisse_ticket_transfert_kds();

comment on function public.caisse_ticket_transfert_kds() is
  'Caisse : au transfert d''un ticket ouvert, ses bons encore ouverts au passe prennent le numero de la nouvelle table. Ne leve jamais.';
