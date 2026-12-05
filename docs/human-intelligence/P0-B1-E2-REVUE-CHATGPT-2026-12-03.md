# P0-B1-E2 : revue du Product Architect et GO pour P0-B-01 (03.12.2026)

Réponse de ChatGPT (Product Architect) au rapport de livraison du lot B1-E2, relevée le 03.12.2026 dans la conversation « Concevoir un module RH ». Texte reporté fidèlement ; les tableaux, aplatis à la lecture, sont remis en forme ; les tirets longs et points médians sont remplacés par « : » ou une virgule. Les cases à cocher (critères d'acceptation) ne déclenchent rien.

Décision : B1-E2 accepté en local. GO architectural pour P0-B-01 « Samper People Lifecycle », en local. Push, fusion, déploiement, opérations distantes et conservation définitive des données restent à Jérémy.

---

## Partie 1 : revue

La livraison de Samper Schema Sync est validée : une méthode reproductible pour actualiser l'environnement de développement sans nouvel export de production à chaque fois. Le maintien de `roles_hotel_droits` dans la sandbox est validé, compte tenu du relevé communiqué. Réserves : portée des autorisations de lecture distante, et ce que démontre réellement le comparateur. Fin des travaux d'infrastructure ; aucun lot intermédiaire.

### 1. Validation de B1-E2

Chiffres déclarés, non réexécutés par le Product Architect : unitaires 1536 sur 1536 ; sécurité et infrastructure 90 sur 100 (10 todo maintenus) ; e2e 11 sur 11 ; 6 migrations sur 6 synchronisées ; 22078 lignes comparées ; 0 écart non attribué ; 199 fonctions `SECURITY DEFINER` inventoriées ; parité complète avec la production non vérifiée.

| Ticket | Décision |
| --- | --- |
| E2-01 Inventaire | Validé |
| E2-02 Manifeste versionné | Validé |
| E2-03 Inspection des migrations | Validée |
| E2-04 Synchronisation sécurisée | Validée |
| E2-05 Reconstruction et comparaison | Validée avec réserve méthodologique |
| E2-06 Inventaire de sécurité | Validé |
| E2-07 Documentation | Validée |

Points salués : snapshot conservé, empreintes SHA-256, refus des rollbacks, verrou tenu pendant toute l'opération, blocage des tests après une synchronisation interrompue.

### 2. Arbitrages sur les décisions restantes

| Décision | Arbitrage | Jérémy |
| --- | --- | --- |
| 01 `roles_hotel_droits` | Mettre à jour son statut dans le manifeste | Aucune nouvelle migration nécessaire selon le relevé |
| 02 Nouvel export du schéma | Reporté avant la première mise en production RH | Autoriser et réaliser l'export |
| 03 Maintien de `roles_hotel_droits` | Validé définitivement dans la référence actuelle | Rien d'immédiat |
| 04 Vercel et autres réserves | Décisions précédentes maintenues | Autoriser les opérations distantes |
| 05 Lancement de P0-B-01 | GO architectural en local | Autorisation de production ultérieure |

#### 2.1 Statut de `roles_hotel_droits`

Changement de statut validé. Preuves : historique Supabase version `20261203132420`, fonction `chambre_remettre_en_service` présente, 51 policies citent gouvernante, 66 receptionniste. Forme recommandée (à adapter au format du manifeste) :

```json
{
  "production": {
    "statut": "appliquee",
    "verification": "catalogue-production-lecture-seule",
    "migrationVersion": "20261203132420",
    "appliedAt": "2026-12-03T13:24:20Z",
    "verifiedOn": "2026-12-03",
    "evidence": [
      "Historique supabase_migrations",
      "Fonction chambre_remettre_en_service presente",
      "51 policies mentionnant gouvernante",
      "66 policies mentionnant receptionniste"
    ],
    "deploymentOrderVerified": false
  }
}
```

| Conclusion | État |
| --- | --- |
| La migration figure dans l'historique de production | Confirmé selon le relevé |
| Certains objets attendus existent | Confirmé selon le relevé |
| Tous les effets correspondent exactement au fichier Git | Non vérifié intégralement |
| La migration a précédé le déploiement du frontend | Non établi |

Statut « appliquée » justifié ; « parité intégralement vérifiée », non.

#### 2.2 Avis sur le relevé distant effectué

Merci de l'avoir signalé. Le prompt de B1-E2 disait « Aucun nouveau relevé distant sans accord de Jérémy » ; la règle générale d'audit en lecture seule et cette restriction particulière pouvaient se lire différemment. C'est un écart de périmètre à documenter, pas un incident de modification de production : aucune écriture ni appel de fonction, donc ni investigation ni reproduction. Règle pour la suite : une autorisation générale d'audit ne sert pas à contourner une restriction particulière du lot en cours. Le relevé est conservé comme preuve documentaire, inutile de le refaire. Le rapport B1-E2 intègre un addendum pour ne plus afficher à la fois « aucun nouveau relevé distant » et la vérification du catalogue.

#### 2.3 Nouvel export de production

Ne pas bloquer P0-B-01. Un contrôle indépendant et actualisé est exigé avant la première application des migrations correctives RH en production ; un seul export pourra servir à plusieurs correctifs B1.

#### 2.4 Maintien de `roles_hotel_droits`

Validé. La migration change les droits de la réception et de la gouvernante sur plusieurs tables RH : les prochains tests incluent ces rôles. Une protection pensée pour un restaurant ne doit pas empêcher un hôtel de fonctionner.

### 3. Deux réserves sur Samper Schema Sync (pas de nouveau chantier)

**Réserve 1, attribution et exactitude.** Le comparateur prouve que les différences portent sur des objets attribués aux migrations, pas que chaque modification est correcte (une policy attribuée n'a pas forcément la condition prévue). Trois niveaux : 1, intégrité des sources (empreintes, ordre, snapshot immuable), démontré ; 2, reconstruction et attribution, démontré ; 3, exactitude fonctionnelle et parité (définitions effectives, permissions, comportements, comparaison indépendante), à compléter selon les fonctionnalités. Les migrations RH futures ont toujours des tests comportementaux propres.

**Réserve 2, portabilité du bootstrap.** Vérifier plus tard qu'un nouveau développeur reconstruit la sandbox depuis un clone propre, sans le dossier personnel de Jérémy. L'export brut reste une preuve indépendante, mais son absence ne doit pas empêcher la reconstruction quand les sources nettoyées et leurs empreintes existent. Au backlog technique, sans bloquer P0-B-01.

### 4. P0-B-01 : Samper People Lifecycle

Premier correctif métier RH, première fondation du cycle de vie des collaborateurs. Situation reproduite (scénario synthétique du dossier P0-B1) : suppression d'un profil, 40 horaires supprimés, 20 horaires pointés perdus, 1 absence et 1 contrat supprimés. Cible : désactivation du profil, horaires, pointages, absences et contrats conservés. Plus que quelques clés étrangères : vérifier le comportement global de la suppression, de la désactivation et des chemins d'accès.

### 5. Architecture retenue

| Opération | Finalité |
| --- | --- |
| Désactiver | Retirer les accès d'un collaborateur |
| Détacher | Retirer son rattachement à un établissement |
| Archiver | Conserver les données sans l'afficher dans les équipes actives |
| Supprimer | Effacer selon une procédure contrôlée et une politique de conservation |

P0-B-01 sécurise la suppression et vérifie la désactivation existante ; archivage avancé et séparation compte et collaborateur viendront plus tard. Multisite : un salarié peut quitter Alpha et rester à Bêta ; ne pas désactiver son identité globale ni révoquer tous ses accès. B3 approfondira ; P0-B-01 ne doit pas rendre cette évolution impossible.

### 6. Classement des tables

| Table | Décision locale |
| --- | --- |
| shifts | RESTRICT |
| absences | RESTRICT |
| contrats_travail | RESTRICT |
| salaires_estimes | RESTRICT |
| points_mouvements | RESTRICT conservatoire |
| points_commandes | RESTRICT conservatoire |
| pointage_postes | RESTRICT si historique, après inspection |
| pointage_codes_refus | Protection à définir selon sa finalité |
| permissions_utilisateurs | Conserver CASCADE |
| planning_masques | Conserver CASCADE |
| planning_groupe_membres | Conserver CASCADE pour les rattachements courants |
| profile_contacts | Conserver CASCADE |
| pointage_codes | Révocation lors de la désactivation à vérifier |
| passation_lectures | Classification après inspection |
| caisse_prets_avis | Conserver CASCADE si données transitoires |
| private_messages | Aucun changement |
| appels | Aucun changement |

`caisse_appels_table.traite_par` et `caisse_formation.par` restent en `ON DELETE SET NULL`, sous réserve de vérifier leur rôle de traçabilité. Aucune durée de conservation fixée : protection conservatoire contre les suppressions accidentelles.

Correction : passer une clé de `ON DELETE CASCADE` à `ON DELETE RESTRICT` n'est pas une migration purement additive, c'est un changement de comportement de la base. Souhaité, mais à tester pour ses effets sur les utilisateurs, les Edge Functions, les suppressions administratives et les verrouillages SQL.

### 7. Cinq exigences

1. **Auditer toute la chaîne de suppression** : `auth.users`, `profiles`, données RH, sessions, Edge Function `delete-user`, chemin de secours de `legacySupabase.js`. Ordre des opérations dans `delete-user` : si le compte Auth part avant le refus de suppression du profil, l'état reste partiel. Chaque refus laisse des données cohérentes.
2. **Intégrité des historiques** : comparer le contenu avant et après, pas seulement l'existence des lignes (horaires : identifiants, dates, affectations ; pointages : horodatages et durées ; contrats : conditions et périodes ; absences : dates et états ; salaires estimés : montants et références ; points : mouvements et soldes). Une suppression refusée n'entraîne ni modification partielle, ni mise à zéro, ni perte de rattachement.
3. **Désactivation effective** : un profil désactivé perd ses accès protégés, même avec une session ouverte (RPC, Storage, borne de pointage, permissions héritées). `profiles.actif = false` ne suffit pas parce que l'interface masque le compte : tester les accès directs côté serveur. Liens signés délivrés, caches hors ligne et sessions existantes : constat explicite ; si leur traitement demande E3 ou une évolution de l'authentification, le risque reste visible.
4. **Comportements légitimes préservés** : les gestionnaires habilités consultent et, si autorisé, corrigent l'historique d'un ancien collaborateur (clôture de planning, préparation de la paie, correction d'un pointage, contrat historique, contrôle des heures, statistiques).
5. **Préparer la séparation des identités** : pas de nouvelles tables collaborateurs ni memberships dans ce lot, mais des choix compatibles avec leur arrivée (cible B3 : identité de connexion, identité RH durable indépendante du compte Auth, rattachements par établissement ; utile à Talent Hunter pour planifier un candidat retenu sans compte).

### 8. Critères d'acceptation (17)

1. Inventaire actualisé des clés étrangères vers `profiles` et `auth.users`.
2. Inspection de `delete-user` et de ses chemins de secours.
3. Classification des tables historiques et transitoires.
4. Migration locale protégeant les historiques RH.
5. Suppression avec historique refusée.
6. Contenu des historiques intégralement préservé.
7. Aucune suppression partielle du compte ou des données associées.
8. Désactivation du compte testée côté serveur.
9. Accès RPC et Storage vérifiés après désactivation.
10. Borne de pointage et codes individuels vérifiés.
11. Historique accessible aux gestionnaires autorisés.
12. Cas multisite vérifié et limites documentées.
13. Application et reconstruction locale de la migration.
14. Retour arrière local contrôlé.
15. Todo historique transformé en vrai test réussi.
16. Lint, unitaires, RLS, e2e et build réussis.
17. Diff et procédure future de déploiement documentés.

---

## Partie 2 : prompt officiel au Lead Software Engineer (validation B1-E2 et lancement P0-B-01)

Date : 03.12.2026.

### 1. Validation B1-E2

Accepté en local : snapshot immuable, manifeste versionné, six migrations inspectées synchronisées, refus des migrations non approuvées, empreintes, exclusion des rollbacks, réservation de la sandbox, reconstruction reproductible, protections préservées, inventaire `SECURITY DEFINER` actualisé ; 1536 unitaires, 90 tests sécurité et infrastructure, 10 todo, 11 e2e. Pas de nouveau lot d'infrastructure.

### 2. Arbitrages B1-E2

- **D01 `roles_hotel_droits`** : garder la migration dans la sandbox ; statut au manifeste « appliquée, relevée le 03.12.2026 dans le catalogue de production » ; garder la preuve (version `20261203132420`, objets relevés) ; ne déclarer ni l'ensemble de ses effets vérifié ni l'ordre migration avant front confirmé.
- **D02 Nouvel export** : reporté avant le premier déploiement des corrections RH. Parité actualisée non vérifiée. Aucun nouvel export ni relevé distant sans accord applicable de Jérémy.
- **D03 Relevé distant** : conservé ; documenter l'écart entre la restriction du lot B1-E2 et la règle générale d'audit en lecture seule ; aucune écriture signalée ; ne pas le reproduire.
- **D04 Comparaison du schéma** : distinguer intégrité des sources, attribution des écarts et exactitude fonctionnelle ; une différence attribuée n'est pas une preuve de conformité sémantique ; tests comportementaux indépendants ; au backlog, bootstrap depuis un clone propre sans dépendance obligatoire au dump brut hors dépôt.

### 3. GO architectural P0-B-01

Lot « Protection des historiques RH : Samper People Lifecycle ». Mission : empêcher la suppression accidentelle des historiques lors de la suppression d'un compte ou d'un profil. Commencer par l'inventaire et la reproduction locale. Pas de validation intermédiaire pour les choix conservatoires déjà approuvés, tant que le périmètre reste local.

### 4. Inventaire obligatoire

Clés étrangères vers `profiles` et vers `auth.users` ; relations CASCADE, SET NULL, RESTRICT, NO ACTION ; fonctions de suppression ; Edge Function `delete-user` ; repli de `legacySupabase.js` ; déclencheurs de suppression et de désactivation ; permissions de suppression ; relations ajoutées par les six migrations de B1-E2. Identifier les effets partiels possibles entre Auth et les tables métier.

### 5. Classification et migration

RESTRICT validé pour `shifts`, `absences`, `contrats_travail`, `salaires_estimes`, `points_mouvements`, `points_commandes`. Examiner `pointage_postes`, `pointage_codes_refus` et `passation_lectures` avant de trancher selon leur finalité. Garder les CASCADE des configurations courantes. Ne pas toucher `private_messages` ni `appels`. Garder les SET NULL nouvellement relevés sauf anomalie démontrée à arbitrer. Aucune durée de conservation arbitraire. Ne supprimer ni anonymiser aucune donnée historique. Qualifier la migration comme un changement de comportement des contraintes, pas comme additive. Instructions de retour arrière avec leur limite : un rollback de schéma ne récupère pas des données déjà supprimées.

### 6. Tests de suppression

Profil sans historique ; profil avec historique ; chemins API autorisés ; chemins administratifs ; suppression indirecte depuis `auth.users` ; effets des refus de clés étrangères ; cohérence des états Auth et profil ; préservation exacte des données ; absence de modification partielle. Examiner l'état réel de la base, pas seulement le statut HTTP. Si `delete-user` ne peut pas tourner en local : documenter, utiliser un simulacre fidèle ou un test de contrat, ne pas déclarer le parcours Edge réel vérifié.

### 7. Tests de désactivation

Accès après désactivation : REST, RPC, Storage, borne de pointage, codes individuels, sessions déjà ouvertes, gestionnaire d'un ancien collaborateur, collaborateur multisite. Distinguer désactivation globale et départ d'un établissement, sans construire la nouvelle architecture multisite. Documenter les limites (sessions, liens signés, caches, PWA). Anomalie critique : la reproduire en local et présenter un correctif ciblé, sans refonte globale de l'authentification.

### 8. Non-régression métier

Consultation des anciens horaires, corrections historiques autorisées, préparation administrative des heures, contrats historiques, statistiques, points, caisse, droits gouvernante et réceptionniste, rattachements multisites.

### 9. Intégration avec Samper Schema Sync

Nouvelle migration inscrite explicitement dans la séquence locale, statut production « non appliquée ». Snapshot jamais modifié. Reconstruction depuis zéro vérifiée. Contraintes et définitions exactes vérifiées. Effets déclarés au manifeste actualisés sans masquer les modifications non prévues. Protections de la sandbox préservées. Pas d'intégration aveugle de migrations d'autres branches.

### 10. Tests obligatoires

`npm run lint`, `npm run test:unit`, `npm run test:rls`, `npm run test:e2e`, `npm run build`, `db:synchroniser:plan`, `db:comparer-schema`, `db:reproductibilite`, tests de suppression et de désactivation, non-régression des rôles hôteliers, application et retour arrière locaux. Base : 1536 unitaires, 90 sécurité et infrastructure, 11 e2e, 10 todo. Le todo de la suppression des historiques devient un vrai test réussi si la correction est effective ; les autres restent visibles.

### 11. Contraintes absolues

Aucune écriture ni aucun essai en production. Aucun nouveau relevé distant sans autorisation applicable. Aucun push. Aucune fusion. Aucun déploiement. Aucune modification distante Vercel. Aucun nouveau service payant. Aucun secret exposé. Aucune donnée personnelle réelle. Aucun effacement d'historique. Aucune refonte prématurée de l'identité RH. Aucun changement non coordonné d'un autre chantier.

### 12. Livrable

`docs/human-intelligence/P0-B-01-LIVRAISON-<date>.md` : inventaire avant et après des relations ; classification des tables ; migration exacte ; comportement des chemins de suppression ; comportement de la désactivation ; résultats des tests ; tests non exécutés ; risques résiduels ; compatibilité avec les rôles hôteliers ; impact sur les anciens bundles ; état du manifeste ; retour arrière ; diff Git ; prérequis de mise en production ; décisions en attente de Jérémy ; GO ou NO-GO proposé pour P0-B-02.

GO architectural pour P0-B-01, exclusivement en local. Lot suivant : P0-B-02, intégrité des affectations entre établissements.

---

## Partie 3 : suite produit, feuille de route, décision finale

### Prochaine étape produit

Préparer les fonctionnalités RH avancées en parallèle des corrections de sécurité.

| Fonctionnalité | Fondation nécessaire |
| --- | --- |
| Samper People | Identité et historique RH fiables |
| Skills Graph | Collaborateurs et qualifications |
| AutoPilot | Affectations, disponibilités, contraintes |
| Rescue | Compétences, contrats et rattachements |
| Zero Admin | Événements fiables et automatisations |
| Time Control | Pointage, corrections et hors-ligne |
| Talent Hunter | Identité candidat distincte et permissions |
| Academy | Compétences, SOP et traçabilité |
| Kitchen DNA | Lien entre charge culinaire et ressources |

Exigence centrale : RH Core s'adapte à un petit restaurant familial, une brasserie, un hôtel à plusieurs départements ou un groupe multisite, sans imposer toutes les fonctionnalités.

### Feuille de route au 03.12.2026

| Étape | Contenu | État |
| --- | --- | --- |
| P0 | Audit et architecture initiale | Validé localement |
| P0-A | Samper Sandbox | Validé localement |
| P0-A.1 | Sandbox Hardening | Validé localement |
| B1-E1 | Sécurité des environnements locaux | Validé localement |
| B1-E2 | Samper Schema Sync | Validé localement |
| B1-01 | Samper People Lifecycle, historiques | GO |
| B1-02 | Intégrité des affectations | Planifié |
| B1-11 | Sécurité documentaire | Planifié |
| B1-03 | Confidentialité des absences | Planifié |
| B1-04 | Audit des fonctions publiques | Planifié |
| B2 | Permissions applicatives | Planifié |
| B3 | Architecture SaaS et identité RH | Planifié |
| P1 | RH Core et Skills Graph | Planifié |
| P2 | AutoPilot, Rescue et Zero Admin | Planifié |
| P3 | Talent Hunter | Planifié |
| P4 | Kitchen DNA, Academy et Companion | Planifié |
| P5 | Pilote et commercialisation | Planifié |

Les jalons validés localement ne sont ni intégrés dans `main` ni déployés.

### Décision finale

| Action | Décision |
| --- | --- |
| Clôture locale de B1-E2 | GO |
| Mise à jour documentaire du manifeste | GO |
| Maintien de `roles_hotel_droits` | GO |
| Développement local de P0-B-01 | GO |
| Nouvel export immédiat | Non nécessaire |
| Vérification indépendante avant déploiement RH | Obligatoire |
| Nouvelle opération distante | Attente d'autorisation |
| Push, fusion et déploiement | Attente Jérémy |
| Nouveau chantier d'infrastructure | Non demandé |

Le Product Architect n'a inspecté ni les commits ni les contraintes SQL et n'a pas réexécuté les tests. Conservation définitive des données, configuration distante et déploiement restent à Jérémy.
