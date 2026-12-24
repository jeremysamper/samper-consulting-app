-- Noms de modules : écriture réservée au consultant.
--
-- La table module_labels n'est pas rangée par maison (20260524) : un nom changé
-- s'affiche dans toutes les maisons de l'app. La policy d'écriture acceptait
-- aussi le patron, qui pouvait donc renommer un module chez tout le monde.
--
-- Compatible avec le front en ligne : la page qui change ces noms n'est ouverte
-- qu'au consultant. La lecture ne change pas. Rejouable.
-- Retour arrière : 20261222_module_labels_consultant.rollback.sql

begin;

drop policy if exists module_labels_write on public.module_labels;
create policy module_labels_write on public.module_labels
  for all to authenticated
  using ((select public.current_user_role()) = 'consultant')
  with check ((select public.current_user_role()) = 'consultant');

commit;
