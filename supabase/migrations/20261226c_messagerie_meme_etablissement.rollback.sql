-- Retour arrière de 20261226c_messagerie_meme_etablissement.sql : pm_insert
-- accepte de nouveau tout compte actif que l'expéditeur peut lire, et les quatre
-- fonctions partent. Remettre d'abord en ligne un front qui ne lit pas
-- messagerie_contacts() ni messagerie_non_lus(). Aucune donnée ne change.
-- Rejouable.

alter policy pm_insert on public.private_messages
  with check (
    sender_id = (select auth.uid())::text
    and recipient_id <> sender_id
    and (select public.current_user_role()) <> ''
    and exists (
      select 1 from public.profiles r
       where r.id = private_messages.recipient_id
         and r.actif is not false
    )
  );

drop function if exists public.messagerie_peut_ecrire(text);
drop function if exists public.messagerie_non_lus();
drop function if exists public.messagerie_contacts();
drop function if exists public.messagerie_relations(text);
