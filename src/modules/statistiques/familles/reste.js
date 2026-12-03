// Familles Journal, SOP, Cuisine (écran de cuisine) et Mise en place du
// catalogue des Statistiques : chaque mesure lit un chiffre rendu par la
// fonction de série de son module (serieJournal, serieSop, serieKds,
// serieMep). Sans React ni service. Une tranche vide vaut « n/a ».

import { MODULES_JOURNAL, OPERATIONS_JOURNAL, serieJournal } from '../../journal/serieJournal.js';
import { serieSop } from '../../sop/serieSop.js';
import { serieKds } from '../../kds/serieKds.js';
import { serieService } from '../../caisse/serieService.js';
import { serieMep } from '../../mep/serieMep.js';
import { SANS_PRATICIEN_SPA, serieSpa } from '../../spa/serieSpa.js';
import { serieVentesPos } from '../../pos/lib/serieVentesPos.js';
import { serieCatalogue } from '../../catalogue/serieCatalogue.js';

const sauf = (p, f) => (p.vide ? null : f(p));
const compte = (objet, libelles) => Object.entries(objet || {}).map(([cle, valeur]) => ({ cle, libelle: libelles[cle] || cle, valeur }));

export const familleJournal = {
  id: 'journal',
  libelle: 'Journal d\'activité',
  journee: 'le jour de Zurich de la modification',
  calculer(donnees, tranches) {
    return serieJournal(donnees.lignes, tranches);
  },
  mesures: [
    {
      id: 'journal.entrees', libelle: 'Modifications enregistrées', unite: 'nombre', nature: 'flux',
      valeur: (p) => p.entrees,
      ventilations: [
        { id: 'module', libelle: 'Par module', parts: (p) => compte(p.parModule, MODULES_JOURNAL) },
        { id: 'operation', libelle: 'Par action', parts: (p) => compte(p.parOperation, OPERATIONS_JOURNAL) },
      ],
      phrase: 'Créations, modifications et suppressions relevées par le journal d\'activité : recettes, produits, pertes, inventaires et corrections de la caisse.',
    },
  ],
};

export const familleSop = {
  id: 'sop',
  libelle: 'SOP et checklists',
  journee: 'la date d\'exécution',
  calculer(donnees, tranches) {
    return serieSop(donnees.executions, tranches);
  },
  mesures: [
    {
      id: 'sop.lancees', libelle: 'Exécutions lancées', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.lancees),
      phrase: 'Exécutions de procédures commencées, quel que soit leur sort.',
    },
    {
      id: 'sop.terminees', libelle: 'Exécutions terminées', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.terminees),
      phrase: 'Exécutions validées comme terminées. L\'en-tête des SOP ne compte que les cent dernières exécutions chargées ; ici, toutes.',
    },
    {
      id: 'sop.abandonnees', libelle: 'Exécutions abandonnées', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.abandonnees),
      phrase: 'Exécutions abandonnées en cours de route.',
    },
    {
      id: 'sop.etapes', libelle: 'Étapes cochées', unite: 'pct', nature: 'taux',
      valeur: (p) => p.tauxEtapes,
      phrase: 'Étapes cochées divisées par les étapes des exécutions du pas ; recalculé sur chaque pas.',
    },
  ],
};

export const familleKds = {
  id: 'kds',
  libelle: 'Écran de cuisine',
  journee: 'le jour de Zurich de la fin de la commande',
  calculer(donnees, tranches) {
    return serieKds(donnees.orders, tranches);
  },
  mesures: [
    {
      id: 'kds.terminees', libelle: 'Commandes terminées en cuisine', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.terminees),
      phrase: 'Commandes de l\'écran de cuisine terminées, au jour de leur fin.',
    },
    {
      id: 'kds.duree', libelle: 'Durée d\'une commande en cuisine', unite: 'min', nature: 'taux',
      valeur: (p) => p.dureeMoyenne,
      phrase: 'Minutes entre l\'ouverture du bon et sa fin au passe, en moyenne, la mesure du minuteur d\'un bon ; un bon de la caisse qui tient des suites ne finit qu\'avec la dernière, la durée couvre alors le repas. Le temps de préparation d\'un plat est dans « Préparation et service » ; recalculé sur chaque pas.',
    },
  ],
};

// Préparation et service (02.12.2026) : les plats envoyés depuis la caisse,
// ligne par ligne, de l'envoi en cuisine au plat coché au KDS, puis au
// « Servi » facultatif. Chaque durée n'est mesurée que si ses deux heures
// existent ; le nombre de lignes mesurées est une mesure à part entière.
export const familleService = {
  id: 'service',
  libelle: 'Préparation et service',
  journee: 'le jour de Zurich de l\'envoi en cuisine',
  calculer(donnees, tranches) {
    return serieService(donnees.lignes, tranches);
  },
  mesures: [
    {
      id: 'service.envoyes', libelle: 'Plats envoyés en cuisine', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.envoyees),
      phrase: 'Lignes de caisse parties en cuisine, au jour de leur envoi ; une ligne compte une fois, quelle que soit sa quantité.',
    },
    {
      id: 'service.preparation', libelle: 'Temps de préparation d\'un plat', unite: 'min', nature: 'taux',
      valeur: (p) => sauf(p, (x) => x.preparationMoyenne),
      // Lu par la tuile sur le total de la période : lignes mesurées sur
      // lignes éligibles, à côté de la durée.
      couverture: (p) => (p ? { mesurees: p.preparationsMesurees, eligibles: p.envoyees } : null),
      phrase: 'Minutes entre l\'envoi en cuisine et le plat coché au KDS, en moyenne sur les seules lignes qui portent les deux heures ; recalculé sur chaque pas.',
    },
    {
      id: 'service.preparation_mesurees', libelle: 'Plats mesurés jusqu\'au prêt', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.preparationsMesurees),
      phrase: 'Lignes envoyées dont la cuisine a coché le plat au KDS ; à lire à côté des plats envoyés.',
    },
    {
      id: 'service.preparation_part', libelle: 'Part des plats mesurés jusqu\'au prêt', unite: 'pct', nature: 'taux',
      valeur: (p) => sauf(p, (x) => x.partPreparation),
      phrase: 'Plats mesurés jusqu\'au prêt divisés par les plats envoyés ; recalculé sur chaque pas.',
    },
    {
      id: 'service.attente', libelle: 'Attente entre prêt et servi', unite: 'min', nature: 'taux',
      valeur: (p) => sauf(p, (x) => x.attenteMoyenne),
      couverture: (p) => (p ? { mesurees: p.attentesMesurees, eligibles: p.pretes } : null),
      phrase: 'Minutes entre le plat coché au KDS et le « Servi » confirmé en salle, en moyenne sur les seules lignes qui portent les deux heures. Confirmer « Servi » est facultatif : une ligne sans confirmation reste inconnue ; recalculé sur chaque pas.',
    },
    {
      id: 'service.attente_mesurees', libelle: 'Plats prêts confirmés servis', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.attentesMesurees),
      phrase: 'Lignes prêtes dont la salle a confirmé le service avec son heure ; les confirmations d\'avant le 02.12.2026 n\'en ont pas.',
    },
    {
      id: 'service.attente_part', libelle: 'Part des plats prêts confirmés servis', unite: 'pct', nature: 'taux',
      valeur: (p) => sauf(p, (x) => x.partAttente),
      phrase: 'Plats prêts confirmés servis divisés par les plats prêts ; recalculé sur chaque pas.',
    },
  ],
};

export const familleMep = {
  id: 'mep',
  libelle: 'Mise en place',
  journee: 'la date de service de la liste',
  calculer(donnees, tranches) {
    return serieMep(donnees.listes, tranches);
  },
  mesures: [
    {
      id: 'mep.preparations', libelle: 'Préparations prévues', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.preparations),
      phrase: 'Préparations des listes de mise en place, au jour de service de la liste.',
    },
    {
      id: 'mep.faites', libelle: 'Préparations faites', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.faites),
      phrase: 'Préparations cochées comme faites.',
    },
    {
      id: 'mep.taux', libelle: 'Mise en place faite', unite: 'pct', nature: 'taux',
      valeur: (p) => p.taux,
      phrase: 'Préparations faites divisées par les préparations des listes, comme l\'avancement d\'une liste ; recalculé sur chaque pas.',
    },
  ],
};

// Spa : soins de l'agenda (ni annulés ni absents), durée en cabine, par
// praticien, et bons cadeaux créés. Une tranche sans rendez-vous vaut « n/a ».
// Par praticien : soins ou minutes de chacun, « À attribuer » sans praticien.
const parPraticien = (cle) => ({
  id: 'praticien', libelle: 'Par praticien',
  parts: (p) => Object.entries(p.parPraticien || {}).map(([nom, e]) => ({ cle: nom, libelle: nom, donnee: nom !== SANS_PRATICIEN_SPA, valeur: e[cle] })),
});

export const familleSpa = {
  id: 'spa',
  libelle: 'Spa',
  journee: 'le jour du rendez-vous',
  calculer(donnees, tranches) {
    return serieSpa({ reservations: donnees.reservations, bons: donnees.bons }, tranches);
  },
  mesures: [
    {
      id: 'spa.soins', libelle: 'Soins réalisés ou prévus', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.soins),
      ventilations: [parPraticien('soins')],
      phrase: 'Rendez-vous ni annulés ni absents, au jour du rendez-vous, comme l\'agenda du Spa.',
    },
    {
      id: 'spa.minutes', libelle: 'Minutes en cabine', unite: 'min', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.minutes),
      ventilations: [parPraticien('minutes')],
      phrase: 'Somme des durées des soins ni annulés ni absents.',
    },
    {
      id: 'spa.annules', libelle: 'Soins annulés ou absents', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.annules),
      phrase: 'Rendez-vous annulés, ou dont le client ne s\'est pas présenté.',
    },
    {
      id: 'spa.bons', libelle: 'Bons cadeaux créés', unite: 'nombre', nature: 'flux',
      valeur: (p) => p.bons,
      phrase: 'Bons cadeaux créés, au jour de leur création. Leur valeur est un texte, pas un montant : elle ne s\'additionne pas.',
    },
  ],
};

// Ventes POS (caisse reliée) : quantités et chiffre, par plat, comme le top et
// flop. Une tranche sans vente vaut « n/a ».
const partPlat = (cle) => ([id, x]) => ({ cle: id, libelle: x.nom, donnee: true, valeur: x[cle] });
const parPlatPos = (cle) => [
  { id: 'plat', libelle: 'Par plat, les plus vendus', parts: (p) => Object.entries(p.parPlat || {}).map(partPlat(cle)) },
  { id: 'plat_moins', libelle: 'Par plat, les moins vendus', ordre: 'croissant', parts: (p) => Object.entries(p.parPlat || {}).filter(([, x]) => x.qte > 0).map(partPlat(cle)) },
];

export const familleVentesPos = {
  id: 'pos',
  libelle: 'Ventes POS',
  journee: 'le jour de la vente dans la caisse reliée',
  calculer(donnees, tranches) {
    return serieVentesPos(donnees.ventes, donnees.noms, tranches);
  },
  mesures: [
    {
      id: 'pos.qte', libelle: 'Quantités vendues (caisse reliée)', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.qte),
      ventilations: parPlatPos('qte'),
      phrase: 'Articles vendus dans la caisse reliée, au jour de la vente, comme le top et flop des Ventes POS.',
    },
    {
      id: 'pos.chiffre', libelle: 'Chiffre de la caisse reliée', unite: 'chf', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.chiffre),
      ventilations: parPlatPos('chiffre'),
      phrase: 'Chiffre des articles vendus que rend la caisse reliée, TVA comprise, au jour de la vente.',
    },
  ],
};

// Catalogue : prix d'un produit dans le temps, mesure à choix (un produit à
// la fois), comme l'historique de prix d'un produit du catalogue.
export const familleCatalogue = {
  id: 'catalogue',
  libelle: 'Catalogue produits',
  journee: 'la date du relevé de prix (date de la facture)',
  calculer(donnees, tranches) {
    return serieCatalogue(donnees.releves, tranches).map((p) => ({ ...p, produits: donnees.produits || [] }));
  },
  mesures: [
    {
      id: 'catalogue.prix', libelle: 'Prix d\'un produit du catalogue', unite: 'chf', nature: 'stock',
      choix: {
        libelle: 'Produit du catalogue',
        options: (total) => (total.produits || []).filter((x) => total.parProduit?.[x.id] || x.avecHistorique)
          .map((x) => ({ cle: x.id, libelle: x.nom || x.id })).sort((a, b) => String(a.libelle).localeCompare(String(b.libelle), 'fr')),
      },
      valeur: (p, id) => p.parProduit?.[id]?.prix ?? null,
      phrase: 'Dernier prix unitaire relevé pour le produit choisi dans le pas, comme son historique de prix au catalogue ; un prix ne s\'additionne pas.',
    },
  ],
};
