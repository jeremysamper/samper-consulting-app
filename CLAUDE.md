# CLAUDE.md

## Mode ÉCO

- Ce fichier ne grossit plus : toute nouvelle règle détaillée va dans `.claude/rules/` (chargée par chemin) ou dans un skill.
- /clear entre deux tâches sans lien ; /compact dès que /context dépasse 50 %.
- Nommer les fichiers à ouvrir. Jamais « lis le repo ».
- Pas de sous-agent sans demande explicite ; si demandé : un seul, model sonnet.
- Sortie : le diff + 3 lignes. Pas de narration.
- Plan mode (Shift+Tab) pour tout chantier de plus d'une heure, après le brief Prompt Optimizer.
- Un serveur MCP actif par tâche (supabase OU vercel), jamais les deux par défaut.

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```powershell
# Install dependencies (use npm.cmd in PowerShell — npm.ps1 may be blocked by execution policy)
npm.cmd install

# Start dev server
npm.cmd run dev
# Then open: http://127.0.0.1:5173/vite-index.html

# Production build
npm.cmd run build

# Lint (src/ only): eslint, then the border-shorthand check, the glossary parity
# check (EN/ES), the capture-colors check, the on-color check, the /demo coverage check
# (every table, RPC and Edge Function the app calls is served by src/demo/), the title
# check (a title names the thing) and the unit tests (lint:borders, lint:glossary,
# lint:capture, lint:on-color, lint:demo, lint:titres, test:unit)
npm.cmd run lint

# Border check alone. Fails when a style object keeps the `border` shorthand
# while an active state adds `borderColor`: React warns on every toggle.
# A "0 site" line is only meaningful next to the coverage count it prints.
npm.cmd run lint:borders
```

> Node LTS 22 is required. Node v25+ causes npm to loop without creating `node_modules`. (The portable Node under `tools-node/` mentioned in earlier versions is no longer in the repo.)

There are two entry points served by the same Vite dev server:
- `/index.html` — the untouched legacy vanilla-JS app
- `/vite-index.html` — the Vite + React migration (the active development target)

## Architecture overview

This is a multi-tenant culinary management SaaS for a consulting firm. The app is mid-migration from a vanilla-JS legacy app to Vite + React. The `src/` tree is the new Vite app; `components/` contains the original files and is still served raw by Vite so `index.html` keeps working.

### Navigation / routing

There is no client-side router. Page state is a string (e.g. `'dashboard'`, `'cartes'`, `'haccp'`) held in `App.jsx` and persisted to `localStorage`. `LegacyModuleHost.jsx` is a switch statement that lazy-imports and renders the correct module for the current page.

All navigation happens by calling `setPage(pageId)`. Page IDs and their permission keys are defined in `src/modules/moduleConfig.js` alongside aliases (e.g. `recettes` → `cartes`). Calling `setPage` with an alias normalizes it automatically.

For programmatic navigation from within a module (or from legacy code that doesn't have `setPage` in scope), use `navigateToPage(pageId)` from `src/services/navigationService.js`. It calls the registered React handler if one is set, otherwise falls back to writing localStorage and reloading.

### Auth and tenancy

`useAuth` (`src/hooks/useAuth.js`) bootstraps Supabase session on mount and exposes `profile`, `signIn`, `signOut`. A profile has a `role` and `etablissementIds` (array of restaurant/site IDs the user may access).

`useCurrentEtablissement` resolves the active establishment from Supabase, falling back to localStorage for legacy compatibility. The selected establishment flows down as an `etablissement` prop to every module.

### Two database layers

**Clean layer** (`src/services/supabase.js`): typed service objects (`authService`, `profileService`, `etablissementService`, `settingsService`) used by the new hooks.

**Legacy bridge** (`src/services/legacySupabase.js`): a large `SB` object (`SB.db.*`, `SB.realtime`) installed globally on `window` and also stored in a module-level variable. This is what the majority of business modules still call directly via `dbService.getDb()` or `dbService.getBridge()`.

`dbService` (`src/services/dbService.js`) is a thin facade over the legacy bridge. New modules should import it instead of reading `window.SB` directly.

The DB API follows snake_case in Postgres and camelCase in JS; every entity has a `map*FromDB` helper in `legacySupabase.js` that handles the conversion.

Supabase credentials are resolved in order: env vars `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` → `window.SUPABASE_CONFIG` → hardcoded fallback in `src/services/supabase.js`. A `.env` file with these vars is optional but will override the fallback for local overrides.

### Legacy compatibility layer

`src/legacy/legacyApi.js` — reads and writes `window.*` globals for backward compatibility. Key globals: `SB` (database bridge), `DEMO_DATA`, `SOP_TEMPLATES`, `scRead`/`scWrite` (localStorage helpers), `hydrateFromSupabase`, `setPage`.

`src/legacy/loadLegacyModules.js` — runs once on startup (before the user sees the app) to install `SB`, load demo data, SOP templates, and the storage bridge.

`src/legacy/SafeModule.jsx` — error boundary wrapping every lazy module so a crash in one module doesn't crash the entire shell.

### DEMO_DATA

`window.DEMO_DATA` is populated by `loadLegacyModules` and hydrated from Supabase after login. It contains: `permissions`, `roles`, `etablissements`, `utilisateurs`, `planning`, `pertes`, `inventaires`, `recettes`, `cartes`. Access it via `getDemoData()` from `src/data/demoData.js`. New modules should use `dbService` or the typed Supabase services instead of reading `DEMO_DATA` directly.

The `legacyVersion` prop passed to every module increments once after post-login Supabase hydration completes. If a module needs to re-fetch data after login, include it as a `useEffect` dependency.

### Permissions

Roles (as defined in `src/modules/moduleConfig.js`): `consultant`, `patron`, `resp_cuisine`, `cuisinier`, `hote` (host / reception; by default: `previsions`, `commande`, `messages`, `groupes`, `spa`, `planning`, `sop`), `serveur`, `praticien_spa` (spa practitioner; by default: `spa`, `planning`, `messages`, and in a hotel `demandes` and `passations` for the Spa pole; manages Spa clients, appointments and session reports, but not the treatment catalogue nor deletions). Roles missing from the legacy `DEMO_DATA` are filled in from `moduleConfig` at boot. A new role must also be added to the role lists of the `ai-proxy` (`ALL_ROLES`) and `spa-mailer` (`ROLES_EQUIPE`) Edge Functions, then both redeployed. Per-role permissions (which nav items/modules are visible) are stored in the `permissions` Supabase table and cached in `DEMO_DATA.permissions` after login. `getPermissionsForRole` from `src/data/demoData.js` is the runtime accessor. `consultant` is the only role with access to `factures`, `parametres`, and `roles` pages.

### Realtime

Modules subscribe to Postgres changes via `SB.realtime.subscribe(tableName, callback)`. Each call creates a uniquely named Supabase channel and returns an unsubscribe function. Use in a `useEffect` cleanup to avoid channel leaks.

### Storage

`localStorage` is used for UI preferences (`sc_current_etab`, `sc_theme`, `sc_page`, etc.) via `src/utils/storage.js`. Business data lives in Supabase. The migration is progressively moving remaining localStorage data to `user_settings` (Supabase) for multi-device sync.

### PDF and file exports

`src/services/pdf.js` wraps `jsPDF` + `html2canvas`. Files (PDFs, images) are stored in the Supabase `documents` storage bucket under `<etablissementId>/<timestamp>-<filename>`. Signed URLs are generated per-request (1h expiry for documents, 1-year for recipe photos).

### Styling

All styles are plain JS objects (inline `style={...}` props): no CSS modules, no Tailwind. Theming is driven by CSS variables set on `<html data-theme="light|dark">` via `useTheme` (`src/hooks/useTheme.js`). The look is made of full-width bands (grey page, adjoining white and light-grey bands, no frame, no rule, no shadow; an outline means « type here »; a choice is an underlined word; one filled button per screen, every other action is bold text; the checkerboard is reserved for allergens); its scale, role tokens, bans, shared pieces and screen composition live in `.claude/rules/direction-galet.md` (the file keeps the name of the previous direction). Module screens are composed like the dashboard: a head laid on the page, then bands, at most one row of coloured bands. The crutch rules at the end of `app.css` (« Béquilles ») stay until no rendered element reaches them: count their sites on the bench, in the DOM, not only by grepping `src/`, because the browser serialises inline styles (a `border: 'none'` becomes `border-style: none`). Key tokens: `var(--accent)` with `var(--on-accent)` (main action), `var(--accent-encre)` (underline of a choice), `var(--surface)`, `var(--bg)`, `var(--text)`, `var(--text2)`, `var(--text3)`, `var(--border)`, `var(--selection)` (hover, chosen row), `var(--zone)` and `var(--ton-doux)` (the two band tones), `var(--piste)` (hover of an icon or a key), `var(--lien)`, `var(--font)`, `var(--font-num)` (highlighted figures: KPIs, amounts, temperatures). `var(--nav*)` belongs to the shell only; `var(--font-serif)` now equals `var(--font)`.

### UI primitives

`src/components/ui/index.jsx` exports shared components used by new modules. They carry the direction themselves, through tokens:
- `Card`, also exported as `Panneau`: a group laid on a full-width band
- `Btn`: `primary` (filled, one per screen), `ghost` (bold text, the default), `danger`, `success`, `tab`, `tabActive` (an underlined choice)
- `Rangee`, `GroupeListe`, `Compte`, `Etat`, `Precisions`: a list row, a titled list, a title and its count, a status (coloured dot and word), a folded explanation
- `Input`: themed text input; `TabBar`: horizontal tab row from `[{ id, label, icon? }]`
- `SectionHeader`: title + optional subtitle + optional action slot
- `BandeCouleurs`, `CarteCouleur`, `BandeauGestes` (`Couleurs.jsx`): the coloured bands (yellow for a volume, blue for a share, petrol for what awaits an action); `CarteAvant` is their base
- `CarteRepere`: a figure and its phrase (a button when given `onClick`); `BoutonFleche`: a 44 px arrow at the end of a title; `Anneau`, `Barres`, `Arc`: simple SVG charts (`Graphiques.jsx`), colours passed as tokens
- `ligneStyle()`: shared style of a list row; windows and their form styles (`Fenetre`, `st`) live in `Fenetres.jsx`

### Toast notifications

`notify(message, type)` (types: `'info'`, `'success'`, `'warning'`, `'error'`) is installed as a global in `App.jsx` via `installToastGlobals()`. In new React modules, import `notify` directly from `src/components/toast/index.js`. In legacy components, `window.notify` is available.

### Language (Original / English / Español)

The header selector switches the whole app between `Original` (French, as typed), `English` and `Español`. There is no i18n refactor and no `t()` calls: `src/i18n/domTranslator.js` translates the rendered DOM in place and re-applies itself on every React re-render via a `MutationObserver`. Modules stay written in French and are translated for free, including data typed by the teams (recipe steps, notes, custom labels). The source is always the original French: switching English → Español restores the French first, then translates it.

Resolution order per string, kept separately for each language: static glossary (`src/i18n/glossary.js` for English, `src/i18n/glossaryEs.js` for Spanish, instant/offline/free) → `localStorage` cache → shared `traductions` table (per establishment, `langue` column) → `translate` task on the `ai-proxy` edge function (`payload.target` = `'en'` | `'es'`), then cached. Affixes are stripped before lookup (`src/i18n/affixes.js`), so `Supprimer`, `🗑 Supprimer` and `Supprimer…` share one entry; glossary keys are indexed on that same core, so a key may keep its punctuation (`Chargement…`) and still match. The two glossaries use the same French keys: `npm.cmd run lint:glossary` (part of `lint`) fails when one has a key the other lacks, or when two keys sharing a core translate differently.

Invariants to preserve when touching UI code:
- The engine writes text nodes and the `placeholder` / `title` / `aria-label` / `alt` attributes **only**. It never touches an `input`/`textarea` value — that is business data. Keep it that way.
- Wrap anything that must never be translated (brand names, a control whose label identifies the current mode) in `data-no-translate`.
- Vector PDFs (recipe sheet, DLC labels, MEP, ordering) are built from data, not the DOM, so they stay French — correct for HACCP and labelling records. `exportElementToPdf` captures the DOM and therefore follows the on-screen language.
- Add high-frequency UI wording to the glossary rather than letting it hit the AI: it is instant, works offline, and costs nothing. Add it to both `glossary.js` and `glossaryEs.js`.
- For a non-English target, `ai-proxy` echoes `target` in its response and the front rejects any answer that does not confirm it (an older deployed function always answered in English, which would have filled the Spanish cache with English). Deploy `ai-proxy` before the front whenever the translate contract changes.

## Adding a new module

1. Create `src/modules/<name>/` with a main JSX component and an `index.js` re-export.
2. Add a `lazy()` import and a `case` in `LegacyModuleHost.jsx`. Guard with the permission check pattern already used there.
3. Add an entry to `navItems` in `moduleConfig.js` (include `id`, `label`, `icon`, `group`, and `permKey`).
4. Add the `permKey` to `defaultPermissions` for each role in `moduleConfig.js`.
5. If the module is consultant-only, guard via `user.role === 'consultant'` in `LegacyModuleHost.jsx` (see `factures`, `parametres`, `roles` cases).

## Migration rules (ongoing)

1. Keep `window.*` writes confined to `src/legacy/legacyApi.js`.
2. New modules import services via `dbService` or the typed services in `src/services/supabase.js`, not `window.SB` directly.
3. Do not remove `localStorage` fallbacks until DB migration is confirmed in production.
4. Do not touch `components/` files — the legacy app must stay unmodified.
5. After any change, verify both `/index.html` and `/vite-index.html` still load.

## Commit messages

Conventional prefix in English, description in French: `fix(nav): sélection de la sidebar plus sobre`. A migration and the front that reads it may share a commit: what protects production is the order in Deployment safety rule 2 (migration applied before the front ships), not the commit split.

## Deployment safety (never break live users)

The brigade uses the app in production during service. The pipeline: every push to a branch → automatic Vercel **preview** deployment (unique URL, `sc-app-git-<branch>-samper-consulting.vercel.app`); every push to `main` → **production** deploy on jouanet.com. The old samperconsulting-app.com stays attached: the `redirects` rule of `vercel.json` sends only page navigations there to jouanet.com (308), never `/sw.js` or assets, so installed iPads keep updating until they move. Never replace it with a domain-level redirect in Vercel. A failed build never goes live (Vercel keeps serving the previous deployment). Supabase (DB, RLS, Edge Functions) is shared production — there is no staging database.

1. `main` is the working branch: commits land there and ship straight to production. That is how this project actually releases, so what protects the brigade is the verification done **before** the push, not the existence of a branch. Before pushing: run `npm.cmd run lint` and `npm.cmd run build`, and actually exercise the changed module (browser preview, or mounting the real component on a stubbed `SB` bridge when no test account is available). Beware the blind spot — `npm.cmd run build` only compiles `src/`; Vercel routes under `api/` are neither linted nor typechecked by it and a syntax error there still deploys READY, so parse any route you touch with `./node_modules/.bin/esbuild api/<file>.ts --outfile=<tmp>`. Reach for a feature branch and its Vercel preview when the change is large, risky, or hard to verify locally: schema-coupled work, auth/RLS, the service worker, or anything touching POS/KDS during service hours. A branch that stays unmerged is its own hazard — finished work sat on `fix/preload-error-recovery` for a week while every release shipped without it.
2. Supabase changes hit production users instantly. Migrations must stay backward-compatible with the currently deployed front (expand/contract): add first, migrate reads, drop later. Never `DROP`/`RENAME` anything the deployed code still reads. Apply a migration BEFORE merging the front that depends on it. Destructive or risky migrations outside service hours only.
3. Open sessions keep their own bundle across releases: the PWA service worker precaches all compiled assets and a new version waits (`registerType: 'prompt'`) until `src/pwa/majAuto.js` installs it on an idle screen (4 a.m. Swiss time, or a device reopened after a long absence) or someone taps it in Réglages (`.claude/rules/mises-a-jour.md`), and `installPreloadErrorRecovery()` (wired in `main.jsx`) transparently reloads once when a lazy chunk disappeared after a release. Do not change `registerType` or narrow the precache `globPatterns`.
4. If production breaks anyway: Vercel dashboard → sc-app → Deployments → previous READY production deployment → "Instant Rollback" (restores in under a minute). Roll back first, debug after. Supabase migrations are not auto-rolled-back — write the inverse migration.
