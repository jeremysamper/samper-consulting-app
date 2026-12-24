// ─────────────────────────────────────────────────────────────────────────────
// Modifier un groupe déjà confirmé : le brouillon, ce qui change, ce que cela
// entraîne et ce qui part à la base. Sans React ni base ; sans la lecture d'une
// note, qui se charge à part (lecture.js).
//
// Le brouillon a la forme d'une demande : l'écran reprend ses pièces. Un séjour
// de trois jours fait trois groupes, qui se modifient ensemble : `jours` est leur
// nombre, le premier porte le brouillon.
// ─────────────────────────────────────────────────────────────────────────────

import { sortAllergenes } from '../../../utils/allergenes.js';
import { normalizeSearch } from '../../../utils/searchText.js';
import { zurichAjouterJours } from '../../../utils/zurichTime.js';
import { accorder, deplacerRepas, derouleEcrit, genreMoment, momentPrincipal, nouveauMoment, suivreLaCase } from '../deroule.js';
import { choixEstVide, convives, normaliserChoix, rubriquesDuChoix, selectionRubrique } from '../choixMenu.js';
import { menuEffectif } from '../devis/menuPersonnalise.js';
import { motMenu, typeMenu } from '../typesGroupe.js';
import { cleTelephone, contactDe, contactDuGroupe, finDuSejour, langueNotee, nouvelleDemande } from './demande.js';
import { joursDe } from './disponibilite.js';
import { preciser, recaler, reprendreDeroule, unirDeroules } from './momentsDits.js';

const texte = (v) => String(v || '').trim();
const enNombre = (v) => (Number.isInteger(v) && v >= 0 ? v : null);

// ── Un séjour de plusieurs jours ───────────────────────────────────────────
// « Jour 2 sur 3 » ouvre la note de chaque groupe d'un séjour. Le brouillon ne le
// montre pas, l'écriture le remet.
const RANG = /^Jour (\d+) sur (\d+)(?:\n|$)/;
function rangDe(groupe) {
  const x = RANG.exec(groupe.commentaires || '');
  return x ? { jour: Number(x[1]), sur: Number(x[2]) } : null;
}
const sansRang = (commentaires) => String(commentaires || '').replace(RANG, '');
const avecRang = (note, rang) => [rang && rang.sur > 1 ? `Jour ${rang.jour} sur ${rang.sur}` : '', texte(note)].filter(Boolean).join('\n');

// Les jours du même séjour, le groupe compris, dans l'ordre. `annules` : ceux
// d'un séjour annulé, pour le rétablir.
export function joursDuGroupe(groupe, groupes, { annules = false } = {}) {
  const rang = rangDe(groupe);
  if (!rang) return [groupe];
  const debut = (g, r) => zurichAjouterJours(g.dateEvenement, 1 - r.jour);
  const autres = groupes.filter((g) => {
    const r = g.id !== groupe.id && g.annule === annules && g.typeGroupe === groupe.typeGroupe && g.nom === groupe.nom && rangDe(g);
    return r && r.sur === rang.sur && debut(g, r) === debut(groupe, rang);
  });
  return [groupe, ...autres].sort((a, b) => a.dateEvenement.localeCompare(b.dateEvenement));
}

// Le séjour tel que le client le dit : du premier au dernier jour.
export const dateDuSejour = (jours) => ({ date: jours[0].dateEvenement, fin: finDuSejour(jours[0].dateEvenement, jours.length), jourDit: null });

// ── Le brouillon ───────────────────────────────────────────────────────────
export function brouillonDe(groupe, jours = 1) {
  const { telephone, email } = contactDuGroupe(groupe);
  return {
    ...nouvelleDemande({ id: groupe.id }),
    type: groupe.typeGroupe, dates: [{ date: groupe.dateEvenement, fin: finDuSejour(groupe.dateEvenement, jours), jourDit: null }],
    nbJours: jours > 1 ? jours : null,
    heure: texte(groupe.heure).slice(0, 5), nbMin: groupe.nbPax, nbMax: groupe.nbPax,
    enfants: enNombre(groupe.nbEnfants), vegetariens: enNombre(groupe.nbVegetariens),
    nom: groupe.nom || '', telephone, email, langue: langueNotee(groupe.commentaires), menuNumero: groupe.menuNumero || null,
    occasion: groupe.occasion || '', menuType: groupe.menuType || null, deroule: groupe.deroule || [],
    allergenesIds: sortAllergenes(groupe.allergenesIds || []), allergiesNote: groupe.allergiesNote || '',
    brigade: sansRang(groupe.commentaires), modifications: groupe.modifications || '',
  };
}

// Ce que la lecture d'une note doit savoir du groupe pour compter depuis lui.
export function baseDeLecture(groupe, menus = [], jours = 1) {
  const b = brouillonDe(groupe);
  return {
    nom: b.nom, type: b.type, date: groupe.dateEvenement, jours, heure: b.heure, nb: b.nbMax, enfants: b.enfants, vegetariens: b.vegetariens,
    telephone: b.telephone, email: b.email, allergenesIds: b.allergenesIds, allergiesNote: b.allergiesNote, menus, deroule: b.deroule,
  };
}

// ── La note du changement ──────────────────────────────────────────────────
// Elle se relit en entier à chaque frappe, depuis le groupe enregistré. Une case
// corrigée à la main ne bouge plus (`mains`).
const CHAMPS = {
  heure: 'heure', nb: 'nbMax', enfants: 'enfants', vegetariens: 'vegetariens', telephone: 'telephone',
  email: 'email', menuNumero: 'menuNumero', allergenesIds: 'allergenesIds', allergiesNote: 'allergiesNote',
};
const aLaSuite = (avant, lignes) => [texte(avant), ...lignes.filter((l) => !texte(avant).toLowerCase().includes(l.toLowerCase()))].filter(Boolean).join('\n');

export function lireDansLeBrouillon(d, lu, groupe, jours = 1) {
  const depart = brouillonDe(groupe, jours);
  const tenues = new Set(d.mains);
  const suite = { ...d, periode: tenues.has('dates') ? null : lu.periode || null, demandes: lu.demandes || [], annule: Boolean(lu.annule), reporte: Boolean(lu.reporte), langue: tenues.has('langue') ? d.langue : lu.langue || depart.langue };
  const duree = lu.nbJours || jours;
  if (!tenues.has('dates')) {
    // « Reporter en septembre » : le jour est à choisir.
    suite.dates = suite.periode ? [] : (lu.dates || depart.dates).map((x) => ({ ...x, fin: finDuSejour(x.date, duree) }));
    suite.nbJours = duree > 1 ? duree : null;
  } else if (lu.nbJours && lu.nbJours !== d.dureeLue && suite.dates.length === 1) {
    // La durée, dite après avoir touché la date.
    suite.dates = [{ ...suite.dates[0], fin: finDuSejour(suite.dates[0].date, lu.nbJours) }];
  }
  suite.dureeLue = lu.nbJours || null;
  Object.entries(CHAMPS).forEach(([dit, champ]) => {
    if (!tenues.has(champ)) suite[champ] = lu[dit] ?? depart[champ];
  });
  ['type', 'occasion', 'nom', 'modifications'].forEach((champ) => { if (!tenues.has(champ)) suite[champ] = depart[champ]; });
  // Un menu dit dans la note est l'un de ceux du type que le groupe a déjà.
  if (!tenues.has('menuNumero')) suite.menuType = depart.menuType;
  // Le repas suit l'heure du groupe, et l'heure du groupe son repas corrigé. À
  // chaque frappe, tout repart du groupe, ou du déroulé tel qu'on l'a corrigé avec
  // ce que la note disait alors.
  const tenu = tenues.has('deroule');
  const dits = lu.moments || [];
  const repere = tenu ? d.repere || { deroule: d.deroule, heure: d.heure, heureLue: d.dejaDits?.heure ? lu.heure : d.heureLue, moments: d.dejaDits ? dits.filter((m) => d.dejaDits.moments.includes(m.id)) : d.momentsLus || [] } : { deroule: depart.deroule, heure: depart.heure, moments: [] };
  if (tenu && !tenues.has('heure')) suite.heure = lu.heure && lu.heure !== repere.heureLue ? lu.heure : repere.heure;
  const aLaMain = tenues.has('heure');
  suite.deroule = (aLaMain ? suivreLaCase : deplacerRepas)(repere.deroule, repere.heure, suite.heure, suite.type);
  // Du soir à midi, les heures des autres moments se redemandent.
  if (!tenu && !(aLaMain && suite.deroule === repere.deroule)) suite.deroule = recaler(suite.deroule, repere.heure, suite.heure, new Set([...dits.map((m) => m.id), ...suite.deroule.filter((m) => !repere.deroule.includes(m)).map((m) => m.id)]));
  // « L'apéro passe à 18 h » : lui seul. L'heure du groupe, corrigée à la main, reste
  // celle de son repas.
  const principal = tenues.has('heure') ? momentPrincipal(repere.deroule, suite.type) : null;
  const tient = (m, champ) => champ === 'heure' && principal?.id === m.id && principal.heure === repere.heure;
  suite.deroule = suite.deroule.map((m) => {
    const [dit, deja] = [dits, repere.moments].map((liste) => liste.find((x) => x.id === m.id));
    return dit ? preciser(m, Object.fromEntries(Object.entries(dit).filter(([champ, v]) => v !== deja?.[champ] && !tient(m, champ)))) : m;
  });
  Object.assign(suite, { repere: tenu ? repere : null, dejaDits: null, momentsLus: dits, heureLue: lu.heure || '' });
  suite.nbMin = suite.nbMax;
  if (!tenues.has('brigade')) suite.brigade = aLaSuite(depart.brigade, lu.reste || []);
  return suite;
}

// Une case remplie à la main.
export function corriger(d, champs) {
  const poses = accorder(d, champs);
  const suite = { ...d, ...poses, mains: [...new Set([...d.mains, ...Object.keys(champs)])] };
  if ('deroule' in champs || 'heure' in champs) suite.repere = null;
  if ('nbMax' in champs) suite.nbMin = suite.nbMax;
  if ('dates' in champs) suite.periode = null;
  return suite;
}

// Une demande commencée pour un client qui a déjà son groupe : sa note se relit
// comme un changement, ses cases remplies à la main se reprennent.
// Son déroulé complète celui du groupe : rien de ce qui y était ne s'efface.
export function reprendreSaisie(groupe, demande, jours = 1) {
  const d = { ...brouillonDe(groupe, jours), note: demande?.note || '' };
  if (!demande) return d;
  const { paires, deroule: uni } = unirDeroules(d.deroule, demande.deroule || []);
  const [seule] = demande.dates;
  const cases = {
    dates: demande.dates.length === 1 ? [{ date: seule.date, fin: seule.fin || finDuSejour(seule.date, jours), jourDit: null }] : null,
    heure: demande.heure, nbMax: demande.nbMax, enfants: demande.enfants, vegetariens: demande.vegetariens,
    telephone: demande.telephone, email: demande.email, allergenesIds: demande.allergenesIds, allergiesNote: demande.allergiesNote,
    deroule: demande.deroule?.length ? uni : [],
  };
  const remplies = Object.entries(cases).filter(([champ, v]) => demande.mains.includes(champ === 'nbMax' ? 'nb' : champ) && v !== null && v !== '' && v?.length !== 0);
  if (!remplies.length) return d;
  const suite = corriger(d, Object.fromEntries(remplies));
  // Ce que la note disait est déjà dans ce déroulé, corrigé depuis.
  if (demande.mains.includes('deroule')) suite.dejaDits = { heure: Boolean(demande.heure), moments: [...paires.keys()] };
  if (suite.dejaDits?.heure) Object.assign(suite, { deroule: deplacerRepas(suite.deroule, suite.heure, demande.heure, suite.type), heure: demande.heure });
  return suite;
}

// Tout le séjour, ou un seul de ses jours : la saisie passe de l'un à l'autre. La
// date et les notes de chaque jour lui restent propres, et son déroulé quand il
// n'est pas celui du groupe d'avant.
export function changerDeJours(groupe, d, jours, avant = groupe) {
  const suite = { ...brouillonDe(groupe, jours), note: d.note };
  const propres = ['dates', 'brigade', 'modifications', ...(memeDeroule(avant.deroule, groupe.deroule) ? [] : ['deroule'])];
  const champs = d.mains.filter((c) => !propres.includes(c));
  if (!champs.length) return suite;
  const corrige = corriger(suite, Object.fromEntries(champs.map((c) => [c, d[c]])));
  if (!champs.includes('deroule')) return corrige;
  // Ce que la note disait est déjà dans ce déroulé.
  return { ...corrige, momentsLus: d.momentsLus, heureLue: d.heureLue, ...(d.heure !== brouillonDe(avant).heure ? { heure: d.heure } : {}) };
}

// ── Ce qui change ──────────────────────────────────────────────────────────
const memeDeroule = (a, b) => JSON.stringify(derouleEcrit(a)) === JSON.stringify(derouleEcrit(b));
const memes = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...(b || [])].sort());

// Le numéro écrit autrement est le même numéro.
const contactChange = (d, depart) => cleTelephone(d.telephone) !== cleTelephone(depart.telephone)
  || texte(d.email).toLowerCase() !== texte(depart.email).toLowerCase();

// La liste, dans l'ordre où elle se lit : { champ, avant, apres }.
export function differences(d, groupe, jours = 1) {
  const a = brouillonDe(groupe);
  const liste = [];
  const comparer = (champ, avant, apres, pareil = avant === apres) => { if (!pareil) liste.push({ champ, avant, apres }); };
  const seule = d.dates.length === 1 ? d.dates[0] : null;
  if (seule?.date) {
    comparer('date', groupe.dateEvenement, seule.date);
    comparer('duree', jours, joursDe(seule).length);
  }
  comparer('heure', a.heure, d.heure || '');
  if (d.nbMax) comparer('nombre', a.nbMax, d.nbMax);
  comparer('enfants', a.enfants || 0, d.enfants || 0);
  comparer('vegetariens', a.vegetariens || 0, d.vegetariens || 0);
  comparer('type', a.type, d.type);
  comparer('occasion', texte(a.occasion), texte(d.occasion));
  comparer('menu', motMenu(groupe), motMenu(enGroupe(d)), !menuChange(d, groupe));
  comparer('deroule', a.deroule, d.deroule, memeDeroule(a.deroule, d.deroule));
  comparer('nom', texte(a.nom), texte(d.nom));
  if (contactChange(d, a)) liste.push({ champ: 'contact', avant: contactDe(a), apres: contactDe(d) });
  comparer('allergies', a.allergiesNote, d.allergiesNote, memes(a.allergenesIds, d.allergenesIds) && texte(a.allergiesNote) === texte(d.allergiesNote));
  comparer('modifications', texte(a.modifications), texte(d.modifications));
  comparer('brigade', texte(a.brigade), texte(d.brigade));
  return liste;
}

// Le même changement sur un autre jour du séjour, posé à sa date. Ses notes et
// ses modifications de menu lui restent propres, comme son déroulé dès qu'il
// n'est pas celui des autres jours.
const PARTAGES = {
  heure: ['heure'], nombre: ['nbMin', 'nbMax'], enfants: ['enfants'], vegetariens: ['vegetariens'], type: ['type'], occasion: ['occasion'], menu: ['menuNumero', 'menuType'], deroule: ['deroule'],
  nom: ['nom'], contact: ['telephone', 'email'], allergies: ['allergenesIds', 'allergiesNote'],
};
export function memeChangement(d, groupe, autre, date) {
  const suite = { ...brouillonDe(autre), dates: [{ date, fin: null, jourDit: null }] };
  const changes = differences(d, groupe).map((x) => x.champ);
  const lePropre = !memeDeroule(autre.deroule, groupe.deroule);
  changes.filter((champ) => champ !== 'deroule' || !lePropre).forEach((champ) => (PARTAGES[champ] || []).forEach((c) => { suite[c] = d[c]; }));
  // Un autre type sans menu à lui : chaque jour garde le sien, d'où qu'il vienne.
  if (changes.includes('type') && !changes.includes('menu')) suite.menuType = suite.menuNumero && typeMenu(autre) !== suite.type ? typeMenu(autre) : null;
  if (lePropre && changes.includes('heure')) suite.deroule = deplacerRepas(suite.deroule, texte(autre.heure).slice(0, 5), suite.heure, suite.type);
  return suite;
}

// Ce qui empêche d'enregistrer : la case à remplir. La base refuse plus
// d'enfants, ou plus de végétariens, que de personnes.
export function empechements(d) {
  const liste = [];
  if (d.dates.length !== 1 || !d.dates[0].date) liste.push(d.dates.length > 1 ? 'choix' : 'date');
  if (!d.nbMax) liste.push('nombre');
  else if (Math.max(d.enfants || 0, d.vegetariens || 0) > d.nbMax) liste.push('repartition');
  if (!texte(d.nom)) liste.push('nom');
  return liste;
}

// ── Ce que cela entraîne ───────────────────────────────────────────────────
// menu : celui que la cuisine lit après le changement ; complements : la carte
// des compléments du type ; menus : tous, pour les plats pris dans un autre menu.
export function effets(d, groupe, { menu = null, complements = null, menus = [], devis = [], factures = [], jours = 1 } = {}) {
  const change = new Set(differences(d, groupe, jours).map((x) => x.champ));
  if (!change.size) return [];
  const liste = [];
  const autreMenu = menuChange(d, groupe);
  const typeGroupe = typeMenu(enGroupe(d));
  const date = d.dates.length === 1 ? d.dates[0].date : groupe.dateEvenement;
  if (groupe.menuPersonnalise && autreMenu) liste.push({ id: 'ajuste', devis: groupe.menuPersonnalise.devisNumero || '' });
  if (!choixEstVide(groupe.choix)) {
    if (autreMenu) liste.push({ id: 'choix' });
    else {
      const choix = normaliserChoix(groupe.choix);
      const rubriques = rubriquesDuChoix({ menu, complements, typeGroupe, dateISO: date });
      if (change.has('date')) {
        const avant = new Set(rubriquesDuChoix({ menu, complements, typeGroupe, dateISO: groupe.dateEvenement })
          .flatMap((r) => selectionRubrique(r, choix, menus)).filter((s) => !s.horsSaison).map((s) => s.cle));
        // Une rubrique sans aucun plat ce jour-là a disparu de la liste.
        const servis = new Set(rubriques.flatMap((r) => selectionRubrique(r, choix, menus)).filter((s) => !s.horsSaison).map((s) => s.cle));
        const plats = Object.values(choix.sections).flatMap((s) => s.items).filter((x) => avant.has(x.id) && !servis.has(x.id)).map((x) => x.libelle);
        if (plats.length) liste.push({ id: 'saison', plats });
      }
      if (change.has('nombre') || change.has('enfants')) {
        const { adultes } = convives({ nbPax: d.nbMax, nbEnfants: d.enfants, nbVegetariens: d.vegetariens });
        const rubrique = rubriques.filter((r) => r.regle.mode === 'carte')
          .map((r) => ({ nom: r.label, total: selectionRubrique(r, choix, menus).filter((s) => !s.horsSaison).reduce((n, s) => n + (Number(s.quantite) || 0), 0) }))
          .find((r) => r.total > 0 && r.total !== adultes);
        if (rubrique) liste.push({ id: 'quantites', assiettes: rubrique.total, convives: adultes });
      }
    }
  }
  if (['date', 'duree', 'heure', 'nombre', 'enfants', 'menu', 'type'].some((c) => change.has(c))) {
    // Un devis refait avant le groupe dit déjà la date et le nombre.
    const aRefaire = autreMenu || change.has('enfants') ? devis
      : devis.filter((x) => x.dateEvenement !== date || texte(x.heure).slice(0, 5) !== (d.heure || '') || Number(x.nbPax) !== d.nbMax);
    if (aRefaire.length) liste.push({ id: 'devis', devis: aRefaire });
    // Un acompte ne dit pas le nombre, il dit la date.
    const fausses = factures.filter((f) => f.type !== 'acompte' || change.has('date'));
    if (fausses.length) liste.push({ id: 'facture', factures: fausses });
  }
  if (groupe.statut !== 'a_lire') liste.push({ id: 'relire' });
  return liste;
}

// Les mêmes effets de plusieurs jours se disent une fois.
function reunir(tous) {
  const par = new Map();
  tous.forEach((x) => {
    const deja = par.get(x.id);
    if (!deja) par.set(x.id, x);
    else if (x.plats) par.set(x.id, { ...deja, plats: [...new Set([...deja.plats, ...x.plats])] });
  });
  return [...par.values()];
}

// Les effets sur tout un séjour : `jours`, ses groupes tels qu'ils sont encore. Les
// devis et les factures sont ceux du séjour entier.
export function effetsDuSejour(d, jours, { menuDe, menus = [], devis = [], factures = [] }) {
  const [premier] = jours;
  const dates = d.dates.length === 1 && d.dates[0].date ? joursDe(d.dates[0]) : [];
  const suivants = jours.slice(1, dates.length || jours.length)
    .map((g, i) => ({ g, x: memeChangement(d, premier, g, dates[i + 1] || g.dateEvenement) }));
  return reunir([{ g: premier, x: d }, ...suivants].flatMap(({ g, x }, i) => {
    const { principal, complements } = menuEffectif(g, menuDe);
    return effets(x, g, { menu: principal, complements, menus, ...(i ? {} : { devis, factures, jours: jours.length }) });
  }));
}

// Ce qu'il reste à revoir une fois le changement écrit. `ecrit` : le groupe tel
// qu'il est enregistré ; `tables` : celles que la salle lui a posées.
export function aRevoir(entraine, ecrit, tables = []) {
  const suites = Object.fromEntries(entraine.map((x) => [x.id, x]));
  const choix = ecrit.menuNumero && (suites.choix || suites.saison || suites.quantites || choixEstVide(ecrit.choix));
  return {
    choix: choix ? suites.quantites || suites.saison || {} : null,
    devis: suites.devis?.devis || [], factures: suites.facture?.factures || [], relire: Boolean(suites.relire), tables,
  };
}

// ── Vers la base ───────────────────────────────────────────────────────────
const enGroupe = (d) => ({ typeGroupe: d.type, menuNumero: d.menuNumero || null, menuType: d.menuType || null });
const menuChange = (d, groupe) => (d.menuNumero || null) !== (groupe.menuNumero || null) || typeMenu(enGroupe(d)) !== typeMenu(groupe);

// Un contact écrit en toutes lettres (« Mme Dupont, 079… ») garde ses mots : seuls
// le numéro et l'adresse y changent.
function contactApres(d, depart, groupe) {
  let contact = texte(groupe.contact);
  const mettre = (avant, apres) => {
    if (avant && contact.includes(avant)) contact = contact.replace(avant, () => apres);
    else if (apres) contact = [contact, apres].filter(Boolean).join(', ');
  };
  if (cleTelephone(d.telephone) !== cleTelephone(depart.telephone)) mettre(depart.telephone, texte(d.telephone));
  if (texte(d.email).toLowerCase() !== texte(depart.email).toLowerCase()) mettre(depart.email, texte(d.email));
  return contact.split(/[,;]/).map((x) => x.trim()).filter(Boolean).join(', ');
}

export function contenuDuChangement(d, groupe, rang = rangDe(groupe)) {
  const depart = brouillonDe(groupe);
  const autreMenu = menuChange(d, groupe);
  return {
    dateEvenement: d.dates[0].date, heure: d.heure || '', typeGroupe: d.type, menuNumero: d.menuNumero || null,
    occasion: texte(d.occasion), menuType: d.menuType || null, deroule: d.deroule || [],
    nom: texte(d.nom),
    contact: contactChange(d, depart) ? contactApres(d, depart, groupe) : groupe.contact || '',
    nbPax: d.nbMax, nbEnfants: d.enfants, nbVegetariens: d.vegetariens,
    allergenesIds: sortAllergenes(d.allergenesIds), allergiesNote: d.allergiesNote || '',
    modifications: d.modifications || '', commentaires: avecRang(d.brigade, rang),
    ...(autreMenu && !choixEstVide(groupe.choix) ? { choix: {} } : {}),
    ...(autreMenu && groupe.menuPersonnalise ? { oublierMenuAjuste: true } : {}),
  };
}

// Tout ce qui s'écrit, jour par jour : { genre: 'modifier' | 'creer' | 'annuler' }.
// Le premier jour passe en dernier : après une coupure, la reprise compte depuis
// le même point. `cle(i)` : l'identifiant d'un jour ajouté, le même à la reprise.
export function ecritures(d, jours, cle) {
  const dates = joursDe(d.dates[0]);
  const [premier] = jours;
  // Un jour modifié seul garde son rang dans le séjour.
  const rang = (i) => (dates.length === 1 && jours.length === 1 ? rangDe(premier) : { jour: i + 1, sur: dates.length });
  const memeRang = (g, r) => JSON.stringify(rangDe(g)) === JSON.stringify(r.sur > 1 ? r : null);
  const suite = dates.slice(1).map((date, k) => {
    const i = k + 1;
    const g = jours[i];
    if (g) {
      const x = memeChangement(d, premier, g, date);
      return differences(x, g).length || !memeRang(g, rang(i)) ? { genre: 'modifier', id: g.id, contenu: contenuDuChangement(x, g, rang(i)) } : null;
    }
    const { nbEnfants, nbVegetariens, ...contenu } = contenuDuChangement({ ...d, modifications: '' }, { ...premier, choix: {}, menuPersonnalise: null }, rang(i));
    return { genre: 'creer', groupe: { ...contenu, id: cle(i), dateEvenement: date }, convives: { nbEnfants, nbVegetariens } };
  });
  return [
    ...suite.filter(Boolean),
    ...jours.slice(dates.length).map((g) => ({ genre: 'annuler', id: g.id })),
    { genre: 'modifier', id: premier.id, contenu: contenuDuChangement(d, premier, rang(0)) },
  ];
}

// ── Refaire, reporter ──────────────────────────────────────────────────────
// « Refaire ce groupe » : une demande neuve, remplie avec lui. La date se
// redemande.
export function demandeDepuisGroupe(groupe, { id, maintenant = null, auteur = '', jours = 1 }) {
  const b = brouillonDe(groupe, jours);
  const champs = ['type', 'occasion', 'deroule', 'nbJours', 'nbMin', 'nbMax', 'enfants', 'vegetariens', 'heure', 'nom', 'telephone', 'email', 'langue', 'allergenesIds', 'allergiesNote'];
  const acquis = Object.fromEntries(champs.map((c) => [c, b[c]]).filter(([, v]) => (Array.isArray(v) ? v.length : v)));
  return {
    ...nouvelleDemande({ id, maintenant, auteur }), ...acquis, acquis,
    menuNumero: b.menuNumero, menuType: b.menuType, modifications: b.modifications, brigade: b.brigade || null,
  };
}

// « Reporté, date à définir » : la demande attend la nouvelle date à la place du
// groupe. `jours` : ceux que l'on reporte.
export const demandeReportee = (jours, { note = '', periode = null, ...neuve }) => ({
  ...demandeDepuisGroupe(jours[0], { ...neuve, jours: jours.length }),
  note: note.trim() || 'Reporté.', periode, reporteDe: jours.map((g) => g.id),
});

// Une demande notée par une version d'avant le déroulé n'a pas gardé celui du
// groupe qu'elle reporte, ni sa fête, ni un menu pris dans un autre type : ce
// qu'elle n'a jamais connu revient du groupe, ce que l'équipe a écrit reste.
export function completerAncienne(d, ancien) {
  if (!d.ancienne || !ancien) return d;
  const tenue = (champ) => d.mains.includes(champ);
  const suite = { ...d };
  if (!d.occasion && !tenue('occasion') && ancien.occasion) suite.occasion = ancien.occasion;
  if (!tenue('deroule') && ancien.deroule?.length) {
    // « Apéro à 17 h » : l'apéritif du groupe reporté, pas un apéritif dînatoire.
    const faux = d.type === 'apero_dinatoire' && ancien.typeGroupe !== d.type && !tenue('type') && !/dinatoire/.test(normalizeSearch(d.note))
      && ancien.deroule.some((m) => genreMoment(m.titre) === 'repas');
    if (faux) suite.type = ancien.typeGroupe;
    const dit = { heure: faux ? '' : d.heure, moment: d.moment, deroule: d.deroule, seul: faux && d.heure ? nouveauMoment({ titre: 'Apéritif', heure: d.heure }) : null };
    const repris = reprendreDeroule({ deroule: ancien.deroule, heure: texte(ancien.heure).slice(0, 5) }, dit, suite.type || ancien.typeGroupe);
    suite.deroule = repris.deroule;
    if (!tenue('heure')) suite.heure = repris.heure;
    else suite.deroule = deplacerRepas(suite.deroule, repris.heure, d.heure, suite.type || ancien.typeGroupe);
  }
  if (!d.menuNumero && !tenue('menuDit') && ancien.menuType && (!suite.type || suite.type === ancien.typeGroupe)) Object.assign(suite, { menuNumero: ancien.menuNumero, menuType: ancien.menuType });
  return ['type', 'heure', 'occasion', 'deroule', 'menuNumero'].some((champ) => suite[champ] !== d[champ]) ? suite : d;
}

// La nouvelle date est dite : les groupes reportés reviennent, chacun avec ses
// plats, ses notes et son devis tant que le menu reste le même. `lot` : ce que la
// demande créerait (versGroupes) ; un jour de plus est un groupe neuf.
export function reprendreReporte(demande, anciens, lot) {
  const d = completerAncienne(demande, anciens[0]);
  const repris = d === demande ? {} : { ...(d.type ? { typeGroupe: d.type } : {}), heure: d.heure || '', occasion: d.occasion, deroule: d.deroule, menuNumero: d.menuNumero, menuType: d.menuType };
  return lot.map(({ groupe: cree, convives: compte }, i) => {
    const groupe = { ...cree, ...repris };
    const ancien = anciens[i];
    if (!ancien) return { groupe, convives: compte };
    const x = { ...d, type: groupe.typeGroupe };
    const contenu = i === 0 ? { ...groupe, ...compte }
      : contenuDuChangement(memeChangement(x, anciens[0], ancien, groupe.dateEvenement), ancien, { jour: i + 1, sur: lot.length });
    const autreMenu = menuChange({ menuNumero: contenu.menuNumero, menuType: contenu.menuType, type: contenu.typeGroupe }, ancien);
    return {
      id: ancien.id,
      contenu: {
        ...contenu, annule: false,
        ...(autreMenu && !choixEstVide(ancien.choix) ? { choix: {} } : {}),
        ...(autreMenu && ancien.menuPersonnalise ? { oublierMenuAjuste: true } : {}),
      },
    };
  });
}
