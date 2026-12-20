import React from 'react';
import { Btn, Card, Input } from '../../../components/ui/index.jsx';
import { notify } from '../../../components/toast/index.js';
import { dbService } from '../../../services/dbService.js';
import { matriceQr } from '../../../services/qrFacture.js';
import { makeSearchMatcher } from '../../../utils/searchText.js';
import { listFormats } from '../../../services/formatsService.js';
import { readLegacyGlobal } from '../../../legacy/legacyApi.js';
import QrLien from '../../caisse/commandeQr/QrLien.jsx';
import DiffusionCarte from './DiffusionCarte.jsx';
import {
  adresseValide, proposerAdresse, urlCarte, zoneDepuisPoints, deplacee, agrandie, dupliquee,
  ficheProposee, bilanZones, platsProposes,
} from './zones.js';
import {
  detecterPlats, propositionsDeZones, prixAVerifier, libellePrixApp, montant,
} from './detectionPlats.js';
import {
  lireCarteGraphique, creerCarteGraphique, ajouterPage, remplacerImagePage, supprimerPage,
  enregistrerZone, supprimerZone, publier, retirerPublication, messageErreur, enregistrerPlages,
  ajouterVersion, poserGroupe, renommerVersion, supprimerVersion, lireTraductions, ecrireTraductions,
  lirePagesEtZones, appliquerPlanCopie, poserFichesZones,
} from './carteGraphiqueService.js';
import {
  adresseVersion, languesAjoutables, lotsATraduire, textesATraduire, versionFrancaise, versionsEnOrdre,
  estCopie, planCopie, planZonesParRang, qrImprime, planFichesSalle,
} from './versionsCarte.js';
import { PLAGES_MAX, libellePlage, plageValide } from '../../../commande/regles.js';
import { LANGUES, NOMS_LANGUES } from '../../../carte/langues.js';
import { translateTexts } from '../../../services/translationService.js';
import { lireQrMaison } from '../../../qr/liensQrService.js';
import { ouvrirCompte } from '../../../services/navigationService.js';

// ─────────────────────────────────────────────────────────────────────────────
// Carte interactive : l'éditeur, dans Cartes & Recettes (lots 0 et 1).
//
// La maison importe sa vraie carte (PDF ou images). Chaque page devient une
// image ; on y trace une zone sur chaque plat et on lui choisit le plat. La
// page publique /carte/<adresse> affiche les images ; toucher une zone ouvre
// la fiche du plat pour le client (nom, prix, photo, description, allergènes
// calculés depuis les recettes, accords de la fiche salle).
//
// Gestes : à la souris, glisser sur la page trace une zone. Au doigt, la page
// défile : « Tracer une zone » arme un seul tracé. Une zone choisie se déplace
// en la glissant et s'agrandit par sa poignée en bas à droite. Chaque geste
// s'écrit en base à sa fin.
//
// Lot 4 : à l'import d'un PDF, et par « Relire le PDF », le texte des pages
// est lu (detectionPlats.js, sans IA). Les plats de la carte reconnus
// reçoivent une zone proposée, en pointillé : rien n'est écrit avant
// « Garder » ou « Tout accepter », et une zone déjà posée pour un plat n'est
// jamais remplacée. Les prix imprimés qui diffèrent de ceux de l'app forment
// la liste « Prix à vérifier » : une information, jamais une correction. Le
// relevé vit dans l'état de l'écran, rien n'est gardé en base.
//
// Lot 4, langues : chaque langue est une version de la carte (une carte
// graphique du même groupe), avec ses pages imprimées dans cette langue, ses
// zones, son adresse et ses heures. Les pilules de langue passent d'une
// version à l'autre. Pour une version autre que le français, la carte
// « Traductions » prépare le nom et la description des plats (traducteur de
// l'app) et permet de les corriger ; la page publique les lit dans la table
// carte_traductions de l'établissement, le français en repli.
// ─────────────────────────────────────────────────────────────────────────────

const TRADUCTION_REPLI = 'La traduction a échoué. Réessayez.';

const pct = (v) => `${(Number(v) * 100).toFixed(3)}%`;
const PROPOSES_MAX = 40;

const es = {
  racine: { display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-start', width: '100%', minWidth: 0 },
  colPage: { flex: '1 1 520px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 },
  colPanneau: { flex: '1 1 300px', minWidth: 0, maxWidth: '100%', display: 'flex', flexDirection: 'column', gap: 12 },
  barre: { display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  pilule: (actif) => ({
    minHeight: 40, padding: '0 16px', borderRadius: 999, borderWidth: 0, borderStyle: 'solid', borderColor: 'transparent',
    background: actif ? 'var(--accent)' : 'var(--piste)', color: actif ? 'var(--on-accent)' : 'var(--text)',
    fontFamily: 'var(--font)', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', cursor: 'pointer',
  }),
  page: (trace) => ({
    position: 'relative', width: '100%', lineHeight: 0, borderRadius: 'var(--r)', overflow: 'hidden',
    background: 'var(--piste)', boxShadow: 'var(--sh)', userSelect: 'none', WebkitUserSelect: 'none',
    touchAction: trace ? 'none' : 'auto', cursor: 'crosshair',
  }),
  image: { display: 'block', width: '100%', height: 'auto', pointerEvents: 'none' },
  zone: (choisie, avecPlat, enGeste) => ({
    position: 'absolute', boxSizing: 'border-box', borderRadius: 6,
    borderWidth: 2, borderStyle: avecPlat ? 'solid' : 'dashed',
    borderColor: choisie ? 'var(--accent)' : (avecPlat ? 'var(--lien)' : 'var(--text2)'),
    background: choisie ? 'color-mix(in srgb, var(--accent) 16%, transparent)' : 'color-mix(in srgb, var(--lien) 8%, transparent)',
    touchAction: choisie ? 'none' : 'auto', cursor: choisie ? 'move' : 'pointer', opacity: enGeste ? 0.85 : 1,
  }),
  // À cheval sur le bord bas, à droite (le coin le plus souvent vide d'une
  // ligne de carte) : l'étiquette ne cache ni le nom imprimé ni le prix.
  etiquette: {
    position: 'absolute', right: 22, bottom: 0, transform: 'translateY(50%)', maxWidth: 'calc(100% - 44px)',
    padding: '1px 8px', borderRadius: 999,
    background: 'var(--surface)', color: 'var(--text)', fontFamily: 'var(--font)', fontSize: 11, lineHeight: 1.4,
    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', pointerEvents: 'none', boxShadow: 'var(--sh)',
  },
  poignee: {
    position: 'absolute', right: -14, bottom: -14, width: 28, height: 28, borderRadius: 999,
    background: 'var(--accent)', borderWidth: 3, borderStyle: 'solid', borderColor: 'var(--surface)',
    touchAction: 'none', cursor: 'nwse-resize', boxSizing: 'border-box',
  },
  carte: { display: 'flex', flexDirection: 'column', gap: 10 },
  titre: { fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)', fontFamily: 'var(--font)' },
  texte: { fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.5, margin: 0 },
  fort: { fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.5, margin: 0, overflowWrap: 'anywhere' },
  liste: { display: 'flex', flexDirection: 'column', maxHeight: 320, overflowY: 'auto', gap: 2 },
  ligne: (actif) => ({
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 44, padding: '8px 12px',
    borderRadius: 'var(--r)', borderWidth: 0, borderStyle: 'solid', borderColor: 'transparent', textAlign: 'left',
    background: actif ? 'var(--selection)' : 'transparent', color: 'var(--text)', fontFamily: 'var(--font)',
    fontSize: 'var(--t2)', cursor: 'pointer', width: '100%', boxSizing: 'border-box',
  }),
  prix: { fontFamily: 'var(--font-num)', color: 'var(--text2)', fontSize: 'var(--t1)', flexShrink: 0 },
  select: {
    minHeight: 44, width: '100%', padding: '0 12px', borderRadius: 'var(--r)', borderWidth: 1, borderStyle: 'solid',
    borderColor: 'var(--border)', background: 'var(--surface)', color: 'var(--text)', fontFamily: 'var(--font)', fontSize: 'var(--t2)',
  },
  libelle: { fontSize: 'var(--t1)', fontWeight: 'var(--g2)', color: 'var(--text2)' },
  qr: { display: 'flex', justifyContent: 'center', padding: 12, borderRadius: 'var(--r)', background: 'var(--surface)', color: 'var(--text)' },
  lien: { fontSize: 'var(--t2)', color: 'var(--lien)', overflowWrap: 'anywhere', fontFamily: 'var(--font)' },
  alerte: { fontSize: 'var(--t1)', color: 'var(--danger-strong)', lineHeight: 1.45, margin: 0 },
  plage: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 44,
    borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--rule-soft)',
  },
  heure: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 'var(--t2)', color: 'var(--text2)' },
  champHeure: {
    minHeight: 44, minWidth: 110, padding: '0 10px', borderRadius: 'var(--r)', boxSizing: 'border-box',
    borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)', background: 'var(--surface)',
    color: 'var(--text)', fontFamily: 'var(--font-num)', fontSize: 'var(--t2)',
  },
  // Zone proposée par la lecture du PDF : en pointillé, rien n'est écrit. Un
  // liseré de la surface entoure le pointillé : en thème sombre, l'encre claire
  // se perdrait sur le papier clair de la carte, le liseré sombre reste visible.
  proposition: (choisie) => ({
    position: 'absolute', boxSizing: 'border-box', borderRadius: 6,
    outlineWidth: 2, outlineStyle: 'solid', outlineColor: 'var(--surface)',
    borderWidth: 3, borderStyle: 'dotted', borderColor: choisie ? 'var(--accent)' : 'var(--lien)',
    background: choisie ? 'color-mix(in srgb, var(--accent) 16%, transparent)' : 'color-mix(in srgb, var(--lien) 10%, transparent)',
    cursor: 'pointer',
  }),
  ligneReleve: {
    display: 'flex', alignItems: 'center', gap: 8, minHeight: 44, padding: '4px 0',
    borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--rule-soft)',
  },
  nomReleve: (actif) => ({
    flex: '1 1 auto', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2, padding: '6px 8px',
    borderRadius: 'var(--r)', borderWidth: 0, borderStyle: 'solid', borderColor: 'transparent', textAlign: 'left',
    background: actif ? 'var(--selection)' : 'transparent', color: 'var(--text)', fontFamily: 'var(--font)',
    fontSize: 'var(--t2)', cursor: 'pointer',
  }),
  detail: { fontSize: 'var(--t1)', color: 'var(--text3)', lineHeight: 1.4 },
  prixLigne: { display: 'flex', flexWrap: 'wrap', gap: '2px 12px', fontSize: 'var(--t1)', color: 'var(--text2)' },
  chiffre: { fontFamily: 'var(--font-num)', color: 'var(--text)' },
};

// Liste de numéros de page, en toutes lettres : « 2 », « 2 et 3 », « 2, 3 et 5 ».
function numerosEnMots(liste) {
  const n = liste.map(String);
  if (n.length < 2) return n.join('');
  return `${n.slice(0, -1).join(', ')} et ${n[n.length - 1]}`;
}

// Le PDF et l'image d'une page ont la même forme quand leurs proportions
// diffèrent de moins de 3 % : les fractions du texte tombent alors juste.
const memeForme = (texte, page) => {
  const a = Number(texte?.largeur) / Number(texte?.hauteur);
  const b = Number(page?.largeur) / Number(page?.hauteur);
  return a > 0 && b > 0 && Math.abs(a / b - 1) <= 0.03;
};

async function telechargerQr(texte, nom) {
  const m = await matriceQr(texte);
  let d = '';
  for (let l = 0; l < m.taille; l += 1) {
    for (let c = 0; c < m.taille; c += 1) if (m.estNoir(l, c)) d += `M${c + 4} ${l + 4}h1v1h-1z`;
  }
  const n = m.taille + 8;
  // Fichier à imprimer : noir sur blanc, quel que soit le thème de l'écran.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="1024" height="1024" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="white"/><path d="${d}" fill="black"/></svg>`;
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `QR-carte-${nom}.svg`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function nouvelId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : ((r % 4) + 8)).toString(16);
  });
}

// ─── Une page et ses zones ───────────────────────────────────────────────────
function PageEditable({
  page, zones, platsParId, selection, trace, onChoisir, onCreer, onModifier,
  propositions = [], propositionChoisie = null, onChoisirProposition,
}) {
  const ref = React.useRef(null);
  const [apercu, setApercu] = React.useState(null);
  const nettoyage = React.useRef(null);
  // Le clic qui suit la fin d'un tracé ne doit pas défaire le choix de la
  // zone qu'il vient de créer.
  const finTrace = React.useRef(0);
  React.useEffect(() => () => nettoyage.current?.(), []);

  const fraction = (e) => {
    const r = ref.current.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  // Écouteurs posés dans le pointerdown, retirés à la fin du geste.
  const suivre = (surBouger, surFin) => {
    const bouger = (ev) => surBouger(ev);
    const fin = (ev) => { arreter(); surFin(ev, ev.type === 'pointercancel'); };
    const arreter = () => {
      window.removeEventListener('pointermove', bouger);
      window.removeEventListener('pointerup', fin);
      window.removeEventListener('pointercancel', fin);
      nettoyage.current = null;
    };
    nettoyage.current?.();
    nettoyage.current = arreter;
    window.addEventListener('pointermove', bouger);
    window.addEventListener('pointerup', fin);
    window.addEventListener('pointercancel', fin);
  };

  const debutTrace = (e) => {
    if (!(trace || e.pointerType === 'mouse')) return;
    if (e.button !== 0) return;
    e.preventDefault();
    const a = fraction(e);
    suivre(
      (ev) => setApercu({ zone: zoneDepuisPoints(a, fraction(ev)) }),
      (ev, annule) => {
        setApercu(null);
        finTrace.current = Date.now();
        const z = annule ? null : zoneDepuisPoints(a, fraction(ev));
        if (z) onCreer(z);
        else if (e.pointerType === 'mouse') onChoisir(null);
      },
    );
  };

  const debutGeste = (e, zone, type) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    const choisie = zone.id === selection;
    if (type === 'deplacer' && !choisie && e.pointerType !== 'mouse') return;
    e.preventDefault();
    onChoisir(zone.id);
    const a = fraction(e);
    let derniere = zone;
    suivre(
      (ev) => {
        const b = fraction(ev);
        derniere = type === 'agrandir' ? agrandie(zone, b.x - a.x, b.y - a.y) : deplacee(zone, b.x - a.x, b.y - a.y);
        setApercu({ id: zone.id, zone: derniere });
      },
      (ev, annule) => {
        setApercu(null);
        if (!annule && (derniere.x !== zone.x || derniere.y !== zone.y || derniere.largeur !== zone.largeur || derniere.hauteur !== zone.hauteur)) {
          onModifier(derniere);
        }
      },
    );
  };

  return (
    <div
      ref={ref}
      style={es.page(trace)}
      onPointerDown={debutTrace}
      onClick={(e) => { if (e.target === ref.current && Date.now() - finTrace.current > 350) onChoisir(null); }}
    >
      <img src={page.image_url} alt="" width={page.largeur} height={page.hauteur} style={es.image} draggable={false} />
      {propositions.map((p) => {
        const plat = platsParId.get(p.platId);
        const choisie = p.id === propositionChoisie;
        return (
          <div
            key={p.id}
            role="button"
            tabIndex={0}
            aria-label={`Zone proposée : ${plat?.nom || ''}`}
            aria-pressed={choisie}
            style={{ ...es.proposition(choisie), left: pct(p.x), top: pct(p.y), width: pct(p.largeur), height: pct(p.hauteur) }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); onChoisirProposition?.(p.id); }}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onChoisirProposition?.(p.id); } }}
          >
            <span style={es.etiquette} data-no-translate="">{plat?.nom || ''}</span>
          </div>
        );
      })}
      {zones.map((z0) => {
        const enGeste = apercu?.id === z0.id;
        const z = enGeste ? apercu.zone : z0;
        const choisie = z.id === selection;
        const plat = z.plat_id ? platsParId.get(z.plat_id) : null;
        return (
          <div
            key={z.id}
            role="button"
            tabIndex={0}
            aria-label={plat ? `Zone : ${plat.nom}` : 'Zone sans plat'}
            style={{ ...es.zone(choisie, !!z.plat_id, enGeste), left: pct(z.x), top: pct(z.y), width: pct(z.largeur), height: pct(z.hauteur) }}
            onPointerDown={(e) => debutGeste(e, z0, 'deplacer')}
            onClick={(e) => { e.stopPropagation(); onChoisir(z.id); }}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onChoisir(z.id); } }}
          >
            <span style={es.etiquette} data-no-translate="">{plat ? plat.nom : 'Sans plat'}</span>
            {choisie && (
              <span
                aria-hidden="true"
                style={es.poignee}
                onPointerDown={(e) => debutGeste(e, z0, 'agrandir')}
              />
            )}
          </div>
        );
      })}
      {apercu && !apercu.id && apercu.zone && (
        <div style={{ ...es.zone(true, false, true), left: pct(apercu.zone.x), top: pct(apercu.zone.y), width: pct(apercu.zone.largeur), height: pct(apercu.zone.hauteur), pointerEvents: 'none' }} />
      )}
    </div>
  );
}

// ─── L'éditeur ───────────────────────────────────────────────────────────────
export default function EditeurCarteGraphique({ etablissement, carte, platsCarte, platsMaison, peutChangerQr = false, peutLierQr = false }) {
  const etabId = etablissement?.id;
  const [lecture, setLecture] = React.useState('lecture');
  const [cg, setCg] = React.useState(null);
  const [pages, setPages] = React.useState([]);
  const [zones, setZones] = React.useState([]);
  const [fiches, setFiches] = React.useState([]);
  const [fichesLues, setFichesLues] = React.useState(false);
  const [pageIdx, setPageIdx] = React.useState(0);
  const [selection, setSelection] = React.useState(null);
  const [trace, setTrace] = React.useState(false);
  const [importEnCours, setImportEnCours] = React.useState('');
  const [adresse, setAdresse] = React.useState('');
  const [recherche, setRecherche] = React.useState('');
  const [publication, setPublication] = React.useState(false);
  const [nouvellePlage, setNouvellePlage] = React.useState({ de: '11:00', a: '15:00' });
  // Dernier relevé du texte du PDF (lot 4), gardé dans l'écran seulement.
  const [releve, setReleve] = React.useState(null);
  const [propositionChoisie, setPropositionChoisie] = React.useState(null);
  const [acceptation, setAcceptation] = React.useState(false);
  // Lot 4 : les versions de la carte (une par langue) et les traductions.
  const [versions, setVersions] = React.useState([]);
  const [traductions, setTraductions] = React.useState(null); // null | 'erreur' | Map
  const [brouillons, setBrouillons] = React.useState({});
  const [traduction, setTraduction] = React.useState(false);
  const [nomVersion, setNomVersion] = React.useState('');
  // La langue que les autres versions sont en train de recevoir.
  const [synchro, setSynchro] = React.useState('');
  // Les QR permanents de la maison : celui qui mène ici est le QR imprimé.
  const [qrMaison, setQrMaison] = React.useState(null);
  const fichierAjout = React.useRef(null);
  const fichierRemplacement = React.useRef(null);
  const fichierRelecture = React.useRef(null);

  // versionId : la version à ouvrir (sinon la française).
  const charger = React.useCallback(async (versionId = null) => {
    if (!etabId || !carte?.id) return;
    setLecture('lecture');
    const r = await lireCarteGraphique(etabId, carte.id, versionId);
    if (r.erreur) { setLecture('erreur'); return; }
    const fr = versionFrancaise(r.versions);
    const base = fr?.adresse || proposerAdresse(etablissement?.nom, carte?.nom);
    setVersions(r.versions);
    setCg(r.carte);
    setPages(r.pages);
    setZones(r.zones);
    setSelection(null);
    setReleve(null);
    setPropositionChoisie(null);
    setBrouillons({});
    setNomVersion(r.carte?.nom || '');
    setAdresse(r.carte?.adresse || adresseVersion(base, r.carte?.langue));
    setPageIdx((i) => (versionId ? 0 : Math.min(i, Math.max(0, r.pages.length - 1))));
    setLecture('pret');
  }, [etabId, carte?.id, carte?.nom, etablissement?.nom]);

  React.useEffect(() => { charger(); }, [charger]);

  // Lecture en échec : l'éditeur montre le QR de l'adresse, comme avant.
  React.useEffect(() => {
    let vivant = true;
    if (!etabId) return undefined;
    lireQrMaison(etabId).then((r) => { if (vivant && !r.erreur) setQrMaison(r); }).catch(() => {});
    return () => { vivant = false; };
  }, [etabId]);

  const langueVersion = cg?.langue || 'fr';
  const cgId = cg?.id || null;
  // Textes à traduire : ceux des plats, puis ceux des fiches salle posées sur
  // les zones (description et accords, 20.12.2026). La clé des fiches ne
  // change qu'avec la liste des fiches, pas à chaque déplacement de zone.
  const clesFiches = React.useMemo(
    () => [...new Set(zones.map((z) => z.fiche_salle_id).filter(Boolean))].sort().join(','),
    [zones],
  );
  const textesPlats = React.useMemo(() => {
    const ids = new Set(clesFiches.split(',').filter(Boolean));
    return textesATraduire(platsCarte, (fiches || []).filter((x) => ids.has(x.id)));
  }, [platsCarte, clesFiches, fiches]);
  const lireLesTraductions = React.useCallback(async () => {
    if (!cgId || langueVersion === 'fr') { setTraductions(null); return; }
    const r = await lireTraductions(etabId, langueVersion, textesPlats.map((x) => x.source));
    setTraductions(r.erreur ? 'erreur' : r.paires);
  }, [cgId, langueVersion, etabId, textesPlats]);
  React.useEffect(() => { lireLesTraductions(); }, [lireLesTraductions]);

  React.useEffect(() => {
    let vivant = true;
    const db = dbService.getDb();
    if (!db?.listFichesSalle || !etabId) return undefined;
    Promise.resolve(db.listFichesSalle(etabId))
      .then((l) => { if (vivant) setFiches(Array.isArray(l) ? l : []); })
      .catch(() => {})
      .finally(() => { if (vivant) setFichesLues(true); });
    return () => { vivant = false; };
  }, [etabId]);

  const platsParId = React.useMemo(() => {
    const m = new Map();
    [...(platsMaison || []), ...(platsCarte || [])].forEach((p) => { if (p?.id) m.set(p.id, p); });
    return m;
  }, [platsMaison, platsCarte]);
  const fichesParId = React.useMemo(() => new Map((fiches || []).map((f) => [f.id, f])), [fiches]);

  const page = pages[pageIdx] || null;
  const zonesPage = React.useMemo(() => (page ? zones.filter((z) => z.page_id === page.id) : []), [zones, page]);
  const zone = zones.find((z) => z.id === selection) || null;
  const bilan = React.useMemo(() => bilanZones(zones, platsCarte), [zones, platsCarte]);
  const proposes = React.useMemo(() => {
    const matcher = makeSearchMatcher(recherche);
    return platsProposes(recherche, platsCarte, platsMaison, matcher).slice(0, PROPOSES_MAX);
  }, [recherche, platsCarte, platsMaison]);
  const url = cg?.adresse ? urlCarte(cg.adresse, window.location.origin) : '';
  const publiee = cg?.statut === 'publiee';
  const imprime = React.useMemo(
    () => qrImprime(qrMaison?.liens, qrMaison?.espace?.espace, (versions.length ? versions : [cg]).map((v) => v?.adresse)),
    [qrMaison, versions, cg],
  );
  // Le QR à montrer, à télécharger et à copier : l'imprimé s'il mène ici.
  const lienQr = imprime?.url || url;

  // Propositions encore ouvertes : un plat qui a reçu une zone depuis le
  // relevé, ou une page supprimée, retire la sienne.
  const propositions = React.useMemo(() => {
    if (!releve?.propositions?.length) return [];
    const places = new Set(zones.map((z) => z.plat_id).filter(Boolean));
    const ids = new Set(pages.map((p) => p.id));
    return releve.propositions.filter((p) => !places.has(p.platId) && ids.has(p.pageId));
  }, [releve, zones, pages]);
  const propositionsPage = React.useMemo(() => (page ? propositions.filter((p) => p.pageId === page.id) : []), [propositions, page]);

  // ─── Lecture du texte du PDF (lot 4) ───
  // textes[i] : couche texte de la page i du PDF ; pageIds[i] : la page de la
  // carte qui lui correspond (null : aucune zone proposée sur cette page, ses
  // prix sont tout de même comparés) ; numeros[i] : son numéro, pour les
  // phrases.
  const analyser = async (textes, pageIds, numeros, { formeDifferente = [], horsCarte = 0 } = {}) => {
    const plats = (platsCarte || []).filter((p) => p && p.actif !== false);
    const { trouves, pagesSansTexte } = detecterPlats(textes, plats);
    const { data: formats, error } = etabId ? await listFormats(etabId) : { data: [], error: null };
    const formatsParPlat = new Map();
    for (const f of formats || []) {
      if (!formatsParPlat.has(f.plat_id)) formatsParPlat.set(f.plat_id, []);
      formatsParPlat.get(f.plat_id).push(f);
    }
    setReleve({
      propositions: propositionsDeZones(trouves, pageIds, zones),
      prix: error ? null : prixAVerifier(trouves, plats, formatsParPlat),
      prixLus: trouves.filter((t) => t.prix.length).length,
      trouves: trouves.length,
      // Toutes les pages lues sont sans texte : la phrase de ces pages suffit.
      toutSansTexte: textes.length > 0 && pagesSansTexte.length === textes.length,
      sansTexte: pagesSansTexte.map((i) => numeros[i]),
      formeDifferente,
      horsCarte,
    });
    setPropositionChoisie(null);
  };

  const relirePdf = async (file) => {
    if (!file || importEnCours) return;
    setImportEnCours('Lecture du texte du PDF…');
    try {
      const { lireTextePdf } = await import('./importCarte.js');
      const { textes, total } = await lireTextePdf(file);
      const pageIds = textes.map((t, i) => (pages[i] && memeForme(t, pages[i]) ? pages[i].id : null));
      const formeDifferente = textes.map((t, i) => (pages[i] && !pageIds[i] ? i + 1 : null)).filter(Boolean);
      await analyser(textes, pageIds, textes.map((_, i) => i + 1), {
        formeDifferente, horsCarte: Math.max(0, total - pages.length),
      });
    } catch (e) {
      notify(e?.message || 'Le PDF n\'a pas pu être lu. Réessayez.', 'error');
    } finally {
      setImportEnCours('');
    }
  };

  // La démo de l'app fournit le PDF de sa carte de démonstration ; ailleurs,
  // la maison choisit son PDF (il n'est pas gardé à l'import).
  const lancerRelecture = async () => {
    const pdfDemo = readLegacyGlobal('SAMPER_DEMO_CARTE_PDF');
    if (typeof pdfDemo === 'function') {
      const file = await Promise.resolve(pdfDemo(carte?.id)).catch(() => null);
      if (file) { relirePdf(file); return; }
    }
    fichierRelecture.current?.click();
  };

  // Une proposition gardée devient une zone, par le chemin d'enregistrement
  // des zones. Rend true quand la zone est écrite.
  const garder = async (p, { seul = true } = {}) => {
    if (zones.some((z) => z.plat_id === p.platId)) {
      if (seul) notify('Ce plat a déjà une zone. Elle n\'est pas remplacée.', 'info');
      return false;
    }
    const plat = platsParId.get(p.platId);
    const fiche = plat ? ficheProposee(plat, fiches, carte?.id) : null;
    const nouvelle = {
      id: nouvelId(), page_id: p.pageId, etablissement_id: etabId,
      x: p.x, y: p.y, largeur: p.largeur, hauteur: p.hauteur,
      plat_id: p.platId, fiche_salle_id: fiche ? fiche.id : null,
    };
    setZones((l) => [...l, nouvelle]);
    if (propositionChoisie === p.id) setPropositionChoisie(null);
    const { error } = await enregistrerZone(nouvelle);
    if (error) {
      setZones((l) => l.filter((x) => x.id !== nouvelle.id));
      if (seul) notify(messageErreur(error, 'La zone n\'a pas été enregistrée. Réessayez.'), 'error');
      return false;
    }
    return true;
  };

  const ecarter = (p) => {
    setReleve((r) => (r ? { ...r, propositions: r.propositions.filter((x) => x.id !== p.id), ecartes: (r.ecartes || 0) + 1 } : r));
    if (propositionChoisie === p.id) setPropositionChoisie(null);
  };

  const toutAccepter = async () => {
    if (acceptation || !propositions.length) return;
    setAcceptation(true);
    let ecrites = 0;
    try {
      for (const p of propositions) if (await garder(p, { seul: false })) ecrites += 1;
    } finally {
      setAcceptation(false);
    }
    const ratees = propositions.length - ecrites;
    if (!ratees) notify(ecrites > 1 ? `${ecrites} zones ajoutées.` : 'Zone ajoutée.', 'success');
    else notify(`${ecrites} zone${ecrites > 1 ? 's' : ''} ajoutée${ecrites > 1 ? 's' : ''}, ${ratees} non enregistrée${ratees > 1 ? 's' : ''}. Réessayez.`, 'warning');
  };

  const choisirProposition = (id) => {
    const p = propositions.find((x) => x.id === id);
    if (!p) return;
    setPropositionChoisie(id);
    setSelection(null);
    const i = pages.findIndex((x) => x.id === p.pageId);
    if (i >= 0 && i !== pageIdx) setPageIdx(i);
  };

  // ─── Import ───
  const envoyerImage = async (carteG, blob, rang) => {
    const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
    const file = new File([blob], `carte-page-${rang}.${ext}`, { type: blob.type });
    const { url: imageUrl } = await dbService.getDb().uploadRecettePhoto({ etabId, type: 'carte', id: `${carteG.id}-${rang}`, file });
    if (!imageUrl) throw new Error('L\'image n\'a pas pu être envoyée. Réessayez.');
    return imageUrl;
  };

  const importer = async (fichiers, { remplacer = null } = {}) => {
    if (!fichiers?.length || importEnCours) return;
    setImportEnCours('Lecture du fichier…');
    try {
      const { preparerPages, PAGES_MAX } = await import('./importCarte.js');
      const { pages: prepa, coupees, textes } = await preparerPages(fichiers, (n, t) => setImportEnCours(`Préparation de la page ${n} sur ${t}…`));
      let carteG = cg;
      if (!carteG) {
        const { data, error } = await creerCarteGraphique({ etabId, carteId: carte.id, nom: carte.nom });
        if (error) throw new Error(messageErreur(error));
        carteG = data;
        setCg(data);
        setVersions([data]);
        setNomVersion(data.nom || '');
      }
      if (remplacer) {
        setImportEnCours('Envoi de la nouvelle image…');
        const p = prepa[0];
        const imageUrl = await envoyerImage(carteG, p.blob, `${remplacer.ordre + 1}-${Date.now()}`);
        const { data, error } = await remplacerImagePage(remplacer.id, { image_url: imageUrl, largeur: p.largeur, hauteur: p.hauteur });
        if (error) throw new Error(messageErreur(error));
        setPages((l) => l.map((x) => (x.id === data.id ? data : x)));
        notify('Image remplacée. Les zones sont gardées : vérifiez qu\'elles tombent toujours sur les plats.', 'success');
        if (textes?.length) await analyser(textes.slice(0, 1), [data.id], [remplacer.ordre + 1]);
        return;
      }
      const depart = pages.length;
      const ajoutees = [];
      for (let i = 0; i < prepa.length; i += 1) {
        setImportEnCours(`Envoi de la page ${i + 1} sur ${prepa.length}…`);
        const p = prepa[i];
        const imageUrl = await envoyerImage(carteG, p.blob, `${depart + i + 1}-${Date.now()}`);
        const { data, error } = await ajouterPage({ carteGraphiqueId: carteG.id, etabId, ordre: depart + i, image_url: imageUrl, largeur: p.largeur, hauteur: p.hauteur });
        if (error) throw new Error(messageErreur(error));
        ajoutees.push(data);
        setPages((l) => [...l, data]);
      }
      setPageIdx(depart);
      if (coupees) notify(`Seules les ${PAGES_MAX} premières pages ont été importées.`, 'warning');
      notify(ajoutees.length > 1 ? `${ajoutees.length} pages importées. Tracez une zone sur chaque plat.` : 'Page importée. Tracez une zone sur chaque plat.', 'success');
      if (textes?.length) {
        setImportEnCours('Lecture des plats de la carte…');
        await analyser(textes, ajoutees.map((p) => p.id), ajoutees.map((_, i) => depart + i + 1));
      }
    } catch (e) {
      notify(e?.message || 'L\'import a échoué. Réessayez.', 'error');
    } finally {
      setImportEnCours('');
    }
  };

  const retirerPage = async () => {
    if (!page) return;
    const n = zonesPage.length;
    const ok = window.confirm(n
      ? `Supprimer la page ${pageIdx + 1} et ses ${n} zone${n > 1 ? 's' : ''} ? Cette action est définitive.`
      : `Supprimer la page ${pageIdx + 1} ? Cette action est définitive.`);
    if (!ok) return;
    const { error } = await supprimerPage(page.id);
    if (error) { notify(messageErreur(error), 'error'); return; }
    setPages((l) => l.filter((x) => x.id !== page.id));
    setZones((l) => l.filter((z) => z.page_id !== page.id));
    setSelection(null);
    setPageIdx((i) => Math.max(0, i - 1));
  };

  // ─── Zones ───
  const ecrireZone = async (z, avant) => {
    const { error } = await enregistrerZone(z);
    if (error) {
      notify(messageErreur(error, 'La zone n\'a pas été enregistrée. Réessayez.'), 'error');
      setZones((l) => (avant ? l.map((x) => (x.id === z.id ? avant : x)) : l.filter((x) => x.id !== z.id)));
    }
  };

  const creerZone = (z) => {
    const nouvelle = { id: nouvelId(), page_id: page.id, etablissement_id: etabId, ...z, plat_id: null, fiche_salle_id: null };
    setZones((l) => [...l, nouvelle]);
    setSelection(nouvelle.id);
    setTrace(false);
    setRecherche('');
    ecrireZone(nouvelle, null);
  };

  const modifierZone = (z) => {
    const avant = zones.find((x) => x.id === z.id);
    setZones((l) => l.map((x) => (x.id === z.id ? z : x)));
    ecrireZone(z, avant);
  };

  // Fiches salle (20.12.2026) : chaque plat reçoit la fiche du même nom. La
  // carte en ligne en montre la description et les accords.
  const fichesAPoser = React.useMemo(
    () => planFichesSalle(zones, platsParId, (plat) => ficheProposee(plat, fiches, carte?.id)),
    [zones, platsParId, fiches, carte?.id],
  );
  const relierFiches = async () => {
    if (publication || !cg) return;
    setPublication(true);
    try {
      const proposer = (plat) => ficheProposee(plat, fiches, carte?.id);
      let posees = 0;
      let echecs = 0;
      for (const v of (versions.length ? versions : [cg])) {
        const lu = v.id === cg.id ? { zones } : await lirePagesEtZones(v);
        if (lu.erreur) { echecs += 1; continue; }
        const plan = planFichesSalle(lu.zones, platsParId, proposer);
        if (!plan.maj.length) continue;
        const { error } = await poserFichesZones(etabId, plan.maj);
        if (error) { echecs += 1; continue; }
        posees += plan.maj.length;
      }
      await charger(cg.id);
      if (echecs) notify('Une partie des fiches n\'a pas pu être reliée. Vérifiez la connexion, puis réessayez.', 'error');
      else if (posees) {
        notify(versions.length > 1
          ? 'Fiches salle reliées dans toutes les langues. La carte en ligne montre leur description et leurs accords.'
          : 'Fiches salle reliées. La carte en ligne montre leur description et leurs accords.', 'success');
      } else notify('Aucune fiche salle à relier.', 'info');
    } finally {
      setPublication(false);
    }
  };

  const choisirPlat = (plat) => {
    if (!zone) return;
    const fiche = ficheProposee(plat, fiches, carte?.id);
    modifierZone({ ...zone, plat_id: plat.id, fiche_salle_id: fiche ? fiche.id : null });
    setRecherche('');
  };

  const dupliquer = () => {
    if (!zone) return;
    const copie = { ...dupliquee(zone), id: nouvelId(), plat_id: null, fiche_salle_id: null };
    setZones((l) => [...l, copie]);
    setSelection(copie.id);
    ecrireZone(copie, null);
  };

  const retirerZone = async () => {
    if (!zone) return;
    const avant = zone;
    setZones((l) => l.filter((x) => x.id !== avant.id));
    setSelection(null);
    const { error } = await supprimerZone(avant.id);
    if (error) {
      notify(messageErreur(error, 'La zone n\'a pas été supprimée. Réessayez.'), 'error');
      setZones((l) => [...l, avant]);
    }
  };

  // ─── Publication ───
  const lancerPublication = async () => {
    if (!cg || publication) return;
    const a = adresse.trim().toLowerCase();
    if (!adresseValide(a)) { notify('Adresse refusée : 3 à 40 signes, lettres minuscules, chiffres et traits d\'union.', 'error'); return; }
    setPublication(true);
    const { data, error } = await publier(cg.id, a);
    if (error) { setPublication(false); notify(messageErreur(error), 'error'); return; }
    setCg(data);
    // La première publication de la carte de référence met aussi en ligne
    // toutes les autres langues, traduites.
    if (publiee || versionFrancaise(versions)?.id !== data.id || !pages.length) {
      setPublication(false);
      notify(publiee ? 'Adresse enregistrée.' : 'Carte publiée. Le QR code est prêt.', 'success');
      return;
    }
    const bilan = await synchroniserLangues(data);
    setPublication(false);
    notifierLangues('Carte publiée dans toutes les langues. Le QR code est prêt.', bilan);
    relireVersions(data.id);
  };

  // La carte de référence retirée emporte ses autres langues : sans elle,
  // le QR d'une autre carte servirait une langue étrangère à ses heures.
  const arreterPublication = async () => {
    if (!cg || publication) return;
    const autres = versionFrancaise(versions)?.id === cg.id
      ? versions.filter((v) => v.id !== cg.id && v.statut === 'publiee')
      : [];
    const question = autres.length
      ? 'Retirer la carte ? Ses versions dans les autres langues sont retirées avec elle. Les QR codes déjà imprimés afficheront « Carte indisponible » jusqu\'à la prochaine publication.'
      : 'Retirer la carte ? Les QR codes déjà imprimés afficheront « Carte indisponible » jusqu\'à la prochaine publication.';
    if (!window.confirm(question)) return;
    setPublication(true);
    const { data, error } = await retirerPublication(cg.id);
    if (error) { setPublication(false); notify(messageErreur(error), 'error'); return; }
    setCg(data);
    let restees = 0;
    for (const v of autres) {
      const r = await retirerPublication(v.id);
      if (r.error) restees += 1;
    }
    setPublication(false);
    if (autres.length) relireVersions(cg.id);
    notify(restees
      ? 'Carte retirée. Une autre langue est restée en ligne : ouvrez-la pour la retirer.'
      : 'Carte retirée.', restees ? 'warning' : 'success');
  };

  // ─── Heures de service (lot 3) ───
  const ecrirePlages = async (plages) => {
    if (!cg || publication) return;
    const avant = cg;
    setCg({ ...cg, plages });
    setPublication(true);
    const { data, error } = await enregistrerPlages(cg.id, plages);
    setPublication(false);
    if (error) { setCg(avant); notify(messageErreur(error), 'error'); return; }
    setCg(data);
  };
  const ajouterPlage = () => {
    if (!plageValide(nouvellePlage)) { notify('Le début et la fin doivent différer.', 'warning'); return; }
    ecrirePlages([...(cg?.plages || []), { ...nouvellePlage }]);
  };

  const copierLien = async () => {
    try { await navigator.clipboard.writeText(lienQr); notify('Lien copié.', 'success'); } catch { notify('Le lien n\'a pas pu être copié.', 'error'); }
  };

  // ─── Langues (lot 4) ───
  const reference = versionFrancaise(versions);
  const estReference = !!cg && reference?.id === cg.id;
  const ajouterLangue = async (langue) => {
    if (!langue || !reference || publication) return;
    setPublication(true);
    try {
      let groupe = reference.groupe;
      if (!groupe) {
        groupe = nouvelId();
        const { error } = await poserGroupe(reference.id, groupe);
        if (error) throw error;
      }
      const { data, error } = await ajouterVersion({
        etabId, carteId: carte.id, nom: reference.nom, langue, groupe, plages: reference.plages,
      });
      if (error) throw error;
      notify('Version ajoutée. Importez la carte imprimée dans cette langue.', 'success');
      await charger(data.id);
    } catch (e) {
      notify(messageErreur(e), 'error');
    } finally {
      setPublication(false);
    }
  };

  const supprimerLangue = async () => {
    if (!cg || langueVersion === 'fr' || publication) return;
    const ok = window.confirm('Supprimer cette version de la carte ? Ses pages, ses zones et son adresse disparaissent. Les QR codes de cette version afficheront « Carte indisponible ». Cette action est définitive.');
    if (!ok) return;
    setPublication(true);
    const { error } = await supprimerVersion(cg.id);
    setPublication(false);
    if (error) { notify(messageErreur(error), 'error'); return; }
    notify('Version supprimée.', 'success');
    charger();
  };

  const enregistrerNomVersion = async () => {
    const nom = nomVersion.trim();
    if (!cg || !nom || nom === cg.nom) { setNomVersion(cg?.nom || ''); return; }
    const { data, error } = await renommerVersion(cg.id, nom);
    if (error) { notify(messageErreur(error), 'error'); setNomVersion(cg.nom || ''); return; }
    setCg(data);
  };

  // Traduit dans une langue les textes des plats qui n'y sont pas encore, par
  // lots de 40, et le nom de la carte quand nomFr est donné. Une traduction
  // déjà là (corrigée à la main) n'est jamais remplacée. Lève l'erreur d'une
  // lecture ou d'une écriture (avec son code) ou celle du traducteur.
  // Une traduction de la machine écrite avec une ancienne consigne
  // (perimees, traductionPerimee) est refaite comme une manquante.
  const traduireTextes = async (langue, nomFr = '', dejaLues = null) => {
    const sources = textesPlats.map((x) => x.source);
    let lues = dejaLues;
    let perimees = new Set();
    if (!(lues instanceof Map)) {
      const r = await lireTraductions(etabId, langue, sources);
      if (r.erreur) throw r.erreur;
      lues = r.paires;
      perimees = r.perimees || perimees;
    }
    const manquants = sources.filter((src) => !lues.get(src) || perimees.has(src));
    const resultats = new Map();
    // Un lot refusé par le traducteur n'emporte pas les autres : ses textes
    // restent en français et comptent dans « restent ». Rien de traduit du
    // tout : l'erreur du traducteur remonte.
    let refus = null;
    for (const lot of lotsATraduire(nomFr ? [...manquants, nomFr] : manquants)) {
      try {
        const sortie = await translateTexts(lot, langue, { contexte: 'carte' });
        lot.forEach((src, i) => { if (sortie[i]) resultats.set(src, sortie[i]); });
      } catch (e) {
        refus = e;
      }
    }
    if (refus && !resultats.size) throw refus;
    const paires = manquants.filter((src) => resultats.has(src)).map((src) => [src, resultats.get(src)]);
    const { error } = await ecrireTraductions(etabId, langue, paires, { machine: true });
    if (error) throw error;
    return { restent: manquants.length - paires.length, traduits: paires.length, nom: nomFr ? resultats.get(nomFr) || '' : '' };
  };

  // Traduction automatique (20.12.2026, demande de Jérémy) : à l'ouverture
  // de l'éditeur et après chaque changement des textes de la carte (plats,
  // fiches salle reliées, leurs descriptions et leurs accords), ce qui
  // manque est traduit dans chaque autre langue de la carte, sans clic. Une
  // langue complète ne coûte qu'une lecture. Une traduction corrigée à la
  // main n'est jamais remplacée. Rien ne part pendant une publication.
  const autoTraduction = React.useRef({ faite: '', enCours: false });
  const [relanceTraduction, setRelanceTraduction] = React.useState(0);
  const languesAutres = React.useMemo(
    () => [...new Set(versions.map((v) => v.langue || 'fr'))].filter((l) => l !== 'fr').sort().join(','),
    [versions],
  );
  const cleTextes = React.useMemo(() => textesPlats.map((x) => x.source).join('\n'), [textesPlats]);
  React.useEffect(() => {
    if (!etabId || !fichesLues || !languesAutres || !cleTextes || publication) return undefined;
    const cle = `${languesAutres}|${cleTextes}`;
    if (autoTraduction.current.faite === cle || autoTraduction.current.enCours) return undefined;
    const minuteur = setTimeout(async () => {
      autoTraduction.current = { faite: cle, enCours: true };
      let traduits = 0;
      let restent = 0;
      for (const langue of languesAutres.split(',')) {
        try {
          const r = await traduireTextes(langue);
          traduits += r.traduits;
          restent += r.restent;
        } catch {
          restent += 1;
        }
      }
      autoTraduction.current.enCours = false;
      // Un message seulement quand un texte a été traduit : un traducteur
      // absent (démo, panne) ne gêne personne à chaque ouverture ; le compte
      // « Textes traduits » de chaque langue montre ce qui reste.
      if (traduits) {
        notify(restent
          ? 'Une partie des nouveaux textes est traduite dans les autres langues. Le reste sera relancé à la prochaine ouverture.'
          : 'Les nouveaux textes de la carte sont traduits dans les autres langues.', restent ? 'warning' : 'success');
        lireLesTraductions();
      }
      // Les textes ont changé pendant la traduction : un nouveau passage.
      setRelanceTraduction((n) => n + 1);
    }, 1500);
    return () => clearTimeout(minuteur);
  }, [etabId, fichesLues, languesAutres, cleTextes, publication, relanceTraduction]);

  // « Préparer les traductions » d'une version, à la main.
  const preparerTraductions = async () => {
    if (traduction || !cg || langueVersion === 'fr' || !(traductions instanceof Map)) return;
    const nomFr = reference && reference.id !== cg.id && cg.nom === reference.nom ? reference.nom : '';
    if (!nomFr && textesPlats.every((x) => traductions.get(x.source))) {
      notify('Tous les textes de cette carte sont déjà traduits.', 'info');
      return;
    }
    setTraduction(true);
    try {
      const r = await traduireTextes(langueVersion, nomFr, traductions);
      if (r.nom) {
        const v = await renommerVersion(cg.id, r.nom);
        if (v.data) { setCg(v.data); setNomVersion(v.data.nom || ''); }
      }
      notify(r.restent > 0
        ? 'Une partie des textes reste en français : corrigez-la à la main ou réessayez.'
        : 'Les textes de la carte sont traduits. Relisez-les avant de publier.', r.restent > 0 ? 'warning' : 'success');
      await lireLesTraductions();
    } catch (e) {
      notify(e?.code ? messageErreur(e, 'Les traductions n\'ont pas été enregistrées. Réessayez.') : TRADUCTION_REPLI, 'error');
    } finally {
      setTraduction(false);
    }
  };

  // Les versions relues après un changement des autres langues.
  const relireVersions = async (versionId) => {
    const r = await lireCarteGraphique(etabId, carte.id, versionId);
    if (r.erreur) return;
    setVersions(r.versions);
    if (r.carte) setCg(r.carte);
  };

  // ─── Les autres langues suivent la carte de référence ───
  // Chaque langue de la page publique reçoit sa version : les pages et les
  // zones de la carte (copie), le nom et les textes des plats traduits. Elle
  // part en ligne avec la carte de référence ; tant que celle-ci n'est pas en
  // ligne, elle attend en brouillon, prête à relire. Une version qui a importé
  // sa propre carte imprimée garde ses pages et ses zones : elle reçoit les
  // textes et suit la publication aussi. Une langue qui échoue n'arrête pas
  // les autres. Rend les langues restées en français et celles qui n'ont pas
  // suivi.
  const synchroniserLangues = async (ref) => {
    const langueRef = ref.langue || 'fr';
    const cibles = LANGUES.filter((l) => l !== langueRef);
    const bilan = { enFrancais: [], echecs: [] };
    let groupe = ref.groupe;
    if (!groupe) {
      const r = await poserGroupe(ref.id, nouvelId());
      if (r.error) return { ...bilan, echecs: cibles };
      groupe = r.data.groupe;
      setCg(r.data);
    }
    for (const langue of cibles) {
      setSynchro(NOMS_LANGUES[langue]);
      try {
        let v = versions.find((x) => x.id !== ref.id && (x.langue || 'fr') === langue) || null;
        const actuelle = v ? await lirePagesEtZones(v) : { pages: [], zones: [] };
        if (actuelle.erreur) throw actuelle.erreur;
        let trad = null;
        try {
          trad = await traduireTextes(langue, !v || v.nom === ref.nom ? ref.nom : '');
        } catch {
          trad = null;
        }
        if (!v) {
          const r = await ajouterVersion({ etabId, carteId: carte.id, nom: trad?.nom || ref.nom, langue, groupe, plages: ref.plages });
          if (r.error) throw r.error;
          v = r.data;
        } else if (trad?.nom && trad.nom !== v.nom) {
          await renommerVersion(v.id, trad.nom);
        }
        const copie = estCopie(v.id, actuelle.pages);
        if (copie) {
          const { error } = await appliquerPlanCopie(etabId, v.id, planCopie({ pages, zones }, actuelle, nouvelId));
          if (error) throw error;
          if (JSON.stringify(v.plages || []) !== JSON.stringify(ref.plages || [])) {
            const r = await enregistrerPlages(v.id, ref.plages || []);
            if (r.error) throw r.error;
          }
        }
        if (ref.statut === 'publiee' && v.statut !== 'publiee' && (copie || actuelle.pages.length > 0)) {
          const r = await publier(v.id, v.adresse || adresseVersion(ref.adresse, langue));
          if (r.error) throw r.error;
        }
        if (!trad || trad.restent > 0) bilan.enFrancais.push(langue);
      } catch {
        bilan.echecs.push(langue);
      }
    }
    setSynchro('');
    return bilan;
  };

  const notifierLangues = (reussite, { enFrancais, echecs }) => {
    const noms = (liste) => liste.map((l) => NOMS_LANGUES[l]).join(', ');
    if (echecs.length) {
      notify(`Ces langues n'ont pas suivi : ${noms(echecs)}. Touchez « Mettre à jour les langues » pour réessayer.`, 'warning');
    } else if (enFrancais.length) {
      notify(`${reussite} Une partie des textes reste en français pour ${noms(enFrancais)}. Ouvrez cette langue pour relancer la traduction.`, 'warning');
    } else {
      notify(reussite, 'success');
    }
  };

  // « Préparer les langues » avant la publication, pour les relire, puis
  // « Mettre à jour les langues » après un changement de pages ou de zones.
  const mettreAJourLangues = async () => {
    if (!cg || publication || !pages.length || reference?.id !== cg.id) return;
    setPublication(true);
    const bilan = await synchroniserLangues(cg);
    setPublication(false);
    notifierLangues(publiee
      ? 'Les autres langues sont à jour.'
      : 'Les autres langues sont prêtes. Relisez-les : elles partiront en ligne avec cette carte.', bilan);
    relireVersions(cg.id);
  };

  // « Copier les zones sur les autres langues » : les zones de cette carte
  // sur chaque autre version. Une copie reçoit aussi les pages (planCopie).
  // Une version qui a sa propre carte imprimée garde ses pages : chacune
  // reçoit les zones de la page de même rang, à la même place. Les zones déjà
  // tracées sur ces versions sont remplacées, après confirmation.
  const copierZones = async () => {
    if (!cg || publication || reference?.id !== cg.id || !zones.length) return;
    const autres = versions.filter((v) => v.id !== cg.id);
    if (!autres.length) return;
    setPublication(true);
    try {
      const plans = [];
      for (const v of autres) {
        const actuelle = await lirePagesEtZones(v);
        if (actuelle.erreur) throw actuelle.erreur;
        const plan = estCopie(v.id, actuelle.pages)
          ? planCopie({ pages, zones }, actuelle, nouvelId)
          : planZonesParRang({ pages, zones }, actuelle, nouvelId);
        plans.push({ v, plan });
      }
      const remplacees = plans.some(({ plan }) => plan.zonesRetrait.length > 0);
      if (remplacees && !window.confirm('Copier les zones de la carte française sur les autres langues ? Les zones déjà tracées sur ces langues seront remplacées.')) return;
      let echecs = 0;
      let sansPage = 0;
      for (const { v, plan } of plans) {
        setSynchro(NOMS_LANGUES[v.langue || 'fr']);
        const { error } = await appliquerPlanCopie(etabId, v.id, plan);
        if (error) echecs += 1;
        sansPage += plan.sansPage || 0;
      }
      if (echecs) notify('Les zones n\'ont pas été copiées sur toutes les langues. Réessayez.', 'warning');
      else if (sansPage) notify('Zones copiées. Une langue a moins de pages que la carte française : les zones des pages qui lui manquent ne sont pas copiées.', 'warning');
      else notify('Zones copiées sur les autres langues. Vérifiez sur chaque langue qu\'elles tombent bien sur les plats.', 'success');
    } catch (e) {
      notify(messageErreur(e, 'Les zones n\'ont pas été copiées. Réessayez.'), 'error');
    } finally {
      setSynchro('');
      setPublication(false);
    }
  };

  const corrigerTraduction = async (source) => {
    if (!(traductions instanceof Map) || !(source in brouillons)) return;
    const cible = String(brouillons[source] || '').trim();
    const avant = traductions.get(source) || '';
    setBrouillons((b) => { const suite = { ...b }; delete suite[source]; return suite; });
    if (!cible || cible === avant) return;
    const { error } = await ecrireTraductions(etabId, langueVersion, [[source, cible]]);
    if (error) { notify(messageErreur(error, 'La traduction n\'a pas été enregistrée. Réessayez.'), 'error'); return; }
    setTraductions((m) => new Map(m instanceof Map ? m : []).set(source, cible));
  };

  // ─── Rendu ───
  const champsFichiers = (
    <>
      <input ref={fichierAjout} type="file" accept="application/pdf,image/png,image/jpeg" multiple hidden
        onChange={(e) => { const f = e.target.files; importer(f ? Array.from(f) : []); e.target.value = ''; }} />
      <input ref={fichierRemplacement} type="file" accept="application/pdf,image/png,image/jpeg" hidden
        onChange={(e) => { const f = e.target.files; if (page) importer(f ? Array.from(f) : [], { remplacer: page }); e.target.value = ''; }} />
      <input ref={fichierRelecture} type="file" accept="application/pdf" hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) relirePdf(f); e.target.value = ''; }} />
    </>
  );

  // ─── Relevé du PDF : propositions et prix à vérifier ───
  const nomPlat = (id) => platsParId.get(id)?.nom || '';
  const carteReleve = releve && (
    <Card style={es.carte}>
      <div style={es.titre}>Plats repérés dans le PDF</div>
      {propositions.length > 0 && (
        <>
          <p style={es.texte}>
            Les zones en pointillé sont proposées d'après le texte du PDF. Gardez celles qui tombent juste : rien n'est enregistré avant.
          </p>
          <div>
            {propositions.map((p) => (
              <div key={p.id} style={es.ligneReleve}>
                <button type="button" style={es.nomReleve(p.id === propositionChoisie)} onClick={() => choisirProposition(p.id)}>
                  <span data-no-translate="" style={{ overflowWrap: 'anywhere' }}>{nomPlat(p.platId)}</span>
                  <span style={es.detail}>
                    Page <span data-no-translate="">{pages.findIndex((x) => x.id === p.pageId) + 1}</span>
                    {p.approche && <span>, nom proche : vérifiez</span>}
                  </span>
                </button>
                <Btn small variant="success" disabled={acceptation} onClick={() => garder(p)}>Garder</Btn>
                <Btn small disabled={acceptation} onClick={() => ecarter(p)}>Écarter</Btn>
              </div>
            ))}
          </div>
        </>
      )}
      {!propositions.length && releve.trouves > 0 && !releve.ecartes && (
        <p style={es.texte}>Les plats repérés ont tous une zone. Aucune zone n'est proposée.</p>
      )}
      {!propositions.length && releve.trouves > 0 && releve.ecartes > 0 && (
        <p style={es.texte}>Toutes les zones proposées ont été gardées ou écartées.</p>
      )}
      {!propositions.length && !releve.trouves && !releve.toutSansTexte && (
        <p style={es.texte}>Aucun plat de la carte n'a été reconnu dans le texte du PDF.</p>
      )}
      {releve.sansTexte.length > 0 && (
        <p style={es.texte}>
          {releve.sansTexte.length > 1 ? 'Les pages ' : 'La page '}
          <span data-no-translate="">{numerosEnMots(releve.sansTexte)}</span>
          {releve.sansTexte.length > 1
            ? ' n\'ont pas de texte lisible (image ou PDF scanné) : tracez leurs zones à la main.'
            : ' n\'a pas de texte lisible (image ou PDF scanné) : tracez ses zones à la main.'}
        </p>
      )}
      {releve.formeDifferente.length > 0 && (
        <p style={es.texte}>
          {releve.formeDifferente.length > 1 ? 'Les pages ' : 'La page '}
          <span data-no-translate="">{numerosEnMots(releve.formeDifferente)}</span>
          {releve.formeDifferente.length > 1
            ? ' du PDF n\'ont pas la forme des pages de la carte : aucune zone n\'y est proposée.'
            : ' du PDF n\'a pas la forme de la page de la carte : aucune zone n\'y est proposée.'}
        </p>
      )}
      {releve.horsCarte > 0 && (
        <p style={es.texte}>Le PDF a plus de pages que la carte : les pages en trop servent seulement aux prix.</p>
      )}
      {releve.prix && releve.prixLus > 0 && releve.prix.length === 0 && (
        <p style={es.texte}>Les prix lus sur la carte sont ceux de l'app.</p>
      )}
      {!releve.prix && (
        <p style={es.alerte}>Les prix n'ont pas pu être comparés. Relisez le PDF pour réessayer.</p>
      )}
      <div style={es.barre}>
        {propositions.length > 0 && (
          <Btn small disabled={acceptation} onClick={toutAccepter}>
            {acceptation ? 'Enregistrement…' : 'Tout accepter'}
          </Btn>
        )}
        <Btn small onClick={() => { setReleve(null); setPropositionChoisie(null); }}>Fermer le relevé</Btn>
      </div>
    </Card>
  );

  const cartePrix = releve?.prix?.length > 0 && (
    <Card style={es.carte}>
      <div style={es.titre}>Prix à vérifier</div>
      <p style={es.texte}>
        Le prix imprimé diffère du prix de l'app. Rien n'est corrigé : changez la carte imprimée ou le prix du plat.
      </p>
      <div>
        {releve.prix.map((l) => (
          <div key={l.platId} style={{ ...es.ligneReleve, flexDirection: 'column', alignItems: 'stretch', padding: '8px 0' }}>
            <span data-no-translate="" style={{ ...es.fort, fontWeight: 'var(--g2)' }}>{l.nom}</span>
            <span style={es.prixLigne}>
              <span>Imprimé : <span data-no-translate="" style={es.chiffre}>{l.imprimes.map(montant).join(', ')}</span></span>
              <span>Dans l'app : {l.app.length ? <span data-no-translate="" style={es.chiffre}>{libellePrixApp(l.app)}</span> : 'aucun prix'}</span>
            </span>
          </div>
        ))}
      </div>
    </Card>
  );

  // ─── Langues : une pilule par version, l'ajout d'une langue au bout ───
  const ajoutables = languesAjoutables(versions);
  const barreLangues = cg && (
    <div style={es.barre} role="group" aria-label="Langue de la carte">
      {versions.length > 1 && versionsEnOrdre(versions).map((v) => (
        <button
          key={v.id}
          type="button"
          style={es.pilule(v.id === cg.id)}
          aria-pressed={v.id === cg.id}
          disabled={publication}
          onClick={() => { if (v.id !== cg.id) charger(v.id); }}
          data-no-translate=""
        >
          {NOMS_LANGUES[v.langue || 'fr']}
        </button>
      ))}
      {ajoutables.length > 0 && (
        <select
          style={{ ...es.select, width: 'auto', minHeight: 40, borderRadius: 999 }}
          value=""
          disabled={publication}
          aria-label="Ajouter une langue"
          onChange={(e) => ajouterLangue(e.target.value)}
        >
          <option value="">Ajouter une langue</option>
          {ajoutables.map((l) => <option key={l} value={l} data-no-translate="">{NOMS_LANGUES[l]}</option>)}
        </select>
      )}
    </div>
  );

  const nbTraduits = traductions instanceof Map ? textesPlats.filter((x) => traductions.get(x.source)).length : 0;
  const carteTraductions = cg && langueVersion !== 'fr' && (
    <Card style={es.carte}>
      <div style={es.titre}>Traductions</div>
      <p style={es.texte}>
        Sur la carte en ligne, le nom et la description des plats s'affichent dans cette langue. Sans traduction, le français reste.
      </p>
      {pages.length > 0 && estCopie(cg.id, pages) && (
        <p style={es.texte}>
          Cette version reprend les pages et les zones de la carte française. Changez-les sur la carte française, puis mettez les langues à jour.
        </p>
      )}
      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span style={es.libelle}>Nom de la carte dans cette langue</span>
        <Input
          value={nomVersion}
          onChange={(e) => setNomVersion(e.target.value.slice(0, 80))}
          onBlur={enregistrerNomVersion}
          aria-label="Nom de la carte dans cette langue"
        />
      </label>
      {traductions === 'erreur' && (
        <>
          <p style={es.alerte}>Les traductions n'ont pas pu être lues. Vérifiez la connexion puis réessayez.</p>
          <div><Btn small onClick={lireLesTraductions}>Réessayer</Btn></div>
        </>
      )}
      {traductions === null && <p style={es.texte}>Lecture des traductions…</p>}
      {traductions instanceof Map && (
        <>
          <p style={es.fort}>
            Textes traduits : <span data-no-translate="">{nbTraduits} / {textesPlats.length}</span>
          </p>
          <div style={es.barre}>
            <Btn small disabled={traduction || !textesPlats.length} onClick={preparerTraductions}>
              {traduction ? 'Traduction en cours…' : 'Préparer les traductions'}
            </Btn>
          </div>
          {textesPlats.length > 0 && (
            <div style={{ ...es.liste, maxHeight: 420 }}>
              {textesPlats.map((x) => {
                const valeur = x.source in brouillons ? brouillons[x.source] : (traductions.get(x.source) || '');
                return (
                  <label key={x.source} style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '8px 0', borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--rule-soft)' }}>
                    <span style={es.detail} data-no-translate="">{x.source}</span>
                    <Input
                      value={valeur}
                      onChange={(e) => setBrouillons((b) => ({ ...b, [x.source]: e.target.value }))}
                      onBlur={() => corrigerTraduction(x.source)}
                      placeholder="Pas encore traduit"
                      aria-label={x.champ === 'nom' ? 'Traduction du nom' : x.champ === 'accord' ? 'Traduction de l\'accord' : 'Traduction de la description'}
                    />
                  </label>
                );
              })}
            </div>
          )}
        </>
      )}
      <div style={es.barre}>
        <Btn small variant="danger" disabled={publication} onClick={supprimerLangue}>Supprimer cette version</Btn>
      </div>
    </Card>
  );

  if (lecture === 'lecture') return <Card><p style={es.texte}>Chargement de la carte interactive…</p></Card>;
  if (lecture === 'erreur') return (
    <Card style={es.carte}>
      <p style={es.alerte}>La carte interactive n'a pas pu être lue. Vérifiez la connexion puis réessayez.</p>
      <div><Btn onClick={() => charger(cgId)}>Réessayer</Btn></div>
    </Card>
  );

  if (!pages.length) return (
    <div style={es.racine}>
      <div style={{ ...es.colPage, maxWidth: 640 }}>
        {barreLangues}
        <Card style={es.carte}>
          {champsFichiers}
          <div style={es.titre}>{langueVersion === 'fr' ? 'Importer la vraie carte' : 'Importer la carte dans cette langue'}</div>
          <p style={es.texte}>
            Envoyez la carte telle qu'elle est imprimée : un PDF, ou une image par page (PNG ou JPG).
            Chaque page devient une image. Vous posez ensuite une zone sur chaque plat, et le client
            voit la fiche du plat en le touchant.
          </p>
          <div style={es.barre}>
            <Btn variant="primary" disabled={!!importEnCours} onClick={() => fichierAjout.current?.click()}>
              {importEnCours ? 'Import en cours…' : 'Choisir le fichier'}
            </Btn>
          </div>
          {importEnCours && <p style={es.texte} aria-live="polite">{importEnCours}</p>}
        </Card>
      </div>
      {carteTraductions && <div style={es.colPanneau}>{carteTraductions}</div>}
    </div>
  );

  return (
    <div style={es.racine}>
      {champsFichiers}
      <div style={es.colPage}>
        {barreLangues}
        <div style={es.barre}>
          {pages.map((p, i) => (
            <button key={p.id} type="button" style={es.pilule(i === pageIdx)} onClick={() => { setPageIdx(i); setSelection(null); }}>
              Page {i + 1}
            </button>
          ))}
          <button type="button" style={es.pilule(trace)} aria-pressed={trace} onClick={() => { setTrace((t) => !t); setSelection(null); }}>
            {trace ? 'Tracez sur la page' : 'Tracer une zone'}
          </button>
        </div>
        {importEnCours && <p style={es.texte} aria-live="polite">{importEnCours}</p>}
        {page && (
          <PageEditable
            page={page}
            zones={zonesPage}
            platsParId={platsParId}
            selection={selection}
            trace={trace}
            onChoisir={(id) => { setSelection(id); setRecherche(''); if (id) setPropositionChoisie(null); }}
            onCreer={creerZone}
            onModifier={modifierZone}
            propositions={propositionsPage}
            propositionChoisie={propositionChoisie}
            onChoisirProposition={choisirProposition}
          />
        )}
        <div style={es.barre}>
          <Btn small disabled={!!importEnCours} onClick={() => fichierAjout.current?.click()}>Ajouter des pages</Btn>
          <Btn small disabled={!!importEnCours || !page} onClick={() => fichierRemplacement.current?.click()}>Remplacer l'image de la page</Btn>
          <Btn small disabled={!!importEnCours} onClick={lancerRelecture}>Relire le PDF</Btn>
          <Btn small variant="danger" disabled={!!importEnCours || !page} onClick={retirerPage}>Supprimer la page</Btn>
        </div>
      </div>

      <div style={es.colPanneau}>
        {carteReleve}
        {cartePrix}
        <Card style={es.carte}>
          <div style={es.titre}>{zone ? 'La zone choisie' : 'Les zones'}</div>
          {!zone && (
            <>
              <p style={es.texte}>
                À la souris, glissez sur la page pour tracer une zone. Au doigt, touchez « Tracer une zone » puis glissez.
                Touchez ensuite une zone pour lui choisir son plat.
              </p>
              <p style={es.fort}>
                {bilan.zones} zone{bilan.zones > 1 ? 's' : ''}{bilan.sansPlat ? `, dont ${bilan.sansPlat} sans plat` : ''}.
              </p>
              {bilan.platsSansZone.length > 0 && (
                <p style={es.texte}>
                  Plats de la carte sans zone : <span data-no-translate="">{bilan.platsSansZone.slice(0, 8).map((p) => p.nom).join(', ')}</span>
                  {bilan.platsSansZone.length > 8 ? ` et ${bilan.platsSansZone.length - 8} autres.` : '.'}
                </p>
              )}
              {fichesAPoser.maj.length > 0 && (
                <>
                  <p style={es.texte}>
                    {fichesAPoser.maj.length > 1
                      ? `${fichesAPoser.maj.length} plats ont une fiche salle du même nom, pas encore reliée.`
                      : 'Un plat a une fiche salle du même nom, pas encore reliée.'}
                    {' '}La carte en ligne montre la description et les accords de la fiche.
                  </p>
                  <div style={es.barre}>
                    <Btn small disabled={publication} onClick={relierFiches}>Relier les fiches salle</Btn>
                  </div>
                </>
              )}
              {fichesAPoser.sansFiche.length > 0 && (
                <p style={es.texte}>
                  Plats sans fiche salle : <span data-no-translate="">{fichesAPoser.sansFiche.slice(0, 8).join(', ')}</span>
                  {fichesAPoser.sansFiche.length > 8 ? ` et ${fichesAPoser.sansFiche.length - 8} autres.` : '.'}
                </p>
              )}
            </>
          )}
          {zone && (
            <>
              <p style={es.fort}>
                {zone.plat_id
                  ? <>Plat : <span data-no-translate="">{platsParId.get(zone.plat_id)?.nom || 'plat introuvable'}</span></>
                  : 'Choisissez le plat de cette zone.'}
              </p>
              <Input value={recherche} onChange={(e) => setRecherche(e.target.value)} placeholder="Chercher un plat" aria-label="Chercher un plat" />
              <div style={es.liste}>
                {proposes.length === 0 && <p style={es.texte}>Aucun plat ne correspond.</p>}
                {proposes.map((p) => (
                  <button key={p.id} type="button" style={es.ligne(p.id === zone.plat_id)} onClick={() => choisirPlat(p)}>
                    <span data-no-translate="" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{p.nom}</span>
                    {p.prixVente > 0 && <span style={es.prix}>{Number(p.prixVente).toFixed(2)}</span>}
                  </button>
                ))}
              </div>
              {zone.plat_id && (
                <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span style={es.libelle}>Fiche salle (description et accords)</span>
                  <select
                    style={es.select}
                    value={zone.fiche_salle_id || ''}
                    onChange={(e) => modifierZone({ ...zone, fiche_salle_id: e.target.value || null })}
                  >
                    <option value="">Aucune</option>
                    {zone.fiche_salle_id && !fichesParId.has(zone.fiche_salle_id) && <option value={zone.fiche_salle_id}>Fiche actuelle</option>}
                    {fiches.map((f) => <option key={f.id} value={f.id}>{f.statut === 'brouillon' ? `${f.nom} (brouillon, hors carte en ligne)` : f.nom}</option>)}
                  </select>
                </label>
              )}
              <div style={es.barre}>
                <Btn small onClick={dupliquer}>Dupliquer</Btn>
                <Btn small variant="danger" onClick={retirerZone}>Supprimer la zone</Btn>
                <Btn small onClick={() => setSelection(null)}>Terminé</Btn>
              </div>
            </>
          )}
        </Card>

        {carteTraductions}

        <Card style={es.carte}>
          <div style={es.titre} data-reglage-ancre="publication">Publication</div>
          <p style={es.texte}>
            {publiee
              ? 'La carte est en ligne. Le QR code reste le même quand vous modifiez les zones ou remplacez une page.'
              : 'La carte n\'est pas encore en ligne. Choisissez son adresse, puis publiez-la.'}
          </p>
          {imprime && !publiee && (
            <p style={es.texte}>Le QR « {imprime.nom} » imprimé sur vos cartes mènera à cette carte dès sa publication.</p>
          )}
          {qrMaison?.espace && !imprime && (
            <p style={es.texte}>Aucun QR imprimé ne mène à cette carte. Choisissez-la comme destination d'un QR dans QR codes et liens.</p>
          )}
          {qrMaison?.espace && peutLierQr && (
            <div style={es.barre}>
              <Btn small onClick={() => ouvrirCompte('qr_permanents')}>Ouvrir QR codes et liens</Btn>
            </div>
          )}
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={es.libelle}>Adresse de la carte</span>
            <Input
              value={adresse}
              onChange={(e) => setAdresse(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 40))}
              placeholder="nom-de-la-maison"
              aria-label="Adresse de la carte"
              data-no-translate=""
            />
          </label>
          {!adresseValide(adresse) && adresse && <p style={es.alerte}>3 à 40 signes, sans trait d'union au début ni à la fin.</p>}
          {imprime && imprime.adresse === cg?.adresse && adresse !== cg?.adresse && (
            <p style={es.alerte}>
              Le QR « {imprime.nom} » imprimé sur vos cartes mène à l'adresse actuelle. Si vous la changez, changez aussi sa destination dans Réglages, Carte digitale et QR codes.
            </p>
          )}
          <div style={es.barre}>
            {(!publiee || adresse !== cg?.adresse) && (
              <Btn variant="primary" disabled={publication || !adresseValide(adresse)} onClick={lancerPublication}>
                {publiee ? 'Enregistrer l\'adresse' : 'Publier la carte'}
              </Btn>
            )}
            {publiee && <Btn disabled={publication} onClick={arreterPublication}>Retirer la carte</Btn>}
          </div>
          {estReference && (
            <>
              <p style={es.texte}>
                {publiee
                  ? 'Les autres langues reprennent les pages et les zones de cette carte. Après un changement, mettez-les à jour.'
                  : 'Elle part aussi en ligne en anglais, allemand, italien, espagnol et portugais, avec les noms et les descriptions des plats traduits. Préparez ces langues avant pour les relire.'}
              </p>
              <div style={es.barre}>
                <Btn small disabled={publication} onClick={mettreAJourLangues}>
                  {synchro
                    ? <>Mise à jour : <span data-no-translate="">{synchro}</span>…</>
                    : (publiee || versions.length > 1 ? 'Mettre à jour les langues' : 'Préparer les langues')}
                </Btn>
                {versions.length > 1 && zones.length > 0 && (
                  <Btn small disabled={publication} onClick={copierZones}>Copier les zones sur les autres langues</Btn>
                )}
              </div>
            </>
          )}
          <div style={es.libelle}>Heures de service</div>
          <p style={es.texte}>
            {(cg?.plages || []).length
              ? 'Pendant ces heures, le QR d\'une autre carte de la maison montre celle-ci. Les clients passent d\'une carte à l\'autre en haut de la page.'
              : 'Sans heure, la carte ne s\'affiche que par son adresse. Avec des heures, le QR des autres cartes la montre pendant ce temps.'}
          </p>
          {(cg?.plages || []).map((p, i) => (
            <div key={`${p.de}-${p.a}-${i}`} style={es.plage} data-plage-carte="">
              <span style={es.fort} data-no-translate="">{libellePlage(p)}</span>
              <Btn small disabled={publication} onClick={() => ecrirePlages(cg.plages.filter((_, j) => j !== i))}>Retirer</Btn>
            </div>
          ))}
          {(cg?.plages || []).length < PLAGES_MAX && (
            <div style={es.barre}>
              <label style={es.heure}>
                <span>De</span>
                <input type="time" value={nouvellePlage.de} onChange={(e) => setNouvellePlage((n) => ({ ...n, de: e.target.value }))} style={es.champHeure} />
              </label>
              <label style={es.heure}>
                <span>à</span>
                <input type="time" value={nouvellePlage.a} onChange={(e) => setNouvellePlage((n) => ({ ...n, a: e.target.value }))} style={es.champHeure} />
              </label>
              <Btn small disabled={publication || !cg} onClick={ajouterPlage}>Ajouter</Btn>
            </div>
          )}
          {publiee && url && (
            <>
              <div style={es.qr}><QrLien texte={lienQr} taille={176} label={`QR code de la carte ${cg.nom}`} /></div>
              {imprime && (
                <p style={es.texte}>
                  C'est le QR « {imprime.nom} » imprimé sur vos cartes.{versions.length > 1 ? ' Il ouvre cette carte dans la langue du téléphone.' : ' Il ouvre cette carte.'}
                </p>
              )}
              {imprime?.maintenance && (
                <p style={es.alerte}>
                  Ce QR est en maintenance : les clients voient « En cours de maintenance ». Coupez la maintenance dans Réglages, Carte digitale et QR codes.
                </p>
              )}
              <a href={lienQr} target="_blank" rel="noopener noreferrer" style={es.lien} data-no-translate="">{lienQr}</a>
              <div style={es.barre}>
                <Btn small onClick={() => telechargerQr(lienQr, imprime?.fichier || cg.adresse).catch(() => notify('Le QR code n\'a pas pu être créé.', 'error'))}>Télécharger le QR code</Btn>
                <Btn small onClick={copierLien}>Copier le lien</Btn>
              </div>
              <DiffusionCarte etablissement={etablissement} adresse={cg.adresse} peutChangerQr={peutChangerQr} />
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
