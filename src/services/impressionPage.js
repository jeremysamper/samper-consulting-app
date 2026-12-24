// ─────────────────────────────────────────────────────────────────────────────
// Impression par la page : le dialogue d'impression du système, sans fenêtre
// ni feuille de partage.
//
// Sur Android, aucun des deux chemins de l'iPad ne mène à l'imprimante :
// - la feuille de partage ne propose aucune cible « Imprimer », seulement des
//   applis (Drive, Gmail, Quick Share), et son refus est muet ;
// - un onglet ouvert sur le PDF ne l'affiche pas : Chrome le télécharge, ou
//   laisse un onglet blanc.
// window.print(), lui, ouvre directement le dialogue d'Android, où
// l'imprimante et le format restent mémorisés : un geste dans l'app, un geste
// dans le dialogue.
//
// Le PDF reste la seule source du dessin : ses pages sont rendues en images à
// 300 dpi (la résolution de la Brother QL), posées dans un bloc caché à
// l'écran, et seul ce bloc s'imprime, à la dimension exacte de la page et sans
// marge. Sans marge, le navigateur n'a aucune place pour son en-tête et son
// pied de page (adresse, date) : c'est ce qui ressortait sur l'étiquette quand
// l'iPad imprimait une page web.
// ─────────────────────────────────────────────────────────────────────────────

const ID_BLOC = 'impression-page';
const ID_STYLE = 'impression-page-style';
const DPI = 300;
const MM_PAR_PT = 25.4 / 72;

let urlsImages = [];
let formatMm = null;
let jetonCourant = 0;

// Android, y compris une tablette en « version pour ordinateur » (réglage par
// défaut de Chrome sur grand écran) : elle se dit alors Linux, mais son écran
// reste tactile. Un Chromebook garde son propre chemin.
export function estAppareilAndroid(nav = typeof navigator !== 'undefined' ? navigator : null) {
  if (!nav) return false;
  const ua = String(nav.userAgent || '');
  if (/Android/i.test(ua) || nav.userAgentData?.platform === 'Android') return true;
  return /Linux/.test(ua) && !/CrOS/.test(ua) && Number(nav.maxTouchPoints || 0) > 0;
}

// Un lot répète surtout les mêmes étiquettes (dix fois le même guacamole) :
// une image par étiquette différente, reprise autant de fois qu'il le faut.
export function regrouperIdentiques(liste, cle = (x) => x) {
  const index = new Map();
  const uniques = [];
  const ordre = (liste || []).map((x) => {
    const k = cle(x);
    if (!index.has(k)) {
      index.set(k, uniques.length);
      uniques.push(x);
    }
    return index.get(k);
  });
  return { uniques, ordre };
}

const mm = (v) => `${Math.round(v * 100) / 100}mm`;

// Feuille posée le temps d'une impression seulement : son @page, placé après
// celui de la marque (A4), le remplace ; le reste de l'app disparaît du papier.
export function cssImpressionPage({ largeurMm, hauteurMm }) {
  const w = mm(largeurMm);
  const h = mm(hauteurMm);
  return `@media print {
  @page { size: ${w} ${h}; margin: 0; }
  html, body { margin: 0 !important; padding: 0 !important; width: auto !important; height: auto !important; min-height: 0 !important; overflow: visible !important; }
  body > :not(#${ID_BLOC}) { display: none !important; }
  #${ID_BLOC} { display: block !important; }
  #${ID_BLOC} img { display: block; width: ${w}; height: ${h}; margin: 0; break-after: page; page-break-after: always; }
  #${ID_BLOC} img:last-child { break-after: auto; page-break-after: auto; }
}`;
}

async function chargerPdfJs() {
  const [pdfjsLib, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  if (!pdfjsLib.GlobalWorkerOptions.workerSrc) pdfjsLib.GlobalWorkerOptions.workerSrc = worker.default;
  return pdfjsLib;
}

async function rendrePages(blob, onProgress) {
  const pdfjsLib = await chargerPdfJs();
  const data = new Uint8Array(await blob.arrayBuffer());
  // Glyphes dessinés par pdf.js lui-même : rien ne dépend des polices
  // chargées par la page ni de la politique de sécurité.
  const pdf = await pdfjsLib.getDocument({ data, isEvalSupported: false, disableFontFace: true }).promise;
  const pages = [];
  try {
    for (let p = 1; p <= pdf.numPages; p += 1) {
      const page = await pdf.getPage(p);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: DPI / 72 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      const image = await new Promise((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('image non produite'))), 'image/png');
      });
      pages.push({
        url: URL.createObjectURL(image),
        largeurMm: base.width * MM_PAR_PT,
        hauteurMm: base.height * MM_PAR_PT,
      });
      canvas.width = 0;
      canvas.height = 0;
      page.cleanup();
      if (onProgress) onProgress(p, pdf.numPages);
    }
  } catch (err) {
    pages.forEach((x) => URL.revokeObjectURL(x.url));
    throw err;
  } finally {
    pdf.destroy();
  }
  return pages;
}

function retirerStyle() {
  document.getElementById(ID_STYLE)?.remove();
}

// Prépare le lot : une image par page du PDF, dans l'ordre donné (indices des
// pages, répétitions permises). Rend un jeton à passer à lancerImpressionPage.
export async function preparerImpressionPage(blob, { ordre, onProgress } = {}) {
  const pages = await rendrePages(blob, onProgress);
  if (!pages.length) throw new Error('Vous n’avez aucune page à imprimer.');
  const suite = (Array.isArray(ordre) && ordre.length ? ordre : pages.map((_, i) => i))
    .filter((i) => Number.isInteger(i) && i >= 0 && i < pages.length);

  document.getElementById(ID_BLOC)?.remove();
  urlsImages.forEach((u) => URL.revokeObjectURL(u));
  urlsImages = pages.map((x) => x.url);

  const bloc = document.createElement('div');
  bloc.id = ID_BLOC;
  bloc.setAttribute('aria-hidden', 'true');
  bloc.setAttribute('data-no-translate', '');
  bloc.style.display = 'none';
  const images = suite.map((i) => {
    const img = document.createElement('img');
    img.alt = '';
    img.src = pages[i].url;
    bloc.appendChild(img);
    return img;
  });
  document.body.appendChild(bloc);
  // Images décodées avant l'impression : une image encore en chargement sort
  // blanche sur le papier.
  await Promise.all(images.map((img) => (img.decode ? img.decode().catch(() => null) : null)));

  formatMm = { largeurMm: pages[0].largeurMm, hauteurMm: pages[0].hauteurMm };
  jetonCourant += 1;
  return { jeton: jetonCourant, nbPages: suite.length };
}

// Ouvre le dialogue d'impression du système sur le lot préparé. Rend false si
// ce lot n'est plus le dernier préparé (un autre écran en a préparé un depuis).
export function lancerImpressionPage(jeton = jetonCourant) {
  if (jeton !== jetonCourant || !formatMm || !document.getElementById(ID_BLOC)) return false;
  retirerStyle();
  const style = document.createElement('style');
  style.id = ID_STYLE;
  style.textContent = cssImpressionPage(formatMm);
  document.head.appendChild(style);

  // La feuille part au premier geste qui suit, quand le dialogue est refermé :
  // une autre impression (briefing, menu du navigateur) retrouve la page
  // entière, au format de la marque. Rien ne dépend de beforeprint ni
  // d'afterprint, dont le moment varie d'un navigateur à l'autre.
  const fin = () => {
    window.removeEventListener('pointerdown', fin, true);
    window.removeEventListener('keydown', fin, true);
    retirerStyle();
  };
  window.setTimeout(() => {
    window.addEventListener('pointerdown', fin, true);
    window.addEventListener('keydown', fin, true);
  }, 0);

  window.print();
  return true;
}
