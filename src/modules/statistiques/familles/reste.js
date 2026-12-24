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
import { serieCatalogue } from '../../catalogue/serieCatalogue.js';

const sauf = (p, f) => (p.vide ? null : f(p));
const compte = (objet, libelles) => Object.entries(objet || {}).map(([cle, valeur]) => ({ cle, libelle: libelles[cle] || cle, valeur }));

export const familleJournal = {
  id: 'journal',
  libelle: 'Journal d\'activité',
  journee: 'Jouanet retient la date de la modification, à l’heure de Zurich.',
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
      phrase: 'Retrouvez les créations, modifications et suppressions consignées dans le journal d’activité.',
    },
  ],
};

export const familleSop = {
  id: 'sop',
  libelle: 'SOP et checklists',
  journee: 'Le calcul retient la date d’exécution de la procédure.',
  calculer(donnees, tranches) {
    return serieSop(donnees.executions, tranches);
  },
  mesures: [
    {
      id: 'sop.lancees', libelle: 'Exécutions lancées', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.lancees),
      phrase: 'Voyez combien de procédures votre équipe a commencées.',
    },
    {
      id: 'sop.terminees', libelle: 'Exécutions terminées', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.terminees),
      phrase: 'Nombre de procédures que votre équipe a terminées.',
    },
    {
      id: 'sop.abandonnees', libelle: 'Exécutions abandonnées', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.abandonnees),
      phrase: 'Repérez les procédures que votre équipe a commencées puis abandonnées.',
    },
    {
      id: 'sop.etapes', libelle: 'Étapes cochées', unite: 'pct', nature: 'taux',
      valeur: (p) => p.tauxEtapes,
      phrase: 'Divisez le nombre d’étapes cochées par le nombre total d’étapes.',
    },
  ],
};

export const familleKds = {
  id: 'kds',
  libelle: 'Écran de cuisine',
  journee: 'Jouanet retient la date de fin de la commande, à l’heure de Zurich.',
  calculer(donnees, tranches) {
    return serieKds(donnees.orders, tranches);
  },
  mesures: [
    {
      id: 'kds.terminees', libelle: 'Commandes terminées en cuisine', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.terminees),
      phrase: 'Retrouvez les commandes que votre équipe a terminées sur l’écran de cuisine.',
    },
    {
      id: 'kds.duree', libelle: 'Durée d’une commande en cuisine', unite: 'min', nature: 'taux',
      valeur: (p) => p.dureeMoyenne,
      phrase: 'Durée moyenne en minutes de l’ouverture du bon à sa fin au passe. Pour plusieurs services, le calcul couvre tout le repas.',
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
  journee: 'Jouanet retient la date de l’envoi en cuisine, à l’heure de Zurich.',
  calculer(donnees, tranches) {
    return serieService(donnees.lignes, tranches);
  },
  mesures: [
    {
      id: 'service.envoyes', libelle: 'Plats envoyés en cuisine', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.envoyees),
      phrase: 'Retrouvez les lignes transmises à la cuisine par la caisse, le jour de leur envoi.',
    },
    {
      id: 'service.preparation', libelle: 'Temps de préparation d’un plat', unite: 'min', nature: 'taux',
      valeur: (p) => sauf(p, (x) => x.preparationMoyenne),
      // Lu par la tuile sur le total de la période : lignes mesurées sur
      // lignes éligibles, à côté de la durée.
      couverture: (p) => (p ? { mesurees: p.preparationsMesurees, eligibles: p.envoyees } : null),
      phrase: 'Minutes écoulées en moyenne entre l’envoi en cuisine et le statut « Prêt » sur le KDS.',
    },
    {
      id: 'service.preparation_mesurees', libelle: 'Plats mesurés jusqu\'au prêt', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.preparationsMesurees),
      phrase: 'Retrouvez les plats envoyés en cuisine puis marqués comme prêts sur le KDS.',
    },
    {
      id: 'service.preparation_part', libelle: 'Part des plats mesurés jusqu’au prêt', unite: 'pct', nature: 'taux',
      valeur: (p) => sauf(p, (x) => x.partPreparation),
      phrase: 'Divisez le nombre de plats marqués comme prêts par le nombre de plats envoyés.',
    },
    {
      id: 'service.attente', libelle: 'Attente entre prêt et servi', unite: 'min', nature: 'taux',
      valeur: (p) => sauf(p, (x) => x.attenteMoyenne),
      couverture: (p) => (p ? { mesurees: p.attentesMesurees, eligibles: p.pretes } : null),
      phrase: 'Délai moyen en minutes entre « Prêt » et « Servi ». Seuls les plats confirmés par la salle comptent.',
    },
    {
      id: 'service.attente_mesurees', libelle: 'Plats prêts confirmés servis', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.attentesMesurees),
      phrase: 'Retrouvez les plats prêts dont la salle a confirmé le service depuis le 02.12.2026.',
    },
    {
      id: 'service.attente_part', libelle: 'Part des plats prêts confirmés servis', unite: 'pct', nature: 'taux',
      valeur: (p) => sauf(p, (x) => x.partAttente),
      phrase: 'Divisez le nombre de plats confirmés servis par le nombre de plats prêts.',
    },
  ],
};

export const familleMep = {
  id: 'mep',
  libelle: 'Mise en place',
  journee: 'Le calcul retient la date de service de votre liste.',
  calculer(donnees, tranches) {
    return serieMep(donnees.listes, tranches);
  },
  mesures: [
    {
      id: 'mep.preparations', libelle: 'Préparations prévues', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.preparations),
      phrase: 'Retrouvez vos préparations de mise en place à la date du service.',
    },
    {
      id: 'mep.faites', libelle: 'Préparations faites', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.faites),
      phrase: 'Voyez quelles préparations ont été cochées comme faites.',
    },
    {
      id: 'mep.taux', libelle: 'Mise en place faite', unite: 'pct', nature: 'taux',
      valeur: (p) => p.taux,
      phrase: 'Divisez le nombre de préparations réalisées par le nombre de préparations prévues.',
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
  journee: 'Le calcul retient la date du rendez-vous.',
  calculer(donnees, tranches) {
    return serieSpa({ reservations: donnees.reservations, bons: donnees.bons }, tranches);
  },
  mesures: [
    {
      id: 'spa.soins', libelle: 'Soins réalisés ou prévus', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.soins),
      ventilations: [parPraticien('soins')],
      phrase: 'Retrouvez les rendez-vous du spa, hors annulations et clients absents.',
    },
    {
      id: 'spa.minutes', libelle: 'Minutes en cabine', unite: 'min', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.minutes),
      ventilations: [parPraticien('minutes')],
      phrase: 'Additionnez les durées des soins, en excluant les annulations et les absences.',
    },
    {
      id: 'spa.annules', libelle: 'Soins annulés ou absents', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.annules),
      phrase: 'Retrouvez les rendez-vous annulés et ceux auxquels le client ne s’est pas présenté.',
    },
    {
      id: 'spa.bons', libelle: 'Bons cadeaux créés', unite: 'nombre', nature: 'flux',
      valeur: (p) => p.bons,
      phrase: 'Vous voyez le nombre de bons cadeaux créés, quelle que soit leur valeur.',
    },
  ],
};

// Catalogue : prix d'un produit dans le temps, mesure à choix (un produit à
// la fois), comme l'historique de prix d'un produit du catalogue.
export const familleCatalogue = {
  id: 'catalogue',
  libelle: 'Catalogue produits',
  journee: 'Le calcul retient la date du relevé de prix, qui correspond à celle de la facture.',
  calculer(donnees, tranches) {
    return serieCatalogue(donnees.releves, tranches).map((p) => ({ ...p, produits: donnees.produits || [] }));
  },
  mesures: [
    {
      id: 'catalogue.prix', libelle: 'Prix d’un produit du catalogue', unite: 'chf', nature: 'stock',
      choix: {
        libelle: 'Produit du catalogue',
        options: (total) => (total.produits || []).filter((x) => total.parProduit?.[x.id] || x.avecHistorique)
          .map((x) => ({ cle: x.id, libelle: x.nom || x.id })).sort((a, b) => String(a.libelle).localeCompare(String(b.libelle), 'fr')),
      },
      valeur: (p, id) => p.parProduit?.[id]?.prix ?? null,
      phrase: 'Retrouvez le dernier prix relevé par unité pour le produit que vous avez choisi.',
    },
  ],
};
