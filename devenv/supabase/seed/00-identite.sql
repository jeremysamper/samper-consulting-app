-- Marqueur d'identité de la base locale. La garde (devenv/scripts/garde-local.mjs)
-- le lit dans le conteneur avant toute remise à zéro : une base sans ce marqueur
-- n'est pas la base locale de devenv/.
create schema if not exists devenv;
revoke all on schema devenv from public, anon, authenticated;
create table if not exists devenv.identite (cle text primary key, valeur text not null);
insert into devenv.identite (cle, valeur) values ('projet', 'samper-hi-local'), ('semis', now()::text)
on conflict (cle) do update set valeur = excluded.valeur;
