# P0-B1-E1 « Protections locales, commandes dev et diffs Vercel préparés » : livraison (03.12.2026)

Branche locale `hi-p0b1-e1`, partie de `15b04f9b` (arbitrages du Product Architect). Rien n'est poussé, rien n'est fusionné, aucun réglage distant n'est modifié. Aucune lecture ni écriture en production pendant ce lot. `vercel.json`, `CLAUDE.md`, `src/`, `components/` et `supabase/migrations/` ne changent pas : leurs changements prévus figurent ici en diffs.

Ce lot suit la section « Lot immédiat B1-E1 » de `P0-B1-ARBITRAGES-CHATGPT-2026-12-03.md` (points 1 à 10) et la décision D04.

## 0. En bref

1. **Garde de cible** (`devenv/vite-garde-cible.mjs`, en tête des plugins de `vite.config.js`) : un serveur Vite ne démarre qu'en mode `localdb` (base locale) ou `demo` (démo isolée), même lancé directement (`npx vite`, `node node_modules/vite/bin/vite.js`, anciennes entrées de `.claude/launch.json`). `vite preview` ne sert qu'un build de démo vérifié. Le mode `demo` est isolé sur toutes les routes.
2. **Build de production inchangé**, prouvé deux fois : configuration résolue identique avec et sans la garde (test), et build comparé fichier par fichier avant et après (455 fichiers, empreinte globale `2afd7e5dc7da595b` des deux côtés).
3. **Commandes** selon le tableau D04 : `dev` et `dev:localdb` vers la base locale, `dev:vite` et `dev:demo` vers la démo, `preview` vers un build de démo isolé. Pas de `dev:prod`.
4. **Garde des builds Vercel** (`scripts/garde-preview.mjs`) : nouvelle logique, fermée par défaut (toute preview refusée ; production seulement depuis `main`, avec des variables qui visent la production et aucune clé secrète). Non branchée : `vercel.json` ne change pas. Le todo correspondant reste donc todo.
5. **Verrou de la base locale** (`devenv/scripts/verrou.mjs`) : une remise à zéro est refusée quand un autre dossier de travail tient le verrou ; réservation explicite pour une session longue.
6. **Tests** : 23 tests neufs dans `devenv/` (garde de cible 12, verrou 6, garde Vercel 5 réécrits), 2 parcours navigateur neufs pour la démo. Le todo « Vite en développement » devient un vrai test ; le todo des previews reste todo (section 5).

## 1. Ce qui change dans la branche

| Fichier | Changement |
| --- | --- |
| `devenv/vite-garde-cible.mjs` | Nouveau. Garde de cible (section 2). |
| `vite.config.js` | `gardeCible()` en tête des plugins ; `productionIndexPlugin` copie `index.html` dans le dossier de sortie résolu (`dist-vite` en production, donc inchangé ; `dist-demo` pour la démo, qui ne touche plus `dist-vite`). |
| `devenv/vite-garde-localdb.mjs` | `scriptNavigation(etiquette)` : l'étiquette du message devient un paramètre (valeur par défaut inchangée, « garde localdb »). |
| `package.json` | Commandes `dev`, `dev:vite`, `dev:demo`, `preview` ; `db:verrou`, `db:reserver`, `db:liberer` ; `dev:localdb`, `test:rls`, `test:e2e` vérifient le verrou avant de partir. `build` inchangé. |
| `.gitignore` | `dist-demo/`. |
| `scripts/garde-preview.mjs` | Nouvelle logique (section 5), toujours non branchée. |
| `devenv/scripts/verrou.mjs` | Nouveau. Verrou de la base locale (section 8). |
| `devenv/scripts/supabase-local.mjs` | `reinitialiser`, `reinitialiser-tests` et `arreter` passent par le verrou. |
| `devenv/scripts/verifier-reproductibilite.mjs` | Tient le verrou pendant ses deux remises à zéro. |
| `devenv/tests/cible.test.mjs` | Nouveau, 12 tests. |
| `devenv/tests/verrou.test.mjs` | Nouveau, 6 tests. |
| `devenv/tests/preview.test.mjs` | Réécrit pour la nouvelle logique (6 tests, dont 1 qui garde `vercel.json` inchangé). |
| `devenv/tests/p0b1.test.mjs` | Todo des previews : vérifie la logique et son branchement (reste todo) ; todo Vite retiré, remplacé par les vrais tests de `cible.test.mjs`. |
| `e2e/demo-isolee.e2e.mjs`, `e2e/playwright.config.mjs` | Deux parcours sur un second serveur Vite en mode demo (port 5186, à part des ports de travail). |
| `devenv/README.md` | Commandes, garde de cible, verrou, limites. |

Diffs exacts des fichiers de configuration partagés (le reste est dans les fichiers neufs, relisibles en entier) :

```diff
--- a/package.json
+++ b/package.json
   "scripts": {
-    "dev": "vite --host 127.0.0.1 --open /vite-index.html",
-    "dev:vite": "vite --host 127.0.0.1",
+    "dev": "npm run dev:localdb",
+    "dev:vite": "vite --mode demo --host 127.0.0.1",
+    "dev:demo": "vite --mode demo --host 127.0.0.1 --open /demo.html",
     "build": "vite build",
-    "preview": "vite preview --host 127.0.0.1",
+    "preview": "vite build --mode demo && vite preview --mode demo --host 127.0.0.1",
+    "db:verrou": "node devenv/scripts/verrou.mjs etat",
+    "db:reserver": "node devenv/scripts/verrou.mjs reserver",
+    "db:liberer": "node devenv/scripts/verrou.mjs liberer",
-    "dev:localdb": "node devenv/scripts/garde-local.mjs && vite --mode localdb ...",
+    "dev:localdb": "node devenv/scripts/garde-local.mjs && node devenv/scripts/verrou.mjs verifier && vite --mode localdb ...",
-    "test:rls": "node --import ./devenv/scripts/reseau-local.mjs --test ...",
+    "test:rls": "node devenv/scripts/verrou.mjs verifier && node --import ./devenv/scripts/reseau-local.mjs --test ...",
-    "test:e2e": "playwright test -c e2e/playwright.config.mjs",
+    "test:e2e": "node devenv/scripts/verrou.mjs verifier && playwright test -c e2e/playwright.config.mjs",
--- a/vite.config.js
+++ b/vite.config.js
 import { gardeLocaldb } from './devenv/vite-garde-localdb.mjs';
+import { gardeCible } from './devenv/vite-garde-cible.mjs';
 function productionIndexPlugin() {
+  // Dossier de sortie résolu : dist-vite pour le build de production (inchangé),
+  // dist-demo pour le build de démo, qui ne touche jamais dist-vite.
+  let distDir = path.join(rootDir, 'dist-vite');
   return {
     apply: 'build',
+    configResolved(config) {
+      distDir = path.resolve(config.root, config.build.outDir);
+    },
     closeBundle() {
-      const distDir = path.join(rootDir, 'dist-vite');
   plugins: [
+    // Garde de cible (lot P0-B1-E1) : ... Inerte pour `vite build` sans mode (Vercel).
+    gardeCible(),
--- a/.gitignore
+++ b/.gitignore
 dist-vite/
+dist-demo/
```

`npm run build` reste `vite build`. Le build de production n'a pas de `--mode` : la garde y est inerte (section 3).

## 2. Garde de cible : comportement

| Invocation | Avant | Après |
| --- | --- | --- |
| `vite build` (Vercel, `npm run build`) | build de production | identique, octet pour octet |
| `vite`, `npx vite`, `node .../vite.js` sans mode | serveur sur la production | refus : « aucune cible explicite » |
| `vite --mode production`, `--mode development`, tout autre mode | serveur sur la production | refus |
| `vite --mode localdb` (`npm run dev`, `dev:localdb`) | base locale | base locale, plus la réécriture au service de `components/` et `public/`, le service worker qui se retire, le refus des dossiers de build |
| `vite --mode demo` (`dev:vite`, `dev:demo`) | n'existait pas | démo isolée, port 5176 (ou le suivant libre) |
| `vite preview` sans mode, ou en `localdb` | build de production sur la production | refus |
| `vite preview --mode demo` | n'existait pas | aperçu de `dist-demo/` seulement s'il porte le marqueur et aucune adresse de production, port 4176 |
| `vite build --mode demo` | n'existait pas | build dans `dist-demo/`, adresses de production remplacées, vérifié, marqueur `.samper-cible.json` ; refus d'écrire dans `dist-vite` |
| `vite build --mode localdb` | refus (P0-A.1) | refus, inchangé |

### Couverture des points de D04

| Point de D04 | Traitement | Test |
| --- | --- | --- |
| Variables `VITE_SUPABASE_*` héritées du terminal ou d'un `.env` | Mode demo : `loadEnv` (fichiers `.env*` et terminal) ; toute variable `VITE_` qui désigne un projet Supabase distant, une adresse de production, une adresse non locale pour une variable Supabase, ou une clé secrète, arrête Vite. Les valeurs ne sont jamais recopiées dans le message. Mode localdb : déjà refusé par `vite-garde-localdb.mjs` (le terminal l'emporte sur `.env.localdb` dans `loadEnv`, donc couvert) | `cible.test.mjs` : terminal (6 cas), fichier `.env`, localdb hérité, localdb sans configuration |
| Fichiers statiques de l'ancienne app | `components/` n'est pas modifié : en demo, `/components/config.js` est remplacé par une configuration sans base, et tout fichier de `components/` qui contient une adresse de production est réécrit au service ; en localdb, même réécriture vers la pile locale (la configuration locale reste servie par `vite-garde-localdb.mjs`). En demo, `/index.html` renvoie vers `/demo.html` | `cible.test.mjs` (démo et base locale) ; `demo-isolee.e2e.mjs` |
| En-têtes en mode `vite preview` | `configurePreviewServer` pose la politique de contenu, les renvois et le service worker qui se retire | `cible.test.mjs`, aperçu réel sur un port pris au hasard |
| Navigations externes, OAuth, ressources statiques, service worker | Script de navigation injecté dans toutes les pages de la démo (liens, `window.open`, Navigation API) ; adresses OAuth et de retour réécrites (Supabase, jouanet.com, samperconsulting-app.com) ; fichiers de `public/` réécrits au service (`widget-table.js`, `widget-spa.js` contiennent des adresses de production) et dans le build de démo ; `/sw.js` remplacé en local par un service worker qui vide ses caches et se retire | `cible.test.mjs` ; `demo-isolee.e2e.mjs` (navigations refusées) |
| Builds qui réutilisent d'anciens fichiers générés | `vite preview` refuse `dist-vite`, exige le marqueur, refuse tout fichier qui contient encore une adresse de production ; `npm run preview` reconstruit toujours la démo avant de la servir (`emptyOutDir`) ; le serveur de développement refuse `/dist-vite/` et `/dist-demo/` (403) ; le build de démo ne touche plus `dist-vite` | `cible.test.mjs` (aperçu : propre, sans marqueur, sale, `dist-vite` ; build de démo réel) |
| Isolation du mode demo sur toutes les routes | `/`, `/index.html`, `/vite-index.html` renvoient vers `/demo.html` (requête gardée) ; toute adresse inconnue, que le repli de Vite servirait par `index.html`, renvoie aussi vers `/demo.html` (crochet posé après le repli, au développement comme à l'aperçu) ; les pages publiques (`/carte/`, `/commande/`, `/chambre/`, `/reserver/`, `/table/`) restent servies, sous la politique de contenu, avec leurs adresses de production remplacées : elles ne joignent rien | `cible.test.mjs` (`/une-adresse-inconnue` au développement et à l'aperçu, `/carte/une-adresse`) ; `demo-isolee.e2e.mjs` (garde réseau : aucune requête hors de la machine) |

Adresse morte : `http://127.0.0.1:9` (port de rejet). Un appel oublié échoue sur la machine au lieu de partir.

Ce que la garde cherche et remplace : les origines de production (schéma et hôte : la base Supabase en `https` et `wss`, jouanet.com et samperconsulting-app.com avec et sans `www`). Un nom d'hôte nu reste dans le build de démo quand il n'est pas une adresse : libellés affichés (« jouanet.com/table/ »), commentaires des widgets, liste des noms d'hôte que l'app compare à sa propre adresse. Relevé du build de démo du 03.12.2026 : 5 fichiers sur 456 portent un tel nom nu, aucun une origine.

Ports : la démo prend 5176 (aperçu 4176), jamais 5173 ni 4173, où un ancien service worker du build de production a pu s'installer (`npm run preview` servait `dist-vite` sur 4173). Le port suivant libre est pris si 5176 est occupé : plusieurs sessions peuvent ouvrir la démo en même temps. `--port` et `--strictPort` restent permis.

## 3. Build de production inchangé : preuves

1. Test `cible : build de production inchangé` : la configuration résolue de `vite.config.js` pour `vite build` (mode production) est identique, clé par clé (`mode`, `base`, `publicDir`, `envPrefix`, `define`, `build`, `server`, `preview`, `resolve`), à celle de la même configuration sans la garde ; la liste des plugins est la même, garde mise à part ; les crochets de la garde ne réécrivent rien (`transform` rend `null` sur un code qui contient l'adresse de production, `transformIndexHtml` ne rend rien, `closeBundle` n'écrit aucun marqueur).
2. Build comparé : `npm run build` sur `15b04f9b` (deux fois, pour prouver que le build est déterministe), puis sur la branche, empreinte sha256 de chaque fichier de `dist-vite/` :

| Build | Fichiers | Empreinte globale |
| --- | --- | --- |
| `15b04f9b`, premier | 455 | `2afd7e5dc7da595b` |
| `15b04f9b`, second | 455 | `2afd7e5dc7da595b` |
| Branche, après la garde | 455 | `2afd7e5dc7da595b` (aucune différence, fichier par fichier) |
| Branche, après un build de démo | 455 | `2afd7e5dc7da595b` (`dist-vite` intact) |
| Branche, batterie finale (après le correctif des adresses inconnues) | 455 | `2afd7e5dc7da595b` (aucune différence, fichier par fichier) |

## 4. Commandes de développement (D04)

| Commande | Cible | Adresse |
| --- | --- | --- |
| `npm run dev` | base locale (`dev:localdb`) | http://127.0.0.1:5175/vite-index.html |
| `npm run dev:localdb` | base locale | idem |
| `npm run dev:demo` | démo isolée | http://127.0.0.1:5176/demo.html |
| `npm run dev:vite` | démo isolée, sans ouvrir de page | idem |
| `npm run preview` | build de démo isolé, puis aperçu | http://127.0.0.1:4176/demo.html |
| `npm run build` | production (Vercel) | inchangé |
| Vite sans cible permise | refus | |
| `dev:prod` | n'existe pas | |

Effets :
- Jérémy : `npm run dev` exige Docker et `npm run db:local` ; sans eux, la garde locale s'arrête avec un message. Pour regarder un écran sans base : `npm run dev:demo`.
- Sessions parallèles (carte par QR, Caisse...) : elles vérifient sur la démo (port libre), et sur la base locale une à la fois (verrou). Une table ou une fonction neuve que l'écran lit doit être servie par `src/demo/` (déjà la règle de `lint:demo`).
- Dossiers qui n'ont pas encore repris `main` après la fusion de ce lot : leurs commandes et leurs entrées de `.claude/launch.json` visent encore la production. C'est dit dans le message de la section 10.
- Service worker de l'application réelle : plus de commande locale pour le tester hors ligne (`npm run preview` sert la démo). Proposition pour plus tard, non faite : un mode d'aperçu sur la base locale, construit dans un dossier à part et refusé hors de la machine.

### Diff proposé du `CLAUDE.md` (non appliqué : changement global que Jérémy confirme)

Section Commands :
```diff
-# Start dev server
-npm.cmd run dev
-# Then open: http://127.0.0.1:5173/vite-index.html
+# Start dev server on the local database (Docker running, then npm.cmd run db:local once)
+npm.cmd run dev
+# Then open: http://127.0.0.1:5175/vite-index.html
+# Isolated demo, no database, any number of sessions at once:
+npm.cmd run dev:demo
+# Then open: http://127.0.0.1:5176/demo.html (next free port if taken)
+# No dev server ever targets production (no dev:prod). A direct `vite` without
+# --mode localdb or --mode demo is refused by devenv/vite-garde-cible.mjs.
```
Après « There are two entry points served by the same Vite dev server » :
```diff
+In demo mode (`dev:demo`, `dev:vite`, `preview`), both entry points redirect to `/demo.html`: the demo is the only app served without a database.
```
Deployment safety, règle 1 (phrases changées seulement) :
```diff
-and actually exercise the changed module (browser preview, or mounting the real component on a stubbed `SB` bridge when no test account is available).
+and actually exercise the changed module on the local database (`npm.cmd run dev`, personas of `devenv/README.md`) or on the isolated demo (`npm.cmd run dev:demo`), never on production data.
-Reach for a feature branch and its Vercel preview when the change is large, risky, or hard to verify locally: schema-coupled work, auth/RLS, the service worker, or anything touching POS/KDS during service hours.
+Vercel previews are disabled (a preview would run on the production database): a large, risky or schema-coupled change is verified on the local database (`npm.cmd run test:rls`, `npm.cmd run test:e2e`) before it reaches `main`. Reserve the local database (`npm.cmd run db:reserver`) for a long session; it serves one session at a time.
```
La deuxième moitié du diff ne vaut qu'une fois les diffs A et B appliqués (section 6) ; avant, elle reste une consigne.

## 5. Garde des builds Vercel (`scripts/garde-preview.mjs`)

Nouvelle logique, fermée par défaut (D01, D03) :

| Situation | Verdict |
| --- | --- |
| Hors de Vercel (`VERCEL` absent) : poste, CI | passe, inchangé |
| `VERCEL_ENV` = `preview`, `development`, absent, inconnu | refus, quelle que soit la branche |
| Production, branche autre que `main` (promotion reconstruite d'une preview, branche de production changée) | refus |
| Production sans branche connue (déploiement en ligne de commande, build précompilé `vercel build --prod` hors Git) | refus |
| Production, `VITE_SUPABASE_URL` présente et autre que la base de production (autre projet, base locale, adresse illisible) | refus |
| Production, clé publique d'un autre projet, ou jeton de rôle autre que `anon` | refus |
| Production, une variable `VITE_` porte une clé secrète (`sb_secret_`, jeton `service_role`) | refus |
| Production depuis `main`, variables absentes (repli de `src/`) ou cohérentes | passe |

Les messages ne recopient jamais une valeur. Le fichier ne dépend d'aucun autre fichier du dépôt ; un test garde son identifiant de projet égal à celui de `devenv/scripts/garde-local.mjs`.

Variables absentes en production : admises, parce que le relevé Vercel (section 7) n'est pas fait et que la production se sert peut-être du repli. Une fois le relevé fait, la garde peut les exiger (décision de Jérémy, une ligne à changer).

**Todo des previews** : `P0-B : une preview d'une branche quelconque ne devrait pas se construire sur la base de production` reste todo. La logique est corrigée en local, mais tant que `vercel.json` ne lance pas la garde et ne limite pas les déploiements à `main`, une preview se construit encore sur la production : le défaut reste réel. Le test vérifie désormais la logique et le branchement ; il passera le jour où les diffs A et B seront appliqués.

## 6. Diffs Vercel préparés (non appliqués)

### Diff A : politique de déploiement versionnée
```diff
   "buildCommand": "npm run build",
   "outputDirectory": "dist-vite",
   "cleanUrls": true,
+  "git": {
+    "deploymentEnabled": { "**": false, "main": true }
+  },
   "headers": [
```
Règle de Vercel : une branche visée par plusieurs motifs se déploie si l'un d'eux vaut true. `main` se déploie ; toute autre branche non (test `preview.test.mjs`, au sens de minimatch). Ne couvre ni les branches poussées avant la fusion (Vercel lit `vercel.json` dans le commit poussé), ni les déploiements hors Git.

### Diff B : garde de build
```diff
-  "buildCommand": "npm run build",
+  "buildCommand": "node scripts/garde-preview.mjs && npm run build",
```
Vérifie la cible et les variables (section 5). Couvre aussi la ligne de commande et `vercel build` (précompilé), qui lancent la même commande. Ne couvre pas un dossier `.vercel/output` fabriqué à la main puis envoyé par `vercel deploy --prebuilt` : seuls les droits de déploiement le limitent (geste 7 de la section 7). Un build refusé ne publie rien ; la production reste sur son dernier déploiement, et l'Instant Rollback reste possible (il ne reconstruit pas).

### Barrière du tableau de bord (geste de Jérémy)
Settings, Git, « Ignored Build Step », commande personnalisée :
```
if [ "$VERCEL_ENV" = "production" ] && [ "$VERCEL_GIT_COMMIT_REF" = "main" ]; then exit 1; else exit 0; fi
```
Code 0 : Vercel annule le build ; code 1 : il continue. Elle couvre les branches déjà poussées, que les diffs A et B n'atteignent pas. Elle est ouverte en cas d'erreur du shell (le build continue) : d'où le diff B en barrière de fond. Ces trois barrières réduisent les erreurs de configuration ; elles ne protègent pas contre une personne qui a des droits de déploiement étendus (D03).

### Diff C (petit, proposé) : `.vercelignore`
```diff
 dist-vite/
+dist-demo/
```
Un déploiement en ligne de commande depuis un poste n'enverrait pas le build de démo local.

### Ordre
1. Relevé de la section 7 par Jérémy.
2. Barrière du tableau de bord.
3. Diffs A, B, C dans une branche jetable qui ne porte qu'eux ; `node --test devenv/tests/preview.test.mjs` vert.
4. Push de cette seule branche : attendu, aucun déploiement, ou un build refusé. Jamais une preview prête.
5. Fusion dans `main` hors service ; contrôle de la mise en ligne suivante (la garde affiche « production depuis main, variables cohérentes »).
6. Ensuite seulement, les branches du chantier peuvent être poussées.

## 7. Gestes de Jérémy (D01, D02), lecture seule sauf mention

Équipe `samper-consulting`, projet `sc-app`.

1. **Variables, portées** : https://vercel.com/samper-consulting/sc-app/settings/environment-variables . Pour chaque variable dont le nom commence par `VITE_`, noter le nom et les cases Production, Preview, Development. Ne jamais afficher ni copier une valeur.
2. **Variables, comparaison des cibles sans les valeurs** : sur la même page, une seule ligne cochée à la fois Production et Preview signifie une seule valeur pour les deux cibles, donc une preview qui vise la base de production ; deux lignes du même nom signifient deux valeurs différentes. Pour savoir si la valeur Preview vise la production sans la lire : les quatre premiers et quatre derniers caractères de l'adresse suffisent (`http...`, fin du nom de projet), à comparer de vive voix, jamais écrits. Si une variable Preview existe et diffère, noter seulement « différente ».
3. **Anciennes previews** : https://vercel.com/samper-consulting/sc-app/deployments , filtre « Preview ». Noter leur nombre, leurs branches et si leur adresse s'ouvre encore. Chacune est une copie de l'app branchée sur la base de production. Proposition : les supprimer (menu du déploiement, « Delete »), ou au moins activer la protection du geste 5.
4. **Git et construction** : https://vercel.com/samper-consulting/sc-app/settings/git (branche de production, « Ignored Build Step », « Deploy Hooks » : chaque crochet est une adresse qui lance un déploiement, à inventorier) et https://vercel.com/samper-consulting/sc-app/settings/build-and-deployment (commande de build, version de Node).
5. **Protection des déploiements** : https://vercel.com/samper-consulting/sc-app/settings/deployment-protection . Noter si « Vercel Authentication » protège les previews. Modification proposée (geste distant, à décider) : l'activer pour toutes les previews. Elle limite qui ouvre une preview, pas ce qu'une preview fait sur la base.
6. **Domaines** : https://vercel.com/samper-consulting/sc-app/settings/domains .
7. **Droits de déploiement** : https://vercel.com/teams/samper-consulting/settings/members (membres et rôles de l'équipe), les jetons d'accès (https://vercel.com/account/tokens), les crochets du geste 4, et sur GitHub les personnes qui peuvent pousser sur le dépôt (chaque push sur une branche déclenche un déploiement tant que le diff A n'est pas en place).
8. **Promotions** : ne jamais utiliser « Promote to Production » sur une preview (D01). Si Vercel reconstruit la preview promue, le diff B la refuse (branche autre que `main`) ; s'il réutilise son build, rien ne l'arrête sauf ce geste. L'Instant Rollback vers un ancien déploiement de production reste permis.

Le relevé décide : si la production se sert du repli de `src/` (variables Production absentes), condition de la décision 04 ; si la garde peut exiger les variables de production ; et quelles anciennes previews retirer.

## 8. Verrou de la base locale

**Proposition et mise en œuvre minimale** (`devenv/scripts/verrou.mjs`, 6 tests) :
- Un fichier par poste, hors des dossiers de travail : `~/.samper-hi-local/samper-hi-local.verrou.json`, commun à tous les worktrees. Propriétaire : le dossier de travail. Contenu : dossier, branche, motif, pid, début, échéance. Aucun secret.
- `db:reset:tests`, `db:reset:local`, `db:stop`, `db:reproductibilite` : prennent le verrou le temps de la commande (30 minutes au plus) et le rendent ; refus avant tout geste quand un autre dossier le tient (testé : aucune ligne « Resetting » ni génération de données avant le refus). `db:reproductibilite` le tient pendant ses deux passages.
- `db:reserver -- --motif="..." --heures=4` (24 heures au plus) pour une session longue ; `db:liberer` à la fin ; une commande lancée par le même dossier ne raccourcit pas la réservation.
- `test:rls`, `test:e2e`, `dev:localdb` refusent de partir quand un autre dossier tient le verrou, sans le prendre.
- Un verrou expiré se reprend seul ; `db:liberer -- --forcer` retire celui d'un autre dossier, sur décision de Jérémy seulement.

**Limites** : coordination, pas sécurité (un script qui n'appelle pas le verrou passe outre ; `SAMPER_VERROU_DOSSIER` change l'emplacement, pour les tests). Deux sessions dans le même dossier comptent comme une seule. Une fenêtre de course très courte existe à la reprise d'un verrou expiré. Les tests ne prennent pas le verrou eux-mêmes : une session qui enchaîne remise à zéro et tests le réserve.

## 9. Évolution vers plusieurs sessions isolées (décrite, non construite)

Cible « Samper Multi-Session Sandbox » (D04) : le port 5175 et la pile unique sont une limite de la configuration actuelle, pas un objectif.

1. **Profils** : un profil nommé par chantier (`alpha`, `carte`, `caisse`...), choisi par une variable (`SAMPER_PROFIL`) ou un fichier non versionné du dossier de travail. Le profil par défaut reste l'actuel.
2. **Ports réglables** : un bloc de ports par profil (API, base, studio, courriels, Vite), calculé depuis un numéro de profil (par exemple 54321 + 100 × n). `garde-local.mjs` lit les ports du profil au lieu des constantes ; `vite-garde-localdb.mjs` prend le port Vite du profil ; la configuration d'authentification locale (adresse de retour) suit.
3. **Piles Docker distinctes** : un `project_id` par profil (`samper-hi-<profil>`), donc des conteneurs et des volumes séparés ; `supabase-local.mjs` passe le dossier de configuration du profil (copie générée de `devenv/supabase/config.jsonc`, jamais versionnée).
4. **Profils de données** : graine, référence et taille par profil (`parametres-tests.mjs` par profil), pour qu'un chantier garde ses données de démonstration.
5. **Verrou par profil** : le fichier de verrou porte le nom du profil ; une session réserve son profil, pas toute la machine.
6. **Coût** : chaque pile complète prend environ 2 à 3 Go de mémoire ; au-delà de deux ou trois profils actifs, le poste sature. D'où une montée progressive : d'abord deux profils, mesurés.
7. **Ordre proposé** : ports et profils dans la garde (sans seconde pile), puis une seconde pile mesurée, puis les profils de données. Rien de cela n'est nécessaire à B1 : une session écrit dans la base locale, les autres utilisent la démo.

## 10. Message aux sessions ouvertes (D05, texte seul, rien n'est envoyé)

À transmettre par Jérémy, ou par la session lanceuse si Jérémy l'autorise à utiliser un mécanisme entre sessions.

> Règles communes du chantier, en vigueur tout de suite, sans attendre la fusion dans main (décisions du 02.12 et du 03.12.2026) :
> 1. Aucun essai en production, même dans une transaction annulée : ni begin ... rollback, ni bloc do qui finit par une exception, ni test de droits par request.jwt.claims, ni compte ou donnée d'essai. Une requête n'est pas sûre parce qu'elle commence par select : une fonction appelée peut écrire. Lecture seule des catalogues, diagnostic d'un incident réel et maintenance relue par Jérémy restent permis.
> 2. Pour vérifier un écran : la démo (/demo.html). Pour un essai de base ou de droits : la base locale du dossier devenv, une session à la fois. Un essai impossible en local attend : arrêtez-vous et demandez.
> 3. Tant que votre dossier n'a pas repris main avec les protections (lot B1-E1), ces commandes visent encore la production : npm run dev, npm run dev:vite, npm run preview (il sert le build de production), npx vite, et les entrées de .claude/launch.json qui lancent vite.js ou npm run preview. Ne les utilisez pas pour cliquer dans un module. Cela vaut aussi pour les anciens worktrees et leurs configurations de lancement, même inactifs.
> 4. Après la reprise de main : npm run dev sert la base locale (Docker et npm run db:local d'abord), npm run dev:demo la démo isolée (plusieurs sessions possibles). Avant une longue série d'essais sur la base locale : npm run db:reserver, puis npm run db:liberer à la fin.
> 5. Ne poussez pas une branche nouvelle pour obtenir une preview : une preview tourne sur la base de production. Ne promouvez jamais une preview en production.
> 6. Dans un dossier partagé : pas de changement de branche, pas de git stash nu, ajout des fichiers partagés par chemin. Un conflit avec une autre session se signale.
> 7. Base, authentification, droits, caisse et KDS : jamais sans l'accord de Jérémy.
> Le détail est dans .claude/rules/gouvernance-sessions.md et devenv/README.md (branches du chantier, bientôt dans main). Relisez l'index de mémoire du projet avant tout geste qui touche la production.

## 11. Tests et résultats

Batterie complète lancée deux fois sur la branche, le 03.12.2026 (base locale Docker, aucun accès à la production) : une première fois, puis après le correctif des adresses inconnues (section 2). Résultats de la seconde, identiques en nombre à la première :

| Commande | Résultat |
| --- | --- |
| `npm run lint` | vert (eslint, bordures, glossaires, captures, couleurs, couverture de la démo : « la démo couvre tout ce que l'application appelle ») |
| `npm run test:unit` | 1536 tests, 1536 réussis, 0 échec, 0 ignoré |
| `npm run build` | vert (11 s), 467 entrées précachées |
| `npm run db:reset:tests` | vert : base samper-hi-local remise à zéro (référence 2026-12-07, graine 20261202, taille 8) |
| `npm run test:rls` | 88 tests : 78 réussis, 0 échec, 0 ignoré, 10 todo (défauts connus pour P0-B) |
| `npm run test:e2e` | 11 parcours, 11 réussis (dont les 2 neufs de la démo isolée), 0 ignoré |
| `npm run db:comparer-schema` | 21513 lignes comparées, 0 seulement dans la référence, 0 seulement en local ; stockage : 19 éléments, 0 écart |
| `npm run db:reproductibilite` | deux remises à zéro (graine 20261202, référence 2026-12-07, taille 8) donnent la même base |
| Empreinte du build de production | 455 fichiers, empreinte globale 2afd7e5dc7da595b, identique fichier par fichier à 15b04f9b |

Détail des tests neufs ou changés dans `test:rls` (tous verts) :
- `cible.test.mjs`, 12 tests : modes permis ; refus en résolution réelle ; lancements directs de `vite.js` (sans mode, production, development, aperçu, aperçu en localdb) ; base locale sans configuration, lancée hors du dépôt ; variables héritées du terminal (6 cas) et d'un `.env` ; base locale avec une variable de production ; build de production inchangé ; routes de la démo au développement (renvois, adresse inconnue, politique, ancienne app, `public/`, service worker, `src/`, page publique) ; routes de la base locale ; aperçu (marqueur, adresse de production, `dist-vite`, en-têtes, adresse inconnue) ; build de démo réel dans un dossier temporaire.
- `verrou.test.mjs`, 6 tests, dont le refus de `reinitialiser-tests`, `reinitialiser` et `verifier-reproductibilite` avant tout geste.
- `preview.test.mjs`, 6 tests : nouvelle logique de la garde Vercel, codes de sortie, `vercel.json` inchangé, sémantique du diff A.
- `p0b1.test.mjs` : 10 todo (un de moins : le todo « Vite en développement » est devenu les vrais tests de `cible.test.mjs`) ; le todo des previews reste (section 5).
- Mutation : sans le crochet posé après le repli de Vite, les deux tests de l'adresse inconnue échouent (« repli de Vite : ancienne app servie hors de la démo », « repli de l'aperçu : application servie hors de la démo ») ; avec lui, ils passent.

Démarrages (preuve courte, serveurs lancés par les commandes réelles avec `BROWSER=none` pour ne pas ouvrir de fenêtre, puis arrêtés) :

| Commande | Preuve |
| --- | --- |
| `npm run dev:localdb` | « Garde locale : configuration samper-hi-local, 9 fichiers du bootstrap relus. », verrou vérifié, Vite prêt sur 5175 ; `/vite-index.html` 200 avec la politique `connect-src 'self' http://127.0.0.1:54321 ...` ; `/components/config.js` ne contient que `http://127.0.0.1:54321` ; `/sw.js` est le service worker qui se retire ; `/dist-vite/index.html` 403 |
| `npm run dev:demo` | Vite prêt sur 5176 ; `/demo.html` 200 avec la politique de la démo ; `/`, `/index.html` et `/vite-index.html?role=serveur` 302 vers `/demo.html` (requête gardée) ; `/components/config.js` ne contient que `http://127.0.0.1:9` ; `/src/services/supabase.js` sans adresse de production ; script « garde démo » présent dans la page |
| `npm run preview` | build de démo (11 s) dans `dist-demo/`, marqueur `{"cible":"demo","outil":"samper-garde-cible","version":1}` posé, aucune origine de production dans les 456 fichiers ; aperçu sur 4176, `/demo.html` 200 avec la politique de la démo, `/` 302 vers `/demo.html` |

Ces démarrages ont précédé le correctif des adresses inconnues ; le correctif est couvert par les tests au développement et à l'aperçu.

Non lancés : aucun. Aucun test ignoré.

## 12. Dépendances

1. Relevé Vercel (section 7), puis barrière du tableau de bord, puis diffs A, B, C dans une branche jetable, puis fusion ; ensuite seulement, push des branches du chantier.
2. Fusion de B1-E1 dans `main`, puis reprise de `main` par chaque dossier de travail ; le point 4 du message de la section 10 ne vaut qu'après.
3. Diff du `CLAUDE.md` (section 4) : après la fusion de B1-E1 ; sa seconde moitié après les diffs A et B.
4. B1-E2 (synchronisation de la référence) ne dépend pas du code de B1-E1, mais ses scripts prendront le verrou.
5. Décision 04 (replis de `src/`) : lot séparé ; la garde de cible neutralise déjà ces replis en local, ce qui le rend moins urgent, pas inutile (un build de production sans variables les garde).

## 13. Risques résiduels

| N° | Risque | Parade |
| --- | --- | --- |
| E1 | Dossiers qui n'ont pas repris `main` : commandes et `.claude/launch.json` visent encore la production | message de la section 10 ; fusion de B1-E1 avant les autres lots |
| E2 | Un ancien service worker du build de production, enregistré sur l'origine choisie, sert une première page depuis son cache avant d'être remplacé | ports de la démo jamais utilisés par la production ; `/sw.js` qui se retire ; vider les données du site en cas de doute (README) |
| E3 | Le service worker de l'application réelle ne se teste plus hors ligne en local | proposition d'un aperçu sur la base locale, plus tard |
| E4 | `npm run build` lancé dans un terminal qui porte des variables `VITE_` construit un bundle qui les reprend | inchangé volontairement (le build de production ne bouge pas) ; sur Vercel, le diff B vérifie les variables |
| E5 | Les previews se construisent toujours sur la production | diffs A, B et barrière du tableau de bord (Jérémy) ; todo gardé visible |
| E6 | `vercel deploy --prebuilt` d'un dossier fabriqué à la main, promotion d'une preview sans reconstruction | droits de déploiement (geste 7), consigne de ne jamais promouvoir une preview (geste 8) |
| E7 | Verrou contourné par un script qui ne l'appelle pas | coordination seulement ; tous les scripts de `devenv/` qui détruisent passent par lui |
| E8 | Pages publiques (`/carte/`, `/commande/`...) inertes en mode demo | voulu : elles ne joignent rien ; leur vérification visuelle passe par la base locale |
| E9 | Le build de démo réel de `cible.test.mjs` ajoute environ 16 s à `test:rls` | coût accepté pour prouver le build de démo à chaque passage |
| E10 | Un nom d'hôte de production nu (sans schéma) n'est ni cherché ni remplacé | ce n'est pas une adresse joignable ; la politique de contenu coupe de toute façon les connexions hors de la page |

## 14. Décisions en attente de Jérémy

1. Fusion de B1-E1 dans `main` (après relecture du diff complet), hors service.
2. Diff du `CLAUDE.md` (section 4) : changement global des consignes de vérification.
3. Relevé Vercel, gestes 1 à 7 de la section 7 (lecture seule).
4. Barrière du tableau de bord, puis diffs A, B et C selon l'ordre de la section 6.
5. Anciennes previews : suppression ou protection (gestes 3 et 5).
6. Exiger les variables de production dans la garde B une fois le relevé fait.
7. Envoi du message de la section 10, par lui ou par la session lanceuse.
8. Aperçu sur la base locale pour tester le service worker (E3) : à faire plus tard ou non.
9. Évolution multi-session (section 9) : quand la commencer.

## 15. Recommandations pour B1-E2 (synchronisation de la référence, D13)

1. Manifeste versionné `devenv/supabase/manifeste-reference.json` : date et commit du snapshot (02.12.2026), liste ordonnée des migrations postérieures avec leur empreinte sha256, versions d'extensions relevées (`pg_net` 0.20.0 en production, 0.20.4 en local : P0-B-18), exclusions locales (liste blanche `pg_net`, stockage), date de la dernière comparaison, écarts inexpliqués qui bloquent les tests concernés.
2. Les cinq migrations de `main` (`20261202_caisse_servi_at`, `20261202_carte_qr_tables`, `20261202b_carte_qr_service`, `20261203_caisse_formation`, `20261203_carte_qr_langues_stats`) : inspection une par une (aucune donnée réelle, aucun appel réseau, aucun `.rollback.sql`), application locale contrôlée dans l'ordre, puis `db:comparer-schema` contre un relevé de catalogue en lecture seule autorisé par Jérémy. Nouveau snapshot nettoyé seulement si l'application contrôlée échoue.
3. Un script `db:synchroniser` qui refuse une migration absente du manifeste ou dont l'empreinte a changé, et prend le verrou de la base locale.
4. Mettre à jour l'inventaire des fonctions anonymes (10 en local, 12 en production) avec la référence : prérequis de P0-B-04.
5. D06, instruction obsolète repérée en lecture : `docs/LOT0-DEVIS-GROUPES-2026-12-01.md` (lignes 112 et 246) prescrit encore « un essai à blanc au lot 1 (begin, update, rollback sur un devis de test) ». Document d'un autre chantier : à corriger par sa session ou par la revue, pas par ce lot. La recherche n'a porté que sur ce dossier (règles, skills du dépôt, documents) ; les skills du poste et `origin/main` restent à relire.

## 16. Commits

Branche locale `hi-p0b1-e1`, partie de `15b04f9b`. Rien n'est poussé.

1. `b4a55aa1` feat(devenv): garde des builds Vercel, refus de toute preview et variables vérifiées (lot P0-B1-E1)
2. `4826c105` feat(devenv): garde de cible Vite, commandes dev sûres et verrou de la base locale (lot P0-B1-E1)
3. docs(hi): livraison du lot P0-B1-E1 (ce document)

Hors des commits : `dist-demo/` (ignoré), `.env.localdb` (non suivi). Aucune lecture ni écriture en production pendant le lot. `vercel.json`, `CLAUDE.md`, `src/`, `components/`, `supabase/migrations/` inchangés.
