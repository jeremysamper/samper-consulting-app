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
  journee: 'le jour d\'exploitation de la caisse',
  calculer(donnees, tranches) {
    if (!tranches.length) return [];
    const periode = { type: 'libre', debut: tranches[0].debut, fin: tranches[tranches.length - 1].fin };
    return serieRapports(donnees, periode, tranches);
  },
  mesures: [
    {
      id: 'caisse.ca_ttc', libelle: 'Chiffre d\'affaires TVA comprise', unite: 'chf', nature: 'flux',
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
      phrase: 'Ventes encaissées, TVA comprise, annulations déduites. Tickets de test exclus.',
    },
    {
      id: 'caisse.ca_ht', libelle: 'Chiffre d\'affaires hors TVA', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => sauf(p, (x) => x.synthese.ht),
      phrase: 'Chiffre d\'affaires de la caisse, TVA déduite.',
    },
    {
      id: 'caisse.tva', libelle: 'TVA de la caisse', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => sauf(p, (x) => x.synthese.tva),
      ventilations: [{ id: 'taux', libelle: 'Par taux de TVA', parts: (p) => partsTaux(p, 'tva') }],
      phrase: 'TVA de tous les tickets, arrondie par ticket et par taux.',
    },
    {
      id: 'caisse.ventes', libelle: 'Ventes encaissées', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => sauf(p, (x) => x.synthese.ventesTtc),
      ventilations: [parPersonne('ttc')],
      phrase: 'Tickets encaissés, TVA comprise, avant les annulations. Attribués à la personne qui encaisse.',
    },
    {
      id: 'caisse.annulations_ttc', libelle: 'Annulations en montant', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => sauf(p, (x) => x.synthese.annulationsTtc),
      ventilations: [parPersonne('annulationsTtc')],
      phrase: 'Tickets annulés, TVA comprise, au jour de l\'annulation. Attribués à la personne qui annule.',
    },
    {
      id: 'caisse.abandons', libelle: 'Tickets abandonnés', unite: 'nombre', nature: 'flux', niveau: 'direction',
      valeur: (p) => (p.ecarts ? (p.ecarts.abandons.nombre || (p.vide ? null : 0)) : null),
      phrase: 'Tickets annulés avant l\'encaissement.',
    },
    {
      id: 'caisse.abandons_ttc', libelle: 'Montant des tickets abandonnés', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => (p.ecarts ? (p.ecarts.abandons.nombre ? p.ecarts.abandons.montant : (p.vide ? null : 0)) : null),
      phrase: 'Valeur des lignes des tickets abandonnés avant encaissement.',
    },
    {
      id: 'caisse.tickets', libelle: 'Tickets encaissés', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.synthese.tickets),
      phrase: 'Tickets encaissés, y compris ceux annulés ensuite.',
    },
    {
      id: 'caisse.annulations', libelle: 'Tickets annulés', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.synthese.annulations),
      phrase: 'Nombre d\'annulations, comptées le jour où elles sont faites.',
    },
    {
      id: 'caisse.couverts', libelle: 'Couverts de la caisse', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.synthese.couverts),
      phrase: 'Couverts des tickets encaissés, annulations déduites.',
    },
    {
      id: 'caisse.ticket_moyen', libelle: 'Ticket moyen', unite: 'chf', nature: 'taux', niveau: 'direction',
      valeur: (p) => p.synthese.ticketMoyen,
      phrase: 'Chiffre d\'affaires TVA comprise divisé par le nombre de tickets.',
    },
    {
      id: 'caisse.par_couvert', libelle: 'Chiffre par couvert', unite: 'chf', nature: 'taux', niveau: 'direction',
      valeur: (p) => p.synthese.parCouvert,
      phrase: 'Chiffre d\'affaires TVA comprise divisé par le nombre de couverts.',
    },
    {
      id: 'caisse.net_encaisse', libelle: 'Net encaissé', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => (p.vide || !p.moyens ? null : p.moyens.net),
      ventilations: [{ id: 'moyen', libelle: 'Par moyen de paiement', parts: (p) => (p.moyens ? p.moyens.lignes.map((l) => ({ cle: `${l.moyen}|${l.libelle}|${l.mode || ''}`, libelle: l.nom, valeur: l.net })) : []) }],
      phrase: 'Montants encaissés par moyen de paiement, annulations déduites, sans les pourboires.',
    },
    {
      id: 'caisse.pourboires', libelle: 'Pourboires', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => (p.vide || !p.moyens ? null : p.moyens.pourboires),
      phrase: 'Pourboires saisis à l\'encaissement, hors chiffre d\'affaires.',
    },
    {
      id: 'caisse.ecarts_caisse', libelle: 'Écarts de caisse', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => (p.ecartsCaisse && p.ecartsCaisse.lignes.length ? p.ecartsCaisse.total : null),
      phrase: 'Écart entre les espèces comptées et attendues, à la dernière clôture du jour.',
    },
    // Bons cadeaux (19.11.2026) : le registre des bons, hors chiffre
    // d'affaires (bonsCadeaux de calculRapports.js), au jour d'exploitation.
    {
      id: 'caisse.bons_vendus', libelle: 'Bons cadeaux vendus', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => bons(p, (b) => b.vendus.montant),
      ventilations: [{ id: 'moyen', libelle: 'Par moyen de paiement', parts: (p) => (p.bons ? p.bons.vendus.moyens.map((l) => ({ cle: `${l.moyen}|${l.libelle}`, libelle: l.nom, valeur: l.montant })) : []) }],
      phrase: "Valeur des bons vendus, au jour de la vente. Hors chiffre d'affaires.",
    },
    {
      id: 'caisse.bons_vendus_nombre', libelle: 'Nombre de bons cadeaux vendus', unite: 'nombre', nature: 'flux', niveau: 'direction',
      valeur: (p) => bons(p, (b) => b.vendus.nombre),
      phrase: 'Bons vendus à la caisse, au jour de la vente.',
    },
    {
      id: 'caisse.bons_depenses', libelle: 'Bons cadeaux dépensés', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => bons(p, (b) => b.depenses),
      phrase: 'Montants payés avec des bons, annulations déduites.',
    },
    {
      id: 'caisse.bons_rendus', libelle: 'Bons cadeaux remboursés', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => bons(p, (b) => b.rendus.montant),
      phrase: "Bons remboursés avant usage, au jour du remboursement.",
    },
    {
      id: 'caisse.bons_circulation', libelle: 'Bons cadeaux en circulation', unite: 'chf', nature: 'stock', niveau: 'direction',
      valeur: (p) => (p.bons ? p.bons.circulation : null),
      phrase: 'Total restant à dépenser sur les bons, à la fin de la période.',
    },
    {
      id: 'caisse.plats_qte', libelle: 'Plats vendus', unite: 'nombre', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.plats.qte),
      ventilations: [{ id: 'categorie', libelle: 'Par catégorie de caisse', parts: (p) => p.plats.categories.map((c) => ({ cle: c.nom, libelle: c.nom, donnee: true, valeur: c.qte })) }, ...parProduit('qte')],
      phrase: 'Quantités vendues, annulations déduites, offerts compris.',
    },
    {
      id: 'caisse.plats_ttc', libelle: 'Chiffre des plats', unite: 'chf', nature: 'flux',
      valeur: (p) => sauf(p, (x) => x.plats.ttc),
      ventilations: [{ id: 'categorie', libelle: 'Par catégorie de caisse', parts: (p) => p.plats.categories.map((c) => ({ cle: c.nom, libelle: c.nom, donnee: true, valeur: c.ttc })) }, ...parProduit('ttc')],
      phrase: 'Total des articles vendus, TVA comprise.',
    },
    {
      id: 'caisse.remises', libelle: 'Remises accordées', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => (p.vide || !p.ecarts ? null : p.ecarts.remises.montant),
      ventilations: [parPersonne('remises')],
      phrase: 'Montant des remises accordées sur les tickets encaissés.',
    },
    {
      id: 'caisse.offerts', libelle: 'Offerts', unite: 'chf', nature: 'flux', niveau: 'direction',
      valeur: (p) => (p.vide || !p.ecarts ? null : p.ecarts.offerts.montant),
      ventilations: [parPersonne('offertsValeur')],
      phrase: 'Valeur au prix d\'origine des lignes offertes.',
    },
    {
      id: 'caisse.duree_table', libelle: 'Durée moyenne d\'une table', unite: 'min', nature: 'taux',
      valeur: (p) => p.dureeMoyenneMin,
      phrase: 'De l\'ouverture du ticket à son encaissement, pour les ventes à table.',
    },
  ],
};
