-- ============================================================================
-- Essai de 20261202_caisse_servi_at.sql, sur une base jetable sans réseau :
--   bash supabase/essais/jouer.sh <schema.sql> supabase/essais/20261202_caisse_servi_at.sql \
--     supabase/migrations/20261202_caisse_servi_at.sql \
--     supabase/migrations/20261202_caisse_servi_at.rollback.sql
-- Jamais sur la prod. Le parcours passe par les vraies fonctions de la caisse
-- et du KDS, sous les rôles serveur, cuisinier et patron (request.jwt.claims,
-- rôle authenticated), comme l'app.
-- ============================================================================
\set ON_ERROR_STOP 1
\pset pager off
set client_min_messages = warning;

\set salle   'a0000000-0000-4000-a000-000000000001'
\set cuisine 'a0000000-0000-4000-a000-000000000002'
\set patron  'a0000000-0000-4000-a000-000000000003'

create schema essai;
grant usage on schema essai to authenticated;
create table essai.resultats (n serial primary key, nom text not null, ok boolean, detail text);
create table essai.memo (cle text primary key, valeur text);

-- Se mettre dans la peau d'une personne (rôle authenticated et jeton simulé).
create function essai.comme(p_uid text) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, false);
  perform set_config('request.jwt.claim.sub', p_uid, false);
  perform set_config('role', 'authenticated', false);
end $f$;
grant execute on function essai.comme(text) to authenticated;

create function essai.verifier(p_nom text, p_ok boolean, p_detail text default null) returns void
language sql security definer as $f$
  insert into essai.resultats (nom, ok, detail) values (p_nom, p_ok, p_detail);
$f$;
grant execute on function essai.verifier(text, boolean, text) to authenticated;

create function essai.m(p_cle text) returns text language sql stable as $f$
  select valeur from essai.memo where cle = p_cle;
$f$;

-- Maison et personnes de l'essai.
insert into public.etablissements (id, nom) values ('etab-essai', 'Maison Essai');
insert into public.profiles (id, email, prenom, role, etablissement_ids, actif) values
  (:'salle',   'salle@essai.invalid',   'Salle',   'serveur',   array['etab-essai'], true),
  (:'cuisine', 'cuisine@essai.invalid', 'Cuisine', 'cuisinier', array['etab-essai'], true),
  (:'patron',  'patron@essai.invalid',  'Patron',  'patron',    array['etab-essai'], true);

-- ----------------------------------------------------------------------------
-- 0. Avant la migration : un ticket servi « à l'ancienne », encaissé et scellé.
-- ----------------------------------------------------------------------------
select essai.comme(:'salle') \g /dev/null
insert into public.caisse_tickets (etablissement_id, statut, ouvert_par, test)
values ('etab-essai', 'ouvert', :'salle', false) returning id as t0 \gset
insert into public.caisse_lignes (ticket_id, libelle, quantite, prix_unitaire, suite, statut)
values (:'t0', 'Velouté', 1, 14, 1, 'en_attente') returning id as t0_l1 \gset
select public.caisse_envoyer_bon(:'t0', 1) \g /dev/null
update public.caisse_lignes set statut = 'servi' where id = :'t0_l1';
select public.caisse_encaisser(:'t0', '[{"moyen":"especes","montant":14,"recu":14}]'::jsonb) \g /dev/null
reset role;
insert into essai.memo
select 't0_contenu', public.caisse_contenu_ticket(t) from public.caisse_tickets t where id = :'t0'
union all select 't0_empreinte', empreinte from public.caisse_tickets where id = :'t0'
union all select 't0_numero', numero::text from public.caisse_tickets where id = :'t0';

-- ----------------------------------------------------------------------------
-- 1. Migration, jouée deux fois (rejouable).
-- ----------------------------------------------------------------------------
begin;
\i :migration
commit;
begin;
\i :migration
commit;

select essai.verifier('migration rejouée deux fois sans erreur', true) \g /dev/null
select essai.verifier('ticket scellé d''avant : contenu de l''empreinte inchangé',
  public.caisse_contenu_ticket(t) = essai.m('t0_contenu'), 'numéro ' || coalesce(essai.m('t0_numero'), 'aucun'))
  from public.caisse_tickets t where id = :'t0' \g /dev/null
select essai.verifier('ticket scellé d''avant : empreinte inchangée',
  empreinte is not distinct from essai.m('t0_empreinte'), coalesce(left(empreinte, 12), 'sans empreinte'))
  from public.caisse_tickets where id = :'t0' \g /dev/null
select essai.verifier('aucune reprise : une ligne servie d''avant garde servi_at vide',
  servi_at is null and statut = 'servi', statut) from public.caisse_lignes where id = :'t0_l1' \g /dev/null
select essai.verifier('ordre des déclencheurs : servi_at après les gardes, avant updated_at',
  (select bool_and(tgname < 'trg_caisse_ligne_servi_at') from pg_trigger
    where tgrelid = 'public.caisse_lignes'::regclass and not tgisinternal and tgname like 'trg_caisse_ligne_garde%')
  and 'trg_caisse_ligne_servi_at' < 'trg_caisse_lignes_updated_at') \g /dev/null
select essai.verifier('droits : ni anon ni authenticated n''exécutent les deux fonctions',
  not has_function_privilege('anon', 'public.caisse_ligne_servi_at()', 'execute')
  and not has_function_privilege('authenticated', 'public.caisse_ligne_servi_at()', 'execute')
  and not has_function_privilege('anon', 'public.caisse_ticket_cloture_avis()', 'execute')
  and not has_function_privilege('authenticated', 'public.caisse_ticket_cloture_avis()', 'execute')) \g /dev/null

-- ----------------------------------------------------------------------------
-- 2. Parcours complet sans « Servi » sur deux lignes : table de trois tours.
-- ----------------------------------------------------------------------------
select essai.comme(:'salle') \g /dev/null
insert into public.caisse_tickets (etablissement_id, statut, ouvert_par, test)
values ('etab-essai', 'ouvert', :'salle', false) returning id as t1 \gset
insert into public.caisse_lignes (ticket_id, libelle, quantite, prix_unitaire, suite, statut, servi_at)
values (:'t1', 'Velouté', 2, 14, 1, 'en_attente', '2000-01-01') returning id as l_veloute \gset
insert into public.caisse_lignes (ticket_id, libelle, quantite, prix_unitaire, suite, statut)
values (:'t1', 'Croûte', 1, 24, 1, 'en_attente') returning id as l_croute \gset
insert into public.caisse_lignes (ticket_id, libelle, quantite, prix_unitaire, suite, statut)
values (:'t1', 'Tarte', 1, 9, 2, 'en_attente') returning id as l_tarte \gset
select public.caisse_envoyer_bon(:'t1', 1) \g /dev/null
reset role;
select essai.verifier('insertion : servi_at écrit par l''appelant ignoré', servi_at is null)
  from public.caisse_lignes where id = :'l_veloute' \g /dev/null

select essai.comme(:'cuisine') \g /dev/null
select id as k_veloute from public.kds_order_items where ls_line_key = 'caisse:' || :'l_veloute' \gset
select id as k_croute  from public.kds_order_items where ls_line_key = 'caisse:' || :'l_croute' \gset
select public.kds_bump_item(:'k_veloute', true) \g /dev/null
reset role;
insert into essai.memo select 'pret_veloute', pret_at::text from public.caisse_lignes where id = :'l_veloute';
select essai.verifier('plat coché au KDS : pret_at posé, un avis à envoyer, aucune heure de service',
  l.pret_at is not null and l.servi_at is null and l.statut = 'envoye'
  and (select count(*) from public.caisse_prets_avis a where a.ligne_id = l.id and a.etat = 'a_envoyer') = 1)
  from public.caisse_lignes l where l.id = :'l_veloute' \g /dev/null

-- Rejeu du même geste (reconnexion de la tablette de la cuisine).
select essai.comme(:'cuisine') \g /dev/null
select public.kds_bump_item(:'k_veloute', true) \g /dev/null
reset role;
select essai.verifier('rejeu du coche : pret_at inchangé, pas de second avis',
  l.pret_at::text = essai.m('pret_veloute')
  and (select count(*) from public.caisse_prets_avis a where a.ligne_id = l.id) = 1)
  from public.caisse_lignes l where l.id = :'l_veloute' \g /dev/null

select essai.comme(:'cuisine') \g /dev/null
select public.kds_bump_item(:'k_croute', true) \g /dev/null

-- La salle confirme « Servi » sur la croûte seulement (geste facultatif).
select essai.comme(:'salle') \g /dev/null
reset role;
insert into essai.memo values ('avant_servi', clock_timestamp()::text);
select essai.comme(:'salle') \g /dev/null
update public.caisse_lignes set statut = 'servi' where id = :'l_croute';
reset role;
insert into essai.memo select 'servi_croute', servi_at::text from public.caisse_lignes where id = :'l_croute';
select essai.verifier('« Servi » confirmé par la salle : servi_at posé par la base, à l''heure du geste',
  servi_at is not null and servi_at >= essai.m('avant_servi')::timestamptz and servi_at <= clock_timestamp())
  from public.caisse_lignes where id = :'l_croute' \g /dev/null

select essai.comme(:'salle') \g /dev/null
update public.caisse_lignes set servi_at = '2000-01-01' where id in (:'l_croute', :'l_veloute');
reset role;
select essai.verifier('écriture directe de servi_at ignorée, sans erreur',
  (select servi_at::text from public.caisse_lignes where id = :'l_croute') = essai.m('servi_croute')
  and (select servi_at from public.caisse_lignes where id = :'l_veloute') is null) \g /dev/null

select essai.comme(:'salle') \g /dev/null
update public.caisse_lignes set statut = 'envoye' where id = :'l_croute';
reset role;
select essai.verifier('« Servi » retiré : servi_at retiré', servi_at is null)
  from public.caisse_lignes where id = :'l_croute' \g /dev/null
select essai.comme(:'salle') \g /dev/null
update public.caisse_lignes set statut = 'servi' where id = :'l_croute';
reset role;
insert into essai.memo select 'servi_croute_2', servi_at::text from public.caisse_lignes where id = :'l_croute';
select essai.verifier('« Servi » confirmé de nouveau : nouvelle heure',
  servi_at > essai.m('servi_croute')::timestamptz) from public.caisse_lignes where id = :'l_croute' \g /dev/null

-- L'avis de la croûte est parti (simulé) : la clôture ne doit pas le toucher.
update public.caisse_prets_avis set etat = 'envoye', traite_at = clock_timestamp() where ligne_id = :'l_croute';
insert into essai.memo select 'avis_croute_traite', traite_at::text from public.caisse_prets_avis where ligne_id = :'l_croute';

-- La salle réclame la suite : aucune heure de service n'en sort.
select essai.comme(:'salle') \g /dev/null
select public.caisse_reclamer_suite(:'t1', 2) \g /dev/null
reset role;
select essai.verifier('suite réclamée : la tarte part, aucune heure de service posée',
  (select statut = 'envoye' and reclame_at is not null and servi_at is null from public.caisse_lignes where id = :'l_tarte')
  and (select servi_at is null and statut = 'envoye' from public.caisse_lignes where id = :'l_veloute')) \g /dev/null

select essai.comme(:'cuisine') \g /dev/null
select id as k_tarte from public.kds_order_items where ls_line_key = 'caisse:' || :'l_tarte' and active order by created_at desc limit 1 \gset
select public.kds_bump_item(:'k_tarte', true) \g /dev/null
reset role;
insert into essai.memo select 'pret_tarte', pret_at::text from public.caisse_lignes where id = :'l_tarte';
insert into essai.memo select 'avis_t1', count(*)::text from public.caisse_prets_avis where ticket_id = :'t1';
select essai.verifier('dessert coché : deux avis vivants avant la clôture (velouté, tarte)',
  (select count(*) from public.caisse_prets_avis where ticket_id = :'t1' and etat = 'a_envoyer') = 2) \g /dev/null

-- Encaissement sans avoir touché à « Servi » sur le velouté ni la tarte.
select essai.comme(:'salle') \g /dev/null
select public.caisse_encaisser(:'t1', '[{"moyen":"especes","montant":61,"recu":61}]'::jsonb) \g /dev/null
reset role;
select essai.verifier('clôture : ticket encaissé', statut = 'encaisse') from public.caisse_tickets where id = :'t1' \g /dev/null
select essai.verifier('clôture : avis encore à envoyer annulés, avec leur heure de traitement',
  bool_and(etat = 'annule' and traite_at is not null), string_agg(etat, ', '))
  from public.caisse_prets_avis where ligne_id in (:'l_veloute', :'l_tarte') \g /dev/null
select essai.verifier('clôture : un avis déjà envoyé reste tel quel',
  etat = 'envoye' and traite_at::text = essai.m('avis_croute_traite'), etat)
  from public.caisse_prets_avis where ligne_id = :'l_croute' \g /dev/null
select essai.verifier('clôture sans confirmation : aucune heure de service fabriquée',
  (select bool_and(servi_at is null and statut = 'envoye') from public.caisse_lignes where id in (:'l_veloute', :'l_tarte'))
  and (select servi_at::text from public.caisse_lignes where id = :'l_croute') = essai.m('servi_croute_2')) \g /dev/null

-- Reconnexion de la cuisine après la clôture : sa file rejoue des gestes.
select set_config('essai.k_veloute', :'k_veloute', false) \g /dev/null
select set_config('essai.k_tarte', :'k_tarte', false) \g /dev/null
select essai.comme(:'cuisine') \g /dev/null
do $r$
declare e text := '';
begin
  begin perform public.kds_bump_item(current_setting('essai.k_tarte')::uuid, false); exception when others then e := e || ' décocher la tarte : ' || sqlerrm || ' ;'; end;
  begin perform public.kds_bump_item(current_setting('essai.k_tarte')::uuid, true); exception when others then e := e || ' cocher la tarte : ' || sqlerrm || ' ;'; end;
  begin perform public.kds_bump_item(current_setting('essai.k_veloute')::uuid, true); exception when others then e := e || ' recocher le velouté : ' || sqlerrm || ' ;'; end;
  perform essai.verifier('rejeu après clôture : réponse du KDS (information)', true, coalesce(nullif(e, ''), 'gestes acceptés sans erreur'));
end $r$;
reset role;
select essai.verifier('rejeu après clôture : heures de prêt inchangées, aucun avis ressuscité',
  (select pret_at::text from public.caisse_lignes where id = :'l_tarte') = essai.m('pret_tarte')
  and (select pret_at::text from public.caisse_lignes where id = :'l_veloute') = essai.m('pret_veloute')
  and (select count(*) from public.caisse_prets_avis where ticket_id = :'t1')::text = essai.m('avis_t1')
  and not exists (select 1 from public.caisse_prets_avis where ticket_id = :'t1' and etat = 'a_envoyer')) \g /dev/null

-- ----------------------------------------------------------------------------
-- 3. Prépaiement : encaissé avant que la cuisine ait fini.
-- ----------------------------------------------------------------------------
select essai.comme(:'salle') \g /dev/null
insert into public.caisse_tickets (etablissement_id, statut, ouvert_par, test)
values ('etab-essai', 'ouvert', :'salle', false) returning id as t2 \gset
insert into public.caisse_lignes (ticket_id, libelle, quantite, prix_unitaire, suite, statut)
values (:'t2', 'Rösti', 1, 22, 1, 'en_attente') returning id as l_rosti \gset
select public.caisse_envoyer_bon(:'t2', 1) \g /dev/null
select public.caisse_encaisser(:'t2', '[{"moyen":"especes","montant":22,"recu":22}]'::jsonb) \g /dev/null
select essai.comme(:'cuisine') \g /dev/null
select id as k_rosti from public.kds_order_items where ls_line_key = 'caisse:' || :'l_rosti' \gset
select set_config('essai.k_rosti', :'k_rosti', false) \g /dev/null
do $r$
declare e text := '';
begin
  begin perform public.kds_bump_item(current_setting('essai.k_rosti')::uuid, true); exception when others then e := sqlerrm; end;
  perform essai.verifier('prépaiement : réponse du KDS au plat coché (information)', true, coalesce(nullif(e, ''), 'geste accepté sans erreur'));
end $r$;
reset role;
select essai.verifier('prépaiement : ni heure de prêt ni avis, préparation inconnue',
  pret_at is null and servi_at is null
  and not exists (select 1 from public.caisse_prets_avis where ticket_id = :'t2'))
  from public.caisse_lignes where id = :'l_rosti' \g /dev/null

-- ----------------------------------------------------------------------------
-- 4. Paiement partiel : le ticket reste ouvert, l'alerte reste vivante.
-- ----------------------------------------------------------------------------
select essai.comme(:'salle') \g /dev/null
insert into public.caisse_tickets (etablissement_id, statut, ouvert_par, test)
values ('etab-essai', 'ouvert', :'salle', false) returning id as t3 \gset
insert into public.caisse_lignes (ticket_id, libelle, quantite, prix_unitaire, suite, statut)
values (:'t3', 'Filet de féra', 2, 32, 1, 'en_attente') returning id as l_fera \gset
select public.caisse_envoyer_bon(:'t3', 1) \g /dev/null
select essai.comme(:'cuisine') \g /dev/null
select id as k_fera from public.kds_order_items where ls_line_key = 'caisse:' || :'l_fera' \gset
select public.kds_bump_item(:'k_fera', true) \g /dev/null
select essai.comme(:'salle') \g /dev/null
select set_config('essai.t3', :'t3', false) \g /dev/null
do $r$
declare e text := '';
begin
  begin
    insert into public.caisse_paiements (ticket_id, moyen, montant) values (current_setting('essai.t3')::uuid, 'especes', 20);
  exception when others then e := sqlerrm; end;
  perform essai.verifier('paiement partiel : écriture d''un acompte (information)', true, coalesce(nullif(e, ''), 'acompte écrit'));
end $r$;
reset role;
select essai.verifier('paiement partiel : ticket ouvert, avis vivant, aucune heure de service',
  (select statut = 'ouvert' from public.caisse_tickets where id = :'t3')
  and (select servi_at is null from public.caisse_lignes where id = :'l_fera')
  and exists (select 1 from public.caisse_prets_avis where ticket_id = :'t3' and etat = 'a_envoyer')) \g /dev/null

-- ----------------------------------------------------------------------------
-- 5. Annulation et suppression.
--    caisse_annuler_ticket n'annule qu'un ticket encaissé : ses avis sont
--    déjà soldés à l'encaissement. Un ticket ouvert disparaît par une
--    suppression (caisseService.supprimerTicket, fusion de tickets) : ses avis
--    partent avec lui (clé étrangère en cascade).
-- ----------------------------------------------------------------------------
select essai.comme(:'patron') \g /dev/null
do $r$
declare e text := '';
begin
  begin perform public.caisse_annuler_ticket(current_setting('essai.t3')::uuid, 'essai'); exception when others then e := sqlerrm; end;
  perform essai.verifier('annulation d''un ticket ouvert : refusée par la caisse (information)', e <> '', coalesce(nullif(e, ''), 'annulé'));
end $r$;

select essai.comme(:'salle') \g /dev/null
insert into public.caisse_tickets (etablissement_id, statut, ouvert_par, test)
values ('etab-essai', 'ouvert', :'salle', false) returning id as t5 \gset
insert into public.caisse_lignes (ticket_id, libelle, quantite, prix_unitaire, suite, statut)
values (:'t5', 'Risotto', 1, 28, 1, 'en_attente') returning id as l_risotto \gset
select public.caisse_envoyer_bon(:'t5', 1) \g /dev/null
select essai.comme(:'cuisine') \g /dev/null
select id as k_risotto from public.kds_order_items where ls_line_key = 'caisse:' || :'l_risotto' \gset
select public.kds_bump_item(:'k_risotto', true) \g /dev/null
select essai.comme(:'salle') \g /dev/null
select public.caisse_encaisser(:'t5', '[{"moyen":"especes","montant":28,"recu":28}]'::jsonb) \g /dev/null
select essai.comme(:'patron') \g /dev/null
select public.caisse_annuler_ticket(:'t5', 'essai') \g /dev/null
reset role;
select essai.verifier('ticket encaissé puis annulé : avis soldés, aucune heure de service',
  t.statut = 'annule'
  and not exists (select 1 from public.caisse_prets_avis a where a.ticket_id = t.id and a.etat = 'a_envoyer')
  and (select servi_at is null and statut = 'envoye' from public.caisse_lignes where id = :'l_risotto'),
  'statut du ticket : ' || t.statut)
  from public.caisse_tickets t where t.id = :'t5' \g /dev/null

select essai.comme(:'patron') \g /dev/null
do $r$
declare e text := '';
begin
  begin delete from public.caisse_tickets where id = current_setting('essai.t3')::uuid; exception when others then e := sqlerrm; end;
  perform essai.verifier('suppression d''un ticket ouvert déjà envoyé : réponse (information)', true, coalesce(nullif(e, ''), 'supprimé'));
end $r$;
reset role;
select essai.verifier('suppression : aucun avis vivant ne survit à son ticket',
  case when exists (select 1 from public.caisse_tickets where id = :'t3')
       then exists (select 1 from public.caisse_prets_avis where ticket_id = :'t3' and etat = 'a_envoyer')
       else not exists (select 1 from public.caisse_prets_avis where ticket_id = :'t3') end,
  case when exists (select 1 from public.caisse_tickets where id = :'t3') then 'ticket gardé, avis vivant' else 'ticket et avis supprimés' end) \g /dev/null

-- ----------------------------------------------------------------------------
-- 6. Aucun appel sortant n'a été mis en file.
-- ----------------------------------------------------------------------------
select essai.verifier('aucun appel réseau en file (net.http_request_queue vide)',
  (select count(*) from net.http_request_queue) = 0) \g /dev/null

-- ----------------------------------------------------------------------------
-- 7. Inverse, puis nouvelle application.
-- ----------------------------------------------------------------------------
begin;
\i :inverse
commit;
select essai.verifier('inverse : déclencheurs et fonctions retirés, colonne gardée',
  not exists (select 1 from pg_trigger where tgname in ('trg_caisse_ligne_servi_at', 'trg_caisse_ticket_cloture_avis'))
  and to_regprocedure('public.caisse_ligne_servi_at()') is null
  and to_regprocedure('public.caisse_ticket_cloture_avis()') is null
  and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'caisse_lignes' and column_name = 'servi_at')) \g /dev/null

select essai.comme(:'salle') \g /dev/null
insert into public.caisse_tickets (etablissement_id, statut, ouvert_par, test)
values ('etab-essai', 'ouvert', :'salle', false) returning id as t4 \gset
insert into public.caisse_lignes (ticket_id, libelle, quantite, prix_unitaire, suite, statut)
values (:'t4', 'Salade', 1, 16, 1, 'en_attente') returning id as l_salade \gset
select public.caisse_envoyer_bon(:'t4', 1) \g /dev/null
update public.caisse_lignes set statut = 'servi' where id = :'l_salade';
reset role;
select essai.verifier('après l''inverse : « Servi » ne pose plus d''heure, la caisse marche',
  servi_at is null and statut = 'servi') from public.caisse_lignes where id = :'l_salade' \g /dev/null

begin;
\i :migration
commit;
select essai.comme(:'salle') \g /dev/null
update public.caisse_lignes set statut = 'envoye' where id = :'l_salade';
update public.caisse_lignes set statut = 'servi' where id = :'l_salade';
reset role;
select essai.verifier('migration appliquée de nouveau après l''inverse : servi_at reposé',
  servi_at is not null) from public.caisse_lignes where id = :'l_salade' \g /dev/null

-- ----------------------------------------------------------------------------
-- Résultats
-- ----------------------------------------------------------------------------
\pset format aligned
\pset border 1
\pset null '-'
select n, case when ok then 'OK' else 'ÉCHEC' end as res, nom, detail from essai.resultats order by n;
select count(*) filter (where ok is not true) = 0 as tout_ok,
       count(*) as total, count(*) filter (where ok) as reussis from essai.resultats \gset
\echo :reussis / :total
\if :tout_ok
  \echo 'ESSAI RÉUSSI'
\else
  \echo 'ESSAI EN ÉCHEC'
  do $f$ begin raise exception 'essai en échec'; end $f$;
\endif
