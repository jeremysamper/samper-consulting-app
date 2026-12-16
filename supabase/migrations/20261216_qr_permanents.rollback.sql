-- Retour arrière de 20261216_qr_permanents.sql. À jouer après le retour du
-- front à une version qui n'appelle plus qr_resoudre ni ne lit les tables
-- neuves (route api/q.ts et écran des QR du lot 1b retirés).
--
-- Attention : retire aussi les données (espaces, liens, historique,
-- passages). Les QR imprimés mènent alors à une page d'erreur : tant qu'un QR
-- est imprimé, préférer laisser les tables en place (elles ne gênent rien) et
-- ne retirer que le front. Exporter d'abord les quatre tables si besoin.
-- Idempotent.

drop function if exists public.qr_resoudre(text, text, boolean, text);

drop table if exists public.qr_passages;
drop table if exists public.qr_liens_historique;
drop table if exists public.qr_liens;
drop table if exists public.espaces_publics;

drop function if exists public.qr_liens_journal();
drop function if exists public.qr_liens_garde();
drop function if exists public.espaces_publics_garde();
drop function if exists public.qr_jour_zurich(timestamptz);
drop function if exists public.qr_url_valide(text);
drop function if exists public.qr_mot_valide(text);
