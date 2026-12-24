// ─────────────────────────────────────────────────────────────────────────────
// La réponse au client, écrite dans sa langue : ce qui est noté, ce qui se
// passe ensuite, ce qu'il demandait et ce qu'il nous manque encore. Rien ne part
// d'ici : l'e-mail s'ouvre en brouillon, le SMS dans Messages, et quelqu'un
// relit avant d'envoyer.
// ─────────────────────────────────────────────────────────────────────────────

import { dateEnClair, jourEtMois } from '../../../i18n/enClair.js';
import { trierDeroule } from '../deroule.js';
import { estRepondue, estUnDeuil, ESSENTIELS, questionsPour, reponseA, texteQuestion, typeDe } from './questions.js';

const LANGUES = new Set(['fr', 'en', 'de', 'it']);
export const langueDe = (d) => (LANGUES.has(d.langue) ? d.langue : 'fr');

const TYPES = {
  mariage: { fr: 'Mariage', en: 'Wedding', de: 'Hochzeit', it: 'Matrimonio' },
  anniversaire: { fr: 'Anniversaire', en: 'Birthday', de: 'Geburtstag', it: 'Compleanno' },
  seminaire: { fr: 'Séminaire', en: 'Seminar', de: 'Seminar', it: 'Seminario' },
  groupe: { fr: 'Repas de groupe', en: 'Group meal', de: 'Gruppenessen', it: 'Pasto di gruppo' },
  apero_dinatoire: { fr: 'Apéritif dînatoire', en: 'Standing buffet', de: 'Apéro riche', it: 'Aperitivo rinforzato' },
};

const MOTS = {
  fr: {
    groupe: 'Voici le récapitulatif de votre réservation :', smsGroupe: 'Bonjour, voici votre réservation', changer: 'Dites-nous si quelque chose a changé.',
    change: 'Votre réservation est à jour. Voici ce que nous avons noté :', smsChange: 'Bonjour, votre réservation est à jour',
    annulee: "Nous avons noté l'annulation de votre réservation :", smsAnnulee: 'Bonjour, votre réservation est annulée', revoir: 'Nous serons heureux de vous accueillir à une autre occasion.',
    reportee: 'Nous avons noté le report de votre réservation :', smsReportee: 'Bonjour, votre réservation est reportée', nouvelleDate: 'Dites-nous la nouvelle date dès que vous la connaissez.', objetResa: 'Votre réservation',
    bonjour: (c, n) => (c ? `Bonjour ${c === 'f' ? 'Madame' : 'Monsieur'} ${n},` : 'Bonjour,'),
    merci: 'Merci pour votre demande. Voici ce que nous avons noté :',
    a: 'à', ou: 'ou', du: 'Du', au: 'au', entre: 'Entre', et: 'et', personnes: 'personnes', dont: 'dont', enfant: 'enfant', enfants: 'enfants',
    confirmee: 'Votre réservation est confirmée.',
    option: (j, n) => [`Nous gardons cette date pour vous jusqu'au ${j}. Il suffit de répondre à ce message pour la confirmer.`, `Nous gardons ces dates pour vous jusqu'au ${j}. Il suffit de répondre à ce message pour choisir la vôtre.`, `Nous gardons ces jours pour vous jusqu'au ${j}. Il suffit de répondre à ce message pour les confirmer.`][n],
    a_rappeler: (j) => `Nous revenons vers vous le ${j}.`,
    rdv: (j, h) => `Nous nous réjouissons de vous rencontrer le ${j}${h ? ` à ${h}` : ''}.`,
    perdue: 'Nous ne pouvons malheureusement pas vous accueillir à cette date. Nous serions heureux de vous proposer un autre jour.',
    vosQuestions: 'Vous nous demandiez :', completer: '[à compléter]', traduire: (t) => t,
    manque: 'Pour bien préparer votre venue, il nous manque encore :',
    fin: 'Avec nos meilleures salutations,', objet: 'Votre demande',
    smsMerci: 'Bonjour, merci pour votre demande', smsOption: (j) => `Nous gardons la date pour vous jusqu'au ${j}.`, smsConfirmee: 'Votre réservation est confirmée.', smsRappeler: (j) => `Nous vous rappelons le ${j}.`,
  },
  en: {
    groupe: 'Here is a summary of your booking:', smsGroupe: 'Hello, here is your booking', changer: 'Let us know if anything has changed.',
    change: 'Your booking has been updated. Here is what we have noted:', smsChange: 'Hello, your booking has been updated',
    annulee: 'We have noted the cancellation of your booking:', smsAnnulee: 'Hello, your booking has been cancelled', revoir: 'We would be happy to welcome you on another occasion.',
    reportee: 'We have noted that your booking is postponed:', smsReportee: 'Hello, your booking is postponed', nouvelleDate: 'Let us know the new date as soon as you have it.', objetResa: 'Your booking',
    bonjour: (c, n) => (c ? `Dear ${c === 'f' ? 'Ms' : 'Mr'} ${n},` : 'Hello,'),
    merci: 'Thank you for your request. Here is what we have noted:',
    a: 'at', ou: 'or', du: 'From', au: 'to', entre: 'Between', et: 'and', personnes: 'people', dont: 'including', enfant: 'child', enfants: 'children',
    confirmee: 'Your booking is confirmed.',
    option: (j, n) => [`We are holding this date for you until ${j}. Simply reply to this message to confirm it.`, `We are holding these dates for you until ${j}. Simply reply to this message to choose yours.`, `We are holding these days for you until ${j}. Simply reply to this message to confirm them.`][n],
    a_rappeler: (j) => `We will get back to you on ${j}.`,
    rdv: (j, h) => `We look forward to meeting you on ${j}${h ? ` at ${h}` : ''}.`,
    perdue: 'Unfortunately we cannot welcome you on this date. We would be happy to suggest another day.',
    vosQuestions: 'You asked us:', completer: '[to complete]', traduire: (t) => `[to translate: ${t}]`,
    manque: 'To prepare your visit, we still need to know:',
    fin: 'Kind regards,', objet: 'Your request',
    smsMerci: 'Hello, thank you for your request', smsOption: (j) => `We are holding the date for you until ${j}.`, smsConfirmee: 'Your booking is confirmed.', smsRappeler: (j) => `We will call you back on ${j}.`,
  },
  de: {
    groupe: 'Hier die Zusammenfassung Ihrer Reservation:', smsGroupe: 'Guten Tag, hier Ihre Reservation', changer: 'Teilen Sie uns mit, falls sich etwas geändert hat.',
    change: 'Ihre Reservation ist angepasst. Das haben wir notiert:', smsChange: 'Guten Tag, Ihre Reservation ist angepasst',
    annulee: 'Wir haben die Annullation Ihrer Reservation notiert:', smsAnnulee: 'Guten Tag, Ihre Reservation ist annulliert', revoir: 'Wir freuen uns, Sie ein anderes Mal zu empfangen.',
    reportee: 'Wir haben die Verschiebung Ihrer Reservation notiert:', smsReportee: 'Guten Tag, Ihre Reservation ist verschoben', nouvelleDate: 'Teilen Sie uns das neue Datum mit, sobald Sie es kennen.', objetResa: 'Ihre Reservation',
    bonjour: (c, n) => (c ? `Guten Tag ${c === 'f' ? 'Frau' : 'Herr'} ${n}` : 'Guten Tag'),
    merci: 'Vielen Dank für Ihre Anfrage. Das haben wir notiert:',
    a: 'um', ou: 'oder', du: 'Vom', au: 'bis', entre: 'Zwischen', et: 'und', personnes: 'Personen', dont: 'davon', enfant: 'Kind', enfants: 'Kinder',
    confirmee: 'Ihre Reservation ist bestätigt.',
    option: (j, n) => [`Wir halten Ihnen dieses Datum bis ${j} frei. Antworten Sie einfach auf diese Nachricht, um es zu bestätigen.`, `Wir halten Ihnen diese Daten bis ${j} frei. Antworten Sie einfach auf diese Nachricht, um Ihr Datum zu wählen.`, `Wir halten Ihnen diese Tage bis ${j} frei. Antworten Sie einfach auf diese Nachricht, um sie zu bestätigen.`][n],
    a_rappeler: (j) => `Wir melden uns am ${j} bei Ihnen.`,
    rdv: (j, h) => `Wir freuen uns auf Ihren Besuch am ${j}${h ? ` um ${h}` : ''}.`,
    perdue: 'Leider können wir Sie an diesem Datum nicht empfangen. Gerne schlagen wir Ihnen einen anderen Tag vor.',
    vosQuestions: 'Sie haben uns gefragt:', completer: '[zu ergänzen]', traduire: (t) => `[zu übersetzen: ${t}]`,
    manque: 'Damit wir Ihren Besuch gut vorbereiten können, fehlt uns noch:',
    fin: 'Freundliche Grüsse', objet: 'Ihre Anfrage',
    smsMerci: 'Guten Tag, vielen Dank für Ihre Anfrage', smsOption: (j) => `Wir halten Ihnen das Datum bis ${j} frei.`, smsConfirmee: 'Ihre Reservation ist bestätigt.', smsRappeler: (j) => `Wir rufen Sie am ${j} zurück.`,
  },
  it: {
    groupe: 'Ecco il riepilogo della vostra prenotazione:', smsGroupe: 'Buongiorno, ecco la vostra prenotazione', changer: 'Fateci sapere se qualcosa è cambiato.',
    change: 'La vostra prenotazione è aggiornata. Ecco che cosa abbiamo annotato:', smsChange: 'Buongiorno, la vostra prenotazione è aggiornata',
    annulee: "Abbiamo annotato l'annullamento della vostra prenotazione:", smsAnnulee: 'Buongiorno, la vostra prenotazione è annullata', revoir: "Saremo lieti di accogliervi in un'altra occasione.",
    reportee: 'Abbiamo annotato il rinvio della vostra prenotazione:', smsReportee: 'Buongiorno, la vostra prenotazione è rinviata', nouvelleDate: 'Comunicateci la nuova data appena la conoscete.', objetResa: 'La vostra prenotazione',
    bonjour: (c, n) => (c ? `Buongiorno ${c === 'f' ? 'signora' : 'signor'} ${n},` : 'Buongiorno,'),
    merci: 'Grazie per la vostra richiesta. Ecco che cosa abbiamo annotato:',
    a: 'alle', ou: 'o', du: 'Dal', au: 'al', entre: 'Tra', et: 'e', personnes: 'persone', dont: 'di cui', enfant: 'bambino', enfants: 'bambini',
    confirmee: 'La vostra prenotazione è confermata.',
    option: (j, n) => [`Teniamo questa data per voi fino al ${j}. Basta rispondere a questo messaggio per confermarla.`, `Teniamo queste date per voi fino al ${j}. Basta rispondere a questo messaggio per scegliere la vostra.`, `Teniamo questi giorni per voi fino al ${j}. Basta rispondere a questo messaggio per confermarli.`][n],
    a_rappeler: (j) => `Vi ricontatteremo il ${j}.`,
    rdv: (j, h) => `Saremo lieti di incontrarvi ${j}${h ? ` alle ${h}` : ''}.`,
    perdue: 'Purtroppo non possiamo accogliervi in questa data. Saremmo felici di proporvi un altro giorno.',
    vosQuestions: 'Ci avete chiesto:', completer: '[da completare]', traduire: (t) => `[da tradurre: ${t}]`,
    manque: 'Per preparare bene la vostra visita, ci manca ancora:',
    fin: 'Cordiali saluti,', objet: 'La vostra richiesta',
    smsMerci: 'Buongiorno, grazie per la vostra richiesta', smsOption: (j) => `Teniamo la data per voi fino al ${j}.`, smsConfirmee: 'La vostra prenotazione è confermata.', smsRappeler: (j) => `Vi richiamiamo il ${j}.`,
  },
};

const grande = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// « samedi 12 juin 2027 », « 12 juin », puis « samedi 9 janvier » pour un
// rendez-vous proche.
export const dateEnToutesLettres = (iso, langue = 'fr') => dateEnClair(iso, langue);
const dateCourte = jourEtMois;
const jourProche = (iso, langue) => dateEnClair(iso, langue, { annee: false });
export const heureEnClair = (heure, langue = 'fr') => {
  if (!heure) return '';
  const [h, m] = heure.split(':');
  if (langue === 'fr') return `${Number(h)} h${m === '00' ? '' : ` ${m}`}`;
  return langue === 'de' ? `${Number(h)}.${m} Uhr` : `${h}:${m}`;
};

// « Mme Dupont » donne « Madame Dupont » ; un prénom, une entreprise ou une
// famille se saluent sans titre.
const TITRE = /^(madame|mme|mlle|mademoiselle|frau|signora|sig\.ra|mrs\.?|ms\.?|miss|monsieur|m\.|mr\.?|herrn?|signore?|sig\.)\s+(\S.*)$/i;
export function civilite(nom) {
  // « Société de tir de Fully, Mme Rey » : c'est à Mme Rey que l'on écrit.
  const x = TITRE.exec(String(nom || '').split(', ').pop().trim());
  if (!x || /\b(?:et|und|and|e)\b/i.test(x[2])) return { genre: '', nom: '' };
  return { genre: /^(?:m[ml]|mad|frau|signora|sig\.ra|mrs|ms|miss)/i.test(x[1]) ? 'f' : 'm', nom: x[2] };
}

// Ce qui est noté, une ligne par idée : le type, la date, le nombre.
// « Baptême » en français ; dans une autre langue, le type de groupe. Un repas de
// deuil ne se nomme pas dans un message.
const nomPourClient = (d, langue) => (langue === 'fr' && d.occasion && !estUnDeuil(d) ? d.occasion : TYPES[typeDe(d)]?.[langue]) || '';

export function resumePourClient(d, { enPhrase = false } = {}) {
  const langue = langueDe(d);
  const w = MOTS[langue];
  // Au fil d'une phrase, le français et l'italien n'ont pas de majuscule.
  const debut = (s) => (enPhrase && (langue === 'fr' || langue === 'it') ? s.charAt(0).toLowerCase() + s.slice(1) : s);
  const lignes = [];
  const nom = nomPourClient(d, langue);
  if (nom) lignes.push(nom);
  if (d.dates.length) {
    const dits = d.dates.map((x) => (x.fin ? `${w.du.toLowerCase()} ${dateEnToutesLettres(x.date, langue)} ${w.au} ${dateEnToutesLettres(x.fin, langue)}` : dateEnToutesLettres(x.date, langue)));
    lignes.push(grande(dits.join(` ${w.ou} `)) + (d.heure ? `, ${w.a} ${heureEnClair(d.heure, langue)}` : ''));
  }
  if (d.nbMax) {
    const nombre = d.nbMin && d.nbMin !== d.nbMax ? `${w.entre} ${d.nbMin} ${w.et} ${d.nbMax} ${w.personnes}` : `${d.nbMax} ${w.personnes}`;
    lignes.push(nombre + (d.enfants ? `, ${w.dont} ${d.enfants} ${d.enfants > 1 ? w.enfants : w.enfant}` : ''));
  }
  return lignes.map(debut);
}

// Le déroulé convenu, en français seulement : les noms des moments sont ceux de
// l'équipe.
function derouleEnClair(d, langue) {
  const moments = trierDeroule(d.deroule).filter((m) => m.titre);
  if (langue !== 'fr' || moments.length < 2) return '';
  return moments.map((m) => {
    const heures = [m.heure && heureEnClair(m.heure, langue), m.fin && `jusqu'à ${heureEnClair(m.fin, langue)}`].filter(Boolean).join(' ');
    const reste = [m.lieu, m.nb && m.nb !== d.nbMax ? `${m.nb} ${m.nb > 1 ? 'personnes' : 'personne'}` : ''].filter(Boolean).join(', ');
    return `${m.titre}${heures ? `, ${heures}` : ''}${reste ? `, ${reste}` : ''}`;
  }).join('\n');
}

function essentielsManquants(d) {
  const manque = { date: !d.dates.length, nombre: !d.nbMax, heure: !d.heure, telephone: !d.telephone };
  return ESSENTIELS.filter((q) => manque[q.id]);
}

// Ce qu'il nous reste à lui demander, dans sa langue. Une surprise se demande
// de vive voix, jamais par écrit.
export function aDemander(d, max = 6) {
  const langue = langueDe(d);
  const reste = questionsPour(d).filter((q) => !estRepondue(q, d) && q.id !== 'surprise' && q.id !== 'budget');
  return [...essentielsManquants(d), ...reste].slice(0, max).map((q) => texteQuestion(q, langue));
}

// Un groupe déjà confirmé : le client connaît sa réservation, il lit seulement
// ce qui a été noté, et ce qu'on attend de lui.
const SUR_UN_GROUPE = { groupe: 'changer', change: '', annulee: 'revoir', reportee: 'nouvelleDate' };
const surUnGroupe = (suite) => suite in SUR_UN_GROUPE;

// Une date, plusieurs dates au choix, ou plusieurs jours de suite.
const combien = (d) => (d.dates.length > 1 ? 1 : d.dates[0]?.fin ? 2 : 0);

export function ecrireEmail(d, { suite, echeanceDate, echeanceHeure, maison, etablissementNom }) {
  const langue = langueDe(d);
  const w = MOTS[langue];
  const { genre, nom } = civilite(d.nom);
  const blocs = [w.bonjour(genre, nom), surUnGroupe(suite) ? w[suite] : w.merci, resumePourClient(d).join('\n'), derouleEnClair(d, langue)];
  if (SUR_UN_GROUPE[suite]) blocs.push(w[SUR_UN_GROUPE[suite]]);
  else if (suite === 'confirmee' || suite === 'perdue') blocs.push(w[suite]);
  else if (suite === 'rdv' && echeanceDate) blocs.push(w.rdv(jourProche(echeanceDate, langue), heureEnClair(echeanceHeure, langue)));
  else if (echeanceDate && (suite === 'option' || suite === 'a_rappeler')) blocs.push(w[suite](dateCourte(echeanceDate, langue), combien(d)));
  if (d.demandes.length) {
    blocs.push([w.vosQuestions, ...d.demandes.map((q) => {
      const reponse = reponseA(q, maison);
      return `${q.replace(/\s*\?*$/, '')}${langue === 'fr' ? ' ' : ''}? ${reponse ? w.traduire(reponse) : w.completer}`;
    })].join('\n'));
  }
  // Il vient nous voir : le reste se demande de vive voix.
  const questions = suite === 'perdue' || suite === 'rdv' || surUnGroupe(suite) ? [] : aDemander(d);
  if (questions.length) blocs.push([w.manque, ...questions.map((q, i) => `${i + 1}. ${q}`)].join('\n'));
  blocs.push(`${w.fin}\n\n${etablissementNom || ''}`.trim());
  const jour = d.dates[0]?.date;
  return {
    a: d.email || '',
    sujet: [surUnGroupe(suite) ? w.objetResa : nomPourClient(d, langue) || w.objet, jour ? dateEnToutesLettres(jour, langue) : ''].filter(Boolean).join(', '),
    corps: blocs.filter(Boolean).join('\n\n'),
  };
}

export function ecrireSms(d, { suite, echeanceDate, echeanceHeure, etablissementNom }) {
  const langue = langueDe(d);
  const w = MOTS[langue];
  const resume = resumePourClient(d, { enPhrase: true }).join(', ');
  const debut = { groupe: w.smsGroupe, change: w.smsChange, annulee: w.smsAnnulee, reportee: w.smsReportee }[suite] || w.smsMerci;
  const phrases = [`${debut}${resume ? `${langue === 'fr' ? ' ' : ''}: ${resume}` : ''}.`];
  if (suite === 'confirmee') phrases.push(w.smsConfirmee);
  if (suite === 'option' && echeanceDate) phrases.push(combien(d) ? w.option(dateCourte(echeanceDate, langue), combien(d)) : w.smsOption(dateCourte(echeanceDate, langue)));
  if (suite === 'a_rappeler' && echeanceDate) phrases.push(w.smsRappeler(dateCourte(echeanceDate, langue)));
  if (suite === 'rdv' && echeanceDate) phrases.push(w.rdv(jourProche(echeanceDate, langue), heureEnClair(echeanceHeure, langue)));
  if (SUR_UN_GROUPE[suite]) phrases.push(w[SUR_UN_GROUPE[suite]]);
  if (suite === 'perdue') phrases.push(w.perdue);
  if (etablissementNom) phrases.push(etablissementNom);
  return phrases.join(' ');
}
