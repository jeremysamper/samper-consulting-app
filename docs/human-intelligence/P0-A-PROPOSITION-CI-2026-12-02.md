# Proposition de CI GitHub (lot P0-A)

Statut : proposition seulement. Rien n'est activé. Aucune protection de branche n'est modifiée. Aucun service payant n'est ajouté.

## But

Rejouer sur GitHub, à chaque push et à chaque pull request, ce qui est vérifié aujourd'hui à la main avant un push : lint, tests unitaires, build, droits d'accès sur une base jetable, parcours dans le navigateur.

## Coût

GitHub Actions est inclus dans le plan gratuit (2 000 minutes par mois pour un dépôt privé). Une exécution complète est estimée à 8 à 12 minutes, dont 3 à 5 pour démarrer la base locale dans le runner. Soit environ 150 à 250 exécutions par mois avant de dépasser le quota gratuit. Au-delà, GitHub bloque les exécutions au lieu de facturer, tant qu'aucune limite de dépense n'est fixée.

## Fichier proposé

À poser plus tard dans `.github/workflows/verifications.yml`, après validation :

```yaml
name: Vérifications
on:
  pull_request:
  push:
    branches: [main]
jobs:
  verifications:
    runs-on: ubuntu-latest
    timeout-minutes: 25
    env:
      SUPABASE_PROJECT_ID: samper-hi-local
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npm run lint
      - run: npm run test:unit
      - run: npm run build
      - run: npm run db:local
      - run: npm run db:reset:local
      - run: npm run db:comparer-schema
      - run: npm run test:rls
      - run: npx playwright install --with-deps chromium
      - run: npm run test:e2e
      - if: failure()
        uses: actions/upload-artifact@v4
        with:
          name: resultats-e2e
          path: devenv/.resultats-e2e/
          retention-days: 7
```

## Ce que la CI ne doit jamais avoir

- Aucun secret Supabase, Vercel ou fournisseur dans les secrets du dépôt pour ce workflow : la base est créée dans le runner et détruite avec lui.
- Aucune étape `supabase link`, `db push`, `functions deploy` ou `vercel deploy`. La garde les refuse déjà, la CI ne doit pas non plus les écrire.

## Points à trancher avant activation

1. Rendre ce workflow obligatoire pour fusionner sur `main` (protection de branche) : décision du fondateur, hors P0-A.
2. Le workflow tourne avec la date du jour : le test de pointage est sauté les jours où aucun persona d'Alpha ne travaille. Ce saut est visible dans le rapport.
3. Le build de Vercel et celui de la CI sont indépendants : la CI ne remplace pas la vérification de la preview avant un push.
