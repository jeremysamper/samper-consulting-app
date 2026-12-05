# P0-A.1-04 : protections de l'environnement (03.12.2026)

Ce document sépare ce qui est appliqué, parce que limité à `devenv/` et au mode `localdb`, de ce qui touche une configuration partagée, le code métier ou Vercel. Ces derniers points sont présentés en diff avec leurs conséquences et **ne sont pas appliqués** : ils attendent l'accord de Jérémy.

Tous les essais visent des destinations factices : domaine réservé `.invalid` (RFC 6761), adresses de documentation `192.0.2.0/24` (RFC 5737), écouteur local sur `127.0.0.1:54398`. Aucune adresse de production n'a servi de cible.

## Tableau de bord

| Surface | État | Preuve |
| --- | --- | --- |
| `pg_net` de la base locale | **Appliqué** : liste blanche fermée, seul le simulacre `http://host.docker.internal:54399/` passe | `devenv/tests/reseau.test.mjs`, 12 destinations factices refusées en `http_post` et `http_get`, file vide |
| Mode `localdb` (Vite) | **Appliqué** : adresses de production de `src/` réécrites vers la machine, politique de contenu fermée, navigations externes bloquées | `reseau.test.mjs` (12 fichiers réécrits) et parcours e2e « garde localdb » |
| Scripts Node de `devenv/` | **Appliqué** (P0-A) : tout `fetch` hors de la machine est bloqué et consigné | `reseau.test.mjs` |
| Previews Vercel | **Proposé** : `git.deploymentEnabled` et garde de build | `devenv/tests/preview.test.mjs` (simulation locale, 4 tests) |
| `npm run dev`, `dev:vite`, `preview` | **Proposé** : la base locale par défaut, la production sur demande explicite | aucun test tant que non appliqué |
| Replis vers la production dans `src/` | **Proposé** : plus de repli en développement, une seule source d'adresse | aucun test tant que non appliqué |
| Navigations OAuth locales | **Appliqué en localdb** ; code de l'app **proposé** | parcours e2e « garde localdb » |
| Sortie réseau des conteneurs | **Constat** : ouverte ; protection au niveau Docker **proposée**, non appliquée | essai ci-dessous |

## 1. Previews Vercel

### Le risque
Toute branche poussée produit une preview. Elle se construit avec les variables Preview du projet Vercel, ou, si elles manquent, avec le repli de `src/services/supabase.js` : dans les deux cas, d'après ce qu'on sait, la base de production. La politique de contenu de `vercel.json` n'autorise d'ailleurs que la base de production. Une preview d'une branche du chantier serait donc une copie publique de l'app branchée sur les vraies données.

### Ordre corrigé des opérations
Le rapport P0-A (section 13, point 2) prévoyait de « vérifier la preview avant le premier push ». C'est impossible : une preview n'existe qu'après le push. L'ordre devient :
1. **Jérémy, en lecture seule, dans le tableau de bord Vercel** (sc-app, Settings) : relever les variables `VITE_SUPABASE_URL` et `VITE_SUPABASE_ANON_KEY` par portée (Production, Preview, Development), et l'éventuel « Ignored Build Step » (Settings, Git). Rien n'est modifié.
2. Accord sur les diffs A et B ci-dessous, puis commit de ces diffs **dans la branche du chantier elle-même**, avant son premier push : Vercel lit `vercel.json` dans le commit poussé.
3. Simulation locale : `node --test devenv/tests/preview.test.mjs` (fait le 03.12.2026, 4 tests verts).
4. Seulement ensuite, un premier push, sur une branche jetable du même motif (par exemple `hi-essai-preview`) qui ne porte que ces diffs. Résultat attendu dans Vercel : aucun déploiement (diff A), ou un build en échec (diff B), jamais une preview prête. Puis seulement la vraie branche.

### Diff A (recommandé) : pas de déploiement pour les branches du chantier
```diff
 {
   "buildCommand": "npm run build",
   "outputDirectory": "dist-vite",
   "cleanUrls": true,
+  "git": {
+    "deploymentEnabled": { "hi-*": false, "feat/hi-*": false, "hi/**": false }
+  },
   "headers": [
```
- Vercel accepte des motifs minimatch dans `git.deploymentEnabled` ; `*` ne traverse pas `/`, d'où les trois motifs ([changelog Vercel](https://vercel.com/changelog/granular-branch-matching-for-git-configuration-in-vercel-json)). Le test vérifie avec minimatch que `hi-p0a1-sandbox`, `feat/hi-p0a-environnement-local` et `hi/essai/plus` sont exclus, et que `main`, `feat/carte-qr-interactive`, `feat/hiver` ne le sont pas.
- Conséquences : aucune preview pour le chantier (la vérification se fait sur la base locale) ; aucun effet sur `main` ni sur les autres branches ; le fichier est partagé, la règle arrive dans `main` à la fusion du chantier, sans effet sur la production. Une source communautaire affirme que lister des branches désactive les autres : le changelog et le guide des coûts disent le contraire. D'où l'essai de l'étape 4 sur une branche jetable.

### Diff B (seconde barrière) : un build de preview du chantier échoue
```diff
-  "buildCommand": "npm run build",
+  "buildCommand": "node scripts/garde-preview.mjs && npm run build",
```
- `scripts/garde-preview.mjs` est écrit et testé, mais branché nulle part. En preview, il arrête le build si la branche suit un motif du chantier ou si la branche est inconnue (fermé par défaut). En production et en local, il ne fait rien. Un build en échec ne publie rien.
- Conséquences : le build de production lance un script de quelques millisecondes en plus ; si ce fichier disparaissait ou cassait, tous les builds échoueraient (la production garderait le déploiement précédent, mais plus aucune mise en ligne) ; une preview lancée par le CLI sans branche serait refusée.

### Hors périmètre de ce lot
- Variables Preview dédiées pointant vers une autre base : supposent une base de staging, payante, exclue à ce stade.
- `.vercelignore` ne doit pas exclure `devenv/` : `vite.config.js` importe `devenv/vite-garde-localdb.mjs`, le build échouerait.

## 2. `npm run dev`, `dev:vite` et `preview`

### Le risque
`npm run dev` et `npm run dev:vite` (celui qu'utilise l'outil d'aperçu des sessions, `.claude/launch.json`, non versionné) servent l'app sur la base de production : variables d'un `.env` local, ou repli de `src/services/supabase.js`. Un clic d'essai dans un module est une écriture réelle, interdite depuis le 02.12.2026.

### Diff proposé (`package.json`)
```diff
-    "dev": "vite --host 127.0.0.1 --open /vite-index.html",
-    "dev:vite": "vite --host 127.0.0.1",
+    "dev": "npm run dev:localdb",
+    "dev:vite": "node devenv/scripts/garde-local.mjs && vite --mode localdb --host 127.0.0.1",
+    "dev:prod": "vite --host 127.0.0.1 --open /vite-index.html",
+    "dev:vite:prod": "vite --host 127.0.0.1",
```
et dans `CLAUDE.md`, section Commands : `npm.cmd run dev` sert la base locale ; `dev:prod` sert la production, en lecture seule.

### Conséquences
- Sans Docker ni base locale démarrée, `npm run dev` refuse de partir (fermé par défaut) au lieu de tomber sur la production.
- La base locale ne porte que les personas, l'équipe et les données de référence. Les sessions qui vérifient un autre module (caisse, cartes, commande) verraient des écrans vides : elles passent par `/demo.html` (faux Supabase, servi par le même serveur), ou demandent `dev:prod` pour une lecture seule.
- Toutes les sessions et Jérémy changent d'habitude ; les entrées de `.claude/launch.json` qui lancent `dev:vite` suivent automatiquement.
- Alternative plus douce, non recommandée : garder les noms et exiger `VITE_CIBLE=production` dans `.env.local` pour viser la production. Même effet, moins visible.

## 3. Replis vers la production dans `src/`

### Relevé (risque 4 du rapport P0-A)
- Base de production en repli : `src/services/supabase.js` (`FALLBACK_CONFIG`), `src/carte/api.js`, `src/chambre/api.js`, `src/commande/api.js`, `src/reservation/ReservationTable.jsx`, `src/reservation/ReservationEnLigne.jsx`, `src/reservation/GuideIntegration.jsx`.
- Toujours la production : `REDIRECT_URI` de `src/modules/parametres/LightspeedSetupGuide.jsx`.
- Origines publiques voulues (liens donnés aux clients, pas des appels) : `codeBon.js`, `spa/integration.js`, `previsions/reservationEnLigne.js`, `utils/demenagement.js`. À garder ; réécrites en localdb.

### Diff proposé (principe, `src/services/supabase.js`)
```diff
-  const url = env.url || legacy.url || FALLBACK_CONFIG.url;
-  const anonKey = env.anonKey || legacy.anonKey || FALLBACK_CONFIG.anonKey;
+  // Repli de production réservé au build : en développement, une configuration absente arrête tout.
+  const repli = import.meta.env.DEV ? {} : FALLBACK_CONFIG;
+  const url = env.url || legacy.url || repli.url;
+  const anonKey = env.anonKey || legacy.anonKey || repli.anonKey;
+  if (!url || !anonKey) throw new Error('Configuration Supabase absente : npm run db:local, ou variables VITE_SUPABASE_*.');
```
puis les six autres fichiers lisent l'adresse depuis ce module au lieu de répéter la constante.

### Conséquences et condition
- Le diff ne retire le repli qu'en développement. Le retirer aussi du build de production demande de savoir si la production s'en sert : étape 1 de la section 1 (variables Production présentes ou non). Sans cette vérification, un build sans variables casserait la production.
- Ce diff seul ne protège pas un poste qui a un `.env` vers la production : le levier principal reste la section 2.
- Code métier partagé : plusieurs sessions travaillent dans ces fichiers (réservation, carte). À poser dans un lot à part, après accord.

## 4. Navigations et redirections OAuth depuis le poste

- **Appliqué en localdb** : `jouanet.com` et `samperconsulting-app.com` réécrits vers `http://127.0.0.1:5175`, base de production vers la base locale (y compris `REDIRECT_URI`, `pos-oauth`), politique `form-action 'self'`, navigations vers un hôte non local annulées (Navigation API, clics sur lien, `window.open`). Le parcours e2e « garde localdb » le prouve sur `destination-factice.invalid`.
- La base locale n'autorise comme retour d'authentification que `http://127.0.0.1:5175` (`site_url` et `additional_redirect_urls` de `devenv/supabase/config.jsonc`).
- **Proposé** pour l'app : calculer `REDIRECT_URI` depuis la configuration Supabase active (section 3) plutôt que l'écrire en dur. Conséquence : l'adresse de retour enregistrée chez Lightspeed reste celle de la production ; rien ne change en production.

## 5. `pg_net`

- **Appliqué** (`devenv/supabase/migrations/20261203000001_pg_net_liste_blanche.sql`) : déclencheur `before insert or update of url` sur `net.http_request_queue`. Toute adresse hors du préfixe `http://host.docker.internal:54399/` lève une exception avant d'entrer dans la file. Les tours de contournement essayés (identifiant avant `@`, suffixe de domaine, autre port, `https`, majuscules, barre oblique inverse, `kong`, `ftp`) sont refusés.
- Une fonction qui rattrape l'exception continue sans envoyer : la garde ne casse pas une transaction métier.
- Constat pour P0-B : en local, `net.http_post` est exécutable par `anon` et `authenticated`. À vérifier en production en lecture seule (droits sur le schéma `net`).

## 6. Sortie réseau des conteneurs Docker

### Essai du 03.12.2026
Écouteur factice sur `127.0.0.1:54398` du poste, puis connexion depuis trois conteneurs par `host.docker.internal` : `supabase_db`, `supabase_auth`, `supabase_storage`. Les trois connexions sont arrivées. Le domaine `destination-factice.invalid` ne se résout pas depuis le conteneur de la base.

### Conclusion
Les conteneurs ont une sortie réseau. Seul `pg_net` est filtré, au niveau de la base. Une Edge Function locale, ou un service qui appelle Internet, n'est pas bloqué par le réseau. Aucune destination réelle n'a été essayée.

### Options (non appliquées)
| Option | Effet | Conséquence |
| --- | --- | --- |
| Réseau Docker `internal` | coupe toute sortie | casse la publication des ports gérée par le CLI Supabase ; pile inutilisable en l'état |
| Pare-feu Windows sur la machine virtuelle de Docker Desktop | coupe la sortie au niveau du poste | touche tous les usages de Docker du poste ; réglage système |
| Mandataire refusant (`HTTP_PROXY`) pour les conteneurs | coupe les clients qui respectent la variable | partiel, le CLI ne l'expose pas pour chaque service |
| Garder les services inutiles éteints | réduit la surface | déjà le cas pour les Edge Functions locales et l'analytique (`enabled: false`) |

Recommandation : garder la situation actuelle (aucune Edge Function servie en local, `pg_net` filtré, simulacre pour les envois) et inscrire le filtrage Docker au backlog P0-B si une Edge Function doit tourner en local.
