-- Retour arrière de 20261216_carte_digitale.sql. À jouer après le retour du
-- front à une version qui ne lit plus les tables, la vue ni les fonctions
-- neuves (écrans de la carte digitale du lot 2b retirés).
--
-- Attention : retire aussi les données (versions, états, suggestions).
-- Exporter d'abord les trois tables si des versions ont été préparées.
-- Idempotent.

drop function if exists public.carte_digitale_poser_etat(text, uuid, text, boolean, boolean);
drop function if exists public.carte_digitale_restaurer(uuid, timestamptz);
drop function if exists public.carte_digitale_dupliquer(uuid, text);
drop function if exists public.carte_digitale_deprogrammer(uuid);
drop function if exists public.carte_digitale_publier(uuid, timestamptz);
drop function if exists public.carte_digitale_version_geree(uuid);

drop view if exists public.cartes_digitales_versions;

drop table if exists public.carte_digitale_suggestions;
drop table if exists public.carte_digitale_etats;
drop table if exists public.cartes_digitales;

drop function if exists public.carte_digitale_suggestions_garde();
drop function if exists public.carte_digitale_etats_garde();
drop function if exists public.cartes_digitales_garde();
drop function if exists public.carte_digitale_contenu_valide(jsonb);
drop function if exists public.carte_digitale_jour_zurich(timestamptz);
