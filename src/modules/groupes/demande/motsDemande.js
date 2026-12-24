// ─────────────────────────────────────────────────────────────────────────────
// Le vocabulaire d'une demande de groupe, en français, en anglais, en allemand
// et en italien : les mots que l'on tape pendant un appel et ceux qu'un client
// écrit. Lu par lireDemande.js, sans React ni service.
//
// Tous les mots sont écrits pliés (minuscules, sans accent), comme le texte que
// lireDemande.js parcourt.
// ─────────────────────────────────────────────────────────────────────────────

export const MOIS = {
  janvier: 1, janv: 1, january: 1, januar: 1, janner: 1, gennaio: 1,
  fevrier: 2, fevr: 2, fev: 2, february: 2, feb: 2, februar: 2, febbraio: 2,
  mars: 3, march: 3, marz: 3, maerz: 3, marzo: 3,
  avril: 4, avr: 4, april: 4, apr: 4, aprile: 4,
  mai: 5, may: 5, maggio: 5,
  juin: 6, june: 6, jun: 6, juni: 6, giugno: 6,
  juillet: 7, juil: 7, july: 7, jul: 7, juli: 7, luglio: 7,
  aout: 8, august: 8, aug: 8, agosto: 8,
  septembre: 9, september: 9, sept: 9, sep: 9, settembre: 9,
  octobre: 10, october: 10, oktober: 10, oct: 10, okt: 10, ottobre: 10,
  novembre: 11, november: 11, nov: 11,
  decembre: 12, december: 12, dezember: 12, dec: 12, dez: 12, dicembre: 12,
};

// Les mois qu'un anglophone écrit avant le jour (« June 12 »).
export const MOIS_ANGLAIS = [
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august',
  'september', 'october', 'november', 'december',
];

// Jours de la semaine, 1 pour lundi, 7 pour dimanche.
export const JOURS = {
  lundi: 1, monday: 1, montag: 1, lunedi: 1,
  mardi: 2, tuesday: 2, dienstag: 2, martedi: 2,
  mercredi: 3, wednesday: 3, mittwoch: 3, mercoledi: 3,
  jeudi: 4, thursday: 4, donnerstag: 4, giovedi: 4,
  vendredi: 5, friday: 5, freitag: 5, venerdi: 5,
  samedi: 6, saturday: 6, samstag: 6, sonnabend: 6, sabato: 6,
  dimanche: 7, sunday: 7, sonntag: 7, domenica: 7,
};

// Abrégés, reconnus seulement devant un quantième (« sam 12 juin »).
export const JOURS_COURTS = { lun: 1, mar: 2, mer: 3, jeu: 4, ven: 5, sam: 6, dim: 7, sat: 6, sun: 7, fri: 5 };

export const SAISONS = {
  printemps: 'printemps', spring: 'printemps', fruhling: 'printemps', fruhjahr: 'printemps', primavera: 'printemps',
  ete: 'ete', summer: 'ete', sommer: 'ete', estate: 'ete',
  automne: 'automne', autumn: 'automne', fall: 'automne', herbst: 'automne', autunno: 'automne',
  hiver: 'hiver', winter: 'hiver', inverno: 'hiver',
};
// Mois de début et nombre de mois : la saison telle qu'on en parle, pas celle
// des astronomes (« cet été » commence en juin).
export const MOIS_SAISON = { printemps: [3, 3], ete: [6, 3], automne: [9, 3], hiver: [12, 3] };

// Nombres écrits en lettres. La Suisse compte en septante, huitante, nonante.
export const NOMBRES = {
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11,
  douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16, vingt: 20, vingts: 20, trente: 30, quarante: 40,
  cinquante: 50, soixante: 60, septante: 70, huitante: 80, octante: 80, nonante: 90, cent: 100, cents: 100,
  one: 1, two: 2, three: 3, four: 4, five: 5, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
  ein: 1, eine: 1, zwei: 2, drei: 3, vier: 4, funf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11,
  zwolf: 12, funfzehn: 15, zwanzig: 20, dreissig: 30, vierzig: 40, funfzig: 50, sechzig: 60, siebzig: 70,
  achtzig: 80, neunzig: 90, hundert: 100,
  due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10, dodici: 12, quindici: 15,
  venti: 20, trenta: 30, quaranta: 40, cinquanta: 50, sessanta: 60, settanta: 70, ottanta: 80, novanta: 90, cento: 100,
};

// « une vingtaine », « une centaine ».
export const COLLECTIFS = {
  dizaine: 10, douzaine: 12, quinzaine: 15, vingtaine: 20, trentaine: 30, quarantaine: 40, cinquantaine: 50,
  soixantaine: 60, centaine: 100,
};

// Ce que l'on fête quand ce n'est pas un des cinq types de l'app. L'ordre
// compte : « enterrement de vie de jeune fille » n'est pas un deuil.
export const OCCASIONS = [
  { motif: /\bbaptemes?\b|\btaufe\b|\bbattesimo\b|\bchristening\b/g, nom: 'Baptême' },
  { motif: /\b(?:premiere )?communions?\b|\berstkommunion\b/g, nom: 'Communion' },
  { motif: /\benterrement de vie\b(?: de (?:jeune fille|garcon))?|\bevjf\b|\bevg\b|\bpolterabend\b/g, nom: 'Enterrement de vie' },
  { motif: /\brepas de deuil\b|\bdeuil\b|\bobseques\b|\bfunerailles\b|\benterrement\b|\bensevelissement\b|\bleidmahl\b|\btrauerfeier\b|\bfuneral\b/g, nom: 'Repas de deuil' },
  { motif: /\bfiancailles\b|\bverlobung\b/g, nom: 'Fiançailles' },
  { motif: /\bdepart a la retraite\b|\bpensionierung\b|\bretirement\b/g, nom: 'Départ à la retraite' },
  { motif: /\b(?:souper|repas|fete|diner) de noel\b|\b(?:souper|repas|fete) de fin d'annee\b|\bweihnachtsessen\b|\bchristmas (?:party|dinner|lunch)\b/g, nom: "Repas de fin d’année" },
  { motif: /\bcontemporains\b/g, nom: 'Contemporains' },
  { motif: /\b(?:souper|repas|sortie|fete|diner) d'entreprise\b|\bfirmenessen\b|\bfirmenfeier\b|\bcompany dinner\b|\bcena aziendale\b/g, nom: "Repas d'entreprise" },
  { motif: /\brepas de classe\b|\bretrouvailles\b|\bklassentreffen\b/g, nom: 'Retrouvailles' },
  { motif: /\bassemblee(?: generale)?\b|\bgeneralversammlung\b/g, nom: 'Assemblée' },
  { motif: /\b(?:reunions?|repas|fetes?|diner|souper) de famille\b|\bcousinades?\b|\bfamilienfeier\b|\bfamilienfest\b|\bfamily reunion\b/g, nom: 'Repas de famille' },
];

// Les types de l'app. L'ordre compte : « 50 ans de mariage » est un
// anniversaire, un mariage qui commence par un apéritif reste un mariage.
export const TYPES = [
  { type: 'anniversaire', motif: /\b(?:anniversaire|\d{1,3} ans) de mariage\b|\bnoces d'(?:or|argent|etain)\b|\bnoces de (?:diamant|platine)\b/g },
  { type: 'mariage', motif: /\bmariages?\b|\bmarier\b|\b(?:les|futurs|jeunes) maries\b|\bnous marions\b|\bse marient?\b|\bnoces?\b|\bvins? d'honneur\b|\bweddings?\b|\bgetting married\b|\bhochzeit\w*\b|\bheiraten\b|\bmatrimonio\b|\bsposarci\b|\bnozze\b/g },
  { type: 'seminaire', motif: /\bseminaires?\b|\bseminars?\b|\bworkshops?\b|\bconferences?\b|\bjournees? d'etudes?\b|\breunions?\b|\bmeetings?\b|\bteam ?building\b|\bconseil d'administration\b|\bformations?\b|\btagung\w*\b|\bsitzung\w*\b|\bincentive\b|\bseminari?o?\b|\briunione\b|\bconvegno\b/g },
  { type: 'anniversaire', motif: /\banniversaires?\b|\banniv\b|\bbirthday\b|\bgeburtstag\w*\b|\bcompleanno\b|\bjubile\b/g },
  { type: 'apero_dinatoire', motif: /\baper(?:o|itif)s? (?:dinatoires?|riches?)\b|\bcocktails? (?:dinatoires?|parties|party)\b|\bstehlunch\b|\baperi(?:cena)\b/g },
  { type: 'apero_dinatoire', motif: /\baperos?\b|\baperitifs?\b|\bcocktails?\b/g },
  { type: 'groupe', motif: /\bgroupes?\b|\bgroups?\b|\bgruppen?\b|\bgruppo\b|\bautocars?\b|\bcars? de (?:\d+|touristes)\b|\btouristes\b|\btour ?-?operat\w+\b|\bexcursion\b|\bsortie\b|\bausflug\b/g },
];

// Unités derrière un nombre de convives.
export const UNITES_CONVIVES = 'personnes?|pers|pax|convives?|couverts?|cvts?|invites?|adultes?|gens|participants?|collaborateurs?|collegues|employes|membres|touristes?|passagers|eleves|etudiants|joueurs|people|persons?|guests?|adults?|attendees|personen|gaste|gasten|leute|erwachsenen?|teilnehmer|persone|ospiti|invitati|coperti|adulti|partecipanti';

// Mots qui ne sont jamais un nom de client dans une note tapée à la volée.
export const MOTS_COURANTS = new Set((
  'a au aux avec avant apres arrive arrivee arrivent assis assise ainsi aussi autre avoir besoin bien bon bonne car carte ce ces cet cette '
  + 'c ca chez client cliente clients combien comme confirme confirmer confirmation contact cote dans de debout debut demain demande demandent demander '
  + 'des deux devis dehors dedans depart disponible disponibilite dj d du eau elle elles en encore entre environ est et etre eux '
  + 'faire famille fete fille fils fin fleurs fois frere gateau grand grande grands groupe guide heure heures hesite hotel ici il ils jardin je jour journee jours jusqu '
  + 'la le les leur leurs libre lieu l ma mari maries matin max maximum mere merci mes midi min minimum mini moins mois moment mon musique micro '
  + 'n nom non note nous nuit nuits numero o on option options ou oui parents par parking pas pause pauses peut peuvent pere petit petite petits place places '
  + 'pluie plus plutot possible pour pres prevoir prix prive privee privatiser privatisation prochain projecteur puis quand que qui quoi rappeler rappel rdv repas repond reponse '
  + 'reservation reserver reserve retour s sa salle salon sans se semaine sera seront si soeur soir soiree son sont sous souper sur surprise sympa '
  + 'table tables tel telephone temps terrasse tente toute tous tout toutes tres un une uniquement urgent veut veulent vegetarien venir vers vin vins voir vont vu y '
  + 'ami amie amis collegue collegues cousin cousine tante oncle grand-mere grand-pere femme homme hommes femmes enfant enfants bebe bebes chien chiens poussette fauteuil '
  + 'apero aperitif buffet brunch dejeuner diner cafe accueil dessert entree plat plats menu menus fromage raclette fondue grillade barbecue boissons boisson biere champagne '
  + 'chambre chambres dormir nuitee hebergement beamer ecran tableau visio wifi scene piste danse danser decoration deco arche ceremonie eglise civil civile laique '
  + 'mail email e-mail courriel adresse facture acompte budget cher devise paiement carte especes twint virement '
  + 'the and for with our we at in of to on is are would like please table lunch dinner evening morning day room rooms outside inside garden terrace rain '
  + 'und fur mit wir am im um der die das den ein eine abend mittag mittagessen abendessen zimmer garten terrasse regen bitte '
  + 'jusqu jusque ouvert fermee ferme premier premiere second deuxieme touristes chauffeur appel appele appelle tard tot vite '
  // Ce que fait la personne, juste derrière son nom : « Mme Rey vient de rappeler ».
  + 'vient viennent viendra viendront appellera rappele rappelee rappelle rappellera telephonera souhaite souhaitent souhaiterait souhaiteraient voudrait voudraient aimerait aimeraient '
  + 'cherche cherchent cherchons recherche recherchons organise organisent organisons propose prefere preferent hesitent passe passent passera attend attendent pense pensent doit doivent dit disent '
  + 'avait avaient aura auront fait font fera feront fetent prend prennent prendra invite invitent annule annulent reporte reportent confirment confirmera paie paient paiera accepte refuse insiste part partira '
  + 'ecrit sait savent croit trouve aiment adore mange mangent boit allergique intolerante intolerant enceinte malade absente absent joignable '
  + 'per con noi il lo gli una sera pranzo cena camere giardino terrazza pioggia'
).split(' '));

// Mots les plus fréquents de chaque langue, pour savoir dans laquelle répondre.
export const MOTS_LANGUE = {
  fr: ['le', 'la', 'les', 'de', 'des', 'du', 'et', 'pour', 'nous', 'vous', 'une', 'un', 'est', 'sommes', 'serons', 'avec', 'bonjour', 'merci', 'personnes', 'notre', 'que', 'dans', 'sur', 'pas', 'aimerions', 'voudrions', 'souhaitons'],
  en: ['the', 'and', 'for', 'we', 'you', 'our', 'would', 'like', 'is', 'are', 'with', 'hello', 'dear', 'thanks', 'thank', 'people', 'of', 'to', 'in', 'on', 'please', 'be', 'have', 'will', 'your'],
  de: ['der', 'die', 'das', 'und', 'fur', 'wir', 'sie', 'ist', 'sind', 'mit', 'hallo', 'guten', 'danke', 'personen', 'ein', 'eine', 'im', 'am', 'mochten', 'unsere', 'ich', 'gerne', 'bei', 'zu', 'von', 'den'],
  it: ['il', 'lo', 'gli', 'di', 'per', 'noi', 'siamo', 'con', 'buongiorno', 'grazie', 'persone', 'una', 'che', 'vorremmo', 'nostro', 'nostra', 'del', 'della', 'sono', 'e', 'un'],
};

// Allergènes dits dans une autre langue, ou par le mot de tous les jours. Le
// français courant est lu par src/utils/allergenes.js.
export const ALLERGENES_ETRANGERS = {
  nuts: 'fruits_coque', nut: 'fruits_coque', 'tree nuts': 'fruits_coque', nusse: 'fruits_coque', nussen: 'fruits_coque', nuss: 'fruits_coque', noci: 'fruits_coque', 'frutta secca': 'fruits_coque', 'frutta a guscio': 'fruits_coque', coque: 'fruits_coque', 'fruits a coques': 'fruits_coque',
  peanut: 'arachides', peanuts: 'arachides', erdnuss: 'arachides', erdnusse: 'arachides', erdnussen: 'arachides', arachidi: 'arachides',
  milk: 'lactose', dairy: 'lactose', milch: 'lactose', laktose: 'lactose', lattosio: 'lactose', latte: 'lactose',
  egg: 'oeufs', eggs: 'oeufs', eier: 'oeufs', ei: 'oeufs', uova: 'oeufs', uovo: 'oeufs',
  fish: 'poissons', fisch: 'poissons', pesce: 'poissons',
  shellfish: 'crustaces', seafood: 'crustaces', prawns: 'crustaces', krustentiere: 'crustaces', krustentieren: 'crustaces', meeresfruchte: 'crustaces', crostacei: 'crustaces', 'fruits de mer': 'crustaces',
  wheat: 'gluten', weizen: 'gluten', glutine: 'gluten', grano: 'gluten',
  soy: 'soja', soia: 'soja', celery: 'celeri', sellerie: 'celeri', sedano: 'celeri',
  mustard: 'moutarde', senf: 'moutarde', senape: 'moutarde', sesam: 'sesame', sesamo: 'sesame',
  sulphites: 'sulfites', sulfite: 'sulfites', sulfiten: 'sulfites', solfiti: 'sulfites', lupins: 'lupin',
};
