-- Retour arrière de 20261222_module_labels_consultant.sql : la policy telle que
-- lue en production le 22.12.2026.

begin;

drop policy if exists module_labels_write on public.module_labels;
create policy module_labels_write on public.module_labels
  for all
  using (public.current_user_role() = any (array['consultant', 'patron']))
  with check (public.current_user_role() = any (array['consultant', 'patron']));

commit;
