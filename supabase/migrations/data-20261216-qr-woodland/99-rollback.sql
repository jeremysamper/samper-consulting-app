-- Retire l'espace et les liens de Woodland (historique et passages suivent en
-- cascade). Les QR imprimés mènent alors à la page neutre « introuvable » :
-- ne jamais le jouer une fois les QR imprimés ; désactiver un lien depuis
-- l'écran des QR à la place.
begin;
delete from public.qr_liens where etablissement_id = 'etab-2' and code in ('carte', 'reservation');
delete from public.espaces_publics where etablissement_id = 'etab-2' and espace = 'woodland'
  and not exists (select 1 from public.qr_liens where etablissement_id = 'etab-2');
select count(*) as liens_restants from public.qr_liens where etablissement_id = 'etab-2';
commit;
