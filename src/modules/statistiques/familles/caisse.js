// Famille Caisse du catalogue des Statistiques : aucune règle de calcul ici,
// chaque mesure lit un chiffre rendu par serieRapports (calculRapports.js),
// la fonction des Rapports de la caisse. Sans React ni service : importable
// par les tests.
//
// Niveau : la base rend « direction » (tout) ou « cuisine » (plats vendus et
// services), comme pour les onglets des Rapports. Une mesure ou une
// ventilation marquée `niveau: 'direction'` n'existe pas pour le niveau
// cuisine. Une tranche sans aucun ticket vaut « n/a », jamais 0 : l'écran
// d'origine ne liste pas ce jour.

import { serieRapports } from '../../caisse/rapports/calculRapports.js';

const sauf = (p, f) => (p.vide ? null : f(p));
// Bons cadeaux : un pas sans ticket ni mouvement de bon vaut « n/a ».
const bons = (p, f) => (!p.bons || (p.vide && !p.bons.mouvements) ? null : f(p.bons));
const partsTaux = (p, cle) => (p.synthese.parTaux || []).map((t) => ({ cle: `t${t.taux}`, libelle: `${String(t.taux).replace('.', ',')} %`, brut: true, valeur: t[cle] }));

// Par personne, comme l'onglet Personnes des Rapports (niveau direction) :
// `cle` est la colonne de la personne (ttc encaissé, annulationsTtc, remises,
// offertsValeur). Un nom est une donnée, jamais traduit.
const parPersonne = (cle) => ({
  id: 'personne', libelle: 'Par personne', niveau: 'direction',
  parts: (p) => (p.personnes || []).filter((e) => e[cle]).map((e) => ({ cle: e.id || '', libelle: e.nom, donnee: !!e.id, valeur: e[cle] })),
});

// Par produit, comme l'onglet Plats vendus : les plus vendus, ou les moins
// vendus parmi les produits vendus (quantité positive).
const parProduit = (cle) => [
  { id: 'produit', libelle: 'Par produit, les plus vendus', parts: (p) => (p.plats?.lignes || []).map((l) => ({ cle: l.cle, libelle: l.libelle, donnee: true, valeur: l[cle] })) },
  { id: 'produit_moins', libelle: 'Par produit, les moins vendus', ordre: 'croissant', parts: (p) => (p.plats?.lignes || []).filter((l) => l.qte > 0).map((l) => ({ cle: l.cle, libelle: l.libelle, donnee: true, valeur: l[cle] })) },
];

const parService = (cle) => ({
  id: 'service', libelle: 'Par service',
  parts: (p) => [
    { cle: 'midi', libelle: 'Midi', valeur: p.synthese.midi[cle] },
    { cle: 'soir', libelle: 'Soir', valeur: p.synthese.soir[cle] },
  ],
});

export const familleCaisse = {
  id: 'caisse',
  libelle: 'Caisse',
  journee: 'La date retenue est celle de la journée d’exploitation de votre caisse.',
  calculer(donnees, tranches) {
    if (!tranches.length) return [];
    const periode = { type: 'libre', debut: tranches[0].debut, fin: tranches[tranches.length - 1].fin };
    return serieRapports(donnees, periode, tranches);
  },
  mesures: [
    {
      id: 'caisse.ca_ttc', libelle: 'Chiffre d’affaires TVA comprise', unite: 'chf', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.synthese.ttc),
      ventilations: [
        parService('ttc'),
        { id: 'lieu', libelle: 'Sur place ou à emporter', niveau: 'direction', parts: (p) => [
          { cle: 'place', libelle: 'Sur place', valeur: p.synthese.surPlace.ttc },
          { cle: 'emporter', libelle: 'À emporter', valeur: p.synthese.emporter.ttc },
        ] },
        { id: 'taux', libelle: 'Par taux de TVA', niveau: 'direction', parts: (p) => partsTaux(p, 'ttc') },
        { id: 'origine', libelle: 'Par origine du ticket', niveau: 'direction', parts: (p) => (p.clients ? [
          { cle: 'reservation', libelle: 'Réservation', valeur: p.clients.reservation.ttc },
          { cle: 'passage', libelle: 'Passage', valeur: p.clients.passage.ttc },
          { cle: 'direct', libelle: 'Vente directe', valeur: p.clients.direct.ttc },
        ] : []) },
      ],
      phrase: 'Retrouvez vos ventes encaissées TTC, après déduction des annulations. Les tickets de test sont exclus.',
    },
    {
      id: 'caisse.ca_ht', libelle: 'Chiffre d\'affaires hors TVA', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => sauf(p, (x) => x.synthese.ht),
      phrase: 'Retrouvez votre chiffre d’affaires en caisse après déduction de la TVA.',
    },
    {
      id: 'caisse.tva', libelle: 'TVA de la caisse', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => sauf(p, (x) => x.synthese.tva),
      ventilations: [{ id: 'taux', libelle: 'Par taux de TVA', parts: (p) => partsTaux(p, 'tva') }],
      phrase: 'Jouanet arrondit la TVA par ticket et par taux avant de l’additionner.',
    },
    {
      id: 'caisse.ventes', libelle: 'Ventes encaissées', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => sauf(p, (x) => x.synthese.ventesTtc),
      ventilations: [parPersonne('ttc')],
      phrase: 'Total TTC avant annulations. Chaque ticket est attribué à la personne qui l’a encaissé.',
    },
    {
      id: 'caisse.annulations_ttc', libelle: 'Annulations en montant', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => sauf(p, (x) => x.synthese.annulationsTtc),
      ventilations: [parPersonne('annulationsTtc')],
      phrase: 'Les annulations comptent TTC à leur date. Elles sont attribuées à la personne qui les fait.',
    },
    {
      id: 'caisse.abandons', libelle: 'Tickets abandonnés', unite: 'nombre', nature: 'flux', niveau: 'direction',
      valeur: (p) => (p.ecarts ? (p.ecarts.abandons.nombre || (p.vide ? null : 0)) : null),
      phrase: 'Voyez combien de tickets ont été annulés avant l’encaissement.',
    },
    {
      id: 'caisse.abandons_ttc', libelle: 'Montant des tickets abandonnés', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => (p.ecarts ? (p.ecarts.abandons.nombre ? p.ecarts.abandons.montant : (p.vide ? null : 0)) : null),
      phrase: 'Retrouvez la valeur des articles des tickets abandonnés avant l’encaissement.',
    },
    {
      id: 'caisse.tickets', libelle: 'Tickets encaissés', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.synthese.tickets),
      phrase: 'Ce total comprend tous les tickets encaissés, même ceux que vous avez annulés ensuite.',
    },
    {
      id: 'caisse.annulations', libelle: 'Tickets annulés', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.synthese.annulations),
      phrase: 'Chaque annulation compte le jour où vous la faites.',
    },
    {
      id: 'caisse.couverts', libelle: 'Couverts de la caisse', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.synthese.couverts),
      phrase: 'Retrouvez les couverts des tickets encaissés, une fois les annulations déduites.',
    },
    {
      id: 'caisse.ticket_moyen', libelle: 'Ticket moyen', unite: 'chf', nature: 'taux', niveau: 'direction',
      valeur: (p) => p.synthese.ticketMoyen,
      phrase: 'Divisez votre chiffre d’affaires TTC par le nombre de tickets.',
    },
    {
      id: 'caisse.par_couvert', libelle: 'Chiffre par couvert', unite: 'chf', nature: 'taux', niveau: 'direction',
      valeur: (p) => p.synthese.parCouvert,
      phrase: 'Divisez votre chiffre d’affaires TTC par le nombre de couverts.',
    },
    {
      id: 'caisse.net_encaisse', libelle: 'Net encaissé', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => (p.vide || !p.moyens ? null : p.moyens.net),
      ventilations: [{ id: 'moyen', libelle: 'Par moyen de paiement', parts: (p) => (p.moyens ? p.moyens.lignes.map((l) => ({ cle: `${l.moyen}|${l.libelle}|${l.mode || ''}`, libelle: l.nom, valeur: l.net })) : []) }],
      phrase: 'Comparez les moyens de paiement après déduction des annulations et des pourboires.',
    },
    {
      id: 'caisse.pourboires', libelle: 'Pourboires', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => (p.vide || !p.moyens ? null : p.moyens.pourboires),
      phrase: 'Retrouvez les pourboires saisis à l’encaissement. Ils ne sont pas inclus dans votre chiffre d’affaires.',
    },
    {
      id: 'caisse.ecarts_caisse', libelle: 'Écarts de caisse', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => (p.ecartsCaisse && p.ecartsCaisse.lignes.length ? p.ecartsCaisse.total : null),
      phrase: 'Comparez les espèces comptées et attendues à la dernière clôture du jour.',
    },
    // Bons cadeaux (19.11.2026) : le registre des bons, hors chiffre
    // d'affaires (bonsCadeaux de calculRapports.js), au jour d'exploitation.
    {
      id: 'caisse.bons_vendus', libelle: 'Bons cadeaux vendus', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => bons(p, (b) => b.vendus.montant),
      ventilations: [{ id: 'moyen', libelle: 'Par moyen de paiement', parts: (p) => (p.bons ? p.bons.vendus.moyens.map((l) => ({ cle: `${l.moyen}|${l.libelle}`, libelle: l.nom, valeur: l.montant })) : []) }],
      phrase: "Retrouvez la valeur des bons vendus à la date de vente. Ce montant n’entre pas dans votre chiffre d’affaires.",
    },
    {
      id: 'caisse.bons_vendus_nombre', libelle: 'Nombre de bons cadeaux vendus', unite: 'nombre', nature: 'flux', niveau: 'direction',
      valeur: (p) => bons(p, (b) => b.vendus.nombre),
      phrase: 'Les bons vendus en caisse sont comptés le jour de la vente.',
    },
    {
      id: 'caisse.bons_depenses', libelle: 'Bons cadeaux dépensés', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => bons(p, (b) => b.depenses),
      phrase: 'Retrouvez les montants réglés avec des bons, une fois les annulations déduites.',
    },
    {
      id: 'caisse.bons_rendus', libelle: 'Bons cadeaux remboursés', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => bons(p, (b) => b.rendus.montant),
      phrase: "Vous retrouvez les bons remboursés avant utilisation à la date du remboursement.",
    },
    {
      id: 'caisse.bons_circulation', libelle: 'Bons cadeaux en circulation', unite: 'chf', nature: 'stock', niveau: 'direction',
      valeur: (p) => (p.bons ? p.bons.circulation : null),
      phrase: 'Voyez combien vos clients peuvent encore dépenser avec leurs bons à la fin de la période.',
    },
    {
      id: 'caisse.plats_qte', libelle: 'Plats vendus', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.plats.qte),
      ventilations: [{ id: 'categorie', libelle: 'Par catégorie de caisse', parts: (p) => p.plats.categories.map((c) => ({ cle: c.nom, libelle: c.nom, donnee: true, valeur: c.qte })) }, ...parProduit('qte')],
      phrase: 'Retrouvez les quantités vendues, articles offerts compris et annulations déduites.',
    },
    {
      id: 'caisse.plats_ttc', libelle: 'Chiffre des plats', unite: 'chf', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.plats.ttc),
      ventilations: [{ id: 'categorie', libelle: 'Par catégorie de caisse', parts: (p) => p.plats.categories.map((c) => ({ cle: c.nom, libelle: c.nom, donnee: true, valeur: c.ttc })) }, ...parProduit('ttc')],
      phrase: 'Retrouvez le montant TTC de tous les articles vendus.',
    },
    {
      id: 'caisse.remises', libelle: 'Remises accordées', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => (p.vide || !p.ecarts ? null : p.ecarts.remises.montant),
      ventilations: [parPersonne('remises')],
      phrase: 'Voyez combien vous avez accordé de remises sur les tickets encaissés.',
    },
    {
      id: 'caisse.offerts', libelle: 'Offerts', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => (p.vide || !p.ecarts ? null : p.ecarts.offerts.montant),
      ventilations: [parPersonne('offertsValeur')],
      phrase: 'Retrouvez la valeur des articles offerts au prix que vous auriez facturé.',
    },
    {
      id: 'caisse.duree_table', libelle: 'Durée moyenne d\'une table', unite: 'min', nature: 'taux',
      valeur: (p) => p.dureeMoyenneMin,
      phrase: 'Pour vos ventes à table, le délai court de l’ouverture du ticket à son encaissement.',
    },
  ],
};
