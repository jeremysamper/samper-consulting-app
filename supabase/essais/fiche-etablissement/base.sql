-- Essai de 20261226b_fiche_etablissement.sql, sur une base jetable seulement.
-- Lancé par jouer-base.sh. Tout tient dans une transaction annulée.
-- Variables psql : :migration et :inverse, les chemins des deux fichiers.
\set ON_ERROR_STOP on
set client_min_messages = warning;
begin;
\o /dev/null

create temp table resultats (n serial, cas text, attendu text, obtenu text, ok boolean) on commit drop;
create function pg_temp.verifier(p_cas text, p_attendu text, p_obtenu text) returns void language sql as $$
  insert into resultats (cas, attendu, obtenu, ok) values (p_cas, p_attendu, p_obtenu, p_attendu is not distinct from p_obtenu);
$$;

-- Joue une requête comme l'API : rôle authenticated et jeton de la personne.
create function pg_temp.comme(p_uid text, p_requete text) returns text language plpgsql as $$
declare
  v_retour text;
begin
  begin
    perform set_config('request.jwt.claims', jsonb_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', coalesce(p_uid, ''), true);
    perform set_config('role', case when p_uid is null then 'anon' else 'authenticated' end, true);
    execute p_requete into v_retour;
  exception when others then
    v_retour := 'refus ' || sqlstate || ' ' || sqlerrm;
  end;
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
  return v_retour;
end;
$$;
create function pg_temp.enregistrer(p_uid text, p_etab text, p_fiche jsonb) returns text language sql as $$
  select pg_temp.comme(p_uid, format('select public.etablissement_fiche_enregistrer(%L, %L::jsonb)', p_etab, p_fiche));
$$;
create function pg_temp.legal(p_etab text) returns jsonb language sql as $$
  select config -> 'legal' from public.caisse_reglages where etablissement_id = p_etab;
$$;

-- ── Jeu d'essai ─────────────────────────────────────────────────────────────
insert into public.etablissements (id, nom, type, actif, adresse, tel, email, notes, modules_actifs) values
  ('ouvert', 'Ouvert', 'Restaurant', true, 'Rue du Lac 3, 1950 Sion', '+41 27 000 00 01', 'a@essai.ch', '  Mission en cours ', array['caisse']),
  ('caisse', 'Caisse seule', 'Restaurant', true, null, null, null, '   ', null),
  ('ferme', 'Fermé', 'Restaurant', false, 'Rue Close 1, 1950 Sion', null, null, null, null),
  ('autre', 'Autre', 'Restaurant', true, null, null, null, null, null);
set local session_replication_role = replica;
insert into public.profiles (id, email, prenom, nom, role, etablissement_ids, actif) values
  ('00000000-0000-4000-8000-000000000001', 'c@essai', 'Consultant', 'C', 'consultant', array['ouvert'], true),
  ('00000000-0000-4000-8000-000000000002', 'p@essai', 'Patron', 'Deux', 'patron', array['ouvert', 'ferme', 'caisse'], true),
  ('00000000-0000-4000-8000-000000000003', 'q@essai', 'Resp', 'Cuisine', 'resp_cuisine', array['ouvert', 'caisse'], true),
  ('00000000-0000-4000-8000-000000000004', 's@essai', 'Serveur', 'Ouvert', 'serveur', array['ouvert'], true),
  ('00000000-0000-4000-8000-000000000005', 'd@essai', 'Compte', 'Coupe', 'patron', array['ouvert'], false),
  ('00000000-0000-4000-8000-000000000006', 'e@essai', 'Patron', 'Sans droit', 'patron', array['ouvert'], true);
insert into public.permissions_utilisateurs (user_id, perms) values ('00000000-0000-4000-8000-000000000006', '{"manage:factures_groupes": false}');
set local session_replication_role = origin;
insert into public.caisse_reglages (etablissement_id, config) values
  ('caisse', '{"grille": "dense", "pourboires": {"mode": "x"}, "legal": {"raison_sociale": "Caisse SA", "adresse": "Rue Haute 9", "localite": "1000 Lausanne", "numero_tva": "CHE-123.456.788 TVA"}}');

\set consultant '''00000000-0000-4000-8000-000000000001'''
\set patron '''00000000-0000-4000-8000-000000000002'''
\set resp '''00000000-0000-4000-8000-000000000003'''
\set serveur '''00000000-0000-4000-8000-000000000004'''
\set coupe '''00000000-0000-4000-8000-000000000005'''
\set sansdroit '''00000000-0000-4000-8000-000000000006'''

-- ── A. Avant : les défauts existent ─────────────────────────────────────────
select pg_temp.verifier('A1 avant, le serveur lit les notes du consultant', '  Mission en cours ',
  pg_temp.comme(:serveur, $$select notes from public.etablissements where id = 'ouvert'$$));
select pg_temp.verifier('A2 avant, le patron ne change pas l''adresse', '0',
  pg_temp.comme(:patron, $$with u as (update public.etablissements set adresse = 'x' where id = 'ouvert' returning 1) select count(*) from u$$));
create temp table avant on commit drop as
  select 'e:' || id as cle, to_jsonb(e) - 'notes' - 'updated_at' as v from public.etablissements e
  union all select 'c:' || etablissement_id, to_jsonb(c) - 'updated_at' from public.caisse_reglages c;

-- ── B. La migration, deux fois ──────────────────────────────────────────────
\i :migration
\i :migration
select pg_temp.verifier('B1 hors notes, aucune donnée ne change à la pose', '0',
  (select count(*)::text from avant a full join (
     select 'e:' || id as cle, to_jsonb(e) - 'notes' - 'updated_at' as v from public.etablissements e
     union all select 'c:' || etablissement_id, to_jsonb(c) - 'updated_at' from public.caisse_reglages c) p using (cle)
    where a.v is distinct from p.v));
select pg_temp.verifier('B2 la note est à part, la colonne est vide', 'Mission en cours / vide',
  (select (select notes from public.etablissement_notes where etablissement_id = 'ouvert') || ' / ' || coalesce(e.notes, 'vide') from public.etablissements e where e.id = 'ouvert'));
select pg_temp.verifier('B3 une note faite d''espaces n''est pas déplacée', '1', (select count(*)::text from public.etablissement_notes));
select pg_temp.verifier('B4 droits des fonctions : deux ouvertes aux personnes connectées, aucune au public', 'etablissement_fiche_enregistrer,etablissement_fiche_lire',
  (select string_agg(p.proname, ',' order by p.proname) from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('etablissement_fiche_enregistrer', 'etablissement_fiche_lire', 'etablissement_fiche_role', 'etablissement_fiche_texte', 'identite_legale', 'caisse_reglages_identite', 'etablissement_notes_a_part')
      and has_function_privilege('authenticated', p.oid, 'execute')));
select pg_temp.verifier('B5 aucune fonction ouverte à anon', '0',
  (select count(*)::text from pg_proc p where p.pronamespace = 'public'::regnamespace
      and (p.proname like 'etablissement\_fiche%' or p.proname in ('identite_legale', 'caisse_reglages_identite', 'etablissement_notes_a_part'))
      and has_function_privilege('anon', p.oid, 'execute')));
select pg_temp.verifier('B6 la table des notes n''a aucun droit pour l''API', 'false false',
  has_any_column_privilege('authenticated', 'public.etablissement_notes', 'select,insert,update')::text || ' ' || has_any_column_privilege('anon', 'public.etablissement_notes', 'select,insert,update')::text);

-- ── C. Notes ────────────────────────────────────────────────────────────────
select pg_temp.verifier('C1 le serveur ne lit plus la note', null, pg_temp.comme(:serveur, $$select notes from public.etablissements where id = 'ouvert'$$));
select pg_temp.verifier('C2 personne ne lit la table, consultant compris', 'refus 42501 permission denied for table etablissement_notes', pg_temp.comme(:consultant, 'select count(*) from public.etablissement_notes'));
select pg_temp.verifier('C3 le consultant lit sa note par la fiche', 'Mission en cours', pg_temp.comme(:consultant, $$select public.etablissement_fiche_lire('ouvert') ->> 'notes'$$));
select pg_temp.verifier('C4 le patron ne la reçoit pas', null, pg_temp.comme(:patron, $$select public.etablissement_fiche_lire('ouvert') ->> 'notes'$$));
select pg_temp.verifier('C5 une ancienne session du consultant écrit une note dans la ligne', 'ouvert',
  pg_temp.comme(:consultant, $$insert into public.etablissements (id, nom, notes) values ('ouvert', 'Ouvert', 'Ancienne session') on conflict (id) do update set nom = excluded.nom, notes = excluded.notes returning id$$));
select pg_temp.verifier('C5b la note part à part, la colonne reste vide', 'Ancienne session / vide',
  (select n.notes || ' / ' || coalesce(e.notes, 'vide') from public.etablissements e join public.etablissement_notes n on n.etablissement_id = e.id where e.id = 'ouvert'));
select pg_temp.comme(:consultant, $$insert into public.etablissements (id, nom, notes) values ('ouvert', 'Ouvert', null) on conflict (id) do update set notes = excluded.notes returning id$$);
select pg_temp.verifier('C6 une ancienne session qui renvoie une note vide n''efface rien', 'Ancienne session',
  (select notes from public.etablissement_notes where etablissement_id = 'ouvert'));

-- ── D. Qui a la fiche en main ───────────────────────────────────────────────
select pg_temp.verifier('D1 responsable de cuisine : lecture refusée', 'refus 42501 DROIT_REFUSE', pg_temp.comme(:resp, $$select public.etablissement_fiche_lire('ouvert')$$));
select pg_temp.verifier('D2 serveur : écriture refusée', 'refus 42501 DROIT_REFUSE', pg_temp.enregistrer(:serveur, 'ouvert', '{"tel": "1"}'));
select pg_temp.verifier('D3 compte désactivé : refusé', 'refus 42501 DROIT_REFUSE', pg_temp.enregistrer(:coupe, 'ouvert', '{"tel": "1"}'));
select pg_temp.verifier('D4 patron d''ailleurs : refusé', 'refus 42501 DROIT_REFUSE', pg_temp.enregistrer(:patron, 'autre', '{"tel": "1"}'));
select pg_temp.verifier('D5 patron, établissement désactivé : refusé', 'refus 42501 DROIT_REFUSE', pg_temp.enregistrer(:patron, 'ferme', '{"tel": "1"}'));
select pg_temp.verifier('D6 consultant, établissement désactivé et non rattaché : admis', '+41 1',
  pg_temp.enregistrer(:consultant, 'ferme', '{"tel": "+41 1"}')::jsonb #>> '{etablissement,tel}');
select pg_temp.verifier('D7 établissement inconnu : refusé même au consultant', 'refus 42501 DROIT_REFUSE', pg_temp.enregistrer(:consultant, 'rien', '{"tel": "1"}'));
select pg_temp.verifier('D8 sans session : refusé', 'refus 42501 permission denied for function etablissement_fiche_lire', pg_temp.comme(null, $$select public.etablissement_fiche_lire('ouvert')$$));
select pg_temp.verifier('D9 un patron à qui les devis sont fermés garde sa fiche', '+41 2',
  pg_temp.enregistrer(:sansdroit, 'ouvert', '{"tel": "+41 2"}')::jsonb #>> '{etablissement,tel}');
select pg_temp.verifier('D10 le patron : nom, type, couleur, modules et notes refusés', '5',
  (select count(*)::text from unnest(array['nom', 'type', 'couleur', 'modules_actifs', 'notes']) k
    where pg_temp.enregistrer(:patron, 'ouvert', jsonb_build_object(k, null, 'tel', 'volé')) = 'refus 42501 DROIT_REFUSE'));
select pg_temp.verifier('D11 rien n''a changé après ces refus', '+41 2 / Ouvert', (select tel || ' / ' || nom from public.etablissements where id = 'ouvert'));
select pg_temp.verifier('D12 actif et id ne passent pas par la fiche', 'refus 22023 CHAMP_REFUSE', pg_temp.enregistrer(:consultant, 'ouvert', '{"actif": false}'));
select pg_temp.verifier('D13 la table reste fermée au patron', '0',
  pg_temp.comme(:patron, $$with u as (update public.etablissements set nom = 'x' where id = 'ouvert' returning 1) select count(*) from u$$));

-- ── E. Une saisie, tous les documents ───────────────────────────────────────
create temp table retour on commit drop as select pg_temp.enregistrer(:patron, 'ouvert', jsonb_build_object(
  'adresse', 'Rue du Lac 4, 1950 Sion', 'tel', ' +41 27 111 11 11 ', 'email', 'b@essai.ch', 'heures_semaine', 43.5,
  'raison_sociale', 'Ouvert Sàrl', 'rue', 'Rue du Lac', 'numero', '4', 'npa', '1950', 'localite', 'Sion', 'pays', 'ch',
  'iban', 'ch93 0076 2011 6238 5295 7', 'numero_tva', 'CHE-123.456.788 TVA'))::jsonb as j;
select pg_temp.verifier('E1 la fiche', 'Rue du Lac 4, 1950 Sion / +41 27 111 11 11 / b@essai.ch / 43.5',
  (select concat_ws(' / ', adresse, tel, email, ccnt_heures_semaine) from public.etablissements where id = 'ouvert'));
select pg_temp.verifier('E2 les devis et factures des groupes', 'Ouvert Sàrl / Rue du Lac / 4 / 1950 / Sion / CH / +41 27 111 11 11 / b@essai.ch / CH9300762011623852957 / CHE-123.456.788 TVA / 30',
  (select concat_ws(' / ', raison_sociale, rue, numero, npa, localite, pays, telephone, email, iban, numero_tva, delai_paiement_jours) from public.facturation_reglages where etablissement_id = 'ouvert'));
select pg_temp.verifier('E3 la caisse, sans l''IBAN', '{"adresse": "Rue du Lac 4", "localite": "1950 Sion", "numero_tva": "CHE-123.456.788 TVA", "raison_sociale": "Ouvert Sàrl"}', pg_temp.legal('ouvert')::text);
select pg_temp.verifier('E4 la réponse porte la ligne et la fiche', '43.5 / Ouvert Sàrl', (select concat_ws(' / ', j #>> '{etablissement,ccnt_heures_semaine}', j #>> '{fiche,raison_sociale}') from retour));
select pg_temp.verifier('E5 le serveur lit la quittance, pas l''IBAN', 'Ouvert Sàrl / 0',
  pg_temp.comme(:serveur, $$select (select config #>> '{legal,raison_sociale}' from public.caisse_reglages where etablissement_id = 'ouvert') || ' / ' || (select count(*) from public.facturation_reglages)$$));
select pg_temp.verifier('E6 un seul champ envoyé ne vide pas les autres', 'Ouvert Sàrl / Rue du Lac 4, 1950 Sion / CH9300762011623852957',
  (select concat_ws(' / ', f.raison_sociale, e.adresse, f.iban) from public.etablissements e join public.facturation_reglages f on f.etablissement_id = e.id
    where e.id = 'ouvert' and pg_temp.enregistrer(:patron, 'ouvert', '{"tel": "+41 3"}') like '{%'));
select pg_temp.verifier('E7 un champ vidé se vide partout', 'null / absent',
  (select coalesce(pg_temp.enregistrer(:patron, 'ouvert', '{"numero_tva": ""}')::jsonb #>> '{fiche,numero_tva}', 'null') || ' / ' || case when pg_temp.legal('ouvert') ? 'numero_tva' then 'présent' else 'absent' end));
select pg_temp.verifier('E7b relu à part', 'false', (select (pg_temp.legal('ouvert') ? 'numero_tva')::text));

-- ── F. Reprise de ce que la caisse portait seule ────────────────────────────
select pg_temp.verifier('F1 la fiche propose ce que la caisse portait', 'Caisse SA / Rue Haute 9, 1000 Lausanne / CHE-123.456.788 TVA',
  pg_temp.comme(:patron, $$select concat_ws(' / ', j ->> 'raison_sociale', j ->> 'adresse_caisse', j ->> 'numero_tva') from public.etablissement_fiche_lire('caisse') j$$));
select pg_temp.verifier('F2 vider la raison sociale la retire aussi de la caisse', 'null / CHE-123.456.788 TVA / dense / {"mode": "x"}',
  (select coalesce(pg_temp.enregistrer(:patron, 'caisse', '{"raison_sociale": null, "numero_tva": "CHE-123.456.788 TVA"}')::jsonb #>> '{fiche,raison_sociale}', 'null')) || ' / ' ||
  (select concat_ws(' / ', config #>> '{legal,numero_tva}', config ->> 'grille', config ->> 'pourboires') from public.caisse_reglages where etablissement_id = 'caisse'));
select pg_temp.verifier('F2b relu à part', 'false / Rue Haute 9', (select (pg_temp.legal('caisse') ? 'raison_sociale')::text || ' / ' || (pg_temp.legal('caisse') ->> 'adresse')));

-- ── G. Postes et sessions restés ouverts ────────────────────────────────────
select pg_temp.verifier('G1 un vieux poste change un réglage et renvoie d''anciennes coordonnées', 'ouvert',
  pg_temp.comme(:resp, $$insert into public.caisse_reglages (etablissement_id, config) values ('ouvert', '{"grille": "dense", "legal": {"raison_sociale": "Ancien nom"}}') on conflict (etablissement_id) do update set config = excluded.config returning etablissement_id$$));
select pg_temp.verifier('G1b son réglage est pris, les coordonnées de la fiche tiennent', 'Ouvert Sàrl / dense', (select concat_ws(' / ', config #>> '{legal,raison_sociale}', config ->> 'grille') from public.caisse_reglages where etablissement_id = 'ouvert'));

insert into public.caisse_reglages (etablissement_id, config) values ('autre', '{"legal": {"raison_sociale": "Saisie caisse"}}');
select pg_temp.verifier('G2 sans fiche remplie, la saisie de la caisse passe telle quelle', '{"legal": {"raison_sociale": "Saisie caisse"}}', (select config::text from public.caisse_reglages where etablissement_id = 'autre'));
select pg_temp.verifier('G3 une ancienne session enregistre la ligne entière', 'Rue Neuve 1 / 42',
  (select pg_temp.comme(:consultant, $$insert into public.etablissements (id, nom, adresse, notes, ccnt_heures_semaine) values ('ouvert', 'Ouvert', 'Rue Neuve 1', null, 42) on conflict (id) do update set adresse = excluded.adresse, notes = excluded.notes, ccnt_heures_semaine = excluded.ccnt_heures_semaine returning adresse || ' / ' || ccnt_heures_semaine$$)));
select pg_temp.verifier('G4 une ancienne session enregistre les réglages des groupes', 'Ouvert SA',
  (select pg_temp.comme(:patron, $$insert into public.facturation_reglages (etablissement_id, raison_sociale) values ('ouvert', 'Ouvert SA') on conflict (etablissement_id) do update set raison_sociale = excluded.raison_sociale returning raison_sociale$$)));

-- ── H. Valeurs refusées ─────────────────────────────────────────────────────
select pg_temp.verifier('H1 heures hors de la CCNT, texte, vide', '4',
  (select count(*)::text from unnest(array['40', '"42"', 'null', '60']) h where pg_temp.enregistrer(:patron, 'ouvert', ('{"heures_semaine": ' || h || '}')::jsonb) = 'refus 22023 CHAMP_REFUSE'));
select pg_temp.verifier('H2 IBAN étranger ou trop court', '2',
  (select count(*)::text from unnest(array['FR7630006000011234567890189', 'CH93']) i where pg_temp.enregistrer(:patron, 'ouvert', jsonb_build_object('iban', i)) = 'refus 22023 CHAMP_REFUSE'));
select pg_temp.verifier('H3 texte trop long, liste au lieu d''un texte, pays, nom vide, liste au lieu d''une fiche', '5',
  (select count(*)::text from (values (jsonb_build_object('raison_sociale', repeat('x', 121))), ('{"tel": ["1"]}'), ('{"pays": "1A"}'), ('{"nom": " "}'), ('[]')) as x(f)
    where pg_temp.enregistrer(:consultant, 'ouvert', x.f) = 'refus 22023 CHAMP_REFUSE'));
select pg_temp.verifier('H4 rien n''a changé après ces refus', 'Ouvert / CH9300762011623852957',
  (select e.nom || ' / ' || f.iban from public.etablissements e join public.facturation_reglages f on f.etablissement_id = e.id where e.id = 'ouvert'));

-- ── I. Le consultant ────────────────────────────────────────────────────────
select pg_temp.verifier('I1 nom, type, modules et note en une fois', 'Nouveau / Spa / {spa,planning} / Suivi',
  (select concat_ws(' / ', j #>> '{etablissement,nom}', j #>> '{etablissement,type}', translate(j #>> '{etablissement,modules_actifs}', '[]" ', '{}'), j #>> '{fiche,notes}')
     from (select pg_temp.enregistrer(:consultant, 'ouvert', '{"nom": "Nouveau", "type": "Spa", "modules_actifs": ["spa", "planning"], "notes": "Suivi"}')::jsonb as j) x));
select pg_temp.verifier('I2 modules remis au standard', 'null',
  coalesce(pg_temp.enregistrer(:consultant, 'ouvert', '{"modules_actifs": null, "notes": ""}')::jsonb #>> '{etablissement,modules_actifs}', 'null'));
select pg_temp.verifier('I2b la note est effacée', '0', (select count(*)::text from public.etablissement_notes where etablissement_id = 'ouvert'));
select pg_temp.verifier('I3 supprimer un établissement emporte sa note', '0',
  (select count(*)::text from public.etablissement_notes n where not exists (select 1 from public.etablissements e where e.id = n.etablissement_id)));

-- ── J. Le journal et le retour arrière ──────────────────────────────────────
select pg_temp.verifier('J1 la caisse journalise le changement au nom du patron', 'true',
  (select (count(*) > 0)::text from public.journal_activite where module = 'caisse_reglages' and etablissement_id = 'ouvert' and acteur_id = '00000000-0000-4000-8000-000000000002'));
select pg_temp.verifier('J2 une note avant le retour arrière', 'Reste', pg_temp.enregistrer(:consultant, 'ouvert', '{"notes": "Reste"}')::jsonb #>> '{fiche,notes}');
\i :inverse
\i :inverse
select pg_temp.verifier('J3 retour arrière : la note revient, rien d''autre ne reste', 'Reste / 0 / 0',
  (select notes from public.etablissements where id = 'ouvert') || ' / ' ||
  (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and (proname like 'etablissement\_fiche%' or proname in ('identite_legale', 'caisse_reglages_identite', 'etablissement_notes_a_part'))) || ' / ' ||
  (select count(*) from pg_trigger where tgname in ('trg_caisse_reglages_identite', 'trg_etablissements_notes_a_part')));
\i :migration
select pg_temp.verifier('J4 reposée après un retour arrière', 'Reste', (select notes from public.etablissement_notes where etablissement_id = 'ouvert'));

\o
\pset format unaligned
\pset tuples_only on
select 'ECHEC ' || cas || E'\n   attendu : ' || coalesce(attendu, 'null') || E'\n   obtenu  : ' || coalesce(obtenu, 'null') from resultats where not ok order by n;
select count(*) filter (where ok) || ' réussis sur ' || count(*) from resultats;
rollback;
