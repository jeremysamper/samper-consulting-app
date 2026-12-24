// ─────────────────────────────────────────────────────────────────────────────
// Ce que la note dit des moments, face à un déroulé qui existe déjà : celui d'un
// ancien groupe, d'un groupe reporté, ou corrigé à la main. Une heure dite va à son
// moment ; ce qui était écrit (plats, lieu, nombre, fiches) reste.
//
// Fonctions pures et sans mémoire : la note se relit en entier à chaque frappe, et
// tout repart du même point.
// ─────────────────────────────────────────────────────────────────────────────

import { normalizeSearch } from '../../../utils/searchText.js';
import { deplacerRepas, duLendemain, genreMoment, heurePrincipale, minutesDuMoment, momentPrincipal, trierDeroule } from '../deroule.js';

const nomDe = (m) => normalizeSearch(m.titre).trim();
const serviceDit = (m) => (/midi/.test(nomDe(m)) ? 'midi' : /soir/.test(nomDe(m)) ? 'soir' : '');
const serviceDe = (m) => serviceDit(m) || (m.heure ? (m.heure < '16:00' ? 'midi' : 'soir') : '');
// Un genre que l'on ne vit qu'une fois : « gâteau à 22 h » est le gâteau. Les pauses
// d'un séminaire, elles, sont plusieurs.
const UNE_FOIS = new Set(['repas', 'aperitif', 'gateau', 'ceremonie', 'soiree', 'accueil', 'encas', 'brunch']);

function memeMoment(dit, connu) {
  const genre = genreMoment(dit.titre);
  if (genre === 'autre' || genre !== genreMoment(connu.titre)) return false;
  if (dit.heure && dit.heure === connu.heure) return true;
  if (!UNE_FOIS.has(genre)) return false;
  // « Repas de midi » n'est pas « Repas du soir ».
  const [a, b] = [serviceDe(dit), serviceDe(connu)];
  return genre !== 'repas' || !a || !b || a === b || !(serviceDit(dit) || serviceDit(connu));
}
const ecart = (a, b) => (a.heure && b.heure ? Math.abs(minutesDuMoment(a) - minutesDuMoment(b)) : 0);

// Chaque moment dit et le sien parmi les connus : le même nom d'abord, sinon le même
// genre, à l'heure la plus proche. Rend { paires: Map(id connu, dit), neufs }.
export function apparier(connus, dits) {
  const paires = new Map();
  const prendre = (dit, pareil) => {
    const libres = connus.filter((m) => !paires.has(m.id) && pareil(m)).sort((a, b) => ecart(a, dit) - ecart(b, dit));
    if (libres.length) paires.set(libres[0].id, dit);
    return libres.length > 0;
  };
  const suivants = dits.filter((dit) => !prendre(dit, (m) => nomDe(m) === nomDe(dit))).filter((dit) => !prendre(dit, (m) => memeMoment(dit, m)));
  // Un seul repas de part et d'autre : « repas à midi » déplace celui de 19 h 30,
  // sauf s'il s'appelle « Repas du soir ».
  const repas = (m) => genreMoment(m.titre) === 'repas';
  const seul = dits.filter(repas).length === 1 && connus.filter(repas).length === 1;
  return { paires, neufs: suivants.filter((dit) => !(seul && repas(dit) && prendre(dit, (m) => repas(m) && !serviceDit(m)))) };
}

// Deux déroulés n'en font qu'un : rien de ce qui était dans le premier ne s'efface, ce que
// le second dit d'un moment l'emporte.
export function unirDeroules(connus, dits) {
  const { paires, neufs } = apparier(connus, dits);
  const pris = new Set(connus.map((m) => m.id));
  return { paires, deroule: [
    ...connus.map((m) => { const dit = paires.get(m.id); return dit ? { ...preciser(m, dit), plats: dit.plats || m.plats, liens: { ...m.liens, ...dit.liens } } : m; }),
    ...neufs.map((m) => ({ ...m, id: pris.has(m.id) ? `d-${m.id}` : m.id })),
  ] };
}

// Le moment nommé, sans son heure : le seul de ce nom, sinon le seul de ce genre.
// Rend null quand on ne peut pas trancher.
export function momentNomme(connus, titre) {
  const dit = { titre, heure: '' };
  const [memeNom, memeGenre] = [connus.filter((m) => nomDe(m) === nomDe(dit)), connus.filter((m) => memeMoment(dit, m))];
  const siens = memeNom.length ? memeNom : memeGenre;
  return siens.length === 1 ? siens[0] : null;
}

const DEUX_HEURES = 120;
// Une nouvelle heure de début ; la fin d'avant reste si elle vient encore après.
export function aLHeure(m, heure, fin = '') {
  if (!heure || heure === m.heure) return fin ? { ...m, fin } : m;
  const suite = { ...m, heure };
  const garde = m.fin && ecart(m, suite) <= DEUX_HEURES && minutesDuMoment({ ...m, heure: m.fin }) > minutesDuMoment(suite);
  return { ...suite, fin: fin || (garde ? m.fin : '') };
}

// Ce qui vient d'être dit d'un moment, posé sur lui ; le reste ne bouge pas.
export const preciser = (m, { heure = '', fin = '', lieu = '', nb = null }) => ({ ...aLHeure(m, heure || m.heure, fin), lieu: lieu || m.lieu, nb: nb || m.nb });

// Le repas passe de 19 h 30 à midi : l'apéritif de 17 h et la soirée ne tiennent
// plus, leurs heures se redemandent. À moins de deux heures près, elles restent,
// sauf si le repas passe de l'autre côté. `sauf` : les moments que la note dit.
export function recaler(deroule, avant, apres, sauf) {
  if (!avant || !apres || avant === apres) return deroule;
  const [de, vers] = [minutesDuMoment({ titre: '', heure: avant }), minutesDuMoment({ titre: '', heure: apres })];
  return deroule.map((m) => {
    if (sauf.has(m.id) || duLendemain(m) || (!m.heure && !m.fin)) return m;
    const h = m.heure ? minutesDuMoment(m) : null;
    const tient = Math.abs(vers - de) <= DEUX_HEURES && (h === null || h === de || (h < de) === (h < vers));
    return tient ? m : { ...m, heure: '', fin: '' };
  });
}

// Les moments dits par une lecture. Un seul n'est pas un déroulé (lireDeroule.js),
// mais il a le sien dans celui qui existe. « Arrivée à 18 h » seule reste l'heure du
// groupe, sauf si l'apéritif vient avant le repas : les invités n'arrivent pas à
// l'heure de la table.
const estAccueil = (m) => genreMoment(m.titre) === 'accueil';
export function arriveeAPart(connus, type) {
  const principal = momentPrincipal(connus, type);
  return connus.some(estAccueil) || Boolean(type !== 'seminaire' && principal && trierDeroule(connus).find((m) => m.heure) !== principal);
}
export function momentsDits(lu, connus = [], type = '') {
  if (lu?.deroule?.length) return lu.deroule;
  if (!lu?.seul) return [];
  return estAccueil(lu.seul) && !arriveeAPart(connus, type) ? [] : [lu.seul];
}

// « À midi, gâteau à 15 h » : midi n'est l'heure d'aucun moment nommé, c'est celle
// du groupe.
const heureAPart = (lu, dits) => lu.heureAPart || (lu.heure && !dits.some((m) => m.heure === lu.heure || m.fin === lu.heure) ? lu.heure : '');
// Le groupe change d'heure : son repas suit, les autres se recalent.
function changerDHeure(deroule, avant, heure, type, sauf = []) {
  const deplace = deplacerRepas(deroule, avant, heure, type);
  const bouge = deplace.find((m, i) => m !== deroule[i]);
  const suivi = bouge ? deplace.map((m) => (m === bouge ? aLHeure(deroule.find((x) => x.id === m.id), m.heure) : m)) : deplace;
  return recaler(suivi, avant, heure, new Set([...sauf, ...(bouge ? [bouge.id] : [])]));
}

// Le déroulé d'un ancien groupe, avec ce que la note dit cette fois. Rend
// { deroule, heure } : l'heure du groupe et celle de son repas vont ensemble.
export function reprendreDeroule(acquis, lu, type) {
  const connus = acquis.deroule || [];
  const sienne = heurePrincipale(connus, type);
  const avant = acquis.heure || sienne;
  const dits = momentsDits(lu, connus, type);
  if (dits.length) {
    const { paires, neufs } = apparier(connus, dits);
    const pris = new Set(connus.map((m) => m.id));
    const unis = [
      ...connus.map((m) => {
        const dit = paires.get(m.id);
        return dit ? { ...preciser(m, dit), plats: m.plats || dit.plats } : m;
      }),
      ...neufs.map(({ id: lue, heure, fin, titre, lieu, nb, plats, liens }) => {
        let id = `n-${lue}`;
        while (pris.has(id)) id = `n-${id}`;
        pris.add(id);
        return { id, heure, fin, titre, lieu, nb, plats, liens };
      }),
    ];
    const heure = heurePrincipale(unis, type);
    const nommes = [...paires.keys(), ...unis.slice(connus.length).map((m) => m.id)];
    const aPart = heurePrincipale(dits, type) ? '' : heureAPart(lu, dits);
    if (aPart) return { deroule: trierDeroule(changerDHeure(unis, avant, aPart, type, nommes)), heure: aPart };
    const deroule = trierDeroule(recaler(unis, sienne, heure, new Set(nommes)));
    if (!heurePrincipale(dits, type)) return { deroule, heure: avant || heure };
    return { deroule, heure: type === 'seminaire' && lu.heure && lu.heure < heure ? lu.heure : heure };
  }
  if (lu.heure) return { deroule: changerDHeure(connus, avant, lu.heure, type), heure: lu.heure };
  // « Le soir », d'un groupe qui venait à midi : les heures sont à redire.
  if (lu.moment && avant && (avant < '16:00') !== (lu.moment === 'midi')) return { deroule: connus.map((m) => (m.heure || m.fin ? { ...m, heure: '', fin: '' } : m)), heure: '' };
  return { deroule: connus, heure: avant };
}

// Un déroulé corrigé à la main suit encore la note : ce qu'elle vient de dire d'un
// moment (son heure, son lieu, son nombre) va au sien, ce qu'elle disait déjà n'y
// revient pas. `avant` : la lecture précédente, null quand il n'y en a pas.
//
// Rend { deroule, heure, neufs } : l'heure que la note donne au groupe, et les
// moments qu'elle nomme sans qu'ils y soient.
export function suivreLaNote(d, lu, avant, type) {
  const lire = (x) => { const dits = momentsDits(x, d.deroule, type); return { dits, ...apparier(d.deroule, dits) }; };
  const [ici, vus] = [lire(lu), avant ? lire(avant) : null];
  const principal = momentPrincipal(d.deroule, type);
  // « Apéro à 17 h », seul : l'heure de l'apéritif, pas celle du groupe.
  const heureDite = (x, { dits, paires }, ecrite = false) => {
    const lue = ecrite && x.autreHeure ? '' : x.heure || '';
    if (!dits.length || (type === 'seminaire' && lue && dits.every((m) => !m.heure || lue < m.heure))) return lue;
    return (principal ? paires.get(principal.id)?.heure : heurePrincipale(dits, type)) || heureAPart({ ...x, heure: lue }, dits);
  };
  const disait = avant ? heureDite(avant, vus) : '';
  // Le repas a son heure écrite à la main : « le DJ arrive à 16 h » n'est pas la sienne.
  const dite = heureDite(lu, ici, Boolean(principal) && principal.heure !== disait);
  const heure = dite !== disait ? dite : '';
  const neuve = (m, champ) => {
    const dit = ici.paires.get(m.id)?.[champ];
    return dit && vus && dit !== vus.paires.get(m.id)?.[champ] ? dit : '';
  };
  const deroule = d.deroule.map((m) => {
    if (!ici.paires.has(m.id)) return m;
    const [h, fin, lieu, nb] = [m.id === principal?.id ? '' : neuve(m, 'heure'), neuve(m, 'fin'), neuve(m, 'lieu'), neuve(m, 'nb')];
    return h || fin || lieu || nb ? preciser(m, { heure: h, fin, lieu, nb }) : m;
  });
  return { deroule, heure, neufs: ici.neufs, dejaDits: vus?.neufs || [] };
}
