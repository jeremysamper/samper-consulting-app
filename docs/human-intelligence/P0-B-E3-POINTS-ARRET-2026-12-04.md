# P0-B-E3 : points d'arrêt E3-05 étape 2 et E3-C2 (04.12.2026)

Copie des deux notes envoyées au superviseur pendant le lot, versée au dépôt à sa demande (le dossier des notes de l'application ne se garde pas avec le dépôt). Texte tel qu'envoyé. Les suites (a1 écarté, verrous mortels mesurés, constats au backlog P0-B-E3-A et B) sont dans `P0-B-E3-LIVRAISON-2026-12-04.md`.

## P0-B-E3, point d'arrêt E3-05 étape 2 : fermer la suppression directe sur shifts

Branche locale `hi-p0b-e3`, rien de poussé. Base locale seulement. Niveaux de preuve : X exécution (base locale ou vrai V0 installé), S lecture du source.

### Commits

| Commit | Objet |
| --- | --- |
| f32b0159 | Étape 1 : `planning_supprimer` (migration additive `20261204_planning_supprimer`, non appliquée), front V2 par elle (fiche, sélection, annulation d'une copie), démo, tests |
| d609ee29 | Manifeste et copie locale de la migration, synchronisation réussie, B-02A intacte |
| 8c3d8efc | Prototype de l'étape 2 en variante locale (a1, a2), jamais livré ; parcours sur le vrai V0 installé sous a2 |

Étape 1, `planning_supprimer(p_etablissement_id, p_horaires [{id, maj}])` : droits de la policy `shifts_delete` (planning_verifier_acteur, compte actif), un horaire d'une autre maison traité comme absent (ni verrou, ni effacement, même réponse), version relue sous verrou de ligne (40001 si changé), verrou du jour partagé avec `planning_appliquer`, tout ou rien, rejeu sans effet. Aucun refus neuf : horaire pointé, jour passé, personne partie se suppriment comme avec la policy. Sans la fonction en base, le front V2 ne supprime rien et le dit, jamais de repli sur la suppression directe. Tests : 7 de sécurité (X), 6 unitaires.

### Qui supprime des horaires aujourd'hui (recherche citée)

Motifs : `deleteShifts?\(`, `from('shifts')...delete`, `delete from (public.)shifts`, sur `src/`, `components/`, `supabase/functions/`, `supabase/migrations/`, `api/`, `scripts/`.

| Chemin | Où | Après fermeture |
| --- | --- | --- |
| V2, fiche d'un horaire | `src/modules/planning/Planning.jsx` (deleteShift) | `planning_supprimer` (f32b0159) |
| V2, sélection groupée | `Planning.jsx` (doBulkDelete) | `planning_supprimer` |
| V2, annulation d'une copie | `useEcrituresHoraires.js` (annulerCopie) | `planning_supprimer` |
| V2, duplication et saisie groupée Remplacer | `planning_appliquer`, `planning_annuler` (SECURITY DEFINER) | inchangé |
| V0 (production), fiche, sélection, Remplacer, saisie groupée Remplacer, annulation | `legacySupabase.js` deleteShift, deleteShifts (1603b15e : Planning.jsx:573, 930, 1061 ; ecrituresDuplication.js:20, 45 ; useEcrituresHoraires.js:240) | direct |
| Application historique `/index.html` (intouchable) | `components/supabase.js:312` ; `components/planning.jsx:228` (fiche), 409 (copier une journée, Remplacer), 476 (copier la semaine, Remplacer), 555 (démultiplier) | direct |
| Suppression d'une maison (Paramètres, consultant) | `legacySupabase.js:252`, `components/supabase.js:110` : cascade `shifts_etablissement_id_fkey` | cascade |
| Edge Functions | aucune ne supprime d'horaire (`alerts-evaluator` lit seulement) ; `delete-user` supprime un profil, bloqué par `shifts_user_id_fkey` en RESTRICT (20261203_historiques_rh_restrict, non appliquée ; en production la clé est en CASCADE) | inchangé |
| Routes `api/` | aucune | - |

### Mesures (X, `devenv/tests/planning-fermeture-suppression.test.mjs`, vrai code de V0 extrait de 1603b15e, B-02A en place)

| Geste | Sans fermeture | a1, policy retirée | a2, droit DELETE retiré |
| --- | --- | --- | --- |
| V0 Remplacer, personne désactivée après l'aperçu | semaine cible perdue (23514, remise en échec) | intacte, mais V0 annonce « remise échouée » (23514) | intacte, refus 42501 visible |
| V0 Remplacer, personnes actives | remplacé | V0 croit avoir remplacé : 8 lignes, 4 chevauchements | refusé (42501), rien ne change |
| V0 suppression d'un horaire | supprimé | muette : sans erreur, l'horaire reste | refus 42501 visible |
| V2 `planning_supprimer` | supprime | supprime | supprime |
| Suppression d'une maison (cascade) | passe | passe | passe |
| Remise de la variante | - | identique octet pour octet | identique octet pour octet |

Vrai V0 installé (service worker, `e2e/pwa/anciens-clients-planning.pwa.mjs`, X) sous a2 : la semaine cible reste intacte, aucune copie, « Duplication impossible. Vous n'avez pas le droit de faire cette action. » s'affiche. Le todo de la protection livrée reste.

### a, c et d côte à côte

| | a2, droit DELETE retiré | a1, policy retirée | c, déclencheur au-delà de N lignes | d, B-02A seulement après la sortie de V0 |
| --- | --- | --- | --- | --- |
| Ferme un accès | oui | oui | en partie | non |
| V0, personne désactivée, B-02A en place | intacte, refus visible (X) | intacte, message trompeur (X) | intacte au-delà de N lignes, perdue en deçà (S) | pas de B-02A tant que V0 vit : pas de perte (S) |
| V0, personnes actives | Remplacer et supprimer refusés, visibles (X) | suppression muette, chevauchements (X) | Remplacer refusé au-delà de N | comme aujourd'hui |
| `/index.html` | supprimer refusé, visible ; copier une journée et la semaine s'arrêtent avant de créer ; démultiplier avale l'erreur (console) et crée quand même : chevauchements (S, planning.jsx:555) | tout muet, Remplacer ajoute à côté (S) | boucles d'une ligne : aucune protection, perte sous B-02A (S) | B-02A casse `/index.html` comme V0 (effacer puis créer) : la sortie doit couvrir aussi `/index.html` (S) |
| V2 et cascade d'une maison | passent (X) | passent (X) | à démontrer (une cascade est une instruction DELETE sur shifts) | passent |
| Expand puis contract | migration et front V2 d'abord, fermeture ensuite | idem | idem | aucune fermeture |
| Risque restant | V0 et `/index.html` ne suppriment plus jusqu'à leur mise à jour | données incohérentes sans signal | partiel | coupure réseau entre DELETE et INSERT (défaut d'avant) ; preuve de la sortie de V0 sans aucune donnée d'appareil impossible |
| Retour arrière | `grant delete on public.shifts to authenticated` | recréer la policy | retirer le déclencheur | - |

a1 est à écarter : il protège la semaine par hasard et corrompt en silence le reste.

### Diff proposé pour l'étape 2 (non écrit dans le dépôt)

```sql
-- supabase/migrations/2026MMJJ_shifts_suppression_directe_fermee.sql
-- Contract d'E3-05 : après planning_supprimer en production et le front V2
-- en ligne. La policy shifts_delete reste (inerte), retirée plus tard.
begin;
set local lock_timeout = '3s';
revoke delete on public.shifts from authenticated;
commit;
-- Retour arrière : grant delete on public.shifts to authenticated;
```

Ordre proposé : `20261204_planning_operations_atomiques`, `20261204_planning_supprimer`, front V2 ; puis a2 ; puis B-02A. Avec a2 en place, B-02A ne peut plus faire perdre de semaine à V0 ni à `/index.html`. Le prix : refus visibles sur V0 et `/index.html` jusqu'à leur mise à jour (`/index.html` ne se met jamais à jour : ses suppressions restent refusées). d évite ce prix mais garde B-02A bloquée sans preuve possible de la sortie de V0.

### Constats hors périmètre

- `authenticated` garde TRUNCATE sur shifts (droit par défaut de Supabase) : pas d'accès par l'API, à retirer dans un contract éventuel.
- Policy `etabs_write` (ALL, `current_user_role() = 'consultant'`) : un consultant peut supprimer n'importe quelle maison, même hors de ses établissements. Lecture seule, rien changé.
- Revue de sécurité automatique sur f32b0159 (liste de rôles) : faux positif ; la policy effective porte `gouvernante` (20261127_roles_hotel_droits), comparée par le test de schéma de planning-atomique.test.mjs.

## P0-B-E3, point d'arrêt E3-C2 : garde de chevauchement sur shifts (prototype)

Branche locale `hi-p0b-e3`, rien de poussé. Base locale seulement. Niveaux de preuve : X exécution (base locale), S lecture du source.

### Commit

| Commit | Objet |
| --- | --- |
| 027b9f07 | Variante locale `devenv/tests/variantes/e3c2-garde-chevauchement.sql` (et `.retrait.sql`), jamais dans `supabase/migrations` ; test `devenv/tests/planning-garde-chevauchement.test.mjs` (testSchema) qui la pose dans chaque portée puis la retire dans un finally |

Résultat (X) : 2 tests, 12 sous-tests verts en 50 s. Schéma public remis octet pour octet après chaque portée (inventaire `4289 90c8b88e432856b8c58617a01472963b`). B-02A vérifiée au départ (déclencheur actif, empreinte `b4fffa2c`), sinon arrêt.

### Diff proposé (contenu de la variante, non écrit en migration)

```sql
create or replace function public.shifts_garde_chevauchement()
returns trigger language plpgsql security definer set search_path = ''
as $fonction$
declare v_portee text := tg_argv[0]; v_plage pg_catalog.tsrange; j integer;
begin
  -- portée mal posée : 22023 HORAIRE_GARDE_PORTEE
  if tg_op = 'UPDATE' and new.user_id is not distinct from old.user_id
     and new.etablissement_id is not distinct from old.etablissement_id
     and new.date is not distinct from old.date
     and new.debut is not distinct from old.debut
     and new.fin is not distinct from old.fin then
    return null;                      -- clé inchangée : rien n'est lu
  end if;
  if new.user_id is null or ... or new.fin = new.debut then return null; end if;  -- horaire vide
  -- verrous du moteur : planning|maison|jour, veille, jour, lendemain
  -- portée toutes : planning-personne|personne|jour, veille, jour, lendemain
  v_plage := tsrange(date + debut, date + fin (+ 1 jour si fin < debut), '[)');
  if exists (select 1 from public.shifts s where s.user_id = new.user_id and s.id <> new.id
               and s.date between new.date - 1 and new.date + 1
               and (v_portee = 'toutes' or s.etablissement_id = new.etablissement_id)
               and plage(s) && v_plage) then
    raise exception using errcode = '23P01',
      message = 'Cet horaire chevauche un autre horaire de la même personne.',
      detail = 'HORAIRE_CHEVAUCHEMENT';
  end if;
  return null;
end $fonction$;
revoke all on function public.shifts_garde_chevauchement() from public, anon, authenticated, service_role;
create trigger trg_shifts_garde_chevauchement
  after insert or update of user_id, etablissement_id, date, debut, fin on public.shifts
  for each row execute function public.shifts_garde_chevauchement('maison');  -- ou 'toutes'
-- Retour arrière : drop trigger trg_shifts_garde_chevauchement on public.shifts;
--                  drop function public.shifts_garde_chevauchement();
```

Clé inchangée, deux étages : le déclencheur ne part que si une colonne clé est nommée dans la mise à jour (aucune fonction de pointage n'en nomme), puis la fonction rend la main si aucune n'a changé de valeur (un écran qui renvoie la ligne entière). Aucune exemption de pointage n'est écrite : il n'y en a pas besoin, et une exemption serait un contournement.

### Mesures (X, sur des chevauchements déjà là, posés avant la garde)

| Geste | Portée maison | Portée toutes |
| --- | --- | --- |
| Statut et note | passe | passe |
| Ligne renvoyée entière, clés identiques | passe | passe |
| `pointer_arrivee`, `pointer_depart` | passent | passent |
| `pointer_offline` arrivée et départ | applied, applied | applied, applied |
| `pointer_hors_planning` puis départ | passe (horaire vide) | passe |
| `clore_pointages_oublies` (fin automatique) | 1 clos, `pointage_fin_auto` vrai | idem |
| `pointer_borne` arrivée, départ, hors planning | passent | passent |
| Clé changée qui recoupe encore (fin raccourcie) | 23P01, ligne inchangée | 23P01 |
| Clé changée vers un créneau libre (jointif) | passe | passe |
| Ajout qui recoupe, même maison | 23P01 | 23P01 |
| Ajout qui recoupe un horaire d'une autre maison | passe (limite) | 23P01, même refus qu'en une maison, rien sur l'autre maison |
| Ordre 1 : moteur écrit, pas validé, ajout direct | attend 2,9 s puis 23P01, 0 chevauchement | idem |
| Ordre 2 : ajout direct écrit, pas validé, moteur | attend 2,9 s puis 40001 PLANNING_APERCU_PERIME, rien d'écrit | idem |
| Moteur d'une maison, personne prise dans l'autre | passe, 1 chevauchement (limite) | 23P01 depuis `planning_appliquer`, rien d'écrit |
| Deux ajouts directs en même temps, deux maisons | 10 ms, 1 chevauchement (limite) | attend 2,9 s puis 23P01 |

### Limites et constats

1. V0 et `/index.html` (S, déduit du parcours B-02A mesuré en X dans 8c3d8efc, pas rejoué avec la garde) : Remplacer efface d'abord par DELETE direct puis crée. Une copie refusée par la garde (veille de nuit en portée maison, autre maison en portée toutes) fait perdre la semaine cible comme B-02A. La garde est une source de refus neuve : elle vient après a2 (E3-05), comme B-02A.
2. Corrections du passé : une clé changée sur un horaire qui recoupe encore est refusée, même pour un jour passé (B-02A, elle, laisse corriger le passé). Le nombre de chevauchements déjà en production est inconnu (E3-C3, lecture distante, attend l'accord écrit de Jérémy). À décider : exempter ou non les corrections d'un jour passé.
3. Portée toutes, confidentialité : le refus ne dit ni la maison, ni l'heure, ni l'horaire, mais il révèle qu'une personne que l'on planifie est déjà prise ailleurs à cette heure. Et l'attente d'un verrou par personne est mesurable. Inhérent à toute garde entre maisons : décision RH de Jérémy.
4. Interblocage (S, non mesuré) : en portée toutes, deux opérations du moteur dans deux maisons qui touchent les mêmes personnes dans un ordre différent peuvent finir en 40P01 ; de même deux insertions de plusieurs lignes en un seul ordre différent (V0, copier la semaine), dans les deux portées. Effet : un refus, transaction annulée, rien de perdu.
5. Isolation : la garde voit les écritures concurrentes parce que l'API travaille en READ COMMITTED. Une transaction en REPEATABLE READ garderait son image et pourrait ne pas voir l'autre ligne. Aucun usage relevé dans l'app (S, non vérifié partout).
6. `vitrine.avancer()` écrit en `session_replication_role = replica` : la garde ne part pas, comme B-02A (contournement voulu de la maison Démo).
7. `echange_decider` change la personne : un échange vers quelqu'un déjà pris à cette heure est refusé en 23P01 (S, non testé). En portée toutes, `planning_appliquer` rend le refus d'une autre maison en 23P01 HORAIRE_CHEVAUCHEMENT et non en code PLANNING_* : l'écran V2 affiche le message tel quel (S).
8. Portée maison seule : elle n'ajoute que les écritures directes (V0, `/index.html`, API) et la fenêtre de concurrence ; le moteur refuse déjà dans la maison.

### Proposition

Ordre, si la garde est retenue : `20261204_planning_operations_atomiques`, `20261204_planning_supprimer`, front V2, a2 (E3-05), B-02A, puis la garde en portée maison. La portée toutes après la décision du point 3. Le point 2 (corrections du passé) se tranche avant toute écriture en migration. Aucune garde n'est posée sur shifts tant que ChatGPT puis Jérémy n'ont pas arbitré.
