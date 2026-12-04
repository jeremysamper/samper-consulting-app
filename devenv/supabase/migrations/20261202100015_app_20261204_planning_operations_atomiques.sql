-- =============================================================================
-- P0-B-22, Samper Atomic Planning Engine (04.12.2026) : une duplication du
-- planning, une saisie groupée et leur annulation s'écrivent en une seule
-- transaction sur le serveur.
--
-- MIGRATION ADDITIVE. Une table et deux fonctions neuves ; rien de l'existant
-- n'est modifié, aucune donnée n'est touchée. Le front d'avant P0-B-22 ne lit
-- rien d'elles et continue d'écrire comme avant (voir « Anciens clients »).
--
-- Défaut corrigé (reproduit avant le correctif, devenv/tests/
-- planning-atomique.test.mjs) : en mode Remplacer, l'écran effaçait d'abord
-- les horaires de la semaine cible, puis créait les copies, en deux requêtes.
-- Une création refusée (personne partie, garde B-02A), un réseau coupé ou une
-- réponse perdue laissaient la semaine cible vide ; la remise des horaires
-- effacés pouvait échouer elle aussi. L'annulation suivait le même chemin, et
-- un horaire cible modifié après l'aperçu était effacé sans un mot.
--
-- Après :
--   public.planning_appliquer(p_operation_id uuid, p_etablissement_id text,
--     p_type text, p_params jsonb, p_proposition jsonb) returns jsonb
--   public.planning_annuler(p_operation_id uuid) returns jsonb
-- L'écran calcule toujours son aperçu (planningDuplication.js) et l'envoie
-- comme proposition : { creer: [...], supprimer: [{ id, maj }] }. Le serveur
-- ne lui fait pas confiance : il relit la base sous verrou et valide chaque
-- ligne, puis écrit tout ou rien. Types d'opération, chacun avec ses
-- paramètres (p_params) :
--   semaines   { debutSource, offsets[], personneId, remplacer } : Reprendre la
--              semaine, Copier sur la suivante, Autres copies d'une personne
--              ou de toute la semaine vers 1 à 8 semaines ;
--   jour       { jourSource, joursCibles[], remplacer } : une journée vers des
--              jours choisis ;
--   selection  { sourceIds[], userIds[], dates[] } : « Dupliquer vers… » ;
--   saisie     { userIds[], dates[], segments[], poste, remplacer } : saisie
--              groupée.
-- Aucun point d'entrée générique : quatre types fermés, aucune requête fournie
-- par le client.
--
-- Contrôles de planning_appliquer, tous avant la première écriture :
--   - personne connectée, compte actif, accès à la maison et droit Modifier
--     du planning : même expression que les policies de shifts
--     (user_can_access_etab, user_peut_gerer('planning', consultant, patron,
--     resp_cuisine, gouvernante)) ; la ligne du profil et celles des droits
--     sont verrouillées en partage jusqu'à la fin : une désactivation, un
--     retrait de maison ou un retrait de droit concurrent attend la fin de
--     l'opération, ou passe avant et l'opération est refusée ;
--   - un horaire, une source ou une personne d'une autre maison se refuse
--     comme s'il n'existait pas (même code, même texte, même chemin) et ne
--     reçoit aucun verrou : un refus ne dit rien d'une autre maison ;
--   - chaque horaire à effacer existe, est de la maison, n'a pas changé depuis
--     l'aperçu (updated_at relu sous verrou de ligne), n'est pas pointé, n'a
--     pas de pointage hors ligne en attente, et est justifié par le type
--     d'opération (semaine cible d'une personne copiée en mode Remplacer,
--     sinon chevauchement d'une copie de la même personne le même jour, règle
--     ci-dessous ; un horaire d'un jour voisin qui recoupe une copie n'est
--     jamais effacé, il fait refuser la copie) ;
--     jamais un horaire d'une personne qui n'est plus active dans la maison ;
--   - chaque horaire à créer vise une personne active de la maison ; pour
--     une copie (semaines, jour, selection), elle n'est pas absente ce
--     jour-là (absence acceptée, règle de l'aperçu), la saisie groupée n'en
--     ayant jamais eu ; la copie recopie exactement sa source
--     telle qu'elle est en base (sinon l'aperçu est périmé), et ne chevauche
--     ni une autre copie ni un horaire qui reste ;
--   - chevauchement (lot P0-B-E3, E3-C1) : la règle de durée de l'app
--     (src/modules/planning/dureeHoraire.js, chevauche de planningModeles.js) :
--     une fin avant le début tombe le lendemain (22:00 à 02:00), une fin égale
--     au début est un horaire vide qui ne recoupe rien, des bornes jointives
--     ne se recoupent pas (service coupé) ; comparé sur le jour même et sur
--     les jours voisins (un horaire de nuit recoupe le matin du lendemain),
--     dans la maison de l'opération ;
--   - jours déjà passés (avant aujourd'hui à Zurich, heure du serveur) : ni
--     remplis ni vidés pour semaines et jour, comme l'écran ; selection et
--     saisie gardent la règle de l'écran (aucune) ;
--   - au plus 4000 horaires créés et 4000 effacés par opération, une
--     proposition de 4 000 000 caractères et des paramètres de 200 000 au
--     plus ; bornes de chaque type : semaines 1 à 12 décalages d'au plus
--     364 jours, jour 1 à 31 jours cibles, selection 500 sources, 200
--     personnes et 31 jours, saisie 200 personnes, 366 jours et 1 à 4
--     segments.
-- Un refus lève une erreur et n'écrit rien. DETAIL porte un code stable :
--   PLANNING_CONNEXION_REQUISE, PLANNING_NON_AUTORISE (42501)
--   PLANNING_PARAMETRES_INVALIDES, PLANNING_SUPPRESSION_NON_JUSTIFIEE,
--   PLANNING_CREATION_NON_JUSTIFIEE, PLANNING_PROPOSITION_INCOHERENTE,
--   PLANNING_JOUR_PASSE (22023)
--   PLANNING_PROPOSITION_TROP_GRANDE (54000)
--   PLANNING_PERSONNE_ECARTEE, PLANNING_PERSONNE_ABSENTE,
--   PLANNING_HORAIRE_POINTE, PLANNING_POINTAGE_EN_ATTENTE (23514)
--   PLANNING_APERCU_PERIME (40001) : la base a changé depuis l'aperçu
--   PLANNING_OPERATION_ID_REUTILISE (23505)
-- Le message est une phrase française lue telle quelle par le planning ; il
-- ne nomme personne d'une autre maison.
--
-- Concurrence : verrous consultatifs de transaction par maison et par jour
-- touché, plus le jour d'avant et le lendemain de chacun (règle de nuit, lot
-- P0-B-E3) (pg_advisory_xact_lock, pris dans l'ordre des jours), puis verrous de
-- ligne sur les profils concernés (partage) et sur les horaires à effacer et
-- leurs sources. Deux opérations sur la même semaine passent l'une après
-- l'autre ; deux semaines ou deux maisons indépendantes ne s'attendent pas.
-- Aucun verrou global. Limite : une écriture directe sur shifts (ancien
-- bundle, saisie d'un horaire, glisser) ne prend pas ces verrous consultatifs.
-- Ce n'est pas la file d'attente qui les arrête, c'est le contrôle de
-- version : une modification, une suppression ou un ajout direct validé avant
-- les contrôles (même pendant que l'opération attend son tour) est vu et
-- l'opération refuse en entier (horaire changé ou disparu, créneau occupé) ;
-- une modification ou une suppression qui arrive après attend le verrou de
-- ligne. Seul un AJOUT direct validé entre le contrôle de chevauchement et la
-- fin de l'opération n'est pas vu : il peut laisser un chevauchement. Fermer
-- les écritures directes relève de P0-B-E3.
--
-- Idempotence : p_operation_id est fourni par l'écran, une fois par geste
-- validé. Il est lié à la personne, à la maison, au type et à l'empreinte de
-- la proposition (md5). Rejoué avec le même contenu : le résultat enregistré
-- est rendu (rejoue = true), rien n'est écrit. Même id, autre contenu, autre
-- personne ou autre maison : refus (23505), rien n'est rendu. Les droits sont
-- relus avant : un compte désactivé ou privé du droit ne reçoit rien. Deux
-- appels simultanés du même id : le second attend le premier sur la clé
-- primaire du journal, puis rend son résultat.
--
-- Annulation (planning_annuler) : seulement par la personne qui a fait
-- l'opération, avec ses droits d'aujourd'hui, à partir de la seule trace du
-- serveur. Refus entier (40001, PLANNING_ANNULATION_CONFLIT, raisons en HINT)
-- si une copie a été modifiée, pointée ou supprimée depuis, si l'id d'un
-- horaire remplacé est repris, si sa personne n'est plus active dans la
-- maison, ou si un autre horaire occupe son créneau (une absence posée depuis
-- n'empêche pas la remise : l'écran ne l'a jamais exigé). Sinon les copies partent et les horaires remplacés reviennent avec
-- leurs ids, leurs champs, leur suivi des points et leurs échanges ; jamais de
-- remise partielle, jamais de réactivation, la garde B-02A s'applique.
-- Rejouée après succès : rend l'état annulé, n'écrit rien.
--
-- Journal minimal : public.planning_operations, une ligne par opération
-- réussie (une opération refusée n'en laisse aucune). Il garde ce qu'il faut
-- pour annuler : ids et versions des copies, lignes des horaires remplacés,
-- leur suivi des points et leurs échanges. RLS activée sans policy et aucun
-- droit pour anon ni authenticated : il ne se lit que par les deux
-- fonctions. Conservation à arbitrer (backlog P0-B-23-D).
--
-- Fonctions SECURITY DEFINER, search_path vide, références qualifiées ;
-- exécutables par authenticated seulement (ni public, ni anon, ni
-- service_role : sans session, aucune personne à qui rattacher l'opération).
--
-- Anciens clients : un bundle d'avant P0-B-22 ouvert sur un appareil continue
-- d'effacer puis de créer par l'API, avec le défaut reproduit. Cette
-- migration ne ferme aucune écriture directe (section 17 de la revue) : la
-- garde B-02A reste bloquée pour la production tant que ce risque existe
-- (P0-B-E3).
--
-- Idempotente (if not exists, create or replace) ; begin et commit dans le
-- fichier ; lock_timeout 3 s. Retour arrière :
-- 20261204_planning_operations_atomiques.rollback.sql.
-- =============================================================================

begin;

set local lock_timeout = '3s';

create table if not exists public.planning_operations (
  id uuid primary key,
  etablissement_id text not null references public.etablissements (id) on delete cascade,
  acteur_id text not null,
  type text not null,
  empreinte text not null,
  statut text not null default 'appliquee',
  crees jsonb not null default '[]'::jsonb,
  supprimes jsonb not null default '[]'::jsonb,
  suivi jsonb not null default '[]'::jsonb,
  echanges jsonb not null default '[]'::jsonb,
  resume jsonb not null default '{}'::jsonb,
  cree_le timestamptz not null default now(),
  annulee_le timestamptz,
  annulee_par text,
  constraint planning_operations_type_check check (type in ('semaines', 'jour', 'selection', 'saisie')),
  constraint planning_operations_statut_check check (statut in ('appliquee', 'annulee'))
);

comment on table public.planning_operations is
  'P0-B-22 : journal minimal des opérations atomiques du planning (duplication, saisie groupée, annulation). Lu et écrit par planning_appliquer et planning_annuler seulement.';

create index if not exists planning_operations_etab_cree_idx on public.planning_operations (etablissement_id, cree_le);

alter table public.planning_operations enable row level security;
revoke all on table public.planning_operations from public, anon, authenticated;
grant all on table public.planning_operations to service_role;

-- Refus commun : lève l'erreur avec son code stable.
create or replace function public.planning_refus(p_code text, p_etat text, p_message text, p_indice text default null)
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception using errcode = p_etat, message = p_message, detail = p_code, hint = coalesce(p_indice, '');
end;
$$;

-- Résultat d'une opération : copies telles qu'elles sont en base, ids effacés.
create or replace function public.planning_resultat(p_op public.planning_operations, p_rejoue boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'operation_id', p_op.id,
    'statut', p_op.statut,
    'rejoue', p_rejoue,
    'crees', coalesce((select jsonb_agg(to_jsonb(s) order by s.date, s.debut, s.id)
                         from public.shifts s
                        where s.etablissement_id = p_op.etablissement_id
                          and s.id in (select c ->> 'id' from jsonb_array_elements(p_op.crees) c)), '[]'::jsonb),
    'supprimes', coalesce((select jsonb_agg(r ->> 'id') from jsonb_array_elements(p_op.supprimes) r), '[]'::jsonb),
    'resume', p_op.resume);
$$;

-- Le compte qui appelle : actif, accès à la maison, droit Modifier du
-- planning. Profil et droits verrouillés en partage jusqu'à la fin.
create or replace function public.planning_verifier_acteur(p_etablissement_id text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_moi text := (select auth.uid())::text;
  v_role text;
begin
  if v_moi is null then
    perform public.planning_refus('PLANNING_CONNEXION_REQUISE', '42501', 'Connectez-vous pour modifier le planning.');
  end if;
  select p.role into v_role from public.profiles p where p.id = v_moi and p.actif is not false for share;
  perform 1 from public.permissions_utilisateurs pu where pu.user_id = v_moi for share;
  perform 1 from public.permissions pr where pr.role_key = v_role for share;
  if v_role is null or p_etablissement_id is null
     or not public.user_can_access_etab(p_etablissement_id)
     or not public.user_peut_gerer('planning', array['consultant', 'patron', 'resp_cuisine', 'gouvernante']) then
    perform public.planning_refus('PLANNING_NON_AUTORISE', '42501', 'Vous ne pouvez pas modifier le planning de cet établissement.');
  end if;
  return v_moi;
end;
$$;

create or replace function public.planning_appliquer(
  p_operation_id uuid,
  p_etablissement_id text,
  p_type text,
  p_params jsonb,
  p_proposition jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi text;
  v_aujourdhui date := (pg_catalog.now() at time zone 'Europe/Zurich')::date;
  v_creer jsonb := coalesce(p_proposition -> 'creer', '[]'::jsonb);
  v_supprimer jsonb := coalesce(p_proposition -> 'supprimer', '[]'::jsonb);
  v_params jsonb := coalesce(p_params, '{}'::jsonb);
  v_empreinte text;
  v_op public.planning_operations;
  v_remplacer boolean := false;
  v_passes boolean := p_type in ('semaines', 'jour');
  v_debut date;
  v_offsets int[];
  v_personne text;
  v_jour date;
  v_cibles date[];
  v_sources text[];
  v_users text[];
  v_segments jsonb;
  v_poste text;
  v_ids text[];
  v_n int;
  v_m int;
  v_d date;
  v_supprimes jsonb;
  v_suivi jsonb;
  v_echanges jsonb;
  v_crees jsonb;
begin
  -- 1. Forme des arguments, avant toute lecture.
  if p_operation_id is null or p_type is null or p_type not in ('semaines', 'jour', 'selection', 'saisie')
     or jsonb_typeof(v_params) <> 'object' or jsonb_typeof(v_creer) <> 'array' or jsonb_typeof(v_supprimer) <> 'array' then
    perform public.planning_refus('PLANNING_PARAMETRES_INVALIDES', '22023', 'Cette demande de planning est incomplète.');
  end if;
  if jsonb_array_length(v_creer) > 4000 or jsonb_array_length(v_supprimer) > 4000 or length(v_params::text) > 200000
     or length(p_proposition::text) > 4000000 then
    perform public.planning_refus('PLANNING_PROPOSITION_TROP_GRANDE', '54000', 'Cette opération est trop grande : faites-la en plusieurs fois.');
  end if;

  -- 2. Qui appelle.
  v_moi := public.planning_verifier_acteur(p_etablissement_id);

  -- 3. Paramètres du type.
  begin
    if p_type = 'semaines' then
      v_debut := (v_params ->> 'debutSource')::date;
      v_offsets := array(select (x)::int from jsonb_array_elements_text(coalesce(v_params -> 'offsets', '[]'::jsonb)) x);
      v_personne := nullif(v_params ->> 'personneId', '');
      v_remplacer := coalesce((v_params ->> 'remplacer')::boolean, false);
      if v_debut is null or cardinality(v_offsets) not between 1 and 12
         or exists (select 1 from unnest(v_offsets) o where o is null or o <= 0 or o % 7 <> 0 or o > 364) then
        raise exception using errcode = '22023';
      end if;
      v_cibles := array(select distinct v_debut + o + i from unnest(v_offsets) o, generate_series(0, 6) i);
    elsif p_type = 'jour' then
      v_jour := (v_params ->> 'jourSource')::date;
      v_cibles := array(select distinct (x)::date from jsonb_array_elements_text(coalesce(v_params -> 'joursCibles', '[]'::jsonb)) x);
      v_remplacer := coalesce((v_params ->> 'remplacer')::boolean, false);
      if v_jour is null or cardinality(v_cibles) not between 1 and 31 or v_jour = any (v_cibles) then
        raise exception using errcode = '22023';
      end if;
    elsif p_type = 'selection' then
      v_sources := array(select distinct x from jsonb_array_elements_text(coalesce(v_params -> 'sourceIds', '[]'::jsonb)) x);
      v_users := array(select distinct x from jsonb_array_elements_text(coalesce(v_params -> 'userIds', '[]'::jsonb)) x);
      v_cibles := array(select distinct (x)::date from jsonb_array_elements_text(coalesce(v_params -> 'dates', '[]'::jsonb)) x);
      v_remplacer := true;
      if cardinality(v_sources) not between 1 and 500 or cardinality(v_users) not between 1 and 200 or cardinality(v_cibles) not between 1 and 31 then
        raise exception using errcode = '22023';
      end if;
    else
      v_users := array(select distinct x from jsonb_array_elements_text(coalesce(v_params -> 'userIds', '[]'::jsonb)) x);
      v_cibles := array(select distinct (x)::date from jsonb_array_elements_text(coalesce(v_params -> 'dates', '[]'::jsonb)) x);
      v_segments := coalesce(v_params -> 'segments', '[]'::jsonb);
      v_poste := nullif(v_params ->> 'poste', '');
      v_remplacer := coalesce((v_params ->> 'remplacer')::boolean, false);
      if cardinality(v_users) not between 1 and 200 or cardinality(v_cibles) not between 1 and 366
         or jsonb_typeof(v_segments) <> 'array' or jsonb_array_length(v_segments) not between 1 and 4
         or exists (select 1 from jsonb_to_recordset(v_segments) g(debut time, fin time, pause int, "typeShift" text)
                     where g.debut is null or g.fin is null or coalesce(g.pause, 0) < 0) then
        raise exception using errcode = '22023';
      end if;
    end if;

    -- Lignes de la proposition, typées une fois (une valeur illisible refuse tout).
    select count(*) into v_n from jsonb_to_recordset(v_creer) c(source text, "userId" text, date date, debut time, fin time, pause int, poste text, "typeShift" text, note text);
    select count(*) into v_n from jsonb_to_recordset(v_supprimer) d(id text, maj timestamptz);
  exception
    when sqlstate '22023' or invalid_text_representation or invalid_datetime_format or datetime_field_overflow
      or numeric_value_out_of_range or invalid_parameter_value or data_exception then
      perform public.planning_refus('PLANNING_PARAMETRES_INVALIDES', '22023', 'Cette demande de planning est incomplète.');
  end;

  if exists (select 1 from jsonb_to_recordset(v_creer) c("userId" text, date date, debut time, fin time)
              where c."userId" is null or c.date is null or c.debut is null or c.fin is null)
     or exists (select 1 from jsonb_to_recordset(v_supprimer) d(id text) where d.id is null)
     or (select count(*) from jsonb_to_recordset(v_supprimer) d(id text)) <> (select count(distinct d.id) from jsonb_to_recordset(v_supprimer) d(id text)) then
    perform public.planning_refus('PLANNING_PARAMETRES_INVALIDES', '22023', 'Cette demande de planning est incomplète.');
  end if;

  -- 4. Idempotence : l'id est réservé avant tout travail. Un second appel du
  -- même id attend ici la fin du premier.
  v_empreinte := md5(p_etablissement_id || '|' || p_type || '|' || v_params::text || '|' || v_creer::text || '|' || v_supprimer::text);
  select * into v_op from public.planning_operations where id = p_operation_id;
  if not found then
    insert into public.planning_operations (id, etablissement_id, acteur_id, type, empreinte)
    values (p_operation_id, p_etablissement_id, v_moi, p_type, v_empreinte)
    on conflict (id) do nothing;
    if not found then
      select * into v_op from public.planning_operations where id = p_operation_id;
    end if;
  end if;
  if v_op.id is not null then
    if v_op.acteur_id <> v_moi or v_op.etablissement_id <> p_etablissement_id or v_op.empreinte <> v_empreinte then
      perform public.planning_refus('PLANNING_OPERATION_ID_REUTILISE', '23505', 'Cette opération a déjà servi à un autre geste : relancez-la depuis l''écran.');
    end if;
    return public.planning_resultat(v_op, true);
  end if;

  -- Un horaire d'une autre maison suit le chemin d'un horaire absent : aucun
  -- verrou sur lui, refus « aperçu périmé » à l'étape 6. Rien ne dit qu'il
  -- existe.
  v_ids := array(select d.id from jsonb_to_recordset(v_supprimer) d(id text));

  -- 5. Verrous : jours touchés (consultatifs, dans l'ordre), profils
  -- concernés (partage), horaires à effacer et sources (ligne).
  for v_d in
    select distinct x.d + v.k as d from (
      select c.date as d from jsonb_to_recordset(v_creer) c(date date)
      union select s.date from public.shifts s where s.id = any (v_ids) and s.etablissement_id = p_etablissement_id
    ) x cross join (values (-1), (0), (1)) v(k) order by 1
  loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('planning|' || p_etablissement_id || '|' || v_d::text, 0));
  end loop;

  perform 1 from public.profiles p
   where p.id in (select c."userId" from jsonb_to_recordset(v_creer) c("userId" text)
                  union select s.user_id from public.shifts s where s.id = any (v_ids) and s.etablissement_id = p_etablissement_id)
     and p_etablissement_id = any (coalesce(p.etablissement_ids, '{}'::text[]))
   order by p.id for share;

  select count(*) into v_n
    from (select 1 from public.shifts s where s.id = any (v_ids) and s.etablissement_id = p_etablissement_id order by s.id for update) x;
  perform 1 from public.shifts s
   where s.id in (select c.source from jsonb_to_recordset(v_creer) c(source text) where c.source is not null)
     and s.etablissement_id = p_etablissement_id
     and not (s.id = any (v_ids))
   order by s.id for share;

  -- 6. Horaires à effacer (un horaire passé dans une autre maison depuis le
  -- premier contrôle compte comme modifié).
  if v_n <> cardinality(v_ids)
     or exists (select 1 from jsonb_to_recordset(v_supprimer) d(id text, maj timestamptz)
                  join public.shifts s on s.id = d.id
                 where s.updated_at is distinct from d.maj or s.etablissement_id <> p_etablissement_id) then
    perform public.planning_refus('PLANNING_APERCU_PERIME', '40001', 'Le planning a changé depuis l''aperçu : relisez-le avant de valider.', 'modifie');
  end if;
  if exists (select 1 from public.shifts s where s.id = any (v_ids) and (s.pointage_debut is not null or s.pointage_fin is not null)) then
    perform public.planning_refus('PLANNING_HORAIRE_POINTE', '23514', 'Un horaire déjà pointé ne peut pas être remplacé.');
  end if;
  if exists (select 1 from public.pointages_offline o where o.shift_id = any (v_ids) and o.applied is false) then
    perform public.planning_refus('PLANNING_POINTAGE_EN_ATTENTE', '23514', 'Un horaire à remplacer a un pointage hors ligne en attente : il reste en place.');
  end if;
  if cardinality(v_ids) > 0 and not v_remplacer then
    perform public.planning_refus('PLANNING_SUPPRESSION_NON_JUSTIFIEE', '22023', 'En mode Compléter, aucun horaire n''est effacé.');
  end if;
  if v_passes and exists (select 1 from public.shifts s where s.id = any (v_ids) and s.date < v_aujourdhui) then
    perform public.planning_refus('PLANNING_JOUR_PASSE', '22023', 'Un jour déjà passé n''est ni rempli ni vidé.');
  end if;

  -- 7. Horaires à créer : personnes, absences, jours passés.
  select count(*) into v_n
    from jsonb_to_recordset(v_creer) c("userId" text)
   where not exists (select 1 from public.profiles p
                      where p.id = c."userId" and p.actif is not false
                        and p_etablissement_id = any (coalesce(p.etablissement_ids, '{}'::text[])));
  if v_n > 0 then
    perform public.planning_refus('PLANNING_PERSONNE_ECARTEE', '23514',
      'Une personne de l''aperçu n''est plus active dans cet établissement : relisez l''aperçu avant de valider.', v_n::text);
  end if;
  -- Absences acceptées : la règle de l'aperçu des copies (planDuplication
  -- ne copie pas sur un jour d'absence). La saisie groupée n'en a jamais eu :
  -- aucune règle neuve ici.
  select count(*) into v_n
    from jsonb_to_recordset(v_creer) c("userId" text, date date)
   where p_type in ('semaines', 'jour', 'selection')
     and exists (select 1 from public.absences a
                  where a.etablissement_id = p_etablissement_id and a.user_id = c."userId"
                    and a.statut = 'acceptee' and c.date between a.date_debut and a.date_fin);
  if v_n > 0 then
    perform public.planning_refus('PLANNING_PERSONNE_ABSENTE', '23514',
      'Une absence couvre un jour de l''aperçu : relisez l''aperçu avant de valider.', v_n::text);
  end if;
  if v_passes and exists (select 1 from jsonb_to_recordset(v_creer) c(date date) where c.date < v_aujourdhui) then
    perform public.planning_refus('PLANNING_JOUR_PASSE', '22023', 'Un jour déjà passé n''est ni rempli ni vidé.');
  end if;

  -- 8. Chaque copie est justifiée par le type et recopie sa source telle
  -- qu'elle est en base.
  if p_type in ('semaines', 'jour', 'selection') then
    -- Source absente, d'une autre maison ou hors des paramètres.
    select count(*) into v_n
      from jsonb_to_recordset(v_creer) c(source text, "userId" text, date date)
      left join public.shifts s on s.id = c.source and s.etablissement_id = p_etablissement_id
     where s.id is null
        or (p_type = 'semaines' and not (s.date between v_debut and v_debut + 6
              and (v_personne is null or s.user_id = v_personne)
              and c."userId" = s.user_id and (c.date - s.date) = any (v_offsets)))
        or (p_type = 'jour' and not (s.date = v_jour and c."userId" = s.user_id and c.date = any (v_cibles)))
        or (p_type = 'selection' and not (s.id = any (v_sources) and c."userId" = any (v_users) and c.date = any (v_cibles)));
    -- Une source disparue depuis l'aperçu, ou d'une autre maison : périmé ;
    -- une source de la maison hors de l'opération : demande non justifiée.
    select count(*) into v_m
      from jsonb_to_recordset(v_creer) c(source text)
     where c.source is not null
       and not exists (select 1 from public.shifts s where s.id = c.source and s.etablissement_id = p_etablissement_id);
    if v_m > 0 then
      perform public.planning_refus('PLANNING_APERCU_PERIME', '40001', 'Le planning a changé depuis l''aperçu : relisez-le avant de valider.', 'source');
    end if;
    if v_n > 0 then
      perform public.planning_refus('PLANNING_CREATION_NON_JUSTIFIEE', '22023', 'Cette copie ne correspond pas à l''opération demandée.');
    end if;
    -- Contenu : celui de la source en base.
    if exists (select 1
                 from jsonb_to_recordset(v_creer) c(source text, debut time, fin time, pause int, poste text, "typeShift" text, note text)
                 join public.shifts s on s.id = c.source
                where c.debut is distinct from s.debut or c.fin is distinct from s.fin
                   or coalesce(c.pause, 0) <> coalesce(s.pause, 0)
                   or nullif(c.poste, '') is distinct from nullif(s.poste, '')
                   or coalesce(nullif(c."typeShift", ''), 'simple') <> coalesce(nullif(s.type_shift, ''), 'simple')
                   or nullif(c.note, '') is distinct from nullif(s.note, '')) then
      perform public.planning_refus('PLANNING_APERCU_PERIME', '40001', 'Le planning a changé depuis l''aperçu : relisez-le avant de valider.', 'source');
    end if;
  else
    if exists (select 1
                 from jsonb_to_recordset(v_creer) c("userId" text, date date, debut time, fin time, pause int, poste text, "typeShift" text, note text)
                where not (c."userId" = any (v_users)) or not (c.date = any (v_cibles))
                   or nullif(c.poste, '') is distinct from v_poste or nullif(c.note, '') is not null
                   or not exists (select 1 from jsonb_to_recordset(v_segments) g(debut time, fin time, pause int, "typeShift" text)
                                   where g.debut = c.debut and g.fin = c.fin and coalesce(g.pause, 0) = coalesce(c.pause, 0)
                                     and coalesce(nullif(g."typeShift", ''), 'simple') = coalesce(nullif(c."typeShift", ''), 'simple'))) then
      perform public.planning_refus('PLANNING_CREATION_NON_JUSTIFIEE', '22023', 'Cette saisie ne correspond pas à l''opération demandée.');
    end if;
  end if;

  -- 9. Chaque effacement est justifié par le type.
  if cardinality(v_ids) > 0 then
    if p_type = 'semaines' then
      select count(*) into v_n
        from public.shifts s
       where s.id = any (v_ids)
         and not (s.date = any (v_cibles)
                  and exists (select 1 from public.shifts src
                               where src.etablissement_id = p_etablissement_id
                                 and src.date between v_debut and v_debut + 6
                                 and (v_personne is null or src.user_id = v_personne)
                                 and src.user_id = s.user_id)
                  and exists (select 1 from public.profiles p
                               where p.id = s.user_id and p.actif is not false
                                 and p_etablissement_id = any (coalesce(p.etablissement_ids, '{}'::text[]))));
    else
      select count(*) into v_n
        from public.shifts s
       where s.id = any (v_ids)
         and not exists (select 1 from jsonb_to_recordset(v_creer) c("userId" text, date date, debut time, fin time)
                          where c."userId" = s.user_id and c.date = s.date
                            and pg_catalog.tsrange(c.date + c.debut, c.date + c.fin + case when c.fin < c.debut then interval '1 day' else interval '0' end, '[)')
                             && pg_catalog.tsrange(s.date + s.debut, s.date + s.fin + case when s.fin < s.debut then interval '1 day' else interval '0' end, '[)'));
    end if;
    if v_n > 0 then
      perform public.planning_refus('PLANNING_SUPPRESSION_NON_JUSTIFIEE', '22023', 'Un horaire à effacer ne fait pas partie de l''opération demandée.');
    end if;
  end if;

  -- 10. Aucun chevauchement après l'opération : entre copies, et avec ce qui reste.
  if exists (select 1
               from rows from (jsonb_to_recordset(v_creer) as ("userId" text, date date, debut time, fin time)) with ordinality a("userId", date, debut, fin, n)
               join rows from (jsonb_to_recordset(v_creer) as ("userId" text, date date, debut time, fin time)) with ordinality b("userId", date, debut, fin, n)
                 on b."userId" = a."userId" and b.date between a.date - 1 and a.date + 1 and b.n > a.n
                and pg_catalog.tsrange(a.date + a.debut, a.date + a.fin + case when a.fin < a.debut then interval '1 day' else interval '0' end, '[)')
                 && pg_catalog.tsrange(b.date + b.debut, b.date + b.fin + case when b.fin < b.debut then interval '1 day' else interval '0' end, '[)')) then
    perform public.planning_refus('PLANNING_PROPOSITION_INCOHERENTE', '22023', 'Deux copies se chevauchent : relisez l''aperçu.');
  end if;
  if exists (select 1
               from jsonb_to_recordset(v_creer) c("userId" text, date date, debut time, fin time)
               join public.shifts s on s.etablissement_id = p_etablissement_id and s.user_id = c."userId"
                and s.date between c.date - 1 and c.date + 1
              where not (s.id = any (v_ids))
                and pg_catalog.tsrange(c.date + c.debut, c.date + c.fin + case when c.fin < c.debut then interval '1 day' else interval '0' end, '[)')
                 && pg_catalog.tsrange(s.date + s.debut, s.date + s.fin + case when s.fin < s.debut then interval '1 day' else interval '0' end, '[)')) then
    perform public.planning_refus('PLANNING_APERCU_PERIME', '40001', 'Le planning a changé depuis l''aperçu : relisez-le avant de valider.', 'occupe');
  end if;

  -- 11. Écritures : trace de ce qui part, effacement, création.
  select coalesce(jsonb_agg(to_jsonb(s) order by s.id), '[]'::jsonb) into v_supprimes from public.shifts s where s.id = any (v_ids);
  select coalesce(jsonb_agg(to_jsonb(su) order by su.shift_id), '[]'::jsonb) into v_suivi from public.points_shifts_suivi su where su.shift_id = any (v_ids);
  select coalesce(jsonb_agg(to_jsonb(e) order by e.id), '[]'::jsonb) into v_echanges from public.echanges_horaires e where e.shift_id = any (v_ids);

  delete from public.shifts s where s.id = any (v_ids);

  with poses as (
    insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, pause, poste, type_shift, statut, pointage_debut, pointage_fin, note)
    select 'sp-' || gen_random_uuid()::text, p_etablissement_id, c."userId", c.date, c.debut, c.fin, coalesce(c.pause, 0),
           nullif(c.poste, ''), coalesce(nullif(c."typeShift", ''), 'simple'), 'confirmé', null, null, nullif(c.note, '')
      from rows from (jsonb_to_recordset(v_creer) as ("userId" text, date date, debut time, fin time, pause int, poste text, "typeShift" text, note text))
           with ordinality c("userId", date, debut, fin, pause, poste, "typeShift", note, n)
     order by c.n
    returning id, updated_at
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'maj', updated_at)), '[]'::jsonb) into v_crees from poses;

  update public.planning_operations o
     set crees = v_crees, supprimes = v_supprimes, suivi = v_suivi, echanges = v_echanges,
         resume = jsonb_build_object('crees', jsonb_array_length(v_crees), 'supprimes', cardinality(v_ids))
   where o.id = p_operation_id
  returning * into v_op;

  return public.planning_resultat(v_op, false);
end;
$$;

create or replace function public.planning_annuler(p_operation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_moi text := (select auth.uid())::text;
  v_op public.planning_operations;
  v_ids text[];
  v_remis text[];
  v_raisons text[] := '{}';
  v_n int;
  v_d date;
  v_retires jsonb;
begin
  if v_moi is null then
    perform public.planning_refus('PLANNING_CONNEXION_REQUISE', '42501', 'Connectez-vous pour modifier le planning.');
  end if;
  if p_operation_id is null then
    perform public.planning_refus('PLANNING_ANNULATION_REFUSEE', '42501', 'Cette opération ne peut pas être annulée.');
  end if;

  select * into v_op from public.planning_operations where id = p_operation_id for update;
  if not found or v_op.acteur_id <> v_moi then
    perform public.planning_refus('PLANNING_ANNULATION_REFUSEE', '42501', 'Cette opération ne peut pas être annulée.');
  end if;
  perform public.planning_verifier_acteur(v_op.etablissement_id);
  if v_op.statut = 'annulee' then
    return jsonb_build_object('operation_id', v_op.id, 'statut', 'annulee', 'rejoue', true, 'retires', '[]'::jsonb, 'remis', '[]'::jsonb);
  end if;

  v_ids := array(select c ->> 'id' from jsonb_array_elements(v_op.crees) c);
  v_remis := array(select r ->> 'id' from jsonb_array_elements(v_op.supprimes) r);

  -- Verrous : jours touchés, profils des horaires à remettre, copies.
  for v_d in
    select distinct x.d + v.k as d from (
      select s.date as d from public.shifts s where s.id = any (v_ids)
      union select (r ->> 'date')::date from jsonb_array_elements(v_op.supprimes) r
    ) x cross join (values (-1), (0), (1)) v(k) order by 1
  loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('planning|' || v_op.etablissement_id || '|' || v_d::text, 0));
  end loop;
  perform 1 from public.profiles p where p.id in (select r ->> 'user_id' from jsonb_array_elements(v_op.supprimes) r) order by p.id for share;
  select count(*) into v_n from (select 1 from public.shifts s where s.id = any (v_ids) order by s.id for update) x;

  -- Conflits : tout ou rien.
  if v_n <> cardinality(v_ids) then v_raisons := pg_catalog.array_append(v_raisons, 'supprime'::text); end if;
  if exists (select 1 from jsonb_array_elements(v_op.crees) c join public.shifts s on s.id = c ->> 'id'
              where s.updated_at is distinct from (c ->> 'maj')::timestamptz
                 or s.etablissement_id <> v_op.etablissement_id) then
    v_raisons := pg_catalog.array_append(v_raisons, 'modifie'::text);
  end if;
  if exists (select 1 from public.shifts s where s.id = any (v_ids) and (s.pointage_debut is not null or s.pointage_fin is not null)) then
    v_raisons := pg_catalog.array_append(v_raisons, 'pointe'::text);
  end if;
  if exists (select 1 from public.shifts s where s.id = any (v_remis)) then
    v_raisons := pg_catalog.array_append(v_raisons, 'id_reutilise'::text);
  end if;
  if exists (select 1 from jsonb_array_elements(v_op.supprimes) r
              where not exists (select 1 from public.profiles p
                                 where p.id = r ->> 'user_id' and p.actif is not false
                                   and v_op.etablissement_id = any (coalesce(p.etablissement_ids, '{}'::text[])))) then
    v_raisons := pg_catalog.array_append(v_raisons, 'personne'::text);
  end if;
  if exists (select 1 from jsonb_array_elements(v_op.supprimes) r
               join public.shifts s on s.etablissement_id = v_op.etablissement_id and s.user_id = r ->> 'user_id'
                and s.date between (r ->> 'date')::date - 1 and (r ->> 'date')::date + 1 and not (s.id = any (v_ids))
                and pg_catalog.tsrange(s.date + s.debut, s.date + s.fin + case when s.fin < s.debut then interval '1 day' else interval '0' end, '[)')
                 && pg_catalog.tsrange((r ->> 'date')::date + (r ->> 'debut')::time, (r ->> 'date')::date + (r ->> 'fin')::time + case when (r ->> 'fin')::time < (r ->> 'debut')::time then interval '1 day' else interval '0' end, '[)')) then
    v_raisons := pg_catalog.array_append(v_raisons, 'occupe'::text);
  end if;
  if cardinality(v_raisons) > 0 then
    perform public.planning_refus('PLANNING_ANNULATION_CONFLIT', '40001',
      'Le planning a changé depuis cette opération : rien n''a été annulé.', array_to_string(v_raisons, ','));
  end if;

  select coalesce(jsonb_agg(s.id order by s.id), '[]'::jsonb) into v_retires from public.shifts s where s.id = any (v_ids);
  delete from public.shifts s where s.id = any (v_ids);

  insert into public.shifts (id, etablissement_id, user_id, date, debut, fin, pause, poste, type_shift, statut,
                             pointage_debut, pointage_fin, note, created_at, pointage_fin_auto)
  select r.id, r.etablissement_id, r.user_id, r.date, r.debut, r.fin, r.pause, r.poste, r.type_shift, r.statut,
         r.pointage_debut, r.pointage_fin, r.note, r.created_at, coalesce(r.pointage_fin_auto, false)
    from jsonb_populate_recordset(null::public.shifts, v_op.supprimes) r;

  -- Suivi des points et échanges des horaires remis : ceux d'avant l'opération.
  delete from public.points_shifts_suivi su where su.shift_id = any (v_remis);
  insert into public.points_shifts_suivi
  select * from jsonb_populate_recordset(null::public.points_shifts_suivi, v_op.suivi);
  insert into public.echanges_horaires
  select * from jsonb_populate_recordset(null::public.echanges_horaires, v_op.echanges)
  on conflict (id) do nothing;

  update public.planning_operations o
     set statut = 'annulee', annulee_le = now(), annulee_par = v_moi
   where o.id = v_op.id;

  return jsonb_build_object(
    'operation_id', v_op.id,
    'statut', 'annulee',
    'rejoue', false,
    'retires', v_retires,
    'remis', coalesce((select jsonb_agg(to_jsonb(s) order by s.date, s.debut, s.id) from public.shifts s where s.id = any (v_remis)), '[]'::jsonb));
end;
$$;

revoke all on function public.planning_refus(text, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.planning_resultat(public.planning_operations, boolean) from public, anon, authenticated, service_role;
revoke all on function public.planning_verifier_acteur(text) from public, anon, authenticated, service_role;
revoke all on function public.planning_appliquer(uuid, text, text, jsonb, jsonb) from public, anon, service_role;
revoke all on function public.planning_annuler(uuid) from public, anon, service_role;
grant execute on function public.planning_appliquer(uuid, text, text, jsonb, jsonb) to authenticated;
grant execute on function public.planning_annuler(uuid) to authenticated;

comment on function public.planning_appliquer(uuid, text, text, jsonb, jsonb) is
  'P0-B-22 : applique une duplication ou une saisie groupée du planning en une transaction, après validation de chaque ligne sous verrou. Idempotente par p_operation_id.';
comment on function public.planning_annuler(uuid) is
  'P0-B-22 : annule une opération de planning_appliquer à partir de la trace du serveur ; refus entier au moindre conflit.';

commit;
