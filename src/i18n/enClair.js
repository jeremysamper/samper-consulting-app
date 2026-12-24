// ─────────────────────────────────────────────────────────────────────────────
// Dates et petits mots, écrits directement dans la langue demandée. Le traducteur
// (domTranslator.js) ne lit pas un texte de moins de trois lettres, et un mot
// seul y perdrait son sens : « à 19 h » et « 80 à 100 » ne se disent pas pareil
// ailleurs. Une date, elle, change de forme d'une langue à l'autre. Ce qui sort
// d'ici s'affiche sous data-no-translate.
// ─────────────────────────────────────────────────────────────────────────────

// « samedi 12 juin » : la Suisse romande écrirait une virgule après le jour.
export const LOCALES = { fr: 'fr-FR', en: 'en-GB', es: 'es-ES', de: 'de-CH', it: 'it-CH', pt: 'pt-PT' };

const MOTS = {
  // « du 9 au 11 février »
  du: { fr: 'du', en: 'from', es: 'del', de: 'vom', it: 'dal', pt: 'de' },
  au: { fr: 'au', en: 'to', es: 'al', de: 'bis', it: 'al', pt: 'a' },
  // « 80 à 100 personnes »
  a: { fr: 'à', en: 'to', es: 'a', de: 'bis', it: 'a', pt: 'a' },
  // « le 12 ou le 19 »
  ou: { fr: 'ou', en: 'or', es: 'o', de: 'oder', it: 'o', pt: 'ou' },
  // « le 23.12.2026 à 14:05 »
  le: { fr: 'le', en: 'on', es: 'el', de: 'am', it: 'il', pt: 'a' },
  heure: { fr: 'à', en: 'at', es: 'a las', de: 'um', it: 'alle', pt: 'às' },
};
export const petitMot = (mot, langue = 'fr') => MOTS[mot][langue] || MOTS[mot].fr;

// Midi en UTC : la date reste la même partout.
const enDate = (iso) => { const [a, m, j] = iso.split('-').map(Number); return new Date(Date.UTC(a, m - 1, j, 12)); };
function ecrire(iso, langue, options) {
  const texte = new Intl.DateTimeFormat(LOCALES[langue] || LOCALES.fr, { ...options, timeZone: 'UTC' }).format(enDate(iso));
  return LOCALES[langue] && langue !== 'fr' ? texte : texte.replace(/(^| )1 /, (_, avant) => `${avant}1er `);
}
const JOUR_MOIS = { day: 'numeric', month: 'long' };
const an = (annee) => (annee ? { year: 'numeric' } : {});

// « samedi 12 juin 2027 »
export const dateEnClair = (iso, langue = 'fr', { annee = true } = {}) => ecrire(iso, langue, { weekday: 'long', ...JOUR_MOIS, ...an(annee) });
// « 12 juin », ou « 12 juin 2027 »
export const jourEtMois = (iso, langue = 'fr', { annee = false } = {}) => ecrire(iso, langue, { ...JOUR_MOIS, ...an(annee) });
// « juin 2027 »
export const moisEnClair = (iso, langue = 'fr', { annee = true } = {}) => ecrire(`${iso.slice(0, 7)}-15`, langue, { month: 'long', ...an(annee) });

// « du 9 au 11 février 2027 », ou « 9 au 11 février » derrière un jour abrégé.
export function periodeEnClair(debut, fin, langue = 'fr', { annee = true, du = true } = {}) {
  const j = Number(debut.slice(8));
  const memeMois = debut.slice(0, 7) === fin.slice(0, 7);
  const depart = memeMois
    ? (langue === 'de' ? `${j}.` : langue === 'fr' && j === 1 ? '1er' : String(j))
    : ecrire(debut, langue, { ...JOUR_MOIS, ...an(annee && debut.slice(0, 4) !== fin.slice(0, 4)) });
  const texte = `${du ? `${petitMot('du', langue)} ` : ''}${depart} ${petitMot('au', langue)} ${ecrire(fin, langue, { ...JOUR_MOIS, ...an(annee) })}`;
  // « dall'8 all'11 febbraio »
  return langue === 'it' ? texte.replace(/\b(d?al) (?=(?:8|11)\b)/g, "$1l'") : texte;
}
