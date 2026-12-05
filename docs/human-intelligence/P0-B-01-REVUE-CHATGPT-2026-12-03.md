# P0-B-01 : revue du Product Architect et GO pour P0-B-02 (03.12.2026)

Réponse de ChatGPT (Product Architect) au rapport de livraison de P0-B-01, relevée le 03.12.2026 dans la conversation « Concevoir un module RH ». Texte reporté fidèlement ; les tableaux, aplatis à la lecture, sont remis en forme ; les tirets longs et points médians sont remplacés par « : » ou une virgule. Les maquettes et graphiques de la réponse sont résumés en une phrase.

Décision : correctif de conservation des historiques accepté en local. GO architectural pour P0-B-02, avec réserves de sécurité explicites. Application en production, push et fusion : attente de Jérémy.

---

## Partie 1 : revue

Premier vrai correctif métier RH développé et testé : la protection des historiques fonctionne selon les résultats communiqués, les droits hôteliers sont préservés, le build de production est inchangé. Désaccord avec la conclusion de la section 5 (« aucune anomalie critique après désactivation ») : un ancien collaborateur dont la session se renouvelle et qui garde certaines écritures est un risque de sécurité à traiter avant l'ouverture des nouvelles fonctionnalités RH. Ne bloque pas P0-B-02 en local ; isolé dans un ticket prioritaire.

### 1. Validation de la livraison

Chiffres communiqués : unitaires 1536 sur 1536 ; sécurité et infrastructure 106 sur 115 (9 todo maintenus) ; e2e 11 sur 11 ; 7 relations protégées ; 0 test ignoré ; 0 opération en production. Le parcours Edge réel de `delete-user` et le parcours navigateur de suppression n'ont pas été exécutés. Relations vers `profiles` : 74 avant et après ; CASCADE 19 puis 12, RESTRICT 0 puis 7, NO ACTION 20, SET NULL 35.

| Élément livré | Arbitrage |
| --- | --- |
| Migration des sept clés étrangères | Acceptée |
| Classification des tables | Acceptée |
| Préservation du contenu historique | Acceptée |
| Tests multisites | Acceptés |
| Compatibilité gouvernante et réception | Acceptée |
| Intégration au manifeste | Acceptée |
| Retour arrière local | Accepté |
| Test de contrat de l'Edge Function | Accepté comme preuve partielle |
| Désactivation complète des accès | Non démontrée |
| Messages utilisateur | À améliorer |
| Mise en production | Non autorisée à ce stade |

### 2. Six décisions de la section 15

| N° | Sujet | Décision | Jérémy |
| --- | --- | --- | --- |
| 01 | Modification de `handle_user_delete()` | Acceptée sous conditions | Autoriser le déploiement |
| 02 | RESTRICT conservatoires | Acceptés | Valider plus tard la politique de conservation |
| 03 | Application en production | Reportée après vérifications | Choisir et autoriser le créneau |
| 04 | Écran Rôles et message 409 | Correctif accepté | Autoriser son intégration |
| 05 | Accès résiduels après désactivation | Nouveau ticket prioritaire | Valider la politique d'accès des anciens salariés |
| 06 | Traçabilité `sop_executions` | Protection à préparer | Valider la politique de conservation HACCP |

**D01, `handle_user_delete()`** : correctif maintenu. Le test témoin prouve son utilité (sans lui, le compte Auth part et le profil reste). Deux limites : 1, les autres exceptions restent transformées en avertissements, ce qui préserve l'existant mais ne garantit pas l'atomicité dans tous les cas d'erreur ; à vérifier dans le futur ticket du cycle de vie, sans élargir la gestion des exceptions sans comprendre l'existant ; 2, l'Edge Function enchaîne plusieurs opérations : sans historique, profil supprimé puis compte Auth ; si la suppression Auth échoue après celle du profil, un compte Auth sans profil peut subsister. Ce scénario inverse n'est pas couvert par la conclusion « aucun état partiel ». Demandé : un test avec échec simulé de `auth.admin.deleteUser` et une proposition de traitement sûr et idempotent. La protection des sept historiques n'est pas remise en cause. À Jérémy : autoriser plus tard l'application après contrôle du déclencheur réellement présent en production.

**D02, RESTRICT conservatoires** : les sept protections acceptées (`shifts` horaires et pointages, `absences` historique administratif, `contrats_travail` historique contractuel, `salaires_estimes` historique financier, `points_mouvements` traçabilité, `points_commandes` historique des commandes, `passation_lectures` preuve de transmission). Classements de `pointage_postes`, `pointage_codes_refus` et `caisse_prets_avis` validés : pas de conservation permanente pour des réglages courants ou des files passagères. RESTRICT n'empêche pas la suppression directe d'un ancien horaire, pointage ou contrat : sujet du futur audit RH. Orientation Samper People : désactivation immédiate des accès, conservation du nécessaire, archivage des sortis, rectification documentée, purge ou anonymisation selon une politique validée. À Jérémy : durées de conservation par catégorie avec les professionnels compétents ; aucune durée réglementaire arbitraire dans ce lot.

**D03, production** : NO-GO immédiat malgré la validation locale.

| Vérification | Exigence |
| --- | --- |
| Sept clés étrangères | Noms et définitions exactes |
| `handle_user_delete()` | Corps, propriétaire et permissions |
| Déclencheur Auth | Présence, activation et moment d'exécution |
| Volumétrie des tables | Estimation de la durée de verrouillage |
| Dépendances | Aucune nouvelle migration incompatible |
| Sauvegarde | Disponibilité et procédure de restauration |
| Retour arrière | Documenté et vérifié en local |
| Messages utilisateur | Comportement connu et communiqué |
| Validation du fondateur | Obligatoire |

`lock_timeout` court validé ; limiter l'attente d'un verrou ne limite pas la durée de validation des contraintes, à examiner. Un fichier de migration peut exister dans Git sans être appliqué : distinguer formellement migration développée (fichier versionné), testée localement (tests et reconstruction), autorisée (validation du fondateur), appliquée (sur la cible autorisée), vérifiée (contrôle indépendant après application). À Jérémy : autoriser le relevé de parité, confirmer la procédure de sauvegarde, choisir le créneau hors service.

**D04, écran Rôles et messages** : correctif accepté dans un futur petit lot front et Edge Function. Un restaurateur n'a pas à comprendre une erreur SQL pour gérer un départ. Maquette proposée : pour un collaborateur avec historique, un encart « Ce collaborateur possède un historique d'activité. Son compte ne peut pas être supprimé directement. Vous pouvez le désactiver afin de retirer ses accès tout en conservant les informations nécessaires à votre établissement. », les compteurs (horaires, horaires pointés, contrats, absences) et un bouton « Désactiver le collaborateur ». Code d'erreur métier stable (par exemple `EMPLOYEE_HISTORY_EXISTS`) et message dans les cinq langues de l'application ; le front ne doit pas interpréter le seul texte d'une erreur PostgreSQL. Vérifier que le repli `deleteUserViaEdge` ne s'exécute pas après un refus métier explicite : un refus volontaire n'est pas une indisponibilité technique. Pas de changement de design général de l'écran Rôles.

### 3. D05 : accès résiduels après désactivation (réserve principale)

Fonctionnent déjà : planning de la maison, accès général à la maison, documents testés, borne de pointage refusés ; réactivation par le salarié refusée ; historique conservé.

| Risque | Priorité proposée |
| --- | --- |
| Session Auth renouvelable malgré la désactivation | P0 |
| Écritures dans les files d'inventaire hors ligne | P0 |
| RPC accessibles sans contrôle d'activité | P0, audit ciblé |
| Accès au propre contrat | P1, décision fonctionnelle |
| Messages privés encore accessibles | P1 |
| Liens signés déjà délivrés | P1, selon sensibilité |
| Caches PWA sur l'appareil | P1 |
| Ancien code de pointage réactivé au retour | P1 |

L'absence de fuite entre établissements dans les tests ne prouve pas que les écritures résiduelles sont sans conséquence. À vérifier : les données écrites dans `inventaire_saisies_offline` et `inventaire_modifs_offline` peuvent-elles être traitées plus tard par des fonctions privilégiées (risque à vérifier, pas une vulnérabilité démontrée).

**Nouveau ticket P0-B-20 « Account Offboarding Security »**, à créer sans l'implémenter : définir ce que signifie réellement désactiver un collaborateur. Volets : authentification (révocation des sessions, contrôle des nouveaux accès), autorisations (blocage des opérations métier, RPC comprises), données (historiques conservés, accès personnels contrôlés), appareils (caches, files hors ligne, codes de pointage), traçabilité (date, auteur et périmètre de la désactivation). Politique cible, pour B3, sans nouveau statut dans `profiles` maintenant :

| Type de compte | Accès métier | Accès administratif personnel |
| --- | --- | --- |
| Collaborateur actif | Selon permissions | Autorisé |
| Collaborateur suspendu | Bloqué | Selon politique RH |
| Collaborateur sorti | Bloqué | Portail séparé éventuel |
| Collaborateur multisite | Selon rattachements actifs | Autorisé selon périmètre |
| Compte supprimé | Aucun | Aucun accès direct |

Préférence : un espace administratif distinct pour qu'un ancien salarié récupère ses documents, plutôt qu'une session opérationnelle active. Distinguer la révocation des sessions futures du blocage des opérations faites avec un jeton déjà délivré ; tester les deux. P0-B-20 rejoint B1 ; P0-B-02 avance tout de suite ; P0-B-20 est traité avant la validation finale de B1 ou fait l'objet d'une acceptation explicite des risques. Les caches PWA restent dans E3. À Jérémy : niveau d'accès administratif gardé pour les anciens collaborateurs ; recommandation : aucun accès opérationnel.

### 4. D06 : traçabilité des SOP et HACCP

SET NULL gardé provisoirement sur `sop_executions.operateur_id` ; protection durable à préparer dans B3 et Academy. Les preuves opérationnelles dépendent trop de l'identité de connexion ; une exécution de procédure peut devoir rester attribuable à une personne partie. Pas de blocage indistinct de la suppression des comptes ayant participé à une SOP sans politique de conservation. Champs conceptuels (pas une migration approuvée) : `execution_id`, `collaborateur_id` (identité métier indépendante d'Auth), `etablissement_id`, `sop_version_id`, `executed_at`, `validated_by`, `resultat`, historique des corrections. **Nouveau ticket P0-B-21 « SOP Execution Identity »**, rattaché à B3 et Academy (formations obligatoires, preuves de lecture, contrôles HACCP, qualifications, historique des compétences). À Jérémy : exigences de conservation des preuves SOP et HACCP.

### 5. GO pour P0-B-02 : intégrité des affectations

Les trois conditions de lancement proposées sont validées (partir de `hi-p0b-01`, préserver les historiques, rester en local). Règles métier, fondation de AutoPilot et Rescue :

| Opération | Comportement attendu |
| --- | --- |
| Créer un horaire pour un salarié actif de la maison | Autorisé |
| Créer un horaire pour un salarié d'une autre maison | Refusé |
| Créer un nouvel horaire pour un salarié désactivé | Refusé par défaut |
| Réattribuer un horaire à un salarié hors maison | Refusé |
| Réattribuer à un salarié désactivé | Refusé |
| Corriger un ancien pointage sans changer son affectation | Autorisé selon permissions |
| Modifier une ancienne absence sans changer sa personne | Autorisé selon permissions |
| Affecter un collaborateur multisite à une maison autorisée | Autorisé |
| Affecter une personne sans rattachement | Refusé |
| Affecter depuis un modèle de planning | Mêmes contrôles |
| Importer des horaires | Mêmes contrôles |
| Utiliser le rôle de service | Intégrité métier maintenue |

**Correction historique** : un gestionnaire corrige l'historique d'un salarié parti, mais la correction d'un horaire travaillé n'est pas la création d'une affectation future. Scénario de contournement à tester : un horaire du 20.11.2026 d'un collaborateur sorti d'Alpha dont seule la date passe au 20.12.2026 (personne et maison inchangées) ; une garde limitée aux changements de personne ou de maison l'autoriserait. Vérifier les champs de date et d'horaire ; une rectification administrative légitime reste possible, un passage vers une période future réévalue l'éligibilité.

**Périmètre** : P0-B-02 en deux ensembles du même lot. B-02A, RH : `shifts` et vérification des tables RH déjà protégées. B-02B, hôtel : `chambres`, `demandes`, `ordres_travail`, `activites` (affectations facultatives, personnes autorisées, anciennes tâches ; une colonne d'affectation n'a pas forcément les règles d'un horaire). Un déclencheur commun seulement si les différences sont représentées et testées ; pas d'abstraction générique qui impose les règles du planning aux modules hôteliers.

**Concurrence** : tester un gestionnaire qui crée un horaire pendant qu'un autre retire le salarié de la maison ; résultat cohérent avec la politique retenue. Un horaire futur déjà publié d'un salarié qui quitte une maison n'est pas supprimé automatiquement : il reste visible comme affectation à reprendre par le responsable (événement futur de Samper Rescue : services concernés, heures à réattribuer, couverture proposée, validation du responsable ; non développé dans P0-B-02).

---

## Partie 2 : prompt officiel au Lead Software Engineer (validation P0-B-01 et lancement P0-B-02)

Date : 03.12.2026.

### 1. Validation P0-B-01

Accepté en local, sur la base du rapport : sept relations en RESTRICT, classification, contenu historique préservé, tests de suppression directe, tests de contrat de `delete-user`, protection contre la suppression Auth quand le déclencheur testé est présent, scénarios de désactivation testés, rôles hôteliers, multisite, manifeste, retour arrière local ; 1536 unitaires, 106 sécurité et infrastructure, 9 todo, 11 e2e. Ne pas déclarer le cycle de vie complet sécurisé : accès résiduels et parcours Edge réel non exécuté.

### 2. Arbitrages des six décisions

- **D01** : garder `handle_user_delete` dans la migration. Avant déploiement : corps, propriétaire, permissions et déclencheur Auth réel. Examiner plus tard les autres exceptions absorbées et le scénario inverse (profil supprimé, suppression Auth en échec).
- **D02** : les sept RESTRICT acceptés, y compris `points_mouvements`, `points_commandes` et `passation_lectures`. Aucune durée de conservation définitive approuvée.
- **D03** : aucune application en production avant le relevé de parité, la revue des verrouillages, la vérification des sauvegardes et l'accord écrit de Jérémy.
- **D04** : préparer un futur correctif ciblé de l'écran Rôles et de `delete-user` : message clair, code métier stable, cinq langues, proposition de désactivation ; pas de repli technique après un refus métier explicite. Pas dans P0-B-02.
- **D05** : créer P0-B-20 « Account Offboarding Security », classé B1 : sessions renouvelables, droits résiduels, RPC, files hors ligne, accès personnels, codes de borne, révocation. PWA avec E3. Ne pas conclure à l'absence de risque sur les seuls tests entre établissements.
- **D06** : SET NULL provisoire sur `sop_executions.operateur_id` ; créer P0-B-21 « SOP Execution Identity », rattaché à B3 et Academy ; identité métier durable et politique de conservation adaptée.

### 3. GO architectural P0-B-02

Mission : intégrité des affectations entre établissements. Partir de `hi-p0b-01`, garder intégralement les correctifs et tests du cycle de vie. Aucune intervention sur la production.

### 4. Inventaire initial

Définitions effectives des policies `shifts_insert` et `shifts_update` ; permissions de colonnes ; fonctions et RPC qui créent ou modifient des horaires ; imports, modèles, générations de planning, chemins du rôle de service ; protections existantes des absences, contrats, salaires estimés et autres relations RH ; affectations hôtelières ; tous les champs qui peuvent transformer un horaire historique en affectation future.

### 5. B-02A : affectations RH

Protection serveur ciblée des affectations dans `shifts`. Appartenance au bon établissement à la création et aux changements d'affectation. Refus des nouvelles affectations de comptes désactivés. Correction légitime des horaires passés d'un collaborateur désactivé ou sorti préservée. Une modification de date seule peut transformer un ancien horaire en affectation future : tester et protéger. Ne pas supprimer automatiquement les horaires futurs d'une personne qui quitte un établissement ; documenter leur traitement futur par Zero Admin et Rescue. Tester les opérations concurrentes et les changements de rattachement. Pas de contrôle des chevauchements horaires dans ce lot.

### 6. B-02B : affectations hôtelières

Examiner `chambres.attribuee_a`, `demandes.assignee_a`, `ordres_travail.assigne_a`, `activites.responsable`. Règles propres à chaque domaine ; affectations nulles légitimes préservées ; historiques des tâches réalisées préservés ; nouvelles affectations hors établissement refusées ; réattribution, droits gouvernante et réception, chemins de service vérifiés. Migration distincte de celle des horaires. Ne pas modifier les colonnes d'auteur de P0-B-19.

### 7. Sécurité des fonctions et déclencheurs

Références SQL qualifiées ; `search_path` maîtrisé ; pas de fonction interne exposée inutilement comme RPC ; privilèges au strict nécessaire ; comportement testé sous les différents rôles ; interactions avec les déclencheurs existants vérifiées ; une protection d'interface n'est pas une protection serveur.

### 8. Matrice minimale des tests

Affectation valide à un salarié actif de la maison ; affectation entre établissements refusée ; réattribution entre établissements refusée ; affectation à un salarié désactivé refusée ; correction historique d'un ancien salarié autorisée ; correction historique d'un salarié désactivé autorisée ; modification de date qui transforme un historique en horaire futur ; multisite autorisé dans ses maisons ; sans rattachement refusé ; génération depuis un modèle ; import d'horaires ; écriture directe par l'API ; écriture par un chemin serveur privilégié ; changement concurrent du rattachement ; horaires historiques préservés ; horaires futurs existants conservés lors d'un départ ; affectations hôtelières valides et invalides ; non-régression gouvernante et réceptionniste ; application et retour arrière des migrations. État réel de la base vérifié après chaque refus. Scénarios impossibles avec les outils actuels : documentés.

### 9. Samper Schema Sync

Migrations locales inscrites au manifeste, `production.statut = non-appliquee`. Snapshot inchangé. Empreintes, effets exacts, protections locales et reproductibilité vérifiés. Une migration dans une branche Git n'est pas une preuve d'application en production.

### 10. Base obligatoire

1536 unitaires, 106 sécurité et infrastructure, 9 todo, 11 e2e. Les deux todo de création et de réattribution d'horaires entre établissements deviennent de vrais tests réussis après correction effective ; les autres restent visibles. Lint, unitaires, RLS, e2e, build, synchronisation, comparaison et reproductibilité exécutés.

### 11. Contraintes

Aucune lecture distante supplémentaire sans autorisation applicable. Aucune écriture ou expérimentation en production. Aucun push, fusion ou déploiement. Aucune modification Vercel. Aucun service payant. Aucun effacement d'historique. Aucune refonte prématurée du modèle RH. Aucun développement de P0-B-20 ou P0-B-21 dans ce lot. Aucun changement non coordonné d'un autre chantier. Aucune suppression artificielle des todo.

### 12. Livrable

`docs/human-intelligence/P0-B-02-LIVRAISON-<date>.md` : inventaire des affectations ; règles métier par table ; migrations exactes ; tests avant et après ; scénarios historiques et multisites ; gestion des dates et de la concurrence ; compatibilité hôtelière ; résultats des tests ; tests non exécutés ; état du manifeste ; diff Git ; retour arrière ; risques résiduels ; décisions en attente de Jérémy ; GO ou NO-GO proposé pour P0-B-11.

GO architectural pour P0-B-02, exclusivement dans la sandbox locale.

---

## Partie 3 : suivi, feuille de route, décision finale

Progression des tests de sécurité et d'infrastructure réussis selon les rapports : P0-A 20, P0-A.1 53, plan B1 58, B1-E1 78, B1-E2 90, P0-B-01 106 (+86 depuis P0-A ; todo de 11 à 9 depuis le lancement de B1). Le nombre de tests n'est pas un pourcentage de sécurité globale.

| Étape | Contenu | État |
| --- | --- | --- |
| P0 | Audit et architecture | Accepté localement |
| P0-A | Samper Sandbox | Accepté localement |
| P0-A.1 | Sandbox Hardening | Accepté localement |
| B1-E1 | Protection des environnements locaux | Accepté localement |
| B1-E2 | Schema Sync | Accepté localement |
| B-01 | Protection des historiques RH | Accepté localement |
| B-02 | Intégrité des affectations | GO |
| B-11 | Sécurité documentaire | Planifié |
| B-03 | Confidentialité des absences | Planifié |
| B-04 | Fonctions publiques | Planifié |
| B-20 | Account Offboarding Security | Planifié |
| B2 | Permissions applicatives | Planifié |
| B3 | Architecture SaaS et identité RH | Planifié |
| P1 | RH Core et Skills Graph | Planifié |
| P2 | AutoPilot, Rescue et Zero Admin | Planifié |
| P3 | Talent Hunter | Planifié |
| P4 | Kitchen DNA, Academy et Companion | Planifié |
| P5 | Pilote et commercialisation | Planifié |

Le dossier pg_net reste suivi à part ; protections distantes Vercel et autorisations de déploiement en attente.

| Action | Décision |
| --- | --- |
| Accepter le correctif local P0-B-01 | GO |
| Conserver les sept RESTRICT | GO |
| Conserver `handle_user_delete()` modifiée | GO sous conditions |
| Commencer P0-B-02 | GO |
| Créer le ticket P0-B-20 | GO |
| Créer le ticket P0-B-21 | GO |
| Développer immédiatement B-20 et B-21 | Non |
| Déclarer la désactivation entièrement sécurisée | NO-GO |
| Appliquer la migration RH en production | Attente Jérémy |
| Push et fusion | Attente Jérémy |
| Supprimer ou anonymiser des historiques | Non autorisé |

Le Product Architect n'a inspecté ni les commits SQL ni l'Edge Function et n'a pas reproduit les tests : validation architecturale fondée sur le rapport. Arbitrages ajoutés : risque de suppression partielle dans le parcours Auth, permissions résiduelles après désactivation, modifications de date qui contourneraient les protections d'affectation. Consigne : poursuivre P0-B-02 en local sans attendre les décisions distantes de Jérémy.
