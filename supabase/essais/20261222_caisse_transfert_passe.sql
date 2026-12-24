-- ============================================================================
-- Essai de 20261222_caisse_transfert_passe.sql, sur une base jetable sans réseau :
--   bash supabase/essais/jouer.sh <schema.sql> supabase/essais/20261222_caisse_transfert_passe.sql \
--     supabase/migrations/20261222_caisse_transfert_passe.sql \
--     supabase/migrations/20261222_caisse_transfert_passe.rollback.sql
-- Jamais sur la prod.
-- ============================================================================
\set ON_ERROR_STOP 1
\pset pager off
set client_min_messages = warning;

\set salle 'a0000000-0000-4000-a000-000000000001'

create schema essai;
create table essai.resultats (n serial primary key, nom text not null, ok boolean);
create function essai.comme(p_uid text) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, false);
  perform set_config('request.jwt.claim.sub', p_uid, false);
  perform set_config('role', 'authenticated', false);
end $f$;

insert into public.etablissements (id, nom) values ('etab-essai', 'Maison Essai');
insert into public.profiles (id, email, prenom, role, etablissement_ids, actif) values
  (:'salle', 'salle@essai.invalid', 'Salle', 'serveur', array['etab-essai'], true);
insert into public.salle_tables (etablissement_id, nom) values ('etab-essai', '4') returning id as t4 \gset
insert into public.salle_tables (etablissement_id, nom) values ('etab-essai', '9') returning id as t9 \gset

begin;
\i :migration
commit;
begin;
\i :migration
commit;

-- Un bon fini, puis un bon ouvert, puis le transfert, fait par la salle.
select essai.comme(:'salle') \g /dev/null
insert into public.caisse_tickets (etablissement_id, table_id, statut, ouvert_par, test)
values ('etab-essai', :'t4', 'ouvert', :'salle', false) returning id as t \gset
insert into public.caisse_lignes (ticket_id, libelle, quantite, prix_unitaire, suite, statut)
values (:'t', 'Tartare', 1, 19, 1, 'en_attente');
select public.caisse_envoyer_bon(:'t', 1) \g /dev/null
reset role;
update public.kds_orders set completed_at = now() where ls_check_uuid like 'caisse:' || :'t' || ':%';
select essai.comme(:'salle') \g /dev/null
insert into public.caisse_lignes (ticket_id, libelle, quantite, prix_unitaire, suite, statut)
values (:'t', 'Truite', 1, 32, 2, 'en_attente');
select public.caisse_envoyer_bon(:'t', 2) \g /dev/null
update public.caisse_tickets set table_id = :'t9' where id = :'t';
reset role;

insert into essai.resultats (nom, ok)
select 'le bon ouvert suit la table 9', bool_and(table_no = '9') and count(*) = 1
  from public.kds_orders where ls_check_uuid like 'caisse:' || :'t' || ':%' and completed_at is null
union all
select 'le bon fini garde la table 4', bool_and(table_no = '4') and count(*) = 1
  from public.kds_orders where ls_check_uuid like 'caisse:' || :'t' || ':%' and completed_at is not null
union all
select 'aucun plat en double', count(*) = 2
  from public.kds_order_items i join public.kds_orders o on o.id = i.kds_order_id
 where o.ls_check_uuid like 'caisse:' || :'t' || ':%';

begin;
\i :inverse
commit;
insert into essai.resultats (nom, ok)
select 'inverse : le déclencheur est parti', not exists (select 1 from pg_trigger where tgname = 'trg_caisse_ticket_transfert_kds');

select nom, ok from essai.resultats order by n;
do $$ begin
  if exists (select 1 from essai.resultats where ok is not true) then raise exception 'essai en échec'; end if;
end $$;
