import { ligneServieLe, phraseRegle } from './choixMenu.js';
import { dateComplete } from './pdfGroupe.js';
import { labelSection, libelleDuGroupe, libelleGroupe, lignesParSection, plurielSection } from './typesGroupe.js';

// ═══════════════════════════════════════════════════════════════════════════
// Dégustation d'un mariage (17.12.2026) : fonctions pures, ni React, ni DOM,
// ni réseau.
//
// Depuis la fiche d'un groupe ou un devis de mariage, « Réserver la
// dégustation » pose une vraie réservation de table (table reservations) à la
// date choisie. Le menu à faire goûter et ce qui se paie vont dans sa note,
// lue par la salle et la cuisine ; une étiquette d'occasion « dégustation »
// la signale dans la liste. Aucune colonne neuve : la réservation n'est pas
// reliée au groupe (groupe_evenement_id reste réservé au groupe lui-même).
//
// Menu d'un groupe : les plats servis à tous et ceux que le client a cochés.
// Une rubrique encore à choisir (entrées, plats…) n'est jamais remplacée par
// tout le menu de la saison : la fenêtre la signale « à préciser », prépare le
// mail qui demande au client de choisir, et la note de la réservation le dit.
//
// Trois formules :
//   offerte         les deux mariés, rien à payer ;
//   maries_offerts  les mariés ne paient pas, chaque convive en plus paie ;
//   payante         chaque couvert se paie, mariés compris.
// ═══════════════════════════════════════════════════════════════════════════

export const MARIES = 2;
export const PREFIXE_NOTE = 'Dégustation';
export const TAG_DEGUSTATION = { type_tag: 'occasion', valeur: 'dégustation', libre: true };
export const HEURE_SERVICE = { midi: '12:30', soir: '19:30' };

export const FORMULES = [
  { v: 'offerte', label: 'Offerte aux mariés', detail: 'Nous offrons la dégustation du menu aux deux mariés.' },
  { v: 'maries_offerts', label: 'Mariés offerts, convives payants', detail: 'Les autres personnes paient leur couvert.' },
  { v: 'payante', label: 'Payante pour tous', detail: 'Les couverts des mariés sont payants, comme ceux des invités.' },
];

const entier = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);
const prixValide = (p) => (p === '' || p === null || p === undefined || !Number.isFinite(Number(p)) || Number(p) < 0 ? null : Number(p));

// « 1'394.00 », comme les devis et les factures.
export function chf(n) {
  const v = Number(n) || 0;
  const [ent, dec] = Math.abs(v).toFixed(2).split('.');
  return `${v < 0 ? '-' : ''}${ent.replace(/\B(?=(\d{3})+(?!\d))/g, "'")}.${dec}`;
}

// Couverts, payants et montant d'une formule. `couverts` compte les mariés.
export function calculDegustation({ formule, couverts, prix }) {
  const p = prixValide(prix);
  if (formule === 'offerte') return { couverts: MARIES, payants: 0, offerts: MARIES, prix: p, montant: 0 };
  const n = Math.max(formule === 'maries_offerts' ? MARIES + 1 : 1, entier(couverts));
  const offerts = formule === 'maries_offerts' ? MARIES : 0;
  const payants = n - offerts;
  return { couverts: n, payants, offerts, prix: p, montant: p === null ? null : Math.round(payants * p * 100) / 100 };
}

// Une phrase pour la salle : ce qui se paie, et combien.
export function phrasePaiement({ formule, couverts, prix }) {
  const c = calculDegustation({ formule, couverts, prix });
  if (formule === 'offerte') return 'Offerte aux mariés, rien à encaisser.';
  const qui = formule === 'maries_offerts'
    ? `Mariés offerts. ${c.payants} couvert${c.payants > 1 ? 's' : ''} payant${c.payants > 1 ? 's' : ''}`
    : `Payante pour tous. ${c.payants} couvert${c.payants > 1 ? 's' : ''}`;
  if (c.prix === null) return `${qui}, prix par personne à fixer.`;
  return `${qui} à CHF ${chf(c.prix)} par personne, CHF ${chf(c.montant)} à encaisser.`;
}

// ── Le menu à faire goûter ─────────────────────────────────────────────────
// Sections au format de la fenêtre : [{ label, plats: [{ id, libelle }] }].

// Lignes d'un menu (modèle, ajusté ou bloc de devis) : sans les plats retirés,
// à la saison de la date du mariage (pas de celle de la dégustation).
export function sectionsDepuisLignes(lignes, dateMariage) {
  const servies = (Array.isArray(lignes) ? lignes : [])
    .filter((l) => l && !l.retire && String(l.libelle || '').trim() && ligneServieLe(l, dateMariage));
  return lignesParSection(servies).map((s) => ({
    label: s.lignes.length > 1 ? plurielSection(s.id) : labelSection(s.id),
    plats: s.lignes.map((l, i) => ({ id: String(l.id || `${s.id}-${i}`), libelle: String(l.libelle).trim() })),
  }));
}

// Postes de production (les choix du client cochés), par rubrique.
export function sectionsDepuisPostes(postes) {
  const map = new Map();
  (Array.isArray(postes) ? postes : []).forEach((p, i) => {
    const libelle = String(p?.libelle || '').trim();
    if (!libelle) return;
    const label = String(p.sectionLabel || 'Menu');
    if (!map.has(label)) map.set(label, []);
    const plats = map.get(label);
    if (plats.some((x) => x.libelle === libelle)) return;
    plats.push({ id: String(p.ligneId || `${label}-${i}`), libelle });
  });
  return [...map.entries()].map(([label, plats]) => ({ label, plats }));
}

// Rubriques que le client n'a pas encore choisies (`aChoisir` de
// postesProduction, par libellé), avec la règle et les plats proposés.
// `rubriques` : rubriquesDuChoix du menu du groupe.
export function rubriquesAPreciser(rubriques, aChoisir) {
  const noms = new Set(Array.isArray(aChoisir) ? aChoisir : []);
  return (Array.isArray(rubriques) ? rubriques : [])
    .filter((r) => r && noms.has(r.label) && r.regle?.mode !== 'servi')
    .map((r) => ({
      label: r.label,
      phrase: phraseRegle(r.regle || {}),
      options: [...new Set([...(r.lignes || []), ...(r.puisees || [])]
        .map((l) => String(l?.libelle || '').trim()).filter(Boolean))],
    }));
}

const dateCourte = (iso) => {
  const [a, m, j] = String(iso || '').split('-');
  return a && m && j ? `${j}.${m}.${a}` : '';
};
const quandDegustation = (date, service) => (date
  ? `${dateComplete(date).replace(/^./, (c) => c.toLowerCase())} ${service === 'midi' ? 'à midi' : 'au soir'}`
  : '');

// Mail au client qui demande de préciser son menu avant la dégustation :
// chaque rubrique à choisir, sa règle et ses plats. Rend { a, sujet, corps }.
export function mailPrecisionMenu({ source, date = '', service = 'soir', etablissementNom = '' }) {
  const quand = quandDegustation(date, service);
  const mariage = source?.dateMariage ? ` du ${dateComplete(source.dateMariage).replace(/^./, (c) => c.toLowerCase())}` : '';
  const menu = source?.titreMenu ? ` (${source.titreMenu})` : '';
  const rubriques = (source?.aPreciser || []).map((r) => [
    `${r.label} : ${r.phrase.replace(/^./, (c) => c.toLowerCase())}.`,
    ...r.options.map((o) => `- ${o}`),
  ].join('\n'));
  const corps = [
    'Bonjour,',
    quand
      ? `Pour la dégustation du ${quand}, quels plats avez-vous choisis pour votre menu de mariage${mariage}${menu} ?`
      : `Quels plats souhaitez-vous goûter pour votre menu de mariage${mariage}${menu} ?`,
    ...rubriques,
    'Indiquez vos choix avant la dégustation. Nous préparerons les plats sélectionnés.',
    `Avec nos meilleures salutations,\n\n${String(etablissementNom || '').trim()}`.trim(),
  ].join('\n\n');
  return {
    a: source?.email || '',
    sujet: 'Votre menu de mariage : vos choix avant la dégustation',
    corps,
  };
}

// Contact libre d'un groupe : l'e-mail, et le premier numéro d'au moins six
// chiffres.
export function contactDe(texte) {
  const t = String(texte || '');
  const email = (t.match(/[^\s@,;/<>()]+@[^\s@,;/<>()]+\.[^\s@,;/<>()]+/) || [null])[0];
  const numero = ((email ? t.replace(email, ' ') : t).match(/\+?\d[\d\s./-]*\d/g) || [])
    .find((n) => n.replace(/\D/g, '').length >= 6);
  return { email, telephone: numero ? numero.trim() : null };
}

// Ce que la fenêtre reçoit d'un groupe. `sections` : les plats servis et
// choisis (sectionsDepuisPostes) ; `aPreciser` : rubriquesAPreciser.
export function sourceDepuisGroupe(groupe, { menu = null, sections = [], aPreciser = [], prixModele = null } = {}) {
  const { email, telephone } = contactDe(groupe?.contact);
  return {
    nom: String(groupe?.nom || '').trim(),
    telephone,
    email,
    dateMariage: groupe?.dateEvenement || '',
    reference: '',
    titreMenu: [libelleDuGroupe(groupe), String(menu?.nom || '').trim()].filter(Boolean).join(', '),
    sections,
    aPreciser,
    prixParPersonne: prixValide(prixModele),
  };
}

// Menu principal d'un devis : le bloc menu lié aux adultes (ou au total),
// sinon le premier bloc menu de la variante affichée.
export function blocMenuDuDevis(blocs) {
  const menus = (Array.isArray(blocs) ? blocs : []).filter((b) => b && b.type === 'menu');
  return menus.find((b) => ['adultes', 'total'].includes(b.quantite?.lien)) || menus[0] || null;
}

// Ce que la fenêtre reçoit d'un devis. `blocs` : ceux de la variante
// affichée ; sans bloc menu, le menu modèle choisi au devis (menuDe).
export function sourceDepuisDevis(devis, blocs, menuDe = () => null) {
  const bloc = blocMenuDuDevis(blocs);
  const modele = !bloc && Number(devis?.menuNumero) > 0 ? menuDe(devis?.typeGroupe, Number(devis.menuNumero)) : null;
  const prixBloc = bloc && (bloc.prix?.mode || 'global') === 'global' ? bloc.prix?.parPersonne : null;
  return {
    nom: String(devis?.clientNom || '').trim(),
    telephone: String(devis?.clientTelephone || '').trim() || null,
    email: String(devis?.clientEmail || '').trim() || null,
    dateMariage: devis?.dateEvenement || '',
    reference: devis?.numero || '',
    titreMenu: bloc
      ? String(bloc.titre || '').trim() || libelleGroupe(bloc.source?.typeGroupe, bloc.source?.numero)
      : [libelleGroupe(devis?.typeGroupe, devis?.menuNumero), String(modele?.nom || '').trim()].filter(Boolean).join(', '),
    sections: sectionsDepuisLignes(bloc ? bloc.plats : modele?.lignes, devis?.dateEvenement),
    prixParPersonne: prixValide(bloc ? prixBloc : modele?.prixPax),
  };
}

// ── La réservation ─────────────────────────────────────────────────────────
// Note de la réservation : d'où vient la dégustation, le menu (plats cochés
// seulement), ce qui reste à préciser par le client, ce qui se paie, puis la
// remarque saisie. `demandePreparee` : le mail au client a été ouvert.
export function noteDegustation({ source, retenus, formule, couverts, prix, remarque = '', demandePreparee = false, aujourdhui = '' }) {
  const garde = retenus instanceof Set ? retenus : new Set(retenus || []);
  const lignes = [];
  const quand = source?.dateMariage ? ` du ${dateComplete(source.dateMariage).replace(/^./, (c) => c.toLowerCase())}` : '';
  const devis = source?.reference ? ` (devis ${source.reference})` : '';
  lignes.push(`${PREFIXE_NOTE} pour le mariage${quand}${devis}.`);
  if (source?.titreMenu) lignes.push(`Menu à goûter : ${source.titreMenu}.`);
  (source?.sections || []).forEach((s) => {
    const plats = s.plats.filter((p) => garde.has(p.id)).map((p) => p.libelle);
    if (plats.length) lignes.push(`${s.label} : ${plats.join(' ; ')}.`);
  });
  const aPreciser = (source?.aPreciser || []).map((r) => r.label);
  if (aPreciser.length) {
    const le = dateCourte(aujourdhui);
    lignes.push(`Menu à préciser par le client : ${aPreciser.join(', ')}. ${demandePreparee
      ? `Demande de précision préparée par e-mail${le ? ` le ${le}` : ''}.`
      : 'Demande au client à faire.'}`);
  }
  lignes.push(phrasePaiement({ formule, couverts, prix }));
  const r = String(remarque || '').trim();
  if (r) lignes.push(r);
  return lignes.join('\n');
}

// Ligne à écrire dans reservations (le hook ajoute l'établissement).
export function reservationDegustation({ source, date, service, heure, formule, couverts, prix, retenus, remarque, demandePreparee = false, aujourdhui = '' }) {
  const c = calculDegustation({ formule, couverts, prix });
  return {
    date_service: date,
    service: service === 'midi' ? 'midi' : 'soir',
    heure_arrivee: heure || HEURE_SERVICE[service] || HEURE_SERVICE.soir,
    nb_couverts: c.couverts,
    nom: String(source?.nom || '').trim() || 'Dégustation',
    telephone: source?.telephone || null,
    email: source?.email ? String(source.email).toLowerCase() : null,
    est_groupe: false,
    notes_libres: noteDegustation({ source, retenus, formule, couverts, prix, remarque, demandePreparee, aujourdhui }),
    origine: 'equipe',
    statut: 'confirme',
  };
}

// Dégustations déjà posées pour ce client, à venir (recherche par nom).
export function degustationsAVenir(reservations, aujourdhui) {
  return (Array.isArray(reservations) ? reservations : [])
    .filter((r) => r && r.statut !== 'annule' && String(r.date_service || '') >= String(aujourdhui || '')
      && String(r.notes_libres || '').startsWith(PREFIXE_NOTE))
    .sort((a, b) => String(a.date_service).localeCompare(String(b.date_service)));
}

// Ce qui empêche d'enregistrer, en phrases pour l'équipe.
export function problemesDegustation({ source, date, formule, couverts, aujourdhui }) {
  const p = [];
  if (!String(source?.nom || '').trim()) p.push('Le nom du client manque : saisissez-le dans le devis ou le groupe.');
  if (!date) p.push('Choisissez la date de la dégustation.');
  else if (aujourdhui && date < aujourdhui) p.push('La date de la dégustation est déjà passée.');
  if (formule === 'maries_offerts' && entier(couverts) < MARIES + 1) {
    p.push('Avec des convives payants, comptez au moins trois couverts, mariés compris.');
  }
  if (formule === 'payante' && entier(couverts) < 1) p.push('Comptez au moins un couvert.');
  return p;
}
