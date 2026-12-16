// ─────────────────────────────────────────────────────────────────────────────
// Carte digitale, lot 2 : ce qu'un client voit un jour donné (contrat C-16).
//
// vueDuJour(version, etats, disponibilites, suggestions, allergenes, jourZurich)
//   - volets datés filtrés : un volet qui porte du et au n'apparaît qu'entre
//     ces jours de Zurich, bornes comprises ;
//   - articles masqués retirés (carte_digitale_etats.masque) ;
//   - articles épuisés marqués : épuisé du jour posé à la main
//     (carte_digitale_etats.epuise_le = le jour), ou état de la caisse du plat
//     lié (rupture du jour, épuisé durable, compteur à zéro : etatDisponibilite) ;
//   - suggestions du moment en tête (du <= jour <= au), dans leur ordre ;
//   - allergènes joints, lus en direct depuis les fiches (jamais copiés dans
//     le contenu) ; régimes tels que cochés.
// Une rubrique vidée par les masques disparaît, un volet vide aussi.
//
// L'éditeur rend ce modèle dans son aperçu ; le lot 3 le rendra côté serveur.
// Util pur, testé par vueDuJour.test.mjs.
// ─────────────────────────────────────────────────────────────────────────────
import { etatDisponibilite } from '../modules/caisse/rupture.js';
import { labelAllergene } from '../utils/allergenes.js';
import { LIBELLES_REGIMES } from './contenu.js';

export const MOT_EPUISE = 'Épuisé';
export const MENTION_SANS_FICHE = 'Allergènes : demandez à l\'équipe.';
export const PREFIXE_ALLERGENES = 'Allergènes : ';

const texte = (v) => String(v ?? '').trim();
const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const lireDans = (source, cle) => {
  if (!source || cle == null) return undefined;
  if (source instanceof Map) return source.get(cle);
  if (Array.isArray(source)) return source.find((x) => x && (x.plat_id === cle || x.article_id === cle));
  return source[cle];
};

// Montant « 46.00 », milliers séparés par une espace (comme carteClient.js).
// Prix nul : « 0.00 » s'écrit tel quel sur une carte digitale (un verre
// offert), contrairement à la carte imprimée.
export function prixTexte(chf) {
  const v = Number(chf);
  if (chf == null || chf === '' || !Number.isFinite(v) || v < 0) return '';
  const [entier, decimales] = v.toFixed(2).split('.');
  return `${entier.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}.${decimales}`;
}

// Un volet daté est-il visible ce jour-là ?
export function voletVisible(volet, jourZurich) {
  if (!volet?.du || !volet?.au) return true;
  return volet.du <= jourZurich && jourZurich <= volet.au;
}

// Une suggestion est-elle du moment ?
export function suggestionDuJour(s, jourZurich) {
  return Boolean(s && s.du && s.au && s.du <= jourZurich && jourZurich <= s.au);
}

// Épuisé de la caisse pour un plat ce jour-là.
export function epuiseParCaisse(platId, disponibilites, jourZurich) {
  if (!platId) return false;
  const { etat } = etatDisponibilite(lireDans(disponibilites, platId), jourZurich);
  return etat === 'rupture' || etat === 'epuise';
}

// Allergènes à joindre à un plat : { ids, libres, sansFiche, texte }.
export function allergenesJoints(platId, allergenes) {
  const a = platId ? lireDans(allergenes, platId) : null;
  if (!a) return { ids: [], libres: [], sansFiche: true, texte: MENTION_SANS_FICHE };
  const ids = a.ids || [];
  const libres = (a.libres || []).map(texte).filter(Boolean);
  if (a.sansFiche) return { ids: [], libres: [], sansFiche: true, texte: MENTION_SANS_FICHE };
  const mots = [...ids.map(labelAllergene), ...libres];
  return { ids, libres, sansFiche: false, texte: mots.length ? PREFIXE_ALLERGENES + mots.join(', ') : '' };
}

export function vueDuJour(version, etats, disponibilites, suggestions, allergenes, jourZurich) {
  if (!version || !JOUR.test(String(jourZurich || ''))) return null;
  const parArticle = new Map((etats || []).filter(Boolean).map((e) => [e.article_id, e]));
  const volets = (version.contenu?.volets || [])
    .filter((v) => voletVisible(v, jourZurich))
    .map((volet) => ({
      id: volet.id,
      titre: texte(volet.titre),
      du: volet.du ?? null,
      au: volet.au ?? null,
      rubriques: (volet.rubriques || []).map((rubrique) => ({
        id: rubrique.id,
        titre: texte(rubrique.titre),
        articles: (rubrique.articles || [])
          .filter((a) => parArticle.get(a.id)?.masque !== true)
          .map((a) => {
            const etat = parArticle.get(a.id);
            const epuiseMain = Boolean(etat?.epuise_le) && String(etat.epuise_le).slice(0, 10) === jourZurich;
            const epuiseCaisse = epuiseParCaisse(a.plat_id, disponibilites, jourZurich);
            return {
              id: a.id,
              platId: a.plat_id ?? null,
              nom: texte(a.nom),
              description: texte(a.description),
              prix: (a.prix || []).map((p) => ({ libelle: texte(p.libelle), chf: p.chf, texte: prixTexte(p.chf) })),
              photo: a.photo || null,
              regimes: (a.regimes || []).map((r) => ({ id: r, libelle: LIBELLES_REGIMES[r] || r })),
              enAvant: a.en_avant === true,
              epuise: epuiseMain || epuiseCaisse,
              epuiseSource: epuiseMain ? 'main' : (epuiseCaisse ? 'caisse' : null),
              allergenes: allergenesJoints(a.plat_id, allergenes),
            };
          }),
      })).filter((r) => r.articles.length > 0),
    }))
    .filter((v) => v.rubriques.length > 0);

  const sugg = (suggestions || [])
    .filter((s) => suggestionDuJour(s, jourZurich))
    .map((s, i) => ({ s, i }))
    .sort((a, b) => (Number(a.s.ordre) || 0) - (Number(b.s.ordre) || 0) || a.i - b.i)
    .map(({ s }) => ({
      id: s.id,
      platId: s.plat_id ?? null,
      titre: texte(s.titre),
      description: texte(s.description),
      prix: s.prix_chf == null ? null : { chf: Number(s.prix_chf), texte: prixTexte(s.prix_chf) },
      epuise: epuiseParCaisse(s.plat_id, disponibilites, jourZurich),
      allergenes: allergenesJoints(s.plat_id, allergenes),
    }));

  return { titre: texte(version.titre), jour: jourZurich, suggestions: sugg, volets };
}
