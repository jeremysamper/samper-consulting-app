-- ============================================================================
-- Essai de 20261224_signalements.sql, sur une base jetable sans réseau :
--   cat supabase/essais/stockage_minimal.sql <schema.sql> > <schema-essai.sql>
--   bash supabase/essais/jouer.sh <schema-essai.sql> supabase/essais/20261224_signalements.sql \
--     supabase/migrations/20261224_signalements.sql \
--     supabase/migrations/20261224_signalements.rollback.sql
-- Jamais sur la prod.
-- ============================================================================
\set ON_ERROR_STOP 1
\pset pager off
set client_min_messages = warning;

\set consultant 'a0000000-0000-4000-a000-000000000001'
\set patron 'a0000000-0000-4000-a000-000000000002'
\set serveur 'a0000000-0000-4000-a000-000000000003'
\set chambre 'a0000000-0000-4000-a000-000000000004'
\set ancien 'a0000000-0000-4000-a000-000000000005'
\set ailleurs 'a0000000-0000-4000-a000-000000000006'
\set s1 'b0000000-0000-4000-a000-000000000001'
\set s2 'b0000000-0000-4000-a000-000000000002'
\set s3 'b0000000-0000-4000-a000-000000000003'
\set s4 'b0000000-0000-4000-a000-000000000004'

create schema essai;
grant usage on schema essai to public;
create table essai.resultats (n serial primary key, nom text not null, ok boolean);
create function essai.comme(p_uid text) returns void language plpgsql as $f$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, false);
  perform set_config('request.jwt.claim.sub', p_uid, false);
  perform set_config('role', 'authenticated', false);
end $f$;
-- Rend le nombre de lignes touchées, ou le code de l'erreur.
create function essai.jouer(p_sql text) returns text language plpgsql as $f$
declare v integer;
begin
  execute p_sql;
  get diagnostics v = row_count;
  return v::text;
exception when others then
  return sqlstate;
end $f$;
create function essai.signaler(p_id text, p_etab text, p_genre text, p_message text) returns text language sql as $f$
  select essai.jouer(format('insert into public.signalements (id, etablissement_id, genre, message) values (%L, %L, %L, %L)', p_id, p_etab, p_genre, p_message));
$f$;
create function essai.joindre(p_id text, p_photo text) returns text language sql as $f$
  select essai.jouer(format('insert into public.signalements (id, etablissement_id, genre, message, photo_path) values (%L, ''etab-essai'', ''bug'', ''Avec une photo.'', %L)', p_id, p_photo));
$f$;
grant execute on all functions in schema essai to public;

insert into public.etablissements (id, nom) values ('etab-essai', 'Maison Essai'), ('etab-autre', 'Autre maison');
insert into public.profiles (id, email, prenom, role, etablissement_ids, actif) values
  (:'consultant', 'consultant@essai.invalid', 'Consultant', 'consultant', array['etab-essai'], true),
  (:'patron', 'patron@essai.invalid', 'Patron', 'patron', array['etab-essai'], true),
  (:'serveur', 'serveur@essai.invalid', 'Serveur', 'serveur', array['etab-essai'], true),
  (:'chambre', 'chambre@essai.invalid', 'Chambre', 'femme_de_chambre', array['etab-essai'], true),
  (:'ancien', 'ancien@essai.invalid', 'Ancien', 'cuisinier', array['etab-essai'], false),
  (:'ailleurs', 'ailleurs@essai.invalid', 'Ailleurs', 'consultant', array['etab-autre'], true);

select 'create publication supabase_realtime' where not exists (select 1 from pg_publication where pubname = 'supabase_realtime') \gexec

begin;
\i :migration
commit;
begin;
\i :migration
commit;

create temp table vu (nom text, valeur text);
grant all on vu to public;

-- L'équipe signale, quel que soit le rôle.
select essai.comme(:'serveur') \g /dev/null
insert into vu select 'serveur signale', essai.signaler(:'s1', 'etab-essai', 'bug', 'Le total de la table 4 ne s''affiche pas.');
insert into vu select 'serveur signale encore', essai.signaler(:'s2', 'etab-essai', 'idee', 'Un bouton pour partager son planning.');
insert into vu select 'genre inconnu', essai.signaler('b0000000-0000-4000-a000-000000000090', 'etab-essai', 'plainte', 'Un texte.');
insert into vu select 'texte vide', essai.signaler('b0000000-0000-4000-a000-000000000091', 'etab-essai', 'bug', '     ');
insert into vu select 'maison étrangère', essai.signaler('b0000000-0000-4000-a000-000000000092', 'etab-autre', 'bug', 'Un texte.');
insert into vu select 'traite d''office', essai.jouer(format('insert into public.signalements (id, etablissement_id, genre, message, statut, reponse, cree_par, cree_le) values (%L, ''etab-essai'', ''gene'', ''Trois touches pour une perte.'', ''fait'', ''Oui'', %L, ''2020-01-01'')', :'s3', :'serveur'));
insert into vu select 'au nom d''un autre', essai.jouer(format('insert into public.signalements (etablissement_id, genre, message, cree_par) values (''etab-essai'', ''bug'', ''Écrit pour le patron.'', %L)', :'patron'));
insert into vu select 'serveur répond', essai.jouer(format('update public.signalements set statut = ''fait'' where id = %L', :'s1'));
insert into vu select 'serveur efface son envoi', essai.jouer(format('delete from public.signalements where id = %L', :'s2'));
insert into vu select 'serveur photo', essai.jouer(format('insert into storage.objects (bucket_id, name, owner_id) values (''signalements'', ''etab-essai/a.jpg'', %L)', :'serveur'));
insert into vu select 'serveur photo ailleurs', essai.jouer(format('insert into storage.objects (bucket_id, name, owner_id) values (''signalements'', ''etab-autre/a.jpg'', %L)', :'serveur'));
insert into vu select 'serveur dépose deux autres photos', essai.jouer(format('insert into storage.objects (bucket_id, name, owner_id) values (''signalements'', ''etab-essai/b.jpg'', %L), (''signalements'', ''etab-essai/c.jpg'', %L)', :'serveur', :'serveur'));
insert into vu select 'serveur voit', count(*)::text from public.signalements;
insert into vu select 'serveur voit sa photo', count(*)::text from storage.objects where bucket_id = 'signalements';
reset role;
select essai.comme(:'chambre') \g /dev/null
insert into vu select 'femme de chambre signale', essai.signaler('b0000000-0000-4000-a000-000000000010', 'etab-essai', 'gene', 'Les lettres sont trop petites.');
insert into vu select 'femme de chambre voit', count(*)::text from public.signalements;
insert into vu select 'photo d''un autre', essai.joindre('b0000000-0000-4000-a000-000000000094', 'etab-essai/b.jpg');
insert into vu select 'photo absente', essai.joindre('b0000000-0000-4000-a000-000000000095', 'etab-essai/absente.jpg');
insert into vu select 'photo sous une autre maison', essai.joindre('b0000000-0000-4000-a000-000000000096', 'etab-autre/b.jpg');
reset role;
select essai.comme(:'patron') \g /dev/null
insert into vu select 'patron voit', count(*)::text from public.signalements;
insert into vu select 'patron voit les photos', count(*)::text from storage.objects where bucket_id = 'signalements';
insert into vu select 'patron répond', essai.jouer(format('update public.signalements set reponse = ''Non'' where id = %L', :'s1'));
insert into vu select 'patron efface', essai.jouer(format('delete from public.signalements where id = %L', :'s1'));
reset role;
select essai.comme(:'ancien') \g /dev/null
insert into vu select 'compte désactivé', essai.signaler('b0000000-0000-4000-a000-000000000093', 'etab-essai', 'bug', 'Un texte.');
reset role;
select essai.comme(:'ailleurs') \g /dev/null
insert into vu select 'consultant d''ailleurs voit', count(*)::text from public.signalements;
insert into vu select 'consultant d''ailleurs répond', essai.jouer(format('update public.signalements set statut = ''fait'' where id = %L', :'s1'));
reset role;

insert into essai.resultats (nom, ok)
select 'le serveur envoie ses signalements', bool_and(valeur = '1') and count(*) = 2 from vu where nom in ('serveur signale', 'serveur signale encore')
union all select 'une femme de chambre aussi', valeur = '1' from vu where nom = 'femme de chambre signale'
union all select 'un genre inconnu est refusé', valeur = '23514' from vu where nom = 'genre inconnu'
union all select 'un texte vide est refusé', valeur = '23514' from vu where nom = 'texte vide'
union all select 'une autre maison est refusée', valeur = '42501' from vu where nom = 'maison étrangère'
union all select 'un compte désactivé est refusé', valeur = '42501' from vu where nom = 'compte désactivé'
union all select 'le serveur ne répond pas', valeur = '0' from vu where nom = 'serveur répond'
union all select 'il efface un envoi pas encore lu', valeur = '1' from vu where nom = 'serveur efface son envoi'
union all select 'il voit les siens seulement', valeur = '3' from vu where nom = 'serveur voit'
union all select 'il dépose et relit ses photos', bool_and(valeur = case nom when 'serveur photo' then '1' when 'serveur dépose deux autres photos' then '2' else '3' end) and count(*) = 3 from vu where nom in ('serveur photo', 'serveur dépose deux autres photos', 'serveur voit sa photo')
union all select 'on ne joint ni la photo d''un autre, ni une photo absente, ni celle d''une autre maison', bool_and(valeur = '42501') and count(*) = 3 from vu where nom in ('photo d''un autre', 'photo absente', 'photo sous une autre maison')
union all select 'pas de photo dans une autre maison', valeur = '42501' from vu where nom = 'serveur photo ailleurs'
union all select 'une femme de chambre voit le sien seulement', valeur = '1' from vu where nom = 'femme de chambre voit'
union all select 'le patron ne voit ni les signalements ni les photos de son équipe', bool_and(valeur = '0') and count(*) = 2 from vu where nom in ('patron voit', 'patron voit les photos')
union all select 'le patron ne répond pas et n''efface pas', bool_and(valeur = '0') and count(*) = 2 from vu where nom in ('patron répond', 'patron efface')
union all select 'le consultant d''une autre maison ne voit rien et ne répond pas', bool_and(valeur = '0') and count(*) = 2 from vu where nom in ('consultant d''ailleurs voit', 'consultant d''ailleurs répond');
insert into essai.resultats (nom, ok)
select 'l''état de départ, l''heure et la réponse viennent du serveur', statut = 'nouveau' and reponse is null and cree_le > now() - interval '1 hour' and traite_le is null
  from public.signalements where id = :'s3'
union all
select 'on ne signale pas au nom d''un autre : l''auteur est la personne connectée', cree_par = :'serveur'
  from public.signalements where message = 'Écrit pour le patron.';

-- Sa propre photo, une seule fois ; elle s'efface tant que rien n'est lu.
truncate vu;
select essai.comme(:'serveur') \g /dev/null
insert into vu select 'jointe', essai.joindre(:'s4', 'etab-essai/b.jpg');
insert into vu select 'jointe deux fois', essai.joindre('b0000000-0000-4000-a000-000000000097', 'etab-essai/b.jpg');
insert into vu select 'efface une photo libre', essai.jouer('delete from storage.objects where bucket_id = ''signalements'' and name = ''etab-essai/c.jpg''');
reset role;
insert into essai.resultats (nom, ok)
select 'il joint sa photo, à un seul signalement', bool_and(valeur = case nom when 'jointe' then '1' else '23505' end) and count(*) = 2 from vu where nom in ('jointe', 'jointe deux fois')
union all select 'il efface sa photo tant que rien n''est lu', valeur = '1' from vu where nom = 'efface une photo libre';

-- Le consultant lit tout, répond, et ne réécrit pas le texte de l'équipe.
truncate vu;
select essai.comme(:'consultant') \g /dev/null
insert into vu select 'voit', count(*)::text from public.signalements;
insert into vu select 'voit la photo', count(*)::text from storage.objects where bucket_id = 'signalements';
insert into vu select 'répond', essai.jouer(format('update public.signalements set statut = ''en_cours'', reponse = ''  Vu, corrigé demain.  '', message = ''Autre texte'', cree_par = %L, genre = ''idee'' where id = %L', :'consultant', :'s1'));
insert into vu select 'lit celui à la photo', essai.jouer(format('update public.signalements set statut = ''en_cours'' where id = %L', :'s4'));
reset role;
insert into essai.resultats (nom, ok)
select 'le consultant voit les cinq et les deux photos', bool_and(valeur = case nom when 'voit' then '5' else '2' end) and count(*) = 2 from vu where nom in ('voit', 'voit la photo')
union all
select 'il répond, le texte et l''auteur ne bougent pas',
       (select valeur from vu where nom = 'répond') = '1' and statut = 'en_cours' and reponse = 'Vu, corrigé demain.'
       and message like 'Le total%' and genre = 'bug' and cree_par = :'serveur' and traite_par = :'consultant' and traite_le is not null
  from public.signalements where id = :'s1';
truncate vu;
select essai.comme(:'serveur') \g /dev/null
insert into vu select 'serveur efface après lecture', essai.jouer(format('delete from public.signalements where id = %L', :'s1'));
insert into vu select 'serveur lit la réponse', reponse from public.signalements where id = :'s1';
insert into vu select 'serveur efface la photo après lecture', essai.jouer('delete from storage.objects where bucket_id = ''signalements'' and name = ''etab-essai/b.jpg''');
reset role;
insert into essai.resultats (nom, ok)
select 'une fois lu, l''auteur ne l''efface plus', valeur = '0' from vu where nom = 'serveur efface après lecture'
union all select 'une fois lu, sa photo reste', valeur = '0' from vu where nom = 'serveur efface la photo après lecture'
union all select 'l''auteur lit la réponse', valeur = 'Vu, corrigé demain.' from vu where nom = 'serveur lit la réponse';
truncate vu;
select essai.comme(:'consultant') \g /dev/null
insert into vu select 'consultant efface', essai.jouer(format('delete from public.signalements where id = %L', :'s3'));
insert into vu select 'consultant efface la photo', essai.jouer('delete from storage.objects where bucket_id = ''signalements'' and name = ''etab-essai/b.jpg''');
reset role;
insert into essai.resultats (nom, ok) select 'le consultant efface, photo comprise', bool_and(valeur = '1') and count(*) = 2 from vu;

insert into essai.resultats (nom, ok)
select 'un visiteur sans compte n''a aucun droit',
       not has_table_privilege('anon', 'public.signalements', 'select')
   and not has_table_privilege('anon', 'public.signalements', 'insert')
   and not has_table_privilege('authenticated', 'public.signalements', 'truncate')
union all
select 'temps réel', exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'signalements')
union all
select 'compartiment privé', not public from storage.buckets where id = 'signalements';

-- Un profil supprimé ne bloque rien.
delete from public.profiles where id in (:'serveur', :'consultant');
insert into essai.resultats (nom, ok)
select 'le signalement survit à son auteur et à qui a répondu', cree_par is null and traite_par is null and statut = 'en_cours' and traite_le is not null
  from public.signalements where id = :'s1';

-- La base refuse de retirer un compartiment qui garde des fichiers.
delete from storage.objects where bucket_id = 'signalements';
begin;
\i :inverse
commit;
insert into essai.resultats (nom, ok)
select 'inverse : plus de table, de fonction, de politique ni de compartiment', to_regclass('public.signalements') is null
   and to_regprocedure('public.signalements_avant_ecriture()') is null
   and not exists (select 1 from pg_policies where policyname like 'signalements%')
   and not exists (select 1 from storage.buckets where id = 'signalements');

select nom, ok from essai.resultats order by n;
do $$ begin
  if exists (select 1 from essai.resultats where ok is not true) then raise exception 'essai en échec'; end if;
end $$;
