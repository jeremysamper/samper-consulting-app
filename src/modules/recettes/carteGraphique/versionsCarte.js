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
import { ORIGINE_PUBLIQUE } from './zones.js';
import { adresseCarteDeCible } from '../../../qr/liensQr.js';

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

// Textes des fiches salle posées sur la carte (20.12.2026) : la description
// de service et le nom de chaque accord, que carte_publique traduit par la
// même clé que les plats. fiches : la forme de listFichesSalle.
export function textesDesFiches(fiches) {
  const vus = new Set();
  const textes = [];
  (Array.isArray(fiches) ? fiches : []).forEach((f) => {
    if (!f || f.statut === 'brouillon') return;
    const ajouter = (texte, champ) => {
      const source = cleTraduction(texte);
      if (!source || vus.has(source)) return;
      vus.add(source);
      textes.push({ ficheId: f.id, champ, source });
    };
    ajouter(f.descriptionService, 'fiche');
    (Array.isArray(f.accords) ? f.accords : []).forEach((a) => ajouter(a?.nom, 'accord'));
  });
  return textes;
}

// Plats puis fiches, chaque texte une fois.
export function textesATraduire(plats, fiches) {
  const vus = new Set();
  return [...textesDesPlats(plats), ...textesDesFiches(fiches)].filter((x) => !vus.has(x.source) && vus.add(x.source));
}

// Fiches salle à poser (20.12.2026) : chaque zone qui a un plat et pas de
// fiche reçoit la fiche que proposer(plat) rend (ficheProposee). Une fiche
// déjà choisie n'est jamais remplacée. sansFiche : les plats sans fiche du
// même nom, pour le dire dans l'éditeur.
export function planFichesSalle(zones, platsParId, proposer) {
  const maj = [];
  const sans = new Set();
  (zones || []).forEach((z) => {
    if (!z?.plat_id || z.fiche_salle_id) return;
    const plat = platsParId.get(z.plat_id);
    if (!plat) return;
    const fiche = proposer(plat);
    if (fiche) maj.push({ id: z.id, fiche_salle_id: fiche.id });
    else sans.add(String(plat.nom || '').trim());
  });
  return { maj, sansFiche: [...sans].filter(Boolean).sort((a, b) => a.localeCompare(b, 'fr')) };
}

// Consigne de traduction des cartes (20.12.2026) : ai-proxy traduit les
// textes d'une carte avec une consigne pour clients (contexte 'carte'). Une
// traduction écrite par la machine avant cette date, avec la consigne de
// l'interface qui laissait des mots français, est refaite une fois. Une
// traduction corrigée à la main n'est jamais refaite. Changer la consigne
// d'ai-proxy : avancer cette date, et les cartes se retraduisent seules.
// La date laisse aux tablettes restées sur l'ancien bundle le temps de passer
// au nouveau : ce qu'elles écrivent d'ici là est aussi refait.
export const CONSIGNE_CARTE_DU = '2026-12-21T12:00:00Z';

// Depuis le 20.12.2026, la machine écrit created_at et updated_at au même
// instant (ecrireTraductions, machine) : une telle ligne a la consigne de
// carte et n'est jamais refaite. Une correction à la main ne change que
// updated_at. Avant, created_at venait de la base et updated_at du poste :
// quelques secondes d'écart, deux minutes au plus.
export function traductionPerimee(ligne, depuis = CONSIGNE_CARTE_DU) {
  const cree = Date.parse(ligne?.created_at);
  const maj = Date.parse(ligne?.updated_at);
  const borne = Date.parse(depuis);
  if (!Number.isFinite(cree) || !Number.isFinite(maj) || !Number.isFinite(borne)) return false;
  return cree < borne && maj !== cree && Math.abs(maj - cree) <= 120000;
}

// Les lots envoyés au traducteur : 40 textes au plus par appel, et 3000
// caractères au plus (20.12.2026) : les descriptions des fiches salle sont
// longues, et une réponse coupée perdrait tout le lot. Un texte plus long
// part seul.
export function lotsATraduire(sources, taille = 40, maxCaracteres = 3000) {
  const liste = [...new Set((sources || []).filter(Boolean))];
  const lots = [];
  let lot = [];
  let caracteres = 0;
  liste.forEach((texte) => {
    if (lot.length && (lot.length >= taille || caracteres + texte.length > maxCaracteres)) {
      lots.push(lot);
      lot = [];
      caracteres = 0;
    }
    lot.push(texte);
    caracteres += texte.length;
  });
  if (lot.length) lots.push(lot);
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
const parRang = (pages) => [...(pages || [])].sort((a, b) => (a.ordre ?? 0) - (b.ordre ?? 0));
const planVide = () => ({ pagesAjout: [], pagesMaj: [], pagesRetrait: [], zonesAjout: [], zonesRetrait: [] });

// Les zones d'une page de référence posées sur une page de la version : ce
// qui est déjà juste reste, ce qui manque arrive, le reste de la page part.
function alignerZones(siennes, restantes, pageId, plan, nouvelId) {
  const libres = [...restantes];
  siennes.forEach((z) => {
    const k = libres.findIndex((c) => signatureZone(c) === signatureZone(z));
    if (k >= 0) { libres.splice(k, 1); return; }
    plan.zonesAjout.push({
      id: nouvelId(), page_id: pageId, x: z.x, y: z.y, largeur: z.largeur, hauteur: z.hauteur,
      plat_id: z.plat_id ?? null, fiche_salle_id: z.fiche_salle_id ?? null,
    });
  });
  libres.forEach((z) => plan.zonesRetrait.push(z.id));
}

// Ce qu'il faut écrire pour qu'une copie suive la référence. Les pages se
// reconnaissent à leur image, les zones à leur plat, leur fiche et leur place :
// ce qui est déjà juste ne bouge pas. Une page de la copie dont l'image a
// quitté la référence part, avec ses zones.
export function planCopie(reference, copie, nouvelId) {
  const pagesRef = parRang(reference?.pages);
  const zonesRef = reference?.zones || [];
  const zonesCopie = copie?.zones || [];
  const libres = [...(copie?.pages || [])];
  const plan = planVide();
  pagesRef.forEach((rp, i) => {
    const ordre = Number.isFinite(rp.ordre) ? rp.ordre : i;
    const siennes = zonesRef.filter((z) => z.page_id === rp.id);
    const j = libres.findIndex((p) => p.image_url === rp.image_url);
    if (j < 0) {
      const id = nouvelId();
      plan.pagesAjout.push({ id, ordre, image_url: rp.image_url, largeur: rp.largeur, hauteur: rp.hauteur });
      alignerZones(siennes, [], id, plan, nouvelId);
      return;
    }
    const cp = libres.splice(j, 1)[0];
    if (cp.ordre !== ordre || cp.largeur !== rp.largeur || cp.hauteur !== rp.hauteur) {
      plan.pagesMaj.push({ id: cp.id, ordre, largeur: rp.largeur, hauteur: rp.hauteur });
    }
    alignerZones(siennes, zonesCopie.filter((z) => z.page_id === cp.id), cp.id, plan, nouvelId);
  });
  libres.forEach((p) => plan.pagesRetrait.push(p.id));
  return plan;
}

// Les zones de la référence sur une version qui a sa propre carte imprimée :
// chaque page reçoit les zones de la page de même rang, à la même place (en
// fractions de la page, comme au remplacement d'une image). Les pages de la
// version ne changent pas. Une page de la référence sans page de même rang
// est comptée dans sansPage, ses zones restent sans copie.
export function planZonesParRang(reference, version, nouvelId) {
  const pagesV = parRang(version?.pages);
  const zonesRef = reference?.zones || [];
  const zonesV = version?.zones || [];
  const plan = { ...planVide(), sansPage: 0 };
  parRang(reference?.pages).forEach((rp, i) => {
    const siennes = zonesRef.filter((z) => z.page_id === rp.id);
    const vp = pagesV[i];
    if (!vp) { if (siennes.length) plan.sansPage += 1; return; }
    alignerZones(siennes, zonesV.filter((z) => z.page_id === vp.id), vp.id, plan, nouvelId);
  });
  return plan;
}

// ─── QR imprimé (QR permanent de la maison) ───
// Un QR permanent (/q/<espace>/<code>, Réglages, Carte digitale et QR codes)
// dont la destination est l'adresse d'une version de cette carte : c'est lui
// qui est imprimé sur la carte papier. L'éditeur le montre à la place d'un QR
// neuf. La règle d'adresse est celle de l'écran des QR (liensQr.js).
export const adresseDeCible = adresseCarteDeCible;

export function qrImprime(liens, espace, adresses) {
  if (!espace || !Array.isArray(liens)) return null;
  const voulues = new Set((adresses || []).filter(Boolean).map((a) => String(a).toLowerCase()));
  const lien = liens.find((l) => l?.type_cible === 'url' && l.actif !== false && voulues.has(adresseDeCible(l.cible_url)));
  if (!lien) return null;
  return {
    url: `${ORIGINE_PUBLIQUE}/q/${espace}/${lien.code}`,
    nom: lien.nom || lien.code,
    fichier: `${espace}-${lien.code}`,
    adresse: adresseDeCible(lien.cible_url),
    maintenance: lien.maintenance === true,
  };
}
