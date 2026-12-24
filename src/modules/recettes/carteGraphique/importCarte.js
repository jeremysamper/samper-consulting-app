// ─────────────────────────────────────────────────────────────────────────────
// Carte interactive : une carte importée (PDF, PNG, JPG) devient une image
// par page, prête à envoyer au stockage.
//
// Le PDF n'est lu qu'ici, une fois, à l'import : la page publique n'affiche
// que des images et ne charge jamais pdf.js sur le téléphone du client.
// Le SVG est refusé (il peut porter du script). Module à charger en import
// dynamique : pdf.js est volumineux.
//
// Lot 4 : la même lecture garde la couche texte de chaque page (morceaux en
// fractions de la page), pour repérer les plats et comparer les prix
// (detectionPlats.js). Un texte illisible n'empêche jamais l'import.
// ─────────────────────────────────────────────────────────────────────────────
import { morceauxDePage } from './detectionPlats.js';

// Largeur des images produites : assez pour zoomer sur un téléphone sans
// grain, assez légère pour l'envoi (borne de 8 Mo de upload-recette-photo).
export const LARGEUR_PAGE = 1800;
const HAUTEUR_MAX = 4200;
export const PAGES_MAX = 12;
const RENDU_TIMEOUT_MS = 30000;

export const FORMATS_ACCEPTES = 'application/pdf,image/png,image/jpeg';

export function estPdf(file) {
  return !!file && (file.type === 'application/pdf' || /\.pdf$/i.test(file.name || ''));
}

export function estImageAcceptee(file) {
  return !!file && (/^image\/(png|jpe?g)$/i.test(file.type || '') || /\.(png|jpe?g)$/i.test(file.name || ''));
}

// Échelle qui ramène une page à LARGEUR_PAGE, sans dépasser HAUTEUR_MAX ni
// agrandir une image déjà plus petite.
function echelle(largeur, hauteur) {
  return Math.min(1, LARGEUR_PAGE / largeur, HAUTEUR_MAX / hauteur);
}

// WebP quand le navigateur sait l'écrire, JPEG sinon (Safari rend du PNG
// quand on lui demande du WebP : on le voit au type du résultat).
function versBlob(canvas) {
  const essai = (type, qualite) => new Promise((ok) => canvas.toBlob((b) => ok(b), type, qualite));
  return essai('image/webp', 0.86).then((b) => (b && b.type === 'image/webp' ? b : essai('image/jpeg', 0.88)));
}

function toile(largeur, hauteur) {
  const canvas = document.createElement('canvas');
  canvas.width = largeur;
  canvas.height = hauteur;
  const ctx = canvas.getContext('2d');
  // Fond blanc : une page transparente virerait au noir en JPEG.
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, largeur, hauteur);
  return { canvas, ctx };
}

async function pageDepuisImage(file) {
  const bitmap = await createImageBitmap(file);
  try {
    const k = echelle(bitmap.width, bitmap.height);
    const largeur = Math.max(1, Math.round(bitmap.width * k));
    const hauteur = Math.max(1, Math.round(bitmap.height * k));
    const { canvas, ctx } = toile(largeur, hauteur);
    ctx.drawImage(bitmap, 0, 0, largeur, hauteur);
    return { blob: await versBlob(canvas), largeur, hauteur };
  } finally {
    bitmap.close?.();
  }
}

async function ouvrirPdf(file) {
  // pdfText.js règle le worker de pdf.js (même installation que les imports
  // de factures et de recettes).
  const [, pdfjsLib] = await Promise.all([
    import('../../catalogue/import/pdfText.js'),
    import('pdfjs-dist'),
  ]);
  return pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
}

// Couche texte d'une page, en fractions de la page. Page illisible : aucun
// morceau, la page est alors traitée comme une image.
async function texteDePage(page, base) {
  try {
    const contenu = await page.getTextContent();
    return morceauxDePage(contenu.items, base);
  } catch {
    return { largeur: base.width, hauteur: base.height, morceaux: [] };
  }
}

async function pagesDepuisPdf(file, surPage) {
  const pdf = await ouvrirPdf(file);
  const total = Math.min(pdf.numPages, PAGES_MAX);
  const pages = [];
  const textes = [];
  for (let n = 1; n <= total; n += 1) {
    surPage?.(n, total);
    const page = await pdf.getPage(n);
    const base = page.getViewport({ scale: 1 });
    textes.push(await texteDePage(page, base));
    const k = Math.min(LARGEUR_PAGE / base.width, HAUTEUR_MAX / base.height);
    const viewport = page.getViewport({ scale: k });
    const largeur = Math.round(viewport.width);
    const hauteur = Math.round(viewport.height);
    const { canvas, ctx } = toile(largeur, hauteur);
    // intent 'print' : rendu d'une traite, sans requestAnimationFrame, qui se
    // fige quand l'onglet passe en arrière-plan (voir pdfFacture.js).
    const tache = page.render({ canvasContext: ctx, viewport, intent: 'print' });
    let minuteur;
    try {
      await Promise.race([
        tache.promise,
        new Promise((_, rej) => { minuteur = setTimeout(() => rej(new Error('rendu')), RENDU_TIMEOUT_MS); }),
      ]);
    } catch (e) {
      try { tache.cancel(); } catch { /* déjà terminée */ }
      throw e;
    } finally {
      clearTimeout(minuteur);
    }
    pages.push({ blob: await versBlob(canvas), largeur, hauteur });
  }
  return { pages, coupees: pdf.numPages > total, textes };
}

// « Relire le PDF » d'une carte déjà importée : le PDF n'est pas gardé, la
// maison le choisit à nouveau. Seul le texte est lu, sans rendu des pages.
// Rend { textes, total } ou lève une Error dont le message se montre tel quel.
export async function lireTextePdf(file) {
  if (!estPdf(file)) throw new Error('Choisissez le PDF de la carte.');
  try {
    const pdf = await ouvrirPdf(file);
    const total = Math.min(pdf.numPages, PAGES_MAX);
    const textes = [];
    for (let n = 1; n <= total; n += 1) {
      const page = await pdf.getPage(n);
      textes.push(await texteDePage(page, page.getViewport({ scale: 1 })));
    }
    return { textes, total: pdf.numPages };
  } catch {
    throw new Error('Nous n’avons pas pu lire ce PDF. Exportez-le à nouveau, puis réessayez.');
  }
}

// Rend { pages: [{ blob, largeur, hauteur }], coupees, textes } ou lève une
// Error dont le message se montre tel quel. textes : la couche texte de
// chaque page d'un PDF, null pour des images.
export async function preparerPages(fichiers, surPage) {
  const liste = Array.from(fichiers || []);
  if (!liste.length) throw new Error('Vous n’avez pas encore choisi de fichier.');
  if (liste.some((f) => !estPdf(f) && !estImageAcceptee(f))) {
    throw new Error('Formats acceptés : PDF, PNG et JPG.');
  }
  if (liste.length === 1 && estPdf(liste[0])) {
    try {
      return await pagesDepuisPdf(liste[0], surPage);
    } catch {
      throw new Error('Nous n’avons pas pu lire ce PDF. Exportez-le à nouveau, ou envoyez une image par page.');
    }
  }
  if (liste.some(estPdf)) throw new Error('Vous pouvez importer un seul PDF à la fois ou plusieurs images ensemble.');
  const images = liste.slice(0, PAGES_MAX);
  const pages = [];
  for (let i = 0; i < images.length; i += 1) {
    surPage?.(i + 1, images.length);
    try {
      pages.push(await pageDepuisImage(images[i]));
    } catch {
      throw new Error(`Nous n’avons pas pu lire l’image « ${images[i].name} ».`);
    }
  }
  return { pages, coupees: liste.length > images.length, textes: null };
}
