import React from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronRight, Maximize2, Minimize2, TriangleAlert } from 'lucide-react';
import { dbService } from '../../services/dbService.js';
import {
  getReglages, listSuitesLignes, listSignalementsTickets, listCategories, listBoutons, listCategoriesPlats,
} from '../../services/caisseService.js';
import { useReglageModifie } from '../../services/reglagesSignal.js';
import { notify } from '../../components/toast/index.js';
import { ouvrirCompte } from '../../services/navigationService.js';
import { useReglagesModule } from '../../hooks/useReglagesModule.js';
import BoutonRegler from '../../components/ui/BoutonRegler.jsx';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { Btn, Etat } from '../../components/ui/index.jsx';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { useOrdreLectures } from '../../hooks/useOrdreLectures.js';
import { readText, writeText } from '../../utils/storage.js';
import { pollKdsOrders } from '../pos/lib/posApi.js';
import { fusionnerReglages, libelleMode } from '../caisse/reglages.js';
import {
  construireBons, rangerBons, lignesALire, ticketsALire, idTicketDuBon, estVivant, RANG_TENU,
  POSTE_TOUS, postesEnService, posteParPlat, filtrerParPoste, recapitulatif,
} from './bons.js';
import { phraseBase } from '../../utils/messagesBase.js';
import './kds.css';

// KDS - Passe cuisine, couplé à la caisse de la maison.
//
// Deux sources de bons, par établissement, sans réglage à faire :
//   - la caisse native : ses bons arrivent dans kds_orders par la RPC
//     caisse_envoyer_bon, l'écran les reçoit par Supabase Realtime ;
//   - Lightspeed : seulement si la maison y a une connexion (RPC
//     kds_lightspeed_actif). Ce module invoque alors l'edge function
//     pos-orders-poll toutes les ~15 s tant qu'il est affiché (ingestion
//     getCheck -> kds_orders/kds_order_items).
// Une maison sans Lightspeed ne lance aucun poll et ne voit ni accueil ni
// bandeau Lightspeed. Les deux sources peuvent coexister : leurs bons se
// mêlent par heure d'envoi.
//
// Un vrai bon de cuisine, en plus simple (demande du 2026-11-11) :
//   - un bon par table, avec toutes ses suites dans l'ordre et chacune à
//     part : En direct, À suivre, À suivre 2... (rangement : bons.js) ;
//   - la suite en cours est validée d'un seul toucher. Le bon reste, mais il
//     va tout à la fin du rail et laisse la place aux autres directs ;
//   - il revient de lui-même dans la file quand la salle réclame la suite, et
//     il se retrouve en glissant, ou d'un toucher sur « en attente » ;
//   - gros caractères, lignes hautes (21.11.2026). Le passe s'ouvre dans la
//     coque comme les autres modules ; le plein écran se demande au bouton
//     « Plein écran » et ne vaut que pour la visite en cours (26.11.2026).
// Lot L4 (22.11.2026) :
//   - un bandeau de récap compte chaque plat à sortir sur tous les bons, en
//     deux colonnes, « En direct » (à faire) et « À suivre » (tenu) ;
//   - deux onglets, « En cours » et « Terminés », à la place de la liste
//     repliée en bas. Laissé sur « Terminés », l'écran revient seul sur
//     « En cours » : un nouveau bon ne reste pas caché ;
//   - des onglets de poste (chaud, froid, pâtisserie, bar), quand la maison
//     en a donné à ses catégories de caisse. Un poste ne voit que ses plats ;
//     un plat sans poste ne se voit que dans « Tous ». Les gestes qui valent
//     pour toute la table (lancer une suite, terminer le bon) restent dans
//     « Tous ». Le poste choisi est gardé sur l'appareil.
// Allergies (22.12.2026) : le bon d'une table dont la réservation ou la fiche
// client porte une allergie le dit en bandeau sous son en-tête, à tous les
// postes, les régimes dessous. Relu avec les bons. Une lecture en échec se dit
// aussi sur le bon : le silence se lirait « aucune allergie ».
// Pensé pour le rush : actions optimistes (aucune attente réseau), une seule
// confirmation, quand on termine un bon dont des suites sont encore tenues.
// L'écran reste allumé (wake lock) tant que le KDS est ouvert.
//
// Écriture uniquement via RPC (kds_bump_item / kds_set_suite / kds_complete_order).
const POLL_MS = 15000;
// Filet de relecture : le temps réel peut se taire (veille, réseau du passe).
const RELECTURE_MS = 30000;
const RELECTURE_ECHEC_MS = 5000;
// Un bon neuf attend ses allergies ce temps-là au plus, pour paraître avec
// elles ; au-delà il paraît sans, et dit qu'elles ne sont pas lues.
const ATTENTE_ALLERGIES_MS = 1200;
// Âge d'un bon : alerte et retard, en minutes. Réglables par la maison
// (Réglages > KDS, reglages_modules 'kds') ; sans réglage, 7 et 12.
const AGE_WARN_MIN = 7;
const AGE_LATE_MIN = 12;
// Un bon validé garde sa place ce temps-là : le bon suivant ne glisse pas sous
// le doigt (un double toucher validerait le voisin), et le geste se relit.
const SORTIE_MS = 1500;
// Rail laissé ailleurs qu'au début : il y revient seul. L'écran au repos
// montre toujours les bons les plus anciens, et un nouveau direct ne tombe
// jamais derrière des bons en attente.
const RETOUR_MS = 15000;
// Onglet « Terminés » laissé ouvert : retour sur « En cours » après ce temps
// sans geste.
const RETOUR_TERMINES_MS = 30000;
const CLE_POSTE = 'sc_kds_poste';
const CONNECT_ROLES = ['consultant', 'patron'];

function elapsedLabel(depuis) {
  if (!depuis) return '';
  const sec = Math.max(0, Math.round((Date.now() - depuis) / 1000));
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}
function timeLabel(quand) {
  if (!quand) return '';
  try { return new Date(quand).toLocaleTimeString('fr-CH', { hour: '2-digit', minute: '2-digit' }); }
  catch { return ''; }
}
function niveauAge(depuis, seuils = null) {
  const min = depuis ? (Date.now() - depuis) / 60000 : 0;
  if (min >= (seuils?.retard ?? AGE_LATE_MIN)) return 'retard';
  if (min >= (seuils?.attention ?? AGE_WARN_MIN)) return 'alerte';
  return 'calme';
}

// Son d'un bon nouveau (réglage « son » de la maison) : un bip court, tiré
// par le navigateur. Le premier peut se taire tant que personne n'a touché
// l'écran (règle des navigateurs). Jamais bloquant.
let contexteSon = null;
function reveillerSon() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return false;
  contexteSon = contexteSon || new Ctx();
  if (contexteSon.state === 'suspended') contexteSon.resume().catch(() => {});
  return true;
}
function bip() {
  try {
    if (!reveillerSon()) return;
    const t = contexteSon.currentTime;
    const osc = contexteSon.createOscillator();
    const gain = contexteSon.createGain();
    osc.type = 'sine';
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.3, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    osc.connect(gain).connect(contexteSon.destination);
    osc.start(t);
    osc.stop(t + 0.4);
  } catch { /* son impossible : rien */ }
}

// Le son et l'écran qui ne s'éteint pas ne s'accordent qu'après un geste. L'app
// se recharge la nuit (mise à jour) : le premier toucher du matin les redemande.
// À la souris, le geste compte quand elle appuie ; au doigt, quand il se lève.
const GESTES = ['mousedown', 'touchend'];
function auGeste(faire) {
  const options = { capture: true, passive: true };
  GESTES.forEach((g) => document.addEventListener(g, faire, options));
  return () => GESTES.forEach((g) => document.removeEventListener(g, faire, options));
}

// Plein écran du navigateur, quand il existe et qu'il sert : une app installée
// n'a déjà plus de barre à cacher. Jamais bloquant.
function estInstallee() {
  try {
    return window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;
  } catch { return false; }
}
function entrerPleinNatif() {
  try {
    const el = document.documentElement;
    if (estInstallee() || !el.requestFullscreen || document.fullscreenElement) return;
    const r = el.requestFullscreen();
    if (r && r.catch) r.catch(() => {});
  } catch { /* refusé : le calque de l'app suffit */ }
}
function sortirPleinNatif() {
  try {
    if (!document.fullscreenElement || !document.exitFullscreen) return;
    const r = document.exitFullscreen();
    if (r && r.catch) r.catch(() => {});
  } catch { /* déjà quitté */ }
}

const Kds = ({ user, etablissement, isActive = true }) => {
  const etabId = etablissement?.id || null;
  const { reglages: reglagesKds } = useReglagesModule(etabId, 'kds');
  const seuilsAge = { attention: reglagesKds.attention_minutes, retard: reglagesKds.retard_minutes };
  const legacySB = dbService.getBridge();
  const canConnect = CONNECT_ROLES.includes(user?.role);

  const [orders, setOrders] = React.useState([]);
  // lignes : suite et ordre de saisie des lignes de caisse (id -> { suite, ordre }).
  const [lignes, setLignes] = React.useState(() => new Map());
  // signalements : allergies et régimes des tickets lus (id -> { allergies,
  // regimes }). Un ticket absent de la Map n'a pas été lu.
  const [signalements, setSignalements] = React.useState(() => new Map());
  const [reglages, setReglages] = React.useState(null);
  const [loading, setLoading] = React.useState(true);
  // lecture : 'echec' quand la dernière lecture du passe n'a pas abouti.
  // L'écran garde alors ses derniers bons au lieu de se vider.
  const [lecture, setLecture] = React.useState('ok');
  // conn : état de la liaison Lightspeed déduit des réponses du poll.
  const [conn, setConn] = React.useState({ state: 'unknown', lastOkAt: null, error: null });
  // lightspeed : la maison a-t-elle une connexion Lightspeed ? null tant que
  // la réponse n'est pas connue (aucun poll dans le doute), puis true ou false.
  const [lightspeed, setLightspeed] = React.useState(null);
  // figes : bons qui viennent d'être validés ici (clé -> { jusqua, depuis }).
  const [figes, setFiges] = React.useState(() => new Map());
  const [plein, setPlein] = React.useState(false);
  // aDroite : bons à faire cachés à droite de l'écran (file plus longue que lui).
  const [aDroite, setADroite] = React.useState(0);
  const [, setTick] = React.useState(0); // re-render 1 s pour les chronos
  // onglet : 'cours' (le rail) ou 'terminees'.
  const [onglet, setOnglet] = React.useState('cours');
  const [poste, setPoste] = React.useState(() => readText(CLE_POSTE, POSTE_TOUS) || POSTE_TOUS);
  // cuisine : catégories de caisse de la maison (et leur poste) et
  // rattachement des produits, lus pour ranger les plats par poste.
  const [cuisine, setCuisine] = React.useState({ categories: [], boutons: {} });
  // platsCat : catégorie de carte des plats déjà lus (id -> plats.categorie).
  const [platsCat, setPlatsCat] = React.useState(() => new Map());

  const lectures = useOrdreLectures();
  const lecturesAllergies = useOrdreLectures();
  const ecritures = React.useRef(0);
  // Gestes faits au passe. Une lecture partie avant un geste ne s'applique plus.
  const gestes = React.useRef(0);
  const ticketsLus = React.useRef(new Set()); // tickets dont les allergies sont connues
  const bonsRef = React.useRef([]);
  const minuteries = React.useRef(new Map());
  const railRef = React.useRef(null);
  const dernierGeste = React.useRef(0);
  const ongletRef = React.useRef('cours');
  const platsDemandes = React.useRef(new Set());
  const etabRef = React.useRef(etabId);
  React.useEffect(() => { etabRef.current = etabId; }, [etabId]);

  // ── Lecture des commandes (RLS lecture cuisine) ──
  // Une lecture ne repeint jamais par-dessus une écriture en cours : elle
  // montrerait l'état d'avant le geste. L'écriture relit quand elle a fini.
  const reload = React.useCallback(async () => {
    if (!legacySB || !etabId) { setLoading(false); return; }
    if (ecritures.current > 0) return;
    const gestesAvant = gestes.current;
    const essai = lectures.lancer(etabId);
    try {
      const rows = (await legacySB.db.listKdsOrders(etabId, { strict: true })) || [];
      const ids = lignesALire(rows);
      const tickets = ticketsALire(rows);
      const essaiAllergies = lecturesAllergies.lancer(etabId);
      const allergies = tickets.length
        ? listSignalementsTickets(tickets).then(({ data }) => {
          if (!data || !essaiAllergies.appliquer()) return;
          data.forEach((_, id) => ticketsLus.current.add(id));
          setSignalements((prev) => new Map([...prev, ...data]));
        })
          .catch((err) => console.error('[KDS allergies]', err))
        : null;
      const lues = ids.length ? (await listSuitesLignes(ids)).data : null;
      // Seul un bon dont on ne sait encore rien vaut l'attente.
      if (allergies && tickets.some((id) => !ticketsLus.current.has(id))) await Promise.race([allergies, new Promise((r) => { setTimeout(r, ATTENTE_ALLERGIES_MS); })]);
      if (ecritures.current > 0 || gestes.current !== gestesAvant || !essai.appliquer()) return;
      setOrders(rows);
      // Suites illisibles : on garde celles déjà connues, le rangement se replie.
      if (lues) setLignes(lues);
      setLecture('ok');
    } catch (err) {
      console.error('[KDS listKdsOrders]', err);
      if (essai.signalerEchec()) setLecture('echec');
    } finally {
      setLoading(false);
    }
  }, [legacySB, etabId, lectures, lecturesAllergies]);

  React.useEffect(() => {
    let mounted = true;
    setLoading(true);
    reload();
    let unsub = null;
    if (legacySB) {
      unsub = legacySB.realtime.subscribeReload(['kds_orders', 'kds_order_items'], () => { if (mounted) reload(); });
    }
    return () => { mounted = false; unsub && unsub(); };
  }, [reload, legacySB]);

  // Filet : relecture au retour d'onglet, au retour du réseau, et à intervalle
  // (plus serré tant que la dernière lecture a échoué).
  React.useEffect(() => {
    if (!isActive) return undefined;
    const relire = () => { if (!document.hidden) reload(); };
    const id = setInterval(relire, lecture === 'echec' ? RELECTURE_ECHEC_MS : RELECTURE_MS);
    document.addEventListener('visibilitychange', relire);
    window.addEventListener('online', relire);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', relire);
      window.removeEventListener('online', relire);
    };
  }, [isActive, reload, lecture]);

  // ── Noms des suites : ceux que la maison a réglés en caisse ──
  React.useEffect(() => {
    let vivant = true;
    setReglages(null);
    if (!etabId) return undefined;
    getReglages(etabId).then(({ data }) => { if (vivant && data) setReglages(fusionnerReglages(data)); });
    return () => { vivant = false; };
  }, [etabId]);
  // Les noms des modes changés dans la page des réglages (section 'caisse')
  // s'appliquent au passe gardé monté, sans recharger l'app.
  useReglageModifie('caisse', () => {
    if (!etabId) return;
    getReglages(etabId).then(({ data }) => { if (data) setReglages(fusionnerReglages(data)); });
    lireCuisine();
  });

  // ── Postes : les catégories de caisse de la maison et leur poste ──
  // Sans aucun poste réglé, rien de plus n'est lu et le passe n'a pas
  // d'onglets de poste. Une lecture en échec garde ce qui était connu et
  // réessaie plus tard.
  const lireCuisine = React.useCallback(async () => {
    const etab = etabId;
    if (!etab) return false;
    const { data: categories, error } = await listCategories(etab);
    if (error || !categories || etabRef.current !== etab) return false;
    if (!postesEnService(categories).length) {
      setCuisine({ categories, boutons: {} });
      return true;
    }
    const { data: boutons } = await listBoutons(etab);
    if (etabRef.current !== etab) return false;
    setCuisine({ categories, boutons: boutons || {} });
    return true;
  }, [etabId]);
  React.useEffect(() => {
    setCuisine({ categories: [], boutons: {} });
    setPlatsCat(new Map());
    platsDemandes.current = new Set();
    let stop = false;
    let timer = null;
    const lire = async () => {
      const ok = await lireCuisine();
      if (!ok && !stop) timer = setTimeout(lire, RELECTURE_MS);
    };
    lire();
    return () => { stop = true; if (timer) clearTimeout(timer); };
  }, [lireCuisine]);
  const postesActifs = React.useMemo(() => postesEnService(cuisine.categories), [cuisine.categories]);
  const avecPostes = postesActifs.length > 0;

  // La catégorie de carte des plats au passe, lue une fois par plat.
  React.useEffect(() => {
    if (!avecPostes) return;
    const manquants = [...new Set([...lignes.values()].map((l) => l.platId))]
      .filter((id) => id && !platsDemandes.current.has(id));
    if (!manquants.length) return;
    const etab = etabId;
    manquants.forEach((id) => platsDemandes.current.add(id));
    listCategoriesPlats(manquants).then(({ data }) => {
      if (etabRef.current !== etab) return;
      if (!data) { manquants.forEach((id) => platsDemandes.current.delete(id)); return; }
      setPlatsCat((prev) => {
        const m = new Map(prev);
        manquants.forEach((id) => m.set(id, data.has(id) ? data.get(id) : null));
        return m;
      });
    });
  }, [lignes, avecPostes, etabId]);

  const choisirPoste = (id) => {
    noterGeste();
    setPoste(id);
    writeText(CLE_POSTE, id);
    railRef.current?.scrollTo({ left: 0 });
    // Le compte « à droite » suit le rail du poste choisi dès qu'il est rendu.
    requestAnimationFrame(() => mesurerRail());
  };
  const choisirOnglet = (id) => {
    noterGeste();
    ongletRef.current = id;
    setOnglet(id);
  };

  // ── Source des bons : la maison est-elle reliée à Lightspeed ? ──
  // Un booléen lu en base (aucun jeton). En cas d'échec de lecture, on ne
  // suppose rien : pas de poll, et une nouvelle tentative toutes les 15 s.
  React.useEffect(() => {
    setLightspeed(null);
    setConn({ state: 'unknown', lastOkAt: null, error: null });
    if (!isActive || !etabId || !legacySB) return undefined;
    let stopped = false;
    let timer = null;
    const lire = async () => {
      try {
        const actif = await legacySB.db.kdsLightspeedActif(etabId);
        if (!stopped) setLightspeed(actif);
      } catch (err) {
        console.error('[KDS kdsLightspeedActif]', err);
        if (!stopped) timer = setTimeout(lire, POLL_MS);
      }
    };
    lire();
    return () => { stopped = true; if (timer) clearTimeout(timer); };
  }, [isActive, etabId, legacySB]);

  // ── Poll Lightspeed ~15 s tant que l'écran est affiché et visible, pour
  // une maison reliée à Lightspeed seulement ──
  React.useEffect(() => {
    if (!isActive || !etabId || lightspeed !== true) return undefined;
    let stopped = false;

    const doPoll = async () => {
      if (stopped || document.hidden) return;
      try {
        await pollKdsOrders(etabId);
        if (stopped) return;
        setConn({ state: 'ok', lastOkAt: Date.now(), error: null });
      } catch (err) {
        if (stopped) return;
        const p = err.payload || {};
        const msg = p.error || err.message || '';
        if (p.needs_reconnect) {
          setConn({ state: 'needs_reconnect', lastOkAt: null, error: msg });
        } else if (/Aucune connexion|non active|non configur/i.test(msg)) {
          setConn({ state: 'not_connected', lastOkAt: null, error: msg });
        } else {
          setConn((prev) => ({ state: 'error', lastOkAt: prev.lastOkAt, error: msg }));
        }
      }
    };

    doPoll();
    const id = setInterval(doPoll, POLL_MS);
    // Retour d'onglet / réveil tablette : re-poll immédiat, pas d'attente 15 s.
    const onVisible = () => { if (!document.hidden) doPoll(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isActive, etabId, lightspeed]);

  // ── Wake lock : l'écran du passe ne se met pas en veille pendant le service ──
  React.useEffect(() => {
    if (!isActive || !navigator.wakeLock) return undefined;
    let lock = null;
    let released = false;
    let enCours = false;
    const rendre = () => { try { lock && lock.release(); } catch { /* déjà relâché */ } };
    const acquire = async () => {
      if (enCours || document.hidden || (lock && !lock.released)) return;
      enCours = true;
      try {
        lock = await navigator.wakeLock.request('screen');
        if (released) rendre(); // écran quitté entre-temps
      } catch { /* refusé (batterie, permission) : non bloquant */ }
      enCours = false;
    };
    acquire();
    document.addEventListener('visibilitychange', acquire);
    const finGestes = auGeste(acquire);
    return () => {
      released = true;
      document.removeEventListener('visibilitychange', acquire);
      finGestes();
      rendre();
    };
  }, [isActive]);

  // ── Les bons : un par table, rangés en file, fin et terminées ──
  const postes = React.useMemo(
    () => (avecPostes ? posteParPlat({ categories: cuisine.categories, boutons: cuisine.boutons, plats: platsCat }) : null),
    [avecPostes, cuisine, platsCat],
  );
  const bons = React.useMemo(() => construireBons(orders, lignes, postes), [orders, lignes, postes]);
  // bonsRef garde les bons entiers : un bon se termine seul quand toute la
  // table est partie, pas seulement le poste affiché.
  React.useEffect(() => { bonsRef.current = bons; }, [bons]);
  // Un poste gardé sur l'appareil que la maison n'a plus : « Tous ».
  const posteVu = avecPostes && postesActifs.some((p) => p.id === poste) ? poste : POSTE_TOUS;
  const enTous = posteVu === POSTE_TOUS;
  const maintenant = Date.now();
  const bonsVus = filtrerParPoste(bons, posteVu);
  const { file, fin, terminees } = rangerBons(bonsVus, { figes, maintenant });
  const nbAFaire = file.filter((b) => !b.sortant).length;
  // Un bon nouveau dans la file : un bip, si la maison l'a allumé. Les bons
  // de la première lecture ne sonnent pas.
  const bonsConnus = React.useRef(null);
  const clesFile = file.filter((b) => !b.sortant).map((b) => b.cle).join('|');
  React.useEffect(() => {
    const cles = clesFile ? clesFile.split('|') : [];
    if (bonsConnus.current && reglagesKds.son && isActive && cles.some((c) => !bonsConnus.current.has(c))) bip();
    bonsConnus.current = new Set([...(bonsConnus.current || []), ...cles]);
  }, [clesFile, reglagesKds.son, isActive]);
  React.useEffect(() => {
    if (!reglagesKds.son || !isActive) return undefined;
    return auGeste(() => { try { reveillerSon(); } catch { /* son impossible : rien */ } });
  }, [reglagesKds.son, isActive]);
  const recap = recapitulatif(bonsVus);
  const aFaireAuPoste = (id) => rangerBons(filtrerParPoste(bons, id), { figes, maintenant })
    .file.filter((b) => !b.sortant).length;

  // Bons à faire dont le début est hors de l'écran, à droite. Mesuré sur le
  // rail rendu : c'est lui qui sait ce qui tient.
  const mesurerRail = React.useCallback(() => {
    const rail = railRef.current;
    if (!rail) { setADroite(0); return; }
    const bord = rail.scrollLeft + rail.clientWidth - 48;
    let n = 0;
    rail.querySelectorAll('[data-kds-zone="file"]').forEach((el) => { if (el.offsetLeft > bord) n += 1; });
    setADroite(n);
  }, []);

  // ── Chaque seconde : chronos, horloge, mesure du rail, et retour au début
  // quand il est resté ailleurs sans qu'on y touche ──
  React.useEffect(() => {
    if (!isActive) return undefined;
    const id = setInterval(() => {
      setTick((t) => t + 1);
      mesurerRail();
      if (ongletRef.current === 'terminees' && Date.now() - dernierGeste.current >= RETOUR_TERMINES_MS) {
        ongletRef.current = 'cours';
        setOnglet('cours');
      }
      const rail = railRef.current;
      if (!rail || rail.scrollLeft <= 0) return;
      if (Date.now() - dernierGeste.current < RETOUR_MS) return;
      rail.scrollTo({ left: 0, behavior: 'smooth' });
    }, 1000);
    return () => clearInterval(id);
  }, [isActive, mesurerRail]);

  React.useEffect(() => {
    const enCours = minuteries.current;
    return () => { enCours.forEach((id) => clearTimeout(id)); enCours.clear(); };
  }, []);

  const noterGeste = () => { dernierGeste.current = Date.now(); };
  const surDefilement = () => { noterGeste(); mesurerRail(); };
  const allerAuDebut = () => {
    noterGeste();
    railRef.current?.scrollTo({ left: 0, behavior: 'smooth' });
  };
  const allerALaFin = () => {
    noterGeste();
    const rail = railRef.current;
    const debutFin = rail?.querySelector('[data-kds-fin]');
    // Le premier enfant du rail dit son retrait de gauche.
    if (rail && debutFin) rail.scrollTo({ left: Math.max(0, debutFin.offsetLeft - rail.firstElementChild.offsetLeft), behavior: 'smooth' });
  };
  const avancer = () => {
    noterGeste();
    const rail = railRef.current;
    if (rail) rail.scrollBy({ left: rail.clientWidth * 0.9, behavior: 'smooth' });
  };

  // ── Plein écran : un calque au-dessus de la coque, sur demande seulement.
  // Chaque arrivée sur le module repart dans la coque (le module reste monté
  // quand on part ailleurs) ──
  const immersif = plein && isActive;
  // Chaque arrivée sur le module ouvre aussi sur « En cours ».
  React.useEffect(() => {
    if (!isActive) { sortirPleinNatif(); return; }
    setPlein(false);
    ongletRef.current = 'cours';
    setOnglet('cours');
  }, [isActive]);
  const basculerPlein = (actif) => {
    setPlein(actif);
    if (actif) entrerPleinNatif(); else sortirPleinNatif();
  };
  // Le geste retour quitte le plein écran, pas le module.
  useBackLayer(immersif, () => basculerPlein(false), 'kds-plein-ecran');
  React.useEffect(() => {
    if (!immersif) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      setPlein(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [immersif]);
  React.useEffect(() => () => sortirPleinNatif(), []);

  // ── Actions optimistes : l'UI répond au toucher, la RPC suit. En cas
  // d'échec, on remet ce qui était vrai avant le geste (relire ne suffit pas
  // quand c'est le réseau qui tombe), puis on relit. ──
  const patchItems = (ids, patch) => {
    setOrders((prev) => prev.map((o) => (o.items.some((i) => ids.has(i.id))
      ? { ...o, items: o.items.map((i) => (ids.has(i.id) ? { ...i, ...patch } : i)) }
      : o)));
  };
  const patchOrders = (ids, patch) => {
    setOrders((prev) => prev.map((o) => (ids.has(o.id) ? { ...o, ...patch } : o)));
  };
  const ecrire = async (fn, message, bon) => {
    const avant = new Map(bon.orders.map((o) => [o.id, o]));
    ecritures.current += 1;
    gestes.current += 1;
    try {
      await fn();
    } catch (err) {
      console.error('[KDS rpc]', err);
      notify(`${message} : ${phraseBase(err?.message) || err?.message || 'erreur'}`, 'error');
      setOrders((prev) => prev.map((o) => avant.get(o.id) || o));
    } finally {
      ecritures.current -= 1;
      if (ecritures.current === 0) reload();
    }
  };

  const terminerBon = (bon, { confirmer = true } = {}) => {
    const restants = bon.nbAFaire + bon.nbTenus;
    if (confirmer && restants > 0
      && !window.confirm(restants > 1
        ? `${restants} plats ne sont pas encore partis. Voulez-vous terminer le bon quand même ?`
        : 'Un plat n’est pas encore parti. Voulez-vous terminer le bon quand même ?')) return;
    const vivants = bon.vivants;
    if (vivants.length === 0) return;
    patchOrders(new Set(vivants.map((o) => o.id)), { completedAt: new Date().toISOString() });
    ecrire(async () => {
      for (const o of vivants) await legacySB.db.kdsCompleteOrder(o.id, true);
    }, 'Nous n’avons pas pu enregistrer la clôture.', bon);
  };

  // Garde le bon à sa place le temps du délai. terminer : au bout du délai, un
  // bon où plus rien n'est à faire ni à attendre est terminé de lui-même
  // (tout a été coché à la main) ; un plat décoché entre-temps l'annule.
  const figer = (bon, { terminer = false } = {}) => {
    const { cle } = bon;
    const jusqua = Date.now() + SORTIE_MS;
    setFiges((prev) => new Map(prev).set(cle, { jusqua, depuis: prev.get(cle)?.depuis ?? bon.depuis ?? Date.now() }));
    clearTimeout(minuteries.current.get(cle));
    minuteries.current.set(cle, setTimeout(() => {
      minuteries.current.delete(cle);
      setFiges((prev) => { const m = new Map(prev); m.delete(cle); return m; });
      if (!terminer) return;
      const frais = bonsRef.current.find((b) => b.cle === cle);
      if (frais && frais.etat === 'pret') terminerBon(frais, { confirmer: false });
    }, SORTIE_MS));
  };

  const toggleBump = (bon, plat) => {
    const order = bon.orders.find((o) => o.id === plat.orderId);
    if (!order || !estVivant(order) || (plat.etat !== 'faire' && plat.etat !== 'fait')) return;
    const fait = plat.etat !== 'fait';
    patchItems(new Set([plat.id]), { bumpStatus: fait ? 'bumped' : 'pending', bumpedAt: fait ? new Date().toISOString() : null });
    if (fait) figer(bon, { terminer: true });
    ecrire(() => legacySB.db.kdsBumpItem(plat.id, fait), 'Nous n’avons pas pu enregistrer le plat.', bon);
  };

  // Valider : tout ce qui est à faire sur le bon est parti. S'il reste des
  // suites tenues, le bon va attendre à la fin ; sinon il est terminé. Vu
  // d'un poste, seuls ses plats partent, et le bon n'est terminé que si la
  // table entière n'a plus rien à faire ni à attendre.
  const validerBon = (bon) => {
    const aValider = bon.sections.flatMap((x) => x.plats).filter((p) => p.etat === 'faire');
    if (aValider.length === 0) return;
    const complet = bon.complet || bon;
    const fini = complet.nbTenus === 0 && complet.nbAFaire === aValider.length;
    const quand = new Date().toISOString();
    const vivants = complet.vivants;
    patchItems(new Set(aValider.map((p) => p.id)), { bumpStatus: 'bumped', bumpedAt: quand });
    if (fini) patchOrders(new Set(vivants.map((o) => o.id)), { completedAt: quand });
    figer(bon);
    // L'une après l'autre : chaque plat marqué fait écrit « prêt » sur sa
    // ligne de caisse, et ces écritures se gênent si elles partent ensemble.
    ecrire(async () => {
      for (const p of aValider) await legacySB.db.kdsBumpItem(p.id, true);
      if (fini) for (const o of vivants) await legacySB.db.kdsCompleteOrder(o.id, true);
    }, 'Nous n’avons pas pu enregistrer la validation.', bon);
  };

  const holdItem = (bon, plat) => {
    patchItems(new Set([plat.id]), { aSuivre: true });
    ecrire(() => legacySB.db.kdsSetSuite(plat.id, true), 'Nous n’avons pas pu enregistrer la mise à suivre.', bon);
  };

  // La cuisine lance elle-même des plats tenus, sans attendre la réclamation.
  const lancer = (bon, plats) => {
    const tenus = plats.filter((p) => p.etat === 'tenu');
    if (tenus.length === 0) return;
    patchItems(new Set(tenus.map((p) => p.id)), { aSuivre: false });
    ecrire(async () => {
      for (const p of tenus) await legacySB.db.kdsSetSuite(p.id, false);
    }, 'Nous n’avons pas pu enregistrer la relance.', bon);
  };

  const rouvrirBon = (bon) => {
    const fermes = bon.orders.filter((o) => o.status === 'open' && o.completedAt);
    if (fermes.length === 0) return;
    patchOrders(new Set(fermes.map((o) => o.id)), { completedAt: null });
    ecrire(async () => {
      for (const o of fermes) await legacySB.db.kdsCompleteOrder(o.id, false);
    }, 'Nous n’avons pas pu enregistrer la réouverture.', bon);
  };

  // La caisse Lightspeed se relie dans Réglages, rubrique Connexions,
  // ouverte au consultant et au patron comme CONNECT_ROLES.
  const ouvrirConnexions = () => ouvrirCompte('connexions');

  // ── Accueil : caisse pas encore reliée ──
  const renderOnboarding = (reconnect) => (
    <section className="bandeau">
      <h2 className="groupe-titre">{reconnect ? 'Reliez Lightspeed de nouveau' : 'Reliez la caisse Lightspeed'}</h2>
      <p className="phrase">
        {reconnect
          ? 'Une nouvelle autorisation est nécessaire pour lire les commandes.'
          : 'Vous verrez les commandes ici dès que l’équipe les enverra depuis la caisse.'}
      </p>
      {canConnect ? (
        <>
          <ol className="kds-etapes">
            <li>Ouvrez les connexions dans les Réglages.</li>
            <li>
              {reconnect
                ? 'Sous Lightspeed, touchez « Reconnecter », puis acceptez les droits demandés.'
                : 'Sous Lightspeed, touchez « Relier », puis acceptez les droits demandés.'}
            </li>
            <li>Choisissez votre restaurant si votre compte en gère plusieurs.</li>
            <li>Revenez ici. Les commandes arrivent en quinze secondes.</li>
          </ol>
          <Btn variant="primary" onClick={ouvrirConnexions}>Ouvrir les connexions</Btn>
        </>
      ) : (
        <p className="phrase">Demandez au patron ou au consultant de relier la caisse.</p>
      )}
      {conn.error ? <p className="phrase"><span>Réponse de Lightspeed :</span> <span data-no-translate>{conn.error}</span></p> : null}
    </section>
  );

  // ── Rendu d'un bon ──
  // Le nom d'une suite : celui réglé en caisse (En direct, À suivre, À suivre
  // 2...). Sans suite connue : « À suivre » pour les plats tenus, rien pour
  // les autres (un bon Lightspeed n'a qu'un seul service).
  const nomSection = (section) => {
    if (section.suite != null) return libelleMode(reglages, section.suite);
    return section.rang === RANG_TENU ? 'À suivre' : '';
  };

  // Le nombre, le nom et chaque précision dans leur propre nœud : des chaînes
  // fixes pour la traduction, et les précisions (cuisson, « sans ») une par
  // ligne, dans une couleur à part.
  const renderLibelle = (plat) => (
    <span className="kds-libelle">
      <span className="kds-ligne">
        {plat.qty != null && <span className="kds-qte kds-n" data-no-translate>{plat.qty}×</span>}
        <span className="kds-nom">{plat.nom}</span>
      </span>
      {plat.modifiers.map((m, k) => (
        <span key={k} className="kds-mod">{m.quantity > 1 ? `${m.quantity}× ${m.name}` : m.name}</span>
      ))}
    </span>
  );

  const renderPlat = (bon, section, plat, grand) => {
    if (plat.etat === 'annule') {
      return (
        <div key={plat.id} className="kds-plat" data-annule="">
          <span>
            {plat.qty != null && <span data-no-translate>{plat.qty}× </span>}
            <span>{plat.nom}</span>
          </span>
          <span>annulé</span>
        </div>
      );
    }
    if (plat.etat === 'tenu') {
      // Sur un bon de la caisse, la suite se lance d'un bloc (bouton de la
      // section). Ailleurs, plat par plat, comme la cuisine les a tenus.
      // Lancer une suite vaut pour toute la table : dans « Tous » seulement.
      const unParUn = enTous && (!bon.caisse || section.etat !== 'attente');
      return (
        <div key={plat.id} className="kds-plat" data-tenu="">
          {renderLibelle(plat)}
          {unParUn && <Btn onClick={() => lancer(bon, [plat])}>Relancer</Btn>}
        </div>
      );
    }
    const fait = plat.etat === 'fait';
    const modifiable = bon.vivants.some((o) => o.id === plat.orderId) && !bon.sortant;
    return (
      <div key={plat.id} className="kds-plat" data-fait={fait ? '' : undefined} data-petit={fait && !grand ? '' : undefined}>
        <button type="button" className="kds-plat-geste" disabled={!modifiable} aria-pressed={fait} onClick={() => toggleBump(bon, plat)}>
          <span className="kds-rond" aria-hidden="true">{fait && <Check size={grand ? 20 : 16} strokeWidth={3} />}</span>
          {renderLibelle(plat)}
        </button>
        {/* Tenir un plat à la main : pour un bon sans suites (Lightspeed). Sur
            un bon de la caisse, c'est la salle qui range les suites : un plat
            tenu ici ne pourrait plus être réclamé depuis la caisse. */}
        {!fait && !bon.caisse && (
          <Btn onClick={() => holdItem(bon, plat)}>À suivre</Btn>
        )}
      </div>
    );
  };

  const renderSection = (bon, section) => {
    const nom = nomSection(section);
    // Une suite déjà partie se replie en lignes basses. Pas pendant le délai
    // de sortie : rien ne bouge sous le doigt.
    const grand = section.etat !== 'fait' || bon.sortant || bon.sections.length === 1;
    let etat = 'fait';
    if (section.etat === 'faire') etat = 'à faire';
    else if (section.etat === 'attente') etat = 'en attente';
    return (
      <div key={section.rang} className="kds-suite" data-kds-suite={section.suite ?? ''} data-kds-etat={section.etat}>
        {nom && (
          <div className="kds-suite-tete">
            <span className="kds-suite-nom">{nom}</span>
            <span className="kds-suite-etat">{etat}</span>
            {section.etat === 'attente' && enTous && (
              <Btn onClick={() => lancer(bon, section.plats)} style={{ marginLeft: 'auto' }}>Lancer</Btn>
            )}
          </div>
        )}
        {section.plats.map((plat) => renderPlat(bon, section, plat, grand))}
      </div>
    );
  };

  const renderTable = (bon, classe) => {
    const no = bon.tableNo ? String(bon.tableNo) : '';
    if (!no) return <span className={classe}>Sans table</span>;
    // Un numéro seul se lit « Table 12 » ; un nom de table (« Terrasse 3 »,
    // « Direct ») se suffit.
    if (/^\d+$/.test(no)) return <span className={classe}><span>Table</span> <span data-no-translate>{no}</span></span>;
    return <span className={classe} data-no-translate>{no}</span>;
  };

  // Allergies et régimes de la table. Un bon Lightspeed n'a pas de ticket de
  // caisse : rien à lire, rien à dire.
  const renderSignalements = (bon) => {
    const ticketId = idTicketDuBon(bon.cle);
    if (!ticketId) return null;
    const lu = signalements.get(ticketId);
    if (!lu) {
      return <div className="kds-regimes" role="status" data-kds-allergies="non-lues">Nous n’avons pas pu récupérer les allergies de la table. Demandez à la salle.</div>;
    }
    return (
      <>
        {lu.allergies.length > 0 && (
          <div className="kds-allergies" data-kds-allergies="oui">
            <TriangleAlert size={24} strokeWidth={2.25} aria-hidden="true" />
            <span><span>Allergies :</span> <span data-no-translate>{lu.allergies.join(', ')}</span></span>
          </div>
        )}
        {lu.regimes.length > 0 && (
          <div className="kds-regimes" data-kds-regimes="">
            <span>Régimes :</span> <span data-no-translate>{lu.regimes.join(', ')}</span>
          </div>
        )}
      </>
    );
  };

  const renderBon = (bon, enFile) => {
    const niveau = enFile && !bon.sortant ? niveauAge(bon.depuis, seuilsAge) : 'calme';
    const aFaire = bon.sections.filter((x) => x.etat === 'faire');
    const cible = aFaire.length === 1 ? nomSection(aFaire[0]) : '';
    return (
      <div key={bon.cle} className="kds-bon" data-age={niveau} data-kds-zone={enFile ? 'file' : 'fin'} data-kds-bon={bon.sortant ? 'sortant' : bon.etat}>
        <div className="kds-bon-tete">
          {renderTable(bon, 'kds-table')}
          {enFile && !bon.sortant && <span className="kds-bon-etat kds-chrono kds-n" data-no-translate>{elapsedLabel(bon.depuis)}</span>}
          {!enFile && <span className="kds-bon-etat">{bon.etat === 'attente' ? 'en attente' : 'tout est parti'}</span>}
          {(bon.couverts != null || (enFile && !bon.sortant && bon.reclame)) && (
            <span className="kds-bon-detail">
              {bon.couverts != null && <span><span data-no-translate>{bon.couverts}</span> <span>{bon.couverts > 1 ? 'couverts' : 'couvert'}</span></span>}
              {enFile && !bon.sortant && bon.reclame && <Etat ton="info">Réclamé</Etat>}
            </span>
          )}
        </div>

        {renderSignalements(bon)}

        {bon.sections.map((section) => renderSection(bon, section))}

        <div className="kds-pied">
          {enFile && !bon.sortant && (
            <button type="button" className="kds-valider" onClick={() => validerBon(bon)}>
              <span>Valider</span>
              {cible && <span>{cible}</span>}
            </button>
          )}
          {bon.sortant && <div className="kds-valide"><Check size={24} strokeWidth={2.6} aria-hidden="true" /><span>Validé</span></div>}
          {!enFile && bon.etat === 'attente' && (
            <>
              <p className="kds-pied-texte">La suite part quand la salle la réclame.</p>
              {enTous && <Btn onClick={() => terminerBon(bon)}>Terminer le bon</Btn>}
            </>
          )}
          {/* Terminer vaut pour toute la table : vu d'un poste, le bon dit
              seulement que le poste a tout envoyé. */}
          {!enFile && bon.etat === 'pret' && (enTous
            ? <button type="button" className="kds-valider kds-valider--doux" onClick={() => terminerBon(bon)}>Terminer le bon</button>
            : <p className="kds-pied-texte">Tout est parti pour ce poste.</p>)}
        </div>
      </div>
    );
  };

  // ── États de page ──
  // L'accueil, les bandeaux et le témoin de synchro ne concernent qu'une
  // maison reliée à Lightspeed (dont la liaison peut tomber). Une maison sur
  // la caisse native n'en voit aucun.
  const avecLightspeed = lightspeed === true;
  const auPasse = file.length + fin.length;
  // Bons au passe tous postes confondus : un poste vide n'est pas un passe vide.
  const auPasseTous = enTous ? auPasse : bons.filter((b) => b.etat !== 'termine').length;
  const showOnboarding = avecLightspeed
    && (conn.state === 'not_connected' || conn.state === 'needs_reconnect') && auPasseTous === 0;
  const enCours = onglet === 'cours';
  const ongletsPoste = avecPostes ? [{ id: POSTE_TOUS, label: 'Tous' }, ...postesActifs] : [];

  // Le récap : une colonne par état, le plat le plus nombreux d'abord. Les
  // noms sont ceux des plats (traduits comme sur les bons), les nombres à part.
  const renderRecapColonne = (titre, liste, genre) => {
    const total = liste.reduce((n, x) => n + x.qte, 0);
    return (
      <div className="kds-recap-col" data-kds-recap={genre}>
        <h2 className="kds-recap-titre">
          <span>{titre}</span>
          <span className="kds-n" data-no-translate>{total}</span>
        </h2>
        {/* Deux lignes de plats qui défilent en largeur (une au téléphone) :
            le récap ne prend jamais la hauteur des bons. */}
        {liste.length === 0
          ? <span className="kds-recap-vide">{genre === 'direct' ? 'Vous n’avez rien à faire.' : 'Vous n’avez rien en attente.'}</span>
          : (
            <div className="kds-recap-plats">
              {liste.map((x) => (
                <span key={x.nom} className="kds-recap-plat">
                  <span className="kds-n" data-no-translate>{x.qte}</span>
                  <span>{x.nom}</span>
                </span>
              ))}
            </div>
          )}
      </div>
    );
  };

  const renderTerminees = () => (terminees.length === 0 ? (
    <div className="kds-vide">
      Vous n’avez aucun bon terminé pour l’instant.
      <p>Vous pourrez les revoir et les rouvrir ici.</p>
    </div>
  ) : (
    <div className="grille" onPointerDown={noterGeste} data-kds-terminees="">
      {terminees.map((bon) => (
        <div key={bon.cle} className="kds-termine">
          <div className="kds-termine-tete">
            {renderTable(bon)}
            <span>
              {bon.fermeEnCaisse
                ? 'fermée en caisse'
                : <span><span>terminée</span> <span data-no-translate>{timeLabel(bon.termineLe)}</span></span>}
            </span>
          </div>
          {bon.sections.flatMap((x) => x.plats).map((plat) => (
            <div key={plat.id} data-annule={plat.active ? undefined : ''}>
              {plat.qty != null && <span data-no-translate>{plat.qty}× </span>}
              <span>{plat.nom}</span>
            </div>
          ))}
          {bon.orders.some((o) => o.status === 'open' && o.completedAt) && (
            <Btn onClick={() => rouvrirBon(bon)} style={{ marginLeft: -8 }}>Rouvrir au passe</Btn>
          )}
        </div>
      ))}
    </div>
  ));

  const contenu = (
    <div
      className="kds"
      data-kds-source={lightspeed === null ? 'inconnue' : (avecLightspeed ? 'lightspeed' : 'caisse')}
      data-kds-plein={immersif ? 'oui' : 'non'}
      data-kds-onglet={onglet}
    >
      {/* Une seule barre : les bons en cours ou terminés, les repères du rail,
          puis les outils. */}
      <div className="kds-tete">
        <SegmentedTabs
          deroulant={false}
          titre="Bons du passe"
          active={onglet}
          onChange={choisirOnglet}
          tabs={[
            { id: 'cours', label: <><span>En cours</span> <span className="kds-n" data-no-translate>{auPasse}</span></> },
            { id: 'terminees', label: <><span>Terminés</span> <span className="kds-n" data-no-translate>{terminees.length}</span></> },
          ]}
        />
        {enCours && auPasse > 0 && (
          <div className="kds-reperes">
            <button type="button" className="kds-repere" onClick={allerAuDebut}>
              <span className="kds-n" data-no-translate>{nbAFaire}</span>
              <span>à faire</span>
            </button>
            {aDroite > 0 && (
              <button type="button" className="kds-repere" onClick={avancer}>
                <span className="kds-n" data-no-translate>{aDroite}</span>
                <span>à droite</span>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            )}
            {fin.length > 0 && (
              <button type="button" className="kds-repere" onClick={allerALaFin}>
                <span className="kds-n" data-no-translate>{fin.length}</span>
                <span>en attente</span>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            )}
          </div>
        )}
        <div className="kds-outils">
          {/* Une liaison en panne se dit dans la bande dessous. */}
          {avecLightspeed && conn.state === 'ok' && conn.lastOkAt && (
            <Etat ton="success"><span>Lightspeed à jour,</span> <span data-no-translate>{timeLabel(conn.lastOkAt)}</span></Etat>
          )}
          <span className="kds-horloge kds-n" data-no-translate>{timeLabel(Date.now())}</span>
          <BoutonRegler section="kds" user={user} etablissement={etablissement} />
          <Btn data-tuto="kds-plein" onClick={() => basculerPlein(!plein)} ariaLabel={plein ? 'Quitter le plein écran' : 'Plein écran'}>
            {plein ? <Minimize2 size={18} aria-hidden="true" /> : <Maximize2 size={18} aria-hidden="true" />}
            <span className="kds-mot">{plein ? 'Quitter le plein écran' : 'Plein écran'}</span>
          </Btn>
        </div>
      </div>

      {/* Les postes : chacun ne voit que ses plats, le nombre dit ses bons à
          faire. Un plat sans poste ne se voit que dans « Tous ». */}
      {ongletsPoste.length > 0 && (
        <div className="kds-tete" data-kds-postes="">
          <SegmentedTabs
            titre="Postes"
            active={posteVu}
            onChange={choisirPoste}
            tabs={ongletsPoste.map((p) => ({
              id: p.id,
              label: <><span>{p.label}</span> <span className="kds-n" data-no-translate>{aFaireAuPoste(p.id)}</span></>,
            }))}
          />
        </div>
      )}

      {lecture === 'echec' && (
        <div className="bandeau-alerte" role="status">
          <span>Connexion perdue. Les derniers bons restent affichés, nouvel essai en cours.</span>
          <Btn onClick={reload}>Réessayer</Btn>
        </div>
      )}
      {avecLightspeed && conn.state === 'error' && (
        <div className="bandeau-alerte" role="status">
          <span><span>Lightspeed ne répond pas. Les dernières commandes restent affichées.</span> <span data-no-translate>{conn.error}</span></span>
        </div>
      )}
      {avecLightspeed && (conn.state === 'not_connected' || conn.state === 'needs_reconnect') && auPasse > 0 && (
        <div className="bandeau-alerte" role="status">
          <span>{conn.state === 'needs_reconnect' ? 'Lightspeed demande une nouvelle autorisation pour lire les commandes.' : 'La caisse Lightspeed n’est pas reliée.'}</span>
          {canConnect && <Btn onClick={ouvrirConnexions}>Ouvrir les connexions</Btn>}
        </div>
      )}

      {loading ? (
        <div className="kds-vide">Nous chargeons le passe…</div>
      ) : showOnboarding ? (
        renderOnboarding(conn.state === 'needs_reconnect')
      ) : !enCours ? (
        renderTerminees()
      ) : auPasse === 0 ? (
        auPasseTous > 0 ? (
          <div className="kds-vide">
            Vous n’avez rien à préparer pour ce poste.
            <p>Les autres postes ont encore des bons.</p>
          </div>
        ) : (
          <div className="kds-vide">
            Vous n’avez aucune commande en cours.
            <p>Les bons arrivent ici dès que la salle les envoie.</p>
          </div>
        )
      ) : (
        <>
          {(recap.direct.length > 0 || recap.aSuivre.length > 0) && (
            <section className="bandeau kds-recap" data-kds-recap-bandeau="">
              {renderRecapColonne('En direct', recap.direct, 'direct')}
              {renderRecapColonne('À suivre', recap.aSuivre, 'suivre')}
            </section>
          )}
          <div ref={railRef} className="kds-rail" onScroll={surDefilement} onPointerDown={noterGeste} data-kds-rail="">
            {file.length === 0 && <div className="kds-rien">Vous n’avez rien à faire pour l’instant.</div>}
            {file.map((bon) => renderBon(bon, true))}
            {fin.length > 0 && (
              <div className="kds-fin" data-kds-fin="">
                <span>En attente</span>
              </div>
            )}
            {fin.map((bon) => renderBon(bon, false))}
          </div>
        </>
      )}
    </div>
  );

  return immersif ? createPortal(contenu, document.body) : contenu;
};

export default Kds;
