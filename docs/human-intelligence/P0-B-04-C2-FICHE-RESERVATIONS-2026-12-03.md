# P0-B-04, C2 : fiche de remise au chantier Réservations, questions et plan d'une maison éteinte (03.12.2026)

**Statut** : préparée par Human Intelligence dans le lot P0-B-20, **non remise**. La remise à la session ou au chantier Réservations est un message à un autre chantier : elle attend l'accord écrit de Jérémy. Aucune branche du chantier Réservations n'a été touchée.

**Priorité** : P2, non bloquant pour Human Intelligence (revue de P0-B-04, partie 1 section 3, et partie 2 section 3).

## 1. Objet

Deux fonctions publiques de la réservation de table en ligne, à corriger ensemble :

| Fonction | Définition en vigueur | Appelant |
| --- | --- | --- |
| `public.table_en_ligne_questions(p_adresse text)`, STABLE, SECURITY DEFINER, `anon` | `20261125_resa_questions_en_ligne` | `src/reservation/ReservationTable.jsx` |
| `public.table_en_ligne_plan(p_adresse, p_jour, p_heure, p_personnes, p_service)`, STABLE, SECURITY DEFINER, `anon` | `20261122_table_en_ligne_reperes` (créée par `20261122_reservation_choix_table`) | `ReservationTable.jsx`, `PlanChoixTable.jsx` |

Les deux retrouvent la maison par l'adresse (`slug`) des paramètres de réservation et la condition `en_ligne_actif` ; aucune ne lit `etablissements.actif`, contrairement à la carte publique, aux comptages et appels de la carte, à la commande par QR et à l'ouverture des demandes de chambre (P0-B-04, sections 6.3 à 6.8). Les deux fonctions de la borne ne le lisent pas non plus, mais c'est une autre question (risque H3, Human Intelligence).

## 2. Défaut démontré

Une maison éteinte (`etablissements.actif = false`) dont la réservation en ligne reste allumée sert encore :

- ses questions facultatives (libellés et choix) ;
- son plan de salle : géométrie des tables des salles choisies, identifiant et nom des tables libres, repères « très demandée ».

Aucune donnée personnelle n'est exposée.

- Test : `devenv/tests/anon.test.mjs`, « P0-B : une maison éteinte ne devrait plus servir ses questions ni son plan de réservation en ligne », marqué todo depuis P0-B-04. Il attend `[]` pour les questions et `{ ouvert: false, raison: 'ferme' }` pour le plan.
- Reproduction sur la sandbox locale : `npm run db:local`, puis `npm run test:rls`.

## 3. Critères d'acceptation (fixés par Human Intelligence)

| Situation | Résultat attendu |
| --- | --- |
| Maison active, réservation en ligne ouverte | Fonctionnement normal |
| Réservation en ligne fermée | Réponse fermée |
| Maison éteinte | Aucun contenu public |
| Maison inconnue | Réponse neutre |
| Réactivation de la maison | Fonctionnement rétabli |

Les deux fonctions sont corrigées dans le même lot. Une maison éteinte ne doit pas se distinguer d'une maison inconnue ou d'une réservation fermée par sa réponse.

## 4. Question préalable à trancher

Vérifier le sens métier exact de `etablissements.actif` avant de coder : maison désactivée administrativement, fermeture temporaire, suspension commerciale ou sortie définitive (risque H3 de P0-B-04, décision de Jérémy). Si une maison suspendue doit garder sa réservation en ligne, la règle se pose explicitement et le test todo s'ajuste avec elle.

## 5. Hors de cette fiche

L'envoi de la demande de réservation passe par l'Edge Function `spa-mailer`, hors du périmètre de P0-B-04 : son comportement pour une maison éteinte n'a pas été vérifié. Le chantier dit s'il la contrôle dans le même lot ou s'il l'inscrit à part.

## 6. Tests attendus du chantier

- Le test todo ci-dessus devient un test ordinaire et passe (ou s'ajuste à la décision de la section 4, avec la même exigence d'une réponse neutre).
- Un test de réactivation : la maison rallumée sert de nouveau ses questions et son plan.
- Les tests existants des deux fonctions dans `devenv/tests/anon.test.mjs` restent verts (questions de la maison seulement, réservation éteinte, chaque refus du plan, table prise anonyme, table retirée absente, rien d'une autre maison), ainsi que le contrôle du catalogue des fonctions anonymes.

## 7. Livraison

- Migration qui redéfinit les deux fonctions sans changer leur signature ni leur forme de réponse, compatible avec le front en ligne ; essayée sur la base locale (appliquer, rejouer, revenir en arrière, `npm run db:comparer-schema`), jamais à blanc sur la production.
- Inscrite au manifeste de la sandbox en `non-appliquee` jusqu'à son application, puis livrée par le chantier Réservations avec son propre retour arrière, selon « Deployment safety » du CLAUDE.md et `.claude/rules/gouvernance-sessions.md`.
- Application en production par Jérémy ou sur son feu vert écrit.

## 8. Références

- `docs/human-intelligence/P0-B-04-LIVRAISON-2026-12-03.md`, sections 6.11, 6.12, 7, 8 et 9.
- `docs/human-intelligence/P0-B-04-REVUE-CHATGPT-2026-12-03.md`, partie 1 sections 3 et 4 (H3), partie 2 section 3.
- `docs/human-intelligence/P0-B-BACKLOG-2026-12-03.md`, « Suites de la revue de P0-B-04 ».
