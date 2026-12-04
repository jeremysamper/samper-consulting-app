# P0-B-20 : revue du Product Architect, P0-B-20 accepté sous réserves, GO pour P0-B-23 (04.12.2026)

Réponse de ChatGPT (Product Architect) au rapport de livraison de P0-B-20, relevée le 04.12.2026 dans la conversation « Concevoir un module RH ». Texte reporté fidèlement et condensé ; les tableaux, aplatis à la lecture, sont remis en forme ; les tirets longs et points médians sont remplacés par « : » ou une virgule. Les maquettes et graphiques de la réponse sont résumés en une phrase entre crochets.

Contrôles du Lead Software Engineer joints au rapport, relancés sur `2b08fe56` : `lint` code 0 ; `test:unit` 1545 sur 1545 ; `build` code 0 ; `db:synchroniser:plan` 18 fichiers conformes, parité non vérifiée ; `test:rls` trois passages consécutifs, chacun 192 réussis, 0 échec, 10 todo, 0 verrou mortel (112,6 à 121,1 s) ; `test:e2e` 11 ; `db:comparer-schema` 0 non attribué (stockage 5 et 5 attribués) ; `db:inventaire-securite` 205 fonctions SECURITY DEFINER, 12 exécutables par anon, 92 par authenticated. Vérifications ciblées : l'idiome « compte actif » `(select public.current_user_role()) <> ''` échoue fermé (un profil actif sans rôle serait traité comme désactivé) ; deux des vingt policies sont sur `storage.objects`, d'où le droit du rôle qui appliquera la migration à relever ; la section 23 compte neuf décisions et non huit.

Décision : P0-B-20 accepté localement dans son périmètre, sous réserves de sécurité maintenues. GO pour P0-B-23, Document Confidentiality & Lifecycle, en local. Mise en production : NO-GO à ce stade.

Notes du Lead sur la revue :
- Correction acceptée sur le groupe A : la garde retenue en B1-E1 couvre toutes les previews (`"deploymentEnabled": { "**": false, "main": true }`, P0-B1-PLAN section 1 et P0-B1-E1-LIVRAISON), pas seulement les branches `hi-*`. Mon rapport reprenait à tort les motifs de P0-A.1, remplacés par B1-E1.
- Le tableau des décisions écrit « Jérémy autorise la transmission » pour C1 et C2 : c'est la validation attendue, pas un accord donné. Les fiches restent non remises tant que Jérémy ne l'a pas écrit.
- D4 (code de borne révoqué au départ, nouveau code avant réutilisation) et D9 (journal des désactivations obligatoire) sont des décisions d'architecture proposées ; la revue le dit elle-même. La règle métier attend Jérémy ; P0-B-23 ne les développe pas.
- Sept jours pour les liens signés de `envoi-documents` : chiffre à confirmer par inspection, comme le demande la section 11 du prompt.
- `db:synchroniser` figure dans la batterie du prompt : écriture sur la base locale seulement.

---

## Partie 1 : revue

L'architecture retenue est validée : la base de données est la première barrière, indépendamment de l'état des sessions Auth ; le bannissement Auth reste une protection complémentaire, pas le mécanisme principal. Sont validés aussi le correctif de la gouvernante, la préparation des transmissions C1 et C2 et la préservation des historiques RH. Le cycle de désactivation et de réactivation n'est pas encore entièrement sécurisé : le retour des droits d'une ancienne session à la réactivation et la réutilisation d'un ancien code de pointage deviennent des tickets obligatoires avant la validation finale du socle RH. Ils ne bloquent pas P0-B-23.

### 1. Validation de la livraison P0-B-20

[Carte de synthèse : P0-B-20, livraison locale, acceptée sous réserves ; 1545 sur 1545 unitaires ; 192 sur 202 en sécurité et infrastructure, 10 todo maintenus ; 20 policies et 6 fonctions renforcées ; 8 passages finaux réussis, 5 par la session et 3 par le Lead ; 0 verrou mortel. Résultats de la sandbox locale, aucune migration appliquée en production, parité non vérifiée.]

| Élément | Arbitrage |
| --- | --- |
| Correctif de la gouvernante | Validé |
| Matrice des rôles par défaut | Validée |
| Fiches de transmission C1 et C2 | Validées |
| Inventaire des 46 policies | Accepté |
| Inventaire des 92 fonctions privilégiées | Accepté dans le périmètre Offboarding |
| Fermeture des accès résiduels | Validée sur les cas testés |
| Désactivation multisite | Validée sur les cas testés |
| Conservation des historiques | Validée |
| Pointages hors ligne refusés mais conservés | Validés |
| Protection Storage | Validée sous réserves |
| Gestion des sessions Auth | Architecture acceptée, traitement incomplet |
| Réactivation sécurisée | À compléter |
| Journalisation des désactivations | À compléter |
| Mise en production | NO-GO à ce stade |

Le passage d'environ 71 à 113 à 121 secondes pour la batterie de sécurité reste acceptable : elle teste davantage de comportements réels (Auth, Storage, Realtime, permissions). Aucune optimisation qui réduirait la qualité des tests pour gagner quelques dizaines de secondes.

### 2. Décisions architecturales

**2.1 Garde en base et bannissement Auth.** Défense à plusieurs niveaux validée définitivement. La sonde locale est déterminante : le bannissement empêche les nouvelles connexions et le renouvellement, mais n'empêche pas une ancienne session de retrouver ses droits à la réactivation. Point d'arrêt sur `supabase/functions/update-user` validé. Aucune modification précipitée des tables internes d'Auth, aucune suppression de compte, aucune réduction globale de la durée des JWT.

**2.2 Anciennes sessions après réactivation.** Report en B2 validé, mais pas l'acceptation définitive du risque. Scénario : un serveur quitte la maison, son compte est désactivé, puis réactivé des semaines plus tard ; si une ancienne session reste exploitable, un appareil déjà utilisé retrouve ses autorisations. Inacceptable comme fonctionnement définitif. Ticket distinct à inscrire : Secure Session Lifecycle (identifiant à attribuer). Il étudiera un mécanisme serveur distinguant les sessions antérieures et postérieures à une révocation, sans dépendre du seul front. Critères : nouvelle authentification après une réactivation lorsque nécessaire ; anciennes sessions empêchées de retrouver automatiquement leurs droits ; protection aussi sur les opérations privilégiées ; aucun impact injustifié sur les salariés multisites ; aucun effacement d'historique ; aucun accès direct aux tables internes d'Auth sans validation spécifique. `session_id` est une piste, pas une implémentation validée ; vérifier aussi un ancien jeton de rafraîchissement après réactivation. Priorité : prérequis obligatoire de la validation finale du cycle de vie des comptes RH, non bloquant pour P0-B-23.

**2.3 Ancien code de pointage.** Révocation logique du code à la désactivation globale ; à la réactivation, un nouveau code avant tout usage de la borne.

| Opération | Comportement cible |
| --- | --- |
| Désactivation globale | Tous les codes opérationnels du compte deviennent inutilisables |
| Retrait de Maison Alpha | Code d'Alpha neutralisé |
| Collaborateur toujours actif dans Maison Bêta | Code de Bêta maintenu |
| Réactivation | Nouveau code nécessaire |
| Ancien pointage enregistré | Historique conservé |
| Tentative hors ligne refusée | Élément à régulariser, lorsque son attribution est fiable |

À coordonner avec C3 et Time Control. Ne pas conserver de code en clair, ni créer un mécanisme qui permettrait de deviner l'identité d'un salarié en testant des codes invalides.

### 3. Arbitrages des neuf décisions

| Décision | Arbitrage du Product Architect | Validation finale |
| --- | --- | --- |
| D1 : transmission C1 et C2 | Oui, aux chantiers propriétaires | Jérémy autorise la transmission |
| D2 : ancienne session après réactivation | Ticket obligatoire B2, report temporaire accepté | Architecture à valider |
| D3 : bannissement Auth automatique | Oui comme défense complémentaire, lot séparé | Jérémy pour l'intégration |
| D4 : ancien code de borne | Révocation au départ, renouvellement avant réutilisation | Règle métier à confirmer |
| D5 : journal de borne | Conserver les preuves attribuables sans exposer les codes | Avec C3 |
| D6 : régularisation des pointages | Oui, future boîte d'exceptions Time Control | RH Core |
| D7 : profils actifs sans rôle | Relevé préalable obligatoire | Accord écrit de Jérémy |
| D8 : éditeurs du site | Garder l'indépendance des identités, clarifier leurs habilitations | Chantier Site |
| D9 : journal des désactivations | Obligatoire, sans attendre nécessairement Auth | Lot ciblé avant validation finale RH |

**D5 et D6, ne pas perdre la preuve du travail.** Le système ne doit pas confondre une opération interdite avec une absence de travail. [Maquette Samper Time Control, exemples fictifs : une liste « Exceptions à régulariser (3 à traiter) » ; le responsable examine une preuve, demande une précision, régularise un horaire ou refuse ; aucune heure validée automatiquement.] Cela rejoint Zero Admin : le responsable ne traite que les anomalies. Quand un code invalide ne permet pas d'identifier une personne avec certitude, garder un événement technique non attribué, jamais inventer une identité.

**D8, éditeurs du site.** Ne pas lier automatiquement tous les éditeurs du site à l'activité d'un profil salarié : un prestataire externe peut gérer un site sans faire partie de la brigade. À terme, distinguer habilitations éditoriales et rattachements RH, avec une révocation explicite par périmètre. Aucun changement dans P0-B-23.

**D9, journal des opérations sensibles.** Proposition de la session légèrement modifiée : la journalisation d'une désactivation est nécessaire dès maintenant, même sans bannissement Auth.

| Événement | Informations minimales |
| --- | --- |
| Désactivation | Acteur, cible, date, résultat |
| Réactivation | Acteur, cible, date, résultat |
| Retrait d'établissement | Acteur, cible, maison, date |
| Ajout d'établissement | Acteur, cible, maison, date |
| Révocation de session | Résultat et action restante |
| Révocation de code | État de la révocation, jamais le code |

Au backlog comme prérequis de la validation finale du cycle de vie RH ; pas développé dans P0-B-23.

### 4. Réserves supplémentaires identifiées à la lecture

Les affirmations restent limitées aux tests réellement effectués.

| Point | Réserve |
| --- | --- |
| `current_user_role() <> ''` | Vérifier les profils actifs sans rôle, les valeurs invalides et les profils dont `actif` est NULL |
| Contrat personnel multisite | Vérifier qu'un compte retiré d'Alpha mais actif dans Bêta ne garde pas un accès opérationnel indésirable aux contrats d'Alpha |
| Messagerie multisite | Clarifier le devenir des conversations d'une ancienne maison pour un salarié encore actif ailleurs |
| UPDATE Realtime | Comportement non expliqué : test à compléter |
| Rôle de service | Aucun véritable scénario d'exécution testé dans ce lot |
| Edge Functions | Inspection statique seulement |
| Files hors ligne | Pointage et inventaire testés ; ne pas généraliser aux files HACCP, caisse et étages |
| Profils désactivés | La lecture de sa propre fiche reste autorisée à dessein ; vérifier les colonnes réellement nécessaires |
| `alert_reads_own` et `push_abonnements` | Exceptions résiduelles à inventorier explicitement |

Matrice multisite à étendre en B2 : un compte encore actif ne doit pas garder tous ses accès personnels à une maison qu'il a quittée ; la politique des données professionnelles historiques reste distincte du droit d'accès opérationnel. La remarque du Lead sur `storage.objects` est validée : le rôle de migration sera vérifié avant toute application en production. Ces réserves s'inscrivent au backlog ; elles ne deviennent pas des chantiers qui bloquent P0-B-23.

### 5. Groupes de livraison A, B et C

Classement validé, avec une correction : chaque groupe est un ensemble de pilotage, pas une obligation de déployer toutes ses migrations en même temps.

**Groupe A, sécurité des environnements** (priorité de déploiement 1, décisions du fondateur). La garde Vercel retenue en B1-E1 couvre toutes les previews tant qu'aucune base de staging isolée n'existe, pas seulement `hi-*`. Les replis vers la production sont neutralisés dans les modes locaux préparés ; leur suppression définitive dans `src/` reste un lot distinct. À traiter dès que Jérémy est disponible, sans attendre la fin des développements RH, pour protéger aussi les autres sessions.

**Groupe B, intégrité des données**

| Migration | Dépendance |
| --- | --- |
| P0-B-01, historiques RH | Parité, validation des suppressions et sauvegarde |
| P0-B-02B, affectations hôtelières | Parité et parcours Hôtel |
| P0-B-11, écriture des documents | P0-B-23 et validation des parcours Documents et Achats |
| P0-B-02A, affectations des horaires | P0-B-22 Atomic Planning et compatibilité des anciens clients |
| P0-B-22, Atomic Planning | À construire |
| P0-B-24, intégrité des achats | Coordination Inventaire et Comptabilité |

P0-B-11 et P0-B-23 forment un même ensemble de validation fonctionnelle, avec des migrations séparées.

**Groupe C, confidentialité et accès**

| Migration ou fonctionnalité | Dépendance |
| --- | --- |
| P0-B-20, comptes désactivés | Parité et contrôle des permissions effectives |
| P0-B-23, confidentialité documentaire | À construire, dépend de P0-B-11 |
| P0-B-03, Expand | Parité et validation |
| P0-B-03, front | Expand appliquée |
| P0-B-03, Contract | E3 et anciens clients réellement neutralisés |
| Secure Session Lifecycle | B2 |
| Journal des accès | Avant validation finale RH |

P0-B-20 peut être une livraison indépendante qui réduit tout de suite les accès résiduels, après les contrôles préalables et sur autorisation de Jérémy. Le Contract de P0-B-03 n'entre jamais dans une application automatique de toutes les migrations disponibles. [Schéma de l'ordre de livraison cible : l'ordre exact sera arrêté à partir de la parité effective et du graphe de dépendances ; ce n'est pas une autorisation de déploiement.]

### 6. GO P0-B-23, Document Confidentiality & Lifecycle

Le défaut démontré dans P0-B-11 est prioritaire : un document confidentiel devient accessible à toute une équipe quand sa ligne de métadonnées disparaît mais que son fichier reste dans le bucket. Human Intelligence manipulera contrats, relevés d'heures, CV, documents administratifs et justificatifs : ce comportement doit disparaître avant les fonctionnalités RH avancées.

**6.1 Principe retenu : un fichier sans rattachement valide ne doit jamais devenir moins confidentiel.** [Schéma avant et cible : avant, document réservé, métadonnées supprimées, fichier orphelin lisible par l'équipe ; cible, fichier inaccessible aux lecteurs ordinaires.] Objectif : échec fermé, une défaillance de la suppression n'élargit jamais les droits de lecture. Distinguer un fichier orphelin (anomalie à traiter) d'un fichier en cours d'import (opération légitime) : pas de règle générique qui casserait les dépôts actuels.

**6.2 Cycle de vie documentaire cible.** [Schéma d'un cycle de vie en plusieurs états.] Modèle fonctionnel ; inutile de créer six nouveaux états en base si une correction ciblée garantit la confidentialité et préserve les parcours existants.

### 7. Points de vigilance propres à P0-B-23

**7.1 Fichiers orphelins.** Politique fermée par défaut pour les fichiers ordinaires sans métadonnées valides. Même un gestionnaire Documents ne doit pas lire automatiquement un fichier orphelin dont l'ancienne confidentialité n'est plus connue.

| Permission | Finalité |
| --- | --- |
| Dépôt | Créer un fichier |
| Lecture | Consulter un fichier autorisé |
| Gestion | Modifier les métadonnées ou supprimer |
| Récupération | Traiter un incident documentaire |
| Maintenance | Nettoyer les objets orphelins |

Le déposant peut avoir le droit de retirer un fichier dont l'import a échoué sans droit général de télécharger les autres fichiers orphelins.

**7.2 Dossiers confidentiels.** Examiner la visibilité quand un dossier parent disparaît, change de visibilité ou est déplacé. Un document ne perd jamais sa confidentialité par une métadonnée manquante, un rattachement invalide ou une erreur de suppression. Vérifier qu'une modification de `storage_path` ne permet pas de rattacher un fichier confidentiel à une nouvelle ligne plus permissive.

**7.3 Liens signés et remplacement de contenu.** P0-B-11 a montré qu'un lien signé déjà délivré suit le chemin du fichier, même quand son contenu est remplacé : un document confidentiel placé à une ancienne adresse ne doit pas être exposé au détenteur d'un lien vers le contenu précédent. À terme, étudier des chemins immuables ou versionnés pour les documents sensibles. Aucune migration massive des fichiers existants maintenant : reproduire d'abord les scénarios exacts et évaluer le risque.

**7.4 Pièces d'achat.** P0-B-23 ne refait pas P0-B-24 par anticipation. Le flux des pièces d'achat dépose le fichier avant d'enregistrer le document : il est préservé, ou fait l'objet d'un point d'arrêt explicite si une correction de sécurité rend sa modification indispensable.

---

## Partie 2 : prompt officiel transmis au Lead Software Engineer

**1. Validation P0-B-20** dans son périmètre local, sous réserves documentées : correctif de la gouvernante, matrice des rôles par défaut, inventaire des accès résiduels, vingt policies et six fonctions renforcées, garde en base comme première barrière, protection des historiques, retrait multisite sur les parcours testés, conservation des pointages hors ligne refusés, fiches C1 et C2, 1545 unitaires, 192 sécurité et infrastructure réussis, 10 todo maintenus, 11 e2e, cinq passages finaux de la session et trois du Lead sans échec ni verrou mortel. Aucune autorisation de production.

**2. Suites de P0-B-20 à inscrire**, non développées dans P0-B-23 :
- A. Secure Session Lifecycle, B2 : empêcher une session antérieure à la désactivation de retrouver automatiquement ses droits après réactivation ; étudier `session_id`, les mécanismes officiellement supportés et une version des accès ; vérifier les anciens jetons de rafraîchissement. Obligatoire avant la validation finale du cycle de vie RH.
- B. Bannissement Auth complémentaire : lot séparé, point d'arrêt sur `update-user`, aucune modification directe des tables internes Auth.
- C. Révocation logique des codes de borne à la désactivation ou au retrait d'une maison ; nouveau code avant réutilisation ; autres maisons préservées.
- D. Journal de borne et régularisation : garder les événements attribuables sans exposer les codes, ne pas inventer d'identité quand l'attribution est incertaine.
- E. Journal minimal des désactivations, réactivations et changements de rattachement : obligatoire avant la validation finale du cycle de vie RH, indépendamment du bannissement Auth.
- F. Tests multisites étendus aux contrats personnels, messages, documents et autres accès personnels encore ouverts après le retrait d'une maison.
- G. Expliquer le comportement UPDATE Realtime des messages.
- H. Files hors ligne non couvertes (HACCP, Étages, Caisse) : ne pas déclarer leur sécurité démontrée à partir des seuls tests de pointage et d'inventaire.
- I. Exceptions résiduelles : lecture de sa propre fiche, `alert_reads_own`, `push_abonnements`, données de configuration, éditeurs du site.
- J. Prérequis de production : profils actifs sans rôle, rôles invalides éventuels, `actif` NULL, droits effectifs du rôle de migration sur `storage.objects`, empreinte des policies et fonctions actuelles. Les relevés distants attendent Jérémy.

**3. Groupes de livraison.** A : environnements, previews, commandes locales et gouvernance ; blocage de toutes les previews hors production, pas seulement `hi-*`. B : historiques RH, affectations, permissions documentaires, Atomic Planning, intégrité des achats. C : confidentialité des absences, comptes désactivés, confidentialité documentaire, sessions et anciens clients. Chaque groupe est un ensemble de pilotage, pas une transaction de déploiement unique. P0-B-11 et P0-B-23 forment un ensemble de validation documentaire, avec des migrations distinctes. Ne pas appliquer en bloc toutes les migrations accumulées.

**4. GO P0-B-23.** Partir de `hi-p0b-20`, branche locale `hi-p0b-23`. Mission : empêcher qu'une défaillance de gestion des métadonnées documentaires rende un fichier confidentiel accessible à des personnes non autorisées. Point de départ obligatoire : le scénario de `documents.test.mjs` (fichier réservé accessible à toute la maison après suppression de sa ligne sans suppression du fichier), reproduit avant correctif. Préserver les protections de P0-B-11 et P0-B-20. Ne pas fusionner `hi-p0b-02-planning-front`.

**5. Inventaire obligatoire** : `public.documents` ; `storage.objects`, bucket `documents` ; `document_visible`, `document_objet_visible`, `documents_stockage_ecriture`, `documents_verifier_parent`, `documents_garde_suppression`, `documents_garde_visibilite`, `documents_garde_etablissement` ; policies de lecture et d'écriture ; droits par personne et par rôle ; chemins et métadonnées ; suppression de fichiers et de dossiers ; déplacements ; modification de `storage_path` ; `uploadFile`, `deleteDocument`, `createFolder`, `moveDocument`, `renameDocument`, `getFileURL`, `uploadAchatsPieces`, `removeAchatsPieces` ; Edge Function `envoi-documents` ; liens signés en lecture et en dépôt ; rôle de service ; cache local et PWA ; documents issus de l'Inventaire, de la Comptabilité et des Factures. Relever tous les consommateurs, parcours historiques compris. Distinguer lecture statique, test de contrat et exécution effective.

**6. Politique métier.** Une métadonnée supprimée, absente ou invalide ne doit jamais élargir la confidentialité d'un fichier. Distinguer : A document enregistré avec rattachement valide ; B dépôt en cours ; C dépôt interrompu ou échoué ; D fichier orphelin après suppression partielle ; E parent manquant ; F chemin ou maison incohérents avec les métadonnées ; G pièce d'achat légitime ; H pièce d'achat en cours d'import ; I document réservé à la direction ; J document d'un compte désactivé. Pas d'exception générique pour toutes ces catégories.

**7. Fichiers orphelins.** Un fichier ordinaire sans rattachement valide échoue fermé pour la lecture ordinaire. Vérifier lecture directe, liste, téléchargement, création d'un lien signé, remplacement, déplacement, suppression, accès par les métadonnées et par une autre ligne documentaire. Pas de droit de lecture automatique des orphelins pour tout gestionnaire Documents ; séparer si nécessaire le droit de retirer un fichier dont l'import a échoué du droit d'en consulter le contenu ; étudier une récupération administrative à privilèges minimaux. Pas de centre documentaire complet, aucune suppression automatique de fichiers, aucun nettoyage de données réelles.

**8. Dépôts et imports.** Préserver : dépôt du fichier, création de la ligne, retrait du fichier si l'enregistrement échoue, import de plusieurs pièces d'achat, dépôt avant `upsertAchatsDocument`, compensation en cas d'échec. Tester les échecs entre chaque étape. Vérifier si le service Storage exige un SELECT pour certaines opérations légitimes (retrait, listage, remplacement, dépôt) : une policy SQL correcte ne garantit pas la compatibilité du vrai service. Si le parcours exige une nouvelle architecture de dépôt ou une modification front significative, reproduire le problème et présenter un point d'arrêt ciblé.

**9. Confidentialité des métadonnées.** Examiner : rattacher un fichier existant à une nouvelle ligne ; plusieurs lignes sur le même fichier avec des visibilités différentes ; `storage_path` modifié vers un fichier réservé ; déplacement vers un dossier moins restrictif ; suppression d'un parent ; boucle de dossiers ; changement de maison ; incohérence entre chemin Storage et ligne `documents`. Le droit de créer une ligne ne confère pas indirectement celui de lire un fichier préexistant. Ne pas interdire un changement de visibilité légitime fait par une personne autorisée.

**10. Pièces d'achat.** Préserver le comportement légitime établi dans P0-B-11. Vérifier forme exacte du chemin achats, dépôt avant création du document, retrait après échec, lecture des pièces existantes, suppression par le gestionnaire autorisé, document réglé, pièces orphelines, préfixe manipulé, rattachement invalide, réutilisation d'un identifiant. Pas de P0-B-24 dans ce lot ; si la confidentialité ne peut être garantie sans modifier le flux Achats, documenter la dépendance et demander un arbitrage ciblé.

**11. Liens signés.** Tester et distinguer : 1) nouveau lien avant et après retrait de droit ; 2) ancien lien après retrait de droit ; 3) après désactivation ; 4) après retrait d'établissement ; 5) après passage dans un dossier réservé ; 6) après suppression des métadonnées ; 7) après remplacement du fichier au même chemin ; 8) lien signé de dépôt ou de remplacement déjà délivré ; 9) expiration effective ; 10) lien modifié ou invalide. Durées documentées : une heure dans le front, sept jours pour `envoi-documents`, à confirmer par inspection. Aucune promesse de révocation immédiate sans preuve. Étudier des chemins immuables ou versionnés pour les futurs documents sensibles. Ne pas réduire globalement les durées, changer les clés de signature ni déplacer les fichiers existants sans arbitrage. Une copie déjà téléchargée ne se révoque pas par une policy.

**12. Concurrence et opérations partielles.** Reproduire au minimum : suppression des métadonnées puis échec Storage ; échec de création des métadonnées après dépôt ; remplacement pendant suppression ; changement de visibilité pendant lecture ; retrait de droit pendant une opération ; désactivation pendant un import ; deux opérations sur le même document ; rattachement concurrent d'un même fichier. Vérifier l'état réel de la base et du fichier, pas seulement la réponse de l'API. Une transaction SQL ne garantit pas l'atomicité des opérations du service Storage. Ne pas modifier directement les tables internes du stockage pour supprimer des fichiers.

**13. Matrice minimale**, avec de vrais comptes locaux : consultant rattaché, consultant multisite, patron, responsable cuisine, gouvernante, cuisinier, serveur, rôle hôtelier sans accès Documents, droit personnalisé accordé, droit personnalisé retiré, compte désactivé avec ancien JWT, compte retiré d'une maison, compte d'une autre maison, compte sans maison, anonyme, rôle de service. Pour chaque cas pertinent : liste, téléchargement, lien signé, dépôt, modification, suppression. Ne pas étendre les droits du consultant ; le droit Modifier n'est pas un droit universel de lecture.

**14. Choix architectural.** Correction ciblée des mécanismes existants si elle suffit. Comparer au besoin : A politique fermée pour les fichiers non suivis ; B état temporaire de dépôt lié au propriétaire et à la maison ; C opération serveur de suppression avec suivi d'état et compensation ; D chemins immuables et versions ; E combinaison minimale. Avantages, limites, effets sur les anciens clients et conditions de déploiement. Pas de système documentaire parallèle.

**15. Tests navigateur obligatoires**, sur la base locale : écran Documents, création d'un dossier, dépôt, document réservé, déplacement légitime, téléchargement, suppression, import des pièces d'achat, compensation après import échoué si reproductible. Au minimum patron, responsable cuisine et cuisinier selon leurs droits. Un écran inaccessible dans la sandbox est déclaré bloqué, jamais compté comme validé. Aucune preview Vercel.

**16. Classification** : défaut P0 reproduit, défaut P1 reproduit, limitation connue du fournisseur, risque non confirmé, amélioration future, dépendance de production. Constats hors périmètre au backlog ; aucune extension automatique vers un autre module.

**17. Samper Schema Sync.** Snapshot immuable ; relevé de référence Storage inchangé ; toute nouvelle migration au manifeste en `production.statut = non-appliquee`, effets attendus déclarés, définitions effectives vérifiées après reconstruction. Ne pas modifier le comparateur pour accepter un nouvel écart en silence ; si l'outillage change, commit séparé et refus démontrés par des mutations négatives. Préserver la liste blanche pg_net, les gardes et la reconstitution Storage. Parité de production non vérifiée.

**18. Batterie obligatoire.** Référence `hi-p0b-20` : 1545 unitaires, 192 sécurité réussis, 10 todo, 11 e2e, 0 verrou mortel. Exécuter lint, test:unit, test:rls en trois phases, test:e2e, build, db:synchroniser:plan, db:synchroniser, db:comparer-schema, db:reproductibilite, db:inventaire-securite, tests du vrai service Storage, tests de concurrence, tests de retour arrière. Verrou de la base réservé de bout en bout ; aucune ancienne batterie ni commande destructive en arrière-plan ; aucune relance automatique qui masque les erreurs. Si le banc change, cinq passages complets consécutifs sans échec ni verrou mortel.

**19. Contraintes.** Aucune lecture distante, aucune écriture ni aucun essai SQL en production, aucun push, aucune fusion, aucun déploiement, aucun réglage Vercel, aucun service payant, aucune donnée réelle, aucun secret exposé, aucun effacement massif, aucune modification des autres buckets sans nécessité démontrée, aucun changement non coordonné des chantiers Inventaire ou Comptabilité, aucun développement de P0-B-22, P0-B-24, E3 ou B3. Tout changement distant reste soumis à l'accord écrit de Jérémy.

**20. Livrable** : `docs/human-intelligence/P0-B-23-LIVRAISON-<date>.md`, avec suites de la revue P0-B-20, inventaire documentaire, démonstration du défaut initial, architecture retenue et alternatives, matrice avant et après, fichiers orphelins, permissions de récupération, flux de dépôt et de suppression, métadonnées et dossiers, pièces d'achat, liens signés, concurrence et échecs partiels, tests Storage réels, tests navigateur, défauts corrigés, limites restantes, migrations et diff exact, état du manifeste, tests exécutés et non exécutés, retour arrière et conséquences de sécurité, prérequis de production, décisions de Jérémy, proposition GO ou NO-GO pour P0-B-22 Atomic Planning.

GO architectural pour P0-B-23, exclusivement dans la sandbox locale et dans le périmètre autorisé par Jérémy.

---

## Partie 3 : feuille de route et décision finale

### Feuille de route

Terminer les fondations sans laisser la sécurité absorber indéfiniment le développement du produit. [Carte d'avancement : +172 contrôles réussis depuis P0-A ; 1737 tests unitaires et de sécurité réussis, nombre de tests rapportés et non mesure d'un pourcentage de sécurité. Frise des prochains lots : P0-B-23, puis P0-B-22.] P0-B-22 doit être conçu comme une fondation réutilisable pour AutoPilot : quand Samper générera une semaine entière de planning pour une brigade de 40 personnes, il faudra publier, remplacer et annuler cette proposition sans risquer de perdre le planning existant. Ce n'est pas seulement un correctif de sécurité, c'est une brique du futur moteur.

### Décision finale

| Action | Décision |
| --- | --- |
| P0-B-20 | Accepté localement sous réserves |
| Garde en base prioritaire | Validée |
| Bannissement Auth complémentaire | Validé en principe, lot séparé |
| Ancienne session après réactivation | Report B2 obligatoire |
| Réutilisation des anciens codes | À corriger |
| Journalisation des départs | Obligatoire |
| Groupes A, B et C | Validés avec ajustements |
| P0-B-23 | GO immédiat en local |
| P0-B-22 | Prochain lot envisagé |
| Relevés distants | Attente Jérémy |
| Push, fusion et production | Non autorisés |

Limites de la revue, selon le Product Architect : elle repose sur le rapport intégral transmis et les contrôles rapportés par le Lead ; il n'a inspecté ni les migrations SQL ni le dépôt, ni réexécuté les tests. Les règles sur la réactivation, les codes de borne et la journalisation sont des décisions d'architecture proposées, pas des fonctionnalités implémentées ni des décisions métier approuvées par Jérémy.

Instruction au Lead : enregistrer cette revue, inscrire les réserves au backlog et enchaîner sur P0-B-23 en local. Ne pas lancer Secure Session Lifecycle ni élargir le périmètre documentaire aux futures fonctionnalités RH.
