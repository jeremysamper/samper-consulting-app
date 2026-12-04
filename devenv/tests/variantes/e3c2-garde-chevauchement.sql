-- Variante locale E3-C2 (lot P0-B-E3) : garde de chevauchement sur shifts.
--
-- Prototype jamais livré. Ce fichier n'est pas une migration : il est posé
-- puis retiré par devenv/tests/planning-garde-chevauchement.test.mjs, sur la
-- base locale seulement, et ne va jamais dans supabase/migrations. Toute garde
-- sur shifts attend l'arbitrage (ChatGPT puis Jérémy).
--
-- Portée, en paramètre du déclencheur (__PORTEE__, remplacé par le test) :
--   maison : la même personne, dans la même maison ;
--   toutes : la même personne, toutes maisons confondues.
--
-- Règles :
--   - Une mise à jour qui ne change ni la personne, ni la maison, ni le jour,
--     ni le début, ni la fin n'est jamais contrôlée. Deux étages : le
--     déclencheur ne part que si l'une de ces colonnes est nommée dans la
--     mise à jour (UPDATE OF), puis la fonction rend la main sans rien lire
--     si aucune n'a changé de valeur. Un pointage, un statut, une note
--     passent sur un chevauchement déjà là.
--   - Un horaire vide (fin égale au début, pointage hors planning) ne
--     recoupe rien.
--   - Règle de nuit de dureeHoraire.js, comme le moteur : une fin avant le
--     début tombe le lendemain ; bornes jointives permises.
--   - Verrous : les clés du jour du moteur (planning|maison|jour), la veille,
--     le jour et le lendemain ; en portée toutes, aussi une clé par personne
--     et par jour. Deux écritures qui pourraient se chevaucher passent l'une
--     après l'autre, la seconde voit la première.
--   - Refus stable : 23P01, détail HORAIRE_CHEVAUCHEMENT, même message dans
--     les deux portées, rien sur l'autre horaire ni sur une autre maison.
--   - Lecture en READ COMMITTED (celle de l'API) : chaque requête de la
--     fonction prend une image neuve après les verrous. Une transaction en
--     REPEATABLE READ garderait son image : limite notée au rapport.
begin;
set local lock_timeout = '3s';

create or replace function public.shifts_garde_chevauchement()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fonction$
declare
  v_portee text := tg_argv[0];
  v_plage pg_catalog.tsrange;
  j integer;
begin
  if v_portee is null or v_portee not in ('maison', 'toutes') then
    raise exception using errcode = '22023', message = 'Garde de chevauchement mal posée.', detail = 'HORAIRE_GARDE_PORTEE';
  end if;

  if tg_op = 'UPDATE'
     and new.user_id is not distinct from old.user_id
     and new.etablissement_id is not distinct from old.etablissement_id
     and new.date is not distinct from old.date
     and new.debut is not distinct from old.debut
     and new.fin is not distinct from old.fin then
    return null;
  end if;

  if new.user_id is null or new.etablissement_id is null or new.date is null
     or new.debut is null or new.fin is null or new.fin = new.debut then
    return null;
  end if;

  for j in -1..1 loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('planning|' || new.etablissement_id || '|' || (new.date + j)::text, 0));
  end loop;
  if v_portee = 'toutes' then
    for j in -1..1 loop
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('planning-personne|' || new.user_id || '|' || (new.date + j)::text, 0));
    end loop;
  end if;

  v_plage := pg_catalog.tsrange(new.date + new.debut,
    new.date + new.fin + case when new.fin < new.debut then interval '1 day' else interval '0' end, '[)');

  if exists (
    select 1
      from public.shifts s
     where s.user_id = new.user_id
       and s.id <> new.id
       and s.date between new.date - 1 and new.date + 1
       and (v_portee = 'toutes' or s.etablissement_id = new.etablissement_id)
       and s.debut is not null and s.fin is not null
       and pg_catalog.tsrange(s.date + s.debut,
             s.date + s.fin + case when s.fin < s.debut then interval '1 day' else interval '0' end, '[)') && v_plage
  ) then
    raise exception using
      errcode = '23P01',
      message = 'Cet horaire chevauche un autre horaire de la même personne.',
      detail = 'HORAIRE_CHEVAUCHEMENT';
  end if;

  return null;
end;
$fonction$;

revoke all on function public.shifts_garde_chevauchement() from public, anon, authenticated, service_role;

drop trigger if exists trg_shifts_garde_chevauchement on public.shifts;
create trigger trg_shifts_garde_chevauchement
  after insert or update of user_id, etablissement_id, date, debut, fin on public.shifts
  for each row execute function public.shifts_garde_chevauchement('__PORTEE__');

commit;
