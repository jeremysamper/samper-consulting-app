-- Woodland Village (etab-2) : espace public « woodland » et ses deux liens
-- permanents (brief du lot 1, décisions Q-1 à Q-3 et Q-12).
--
--   https://jouanet.com/q/woodland/carte        -> page du restaurant (provisoire,
--                                                   la seule page du site qui montre
--                                                   la carte ; lot 3 : carte digitale)
--   https://jouanet.com/q/woodland/reservation  -> page du restaurant
--
-- Idempotent : rien n'est remplacé. Une ligne déjà présente garde sa valeur
-- (une destination changée depuis l'écran n'est jamais écrasée). Refuse de
-- tourner si etab-2 n'est pas Woodland Village ou si l'espace « woodland »
-- appartient à une autre maison. À jouer après 20261216_qr_permanents.sql.

do $run$
begin
  if not exists (select 1 from public.etablissements where id = 'etab-2' and nom = 'Woodland Village') then
    raise exception 'REFUS : etab-2 n''est pas Woodland Village';
  end if;
  if exists (select 1 from public.espaces_publics where espace = 'woodland' and etablissement_id <> 'etab-2') then
    raise exception 'REFUS : l''espace woodland appartient à une autre maison';
  end if;

  insert into public.espaces_publics (etablissement_id, espace, site_officiel)
  values ('etab-2', 'woodland', 'https://woodlandvillage.ch/')
  on conflict (etablissement_id) do nothing;

  if not exists (select 1 from public.espaces_publics where etablissement_id = 'etab-2' and espace = 'woodland') then
    raise exception 'REFUS : etab-2 a déjà un autre espace public';
  end if;

  insert into public.qr_liens (etablissement_id, code, nom, type_cible, cible_url)
  values ('etab-2', 'carte', 'Carte', 'url', 'https://woodlandvillage.ch/woodlandvillage-restaurant/'),
         ('etab-2', 'reservation', 'Réservation', 'url', 'https://woodlandvillage.ch/woodlandvillage-restaurant/')
  on conflict (etablissement_id, code) do nothing;
end
$run$;
