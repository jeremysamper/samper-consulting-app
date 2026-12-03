// ─────────────────────────────────────────────────────────────────────────────
// Registre des bons cadeaux d'un mois (06.12.2026), sans React ni DOM (testé
// par node --test, registreBons.test.mjs). Source : le registre d'argent lu par
// listMouvementsRapport, où chaque ligne porte son jour (jour d'exploitation,
// ou jour de Zurich de sa date pour une ligne hors caisse).
//
// En circulation : la dette de la maison, la somme des soldes. Elle monte à la
// vente et quand un débit est rendu au bon, elle baisse quand un bon paie un
// repas et quand un bon est remboursé. Au début du mois : tout ce qui précède
// le premier jour ; à la fin : le début plus les mouvements du mois.
// Le fichier CSV suit la forme des exports de la caisse (UTF-8 avec BOM, « ; »,
// « . » décimal, dates JJ.MM.AAAA) : une ligne par mouvement, encadrée par la
// circulation au début et à la fin, puis les totaux du mois.
// ─────────────────────────────────────────────────────────────────────────────

import { csvFeuille } from '../../comptabilite/exportCompta.js';
import { dateCH } from './codeBon.js';

const centimes = (v) => Math.round(Number(v || 0) * 100);
const fr = (c) => c / 100;
const HAUSSE = new Set(['emission', 'recredit']);

export const MOIS_FR = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

export function libelleMois(mois) {
  const [a, m] = String(mois || '').split('-').map(Number);
  return a && m ? `${MOIS_FR[m - 1]} ${a}` : '';
}

export function finDuMois(mois) {
  const [a, m] = String(mois).split('-').map(Number);
  const dernier = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return `${mois}-${String(dernier).padStart(2, '0')}`;
}

export function moisVoisin(mois, n) {
  const [a, m] = String(mois).split('-').map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

// Effet d'un mouvement sur la circulation, en centimes.
export const effet = (m) => (HAUSSE.has(m.genre) ? 1 : -1) * centimes(m.montant);

export function registreDuMois(mouvements, mois) {
  const debut = `${mois}-01`;
  const fin = finDuMois(mois);
  let avant = 0;
  const lignes = [];
  const total = {
    emission: { nombre: 0, c: 0 },
    utilisation: { nombre: 0, c: 0 },
    recredit: { nombre: 0, c: 0 },
    annulation: { nombre: 0, c: 0 },
  };
  (mouvements || []).forEach((m) => {
    const jour = String(m.jour_exploitation || '').slice(0, 10);
    if (!jour || jour > fin || !(m.genre in total)) return;
    if (jour < debut) { avant += effet(m); return; }
    total[m.genre].nombre += 1;
    total[m.genre].c += centimes(m.montant);
    lignes.push({ ...m, jour });
  });
  lignes.sort((x, y) => (x.jour === y.jour
    ? String(x.created_at || '').localeCompare(String(y.created_at || ''))
    : x.jour.localeCompare(y.jour)));
  const periode = lignes.reduce((s, m) => s + effet(m), 0);
  const bloc = (g) => ({ nombre: total[g].nombre, montant: fr(total[g].c) });
  return {
    mois,
    debut,
    fin,
    circulationDebut: fr(avant),
    circulationFin: fr(avant + periode),
    vendus: bloc('emission'),
    debites: bloc('utilisation'),
    rendusAuBon: bloc('recredit'),
    debitesNet: fr(total.utilisation.c - total.recredit.c),
    rembourses: bloc('annulation'),
    lignes,
  };
}

const LIBELLES_CSV = {
  emission: 'Vendu',
  utilisation: 'Débité',
  recredit: 'Rendu au bon',
  annulation: 'Remboursé',
};

function moyenDe(m) {
  if (m.externe) return 'Caisse de la maison';
  if (m.genre === 'utilisation' || m.genre === 'recredit') return 'Ticket de la caisse';
  return m.libelle || { especes: 'Espèces', carte: 'Carte', autre: 'Autre' }[m.moyen] || m.moyen || '';
}

// La feuille { nom, fichier, colonnes, rangs } du registre ; bonsParId donne
// le code et le nom de chaque bon.
export function feuilleRegistre(registre, bonsParId = new Map()) {
  const r = registre;
  const colonnes = [
    { titre: 'Date', largeur: 12 },
    { titre: 'Bon', largeur: 12 },
    { titre: 'Personne', largeur: 28 },
    { titre: 'Mouvement', largeur: 34 },
    { titre: 'Moyen', largeur: 22 },
    { titre: 'Référence du ticket', largeur: 20 },
    { titre: 'Montant', montant: true, largeur: 13 },
  ];
  const rang = (cellules) => ({ cellules });
  const rangs = [rang([dateCH(r.debut), null, null, 'En circulation au début du mois', null, null, r.circulationDebut])];
  r.lignes.forEach((m) => {
    const bon = bonsParId.get(m.bon_id);
    const libelle = m.genre === 'recredit' && m.origine_id ? 'Débit annulé, rendu au bon' : LIBELLES_CSV[m.genre];
    rangs.push(rang([dateCH(m.jour), bon?.code || '', bon?.nom || '', libelle, moyenDe(m), m.ref_externe || '', fr(effet(m))]));
  });
  rangs.push(rang([dateCH(r.fin), null, null, 'En circulation à la fin du mois', null, null, r.circulationFin]));
  rangs.push(rang([]));
  rangs.push(rang([null, null, null, `Vendus (${r.vendus.nombre})`, null, null, r.vendus.montant]));
  rangs.push(rang([null, null, null, `Débités (${r.debites.nombre})`, null, null, -r.debites.montant]));
  if (r.rendusAuBon.nombre) rangs.push(rang([null, null, null, `Rendus aux bons (${r.rendusAuBon.nombre})`, null, null, r.rendusAuBon.montant]));
  if (r.rembourses.nombre) rangs.push(rang([null, null, null, `Remboursés (${r.rembourses.nombre})`, null, null, -r.rembourses.montant]));
  return { id: 'registre-bons', nom: 'Registre des bons', fichier: `bons-cadeaux_${r.mois}.csv`, colonnes, rangs };
}

export const csvRegistre = (registre, bonsParId) => csvFeuille(feuilleRegistre(registre, bonsParId));
