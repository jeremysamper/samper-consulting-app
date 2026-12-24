// Familles Marges (Comptabilité) et Chiffrage (Cartes & Recettes) du catalogue
// des Statistiques : des valeurs d'aujourd'hui (nature 'etat'), aux prix et
// coûts actuels, sans série dans le temps. Chaque mesure lit une ligne rendue
// par etatMarges (comptabilite/serieMarges.js) ou etatChiffrage
// (consultant-tools/serieChiffrage.js), sur chiffrerCarte et chiffrerFiche.
// Sans React ni service.
//
// Une mesure état déclare `categories` (genre de ses catégories : deux mesures
// ne se tracent ensemble que sur les mêmes), `lignes(point, choix)` (une ligne
// par plat ou par fiche) et, comme la carte des Marges, `total` (la ligne
// « un plat de chaque »). Un food cost est un rapport entre 0 et 1 (unité
// 'pct'). Une valeur que l'écran ne chiffre pas (plat sans fiche, sans prix)
// vaut « n/a », jamais 0.

import { BASE_FOOD_COST, motFoodCost, niveauFoodCost } from '../../../utils/chiffrage.js';
import { etatMarges, PHRASE_MARGES } from '../../comptabilite/serieMarges.js';
import { etatChiffrage } from '../../consultant-tools/serieChiffrage.js';
import { carnetsAVenir } from '../../previsions/rapport/computeReservationStats.js';

const pct = (v) => (v == null ? null : v / 100);

// Food cost dans un tableau dense : le mot du niveau à côté du chiffre (le
// seuil vit dans src/utils/chiffrage.js ; la valeur est ici un rapport entre 0
// et 1) et, sous le tableau, la base du calcul. La couleur ne porte pas seule
// le sens.
//   mot(valeur) → { texte, ton } | null ; note : phrase écrite sous le tableau.
export const motRapportFoodCost = (v) => {
  const ton = typeof v === 'number' ? niveauFoodCost(v * 100) : null;
  return ton ? { texte: motFoodCost(v * 100), ton } : null;
};
const avecNiveau = (mesure, note) => ({ ...mesure, mot: motRapportFoodCost, note });
const instantane = (calculer) => (donnees, tranches, ctx) => {
  const point = calculer(donnees, ctx);
  return (tranches || []).map(() => point);
};

// Carte choisie (partagée par les quatre mesures de carte) ; la première
// visible à défaut, comme l'écran.
const choixCarte = { cle: 'marges_carte', libelle: 'Carte', options: (p) => (p.cartes || []).map((x) => ({ cle: x.carte.id, libelle: x.carte.nom || x.carte.id })) };
const calculDe = (p, id) => ((p.cartes || []).find((x) => x.carte.id === id) || (p.cartes || [])[0] || null)?.calcul || null;
const mesureCarte = (id, libelle, unite, lire, total, phrase) => ({
  id, libelle, unite, nature: 'etat', categories: 'plats_carte', libelleCategories: 'Plat', libelleTotal: 'Un plat de chaque',
  choix: choixCarte,
  valeur: (p, carte) => { const c = calculDe(p, carte); return c ? total(c) : null; },
  lignes: (p, carte) => (calculDe(p, carte)?.plats || []).map((l) => ({ cle: l.plat.id, libelle: l.plat.nom, valeur: lire(l) })),
  total: (p, carte) => { const c = calculDe(p, carte); return c ? total(c) : null; },
  phrase,
});
const mesureFiche = (id, libelle, unite, lire, categories, phrase) => ({
  id, libelle, unite, nature: 'etat', categories, libelleCategories: 'Fiche',
  valeur: () => null,
  lignes: (p) => (p.fiches || []).map(({ r, c }) => ({ cle: r.id, libelle: r.nom, valeur: lire(r, c) })),
  phrase,
});

// Carnet à venir du rapport des réservations (S3) : couverts déjà réservés pour
// les 7, 14 et 30 prochains jours, ce qui l'était à la date comparable (celle
// de la comparaison de la vue, comme le rapport) et la variation.
const ligneCarnet = (lire) => (p) => (p.carnets || []).map((c) => ({ cle: String(c.jours), libelle: `${c.jours} jours`, valeur: lire(c) }));
const mesureCarnet = (id, libelle, unite, lire, phrase) => ({
  id, libelle, unite, nature: 'etat', categories: 'horizons_carnet', libelleCategories: 'Horizon', valeur: () => null, lignes: ligneCarnet(lire), phrase,
});
export const familleCarnet = {
  id: 'carnet',
  libelle: 'Carnet à venir',
  journee: 'Vous voyez les réservations déjà enregistrées aujourd’hui pour les jours à venir.',
  calculer: instantane((d, ctx) => ({
    carnets: carnetsAVenir({ lignes: d.lignes, aujourdhui: ctx?.aujourdhui, reference: ctx?.reference, service: ctx?.filtres?.service || 'tous', parametres: d.parametres }),
    avecReference: !!ctx?.reference && ctx.reference !== ctx.aujourdhui,
  })),
  mesures: [
    mesureCarnet('carnet.couverts', 'Couverts au carnet', 'nombre', (c) => c.actuel,
      'Retrouvez le nombre de couverts déjà réservés pour les prochains jours, demandes comprises.'),
    mesureCarnet('carnet.avant', 'Couverts au carnet à la date comparable', 'nombre', (c) => c.avant,
      'Comparez les couverts déjà réservés à la date de référence sur une durée identique.'),
    mesureCarnet('carnet.variation', 'Variation du carnet', 'pct', (c) => pct(c.variation),
      'L’écart entre les deux dates s’affiche en pourcentage. Si la comparaison est impossible, vous verrez « n/a ».'),
  ],
};

export const familleMarges = {
  id: 'marges',
  libelle: 'Marges',
  journee: 'Le calcul utilise vos prix et vos coûts d’aujourd’hui.',
  calculer: instantane((d, ctx) => etatMarges({ ...d, consultant: ctx?.role === 'consultant' })),
  mesures: [
    mesureCarte('marges.carte_prix', 'Prix de vente des plats', 'chf', (l) => l.prix, (c) => c.prix,
      'Retrouvez le prix de vente TTC de chaque plat. « Un plat de chaque » additionne tous ces prix.'),
    mesureCarte('marges.carte_cout', 'Coût matière des plats', 'chf', (l) => l.cout, (c) => c.cout,
      'Le coût par portion reprend le prix du catalogue. À défaut, il utilise celui de la fiche.'),
    avecNiveau(mesureCarte('marges.carte_food_cost', 'Food cost des plats', 'pct', (l) => pct(l.foodCost), (c) => pct(c.foodCost),
      'Divisez le coût matière par le prix de vente. Chaque plat de la carte compte une fois, indépendamment des ventes.'), PHRASE_MARGES),
    mesureCarte('marges.carte_marge', 'Marge des plats', 'chf', (l) => l.marge, (c) => c.marge,
      'Marge par plat = prix de vente moins coût matière. Sans fiche ou sans prix, Jouanet affiche « n/a ».'),
    mesureFiche('marges.fiche_prix', 'Prix de vente des fiches', 'chf', (r) => Number(r.prixVente), 'fiches_marges',
      'Retrouvez le prix de vente renseigné sur votre fiche. Les fiches archivées sont exclues.'),
    mesureFiche('marges.fiche_cout', 'Coût par portion des fiches', 'chf', (r, c) => c.coutPortion, 'fiches_marges',
      'Divisez le coût matière de votre fiche par le nombre de portions qu’elle prévoit.'),
    avecNiveau(mesureFiche('marges.fiche_food_cost', 'Food cost des fiches', 'pct', (r, c) => pct(c.foodCost), 'fiches_marges',
      'Divisez le coût par portion par le prix de vente indiqué sur la fiche.'), BASE_FOOD_COST),
    mesureFiche('marges.fiche_marge', 'Marge brute des fiches', 'chf', (r, c) => c.margeBrute, 'fiches_marges',
      'Retirez le coût d’une portion de votre prix de vente.'),
  ],
};

export const familleChiffrage = {
  id: 'chiffrage',
  libelle: 'Chiffrage (Cartes & Recettes)',
  journee: 'Le calcul utilise vos prix et vos coûts d’aujourd’hui.',
  calculer: instantane((d) => ({ fiches: etatChiffrage(d) })),
  mesures: [
    mesureFiche('chiffrage.cout_matiere', 'Coût matière d\'une fiche', 'chf', (r, c) => c.coutMatiere, 'fiches_chiffrage',
      'Total des ingrédients aux prix du catalogue. Si un prix manque, celui de la fiche le remplace.'),
    mesureFiche('chiffrage.cout_portion', 'Coût par portion', 'chf', (r, c) => c.coutPortion, 'fiches_chiffrage',
      'Divisez le coût matière total par le nombre de portions de la fiche.'),
    mesureFiche('chiffrage.prix', 'Prix de vente d\'une fiche', 'chf', (r) => (Number(r.prixVente) > 0 ? Number(r.prixVente) : null), 'fiches_chiffrage',
      'Retrouvez le prix de vente que vous avez saisi sur la fiche. S’il manque, vous verrez « n/a ».'),
    avecNiveau(mesureFiche('chiffrage.food_cost', 'Food cost d\'une fiche', 'pct', (r, c) => pct(c.foodCost), 'fiches_chiffrage',
      'Le calcul divise le coût d’une portion par son prix de vente. Sans prix, vous verrez « n/a ».'), BASE_FOOD_COST),
    mesureFiche('chiffrage.marge', 'Marge brute par portion', 'chf', (r, c) => (Number(r.prixVente) > 0 ? c.margeBrute : null), 'fiches_chiffrage',
      'Retirez le coût d’une portion du prix de vente. Sans prix, vous verrez « n/a ».'),
  ],
};
