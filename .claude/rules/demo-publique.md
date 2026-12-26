---
paths:
  - "src/demo/**"
  - "demo.html"
  - "scripts/demo-de-la-semaine*"
  - "src/utils/comptesDemo.js"
  - "vercel.json"
---

# Démo publique et comptes de démonstration

Demande de Jérémy du 26.12.2026 : la démo change une fois par semaine, et les comptes de démonstration ne se mêlent plus aux vrais.

## Démo de la semaine
- `jouanet.com/demo` montre la version de `main` du lundi à 4 h, heure suisse. Elle change à la première mise en ligne qui suit ce lundi. Sans mise en ligne, elle ne bouge pas.
- `scripts/demo-de-la-semaine.mjs` suit `vite build` (`buildCommand` de `vercel.json`). Il reprend cette version sur GitHub, la construit à part et pose `demo.html` et le dossier `demo-semaine/`. L'application n'est jamais concernée.
- Un échec garde la démo du jour, et la mise en ligne continue. Le journal de construction dit pourquoi (« Démo de la semaine : »).
- Pour avancer la démo sans attendre lundi : écrire l'heure dans `auPlusTot` (`scripts/demo-de-la-semaine.json`), jamais une heure future. Le lundi suivant reprend la main.
- Une branche et le poste local montrent toujours la démo en cours de travail. `node scripts/demo-de-la-semaine.mjs --essai` joue la construction de la semaine après un `vite build`.
- Preuve en ligne : `<meta name="demo-version">` dans la page porte le commit et la date.
- Ne pas remettre `demo.html` dans la réserve du service worker (`globIgnores`) : un appareil garderait une page dont les fichiers changent le lundi.
- `lint:demo` reste obligatoire à chaque lot : la version du lundi doit pouvoir se construire et tout servir.

## Comptes de démonstration
- Un compte dont Démo est le seul établissement ne se montre que dans Démo : `sansComptesDemo` (`src/utils/comptesDemo.js`), lu par Rôles et accès. La messagerie n’en a pas besoin : la base ne lui rend que les personnes d’un même établissement (`messagerie_contacts`). Un écran neuf qui liste les comptes de plusieurs établissements passe par cette fonction.
- Rien n'est changé en base : ces comptes et leurs droits restent tels quels, et une ligne de Rôles et accès dit combien sont cachés.
- L'établissement Démo avance ses dates chaque nuit (`vitrine.rattraper`), sans mise à jour de l'application.
