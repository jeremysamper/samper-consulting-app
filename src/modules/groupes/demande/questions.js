// ─────────────────────────────────────────────────────────────────────────────
// « Questions à poser » : ce qui se découvre trop tard quand personne ne l'a
// demandé, selon le type de groupe, écrit dans la langue du client pour être lu
// à voix haute. « Réponses aux clients » : les sujets auxquels la maison répond une
// fois pour toutes dans ses réglages.
//
// Une question se répond d'un toucher. Ce que la note dit déjà est coché
// d'office (« gâteau apporté », « projecteur »). Les réponses partent en clair
// à la brigade, jamais le budget.
// ─────────────────────────────────────────────────────────────────────────────

import { normalizeSearch } from '../../../utils/searchText.js';
import { genreMoment } from '../deroule.js';

const TOUS = ['mariage', 'anniversaire', 'seminaire', 'groupe', 'apero_dinatoire'];
const DEUIL = 'Repas de deuil';
export const estUnDeuil = (d) => d.occasion === DEUIL;

// `champ` : la réponse remplit une case de la demande au lieu d'un choix.
// `reponses` : [ce que lit l'équipe, ce qui le dit déjà dans une note].
// `deroule` : la réponse est le déroulé lui-même, dès qu'il a un moment.
export const QUESTIONS = [
  {
    id: 'surprise', types: ['anniversaire'], champ: 'surprise', sujet: 'Surprise',
    fr: 'Est-ce une surprise ?', en: 'Is it a surprise?', de: 'Ist es eine Überraschung?', it: 'È una sorpresa?',
  },
  {
    id: 'age', types: ['anniversaire'], champ: 'age', sujet: 'Âge fêté',
    fr: 'Quel âge fêtez-vous ?', en: 'Which birthday are you celebrating?', de: 'Welchen Geburtstag feiern Sie?', it: 'Quanti anni si festeggiano?',
  },
  {
    id: 'moments', types: ['mariage'], plusieurs: true, deroule: true, sujet: 'Déroulé',
    fr: "Que prévoyez-vous chez nous : l’apéritif, le repas, la soirée, un brunch le lendemain ?",
    en: 'What would you like to have here: the aperitif, the meal, the evening party, a brunch the next day?',
    de: 'Was möchten Sie bei uns feiern: den Apéro, das Essen, den Abend, einen Brunch am nächsten Tag?',
    it: "Che cosa desiderate fare da noi: l'aperitivo, il pasto, la serata, un brunch il giorno dopo?",
    reponses: [['Apéritif', /\baper|vin d'honneur|cocktail/], ['Repas', /\brepas|souper|diner|banquet|dinner|\bessen\b|\bcena\b/], ['Soirée', /soiree|danse|\bparty\b/], ['Brunch du lendemain', /brunch/]],
  },
  {
    id: 'ceremonie', types: ['mariage'], sujet: 'Cérémonie',
    fr: 'La cérémonie a-t-elle lieu sur place ?', en: 'Will the ceremony take place here?', de: 'Findet die Trauung bei uns statt?', it: 'La cerimonia si svolge da noi?',
    reponses: [['Chez nous', /ceremonie (?:sur place|chez nous|laique)/], ['Ailleurs', /eglise|chapelle|kirche|church|chiesa|civil\b/]],
  },
  {
    id: 'disposition', types: ['seminaire'], sujet: 'Disposition',
    fr: 'Comment souhaitez-vous disposer les tables dans la salle ?', en: 'How should the room be set up?', de: 'Wie sollen wir den Raum einrichten?', it: 'Come dobbiamo disporre la sala?',
    reponses: [['En U', /\ben u\b|u-form|u-shape/], ['Théâtre', /theatre|theater/], ['Classe', /\bclasse\b|classroom|schulbestuhlung/], ['Îlots', /ilots?\b|cabaret/], ['Une grande table', /grande table|table de reunion|boardroom/]],
  },
  {
    id: 'materiel', types: ['seminaire'], plusieurs: true, sujet: 'Matériel',
    fr: 'De quel matériel avez-vous besoin ?', en: 'What equipment do you need?', de: 'Welche Technik brauchen Sie?', it: 'Di quale attrezzatura avete bisogno?',
    reponses: [['Projecteur', /projecteur|beamer|projector|proiettore/], ['Écran', /\becran|\bscreen\b|leinwand/], ['Tableau blanc', /tableau|flip ?-?chart|paperboard/], ['Micro', /\bmicros?\b|microphone|mikro/], ['Visioconférence', /visio|\bzoom\b|\bteams\b|video ?conf/]],
  },
  {
    id: 'pauses', types: ['seminaire'], plusieurs: true, deroule: true, sujet: 'Pauses',
    fr: 'Quelles pauses souhaitez-vous prévoir ?', en: 'Which breaks should we plan?', de: 'Welche Pausen sollen wir einplanen?', it: 'Quali pause dobbiamo prevedere?',
    reponses: [["Café d'accueil", /cafe d'accueil|accueil cafe|welcome coffee|begrussungskaffee/], ['Le matin', /pause (?:du |le )?matin|deux pauses|2 pauses/], ["L'après-midi", /pause (?:de |l')?l?'?apres-midi|deux pauses|2 pauses/]],
  },
  {
    id: 'repas', types: ['seminaire'], plusieurs: true, deroule: true, sujet: 'Repas',
    fr: 'Quels repas prenez-vous chez nous ?', en: 'Which meals will you have here?', de: 'Welche Mahlzeiten nehmen Sie bei uns ein?', it: 'Quali pasti farete da noi?',
    reponses: [['Midi', /repas (?:de |a |du )?midi|lunch|mittagessen|pranzo/], ['Soir', /repas (?:du |le )?soir|souper|dinner|abendessen|\bcena\b/], ['Apéritif', /\baper/]],
  },
  {
    id: 'choix', types: ['groupe'], sujet: 'Menu',
    fr: 'Voulez-vous le même menu pour tous ou plusieurs plats au choix ?', en: 'The same menu for everyone, or a choice?', de: 'Ein Menü für alle oder eine Auswahl?', it: 'Lo stesso menu per tutti o una scelta?',
    reponses: [['Le même pour tous', /menu unique|meme menu/], ['Au choix', /au choix|a la carte/]],
  },
  {
    id: 'gateau', types: ['anniversaire', 'mariage'], sujet: 'Gâteau',
    fr: 'Préférez-vous apporter le gâteau ou nous confier sa préparation ?', en: 'The cake: made by us, or brought by you?', de: 'Die Torte: von uns gemacht oder mitgebracht?', it: 'La torta: preparata da noi o portata da voi?',
    reponses: [['Préparé par nous', /gateau (?:maison|a prevoir|chez nous)/], ['Apporté', /(?:apport|amen)[^.,\n]{0,16}(?:gateau|piece montee|dessert)|(?:gateau|piece montee|dessert)[^.,\n]{0,16}(?:apport|amen)/], ['Pas de gâteau', /(?:sans|pas de) gateau/]],
  },
  {
    id: 'regimes', types: TOUS, champ: 'allergies', sujet: 'Allergies',
    fr: 'Y a-t-il des allergies ou des régimes particuliers ?', en: 'Are there any allergies or special diets?', de: 'Gibt es Allergien oder besondere Ernährungsformen?', it: 'Ci sono allergie o diete particolari?',
  },
  {
    id: 'enfants', types: ['mariage', 'anniversaire', 'groupe'], champ: 'enfants', sujet: 'Enfants',
    fr: 'Y aura-t-il des enfants, et combien ?', en: 'Will there be any children, and how many?', de: 'Kommen Kinder mit, und wie viele?', it: 'Ci saranno bambini, e quanti?',
  },
  {
    id: 'depart', types: ['groupe'], champ: 'heureFin', sujet: 'Heure de départ',
    fr: 'Devez-vous repartir à une heure précise ?', en: 'Do you have to leave at a set time?', de: 'Müssen Sie zu einer bestimmten Zeit weiter?', it: "Dovete ripartire a un'ora precisa?",
  },
  {
    id: 'trajet', types: ['groupe'], sauf: DEUIL, sujet: 'Transport',
    fr: 'Venez-vous en car ?', en: 'Are you coming by coach?', de: 'Kommen Sie mit dem Reisecar?', it: 'Venite in pullman?',
    reponses: [['En car', /\bcars?\b|\bbus\b|autocar|\bcoach\b|pullman|chauffeur/], ['En voiture', /voiture|covoiturage/]],
  },
  {
    id: 'addition', types: ['groupe', 'anniversaire'], sauf: DEUIL, sujet: 'Addition',
    fr: 'Préférez-vous une seule addition ou une addition par personne ?', en: 'One bill, or separate bills?', de: 'Eine Rechnung für alle oder getrennt?', it: 'Un conto unico o conti separati?',
    reponses: [['Une seule', /une seule (?:addition|note|facture)/], ['Séparées', /(?:additions?|notes?) separees?|chacun (?:paie|paye|la sienne|sa part)/]],
  },
  {
    id: 'debout', types: ['apero_dinatoire'], sujet: 'Installation',
    fr: 'Debout, ou assis ?', en: 'Standing or seated?', de: 'Stehend oder sitzend?', it: 'In piedi o seduti?',
    reponses: [['Debout', /\bdebout\b|mange-debout|standing|stehend/], ['Assis', /\bassis\b|seated|sitzend/], ['Les deux', null]],
  },
  {
    id: 'boissons', types: ['apero_dinatoire', 'mariage'], sujet: 'Boissons',
    fr: 'Les boissons : comprises, ou à la consommation ?', en: 'Drinks: included, or charged as consumed?', de: 'Getränke: inbegriffen oder nach Verbrauch?', it: 'Le bevande: incluse o a consumo?',
    reponses: [['Comprises', /boissons? (?:comprises?|incluses?)|forfait boissons?|open bar/], ['À la consommation', /a la consommation/], ['Apportées', /droit de bouchon|(?:leurs?|nos|leur propre) vins?/]],
  },
  {
    id: 'pluie', types: ['mariage', 'apero_dinatoire'], sujet: 'En cas de pluie',
    fr: "En cas de pluie, préférez-vous vous installer à l’intérieur ou sous une tente ?", en: 'And if it rains: inside, or under a marquee?', de: 'Und wenn es regnet: drinnen oder unter einem Zelt?', it: "E se piove: all'interno o sotto un tendone?",
    reponses: [["À l'intérieur", /repli|plan b/], ['Sous une tente', /\btente\b|marquee|\bzelt\b/]],
  },
  {
    id: 'fin', types: ['mariage', 'anniversaire', 'apero_dinatoire', 'seminaire'], champ: 'heureFin', sujet: 'Fin',
    fr: "Jusqu’à quelle heure ?", en: 'Until what time?', de: 'Bis um wie viel Uhr?', it: 'Fino a che ora?',
  },
  {
    id: 'musique', types: ['mariage', 'anniversaire'], sujet: 'Musique',
    fr: 'Prévoyez-vous de la musique, avec un DJ ou des musiciens ?', en: 'Will there be music: a DJ, a band?', de: 'Gibt es Musik: einen DJ, eine Band?', it: 'Ci sarà musica: un DJ, dei musicisti?',
    reponses: [['DJ', /\bd\.?j\b/], ['Musiciens', /musicien|orchestre|\bband\b|groupe de musique/], ['Non', /(?:sans|pas de) musique/]],
  },
  {
    id: 'chambres', types: ['mariage', 'seminaire'], champ: 'chambres', sujet: 'Chambres',
    fr: 'Avez-vous besoin de chambres, et combien ?', en: 'Do you need rooms, and how many?', de: 'Brauchen Sie Zimmer, und wie viele?', it: 'Avete bisogno di camere, e quante?',
  },
  {
    id: 'jourj', types: ['mariage', 'seminaire', 'groupe'], champ: 'texte', sujet: 'Contact le jour même',
    fr: 'Qui pouvons-nous appeler le jour même ?', en: 'Whom can we call on the day?', de: 'Wen können wir am Tag selbst anrufen?', it: 'Chi possiamo chiamare il giorno stesso?',
  },
  {
    id: 'facture', types: ['seminaire'], champ: 'texte', interne: true, sujet: 'Adresse de facturation',
    fr: 'À quelle adresse envoyer la facture ?', en: 'To which address should we send the invoice?', de: 'An welche Adresse dürfen wir die Rechnung senden?', it: 'A quale indirizzo inviamo la fattura?',
  },
  {
    id: 'budget', types: TOUS, sauf: DEUIL, champ: 'budget', interne: true, sujet: 'Budget',
    fr: 'Avez-vous un budget par personne ?', en: 'Do you have a budget per person?', de: 'Haben Sie ein Budget pro Person?', it: 'Avete un budget a persona?',
  },
];

// Ce qui manque à toute demande, pour l'e-mail et le SMS : à l'écran, ce sont
// les cases vides qui le disent.
export const ESSENTIELS = [
  { id: 'date', fr: 'Quelle date souhaitez-vous ?', en: 'Which date would you like?', de: 'Welches Datum wünschen Sie?', it: 'Quale data desiderate?' },
  { id: 'nombre', fr: 'Combien de personnes serez-vous ?', en: 'How many people will you be?', de: 'Wie viele Personen werden Sie sein?', it: 'Quante persone sarete?' },
  { id: 'heure', fr: 'À quelle heure souhaitez-vous arriver ?', en: 'What time would you like to arrive?', de: 'Um wie viel Uhr möchten Sie eintreffen?', it: 'A che ora desiderate arrivare?' },
  { id: 'telephone', fr: 'À quel numéro pouvons-nous vous joindre ?', en: 'On which number can we reach you?', de: 'Unter welcher Nummer erreichen wir Sie?', it: 'A quale numero possiamo contattarvi?' },
];

export const texteQuestion = (q, langue) => q[langue] || q.fr;

// Le type en vigueur. Un nombre et rien d'autre : un groupe, tant que la note,
// la main ou une venue passée ne disent pas mieux.
export const typeDe = (d) => d.type || (d.nbMax ? 'groupe' : '');

export function questionsPour(d) {
  const type = typeDe(d);
  const siennes = QUESTIONS.filter((q) => (type ? q.types.includes(type) : q.types === TOUS) && !(q.sauf && q.sauf === d.occasion));
  // Ce qu'il a dit sans que son type de groupe ne le demande (une surprise dans
  // un repas de famille) : une question de plus, pour le voir et le corriger.
  const champs = new Set([undefined, 'texte', ...siennes.map((q) => q.champ)]);
  const dites = QUESTIONS.filter((q) => {
    if (champs.has(q.champ) || !estRepondue(q, d)) return false;
    champs.add(q.champ);
    return true;
  });
  return dites.length ? QUESTIONS.filter((q) => siennes.includes(q) || dites.includes(q)) : siennes;
}

// Ce que le client demande n'est pas ce qu'il a décidé : « peut-on amener le
// gâteau ? » ne dit pas qu'il l'apporte.
const DEMANDE = /[^.!?\n]*\?|\b(?:demande(?:nt|rait)?|savoir)[^.!?\n]{0,12} (?:si|s'ils?|ou|comment|combien|quand|quel(?:le)?s?) [^.!?\n]*/g;

// Ce que la note dit déjà : { gateau: ['Apporté'] }.
export function reponsesLues(d) {
  const note = normalizeSearch(d.note).replace(DEMANDE, ' ');
  if (!note.trim()) return {};
  const lues = {};
  questionsPour(d).forEach((q) => {
    const trouvees = (q.reponses || []).filter(([, motif]) => motif && motif.test(note)).map(([label]) => label);
    if (trouvees.length) lues[q.id] = q.plusieurs ? trouvees : trouvees.slice(0, 1);
  });
  return lues;
}

// Les réponses en vigueur : celles de la main, sinon celles de la note.
export const reponsesDe = (d) => ({ ...(d.lues || {}), ...(d.reponses || {}) });

export function estRepondue(q, d) {
  if (q.deroule && d.deroule?.length) return true;
  switch (q.champ) {
    case 'surprise': return d.surprise != null;
    case 'age': return Boolean(d.age);
    case 'enfants': return d.enfants != null;
    case 'chambres': return d.chambres != null;
    case 'heureFin': return Boolean(d.heureFin) || d.reponses?.[q.id]?.length > 0;
    case 'budget': return Boolean(d.budget?.max) || d.reponses?.budget?.length > 0;
    case 'allergies': return d.allergenesIds?.length > 0 || Boolean(d.allergiesNote) || d.reponses?.regimes?.length > 0;
    default: return (reponsesDe(d)[q.id] || []).length > 0;
  }
}

export const questionsRestantes = (d) => questionsPour(d).filter((q) => !estRepondue(q, d));

// Répondue par la note et pas par la main : elle ne se redemande pas.
const CHAMPS_MAIN = {
  surprise: ['surprise'], age: ['age'], enfants: ['enfants'], chambres: ['chambres'], heureFin: ['heureFin'], budget: ['budget'], allergies: ['allergenesIds', 'allergiesNote'],
};
export function lueDansLaNote(q, d) {
  if (!estRepondue(q, d) || q.id in d.reponses) return false;
  return !(CHAMPS_MAIN[q.champ] || []).some((c) => d.mains.includes(c));
}

// Ce que la note dit et qui n'a pas de case parmi l'essentiel, les allergies
// d'abord.
export const aussiNote = (d) => questionsPour(d)
  .filter((q) => q.champ !== 'enfants' && lueDansLaNote(q, d))
  .sort((a, b) => Number(b.champ === 'allergies') - Number(a.champ === 'allergies'));

// Les réponses que le déroulé montre déjà. Les pauses ont toutes le même genre, et
// les repas d'un séminaire aussi : leur titre, sinon leur heure, les distingue.
const TITRE_DU_MOMENT = { 'Le matin': 'Pause du matin', "L'après-midi": "Pause de l'après-midi", Midi: 'Repas de midi', Soir: 'Repas du soir' };
export function dansLeDeroule(label, deroule) {
  const titre = normalizeSearch(TITRE_DU_MOMENT[label] || label);
  if (deroule.some((m) => normalizeSearch(m.titre) === titre)) return true;
  const genre = genreMoment(titre);
  const duGenre = deroule.filter((m) => genreMoment(m.titre) === genre);
  if (label === 'Midi' || label === 'Soir') return duGenre.some((m) => m.heure && (m.heure < '16:00') === (label === 'Midi'));
  return genre !== 'pause' && duGenre.length > 0;
}

const petite = (s) => (/^.\p{Lu}/u.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
const DIT_LA_FIN = /depart|repart|\bfin\b|termin|jusqu/;

// Les réponses, en clair, pour la brigade : une par ligne, sans le budget ni
// l'adresse de facturation.
export function reponsesEnClair(d) {
  const donnees = reponsesDe(d);
  const lignes = [];
  const { deroule = [] } = d;
  questionsPour(d).filter((q) => !q.interne).forEach((q) => {
    if (q.champ && q.champ !== 'texte' && q.champ !== 'heureFin') return;
    if (q.champ === 'heureFin') {
      if (d.heureFin && !deroule.some((m) => m.fin === d.heureFin) && !d.reste.some((r) => /\d/.test(r) && DIT_LA_FIN.test(normalizeSearch(r)))) lignes.push(`${q.sujet} : ${d.heureFin.replace(':', ' h ').replace(/ 00$/, '')}`);
      return;
    }
    // Un moment resté en toutes lettres (« apéro annulé ») ne se redit pas.
    const enLettres = (label) => deroule.length > 0 && !(q.id in (d.reponses || {})) && d.reste.some((r) => genreMoment(r) !== 'autre' && genreMoment(r) === genreMoment(label));
    const dites = [].concat(donnees[q.id] || []).map((x) => String(x).trim()).filter((x) => x && !(q.deroule && (dansLeDeroule(x, deroule) || enLettres(x))));
    if (dites.length) lignes.push(`${q.sujet} : ${q.champ === 'texte' ? dites.join(', ') : dites.map(petite).join(', ')}`);
  });
  return lignes;
}

// ── « Réponses aux clients » ──────────────────────────────────────────────────
// Les sujets que la maison remplit dans Réglages > Groupes. `motif` retrouve
// la question dans le message d'un client, dans les quatre langues.
export const SUJETS_MAISON = [
  { id: 'acompte', label: 'Acompte', exemple: 'Par exemple : un acompte de 30 % confirme la date.', motif: /acompte|arrhes|deposit|anzahlung|acconto|caparra/ },
  { id: 'nombre', label: 'Nombre définitif', exemple: 'Par exemple : à nous confirmer 5 jours avant.', motif: /nombre (?:definitif|final|exact)|confirmer le nombre|final number|endgultige|numero definitivo/ },
  { id: 'annulation', label: "Conditions d'annulation", exemple: "Par exemple : sans frais jusqu’à 30 jours avant.", motif: /annul|cancel|stornier|stornio|absag|cancellazion|disdett/ },
  { id: 'salle', label: 'Salle à part', exemple: 'Par exemple : la salle est privée dès 40 personnes.', motif: /salle (?:a part|privee|separee|rien que)|privatis|private room|eigene[nr]? (?:saal|raum)|separate[nr]? raum|sala (?:privata|separata)/ },
  { id: 'parking', label: 'Parking', exemple: 'Par exemple : 30 places gratuites devant la maison.', motif: /parking|garer|parkplatz|parkplatze|parken|parcheggi|stationn/ },
  { id: 'acces', label: 'Fauteuil roulant', exemple: 'Par exemple : accès de plain-pied, toilettes adaptées.', motif: /fauteuil|handicap|mobilite reduite|wheelchair|rollstuhl|sedia a rotelle/ },
  { id: 'chiens', label: 'Chiens', exemple: 'Par exemple : bienvenus en terrasse.', motif: /\bchiens?\b|animaux|\bdogs?\b|\bhunde?\b|\bcan[ei]\b/ },
  { id: 'gateau', label: 'Gâteau apporté', exemple: 'Par exemple : possible, 3 francs par personne pour le service.', motif: /gateau|piece montee|\bcake\b|torte|\btorta\b|kuchen/ },
  { id: 'vin', label: 'Vins apportés', exemple: 'Par exemple : 25 francs par bouteille ouverte.', motif: /droit de bouchon|(?:apporter|amener)[^.?\n]{0,24}(?:vins?|bouteilles?)|corkage|zapfengeld|eigenen wein|diritto di tappo/ },
  { id: 'vegetarien', label: 'Menu végétarien', exemple: "Par exemple : chaque menu existe sans viande, à nous dire à l’avance.", motif: /vegetar|vegan|vegeta/ },
  { id: 'enfants', label: 'Menu enfant', exemple: 'Par exemple : 18 francs jusqu’à 12 ans.', motif: /menus? (?:pour )?(?:les )?enfants?|kids menu|children|kinder|bambin/ },
  { id: 'musique', label: 'Musique et danse', exemple: "Par exemple : possible jusqu’à 1 heure.", motif: /musique|\bdj\b|danser|music|musik|musica|tanzen|ballare/ },
  { id: 'decoration', label: 'Décoration', exemple: 'Par exemple : accès à la salle dès 10 heures.', motif: /decor|fleurs|flowers|blumen|fiori|deko/ },
  { id: 'fin', label: 'Heure de fermeture', exemple: 'Par exemple : minuit, 2 heures avec autorisation.', motif: /jusqu'a quelle heure|until what time|how late|bis wann|fino a che ora/ },
  { id: 'dormir', label: 'Hébergement', exemple: 'Par exemple : 8 chambres sur place, un hôtel à 200 mètres.', motif: /dormir|loger|hebergement|accommodation|ubernacht|dormire|pernott/ },
  { id: 'essai', label: 'Dégustation', exemple: 'Par exemple : offerte aux mariés dès 60 personnes.', motif: /degust|gouter le menu|tasting|probeessen|assaggi/ },
  { id: 'paiement', label: 'Paiement', exemple: 'Par exemple : facture à 10 jours, carte ou TWINT sur place.', motif: /\bpayer\b|paiement|moyens? de paiement|twint|payment|bezahl|pagament/ },
];

// Les réponses de la maison à montrer : celles que son message demande
// d'abord. `maison` : { parking: '30 places…' }.
export function reponsesMaison(maison, demandes = []) {
  const textes = demandes.map(normalizeSearch);
  return SUJETS_MAISON
    .filter((s) => String(maison?.[s.id] || '').trim())
    .map((s) => ({ id: s.id, label: s.label, texte: String(maison[s.id]).trim(), demande: textes.some((t) => s.motif.test(t)) }))
    .sort((a, b) => Number(b.demande) - Number(a.demande));
}

// Une question du client et la réponse de la maison, ou null si elle n'en a
// pas écrit.
export function reponseA(question, maison) {
  const t = normalizeSearch(question);
  const sujet = SUJETS_MAISON.find((s) => s.motif.test(t) && String(maison?.[s.id] || '').trim());
  return sujet ? String(maison[sujet.id]).trim() : null;
}
