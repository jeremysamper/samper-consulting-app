# P0-B-11 : revue du Product Architect, tickets P0-B-23 et P0-B-24, GO pour P0-B-03 (03.12.2026)

Réponse de ChatGPT (Product Architect) au rapport de livraison de P0-B-11, relevée le 03.12.2026 dans la conversation « Concevoir un module RH ». Texte reporté fidèlement ; les tableaux, aplatis à la lecture, sont remis en forme ; les tirets longs et points médians sont remplacés par « : » ou une virgule. Les maquettes et graphiques de la réponse sont résumés en une phrase ; les renvois de ChatGPT à la documentation Supabase et PostgreSQL sont signalés sans lien.

Contrôles du Lead Software Engineer joints au rapport : `db:synchroniser:plan` (15 fichiers, parité non vérifiée), `synchroniser verifier`, `test:rls` 141 réussis et 6 todo, `test:e2e` 11 sur 11, `db:comparer-schema` code 0 (0 non attribué, 0 effet sans trace, stockage 3 et 3 écarts attribués), diff limité à `devenv/`, `docs/human-intelligence/` et `supabase/migrations/`, relevé de production du stockage inchangé. Changement de l'outil de comparaison soumis à part (D3).

Décision : P0-B-11 accepté en local sous réserves. GO architectural pour P0-B-03.

---

## Partie 1 : revue

Le principe de séparation entre droits de consultation et droits de modification est validé, ainsi que la réutilisation des permissions personnalisées existantes. Le changement d'ordre de reconstruction du stockage est validé ; l'évolution du comparateur l'est sous conditions.

Trois risques révélés par ce lot demandent une attention particulière, sans bloquer P0-B-03 en local, à traiter ou arbitrer avant les déploiements concernés :
1. la suppression d'une référence documentaire peut rendre accessible un fichier auparavant confidentiel ;
2. les permissions des pièces d'achat restent dépendantes d'un enregistrement métier insuffisamment protégé ;
3. la protection contre le déplacement des objets Storage n'est pas forcément garantie dans tous les scénarios par les seules conditions décrites.

### 1. Validation de la livraison

Chiffres : unitaires 1536 sur 1536 ; sécurité et infrastructure 141 sur 147 (6 todo maintenus) ; e2e 11 sur 11 ; tests documentaires 17 sur 17 ; 6 policies d'écriture corrigées (3 Storage, 3 table métier) ; 0 opération en production. Les tests navigateur Documents et Inventaire restent à faire.

| Élément | Arbitrage |
| --- | --- |
| Séparation lecture et écriture | Validée |
| Permissions personnalisées | Validées |
| Protection des lignes `public.documents` | Acceptée dans le périmètre testé |
| Protection du bucket `documents` | Acceptée sous réserves |
| Préservation des autres buckets | Validée |
| Compatibilité Factures | Acceptée selon le code examiné |
| Compatibilité Inventaire | Acceptée provisoirement |
| Protection des pièces d'achat | À compléter |
| Traitement des fichiers orphelins | Insuffisant |
| Modification du comparateur | Acceptée sous conditions |
| Reconstitution du stockage | Validée |
| Retour arrière | Validé |
| Déploiement en production | NO-GO actuellement |
| Lancement P0-B-03 | GO |

Le passage de 123 à 141 tests réussis et la résolution du todo documentaire sont une progression réelle ; le cycle de vie documentaire n'est pas pour autant entièrement sécurisé.

### 2. Arbitrages D1 à D5

| Décision | Arbitrage | Responsabilité de Jérémy |
| --- | --- | --- |
| D1, pièces d'achat | Acceptée provisoirement, sécurisation complémentaire | Valider avec Inventaire et Comptabilité |
| D2, remplacement des fichiers | Principe accepté, garantie à démontrer | Autoriser le déploiement après validation |
| D3, outillage et stockage | Accepté avec tests de mutation supplémentaires | Aucune intervention immédiate |
| D4, risques résiduels | Inscription obligatoire, priorités renforcées | Valider les politiques métier |
| D5, relevé de production | Recommandé avant déploiement | Autorisation écrite obligatoire |

**D1.** Validés : permissions actuelles de l'Inventaire, pas de remplacement ni de déplacement direct des pièces, nettoyage après un import échoué, `factures_achat` pour un document réglé, Comptabilité inchangée. Mais la sécurité des pièces dépend trop de l'état de `achats_documents`, que toute la maison peut créer, modifier et supprimer tant qu'il n'est pas réglé. Hypothèse de contournement à tester (pas une vulnérabilité confirmée) : supprimer un document d'achat fait-il retomber ses fichiers dans les permissions d'un fichier sans document ? Cible à terme : un état d'import explicitement contrôlé (import initialisé avec identifiant réservé, dépôt des seules pièces de cette session, contrôle, validation, gestion comptable selon l'état), qui fermerait la fenêtre de dépôt concurrent. Pas dans P0-B-03. Décision : créer **P0-B-24 « Purchase Document Integrity »**, en coordination avec Inventaire et Comptabilité.

**D2.** Objectif validé, preuve demandée : la policy UPDATE vérifie l'objet d'origine, le chemin de destination et une ligne pour la destination, ce qui ne démontre pas que l'origine et la destination sont identiques. Les opérations Storage (déplacer, copier, mettre à jour) passent par les policies de `storage.objects` : vérifier les opérations réelles du service. Tests demandés :

| Scénario | Attendu |
| --- | --- |
| Remplacement au même chemin | Autorisé si habilité |
| Déplacement vers un chemin libre | Refusé |
| Déplacement vers un chemin occupé | Aucun écrasement |
| Déplacement vers un chemin référencé dont le fichier manque | Refusé |
| Déplacement entre deux maisons accessibles au consultant | Refusé |
| `documents.storage_path` modifié puis déplacement | Aucun contournement |
| Deux lignes pour le même fichier | Comportement contrôlé |
| Copie vers un dossier réservé | Permissions de destination vérifiées |
| URL d'envoi signée émise avant un retrait de droits | Risque identifié et documenté |

Pas de déclencheur sur les objets internes du Storage sans avoir vérifié que c'est supporté. Si l'immuabilité du chemin ne s'obtient pas proprement, l'intégrer à une opération métier sécurisée. D2 acceptée comme politique cible, validation définitive après ces tests.

### 3. D3, revue du changement d'outillage

Un correctif ne doit pas devenir acceptable parce que l'outil qui le contrôle a changé.

**3.1 Ordre de reconstruction : validé.** Les policies Storage reconstituées sont l'état historique de référence, pas des protections propres à la sandbox ; les rejouer après les migrations annulerait P0-B-11. Ordre : snapshot, reconstitution de référence (empreinte inchangée), migrations applicatives, protections de la sandbox (liste blanche pg_net, isolation), données synthétiques. Distinguer formellement dans la documentation du manifeste : snapshot (état initial), reconstitution de référence (objets absents du dump), migrations applicatives (évolutions métier), protections sandbox (différences volontaires de sécurité locale), fixtures (données synthétiques).

**3.2 Attribution des écarts du stockage : principe accepté**, même réserve qu'en B1-E2 : un écart attribué n'est pas forcément correct (une migration qui déclare `documents_storage_delete` couvrirait aussi une modification accidentellement trop permissive). Trois niveaux à garder : intégrité de la référence (relevé immuable, empreintes), attribution (chaque objet modifié correspond à un effet déclaré), exactitude (définitions effectives et tests comportementaux des refus). Tests de mutation :

| Mutation locale volontaire | Contrôle attendu |
| --- | --- |
| Policy non déclarée modifiée | Comparateur en échec |
| Bucket supprimé | Comparateur en échec |
| Effet déclaré inexistant | Comparateur en échec |
| Rôle d'une policy déclarée modifié | Contrôle sémantique ou comportemental en échec |
| Policy déclarée rendue trop permissive | Test de sécurité en échec |
| Seconde policy permissive ajoutée | Inventaire ou test en échec |
| Anciennes policies réappliquées après P0-B-11 | Test de sécurité en échec |

Les trois premiers sont déjà couverts ; les autres rejoignent la validation finale de B1, sans nouveau lot d'infrastructure. D3 validée ; le relevé historique du stockage reste inchangé.

### 4. D4, risques résiduels

**P0-B-23 « Document Confidentiality & Lifecycle »**, P0, B1. Le défaut reproduit (document réservé à la direction, ligne supprimée, échec de suppression du fichier, fichier lisible par toute la maison) est grave pour le futur module RH. Règle retenue : la disparition d'une référence documentaire n'élargit jamais les permissions du fichier ; un fichier au rattachement inconnu est non classifié et inaccessible aux utilisateurs ordinaires. États cibles : import en cours, déposant autorisé selon la session d'import ; document actif, selon ses permissions ; suppression en cours, accès suspendu ; orphelin, accès restreint pour récupération ; archivé, selon la politique d'archivage ; supprimé, aucun. Pour la suppression, un mécanisme à étapes persistantes avec reprise après échec plutôt qu'une atomicité promise entre PostgreSQL et Storage. P0-B-23 couvre aussi déplacements, références partagées et remplacements.

**P0-B-24 « Purchase Document Integrity »**, P0 ou P1 selon l'audit, B1 ou B2 : permissions effectives de `achats_documents`, cohérence entre enregistrements et pièces, documents réglés, identification du déposant, imports incomplets, pièces orphelines, imports concurrents, modification des rattachements. Aucune modification sans coordination avec Inventaire et Comptabilité.

**Extension de P0-B-07** (lecture documentaire) : comparer la case de page `documents` et la lecture réelle côté serveur, en vérifiant que d'autres modules n'utilisent pas des documents sans l'écran Documents.

**Liens signés** : valables jusqu'à expiration, conforme au service (droits contrôlés à l'émission). Pour les futurs documents RH : durées courtes, émission après vérification des droits, pas de réutilisation d'anciens chemins pour de nouveaux contenus sensibles. Liens déjà émis et révocation : P0-B-07 et P0-B-20.

| Ticket | Sujet | Priorité |
| --- | --- | --- |
| P0-B-23 | Confidentialité et cycle de vie documentaire | P0 |
| P0-B-24 | Intégrité des documents d'achat | P0 ou P1 |
| P0-B-07 | Lecture et documents sensibles | Renforcée |
| P0-B-20 | Accès après désactivation et liens persistants | P0 |

Aucun de ces tickets dans P0-B-03.

### 5. D5, relevé de production

Recommandé, non autorisé par cette réponse. Périmètre complété : huit policies documentaires effectives ; autres policies du bucket (autorisations cumulées) ; `owner_id` ; version du service Storage ; documents dont le chemin sort de la maison ; pièces hors format ; fichiers sans référence ; références vers des fichiers absents ; plusieurs références vers un même fichier ; droits effectifs des fonctions auxiliaires (exposition RPC). Résultats agrégés autant que possible ; aucun contenu de fichier, nom de salarié, facture réelle, lien signé ni donnée confidentielle exporté. À Jérémy : autoriser explicitement le relevé, de préférence en regroupant les contrôles de parité de plusieurs migrations B1 en une seule intervention.

### 6. GO pour P0-B-03 « Samper Absence Privacy »

Le chef doit savoir qu'un cuisinier sera absent, pas forcément pourquoi. Trois niveaux d'information (maquettes fonctionnelles, données fictives) : équipe opérationnelle (absent, période, sans motif) ; responsable planning (absence validée, services et heures à couvrir, sans motif) ; administration RH habilitée (motif, justificatif éventuel). Rescue, AutoPilot et Zero Admin consommeront la disponibilité, pas les motifs.

### 7. Politique d'accès aux motifs

`user_peut_gerer('planning')` n'ouvre pas automatiquement les motifs : un responsable de cuisine peut modifier le planning sans administrer les RH.

| Profil | Période d'absence | Motif confidentiel |
| --- | --- | --- |
| Salarié concerné, actif | Oui | Oui, pour lui-même |
| Collègue | Selon visibilité opérationnelle | Non |
| Serveur responsable du planning | Oui | Non par défaut |
| Chef de cuisine gestionnaire | Oui | Non par défaut |
| Gouvernante | Oui, selon périmètre | Non par défaut |
| Réceptionniste | Selon permissions | Non par défaut |
| Patron | Oui | Oui, selon habilitation RH |
| Responsable administratif désigné | Oui | Oui, selon habilitation RH |
| Consultant | Selon mission et accès légitimes | Pas de nouvel accès transversal automatique |
| Ancien salarié désactivé | Politique P0-B-20 | Aucun nouvel accès opérationnel |
| Autre maison | Non | Non |

Examiner d'abord les permissions RH existantes ; si aucune ne distingue gestion des absences et lecture des motifs, introduire une permission ciblée dans le système existant (nom conceptuel `absences_motifs`, nom définitif selon les conventions du dépôt), sans système de rôles parallèle.

### 8. Architecture technique

| Critère | Colonnes et RPC | Table confidentielle séparée |
| --- | --- | --- |
| Complexité initiale | Plus faible | Plus importante |
| Réutilisation de `absences` | Forte | Partielle |
| Séparation | Logique | Structurelle |
| Anciens clients | Délicate | Délicate |
| Justificatifs futurs | Moins naturelle | Plus adaptée |
| Droits RH futurs | Possible | Plus naturelle |

Commencer par l'inventaire, retenir l'approche la plus sûre avec le moins de régressions ; pas de nouvelle table imposée, mais même niveau de confidentialité quelle que soit l'option.

**Privilèges PostgreSQL** : révoquer la lecture d'une colonne ne suffit pas si `authenticated` garde le SELECT de la table (l'accès à une colonne est permis par le privilège de colonne ou de table). Vérifier privilèges de table et de colonne, rôles hérités, PUBLIC, vues, fonctions SECURITY DEFINER, chemins privilégiés, et les droits d'écriture (le salarié saisit son propre motif quand le parcours le permet ; un collègue non habilité ne l'altère pas).

**Realtime, désormais obligatoire** : Realtime a ses propres mécanismes de diffusion et d'autorisation, et les DELETE ne suivent pas les mêmes contrôles RLS. Test avec une vraie connexion Realtime locale. Aucun motif pour un collègue non habilité par : REST, RPC non confidentielle, vue opérationnelle, Realtime INSERT, UPDATE, DELETE et anciennes valeurs, export planning, briefing, notifications, journaux et erreurs, données envoyées aux fonctions IA. Tester ce que le client reçoit, pas ce que l'écran affiche.

**Expand et Contract** : inventaire de tous les consommateurs ; Expand (accès opérationnel et accès confidentiel séparés) ; adaptation du front (planning, absences, briefing, exports, démo) ; Contract (retrait effectif des lectures excessives) ; validation (REST, RPC, Realtime, anciens clients, caches). Le todo du motif ne devient un vrai test qu'après le Contract appliqué et vérifié en local. Masquer le motif à l'écran alors que la requête le reçoit n'est pas un correctif de sécurité.

---

## Partie 2 : prompt officiel pour le Lead Software Engineer

**1. Validation P0-B-11.** Livraison locale acceptée dans le périmètre testé : séparation lecture et écriture, droits personnalisés réutilisés, trois policies métier et trois policies Storage corrigées, autres buckets préservés, parcours d'achat testés préservés, retour arrière local, manifeste ; 1536 unitaires, 141 tests de sécurité et infrastructure, 6 todo, 11 e2e. Aucune validation globale du cycle de vie documentaire. Aucune autorisation de production.

**2. Arbitrages D1 à D5.** D1 : règles des pièces acceptées provisoirement ; examiner l'interaction avec `achats_documents` ; créer P0-B-24 (coordination Inventaire et Comptabilité), en examinant le changement des permissions Storage quand l'enregistrement métier est supprimé ou modifié. D2 : remplacement au même chemin accepté, garantie à démontrer (chemin libre, occupé, référencé sans fichier, `storage_path` modifié avant, références multiples, copies, deux maisons accessibles) ; aucun déclencheur non supporté sur les objets internes du Storage. D3 : reconstitution après le snapshot validée ; attribution acceptée en gardant les contrôles d'exactitude ; distinguer reconstitution de référence et protections sandbox ; relevé de production immuable ; tests de mutation (rôle modifié, condition élargie, policy permissive en plus, ancienne policy réappliquée) au backlog de validation finale B1. D4 : créer P0-B-23 (P0, B1) : la disparition d'une référence n'élargit jamais la lecture d'un fichier ; orphelins, suppressions interrompues, remplacements, déplacements, références partagées ; cycle de vie persistant avec reprise plutôt qu'une atomicité non démontrée ; créer P0-B-24 ; lecture et case de page `documents` vers P0-B-07 ; liens persistants et comptes désactivés vers P0-B-07 et P0-B-20. D5 : relevé recommandé, soumis à l'accord écrit de Jérémy, aucun relevé dans ce lot ; préparer un relevé agrégé (incohérences, permissions, versions, orphelins, références multiples), sans contenu réel.

**3. GO architectural P0-B-03 « Samper Absence Privacy ».** Mission : supprimer l'accès excessif aux motifs confidentiels des absences sans casser planning, briefing ni demandes d'absence. Partir de `hi-p0b-11`. Ne pas fusionner `hi-p0b-02-planning-front`. Ne pas implémenter P0-B-20, P0-B-22, P0-B-23 ni P0-B-24.

**4. Inventaire obligatoire.** Structure exacte de `public.absences`, colonne motif et autres colonnes confidentielles ; policies SELECT, INSERT, UPDATE, DELETE ; privilèges effectifs de table et de colonne ; rôles hérités et PUBLIC ; RPC et SECURITY DEFINER ; vues ; publication Realtime et replica identity ; `useAbsences.js` ; tous les `select('*')` et lecteurs de la table ; écran Absences et congés ; Planning ; Tableau de bord ; QuiTravaille et CeQuiVousAttend ; Briefing ; exports ; notifications ; journaux et caches ; données envoyées aux fonctions IA ; démo et anciens chemins ; droits personnalisés ; droits patron, consultant, responsables planning, gouvernante, réception ; comptes désactivés. Identifier ce dont chaque consommateur a vraiment besoin.

**5. Politique métier.** Trois niveaux : équipe (opérationnel, sans motif), responsable planning (périodes, validation, couverture, sans motif par défaut), administration RH habilitée. Le salarié actif garde la lecture de ses motifs et ses opérations légitimes. Pas d'accès automatique aux motifs pour qui modifie le planning. Permission RH existante adéquate, sinon permission ciblée dans le système actuel. Pas d'élargissement du consultant. Pas de règle des horaires appliquée aux absences. Corrections administratives des historiques préservées. Anciens salariés : P0-B-20 et B3.

**6. Choix d'architecture.** A, privilèges de colonnes et RPC sécurisées ; B, table séparée avec sa RLS. Justifier selon sécurité effective, compatibilité front, Realtime, anciens clients, lecture et écriture, complexité de migration, données historiques, évolution de RH Core ; pas un choix fondé sur le moins de SQL.

**7. Migration Expand et Contract**, changements distincts et versionnés. Expand : accès opérationnel sans motif, accès confidentiel avec contrôle explicite des droits, données préservées, transition. Front : lecteurs adaptés, `select('*')` incompatibles éliminés, motifs plus envoyés aux composants qui n'en ont pas besoin, démo adaptée, demandes et corrections légitimes préservées, nouveaux messages dans les cinq glossaires. Contract : droits excessifs retirés, privilèges de table et de colonne, rôles hérités et PUBLIC, vues et RPC, chemins privilégiés contrôlés. `REVOKE SELECT(motif)` ne retire pas un SELECT de table ; la confidentialité n'est pas acquise tant que les anciennes permissions effectives subsistent.

**8. Realtime.** Si la table est publiée, tester les vrais événements de la pile locale : INSERT, UPDATE, DELETE, anciennes valeurs, abonnement sans filtre et ciblé, réabonnement après changement de droits, compte désactivé, autre maison. Aucun motif vers un client non habilité ; sinon modifier la publication ou introduire un canal opérationnel sûr, par des mécanismes officiellement supportés. Un filtre front n'est pas une autorisation serveur.

**9. Autres canaux.** Pas de motif inutile dans le planning, le briefing, les exports, les notifications, les erreurs, les journaux, la démo, les caches, les appels aux modèles IA. AutoPilot, Rescue et Zero Admin consommeront la disponibilité, pas les motifs.

**10. Matrice de tests minimale.** Salarié actif et sa propre absence ; collègue sans le motif ; patron habilité ; gestionnaire planning sans droit confidentiel ; chef de cuisine avec droit personnalisé ; retrait du droit ; gouvernante ; réceptionniste ; consultant rattaché et hors périmètre ; multisite ; compte désactivé avec ancienne session ; anonyme ; autre maison ; SELECT direct du motif ; SELECT global avec anciennes permissions ; RPC confidentielle sans autorisation ; vues et fonctions privilégiées ; création légitime ; modification légitime du motif ; modification non autorisée du motif d'un collègue ; correction administrative historique ; données existantes préservées ; Realtime et anciennes valeurs ; planning, briefing et exports sans motif ; démo ; échec réseau et repli ; application, reconstruction et retour arrière. Motifs synthétiques distinctifs pour repérer leur présence inattendue ; aucune donnée personnelle réelle.

**11. Anciens clients.** Identifier les anciens bundles qui appellent `select('*')` ; stratégie Expand, front, Contract ; ne pas supposer qu'attendre quelques jours suffit. Documenter les effets sur les anciennes versions (erreur de lecture, planning, absences disponibles, mise à jour nécessaire, comportement sûr en échec). Si une compatibilité fiable exige E3, E3 devient prérequis du Contract en production. Correction réalisable et vérifiable en local sans autoriser la production.

**12. Samper Schema Sync.** Migrations au manifeste, statut `non-appliquee`, snapshot immuable, modifications déclarées, définitions exactes des policies, fonctions, privilèges et publications vérifiées, protections Storage et réseau gardées ; l'attribution seule n'est pas une preuve de confidentialité.

**13. Batterie.** Référence `hi-p0b-11` : 1536 unitaires, 141 réussis et 6 todo, 11 e2e. Exécuter lint, test:unit, test:rls, test:e2e, build, db:synchroniser:plan, db:comparer-schema, db:reproductibilite, tests Realtime réels, tests de confidentialité, parcours Absences et Planning, retour arrière. Le todo du motif ne devient un vrai test qu'après suppression effective de l'accès ; les autres restent visibles.

**14. Contraintes.** Aucune lecture distante sans autorisation écrite applicable ; aucune écriture ni expérimentation en production ; aucun push, aucune fusion, aucun déploiement, aucune modification Vercel ; aucun service payant ; aucun effacement d'historique ; aucune donnée réelle ; aucun secret exposé ; aucun élargissement injustifié des droits ; aucun système de rôles parallèle ; aucun contournement des contrôles serveur ; aucune refonte globale RH ; aucun autre ticket B1 dans ce lot.

**15. Livrable.** `docs/human-intelligence/P0-B-03-LIVRAISON-<date>.md` : inventaire des consommateurs et accès ; matrice avant et après ; architecture retenue et justification ; migrations Expand et Contract ; modifications front ; permissions effectives vérifiées ; résultats REST, RPC et Realtime ; parcours métier préservés ; tests non exécutés ; anciens clients ; manifeste ; diff Git ; retour arrière et conséquences ; risques résiduels ; prérequis de production ; décisions de Jérémy ; GO ou NO-GO proposé pour P0-B-04.

GO architectural pour P0-B-03, exclusivement dans la sandbox locale et dans les limites de l'autorisation accordée par Jérémy.

---

## Partie 3 : feuille de route et décision finale

Distinguer désormais : corrections nécessaires avant déploiement, améliorations nécessaires avant RH Core, évolutions qui peuvent attendre B3. Chaque découverte ne doit pas devenir une refonte.

| Ticket | Sujet | État |
| --- | --- | --- |
| B1-E1 | Environnements locaux | Accepté localement |
| B1-E2 | Schema Sync | Accepté localement |
| P0-B-01 | Historiques RH | Accepté sous réserves |
| P0-B-02 | Affectations | Accepté sous réserves |
| P0-B-11 | Écriture documentaire | Accepté sous réserves |
| P0-B-03 | Confidentialité des absences | GO |
| P0-B-04 | Fonctions publiques | Prochain lot |
| P0-B-13 | pg_net | Solution fournisseur |
| P0-B-20 | Offboarding sécurisé | À traiter |
| P0-B-22 | Planning atomique | Bloquant B-02A |
| P0-B-23 | Confidentialité documentaire | Nouveau P0 |
| P0-B-24 | Intégrité des achats | Coordination nécessaire |
| P0-B-E3 | PWA et anciens bundles | Selon dépendances |
| P0-B2 | Permissions applicatives | Planifié |
| P0-B3 | Identité RH et architecture SaaS | Planifié |

Graphique de progression des tests de sécurité et d'infrastructure réussis : 20, 53, 58, 78, 90, 106, 123, 141 (de P0-A à P0-B-11), soit 121 de plus, et todo de la batterie B1 passés de 11 à 6 ; ces six todo ne représentent pas tous les risques du backlog.

| Action | Arbitrage |
| --- | --- |
| Accepter P0-B-11 localement | GO sous réserves |
| Conserver les nouvelles permissions d'écriture | GO |
| Conserver le nouvel ordre Storage | GO |
| Conserver le comparateur modifié | GO sous conditions |
| Déclarer les déplacements totalement impossibles | Preuves complémentaires nécessaires |
| Créer P0-B-23 | GO |
| Créer P0-B-24 | GO |
| Développer P0-B-03 | GO |
| Autoriser un relevé distant | Jérémy uniquement |
| Déployer P0-B-11 | NO-GO actuellement |
| Push, fusion et Vercel | Attente Jérémy |

Analyse fondée sur le rapport de livraison et des vérifications documentaires PostgreSQL et Supabase, sans inspection directe de la migration complète ni des commits, sans réexécution des tests. Risques supplémentaires : immuabilité des chemins Storage et permissions cumulées des documents d'achat (à vérifier), confidentialité des fichiers orphelins (déjà reproduite).

Consigne au Lead Software Engineer : poursuivre P0-B-03 en local, puis l'audit des fonctions publiques (P0-B-04) avant de consolider les derniers blocages de B1.
