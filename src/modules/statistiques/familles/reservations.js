// Famille Réservations du catalogue des Statistiques : chaque mesure lit un
// chiffre rendu par serieReservations (computeReservationStats.js), la
// fonction du rapport des réservations. Sans React ni service.
//
// Un taux est un rapport entre 0 et 1 (unité 'pct'), null quand son
// dénominateur est nul : « n/a », jamais 0. Un jour sans réservation compte
// zéro couvert, comme sur la courbe du rapport.
//
// Clients différents, venus, revenus : un même client sur deux pas compte
// dans chacun. Ces nombres ne s'additionnent pas, ils se recalculent sur
// chaque pas comme un taux (nature 'taux'), et la période donne le sien.

import { SERVICES_LABELS, TYPES_TAGS, serieReservations } from '../../previsions/rapport/computeReservationStats.js';
import { dateCh, jourIso } from '../../previsions/rapport/periodesRapport.js';

const JOURS = { 1: 'Lundi', 2: 'Mardi', 3: 'Mercredi', 4: 'Jeudi', 5: 'Vendredi', 6: 'Samedi', 7: 'Dimanche' };
// Moyenne de couverts par jour de la semaine, celle du rapport.
const joursDe = (p, isos) => (p.parJourSemaine || []).filter((j) => isos.includes(j.iso))
  .map((j) => ({ cle: String(j.iso), libelle: JOURS[j.iso], valeur: j.couverts, poids: j.nbJours }));
// Sous-lignes des chiffres clés, mot pour mot celles du rapport (leurs
// formats compris) : mots et nombres en morceaux séparés, la traduction de
// l'écran ne voit que les mots.
const nf0 = new Intl.NumberFormat('fr-CH', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('fr-CH', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const absent = (v) => v === null || v === undefined || !Number.isFinite(v);
const entier = (v) => (absent(v) ? 'pas de chiffre' : nf0.format(Math.round(v)));
const decimal = (v) => (absent(v) ? 'pas de chiffre' : nf1.format(v));
const pourCent = (v) => (absent(v) ? 'pas de chiffre' : `${nf0.format(v * 100)} %`);
const pl = (n, un, plusieurs) => (Math.abs(Math.round(n || 0)) > 1 ? plusieurs : un);
const aideDe = (f) => (p) => (p?.chiffres ? f(p.chiffres) : null);

// Détail par jour et par service du rapport (tableau dense « Détail par
// jour ») : une ligne par jour, ou par semaine au-delà de 62 jours, et par
// service. Le libellé reste une chaîne (graphiques, recherche) ; le tableau
// l'écrit en morceaux, comme l'écran d'origine (mots traduits, dates non).
// Réservée au tableau : soixante catégories ne se tracent pas.
const JOURS_COURTS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const partiesPeriode = (granularite, d) => (granularite === 'jour' ? [JOURS_COURTS[jourIso(d) - 1], ' ', { brut: dateCh(d) }] : ['Semaine du ', { brut: dateCh(d) }]);
const ventDetail = (valeur) => ({
  id: 'jour_service', libelle: 'Par jour et par service', ordre: 'naturel', tableauSeul: true,
  parts: (p) => (p.detail?.rangees || []).map((r) => {
    const parties = [...partiesPeriode(p.detail.granularite, r.periode), ', ', SERVICES_LABELS[r.service] || r.service];
    return { cle: `${r.periode}|${r.service}`, libelle: parties.map((x) => (typeof x === 'string' ? x : x.brut)).join(''), parties, valeur: valeur(r) };
  }),
});
const couvertsCanal = (p, id) => (p.canaux || []).find((c) => c.id === id)?.couverts ?? 0;

const heure = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

// Couverts par créneau de 30 minutes, tous jours de semaine confondus : la
// carte de chaleur du rapport, sommée sur les jours.
function parCreneau(p) {
  const par = new Map();
  Object.entries(p.heatmap?.valeurs || {}).forEach(([cle, couverts]) => {
    const c = Number(cle.split('|')[1]);
    par.set(c, (par.get(c) || 0) + couverts);
  });
  return [...par.entries()].sort((a, b) => a[0] - b[0]).map(([c, couverts]) => ({ cle: String(c), libelle: heure(c), brut: true, valeur: couverts }));
}

const meilleursClients = (id, libelle, champ) => ({
  id, libelle, unite: 'nombre', nature: 'taux',
  valeur: (p) => (p.meilleursClients ? p.meilleursClients.reduce((n, c) => n + c[champ], 0) : null),
  ventilations: [{ id: 'client', libelle: 'Par client', parts: (p) => (p.meilleursClients || []).map((c) => ({ cle: String(c.id), libelle: c.nom, donnee: true, valeur: c[champ] })) }],
  phrase: 'Retrouvez les dix clients qui ont réservé le plus souvent sur la période.',
});

// Occasions, allergènes, régimes du rapport : une mesure par sorte de tag,
// ventilée par valeur (tables).
const tagsDe = (type, libelle) => ({
  id: `reservations.tags_${type}`, libelle, unite: 'nombre', nature: 'flux',
  valeur: (p) => (p.clientele?.tags || []).find((t) => t.id === type)?.tables ?? null,
  ventilations: [{ id: 'valeur', libelle: 'Par valeur', parts: (p) => ((p.clientele?.tags || []).find((t) => t.id === type)?.valeurs || []).map((x) => ({ cle: x.valeur, libelle: x.valeur, donnee: true, valeur: x.tables })) }],
  phrase: 'Retrouvez les réservations qui portent ce type d’étiquette.',
});
const tagsCouvertsDe = (type, libelle) => ({
  id: `reservations.tags_${type}_couverts`, libelle, unite: 'nombre', nature: 'flux',
  valeur: (p) => (p.clientele?.tags || []).find((t) => t.id === type)?.couverts ?? null,
  ventilations: [{ id: 'valeur', libelle: 'Par valeur', parts: (p) => ((p.clientele?.tags || []).find((t) => t.id === type)?.valeurs || []).map((x) => ({ cle: x.valeur, libelle: x.valeur, donnee: true, valeur: x.couverts })) }],
  phrase: 'Voyez combien de couverts correspondent aux réservations qui portent ce type d’étiquette.',
});

// Heures d'arrivée du rapport (jour de la semaine par créneau de trente
// minutes) : une mesure par jour, ventilée par créneau ; le tableau dense les
// range côte à côte, comme la carte de chaleur.
const arriveesDu = (iso, libelle) => ({
  id: `reservations.arrivees_${iso}`, libelle, unite: 'nombre', nature: 'flux',
  valeur: (p) => (p.vide ? null : Object.entries(p.heatmap?.valeurs || {}).filter(([k]) => k.startsWith(`${iso}|`)).reduce((n, [, v]) => n + v, 0)),
  ventilations: [{ id: 'creneau', libelle: 'Par créneau d\'arrivée', parts: (p) => (p.heatmap?.creneaux || []).map((c) => ({ cle: String(c), libelle: heure(c), brut: true, valeur: p.heatmap.valeurs[`${iso}|${c}`] || 0 })) }],
  phrase: 'Retrouvez les couverts arrivés ce jour de la semaine, par tranche de trente minutes.',
});

export const familleReservations = {
  id: 'reservations',
  libelle: 'Réservations',
  journee: 'Le calcul retient la date du service réservé.',
  // Filtre de service de la vue (S3), celui du rapport : tous, midi, soir, brunch.
  calculer(donnees, tranches, { aujourdhui, filtres }) {
    return serieReservations({ lignes: donnees.lignes, tranches, aujourdhui, service: filtres?.service || 'tous', parametres: donnees.parametres, tables: donnees.tables || [] });
  },
  mesures: [
    {
      id: 'reservations.couverts', libelle: 'Couverts réservés', unite: 'nombre', nature: 'flux',
      valeur: (p) => p.chiffres.couverts,
      aide: aideDe((c) => [entier(c.honoreesCouverts), ' honorés, ', entier(c.nonPointeesCouverts), ' non pointés, ', entier(c.prevuesCouverts), ' prévus']),
      ventilations: [
        ventDetail((r) => r.couverts),
        { id: 'canal', libelle: 'Par canal', parts: (p) => p.canaux.map((c) => ({ cle: c.id, libelle: c.label, valeur: c.couverts })) },
        { id: 'service', libelle: 'Par service', parts: (p) => p.services.map((s) => ({ cle: s.service, libelle: SERVICES_LABELS[s.service] || s.service, valeur: s.couverts })) },
        { id: 'creneau', libelle: 'Par créneau d\'arrivée', parts: parCreneau },
        { id: 'taille', libelle: 'Par taille de table', parts: (p) => (p.composition?.tailles || []).map((t) => ({ cle: t.id, libelle: t.label, valeur: t.couverts })) },
        // Par zone : seulement quand la salle a des zones (sinon rien, comme le
        // rapport) ; les couverts sans table forment leur part.
        { id: 'zone', libelle: 'Par zone de la salle', parts: (p) => {
          const c = p.composition;
          if (!c?.zones) return [];
          const parts = c.zones.map((z) => ({ cle: z.zone, libelle: z.zone, donnee: true, valeur: z.couverts }));
          if (c.couvertsNonPlaces) parts.push({ cle: '__non_placees__', libelle: 'Sans table', valeur: c.couvertsNonPlaces });
          return parts;
        } },
        { id: 'table', libelle: 'Par table de la salle', parts: (p) => {
          const c = p.composition;
          if (!c) return [];
          const parts = c.parTable.map((u) => ({ cle: u.id, libelle: u.nom, donnee: true, valeur: u.couverts }));
          if (c.couvertsNonPlaces) parts.push({ cle: '__non_placees__', libelle: 'Sans table', valeur: c.couvertsNonPlaces });
          return parts;
        } },
      ],
      phrase: 'Retrouvez les couverts réservés, hors annulations et clients signalés comme absents.',
    },
    {
      id: 'reservations.tables', libelle: 'Tables réservées', unite: 'nombre', nature: 'flux',
      valeur: (p) => p.chiffres.tables,
      aide: aideDe((c) => ['réservations valides, dont ', entier(c.noShowTables), ' no-show']),
      // S3 : les blocs du rapport qui comptent des tables (canaux, services,
      // tailles, tables de la salle), pour le tableau dense.
      ventilations: [
        ventDetail((r) => r.tables),
        { id: 'canal', libelle: 'Par canal', parts: (p) => p.canaux.map((c) => ({ cle: c.id, libelle: c.label, valeur: c.tables })) },
        { id: 'service', libelle: 'Par service', parts: (p) => p.services.map((x) => ({ cle: x.service, libelle: SERVICES_LABELS[x.service] || x.service, valeur: x.tables })) },
        { id: 'taille', libelle: 'Par taille de table', parts: (p) => (p.composition?.tailles || []).map((t) => ({ cle: t.id, libelle: t.label, valeur: t.tables })) },
        { id: 'table', libelle: 'Par table de la salle', parts: (p) => (p.composition?.parTable || []).map((u) => ({ cle: u.id, libelle: u.nom, donnee: true, valeur: u.reservations })) },
      ],
      phrase: 'Ce total comprend toutes vos réservations, sauf celles que vous avez annulées.',
    },
    // S3, la part en ligne par semaine du rapport : un taux recalculé sur
    // chaque pas, la moyenne de la période en total.
    {
      id: 'reservations.part_en_ligne', libelle: 'Part des couverts en ligne', unite: 'pct', nature: 'taux',
      valeur: (p) => (p.canaux || []).find((c) => c.id === 'en_ligne')?.partCouverts ?? null,
      phrase: 'Divisez le nombre de couverts réservés en ligne par le nombre total de couverts.',
    },
    // S3, colonnes du détail par jour du rapport : couverts par canal, tables
    // annulées et non pointées.
    {
      id: 'reservations.couverts_en_ligne', libelle: "Couverts en ligne", unite: 'nombre', nature: 'flux',
      valeur: (p) => couvertsCanal(p, 'en_ligne'),
      ventilations: [ventDetail((r) => r.en_ligne)],
      phrase: "Voyez combien de couverts ont été réservés en ligne.",
    },
    {
      id: 'reservations.couverts_equipe', libelle: "Couverts de l'équipe", unite: 'nombre', nature: 'flux',
      valeur: (p) => couvertsCanal(p, 'equipe'),
      ventilations: [ventDetail((r) => r.equipe)],
      phrase: "Retrouvez les couverts des réservations saisies par votre équipe.",
    },
    {
      id: 'reservations.couverts_passage', libelle: "Couverts de passage", unite: 'nombre', nature: 'flux',
      valeur: (p) => couvertsCanal(p, 'passage'),
      ventilations: [ventDetail((r) => r.passage)],
      phrase: "Retrouvez les couverts des clients que vous avez accueillis sans réservation.",
    },
    {
      id: 'reservations.annulees', libelle: "Tables annulées", unite: 'nombre', nature: 'flux',
      valeur: (p) => p.chiffres.annuleesTables,
      ventilations: [ventDetail((r) => r.annulees)],
      phrase: "Retrouvez les réservations annulées à la date du service prévu.",
    },
    {
      id: 'reservations.non_pointees', libelle: "Tables non pointées", unite: 'nombre', nature: 'flux',
      valeur: (p) => p.chiffres.nonPointeesTables,
      ventilations: [ventDetail((r) => r.nonPointees)],
      phrase: "Repérez les réservations passées pour lesquelles vous n’avez indiqué ni arrivée ni absence.",
    },
    {
      id: 'reservations.no_show', libelle: 'No-show', unite: 'nombre', nature: 'flux',
      valeur: (p) => p.chiffres.noShowTables,
      phrase: 'Retrouvez les réservations que vous avez marquées « no-show ».',
      ventilations: [ventDetail((r) => r.noShow)],
    },
    {
      id: 'reservations.taux_no_show', libelle: 'Taux de no-show', unite: 'pct', nature: 'taux',
      valeur: (p) => p.chiffres.tauxNoShow,
      aide: aideDe((c) => [entier(c.noShowTables), ' sur ', entier(c.echuesTables), ' réservations échues']),
      phrase: 'Divisez le nombre de réservations marquées « no-show » par le nombre de réservations passées.',
    },
    {
      id: 'reservations.taux_annulation', libelle: 'Taux d\'annulation', unite: 'pct', nature: 'taux',
      valeur: (p) => p.chiffres.tauxAnnulationTables,
      aide: aideDe((c) => [entier(c.annuleesTables), ' ', pl(c.annuleesTables, 'table annulée', 'tables annulées'), ', ', pourCent(c.tauxAnnulationCouverts), ' des couverts']),
      phrase: 'Divisez le nombre de réservations annulées par le nombre total de réservations.',
    },
    {
      id: 'reservations.taux_non_pointe', libelle: 'Réservations non pointées', unite: 'pct', nature: 'taux',
      valeur: (p) => p.chiffres.tauxNonPointe,
      aide: aideDe((c) => ['Vous avez encore ', entier(c.nonPointeesTables), ' ', pl(c.nonPointeesTables, 'réservation passée', 'réservations passées'), ' au statut « attendu », pour ', entier(c.nonPointeesCouverts), ' couverts.']),
      phrase: 'Parmi les réservations passées, quelle part n’a ni arrivée ni absence enregistrée ?',
    },
    {
      id: 'reservations.occupation', libelle: 'Taux d\'occupation', unite: 'pct', nature: 'taux',
      valeur: (p) => p.chiffres.occupation,
      aide: aideDe((c) => (c.capacite === null ? ['Vous pouvez préciser la capacité dans les réglages de réservation en ligne.'] : [entier(c.couverts), ' couverts pour ', entier(c.capacite), ' places'])),
      phrase: 'Divisez le nombre de couverts par la capacité totale des services ouverts.',
      ventilations: [ventDetail((r) => r.occupation)],
    },
    {
      id: 'reservations.taille_moyenne', libelle: 'Couverts par table', unite: 'nombre', nature: 'taux',
      valeur: (p) => p.chiffres.tailleMoyenne,
      aide: aideDe(() => ["Nombre moyen de personnes par réservation"]),
      // La colonne « Par table » du tableau des canaux du rapport.
      ventilations: [{ id: 'canal', libelle: 'Par canal', parts: (p) => (p.canaux || []).map((c) => ({ cle: c.id, libelle: c.label, valeur: c.tailleMoyenne, poids: c.tables })) }],
      phrase: 'Divisez le nombre de couverts par le nombre de réservations.',
    },
    {
      id: 'reservations.couverts_jour_ouverture', libelle: 'Couverts par jour d’ouverture', unite: 'nombre', nature: 'taux',
      valeur: (p) => p.chiffres.couvertsParJourOuverture,
      aide: aideDe((c) => (c.joursOuvertureEstimes
        ? [entier(c.joursOuverture), ' ', pl(c.joursOuverture, 'jour', 'jours'), ' avec activité. Vous n’avez pas encore défini vos horaires.']
        : [entier(c.joursOuverture), ' ', pl(c.joursOuverture, "jour d’ouverture", "jours d’ouverture"), ', ', decimal(c.couvertsParJourActivite), ' par jour avec activité'])),
      // Par jour de la semaine, en deux ventilations : sept jours dépassent les
      // six séries d'un graphique (D6), et une moyenne ne se regroupe pas.
      ventilations: [
        { id: 'semaine_debut', libelle: 'Du lundi au jeudi', ordre: 'naturel', parts: (p) => joursDe(p, [1, 2, 3, 4]) },
        { id: 'jour_semaine', libelle: 'Par jour de la semaine', parts: (p) => joursDe(p, [1, 2, 3, 4, 5, 6, 7]) },
        { id: 'semaine_fin', libelle: 'Du vendredi au dimanche', ordre: 'naturel', parts: (p) => joursDe(p, [5, 6, 7]) },
      ],
      phrase: 'Divisez les couverts par les jours d’ouverture. Sans horaires définis, seuls les jours avec réservation comptent.',
    },
    {
      id: 'reservations.couverts_par_semaine', libelle: 'Couverts par semaine', unite: 'nombre', nature: 'taux',
      valeur: (p) => p.chiffres.couvertsParSemaine ?? null,
      aide: aideDe((c) => ['période de ', entier(c.nbJours), ' jours']),
      phrase: 'Divisez le nombre de couverts par le nombre de semaines.',
    },
    {
      id: 'reservations.places_table', libelle: 'Places de la table', unite: 'nombre', nature: 'taux',
      valeur: () => null,
      ventilations: [{ id: 'table', libelle: 'Par table de la salle', parts: (p) => (p.composition?.parTable || []).map((u) => ({ cle: u.id, libelle: u.nom, donnee: true, valeur: u.places })) }],
      phrase: 'Retrouvez le nombre de places prévu pour chaque table de votre plan de salle.',
    },
    {
      id: 'reservations.demandes_en_attente', libelle: 'Demandes en ligne en attente', unite: 'nombre', nature: 'flux',
      valeur: (p) => p.demandes?.enAttente ?? null,
      phrase: 'Demandes en ligne à confirmer, classées par date de service.',
    },
    {
      id: 'reservations.demandes_recues', libelle: 'Demandes de réservation reçues en ligne', unite: 'nombre', nature: 'flux',
      valeur: (p) => p.demandes?.recues ?? null,
      phrase: 'Vos demandes reçues en ligne sont comptées à la date du service demandé.',
    },
    {
      id: 'reservations.demandes_acceptees', libelle: 'Demandes en ligne acceptées', unite: 'nombre', nature: 'flux',
      valeur: (p) => p.demandes?.acceptees ?? null,
      phrase: 'Retrouvez les demandes en ligne acceptées, même si le client ne s’est pas présenté.',
    },
    {
      id: 'reservations.demandes_annulees', libelle: 'Demandes en ligne annulées', unite: 'nombre', nature: 'flux',
      valeur: (p) => p.demandes?.annulees ?? null,
      phrase: 'Nombre de demandes en ligne annulées ou refusées.',
    },
    {
      id: 'reservations.anticipees', libelle: 'Réservations au délai connu', unite: 'nombre', nature: 'flux',
      valeur: (p) => p.anticipation?.global.tables ?? null,
      ventilations: [
        { id: 'delai', libelle: 'Par délai de réservation', parts: (p) => (p.anticipation?.tranches || []).map((t) => ({ cle: t.id, libelle: t.label, valeur: t.tables })) },
        { id: 'canal', libelle: 'Par canal', parts: (p) => (p.anticipation?.parCanal || []).map((c) => ({ cle: c.id, libelle: c.label, valeur: c.tables })) },
      ],
      phrase: 'Nombre de jours entre la réservation et le service.',
    },
    {
      id: 'reservations.delai_moyen', libelle: 'Délai moyen de réservation', unite: 'jour', nature: 'taux',
      valeur: (p) => p.anticipation?.global.moyenne ?? null,
      ventilations: [{ id: 'canal', libelle: 'Par canal', parts: (p) => (p.anticipation?.parCanal || []).map((c) => ({ cle: c.id, libelle: c.label, valeur: c.moyenne, poids: c.tables })) }],
      phrase: 'Retrouvez le nombre moyen de jours entre la réservation et le service.',
    },
    {
      id: 'reservations.delai_median', libelle: 'Délai médian de réservation', unite: 'jour', nature: 'taux',
      valeur: (p) => p.anticipation?.global.mediane ?? null,
      ventilations: [{ id: 'canal', libelle: 'Par canal', parts: (p) => (p.anticipation?.parCanal || []).map((c) => ({ cle: c.id, libelle: c.label, valeur: c.mediane, poids: c.tables })) }],
      phrase: 'La moitié de vos réservations sont prises plus tôt, l’autre moitié plus tard.',
    },
    {
      id: 'reservations.groupes', libelle: 'Réservations de groupe', unite: 'nombre', nature: 'flux',
      valeur: (p) => p.composition?.groupes.tables ?? null,
      aide: (p) => { const g = p?.composition?.groupes; return g ? [entier(g.tables), ' ', pl(g.tables, 'table', 'tables'), ', ', entier(g.couverts), ' couverts (', pourCent(g.part), ')'] : null; },
      phrase: 'Retrouvez les réservations que vous avez identifiées comme des groupes.',
    },
    {
      id: 'reservations.placement', libelle: 'Taux de placement', unite: 'pct', nature: 'taux',
      valeur: (p) => p.composition?.placement.taux ?? null,
      aide: (p) => { const x = p?.composition?.placement; return x ? ['Vous avez placé ', entier(x.placees), ' ', pl(x.placees, 'réservation', 'réservations'), ' sur ', entier(x.total), ' sur le plan de salle.'] : null; },
      phrase: 'Divisez le nombre de réservations attribuées à une table par le nombre total de réservations.',
    },
    {
      id: 'reservations.avec_fiche', libelle: 'Réservations avec fiche client', unite: 'pct', nature: 'taux',
      valeur: (p) => p.clientele?.partAvecFiche ?? null,
      aide: (p) => { const c = p?.clientele; return c?.avecFiche ? ['Vous avez ', entier(c.avecFiche.tables), ' ', pl(c.avecFiche.tables, 'réservation', 'réservations'), ' avec une fiche client et ', entier(c.sansFiche.tables), ' sans fiche.'] : null; },
      phrase: 'Part des réservations liées à une fiche client sur le total des réservations.',
    },
    {
      id: 'reservations.clients_uniques', libelle: 'Clients différents', unite: 'nombre', nature: 'taux',
      valeur: (p) => (p.clientele ? p.clientele.clientsUniques : null),
      phrase: 'Chaque client ayant réservé ne compte qu’une fois, même s’il a fait plusieurs réservations.',
    },
    {
      id: 'reservations.clients_venus', libelle: 'Clients venus', unite: 'nombre', nature: 'taux',
      valeur: (p) => (p.clientele ? p.clientele.clientsVenus : null),
      phrase: 'Retrouvez les clients que vous avez accueillis au moins une fois.',
    },
    {
      id: 'reservations.clients_revenus', libelle: 'Clients revenus', unite: 'nombre', nature: 'taux',
      valeur: (p) => (p.clientele ? p.clientele.clientsRevenus : null),
      phrase: 'Voyez combien de clients sont venus au moins deux fois sur cette période.',
    },
    {
      id: 'reservations.taux_retour', libelle: 'Taux de retour', unite: 'pct', nature: 'taux',
      valeur: (p) => p.clientele?.tauxRetour ?? null,
      phrase: 'Divisez le nombre de clients revenus par le nombre de clients venus.',
    },
    {
      id: 'reservations.passeport', libelle: 'Passeports gourmands', unite: 'nombre', nature: 'flux',
      valeur: (p) => p.clientele?.passeport.tables ?? null,
      aide: (p) => { const x = p?.clientele?.passeport; return x ? [entier(x.tables), ' ', pl(x.tables, 'table', 'tables'), ', ', entier(x.couverts), ' couverts'] : null; },
      phrase: 'Retrouvez les réservations associées à un passeport gourmand.',
    },
    {
      id: 'reservations.taguees', libelle: 'Réservations avec un tag', unite: 'nombre', nature: 'flux',
      choix: { libelle: 'Type de tag', options: () => TYPES_TAGS.map((t) => ({ cle: t.id, libelle: t.label, traduire: true })) },
      valeur: (p, type) => (p.clientele ? p.clientele.tags.find((t) => t.id === type)?.tables ?? 0 : null),
      phrase: 'Retrouvez les réservations portant le type d’étiquette choisi.',
    },
    // Repères du rapport (jours passés) : la valeur et sa date ; un repère se
    // recalcule sur chaque pas, il ne s'additionne pas.
    {
      id: 'reservations.meilleur_jour', libelle: 'Meilleur jour', unite: 'nombre', nature: 'taux',
      valeur: (p) => p.reperes?.meilleurJour?.total ?? null,
      detail: (p) => (p.reperes?.meilleurJour ? { jour: JOURS[jourIso(p.reperes.meilleurJour.date)], date: dateCh(p.reperes.meilleurJour.date) } : null),
      phrase: 'Repérez le jour passé où vous avez servi le plus de couverts.',
    },
    {
      id: 'reservations.jour_calme', libelle: 'Jour d’ouverture le plus calme', unite: 'nombre', nature: 'taux',
      valeur: (p) => p.reperes?.pireJour?.total ?? null,
      detail: (p) => (p.reperes?.pireJour ? { jour: JOURS[jourIso(p.reperes.pireJour.date)], date: dateCh(p.reperes.pireJour.date) } : null),
      phrase: 'Repérez le jour d’ouverture passé où vous avez servi le moins de couverts.',
    },
    {
      id: 'reservations.meilleure_semaine', libelle: 'Meilleure semaine', unite: 'nombre', nature: 'taux',
      valeur: (p) => p.reperes?.meilleureSemaine?.couverts ?? null,
      detail: (p) => (p.reperes?.meilleureSemaine ? { date: `${dateCh(p.reperes.meilleureSemaine.debut)} - ${dateCh(p.reperes.meilleureSemaine.fin)}` } : null),
      phrase: 'Retrouvez la semaine complète passée où vous avez servi le plus de couverts.',
    },
    // Meilleurs clients du rapport (dix, par réservations) : un classement, pas
    // une partition des couverts ; lisible sur la période entière seulement.
    meilleursClients('reservations.clients_reservations', 'Réservations des meilleurs clients', 'reservations'),
    meilleursClients('reservations.clients_couverts', 'Couverts des meilleurs clients', 'couverts'),
    tagsDe('occasion', 'Réservations avec une occasion'),
    tagsDe('allergene', 'Réservations avec un allergène'),
    tagsDe('regime', 'Réservations avec un régime'),
    tagsCouvertsDe('occasion', 'Couverts avec une occasion'),
    tagsCouvertsDe('allergene', 'Couverts avec un allergène'),
    tagsCouvertsDe('regime', 'Couverts avec un régime'),
    arriveesDu(1, 'Arrivées du lundi'),
    arriveesDu(2, 'Arrivées du mardi'),
    arriveesDu(3, 'Arrivées du mercredi'),
    arriveesDu(4, 'Arrivées du jeudi'),
    arriveesDu(5, 'Arrivées du vendredi'),
    arriveesDu(6, 'Arrivées du samedi'),
    arriveesDu(7, 'Arrivées du dimanche'),
  ],
};
