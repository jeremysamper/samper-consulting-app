-- =============================================================================
-- Retour arrière de 20261203_absences_motifs_contract.sql (P0-B-03, étape 2).
--
-- Remet le motif réel de chaque absence dans absences.motif (copié de
-- absences_motifs) et rend la valeur neutre à NULL : on revient à l'état de
-- l'Expand. ROUVRE LE DÉFAUT : toute l'équipe relit les motifs des absences
-- acceptées. À ne jouer qu'en cas de panne avérée.
-- =============================================================================

begin;

set local lock_timeout = '3s';

do $garde$
begin
  if to_regclass('public.absences_motifs') is null then
    raise exception 'P0-B-03 : absences_motifs absente, rien à remettre';
  end if;
end
$garde$;

create or replace function public.absences_motif_neutre()
returns text
language sql
stable
set search_path = ''
as $$
  select null::text
$$;

-- Le déclencheur voit un motif qui change sans session : il recopie la même
-- valeur dans absences_motifs.
update public.absences a
   set motif = m.motif
  from public.absences_motifs m
 where m.absence_id = a.id
   and a.motif is distinct from m.motif;

commit;
