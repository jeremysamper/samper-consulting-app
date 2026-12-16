# Woodland Village, QR permanents, 16.12.2026

Brief du lot 1 des QR permanents (décisions Q-1 à Q-3 et Q-12). À jouer après
`20261216_qr_permanents.sql`.

## Ce que fait `01-apply.sql`

- Espace public `woodland` pour `etab-2`, site officiel `https://woodlandvillage.ch/`.
- Lien `carte` (nom « Carte ») et lien `reservation` (nom « Réservation »), tous
  deux vers `https://woodlandvillage.ch/woodlandvillage-restaurant/`. La carte y
  mène en attendant la carte digitale (lot 3) : c'est la seule page du site qui
  montre la carte d'automne.
- Adresses imprimées : `https://jouanet.com/q/woodland/carte` et
  `https://jouanet.com/q/woodland/reservation`.

Idempotent, sans remplacement : une ligne déjà là garde sa valeur, une
destination changée depuis l'écran n'est jamais écrasée. Refus si `etab-2`
n'est pas Woodland Village ou si l'espace `woodland` appartient à une autre
maison. L'historique reçoit deux lignes « creation » avec `par` nul (mise en
place hors API).

## Vérification

`02-verification.sql`, lecture seule : `qr_resoudre(..., false)` ne compte rien.

## Essai

Sur base jetable avec la migration : `supabase/essais/20261216_qr_permanents.sql`,
section 8 (refus sans Woodland, deux passages, destination changée gardée,
retour arrière puis reprise).

## Retour arrière

`99-rollback.sql` retire les deux liens et l'espace. Une fois les QR imprimés,
ne jamais le jouer : désactiver le lien depuis l'écran des QR à la place.
