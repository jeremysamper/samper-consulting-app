// ─────────────────────────────────────────────────────────────────────────────
// Carte interactive : les versions d'une carte dans d'autres langues (lot 4).
// Règles pures de l'éditeur, testées dans versionsCarte.test.mjs.
//
// La clé d'une traduction est le texte français sans ses blancs de bord
// (espaces, tabulations, retours à la ligne), comme carte_publique la cherche
// (btrim avec ces quatre signes) : jamais String.trim, qui retire aussi les
// espaces insécables et ne trouverait plus la ligne.
// ─────────────────────────────────────────────────────────────────────────────
import { LANGUES } from '../../../carte/langues.js';

export const cleTraduction = (texte) => String(texte ?? '').replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');

const langueDe = (v) => v?.langue || 'fr';

// Les versions dans l'ordre des langues de la page publique.
export function versionsEnOrdre(versions) {
  return [...(Array.isArray(versions) ? versions : [])]
    .sort((a, b) => LANGUES.indexOf(langueDe(a)) - LANGUES.indexOf(langueDe(b)));
}

// Les langues qu'on peut encore ajouter à la carte.
export function languesAjoutables(versions) {
  const prises = new Set((Array.isArray(versions) ? versions : []).map(langueDe));
  return LANGUES.filter((l) => !prises.has(l));
}

// La version de référence : la française, sinon la plus ancienne.
export function versionFrancaise(versions) {
  const liste = Array.isArray(versions) ? versions : [];
  return liste.find((v) => langueDe(v) === 'fr') || liste[0] || null;
}

// L'adresse proposée pour une version : celle de la carte suivie de la langue
// (« woodland-automne-en »), dans la limite de 40 signes.
export function adresseVersion(base, langue) {
  const b = String(base || '').replace(/-+$/g, '');
  if (!langue || langue === 'fr') return b;
  const suffixe = `-${langue}`;
  return `${b.slice(0, 40 - suffixe.length).replace(/-+$/g, '')}${suffixe}`;
}

// Les textes à traduire : le nom et la description de chaque plat de la
// carte, chacun une fois, dans l'ordre de la carte.
export function textesDesPlats(plats) {
  const vus = new Set();
  const textes = [];
  (Array.isArray(plats) ? plats : []).forEach((p) => {
    if (!p || p.actif === false) return;
    ['nom', 'description'].forEach((champ) => {
      const source = cleTraduction(p[champ]);
      if (!source || vus.has(source)) return;
      vus.add(source);
      textes.push({ platId: p.id, champ, source });
    });
  });
  return textes;
}

// Les lots envoyés au traducteur : 40 textes au plus par appel.
export function lotsATraduire(sources, taille = 40) {
  const liste = [...new Set((sources || []).filter(Boolean))];
  const lots = [];
  for (let i = 0; i < liste.length; i += taille) lots.push(liste.slice(i, i + taille));
  return lots;
}

// ─── Copies dans les autres langues ──────────────────────────────────────────
// Une image de page est envoyée au nom de sa version (« carte-<id>- » dans son
// adresse). Une version qui n'a aucune image à son nom est une copie de la
// carte de référence : elle en suit les pages et les zones. Une version qui a
// importé sa propre carte imprimée garde les siennes.
export function estCopie(versionId, pagesVersion) {
  if (!versionId) return false;
  const marque = `carte-${versionId}-`;
  return !(Array.isArray(pagesVersion) ? pagesVersion : [])
    .some((p) => String(p?.image_url || '').includes(marque));
}

const auDixMillieme = (n) => Math.round(Number(n) * 10000);
const signatureZone = (z) => [
  z.plat_id || '', z.fiche_salle_id || '',
  auDixMillieme(z.x), auDixMillieme(z.y), auDixMillieme(z.largeur), auDixMillieme(z.hauteur),
].join('|');

// Ce qu'il faut écrire pour qu'une copie suive la référence. Les pages se
// reconnaissent à leur image, les zones à leur plat, leur fiche et leur place :
// ce qui est déjà juste ne bouge pas. Une page de la copie dont l'image a
// quitté la référence part, avec ses zones.
export function planCopie(reference, copie, nouvelId) {
  const pagesRef = [...(reference?.pages || [])].sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0));
  const zonesRef = reference?.zones || [];
  const zonesCopie = copie?.zones || [];
  const libres = [...(copie?.pages || [])];
  const plan = { pagesAjout: [], pagesMaj: [], pagesRetrait: [], zonesAjout: [], zonesRetrait: [] };
  const zoneSur = (pageId, z) => ({
    id: nouvelId(), page_id: pageId, x: z.x, y: z.y, largeur: z.largeur, hauteur: z.hauteur,
    plat_id: z.plat_id ?? null, fiche_salle_id: z.fiche_salle_id ?? null,
  });
  pagesRef.forEach((rp, i) => {
    const ordre = Number.isFinite(rp.ordre) ? rp.ordre : i;
    const siennes = zonesRef.filter((z) => z.page_id === rp.id);
    const j = libres.findIndex((p) => p.image_url === rp.image_url);
    if (j < 0) {
      const id = nouvelId();
      plan.pagesAjout.push({ id, ordre, image_url: rp.image_url, largeur: rp.largeur, hauteur: rp.hauteur });
      siennes.forEach((z) => plan.zonesAjout.push(zoneSur(id, z)));
      return;
    }
    const cp = libres.splice(j, 1)[0];
    if (cp.ordre !== ordre || cp.largeur !== rp.largeur || cp.hauteur !== rp.hauteur) {
      plan.pagesMaj.push({ id: cp.id, ordre, largeur: rp.largeur, hauteur: rp.hauteur });
    }
    const restantes = zonesCopie.filter((z) => z.page_id === cp.id);
    siennes.forEach((z) => {
      const k = restantes.findIndex((c) => signatureZone(c) === signatureZone(z));
      if (k >= 0) restantes.splice(k, 1);
      else plan.zonesAjout.push(zoneSur(cp.id, z));
    });
    restantes.forEach((z) => plan.zonesRetrait.push(z.id));
  });
  libres.forEach((p) => plan.pagesRetrait.push(p.id));
  return plan;
}
