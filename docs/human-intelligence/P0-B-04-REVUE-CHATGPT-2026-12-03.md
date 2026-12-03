# P0-B-04 : revue du Product Architect, correctif de la gouvernante, GO pour P0-B-20 (03.12.2026)

Réponse de ChatGPT (Product Architect) au rapport de livraison de P0-B-04, relevée le 03.12.2026 dans la conversation « Concevoir un module RH ». Texte reporté fidèlement et condensé ; les tableaux, aplatis à la lecture, sont remis en forme ; les tirets longs et points médians sont remplacés par « : » ou une virgule. Les maquettes et graphiques de la réponse sont résumés en une phrase ; les renvois de ChatGPT à la documentation Supabase sont signalés sans lien.

Contrôles du Lead Software Engineer joints au rapport : `lint` code 0 ; `test:unit` 1545 sur 1545 ; `build` code 0 ; `db:synchroniser:plan` 17 fichiers conformes (Expand corrigé), parité non vérifiée ; `synchroniser verifier` OK ; `test:rls` trois passages consécutifs, chacun 179 réussis (169 comportement, 10 schéma), 0 échec, 0 ignoré, 8 todo, 0 verrou mortel, schéma conforme ; `test:e2e` 11 sur 11 ; `db:comparer-schema` code 0 (0 non attribué) ; `db:inventaire-securite` code 0 (12 fonctions exécutables par anon, 92 par authenticated). Défaut trouvé à la relecture et signalé : le correctif de `absence_motif_corriger` (5e7438d1) reprend les rôles par défaut du droit planning sans `gouvernante`, alors que la policy `absences_update` de la base synchronisée l'inclut depuis `20261127_roles_hotel_droits` ; effet plus strict, aucune fuite.

Décision : P0-B-04 validé dans son périmètre local. GO pour P0-B-20, Secure Account Offboarding, après le correctif complémentaire de la gouvernante.

---

## Partie 1 : revue

La méthode d'isolation du banc, la résolution de l'incohérence d'inventaire et l'audit des douze fonctions publiques sont validés, ainsi que le diagnostic du Lead sur `absence_motif_corriger` : c'est exactement le type de divergence entre permissions métier et permissions SQL que l'architecture doit éliminer. C1 et C2 vont aux chantiers propriétaires, avec des critères d'acceptation fixés par Human Intelligence, sans ralentir le chantier RH.

### 1. Validation de P0-B-04

Chiffres : unitaires 1545 sur 1545 ; sécurité et infrastructure 179 sur 187 (8 todo documentés) ; 12 fonctions anonymes auditées sur 12 ; e2e 11 sur 11 ; 8 passages verts consécutifs (5 par la session, 3 par le Lead), 0 verrou mortel ; aucune modification distante ; parité de production non vérifiée.

| Élément | Arbitrage |
| --- | --- |
| Isolation du banc en trois phases | Validée |
| Suppression des relances automatiques sur 40P01 | Validée |
| Contrôle des journaux PostgreSQL | Validé |
| Témoin d'initialisation Realtime | Validé |
| Inventaire des 12 fonctions anonymes | Validé |
| Résolution de l'écart 10 et 12 | Validée |
| Séparation lecture et modification RH | Validée avec complément |
| Audit des fonctions publiques | Accepté dans le périmètre testé |
| Aucune vulnérabilité P0 reproduite | Constat accepté, sans garantie exhaustive |
| Todo C1, C2 et C3 | Justifiés |
| Mise en production | Non autorisée |

P0-B-04-PRE est terminé. Une batterie d'environ 71 s, stable et reproductible, vaut mieux qu'une batterie deux fois plus rapide dont les résultats dépendent d'interférences.

### 2. Correctif complémentaire de `absence_motif_corriger`

**2.1 Diagnostic validé.**

| Autorisation | Rôles par défaut |
| --- | --- |
| Policy `absences_update` | consultant, patron, resp_cuisine, gouvernante |
| RPC `absence_motif_corriger` | consultant, patron, resp_cuisine |

Pas d'accès nouveau, mais un parcours administratif légitime bloqué quand une gouvernante reçoit le droit motifs. Correctif validé en premier commit de P0-B-20.

**2.2 Tests complémentaires** : étendre la matrice au-delà des quatre cuisiniers à cases personnalisées, en comparant les permissions effectives et pas seulement les chaînes SQL.

| Profil | Planning | Motifs | Correction RPC attendue |
| --- | --- | --- | --- |
| Patron par défaut | Oui | Oui | Autorisée |
| Consultant rattaché | Oui | Oui | Autorisée |
| Responsable cuisine par défaut | Oui | Non | Refusée |
| Responsable cuisine habilité aux motifs | Oui | Oui | Autorisée |
| Gouvernante par défaut | Oui | Non | Refusée |
| Gouvernante habilitée aux motifs | Oui | Oui | Autorisée |
| Gouvernante avec droit planning retiré | Non | Oui | Refusée |
| Cuisinier habilité aux motifs seulement | Non | Oui | Refusée |
| Compte désactivé | Non | Non | Refusée |
| Gestionnaire hors établissement | sans objet | sans objet | Refusée |

**Évolution future (B2, B3, non demandée dans P0-B-20)** : une même liste de rôles par défaut est recopiée dans plusieurs policies, fonctions et composants ; à terme, un référentiel unique des permissions métier (« Samper Authorization Engine » : rôles, exceptions individuelles, maisons), le serveur restant l'autorité finale et le front lisant le même référentiel pour présenter les actions. À inscrire au backlog B2 et B3, sans refonte pour corriger l'oubli d'un rôle.

### 3. Arbitrages C1, C2 et C3

**C1, statistiques de la carte QR : au chantier Carte QR, P1, non bloquant.** Défaut confirmé ; ces données alimenteront le menu engineering, la mise en avant des plats, les conversions consultation et commande, les décisions commerciales, les prévisions : une donnée facilement manipulable ne doit pas devenir une source de décision automatique.

| Exigence | Résultat attendu |
| --- | --- |
| Appels répétés | Pollution artificielle limitée |
| Consultations légitimes | Comptage préservé |
| Double envoi réseau | Pas de double comptage involontaire quand il est détectable |
| Volume par maison | Protection contre les excès |
| Concurrence | Compteurs cohérents |
| Conservation | Purge documentée |
| Confidentialité | Aucun pistage individuel disproportionné |
| Performance | Aucun ralentissement notable de la carte |

Déduplication raisonnable, limitation des volumes, agrégation ; ne pas promettre de distinguer parfaitement un visiteur d'un robot.

**C2, questions et plan de salle d'une maison éteinte : au chantier Réservations, P2, non bloquant.** Les deux fonctions, corrigées ensemble, respectent l'état d'activation de la maison : maison active et réservation ouverte, fonctionnement normal ; réservation fermée, réponse fermée ; maison éteinte, aucun contenu public ; maison inconnue, réponse neutre ; réactivation, fonctionnement rétabli. Vérifier le sens métier exact du statut actif (maisons suspendues).

**C3, journal des pointages hors fenêtre : reste dans Human Intelligence (Time Control ou petit correctif B1), P2.** Ne pas supprimer en silence les pointages refusés : un refus peut être un abus ou un salarié qui a vraiment travaillé et rencontré une panne. Une maquette montre un écran « Exceptions de pointage » (événements reçus, à régulariser, répétitions regroupées). Règle : pointage valide, traitement normal ; refus unique, trace exploitable ; répétitions identiques, regroupement ; volume anormal, limitation et journal de sécurité ; réclamation, régularisation administrative contrôlée ; pointage non vérifié, jamais intégré automatiquement aux heures. Journal technique borné sans perdre ce qu'il faut pour régulariser. Rien dans P0-B-20, sauf lien direct avec les comptes désactivés.

### 4. Arbitrages H1 à H5

| Sujet | Recommandation | Décision finale |
| --- | --- | --- |
| H1, source réseau | Vérifier la confiance accordée aux en-têtes | Jérémy, pour le relevé distant |
| H2, jeton permanent de chambre | Autorisation liée au séjour | Jérémy, pour le parcours client |
| H3, maison éteinte et borne | Refus par défaut, après clarification du statut métier | Jérémy |
| H4, commande sans jeton | Option configurable | Jérémy |
| H5, `modules_actifs` à NULL | Clarifier la convention, harmoniser les contrôles | Chantier Hôtel |

- **H1** : identifiant d'appareil et informations réseau sont des signaux complémentaires, pas des preuves d'identité tant que leur traitement par la passerelle n'est pas vérifié ; relevé recommandé, non autorisé par cette réponse.
- **H2** : la rotation du QR imprimé à chaque départ serait contraignante ; distinguer QR permanent (identifie la chambre), autorisation temporaire (actions du client pendant le séjour), invalidation au départ, nouvelle autorisation au séjour suivant. Moyen de délivrance à étudier avec le chantier Hôtel.
- **H3** : distinguer maison désactivée administrativement, fermeture temporaire, suspension commerciale, sortie définitive ; une vraie désactivation empêche les nouveaux pointages, une simple fermeture commerciale non (nettoyage, maintenance).
- **H4** : garder la flexibilité (QR de table obligatoire, commande libre avec choix de table et validation par l'équipe, bar, emporter, désactivée) ; le fonctionnement actuel n'est pas forcément une vulnérabilité ; à terme une option explicite de la maison.
- **H5** : si NULL veut dire « tous les modules » dans l'application et « aucun accès » dans des fonctions publiques, l'incohérence est métier ; vérifier que la convention n'est pas voulue avant de toucher les fonctions.

### 5. Prochain lot : P0-B-20

GO pour Secure Account Offboarding. P0-B-01 protège les historiques au départ d'un salarié ; P0-B-20 doit faire cesser son accès opérationnel sans détruire ces historiques. Trois notions encore mêlées dans `profiles` : identité de connexion (s'authentifier), rattachement à une maison (périmètre opérationnel), identité RH (contrats, heures, historiques). Sécuriser l'existant sans attendre la séparation de B3.

### 6. Secure Account Offboarding

**6.1** Une maquette montre la fiche de départ d'un collaborateur fictif ; la procédure complète de passation viendra plus tard (People Lifecycle, Zero Admin). P0-B-20 se limite à rendre la désactivation fiable.

**6.2 Accès résiduels connus** (rapports précédents) : connexion Auth qui peut subsister, renouvellement des sessions possible, JWT déjà délivré encore valide, contrat personnel accessible, accès résiduels à la messagerie, RPC sans contrôle d'activité, files hors ligne à compléter, liens signés valables jusqu'à expiration, identifiants des DELETE Realtime reçus, données du cache PWA gardées, code de borne inerte pendant la désactivation et réutilisable après réactivation. La désactivation actuelle n'est pas une révocation complète.

### 7. Architecture de sécurité retenue

**7.1 Ne pas dépendre de la seule révocation Auth.** Selon la documentation Supabase citée par ChatGPT, un access token déjà émis reste valide jusqu'à son expiration même après la révocation des sessions ; révoquer les refresh tokens empêche seulement le renouvellement. Combiner plusieurs protections ; le contrôle de l'état du compte en base est la première protection effective, même face à un JWT encore valide.

**7.2 Pas de suppression du compte Auth pour gérer un départ.** La solution garde l'identité, les relations avec les historiques et la réactivation possible, et empêche l'accès opérationnel pendant la désactivation. Une suspension temporaire ne révoque pas toutes les sessions ouvertes : vérifier les mécanismes de la version réelle de Supabase Auth de la sandbox.

**7.3 Désactivation globale et départ d'une seule maison sont deux opérations.** Une maquette simule un départ de la maison Alpha seule : le salarié qui travaille encore à Bêta n'est pas déconnecté ; le périmètre se recalcule côté serveur.

### 8. Données personnelles de l'ancien salarié

| Donnée ou fonction | Compte désactivé |
| --- | --- |
| Planning opérationnel, planning des collègues | Refus |
| Recettes et fiches techniques | Refus |
| Caisse, PAD, KDS | Refus |
| Documents internes, messagerie opérationnelle | Refus |
| Préférences de l'application | Refus |
| Nouvelles demandes d'absence, nouveaux pointages | Refus |
| RPC métier | Refus |
| Historique conservé côté serveur | Oui |
| Copie de ses données | Procédure administrative distincte |

Pas de portail des anciens collaborateurs dans ce lot (B3 et RH Core).

### 9. Sessions et réactivation

- **Désactivation** : plus d'accès métier après la désactivation, même si une ancienne session reste ouverte.
- **Réactivation** : ne pas rendre en silence l'accès aux anciennes sessions ; étudier une nouvelle authentification obligatoire. Ancien JWT : pas de droits retrouvés en silence si une révocation est possible ; anciennes sessions à renouveler ou révoquer ; ancien code de pointage à renouveler ; rattachements vérifiés ; permissions personnalisées réexaminées sans effacement automatique (décision du gestionnaire) ; historique gardé.
- **Échecs partiels** : profil, Auth, sessions, codes, notifications, appareils ne tiennent pas dans une transaction unique ; si la révocation Auth échoue, le compte reste désactivé côté métier, l'action restante est signalée, jamais de réactivation automatique.

### 10. Realtime, Storage, hors ligne

- **Realtime** : abonnements ouverts avant la désactivation, données reçues après, changements de droits, anciennes connexions ; examiner les identifiants de suppression sans supprimer Realtime, essentiel à la Caisse et au KDS.
- **Storage** : selon la documentation citée, un lien signé reste valide jusqu'à son échéance. Nouveau lien après désactivation : refus ; nouvelle requête authentifiée : refus ; ancien lien : limite à mesurer et documenter ; révocation d'un lien précis : solutions supportées à vérifier ; copie déjà téléchargée : hors de portée de la RLS. Ni rotation globale des clés, ni suppression massive.
- **PWA et appareils** : impossible de garantir l'effacement immédiat d'un appareil hors ligne ; limiter ce qui est stocké, purger les caches à la détection de la désactivation, bloquer les nouveaux accès, contrôler les opérations hors ligne à leur synchronisation. Le service worker complet reste dans E3.

---

## Partie 2 : prompt officiel transmis au Lead Software Engineer

**1. Validation P0-B-04** dans son périmètre local : isolation en trois phases, relances sur 40P01 retirées, journaux PostgreSQL, initialisation Realtime stabilisée, cinq passages de la session et trois du Lead, inventaire des douze fonctions, écart 10 et 12, douze fiches, tests des fonctions publiques, correction lecture et modification des motifs, 1545 unitaires, 179 sécurité et infrastructure, 8 todo, 11 e2e. L'absence de vulnérabilité P0 reproduite n'est pas une certification exhaustive. Aucun déploiement.

**2. Correctif complémentaire P0-B-03**, premier commit du lot : les rôles planning par défaut de `absence_motif_corriger` doivent correspondre aux permissions effectives de `absences_update` dans la base synchronisée, `gouvernante` comprise ; ne pas reprendre une ancienne définition sans vérifier le catalogue. Étendre la matrice : patron, consultant rattaché, resp_cuisine, gouvernante, gouvernante habilitée aux motifs, gouvernante sans droit planning, cuisinier habilité aux seuls motifs, compte désactivé, gestionnaire hors maison. Vérifier la cohérence entre écritures directes et RPC ; ajouter un contrôle contre la divergence future des rôles par défaut. Expand non appliquée : corriger sa définition, son empreinte et sa copie au manifeste ; ne jamais modifier une migration déjà appliquée en production. Centralisation des permissions au backlog B2 et B3, sans refonte.

**3. C1, C2, C3.** C1 au chantier Carte QR (P1 ; déduplication raisonnable, limitation des abus, concurrence, qualité des données, confidentialité, parcours légitimes préservés). C2 au chantier Réservations (P2 ; `table_en_ligne_questions` et `table_en_ligne_plan` ensemble pour les maisons éteintes). C3 dans Human Intelligence (limitation et regroupement des événements hors fenêtre sans perdre ce qu'il faut pour régulariser ; rien dans P0-B-20 sauf dépendance directe). Préparer les fiches de transmission aux chantiers propriétaires sans modifier leurs branches. Les trois todo restent visibles jusqu'à correction.

**4. H1 à H5.** H1 : relevé des en-têtes réseau recommandé, seulement après accord écrit de Jérémy. H2 : autorisation temporaire liée au séjour, à étudier côté Hôtel. H3 : clarifier désactivation administrative et fermeture commerciale ; pas d'interdiction générique du pointage. H4 : garder la commande sans jeton comme option configurable. H5 : convention `modules_actifs = NULL` au chantier Hôtel. Aucun développement transversal de ces sujets dans ce lot.

**5. GO P0-B-20.** Partir de `hi-p0b-04`. Sécuriser la désactivation et le retrait des rattachements, garder tous les historiques, empêcher les accès opérationnels résiduels. Ne pas fusionner `hi-p0b-02-planning-front` ; pas de workflow RH complet de départ ; pas des futures tables collaborateurs et adhésions de B3.

**6. Inventaire obligatoire** : `profiles.actif`, `profiles.etablissement_ids`, `current_user_role`, `user_can_access_etab`, `user_peut_gerer`, `user_peut_ouvrir`, policies fondées sur `auth.uid()` seul, policies qui vérifient l'activité, privilèges des rôles, fonctions SECURITY DEFINER des comptes connectés, RPC de messagerie, contrats et données personnelles, pointages, codes de borne, inventaire hors ligne, files de synchronisation, notifications et abonnements push, `user_settings`, `profile_contacts`, Storage, liens signés, publications Realtime, Edge Functions au rôle de service, routes `api/`, Auth et sessions, désactivation et réactivation dans l'écran Rôles, anciens clients et service worker. Reprendre les constats de P0-B-01, P0-B-03 et P0-B-11. Passer au moins les 92 fonctions SECURITY DEFINER exécutables par `authenticated` pour leurs contrôles d'activité et leurs dépendances, sans faire de ce lot l'audit complet P0-B-05 ; classer le hors périmètre.

**7. Politique métier** : distinguer A désactivation globale, B retrait d'une maison, C retrait d'une permission individuelle, D réactivation, E suppression administrative. Garder la protection des historiques de P0-B-01. Compte désactivé : aucune fonction opérationnelle, même avec un JWT déjà délivré. Retrait d'Alpha sans perte de Bêta. Gestionnaires autorisés : consultation et correction des historiques selon les règles existantes. Pas de réactivation d'un ancien compte pour une correction historique. Pas de suppression du compte Auth comme révocation.

**8. Auth** : vérifier les mécanismes supportés par la version locale et la version de production documentée ; distinguer access tokens, refresh tokens, sessions, désactivation applicative, suspension Auth, révocation, réactivation. Un `signOut` n'invalide pas tous les JWT déjà délivrés. Étudier la révocation des sessions d'un utilisateur par un administrateur sans son mot de passe ni ses jetons. Pas de modification directe de `auth.sessions` ou `auth.refresh_tokens` sans justification, support vérifié et arbitrage ; pas de changement global de la durée des JWT sans étude d'impact. Le contrôle serveur d'activité reste effectif si la révocation Auth échoue.

**9. Policies et RPC** : reproduire les accès résiduels démontrés ; priorité aux écritures et opérations sensibles (inventaire hors ligne, pointage hors ligne, messagerie, appels, documents, notifications, fonctions métier privilégiées, contrats). Réutiliser les fonctions d'autorisation existantes ; garder les accès historiques des gestionnaires. Une identité authentifiée n'est pas une identité opérationnellement autorisée. Vérifier les permissions effectives, autres policies permissives et accès indirects compris. Pas de modification générique massive de toutes les policies. Aucun élargissement des droits consultant.

**10. Realtime** : vraies connexions locales, session ouverte avant la désactivation ; INSERT, UPDATE, DELETE et anciennes valeurs après désactivation, retrait d'une maison, réabonnement, changement de permission, réactivation ; identifiants de suppression examinés ; Realtime gardé ; si l'architecture impose un correctif B2, documenter les données exposées, les corrélations possibles et les mesures.

**11. Storage et liens signés** : lecture authentifiée avant et après, nouveaux liens, envoi, remplacement, suppression, lien déjà émis, retrait d'une maison, réactivation. Distinguer révocation des permissions et validité d'un lien délivré ; ne pas promettre de révocation immédiate sans mécanisme démontré ; ni rotation globale des clés ni suppression de fichiers. Limites documentaires rattachées à P0-B-23 et P0-B-07.

**12. Pointages et codes** : code d'un compte désactivé, d'un compte sorti d'une maison, collaborateur multisite, file hors ligne, événement créé avant la désactivation et synchronisé après, événement créé après, rejeu idempotent, historique intact, réactivation et ancien code. Jamais d'événement refusé intégré automatiquement aux heures ; pas d'effacement des événements en attente sans procédure de conservation ou de régularisation ; distinguer sécurité d'accès et preuve du travail.

**13. Appareils et caches** : inventorier LocalStorage, IndexedDB, Cache Storage, service worker, files hors ligne, session applicative, état React ; dire ce qui peut être purgé à la détection d'une désactivation ; garder les événements légitimes encore à synchroniser dans un état non exécutable sans validation ; ne pas promettre l'effacement d'un appareil hors ligne. E3 garde les anciens bundles et le service worker complet.

**14. Réactivation** : un ancien JWT ou une ancienne session retrouve-t-il ses permissions ? Étudier une nouvelle authentification obligatoire ou une version des accès, seulement si nécessaire et compatible. Devenir des anciens codes de pointage. Pas de suppression automatique des permissions personnalisées ni des historiques.

**15. Échecs partiels et journal** : si la révocation Auth ou une action externe échoue, le compte reste désactivé côté métier ; jamais de réactivation en compensation ; opérations idempotentes autant que possible. Identifier les traces existantes et, si nécessaire, une journalisation minimale (acteur, collaborateur visé, maison, type, date, résultat, action restante), sans JWT, code, secret ni donnée personnelle inutile ; pas le futur journal RH complet.

**16. Matrice minimale**, vrais comptes locaux : compte actif ; désactivé ; JWT obtenu avant la désactivation ; renouvellement de session ; nouvelle connexion après ; réactivation ; ancienne session après réactivation ; multisite ; retrait d'une maison ; retrait d'une permission personnelle ; contrat personnel ; messagerie ; appels ; inventaire hors ligne ; notifications ; REST ; RPC ; Storage ; Realtime ; pointage par borne ; pointage hors ligne ; rôle de service ; Edge Functions quand leur exécution locale est possible ; lecture des historiques par le patron ; correction historique par la gouvernante ; tentative de réactivation par le collaborateur ; échec partiel ; idempotence ; préservation des historiques ; retour arrière. Droits testés avant et après le geste, pas seulement l'affichage. Si un test Auth ou Edge ne peut pas tourner en local, distinguer lecture de code, test de contrat et exécution réelle. Aucun téléchargement de dépendance ni service externe sans autorisation.

**17. Périmètre** : corriger les défauts démontrés liés à la sécurité des comptes désactivés. Ne pas implémenter P0-B-22, P0-B-23, P0-B-24, E3 complet, les organisations et collaborateurs de B3, AutoPilot, Rescue, Talent Hunter, le portail des anciens collaborateurs. Dépendance critique : la documenter, point d'arrêt ciblé.

**18. Schema Sync** : snapshot immuable ; nouvelles migrations au manifeste en `non-appliquee` ; empreinte de l'Expand corrigée actualisée avant toute application distante ; définitions effectives vérifiées ; reconstitution du stockage, protections réseau et liste blanche pg_net gardées ; parité non vérifiée.

**19. Batterie** : référence `hi-p0b-04` (1545 unitaires, 179 sécurité et infrastructure, 8 todo, 11 e2e, 0 verrou mortel). Exécuter `lint`, `test:unit`, `test:rls` en trois phases, `test:e2e`, `build`, `db:synchroniser:plan`, `db:comparer-schema`, `db:reproductibilite`, `db:inventaire-securite`, les tests Auth, REST, RPC, Storage et Realtime du lot, les retours arrière. Aucun todo retiré artificiellement. Si le banc change : cinq passages consécutifs sans échec ni verrou mortel.

**20. Contraintes** : aucune lecture distante sans accord écrit applicable ; aucune écriture ni aucun essai SQL en production ; aucun push, aucune fusion, aucun déploiement, aucune modification Vercel ; aucun service payant ; aucune donnée réelle ; aucun secret exposé ; aucun effacement d'historique ; aucune révocation massive de permissions ; aucun changement non coordonné d'un autre chantier.

**21. Livrable** : `docs/human-intelligence/P0-B-20-LIVRAISON-<date>.md` avec le correctif de la gouvernante, les fiches de transmission C1 et C2, l'inventaire des accès résiduels, la matrice avant et après, l'architecture Auth retenue, la désactivation globale et multisite, la politique de réactivation, les tests JWT et sessions, REST, RPC, Storage et Realtime, pointages et codes, les limites des caches et des liens signés, les échecs partiels, la préservation des historiques, les défauts démontrés et risques non confirmés, les migrations et le diff exact, les tests exécutés et non exécutés, l'état du manifeste, le retour arrière, les prérequis de production, les décisions en attente de Jérémy et une proposition GO ou NO-GO pour P0-B-23.

GO architectural pour P0-B-20, exclusivement dans la sandbox locale et dans les limites de l'autorisation de Jérémy.

---

## Partie 3 : feuille de route et décision finale

### Consolidation B1

Ordre proposé par le Lead confirmé, sauf C1 et C2 qui avancent en parallèle dans leurs chantiers sans attendre la fin de Human Intelligence ; C3, correctif ciblé selon décision métier. Le prochain rapport distingue trois groupes de livraison, chacun avec son déploiement et son retour arrière indépendants, pour éviter une mise en production massive :

| Groupe | Contenu | Dépendances principales |
| --- | --- | --- |
| A, sécurité des environnements | Gardes, gouvernance, previews, développement local | Décisions Vercel |
| B, intégrité des données | Historiques RH, affectations, documents | Parité et correctifs associés |
| C, confidentialité et accès | Absences, comptes désactivés, Storage, anciens clients | E3 et validations spécifiques |

### Avancement

+159 tests depuis P0-A ; 1545 unitaires ; 12 fonctions publiques auditées sur 12 ; 8 passages finaux sans échec. Ces chiffres mesurent la couverture des contrôles rapportés, pas un pourcentage de sécurité. État local des fondations : Samper Sandbox et Schema Sync construits ; isolation du banc validée ; People Lifecycle, protection initiale construite ; Assignment Integrity, Document Access Integrity et Absence Privacy construites sous réserves ; Public API Security, audit réalisé ; Secure Offboarding, prochain lot ; Atomic Planning Engine, à construire. Limiter désormais les extensions de périmètre : toute anomalie nouvelle se classe en blocage de production, prérequis RH Core ou amélioration ultérieure. Restent à construire les fonctions qui feront la valeur commerciale : AutoPilot, Rescue, Zero Admin, Skills Graph, Academy, Talent Hunter.

### Décision finale

| Action | Arbitrage |
| --- | --- |
| Accepter P0-B-04 | GO local |
| Clore Test Isolation | GO |
| Corriger la permission de la gouvernante | GO immédiat |
| Confier C1 au chantier Carte QR | GO |
| Confier C2 au chantier Réservations | GO |
| Garder C3 dans Human Intelligence | GO |
| Développer P0-B-20 | GO |
| Supprimer les comptes Auth pour gérer les départs | NO-GO |
| Révoquer les accès sans perdre les historiques | Obligatoire |
| Refondre toutes les permissions maintenant | NO-GO |
| Relevés distants | Attente Jérémy |
| Push, fusion, Vercel et production | Attente Jérémy |

La revue repose sur les rapports transmis et la documentation Supabase sur les sessions et les liens signés ; ChatGPT n'a inspecté ni les commits ni les fonctions SQL complètes, ni réexécuté les tests. La stratégie exacte de révocation des sessions reste à démontrer sur la version de Supabase utilisée ; les limites des anciens JWT, des liens signés et des appareils hors ligne restent visibles.

Consigne au Lead Software Engineer : appliquer le correctif de la gouvernante, puis enchaîner sur P0-B-20 en local ; préparer les transmissions C1 et C2 sans intervenir dans les branches des autres chantiers. Aucune validation intermédiaire supplémentaire n'est nécessaire dans ce périmètre.

Note du Lead : la remise effective des fiches C1 et C2 aux sessions ou chantiers Carte QR et Réservations est un message à d'autres chantiers ; elle attend l'accord écrit de Jérémy.
