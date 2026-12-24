import React from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import { Anneau, Btn, Compte, Etat, Precisions, Rangee, SegmentedTabs } from '../../../components/ui/index.jsx';
import ChampRecherche from '../../../components/ui/ChampRecherche.jsx';
import { Fenetre, st } from '../../../components/ui/Fenetres.jsx';
import EcranTache from '../../../components/parcours/EcranTache.jsx';
import { notify } from '../../../components/toast/index.js';
import { dbService } from '../../../services/dbService.js';
import { matriceQr } from '../../../services/qrFacture.js';
import { makeSearchMatcher } from '../../../utils/searchText.js';
import { listFormats } from '../../../services/formatsService.js';
import { readLegacyGlobal } from '../../../legacy/legacyApi.js';
import QrLien from '../../caisse/commandeQr/QrLien.jsx';
import { useLargeur } from '../../caisse/mesures.js';
import { mouvementReduit } from '../../../utils/mouvement.js';
import { CodeDuSite, QrDesTables } from './DiffusionCarte.jsx';
import {
  adresseValide, proposerAdresse, urlCarte, zoneDepuisPoints, deplacee, agrandie, dupliquee,
  ficheProposee, bilanZones, platsProposes, ORIGINE_PUBLIQUE,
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
import './carteGraphique.css';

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
// défile : « Tracer une zone » arme un seul tracé. Toucher un plat sans zone
// l'arme aussi : la zone tracée ensuite porte ce plat. Une zone choisie se
// déplace en la glissant et s'agrandit par sa poignée en bas à droite. Chaque
// geste s'écrit en base à sa fin.
//
// Quatre vues : les zones ; la mise en ligne (adresse, QR, heures, langues) ; les
// QR des tables, une fois la carte en ligne ; les traductions, pour une autre
// langue que le français. La vue de départ vient du repère demandé (ancres).
//
// Lot 4 : à l'import d'un PDF, et par « Relire le PDF », le texte des pages
// est lu (detectionPlats.js, sans IA). Les plats de la carte reconnus
// reçoivent une zone proposée, en pointillé : rien n'est écrit avant
// « Garder » ou « Tout accepter », et une zone déjà posée pour un plat n'est
// jamais remplacée. « Tout accepter » ne garde que les noms exacts : un nom
// proche se vérifie et se garde un par un. Les prix imprimés qui diffèrent de ceux de l'app forment
// la liste « Prix à vérifier » : une information, jamais une correction. Le
// relevé vit dans l'état de l'écran, rien n'est gardé en base.
//
// Lot 4, langues : chaque langue est une version de la carte (une carte
// graphique du même groupe), avec ses pages imprimées dans cette langue, ses
// zones, son adresse et ses heures. La langue, dans l'en-tête, passe d'une
// version à l'autre. Pour une version autre que le français, la vue
// « Traductions » prépare le nom et la description des plats (traducteur de
// l'app) et permet de les corriger ; la page publique les lit dans la table
// carte_traductions de l'établissement, le français en repli.
// ─────────────────────────────────────────────────────────────────────────────

const TRADUCTION_REPLI = 'Nous n’avons pas pu terminer la traduction. Réessayez dans un instant.';

const pct = (v) => `${(Number(v) * 100).toFixed(3)}%`;
const PROPOSES_MAX = 40;

// Le repère demandé par les réglages, et la vue qui le porte.
const VUE_DE_ANCRE = { publication: 'ligne', 'qr-tables': 'tables' };
const vueDeAncres = (ancres) => (Array.isArray(ancres) ? ancres : []).map((a) => VUE_DE_ANCRE[a]).find(Boolean) || null;

// En dessous, une seule colonne : la zone choisie s'ouvre dans une fenêtre
// (même seuil que carteGraphique.css).
const DEUX_COLONNES = 760;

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
      className="cg-feuille"
      data-trace={trace ? '' : undefined}
      onPointerDown={debutTrace}
      onClick={(e) => { if (e.target === ref.current && Date.now() - finTrace.current > 350) onChoisir(null); }}
    >
      <img src={page.image_url} alt="" width={page.largeur} height={page.hauteur} draggable={false} />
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
            className="cg-zone"
            data-proposee=""
            data-choisie={choisie ? '' : undefined}
            style={{ left: pct(p.x), top: pct(p.y), width: pct(p.largeur), height: pct(p.hauteur) }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); onChoisirProposition?.(p.id); }}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onChoisirProposition?.(p.id); } }}
          >
            <span className="cg-etiquette" data-no-translate="">{plat?.nom || ''}</span>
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
            className="cg-zone"
            data-vide={z.plat_id ? undefined : ''}
            data-choisie={choisie ? '' : undefined}
            data-geste={enGeste ? '' : undefined}
            style={{ left: pct(z.x), top: pct(z.y), width: pct(z.largeur), height: pct(z.hauteur) }}
            onPointerDown={(e) => debutGeste(e, z0, 'deplacer')}
            onClick={(e) => { e.stopPropagation(); onChoisir(z.id); }}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onChoisir(z.id); } }}
          >
            <span className="cg-etiquette" data-no-translate={plat ? '' : undefined}>{plat ? plat.nom : 'Sans plat'}</span>
            {choisie && (
              <span
                aria-hidden="true"
                className="cg-poignee"
                onPointerDown={(e) => debutGeste(e, z0, 'agrandir')}
              />
            )}
          </div>
        );
      })}
      {apercu && !apercu.id && apercu.zone && (
        <div className="cg-zone" data-vide="" data-choisie="" style={{ left: pct(apercu.zone.x), top: pct(apercu.zone.y), width: pct(apercu.zone.largeur), height: pct(apercu.zone.hauteur), pointerEvents: 'none' }} />
      )}
    </div>
  );
}

// ─── L'éditeur ───────────────────────────────────────────────────────────────
export default function EditeurCarteGraphique({ etablissement, carte, platsCarte, platsMaison, peutChangerQr = false, peutLierQr = false, ancres = null, onRetour }) {
  const etabId = etablissement?.id;
  const [vue, setVue] = React.useState(() => vueDeAncres(ancres) || 'zones');
  React.useEffect(() => { const v = vueDeAncres(ancres); if (v) setVue(v); }, [ancres]);
  const racine = React.useRef(null);
  const largeur = useLargeur(racine);
  const seule = largeur > 0 && largeur < DEUX_COLONNES;
  const cote = React.useRef(null);
  const feuille = React.useRef(null);
  const [choixLangue, setChoixLangue] = React.useState(false);
  // Le plat qui attend sa zone, la zone dont on change le plat, et la fenêtre de
  // la zone choisie (une colonne).
  const [aPoser, setAPoser] = React.useState(null);
  const [changer, setChanger] = React.useState(null);
  const [fenetreZone, setFenetreZone] = React.useState(false);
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

  // La zone qu'on vient de choisir se lit depuis le haut de la colonne.
  React.useEffect(() => { if (cote.current) cote.current.scrollTop = 0; }, [selection]);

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
    setImportEnCours('Nous lisons le texte du PDF…');
    try {
      const { lireTextePdf } = await import('./importCarte.js');
      const { textes, total } = await lireTextePdf(file);
      const pageIds = textes.map((t, i) => (pages[i] && memeForme(t, pages[i]) ? pages[i].id : null));
      const formeDifferente = textes.map((t, i) => (pages[i] && !pageIds[i] ? i + 1 : null)).filter(Boolean);
      await analyser(textes, pageIds, textes.map((_, i) => i + 1), {
        formeDifferente, horsCarte: Math.max(0, total - pages.length),
      });
    } catch (e) {
      notify(e?.message || 'Nous n’avons pas pu lire le PDF. Réessayez dans un instant.', 'error');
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
      if (seul) notify('Ce plat a déjà une zone. Elle n’est pas remplacée.', 'info');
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
      if (seul) notify(messageErreur(error, 'La zone n’a pas été enregistrée. Réessayez dans un instant.'), 'error');
      return false;
    }
    return true;
  };

  const ecarter = (p) => {
    setReleve((r) => (r ? { ...r, propositions: r.propositions.filter((x) => x.id !== p.id), ecartes: (r.ecartes || 0) + 1 } : r));
    if (propositionChoisie === p.id) setPropositionChoisie(null);
  };

  // Un nom seulement proche peut être un autre plat, avec d'autres allergènes :
  // il se garde un par un.
  const propositionsSures = propositions.filter((p) => !p.approche);
  const toutAccepter = async () => {
    if (acceptation || !propositionsSures.length) return;
    setAcceptation(true);
    let ecrites = 0;
    try {
      for (const p of propositionsSures) if (await garder(p, { seul: false })) ecrites += 1;
    } finally {
      setAcceptation(false);
    }
    const ratees = propositionsSures.length - ecrites;
    if (!ratees) notify(ecrites > 1 ? `${ecrites} zones ajoutées.` : 'La zone a été ajoutée.', 'success');
    else notify(`${ecrites} zone${ecrites > 1 ? 's' : ''} ajoutée${ecrites > 1 ? 's' : ''}, ${ratees} non enregistrée${ratees > 1 ? 's' : ''}. Réessayez dans un instant.`, 'warning');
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
    if (!imageUrl) throw new Error('Nous n’avons pas pu envoyer l’image. Réessayez dans un instant.');
    return imageUrl;
  };

  const importer = async (fichiers, { remplacer = null } = {}) => {
    if (!fichiers?.length || importEnCours) return;
    setImportEnCours('Lecture du fichier…');
    try {
      const { preparerPages, PAGES_MAX } = await import('./importCarte.js');
      const { pages: prepa, coupees, textes } = await preparerPages(fichiers, (n, t) => setImportEnCours(`Nous préparons la page ${n} sur ${t}…`));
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
        notify('Image remplacée. Les zones sont gardées : vérifiez qu’elles tombent toujours sur les plats.', 'success');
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
        setImportEnCours('Nous lisons les plats de la carte…');
        await analyser(textes, ajoutees.map((p) => p.id), ajoutees.map((_, i) => depart + i + 1));
      }
    } catch (e) {
      notify(e?.message || 'Nous n’avons pas pu importer votre fichier. Réessayez dans un instant.', 'error');
    } finally {
      setImportEnCours('');
    }
  };

  const retirerPage = async () => {
    if (!page) return;
    const n = zonesPage.length;
    const ok = window.confirm(n
      ? (n > 1
        ? `Voulez-vous supprimer la page ${pageIdx + 1} et ses ${n} zones ? Cette action est définitive.`
        : `Supprimer la page ${pageIdx + 1} et sa zone associée (${n}) ? Cette action est définitive.`)
      : `Voulez-vous supprimer la page ${pageIdx + 1} ? Cette action est définitive.`);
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
      notify(messageErreur(error, 'La zone n’a pas été enregistrée. Réessayez dans un instant.'), 'error');
      setZones((l) => (avant ? l.map((x) => (x.id === z.id ? avant : x)) : l.filter((x) => x.id !== z.id)));
    }
  };

  const armer = (platId = null) => {
    setAPoser(platId);
    setTrace(true);
    setSelection(null);
    setPropositionChoisie(null);
    if (platId && seule) feuille.current?.scrollIntoView({ block: 'start', behavior: mouvementReduit() ? 'auto' : 'smooth' });
  };
  const desarmer = () => { setTrace(false); setAPoser(null); };

  // Tracée pour un plat, la zone le porte et la liste reste ouverte : le plat
  // suivant se pose d'un toucher et d'un tracé. Sinon, on choisit son plat.
  const creerZone = (z) => {
    const plat = aPoser ? platsParId.get(aPoser) : null;
    const fiche = plat ? ficheProposee(plat, fiches, carte?.id) : null;
    const nouvelle = {
      id: nouvelId(), page_id: page.id, etablissement_id: etabId, ...z,
      plat_id: plat ? plat.id : null, fiche_salle_id: fiche ? fiche.id : null,
    };
    setZones((l) => [...l, nouvelle]);
    setSelection(plat ? null : nouvelle.id);
    setFenetreZone(!plat && seule);
    desarmer();
    setRecherche('');
    ecrireZone(nouvelle, null);
  };

  const choisirZone = (id) => {
    setSelection(id);
    setRecherche('');
    setChanger(null);
    if (id) setPropositionChoisie(null);
  };
  const ouvrirZone = (z) => {
    const i = pages.findIndex((x) => x.id === z.page_id);
    if (i >= 0 && i !== pageIdx) setPageIdx(i);
    choisirZone(z.id);
    if (seule) setFenetreZone(true);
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
      if (echecs) notify('Nous n’avons pas pu relier une partie des fiches. Vérifiez votre connexion et réessayez.', 'error');
      else if (posees) {
        notify(versions.length > 1
          ? 'Fiches salle reliées dans toutes les langues. La carte en ligne montre leur description et leurs accords.'
          : 'Fiches salle reliées. La carte en ligne montre leur description et leurs accords.', 'success');
      } else notify('Vous n’avez aucune fiche salle à relier.', 'info');
    } finally {
      setPublication(false);
    }
  };

  const choisirPlat = (plat) => {
    if (!zone) return;
    const fiche = ficheProposee(plat, fiches, carte?.id);
    modifierZone({ ...zone, plat_id: plat.id, fiche_salle_id: fiche ? fiche.id : null });
    setRecherche('');
    setChanger(null);
    setFenetreZone(false);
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
      notify(messageErreur(error, 'La zone n’a pas été supprimée. Réessayez dans un instant.'), 'error');
      setZones((l) => [...l, avant]);
    }
  };

  // ─── Publication ───
  const lancerPublication = async () => {
    if (!cg || publication) return;
    const a = adresse.trim().toLowerCase();
    if (!adresseValide(a)) { notify('Utilisez 3 à 40 caractères pour l’adresse. Choisissez des minuscules, des chiffres ou des traits d’union.', 'error'); return; }
    setPublication(true);
    const { data, error } = await publier(cg.id, a);
    if (error) { setPublication(false); notify(messageErreur(error), 'error'); return; }
    setCg(data);
    // La première publication de la carte de référence met aussi en ligne
    // toutes les autres langues, traduites.
    if (publiee || versionFrancaise(versions)?.id !== data.id || !pages.length) {
      setPublication(false);
      notify(publiee ? 'L’adresse a été enregistrée.' : 'Carte publiée. Le QR code est prêt.', 'success');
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
      ? 'Retirer la carte et ses traductions ? Les QR codes imprimés afficheront « Carte indisponible » jusqu’à la prochaine publication.'
      : 'Retirer la carte ? Les QR codes imprimés afficheront « Carte indisponible » jusqu’à la prochaine publication.';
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
      : 'Votre carte a été retirée.', restees ? 'warning' : 'success');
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
    try { await navigator.clipboard.writeText(lienQr); notify('Le lien a été copié.', 'success'); } catch { notify('Nous n’avons pas pu copier le lien.', 'error'); }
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
    const ok = window.confirm('Supprimer définitivement cette version, ses pages, ses zones et son adresse ? Ses QR codes afficheront « Carte indisponible ».');
    if (!ok) return;
    setPublication(true);
    const { error } = await supprimerVersion(cg.id);
    setPublication(false);
    if (error) { notify(messageErreur(error), 'error'); return; }
    notify('Votre version a été supprimée.', 'success');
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
          ? 'Certains textes restent à traduire. La traduction reprendra à la prochaine ouverture.'
          : 'Les nouveaux textes de la carte sont traduits dans les autres langues.', restent ? 'warning' : 'success');
        lireLesTraductions();
      }
      // Les textes ont changé pendant la traduction : un nouveau passage.
      setRelanceTraduction((n) => n + 1);
    }, 1500);
    return () => clearTimeout(minuteur);
  }, [etabId, fichesLues, languesAutres, cleTextes, publication, relanceTraduction]);

  // « Traduire ce qui manque » dans une version, à la main.
  const preparerTraductions = async () => {
    if (traduction || !cg || langueVersion === 'fr' || !(traductions instanceof Map)) return;
    const nomFr = reference && reference.id !== cg.id && cg.nom === reference.nom ? reference.nom : '';
    if (!nomFr && textesPlats.every((x) => traductions.get(x.source))) {
      notify('Vous avez déjà toutes les traductions de cette carte.', 'info');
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
      notify(e?.code ? messageErreur(e, 'Les traductions n’ont pas été enregistrées. Réessayez dans un instant.') : TRADUCTION_REPLI, 'error');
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
      notify(`Ces langues n’ont pas suivi : ${noms(echecs)}. Touchez « Mettre à jour les langues » pour réessayer.`, 'warning');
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
      : 'Les autres langues sont prêtes. Relisez-les avant de publier.', bilan);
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
      if (remplacees && !window.confirm('Copier les zones de la carte française ? Elles remplaceront celles des autres langues.')) return;
      let echecs = 0;
      let sansPage = 0;
      for (const { v, plan } of plans) {
        setSynchro(NOMS_LANGUES[v.langue || 'fr']);
        const { error } = await appliquerPlanCopie(etabId, v.id, plan);
        if (error) echecs += 1;
        sansPage += plan.sansPage || 0;
      }
      if (echecs) notify('Les zones n’ont pas été copiées sur toutes les langues. Réessayez dans un instant.', 'warning');
      else if (sansPage) notify('Zones copiées sur les pages disponibles. Il manque des pages dans l’une des langues.', 'warning');
      else notify('Zones copiées sur les autres langues. Vérifiez sur chaque langue qu’elles tombent bien sur les plats.', 'success');
    } catch (e) {
      notify(messageErreur(e, 'Les zones n’ont pas été copiées. Réessayez dans un instant.'), 'error');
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
    if (error) { notify(messageErreur(error, 'La traduction n’a pas été enregistrée. Réessayez dans un instant.'), 'error'); return; }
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

  const pret = lecture === 'pret';
  const vide = !pages.length;
  const vues = [
    { id: 'zones', label: vide ? 'Pages' : <Compte titre="Zones" n={bilan.zones} /> },
    !vide && { id: 'ligne', label: 'Mise en ligne' },
    !vide && publiee && url && { id: 'tables', label: 'QR des tables' },
    langueVersion !== 'fr' && { id: 'textes', label: 'Traductions' },
  ].filter(Boolean);
  // « QR des tables » demandé avant la mise en ligne mène à la mise en ligne.
  const vueActive = vues.some((v) => v.id === vue) ? vue : (vue === 'tables' && !vide ? 'ligne' : 'zones');
  const changerVue = (id) => { setVue(id); choisirZone(null); desarmer(); };
  const copie = !!cg && langueVersion !== 'fr' && !vide && estCopie(cg.id, pages);

  // ─── Relevé du PDF : propositions et prix à vérifier ───
  const nomPlat = (id) => platsParId.get(id)?.nom || '';
  const prixPlat = (p) => (p?.prixVente > 0 ? <span data-no-translate="">{Number(p.prixVente).toFixed(2)}</span> : null);
  const blocReleve = releve && (
    <section className="groupe">
      <div className="groupe-tete">
        <h2 className="groupe-titre"><Compte titre="Plats repérés dans le PDF" n={releve.trouves} /></h2>
        <Btn ariaLabel="Fermer le relevé" onClick={() => { setReleve(null); setPropositionChoisie(null); }}>Fermer</Btn>
      </div>
      {propositions.length > 0 && (
        <>
          <p className="phrase">Zones proposées en pointillé. Touchez « Garder » pour les enregistrer.</p>
          {propositionsSures.length > 0 && (
            <div className="cg-gestes" style={{ paddingBlock: '0 14px' }}>
              <Btn variant="primary" disabled={acceptation} onClick={toutAccepter}>
                {acceptation ? 'Enregistrement…' : propositionsSures.length < propositions.length ? 'Garder les noms exacts' : 'Tout accepter'}
              </Btn>
            </div>
          )}
          <div className="bandes cg-plats">
            {propositions.map((p) => (
              <Rangee
                key={p.id}
                brut
                titre={nomPlat(p.platId)}
                detail={<>Page <span data-no-translate="">{pages.findIndex((x) => x.id === p.pageId) + 1}</span>{p.approche && <span>, nom proche : vérifiez</span>}</>}
                onClick={() => choisirProposition(p.id)}
                geste={(
                  <span className="cg-releve">
                    <Btn variant="success" disabled={acceptation} onClick={() => garder(p)}>Garder</Btn>
                    <button type="button" className="picto" title="Écarter" aria-label="Écarter" disabled={acceptation} onClick={() => ecarter(p)}>
                      <X size={18} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </span>
                )}
              />
            ))}
          </div>
        </>
      )}
      {!propositions.length && releve.trouves > 0 && !releve.ecartes && (
        <p className="phrase">Tous les plats repérés ont déjà une zone.</p>
      )}
      {!propositions.length && releve.trouves > 0 && releve.ecartes > 0 && (
        <p className="phrase">Toutes les zones proposées ont été gardées ou écartées.</p>
      )}
      {!propositions.length && !releve.trouves && !releve.toutSansTexte && (
        <p className="phrase">Nous n’avons reconnu aucun plat de votre carte dans le texte du PDF.</p>
      )}
      {releve.sansTexte.length > 0 && (
        <p className="phrase">
          {releve.sansTexte.length > 1 ? 'Les pages ' : 'La page '}
          <span data-no-translate="">{numerosEnMots(releve.sansTexte)}</span>
          {releve.sansTexte.length > 1
            ? ' sans texte lisible. Tracez leurs zones à la main.'
            : ' sans texte lisible. Tracez ses zones à la main.'}
        </p>
      )}
      {releve.formeDifferente.length > 0 && (
        <p className="phrase">
          {releve.formeDifferente.length > 1 ? 'Les pages ' : 'La page '}
          <span data-no-translate="">{numerosEnMots(releve.formeDifferente)}</span>
          {releve.formeDifferente.length > 1
            ? ' ont un format différent de votre carte. Jouanet ne peut pas y proposer de zones.'
            : ' du PDF a un format différent de celui de votre carte. Nous n’avons donc pas pu proposer de zones.'}
        </p>
      )}
      {releve.horsCarte > 0 && (
        <p className="phrase">Les pages en trop du PDF servent seulement aux prix.</p>
      )}
      {releve.prix && releve.prixLus > 0 && releve.prix.length === 0 && (
        <p className="phrase">Les prix lus sur la carte sont ceux de l’application.</p>
      )}
      {!releve.prix && (
        <p className="phrase" data-ton="danger" role="alert">Prix non comparés. Relisez le PDF pour réessayer.</p>
      )}
    </section>
  );

  const blocPrix = releve?.prix?.length > 0 && (
    <section className="groupe">
      <div className="groupe-tete"><h2 className="groupe-titre"><Compte titre="Prix à vérifier" n={releve.prix.length} /></h2></div>
      <p className="phrase">Prix imprimé différent du prix de l’application. Corrigez la carte ou le prix du plat.</p>
      <div className="bandes">
        {releve.prix.map((l) => (
          <Rangee
            key={l.platId}
            brut
            titre={l.nom}
            detail={(
              <>
                <span>Imprimé :</span> <span data-no-translate="">{l.imprimes.map(montant).join(', ')}</span>{', '}
                <span>dans l’application :</span> {l.app.length ? <span data-no-translate="">{libellePrixApp(l.app)}</span> : <span>Aucun prix indiqué.</span>}
              </>
            )}
          />
        ))}
      </div>
    </section>
  );

  // ─── La zone choisie ───
  const platZone = zone?.plat_id ? platsParId.get(zone.plat_id) : null;
  const nomZone = platZone ? <span data-no-translate="">{platZone.nom}</span> : (zone?.plat_id ? 'Nous n’avons pas retrouvé ce plat.' : 'Zone sans plat');
  const choisirLePlat = !!zone && (!zone.plat_id || changer === zone.id);
  const corpsZone = zone && (
    <>
      {choisirLePlat && (
        <div>
          <ChampRecherche value={recherche} onChange={setRecherche} placeholder="Chercher un plat" libelle="Chercher un plat" style={{ display: 'flex', maxWidth: 'none' }} />
          <div className="bandes cg-plats">
            {proposes.length === 0 && <p>Nous n’avons trouvé aucun plat qui corresponde à votre recherche.</p>}
            {proposes.map((p) => (
              <Rangee key={p.id} brut titre={p.nom} droite={prixPlat(p)} onClick={() => choisirPlat(p)} aria-pressed={p.id === zone.plat_id} />
            ))}
          </div>
        </div>
      )}
      {zone.plat_id && !choisirLePlat && (
        <label style={st.section}>
          <span style={st.label}>Fiche salle (description et accords)</span>
          <select
            style={st.champ}
            value={zone.fiche_salle_id || ''}
            onChange={(e) => modifierZone({ ...zone, fiche_salle_id: e.target.value || null })}
          >
            <option value="">Aucune</option>
            {zone.fiche_salle_id && !fichesParId.has(zone.fiche_salle_id) && <option value={zone.fiche_salle_id}>Fiche actuelle</option>}
            {fiches.map((f) => <option key={f.id} value={f.id}>{f.statut === 'brouillon' ? `${f.nom} (brouillon, hors carte en ligne)` : f.nom}</option>)}
          </select>
        </label>
      )}
    </>
  );
  const panneauZone = zone && (
    <section className="groupe">
      <div className="groupe-tete">
        <h2 className="groupe-titre">{nomZone}</h2>
        <Btn onClick={() => choisirZone(null)}>Terminé</Btn>
      </div>
      <div className="cg-gestes" style={{ paddingBlock: '0 12px' }}>
        {zone.plat_id && !choisirLePlat && <Btn onClick={() => setChanger(zone.id)}>Changer de plat</Btn>}
        <Btn onClick={dupliquer}>Dupliquer</Btn>
        <Btn variant="danger" onClick={retirerZone}>Supprimer</Btn>
      </div>
      {corpsZone}
    </section>
  );

  // ─── Rien de choisi : ce qui reste à poser ───
  const sansPlat = zones.filter((z) => !z.plat_id);
  const panneauZones = (
    <>
      {copie && (
        <p className="phrase">Pages et zones reprises de la carte française. Modifiez-les sur celle-ci, puis mettez les langues à jour.</p>
      )}
      {sansPlat.length > 0 && (
        <div className="bandeau-alerte" style={{ marginBottom: 20 }}>
          <span>{sansPlat.length > 1 ? <><span data-no-translate="">{sansPlat.length}</span> zones n’ont pas de plat.</> : 'Une zone n’a pas de plat.'}</span>
          <Btn onClick={() => ouvrirZone(sansPlat[0])}>Choisir le plat</Btn>
        </div>
      )}
      {bilan.platsSansZone.length > 0 ? (
        <section className="groupe">
          <div className="groupe-tete"><h2 className="groupe-titre"><Compte titre="Plats sans zone" n={bilan.platsSansZone.length} /></h2></div>
          <p className="phrase">Touchez un plat, puis tracez sa zone sur la page.</p>
          <div className="bandes cg-plats">
            {bilan.platsSansZone.map((p) => (
              <Rangee key={p.id} brut titre={p.nom} droite={prixPlat(p)} onClick={() => (aPoser === p.id ? desarmer() : armer(p.id))} aria-pressed={aPoser === p.id} />
            ))}
          </div>
        </section>
      ) : (platsCarte || []).length > 0 && <p className="phrase">Tous les plats de la carte ont leur zone.</p>}
      {fichesAPoser.maj.length > 0 && (
        <section className="groupe">
          <div className="groupe-tete"><h2 className="groupe-titre">Fiches salle</h2></div>
          <p className="phrase">
            {fichesAPoser.maj.length > 1
              ? `${fichesAPoser.maj.length} plats ont une fiche salle du même nom. Reliez-les pour afficher descriptions et accords en ligne.`
              : 'Un plat a une fiche salle du même nom. Reliez-les pour afficher la description et les accords en ligne.'}
            {' '}La carte en ligne montre la description et les accords de la fiche.
          </p>
          <div className="cg-gestes" style={{ paddingTop: 0 }}><Btn disabled={publication} onClick={relierFiches}>Relier les fiches salle</Btn></div>
        </section>
      )}
      {fichesAPoser.sansFiche.length > 0 && (
        <Precisions titre={<>Plats sans fiche salle <span data-no-translate="">{fichesAPoser.sansFiche.length}</span></>}>
          <p data-no-translate="">{fichesAPoser.sansFiche.join(', ')}</p>
        </Precisions>
      )}
      <Precisions titre="Tracer une zone" open={!bilan.zones}>
        <p>Touchez « Tracer une zone » et glissez sur la page. Touchez la zone pour lui associer un plat, la déplacer ou l’agrandir.</p>
      </Precisions>
    </>
  );

  // Ce que l'on trace, dit à côté des onglets, ou dans la barre du bas quand il
  // n'y a qu'une colonne.
  const enTrace = trace && (
    <>
      <span>
        {aPoser && nomPlat(aPoser)
          ? <>Tracez la zone : <span data-no-translate="" style={{ fontWeight: 'var(--g3)' }}>{nomPlat(aPoser)}</span></>
          : 'Tracez la zone sur la page.'}
      </span>
      <Btn onClick={desarmer}>Annuler</Btn>
    </>
  );
  const boutonTracer = <Btn variant={propositions.length ? 'ghost' : 'primary'} onClick={() => armer()}>Tracer une zone</Btn>;

  const vueZones = vide ? (
    <section className="bandeau cg-bloc">
      <h2 className="groupe-titre">{langueVersion === 'fr' ? 'Importer la vraie carte' : 'Importer la carte dans cette langue'}</h2>
      <p className="phrase">
        Ajoutez votre carte en PDF ou une image par page (PNG ou JPG). Tracez une zone par plat.
      </p>
      <div className="cg-gestes">
        <Btn variant="primary" disabled={!!importEnCours} onClick={() => fichierAjout.current?.click()}>
          {importEnCours ? 'Import en cours…' : 'Choisir le fichier'}
        </Btn>
      </div>
      {importEnCours && <p className="phrase" aria-live="polite">{importEnCours}</p>}
    </section>
  ) : (
    <div className="cg-corps">
      <div className="cg-page" ref={feuille}>
        {pages.length > 1 && (
          <div className="cg-pages">
            <SegmentedTabs
              size="sm"
              titre="Pages de la carte"
              tabs={pages.map((p, i) => ({ id: p.id, label: <>Page <span data-no-translate="">{i + 1}</span></> }))}
              active={page?.id}
              onChange={(id) => { setPageIdx(pages.findIndex((p) => p.id === id)); choisirZone(null); }}
            />
          </div>
        )}
        {page && (
          <PageEditable
            page={page}
            zones={zonesPage}
            platsParId={platsParId}
            selection={selection}
            trace={trace}
            onChoisir={choisirZone}
            onCreer={creerZone}
            onModifier={modifierZone}
            propositions={propositionsPage}
            propositionChoisie={propositionChoisie}
            onChoisirProposition={choisirProposition}
          />
        )}
        {importEnCours && <p className="phrase" aria-live="polite">{importEnCours}</p>}
        <div className="cg-gestes">
          <Btn disabled={!!importEnCours} onClick={() => fichierAjout.current?.click()}>Ajouter des pages</Btn>
          <Btn disabled={!!importEnCours || !page} onClick={() => fichierRemplacement.current?.click()}>Remplacer l'image</Btn>
          <Btn disabled={!!importEnCours} onClick={lancerRelecture}>Relire le PDF</Btn>
          <Btn variant="danger" disabled={!!importEnCours || !page} onClick={retirerPage}>Supprimer la page</Btn>
        </div>
      </div>
      <div className="cg-cote">
        <div ref={cote}>
          {!seule && zone ? panneauZone : (
            <>
              {blocReleve}
              {blocPrix}
              {panneauZones}
            </>
          )}
        </div>
      </div>
    </div>
  );

  // ─── Mise en ligne : l'adresse, le QR, les heures, les autres langues ───
  const plages = cg?.plages || [];
  const versLesQr = qrMaison?.espace && peutLierQr && <Btn onClick={() => ouvrirCompte('qr_permanents')}>Ouvrir QR codes et liens</Btn>;
  const vueLigne = (
    <>
      <div className="paire">
        <section className="bandeau cg-bloc" data-reglage-ancre="publication">
          <h2 className="groupe-titre">Adresse de la carte</h2>
          {!publiee && <p className="phrase">Choisissez une adresse, puis publiez la carte.</p>}
          <div className="cg-adresse">
            <span data-no-translate="">{`${ORIGINE_PUBLIQUE.replace(/^https?:\/\//, '')}/carte/`}</span>
            <input
              style={st.champ}
              value={adresse}
              onChange={(e) => setAdresse(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-').slice(0, 40))}
              placeholder="nom-de-la-maison"
              aria-label="Adresse de la carte"
              autoCapitalize="none"
              autoComplete="off"
              data-no-translate=""
            />
          </div>
          {!adresseValide(adresse) && adresse && <p className="phrase" data-ton="danger" role="alert">3 à 40 signes, sans trait d’union au début ni à la fin.</p>}
          {imprime && imprime.adresse === cg?.adresse && adresse !== cg?.adresse && (
            <p className="phrase" data-ton="warning">
              Le QR code imprimé « <span data-no-translate="">{imprime.nom}</span> » utilise cette adresse. Modifiez aussi sa destination dans Réglages › Carte digitale et QR codes.
            </p>
          )}
          {!publiee && imprime && (
            <p className="phrase">Le QR « <span data-no-translate="">{imprime.nom}</span> » imprimé sur vos cartes mènera à cette carte dès sa publication.</p>
          )}
          <div className="cg-gestes">
            {(!publiee || adresse !== cg?.adresse) && (
              <Btn variant="primary" disabled={publication || !adresseValide(adresse)} onClick={lancerPublication}>
                {publiee ? 'Enregistrer l’adresse' : 'Publier la carte'}
              </Btn>
            )}
            {publiee && <Btn variant="danger" disabled={publication} onClick={arreterPublication}>Retirer la carte</Btn>}
          </div>
        </section>

        {publiee && url && (
          <section className="bandeau cg-bloc">
            <h2 className="groupe-titre">QR code</h2>
            <div className="cg-qr">
              <QrLien texte={lienQr} taille={156} label="QR code de la carte" />
              <div>
                {imprime ? (
                  <p className="phrase">
                    <span>{versions.length > 1 ? 'Votre QR code imprimé ouvre la carte' : 'Votre QR code imprimé'}</span> <span data-no-translate="">{imprime.nom}</span> <span>{versions.length > 1 ? 'dans la langue du téléphone du client.' : 'ouvre cette carte.'}</span>
                  </p>
                ) : <p className="phrase">QR valable même après un changement de zones ou de pages.</p>}
                {imprime?.maintenance && (
                  <p className="phrase" data-ton="danger">
                    Vos clients ne voient plus la carte. Désactivez la maintenance du QR code dans Réglages › Carte digitale et QR codes.
                  </p>
                )}
                {qrMaison?.espace && !imprime && (
                  <p className="phrase">Pour relier un QR code imprimé à cette carte, choisissez-la dans « QR codes et liens ».</p>
                )}
                <a href={lienQr} target="_blank" rel="noopener noreferrer" className="lien-geste" data-no-translate="">{lienQr.replace(/^https?:\/\//, '')}</a>
              </div>
            </div>
            <div className="cg-gestes">
              <Btn onClick={() => telechargerQr(lienQr, imprime?.fichier || cg.adresse).catch(() => notify('Nous n’avons pas pu créer le QR code.', 'error'))}>Télécharger le QR code</Btn>
              <Btn onClick={copierLien}>Copier le lien</Btn>
              {versLesQr}
            </div>
          </section>
        )}

        <section className="bandeau cg-bloc">
          <h2 className="groupe-titre">Heures de service</h2>
          <p className="phrase">
            {plages.length
              ? 'À ces heures, le QR code ouvre cette carte. Vos clients peuvent en choisir une autre en haut de la page.'
              : 'Ajoutez des heures pour ouvrir cette carte avec les QR des autres cartes.'}
          </p>
          {plages.map((p, i) => (
            <div key={`${p.de}-${p.a}-${i}`} className="cg-plage" data-plage-carte="">
              <span data-no-translate="">{libellePlage(p)}</span>
              <Btn disabled={publication} onClick={() => ecrirePlages(plages.filter((_, j) => j !== i))}>Retirer</Btn>
            </div>
          ))}
          {plages.length < PLAGES_MAX && (
            <div className="cg-heures">
              <label>
                <span>De</span>
                <input type="time" value={nouvellePlage.de} onChange={(e) => setNouvellePlage((n) => ({ ...n, de: e.target.value }))} style={st.champ} />
              </label>
              <label>
                <span>à</span>
                <input type="time" value={nouvellePlage.a} onChange={(e) => setNouvellePlage((n) => ({ ...n, a: e.target.value }))} style={st.champ} />
              </label>
              <Btn disabled={publication || !cg} onClick={ajouterPlage} ariaLabel="Ajouter ces heures">Ajouter</Btn>
            </div>
          )}
        </section>

        {estReference && (
          <section className="bandeau cg-bloc">
            <h2 className="groupe-titre">Autres langues</h2>
            <p className="phrase">
              {publiee
                ? 'Mettez les autres langues à jour après chaque changement.'
                : 'Publiée aussi en anglais, allemand, italien, espagnol et portugais. Préparez ces langues pour les relire.'}
            </p>
            {versionsEnOrdre(versions).filter((v) => v.id !== cg.id).map((v) => (
              <div key={v.id} className="cg-plage">
                <span data-no-translate="">{NOMS_LANGUES[v.langue || 'fr']}</span>
                <Etat ton={v.statut === 'publiee' ? 'success' : 'neutre'}>{v.statut === 'publiee' ? 'En ligne' : 'Pas encore en ligne'}</Etat>
              </div>
            ))}
            <div className="cg-gestes">
              <Btn disabled={publication} onClick={mettreAJourLangues}>
                {synchro
                  ? <span>Mise à jour : <span data-no-translate="">{synchro}</span>…</span>
                  : (publiee || versions.length > 1 ? 'Mettre à jour les langues' : 'Préparer les langues')}
              </Btn>
              {versions.length > 1 && zones.length > 0 && (
                <Btn disabled={publication} onClick={copierZones}>Copier les zones sur les autres langues</Btn>
              )}
            </div>
          </section>
        )}
      </div>
      {!publiee && versLesQr && <div className="cg-gestes">{versLesQr}</div>}
      {publiee && url && <CodeDuSite adresse={cg.adresse} />}
    </>
  );

  // ─── Traductions d'une autre langue ───
  const nbTraduits = traductions instanceof Map ? textesPlats.filter((x) => traductions.get(x.source)).length : 0;
  const nomATraduire = !!cg && !!reference && reference.id !== cg.id && cg.nom === reference.nom;
  const resteATraduire = traductions instanceof Map && (nbTraduits < textesPlats.length || nomATraduire);
  const vueTextes = (
    <>
      <div className="cg-textes">
        <label style={st.section}>
          <span style={st.label}>Nom de la carte dans cette langue</span>
          <input
            style={st.champ}
            value={nomVersion}
            onChange={(e) => setNomVersion(e.target.value.slice(0, 80))}
            onBlur={enregistrerNomVersion}
            data-no-translate=""
          />
        </label>
        {traductions instanceof Map && textesPlats.length > 0 && (
          <span className="cg-avance">
            <Anneau part={nbTraduits / textesPlats.length} couleur="var(--accent-encre)" piste="var(--selection)" taille={40} />
            <span><span data-no-translate="">{nbTraduits}</span> textes traduits sur <span data-no-translate="">{textesPlats.length}</span></span>
          </span>
        )}
        {resteATraduire && (
          <Btn variant="primary" disabled={traduction || !textesPlats.length} onClick={preparerTraductions}>
            {traduction ? 'Traduction en cours…' : 'Traduire ce qui manque'}
          </Btn>
        )}
      </div>
      {traductions === 'erreur' && (
        <div className="pile-tete">
          <p className="phrase" data-ton="danger" role="alert" style={{ flex: '1 1 260px' }}>Nous n’avons pas pu récupérer les traductions. Vérifiez votre connexion et réessayez.</p>
          <Btn onClick={lireLesTraductions}>Réessayer</Btn>
        </div>
      )}
      {traductions === null && <p className="phrase">Nous récupérons les traductions…</p>}
      {traductions instanceof Map && textesPlats.length > 0 && (
        <div className="bandes">
          {textesPlats.map((x) => (
            <label key={x.source} className="cg-texte">
              <span data-no-translate="" lang="fr">{x.source}</span>
              <input
                value={x.source in brouillons ? brouillons[x.source] : (traductions.get(x.source) || '')}
                lang={langueVersion}
                onChange={(e) => { const v = e.target.value; setBrouillons((b) => ({ ...b, [x.source]: v })); }}
                onBlur={() => corrigerTraduction(x.source)}
                placeholder="Pas encore traduit"
                autoComplete="off"
                aria-label={x.champ === 'nom' ? 'Traduction du nom' : x.champ === 'accord' ? 'Traduction de l’accord' : 'Traduction de la description'}
              />
            </label>
          ))}
        </div>
      )}
      <Precisions titre="Affichage client">
        <p>Noms et descriptions affichés dans cette langue. Sans traduction, le français reste.</p>
      </Precisions>
    </>
  );

  // ─── La langue de la carte : une version par langue ───
  const ajoutables = languesAjoutables(versions);
  const fenetreLangue = choixLangue && cg && (
    <Fenetre
      id="carte-interactive-langue"
      titre="Langue de la carte"
      onClose={() => setChoixLangue(false)}
      pied={langueVersion !== 'fr' && (
        <Btn variant="danger" style={{ marginRight: 'auto' }} disabled={publication} onClick={() => { setChoixLangue(false); supprimerLangue(); }}>
          <span>Supprimer cette version : <span data-no-translate="">{NOMS_LANGUES[langueVersion]}</span></span>
        </Btn>
      )}
    >
      <div className="fenetre-bandes">
        <div className="bandes cg-plats">
          {versionsEnOrdre(versions).map((v) => (
            <Rangee
              key={v.id}
              brut
              titre={NOMS_LANGUES[v.langue || 'fr']}
              detail={<Etat ton={v.statut === 'publiee' ? 'success' : 'neutre'}>{v.statut === 'publiee' ? 'En ligne' : 'Pas encore en ligne'}</Etat>}
              droite={v.id === cg.id ? <Check size={20} strokeWidth={2.25} aria-hidden="true" /> : null}
              disabled={publication}
              aria-current={v.id === cg.id ? 'true' : undefined}
              onClick={() => { setChoixLangue(false); if (v.id !== cg.id) charger(v.id); }}
            />
          ))}
        </div>
      </div>
      {ajoutables.length > 0 && (
        <div>
          <p style={{ ...st.label, margin: '6px 0 2px' }}>Ajouter une langue</p>
          <div className="fenetre-bandes">
            <div className="bandes cg-plats">
              {ajoutables.map((l) => (
                <Rangee key={l} brut titre={NOMS_LANGUES[l]} disabled={publication} onClick={() => { setChoixLangue(false); ajouterLangue(l); }} />
              ))}
            </div>
          </div>
        </div>
      )}
    </Fenetre>
  );

  return (
    <div className="cg" ref={racine}>
      <EcranTache
        titre="Carte interactive"
        etat={(
          <span className="cg-etat">
            <span data-no-translate="">{carte?.nom}</span>
            {pret && cg && <Etat ton={publiee ? 'success' : 'neutre'}>{publiee ? 'En ligne' : 'Pas encore en ligne'}</Etat>}
          </span>
        )}
        onRetour={onRetour}
        actions={pret && cg && (
          <>
            <Btn onClick={() => setChoixLangue(true)} title="Langue de la carte" aria-haspopup="dialog" aria-expanded={choixLangue}>
              <span data-no-translate="">{NOMS_LANGUES[langueVersion]}</span>
              <ChevronDown size={16} strokeWidth={2} aria-hidden="true" />
            </Btn>
            {publiee && url && <a className="lien-geste" href={lienQr} target="_blank" rel="noopener noreferrer">Voir la carte</a>}
          </>
        )}
      />
      {champsFichiers}
      {lecture === 'lecture' && <p className="phrase">Nous chargeons la carte interactive…</p>}
      {lecture === 'erreur' && (
        <div className="pile-tete">
          <p className="phrase" data-ton="danger" role="alert" style={{ flex: '1 1 260px' }}>Nous n’avons pas pu récupérer la carte interactive. Vérifiez votre connexion et réessayez.</p>
          <Btn onClick={() => charger(cgId)}>Réessayer</Btn>
        </div>
      )}
      {pret && (
        <>
          <div className="pile-tete cg-barre">
            {vues.length > 1 && <SegmentedTabs titre="Carte interactive" tabs={vues} active={vueActive} onChange={changerVue} />}
            {vueActive === 'zones' && !vide && !seule && (enTrace ? <span className="cg-trace">{enTrace}</span> : boutonTracer)}
          </div>
          {vueActive === 'zones' && vueZones}
          {vueActive === 'ligne' && vueLigne}
          {vueActive === 'tables' && <QrDesTables etablissement={etablissement} adresse={cg.adresse} peutChangerQr={peutChangerQr} />}
          {vueActive === 'textes' && vueTextes}
          {vueActive === 'zones' && !vide && seule && (
            <div className="barre-bas no-print">
              {enTrace || (zone ? (
                <>
                  <span style={{ fontWeight: 'var(--g3)', overflowWrap: 'anywhere' }}>{nomZone}</span>
                  <Btn onClick={() => choisirZone(null)}>Terminé</Btn>
                  <Btn variant="primary" onClick={() => setFenetreZone(true)}>{zone.plat_id ? 'Modifier' : 'Choisir le plat'}</Btn>
                </>
              ) : <><span />{boutonTracer}</>)}
            </div>
          )}
        </>
      )}
      {fenetreLangue}
      {seule && zone && fenetreZone && (
        <Fenetre
          id="carte-interactive-zone"
          titre={nomZone}
          onClose={() => setFenetreZone(false)}
          pied={(
            <>
              <Btn variant="danger" style={{ marginRight: 'auto' }} onClick={() => { setFenetreZone(false); retirerZone(); }}>Supprimer</Btn>
              <Btn onClick={dupliquer}>Dupliquer</Btn>
              {zone.plat_id && !choisirLePlat && <Btn onClick={() => setChanger(zone.id)}>Changer de plat</Btn>}
            </>
          )}
        >
          <div className="cg-fenetre">{corpsZone}</div>
        </Fenetre>
      )}
    </div>
  );
}
