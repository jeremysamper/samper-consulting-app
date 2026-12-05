<!-- Réponse du Product Architect (ChatGPT, conversation « Concevoir un module RH ») au dossier P0-B1-PLAN-2026-12-03.md, envoyé et relevé le 03.12.2026 par le Lead Software Engineer avec l'accord de Jérémy. Partie 1 : le handoff officiel, tel quel. Partie 2 : les précisions de la réponse que le handoff résume. Tirets longs remplacés par « : ». Aucune autorisation distante (production, Vercel, push, fusion, dépense) n'est accordée par ce texte : elle reste à Jérémy. -->

# Partie 1 : handoff officiel

# SAMPER HUMAN INTELLIGENCE
## PRODUCT ARCHITECT : ARBITRAGES P0-B1
Date : 03.12.2026

### Statut

GO architectural pour les travaux locaux B1-E1.

Aucune autorisation de production, push, fusion, déploiement, modification Vercel ou dépense n'est accordée à la place de Jérémy.

### ADR et décisions

D01 : V1 acceptée maintenant, V2 retenue ultérieurement. Examiner également les previews existantes, les déploiements manuels, précompilés et les promotions.

D02 : Relevé Vercel en lecture seule accepté. Ajouter comparaison des cibles sans divulgation des valeurs, inventaire des anciennes previews et des droits de déploiement.

D03 : Diffs A et B et Ignored Build Step acceptés sur le principe. Toute modification distante attend Jérémy.

D04 : dev vers localdb, dev:vite vers demo, dev:demo et preview isolées. Aucune commande dev:prod. Garde de cible obligatoire pour les invocations directes de Vite. Vérifier variables héritées, ancienne app, fichiers statiques, service workers, navigations, OAuth et configurePreviewServer.

D05 : Diffusion immédiate des consignes aux sessions ouvertes par un mécanisme autorisé.

D06 : Correction du skill samper-supabase-specialist acceptée. Rechercher les instructions obsolètes dans les autres règles du projet. Un SELECT invoquant une fonction à effets secondaires n'est pas automatiquement une lecture sûre.

D07 : Protection RESTRICT des historiques RH acceptée. Distinguer données historiques, configuration active, données transitoires et conversations. Vérifier pointage_postes, passation_lectures et pointage_codes_refus. Aucun changement des conversations sans politique validée. Désactivation et révocation des accès à privilégier.

D08 : Déclencheur d'intégrité des affectations accepté sous conditions. Tester les comptes désactivés, les anciens collaborateurs, les multisites, les imports, les changements concurrents et les droits du rôle de service. Comptage agrégé en production à autoriser par Jérémy.

D09 : Expand/contract accepté, SQL à corriger. Une révocation de SELECT sur une colonne ne retire pas un SELECT accordé au niveau de la table. Vérifier les droits effectifs et hérités. Distinguer gestionnaire de planning et accès aux motifs confidentiels. Protéger les anciens bundles, REST, RPC, Realtime et caches. Le TODO reste ouvert jusqu'à correction effective.

D10 : Séparation des permissions documents acceptée. Pas d'exception générale fondée uniquement sur achats/. L'autorisation doit dépendre des droits métier, du rattachement et de l'établissement. Coordonner avec Comptabilité. Vérifier INSERT, UPDATE, DELETE, remplacements et déplacements de fichiers.

D11 : L2 accepté immédiatement. Préparer une demande au support Supabase concernant L0. L1 reporté et non autorisé en production. Ne pas ajouter de déclencheur non supprimable par postgres sur un objet d'extension géré sans solution officielle examinée. Les deux TODO restent visibles.

D12 : Comptage agrégé des comptes consultant recommandé, sur autorisation de Jérémy. Reclasser en B1 toute exposition transversale critique démontrée.

D13 : Actualiser la référence locale. Privilégier snapshot initial + migrations postérieures inspectées + manifeste de synchronisation. Ne pas rejouer les rollbacks ou les migrations de données réelles. Nouvel export seulement si nécessaire et autorisé.

D14 : Ordre révisé ci-dessous.

### Lot immédiat B1-E1

Implémenter uniquement les protections locales et préparer les diffs distants sans les appliquer.

1. Garde de cible Vite.
2. Commandes dev sécurisées.
3. Démo et preview locales réellement isolées.
4. Tests des configurations absentes, héritées, distantes et incohérentes.
5. Tests des invocations directes de Vite.
6. Tests des protections sur les fichiers statiques et anciennes routes.
7. Préparation des diffs Vercel.
8. Mise à jour de la documentation.
9. Proposition de verrouillage de la sandbox contre les resets concurrents.
10. Préparation d'une évolution future vers plusieurs sessions isolées, sans construire plusieurs piles complètes maintenant.

Les ports ne doivent pas devenir une limitation architecturale définitive.

### Ordre des lots suivants

B1-E2 : synchronisation de la référence.
P0-B-01 : conservation des historiques.
P0-B-02 : intégrité des affectations.
P0-B-11 : permissions documents.
P0-B-03 : confidentialité des absences.
P0-B-04 : fonctions anonymes.
P0-B-13 : tests de garde et solution fournisseur, sans L1.
Revue finale B1.

### Contraintes

- Aucun essai en production, même annulé.
- Aucune écriture en production.
- Aucun push, aucune fusion, aucun déploiement sans Jérémy.
- Aucune modification distante Vercel.
- Aucun nouveau service payant.
- Aucun secret exposé.
- Aucune donnée personnelle réelle dans la sandbox.
- Aucun contournement des permissions.
- Aucune révocation massive.
- Aucun effacement d'historique RH.
- Aucun changement difficilement réversible sur les objets d'extension gérés.

### Tests

Préserver lint, unitaires, RLS, Storage, E2E, reproductibilité et build.

Chaque TODO doit correspondre à un défaut documenté. Aucun TODO ne peut être considéré comme résolu sur la seule base d'une modification d'interface.

Vérifier les droits effectifs, les écritures réellement réalisées en base et les comportements légitimes après correction.

### Livrable

Créer :

docs/human-intelligence/P0-B1-E1-LIVRAISON-2026-XX-XX.md

Inclure les modifications exactes, tests, diffs, dépendances, risques résiduels, décisions en attente de Jérémy et recommandations pour B1-E2.

Ne pas élargir le périmètre à un nouveau chantier d'infrastructure.

Préparer les correctifs RH suivants en parallèle uniquement sous forme de spécifications et de tests locaux, sans implémentation métier hors du lot validé.

# Partie 2 : précisions de la réponse

## Délégation

Le Product Architect arbitre les choix fonctionnels et architecturaux ; aucune autorisation de modification de production, de configuration Vercel, de push, de fusion ou de dépense ne peut être donnée à la place de Jérémy. Son analyse repose sur le dossier transmis et sur les documentations PostgreSQL, Supabase et Vercel ; il n'a inspecté ni le dépôt, ni les tests, ni les réglages Vercel, ni les migrations.

## Tableau des 14 décisions

| N° | Sujet | Décision du Product Architect | Jérémy |
| --- | --- | --- | --- |
| 01 | Previews Vercel | V1 maintenant, V2 ultérieurement | Autoriser |
| 02 | Relevé Vercel | Validé en lecture seule | Fournir le relevé |
| 03 | Ignored Build Step | Validé avec protections complémentaires | Appliquer ou autoriser |
| 04 | Commandes dev | Validé avec modifications | Confirmer le changement global |
| 05 | Sessions ouvertes | Diffusion immédiate | Transmettre ou déléguer |
| 06 | Skill Supabase | Correction validée | Autoriser la mise à jour |
| 07 | Conservation des historiques | Validé avec modifications | Valider la politique de conservation |
| 08 | Comptage des horaires | Recommandé en lecture seule | Autoriser le relevé |
| 09 | Confidentialité des absences | Proposition SQL à corriger | Autoriser le futur déploiement |
| 10 | Documents et achats | Séparation des permissions | Valider avec Comptabilité |
| 11 | pg_net | L2 maintenant, support pour L0, L1 reporté | Autoriser la demande au support |
| 12 | Comptes consultant | Relevé agrégé recommandé | Autoriser |
| 13 | Actualisation du schéma | Validé avec changement de méthode | Autoriser l'export éventuel |
| 14 | Ordre d'implémentation | Modifié | Autoriser les lots |

## D01 : politique cible des déploiements

| Type de déploiement | Politique cible |
| --- | --- |
| Production officielle | Autorisée |
| Nouvelle preview métier | Interdite sans staging |
| Ancienne preview métier | Inventorier et proposer sa désactivation |
| Preview de démonstration | Autorisée après isolation vérifiée |
| Déploiement manuel CLI | Soumis aux mêmes protections |
| Promotion d'une ancienne preview | Interdite sans validation explicite |
| Build précompilé | À couvrir dans la politique de déploiement |

Préserver la possibilité de revenir au dernier déploiement de production sain en cas d'incident.

## D02 : relevé Vercel

Relever seulement les cases Production, Preview et Development ne dit pas si une variable vise la base de production : obtenir une comparaison des cibles sans révéler les valeurs. Ajouter l'inventaire des anciennes previews encore accessibles et la liste des personnes ou services autorisés à déclencher un déploiement.

## D03 : trois barrières

Tableau de bord Vercel (politique globale de construction), `vercel.json` (politique versionnée), garde de build (refus explicite des cibles interdites). La garde de build doit aussi vérifier que les variables obligatoires correspondent à la cible autorisée, pas seulement que `VERCEL_ENV` vaut `production`. Ces barrières réduisent les erreurs de configuration ; elles ne protègent pas contre une personne qui a des droits de déploiement étendus.

## D04 : commandes dev et sessions parallèles

| Commande | Cible |
| --- | --- |
| `npm run dev` | Supabase local |
| `npm run dev:vite` | Démo isolée |
| `npm run dev:demo` | Démo isolée |
| `npm run dev:localdb` | Supabase local |
| `npm run preview` | Build de démonstration isolé |
| Invocation directe de Vite sans cible autorisée | Refus |
| `dev:prod` | Interdit |

La garde dans `vite.config.js` est validée (elle couvre les six entrées de lancement qui contournent `package.json`). L'esquisse `gardeCible` ne couvre pas encore assez :
- les variables Supabase héritées du terminal ou d'un fichier `.env` ;
- les fichiers statiques de l'ancienne application ;
- le mode `vite preview` (`configureServer` ne suffit pas pour les en-têtes du serveur d'aperçu : `configurePreviewServer`) ;
- les navigations externes, OAuth, ressources statiques et service workers ;
- les builds qui réutilisent des fichiers générés auparavant.

Le mode demo doit être isolé sur toutes les routes accessibles, pas seulement `/demo.html`.

Le port strict 5175 est une limite de la configuration actuelle, pas un objectif. Cible progressive (« Samper Multi-Session Sandbox ») : ports configurables, namespaces Docker indépendants, profils de données par chantier, verrou qui empêche une session de réinitialiser la base d'une autre. Pas plusieurs piles Supabase complètes aujourd'hui. Pour B1-E1 : une seule session écrit dans la base locale, les autres utilisent la démo ; un mécanisme simple de réservation ou de verrouillage suffit d'abord.

## D05 : message aux sessions ouvertes

Message de la section 6.3 du plan accepté, avec un ajout : `npm run preview`, les anciennes configurations de lancement et les anciens worktrees restent potentiellement dangereux jusqu'à l'arrivée des protections. Transmis par le Lead Software Engineer seulement si Jérémy l'a autorisé à utiliser un mécanisme entre sessions ; sinon par Jérémy.

## D06 : instructions obsolètes

Rechercher les anciennes instructions sur les essais en production dans les autres skills, règles, prompts et documents du projet. Une requête n'est pas sûre du seul fait qu'elle commence par SELECT : une fonction appelée peut avoir des effets. Les audits privilégient les catalogues, les requêtes connues et les accès réellement limités à la lecture.

## D07 : classement conservatoire des clés vers `profiles`

| Table | Décision architecturale immédiate |
| --- | --- |
| shifts | RESTRICT |
| absences | RESTRICT |
| contrats_travail | RESTRICT |
| salaires_estimes | RESTRICT |
| points_mouvements | RESTRICT provisoire |
| points_commandes | RESTRICT provisoire |
| pointage_codes_refus | Conservation selon finalité de sécurité, à préciser |
| pointage_postes | Vérifier s'il s'agit d'une configuration actuelle ou d'un historique |
| permissions_utilisateurs | CASCADE acceptable |
| planning_masques | CASCADE acceptable |
| planning_groupe_membres | CASCADE acceptable pour les rattachements courants |
| profile_contacts | CASCADE acceptable |
| pointage_codes | Révocation ou suppression dès désactivation |
| passation_lectures | Vérifier la nécessité de conserver les preuves de lecture |
| caisse_prets_avis | CASCADE acceptable si données uniquement transitoires |
| private_messages.sender_id, private_messages.recipient_id | Aucun changement avant politique de conservation |
| appels.appelant_id, appels.appele_id | Aucun changement avant politique de conservation |

Arbitrages conservatoires, pas une conservation indéfinie. Modèle cible du départ : collaborateur actif, départ enregistré (date, établissement, motif administratif autorisé), accès révoqués (sessions, codes de borne, permissions, notifications), historique conservé (heures, contrats, soldes), archivage puis purge contrôlée selon la finalité et la durée applicable. Le correctif B1 doit aussi vérifier qu'un collaborateur désactivé ne peut plus utiliser la borne, les RPC, le stockage ou une session encore valide. Jérémy confirme la politique de conservation avec sa fiduciaire ou un juriste ; aucune durée unique inventée pour les 19 relations.

## D08 : cas à tester pour le déclencheur des affectations

| Cas | Comportement attendu |
| --- | --- |
| Création pour un salarié de la maison | Autorisée |
| Création pour un salarié d'une autre maison | Refusée |
| Réattribution à un salarié d'une autre maison | Refusée |
| Correction historique d'un ancien salarié | Autorisée selon les droits |
| Nouvelle affectation à un compte désactivé | Refusée selon la politique métier |
| Collaborateur multisite | Autorisée pour ses établissements habilités |
| Changement d'établissement simultané | Intégrité vérifiée |
| Deux affectations incompatibles en concurrence | Comportement déterministe |
| Import ou génération depuis un modèle | Même validation côté serveur |

Références SQL qualifiées, `search_path` maîtrisé, aucune nouvelle RPC inutilement exposée. Le contrôle des chevauchements est un ticket distinct. Comptage agrégé, sans export nominatif.

## D09 : absences

Un droit SELECT accordé sur toute la table reste effectif après la révocation du SELECT d'une colonne : retirer le droit de table quand le front est prêt, puis redonner les seules colonnes utiles, après examen des droits de table, de colonne et des rôles hérités. Le droit « gérer le planning » ne donne pas à lui seul l'accès aux motifs de toute la brigade.

| Information | Équipe | Responsable planning | Direction RH |
| --- | --- | --- | --- |
| Salarié indisponible | Si nécessaire | Oui | Oui |
| Période d'indisponibilité | Si nécessaire | Oui | Oui |
| Impact sur la couverture du service | Oui | Oui | Oui |
| Motif administratif | Non | Selon habilitation | Oui |
| Justificatif confidentiel | Non | Non par défaut | Selon habilitation |
| Données médicales | Non | Non | Strictement limitées |

Étapes : expand (accès opérationnel et accès distinct aux motifs), migration du front (lecteurs, tableau de bord, briefing, démo), vérification (REST, RPC, Realtime, rôles hérités, caches, anciens bundles), contract (retrait effectif, vérifié en base). La bascule du service worker n'est pas la seule garantie : prévoir pour les anciennes sessions une mise à jour obligatoire si nécessaire, un message et un repli sûr.

## D10 : matrice cible des documents

| Type de document | Lecture | Modification | Suppression |
| --- | --- | --- | --- |
| Document général d'équipe | Selon visibilité | Gestionnaire habilité | Gestionnaire habilité |
| Contrat de travail | Salarié concerné et RH habilités | RH habilités | Selon conservation |
| Justificatif d'absence | Accès restreint | Déposant selon statut ou RH | Selon conservation |
| Facture fournisseur | Achats, Comptabilité | Gestionnaire habilité | Selon statut comptable |
| SOP publiée | Équipe concernée | Responsable habilité | Archivage privilégié |
| Candidature | Recruteurs habilités | Recruteurs habilités | Selon rétention |

Modèle cible ; B1 se limite aux documents existants et aux pièces d'achat. Le chemin de stockage n'est jamais à lui seul une preuve d'autorisation.

## D11 : pg_net

| Option | Décision |
| --- | --- |
| L0 Correction des permissions avec Supabase | À privilégier |
| L1 Déclencheur sur la file de production | Reporté |
| L2 Surveillance du périmètre et tests de garde | Validé immédiatement |
| L3 Révocation du schéma | Non retenue sans solution fournisseur |

Remplacer le corps de la fonction par une version permissive est un contournement, pas un retour à l'état initial. Préparer une demande au support Supabase (droits effectifs, protection du contenu de la file, restriction des destinations supportée). Risque latent accepté temporairement, documenté et surveillé, à confirmer par Jérémy.

## D12 : comptes consultant

| Situation | Décision |
| --- | --- |
| Un seul consultant actif | Documenter les droits, sécuriser le compte et préparer B3 |
| Plusieurs consultants actifs | Reclasser en B1 si leurs accès sont injustifiés |
| Compte consultant désactivé encore capable d'agir | Correction immédiate |
| Compte de service assimilé à un consultant | Auditer séparément |
| Nouveau client SaaS indépendant | Aucun accès transversal non justifié |

## D13 : « Samper Schema Sync »

Snapshot initial (02.12.2026), migrations postérieures inspectées (manifeste, ordre, empreintes), reconstruction reproductible hors production, comparaison périodique avec la production par relevé autorisé. Le manifeste garde : date du snapshot, commit associé, migrations postérieures, empreintes des fichiers, versions d'extensions, exclusions locales, date de dernière comparaison, écarts inexpliqués (qui bloquent les tests concernés). Ne jamais rejouer tout l'historique, ni les `.rollback.sql`, ni une migration de données réelles sans inspection. Pour les cinq migrations manquantes : analyser d'abord leur application locale contrôlée ; sinon nouveau snapshot nettoyé, après accord de Jérémy.

## D14 : ordre révisé

| Ordre | Lot | Sujet | Dépendance |
| --- | --- | --- | --- |
| 1 | B1-E1 | Protections locales, dev et preview | Travail local |
| 2 | B1-E2 | Synchronisation du schéma | Lecture et inspection des migrations |
| 3 | P0-B-01 | Conservation des historiques | Tests locaux |
| 4 | P0-B-02 | Intégrité des affectations RH | Tests locaux |
| 5 | P0-B-11 | Permissions documents | Coordination Comptabilité |
| 6 | P0-B-03 | Confidentialité des absences | Expand/contract |
| 7 | P0-B-04 | Audit des fonctions anonymes | Référence actualisée |
| 8 | P0-B-13 | Analyse fournisseur et tests de garde | Pas de migration L1 |
| 9 | Revue B1 | Validation globale et non-régression | Product Architect |
| 10 | Déploiements | Intégration autorisée des correctifs | Jérémy |

Une branche et des commits clairement identifiés par lot, pour approuver ou déployer chaque lot séparément.

## Suite produit

Deux flux parallèles : Engineering (Claude Code : sécurité, corrections RH, isolation, permissions, tests) et Product Design (Product Architect : spécifications des moteurs RH, recrutement, ergonomie, automatisation, règles métier). Prochain objectif métier : RH Core + Zero Admin. Talent Hunter reste stratégique, mais ne se construit pas sur un modèle d'identité ou de permissions que B3 remplacera.

## État des autorisations

| Action | Statut architectural |
| --- | --- |
| Clôture P0-A et P0-A.1 locaux | GO |
| Développement local B1-E1 | GO recommandé |
| Préparation des diffs Vercel | GO |
| Reproduction locale des anomalies | GO |
| Conception fonctionnelle RH | GO |
| Modification Vercel | Attente Jérémy |
| Push ou fusion | Attente Jérémy |
| Migration en production | Attente Jérémy |
| L1 sur pg_net | Non retenu actuellement |
| Révocation du rôle cli_login_postgres | NO-GO |
| Nouveau service payant | NO-GO |
