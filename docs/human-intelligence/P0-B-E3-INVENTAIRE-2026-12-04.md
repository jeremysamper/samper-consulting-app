# P0-B-E3-01 : inventaire des versions, caches, stockages et files (04.12.2026)

Lot local P0-B-E3, branche `hi-p0b-e3`. Niveau de preuve par ligne :
- S : lecture statique du source au commit cde0eaa6 ;
- C : test de contrat ;
- X : exécution effective sur un vrai build `localpwa` et son service worker.

Une ligne en S n'est pas démontrée. Les colonnes C et X se remplissent au fil du lot ; l'état final est dans la livraison.

## 1. Service worker et versions

| Objet | Définition | Preuve |
| --- | --- | --- |
| Générateur | `vite-plugin-pwa`, `generateSW`, `registerType: 'prompt'`, `manifest: false`, `importScripts: ['/push-sw.js']` (`vite.config.js`) | S |
| Précache | `globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2,ttf}']`, révision par empreinte de contenu, `cleanupOutdatedCaches: true` | S |
| Navigation | `navigateFallback: '/vite-index.html'`, liste refusée : `/api/`, `/reserver`, `/table`, `/commande`, `/carte`, `/chambre`, `/confidentialite`, `/demo` | S |
| Enregistrement | `src/pwa/registerPwa.js` : `registerSW({ immediate: true })` ; `onNeedRefresh` arme `UpdatePrompt.jsx` ; `updateSW(true)` au seul geste ; `registration.update()` toutes les heures | S |
| Activation | Pas de `skipWaiting` automatique ni de `clients.claim` écrit par l'app : le nouveau service worker attend le geste, ou la fermeture de tous les onglets | S |
| Morceau perdu | `installPreloadErrorRecovery()` (`main.jsx`) : un rechargement par release, marqueur `sc_chunk_reload_at` ; `sc_wedge_reload_at` pour le blocage au démarrage | S |
| Version du build | Aucune version, aucun protocole, aucune capacité déclarée par le client ; aucune lecture de compatibilité côté serveur | S |
| Ancienne app | `components/` n'enregistre aucun service worker (aucune occurrence de `serviceWorker`) ; même origine que la nouvelle en production, donc même `localStorage` | S |

## 2. Cache Storage

Caches d'exécution, lectures GET seulement. Motifs `https://*.supabase.co/rest/v1/...` : ils ne visent jamais une pile locale, d'où la variante locale prévue en `localpwa` (plan, section 3). Auth n'est jamais en cache.

| Cache | Contenu | Durée | Sensibilité | Changement de maison | Déconnexion | Preuve |
| --- | --- | --- | --- | --- | --- | --- |
| `sb-boot` | profiles, etablissements, permissions, user_settings | 7 j, 60 entrées | Profil et droits de la personne | gardé | purgé | S |
| `sb-shifts` | horaires lus | 7 j | Horaires de l'équipe | purgé | purgé | S |
| `sb-recettes` | recettes, plats, cartes, liaisons | 30 j | Faible | purgé | purgé | S |
| `sb-inventaires` | inventaires | 30 j | Commerciale | purgé | purgé | S |
| `sb-haccp` | zones, créneaux, contrôles, relevés | 7 j | Registre d'hygiène | purgé | purgé | S |
| `sb-groupes` | événements, menus, produits | 7 j | Clients des groupes | purgé | purgé | S |
| `supabase-cache` | reste du REST | 5 min, 50 entrées | Toute lecture, motifs d'absence compris pendant 5 min | purgé | purgé | S |
| `sb-photos` | photos publiques des recettes | 30 j, CacheFirst | Faible | purgé | purgé | S |
| `google-fonts-cache` | polices | 1 an | Aucune | gardé | gardé | S |
| Précache workbox | build | jusqu'à la version suivante | Aucune donnée | gardé | gardé | S |

Purge : `offlineCaches.js`, appelée par `App.jsx`.
- Au changement de maison : `purgeEtabDataCaches()`, avant la bascule si le réseau est là, après sinon.
- À la déconnexion : `purgeAllDataCaches()`.
- Les deux oublient aussi `sc_lectures_hors_ligne` (traces des lectures hors ligne).
- IndexedDB n'est jamais purgé : c'est voulu, pour que les écritures en attente survivent.

À démontrer en X :
- l'ordre de la purge et de la déconnexion ;
- aucune réponse en cache servie au compte suivant ;
- le contenu de `supabase-cache` après une lecture d'absences.

## 3. IndexedDB

Une base `samper-offline`, version 7, ouverte par `offlineDb.js` seul. Une ouverture bloquée est abandonnée après 4 s. Aucune suppression globale dans `src/`.

| File | Clé | Identité portée | Filtre de rejeu sur la session | Refus métier | Preuve |
| --- | --- | --- | --- | --- | --- |
| `punch-queue` (pointage) | clientUuid | `userId`, `etablissementId`, `eventAt` | **aucun** | Borne exigée : retrait avec avis daté ; autre refus : 10 essais, puis retrait sans avis (`console.error`) | S |
| `inventaire-queue` | inventaire et ligne | `userId` facultatif | `!userId \|\| userId === session` (tolère l'absence) | 10 essais, puis retrait sans avis | S |
| `haccp-releve-queue` | id du relevé | `userId` exigé | strict | Avis persistant (`duration: 0`), puis retrait | S |
| `etages-queue` | clé du geste | `userId` exigé | strict | Avis, puis retrait | S |
| `caisse-queue` | clientUuid | `userId`, poste, ticket | strict | Gardée en état `refuse` avec le motif, avis : jamais abandonnée | S |

## 4. Files hors d'IndexedDB

| File | Stockage | Contenu | Durée | Preuve |
| --- | --- | --- | --- | --- |
| Borne de pointage | `localStorage` `sc_borne_file` | Codes personnels **en clair** et heure du geste, rejoués par `pointer_borne` | 24 h, puis oubli silencieux à la lecture (`normaliserFile`) | S |
| Jeton de la borne | `localStorage` `sc_borne_pointage` | Jeton de 256 bits, nom de la borne et de la maison | Jusqu'à la révocation | S |

## 5. Constats

Constats en S, à démontrer en C ou en X. Le pointage et la Caisse sont en lecture et tests seulement : aucun diff ici, seulement des propositions arbitrées.

| N° | Constat | Section du prompt | Suite |
| --- | --- | --- | --- |
| I-1 | **Corrigé le 04.12.2026 (constat faux tel qu'écrit d'abord).** `punchSync` filtre la file sur la personne de la session (`!item.userId || item.userId === sessionUserId`, depuis 2cbe2639) ; les trois appelants (`TableauDeBord.jsx`, `Planning.jsx`, `pointageDuJour.js`) passent la personne connectée. Démontré en X sur le vrai build V1 (`e2e/pwa/file-pointage.pwa.mjs`, test 1) : l'arrivée de A reste en file sous la session de B, qui pourrait pointer pour elle, n'arrive pas au serveur, survit à la déconnexion et part sous A à sa session suivante. Restent : un élément sans personne serait rejoué sous toute session (aucun appelant n'en crée) ; l'élément d'un autre compte attend sans limite, relancé toutes les 60 s, et compte dans le nombre de pointages en attente affiché | 13, 14 | Constat au rapport, aucune proposition de diff |
| I-2 | **Précisé le 04.12.2026.** Un rejeu que le serveur n'applique pas (horaire disparu, hors fenêtre, compte désactivé ou retiré de la maison) reste au journal `pointages_offline` avec `applied` faux, pour une régularisation par la direction (20261203_comptes_desactives) ; l'appareil retire l'élément sans rien dire à la personne, et aucun écran ne montre ces gestes. Démontré en X (`file-pointage.pwa.mjs`, tests 2 et 3 : horaire disparu, compte désactivé pendant l'attente, jeton encore valide). Une erreur levée par la fonction (hors borne) compte dix essais puis retire l'élément, sans avis, et sans trace si l'appel n'a pas atteint le journal | 13 (« preuve du geste préservée pour régularisation ») | Proposition : avis à la personne sur `not_applied` et liste des gestes non appliqués pour la direction. Pointage en lecture et tests seulement : arbitrage |
| I-3 | Borne : un refus autre qu'« attente » ou « révoquée » retire le geste ; une borne révoquée efface toute sa file (`oublierBorne`) ; un geste de plus de 24 h est oublié sans trace | 13 | Même proposition. Point d'arrêt |
| I-4 | Borne : codes personnels gardés en clair dans `localStorage` jusqu'à 24 h | 14 | Constat de confidentialité au rapport. La base n'a que les empreintes, le rejeu exige le code |
| I-5 | `inventaire-queue` rejoue un élément sans `userId` sous n'importe quelle session | 13, 14 | Constat. Inventaire en lecture seule |
| I-6 | `Roles.jsx` écrit la liste des comptes (prénom, nom, email, rôle) dans `localStorage` `sc_utilisateurs`, jamais retirée à la déconnexion (seulement au changement de `sc_data_version` ou à la remise à zéro manuelle). Écran réservé au consultant | 14 | Proposition : ne plus écrire cette copie quand le pont Supabase est là, ou la retirer à la déconnexion |
| I-7 | Aucune version ni capacité côté client : un service worker V0 resté en attente sert V0 tant que l'onglet n'a pas accepté la mise à jour, sans limite de durée | 9, 10, 15 | E3-03 et E3-05 |

## 6. localStorage et sessionStorage

36 fichiers de `src/` touchent au stockage du navigateur. Les clés passent surtout par `src/utils/storage.js`.

| Famille | Clés | Lien au compte | Déconnexion | Sensibilité |
| --- | --- | --- | --- | --- |
| Session Supabase | `samper-auth` (jetons) ; `sc_session_only` (sessionStorage, session de l'onglet) | Oui | Retirée par `signOut` | Haute |
| Profil et droits | `sc_profile_snapshot` (retiré à la déconnexion), `sc_permissions_perso` (lié à `userId`, relu seulement pour le même compte), `sc_vue_role` | Oui | En partie | Moyenne |
| Copies historiques | `sc_planning`, `sc_utilisateurs`, `sc_permissions`, `sc_recettes`, `sc_cartes`, `sc_inventaires`, `sc_pertes`, `sc_etablissements`, `sc_haccp_*`, `sc_fiches_salle` ; écrites seulement sans pont Supabase, sauf `sc_utilisateurs` et `sc_cartes` | Non | Gardées | Variable (I-6) |
| Brouillons | `sc_recipe_draft_*`, `sc_devis_brouillon:<maison>:<devis>` | Non | Gardés | Commerciale |
| Traduction | `sc_i18n_*`, `sc_i18n_sync_*` | Non | Gardés | Textes de l'interface et données traduites |
| Appareil | `sc_caisse_poste`, `sc_caisse_terminal_*`, `sc_caisse_test`, `sc_kds_poste`, `sc_commande_appareil`, `sc_borne_*`, préférences `sc_pref_*`, `sc_theme`, `sc_lang`, `sc_shell`, `sc_menu_*`, `sc_nav_*`, `sc_tdb_disposition` | Non | Gardés | Faible, sauf la borne |
| Navigation | `sc_page`, `sc_current_etab`, onglets et ouvertures `sc_*_ouvrir`, `sc_*_tab` | Non | Gardés | Faible |
| Pages publiques | `sc_commande_panier:<adresse>` (sessionStorage) | Non | Sans objet | Faible |

## 7. Écritures directes sur `shifts`

`legacySupabase.js` : insertion simple, insertion multiple, modification par id, `deleteShift(id)` et `deleteShifts(ids)` (`delete().in('id', liste)`).

| Génération | Appelants du DELETE direct |
| --- | --- |
| V0 (1603b15e) | `ecrituresDuplication.js` (Remplacer, puis insertion), `Planning.jsx` (suppression groupée, et `idsToRemove` d'une écriture groupée), `useEcrituresHoraires.js` (suppression unitaire) |
| V1 (8070a382) | `Planning.jsx:931` (`doBulkDelete`, suppression groupée choisie), `useEcrituresHoraires.js:239` (suppression unitaire). La duplication et la saisie groupée passent par `planning_appliquer` |

Une garde serveur sur le DELETE direct doit laisser passer ces deux appelants de V1, ou les faire passer par une RPC dans V2 (plan, section 7).

## 8. Reste à inventorier en C et en X

- Realtime : canaux ouverts à la déconnexion et au changement de maison.
- Pages publiques servies par le service worker hors de la liste refusée.
- PAD et KDS : états gardés pendant une commande.
- Étages : affectations gardées sur l'appareil.
- Le contenu effectif de chaque cache après un parcours réel en `localpwa`.
