// Démo de l'app : les consultations anonymes de la carte en ligne (lot 4 de
// la carte par QR), pour que la vue « Carte interactive » des Statistiques
// soit remplie. 90 jours autour d'aujourd'hui, les trois cartes de la démo
// (automne en français et en anglais, menu de midi), au format de la table
// carte_consultations : une ligne par carte, jour, type, source et plat.
// Les nombres suivent la semaine (plus le week-end) et ne doivent rien au
// hasard : la même date donne toujours les mêmes chiffres.
import { ETAB, jour } from './base.js';
import { carteDemoGraphique } from '../../carte/demo.js';

const JOURS = 90;

// Un nombre de 0 à 1 tiré d'un texte, toujours le même pour le même texte.
function graine(texte) {
  let h = 2166136261;
  for (let i = 0; i < texte.length; i += 1) {
    h ^= texte.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

const PROFILS = {
  'cg-demo-automne': { site: 9, table: 7, fiches: 1, plats: 15 },
  'cg-demo-automne-en': { site: 2, table: 2, fiches: 0.5, plats: 8 },
  'cg-demo-midi': { site: 3, table: 5, fiches: 0.7, plats: 6, semaine: true },
};

export function genererConsultationsCarte() {
  const { cartes_graphiques: cartes, cartes_graphiques_zones: zones, cartes_graphiques_pages: pages } = carteDemoGraphique();
  const pageDe = new Map(pages.map((p) => [p.id, p.carte_graphique_id]));
  const lignes = [];
  for (let d = JOURS - 1; d >= 0; d -= 1) {
    const j = jour(-d);
    const jourSemaine = new Date(`${j}T12:00:00Z`).getUTCDay();
    const weekEnd = jourSemaine === 0 || jourSemaine === 6;
    cartes.forEach((c) => {
      const p = PROFILS[c.id];
      if (!p || (p.semaine && weekEnd)) return;
      const elan = weekEnd ? 1.6 : 1;
      ['site', 'table'].forEach((source) => {
        const compte = Math.round(p[source] * elan * (0.6 + graine(`${c.id}:${j}:${source}`)));
        if (compte > 0) lignes.push({ carte_graphique_id: c.id, etablissement_id: ETAB, jour: j, type: 'ouverture', source, plat_id: null, compte });
      });
      const platsCarte = zones.filter((z) => pageDe.get(z.page_id) === c.id).map((z) => z.plat_id).slice(0, p.plats);
      platsCarte.forEach((platId, rang) => {
        const gout = graine(`${platId}:gout`) * 2.2 + (rang < 3 ? 1 : 0);
        const compte = Math.round(p.fiches * elan * gout * graine(`${c.id}:${j}:${platId}`) * 3);
        if (compte <= 0) return;
        const source = graine(`${c.id}:${j}:${platId}:source`) < 0.55 ? 'table' : 'site';
        lignes.push({ carte_graphique_id: c.id, etablissement_id: ETAB, jour: j, type: 'fiche', source, plat_id: platId, compte });
      });
    });
  }
  return lignes;
}
