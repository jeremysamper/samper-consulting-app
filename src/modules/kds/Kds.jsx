import React from 'react';
import { createPortal } from 'react-dom';
import { dbService } from '../../services/dbService.js';
import {
  getReglages, listSuitesLignes, listCategories, listBoutons, listCategoriesPlats,
} from '../../services/caisseService.js';
import { useReglageModifie } from '../../services/reglagesSignal.js';
import { notify } from '../../components/toast/index.js';
import { ouvrirCompte } from '../../services/navigationService.js';
import { useReglagesModule } from '../../hooks/useReglagesModule.js';
import BoutonRegler from '../../components/ui/BoutonRegler.jsx';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { useOrdreLectures } from '../../hooks/useOrdreLectures.js';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { readText, writeText } from '../../utils/storage.js';
import { pollKdsOrders } from '../pos/lib/posApi.js';
import { fusionnerReglages, libelleMode } from '../caisse/reglages.js';
import {
  construireBons, rangerBons, lignesALire, estVivant, RANG_TENU,
  POSTE_TOUS, postesEnService, posteParPlat, filtrerParPoste, recapitulatif,
} from './bons.js';
import {
  s, bonStyle, enteteStyle, chronoStyle, sectionStyle, platStyle, marqueStyle, qteStyle, nomStyle,
} from './Kds.styles.js';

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
// Pensé pour le rush : actions optimistes (aucune attente réseau), une seule
// confirmation, quand on termine un bon dont des suites sont encore tenues.
// L'écran reste allumé (wake lock) tant que le KDS est ouvert.
//
// Écriture uniquement via RPC (kds_bump_item / kds_set_suite / kds_complete_order).
const POLL_MS = 15000;
// Filet de relecture : le temps réel peut se taire (veille, réseau du passe).
const RELECTURE_MS = 30000;
const RELECTURE_ECHEC_MS = 5000;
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
  const telephone = useIsMobile(600);

  const lectures = useOrdreLectures();
  const ecritures = React.useRef(0);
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
    const essai = lectures.lancer(etabId);
    try {
      const rows = (await legacySB.db.listKdsOrders(etabId, { strict: true })) || [];
      const ids = lignesALire(rows);
      const lues = ids.length ? (await listSuitesLignes(ids)).data : null;
      if (ecritures.current > 0 || !essai.appliquer()) return;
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
  }, [legacySB, etabId, lectures]);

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
    if (rail && debutFin) rail.scrollTo({ left: Math.max(0, debutFin.offsetLeft - 12), behavior: 'smooth' });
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
    try {
      await fn();
    } catch (err) {
      console.error('[KDS rpc]', err);
      notify(`${message} : ${err?.message || 'erreur'}`, 'error');
      setOrders((prev) => prev.map((o) => avant.get(o.id) || o));
    } finally {
      ecritures.current -= 1;
      if (ecritures.current === 0) reload();
    }
  };

  const terminerBon = (bon, { confirmer = true } = {}) => {
    const restants = bon.nbAFaire + bon.nbTenus;
    if (confirmer && restants > 0
      && !window.confirm(`${restants} plat(s) pas encore parti(s) - terminer le bon quand même ?`)) return;
    const vivants = bon.vivants;
    if (vivants.length === 0) return;
    patchOrders(new Set(vivants.map((o) => o.id)), { completedAt: new Date().toISOString() });
    ecrire(async () => {
      for (const o of vivants) await legacySB.db.kdsCompleteOrder(o.id, true);
    }, 'Clôture non enregistrée', bon);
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
    ecrire(() => legacySB.db.kdsBumpItem(plat.id, fait), 'Plat non enregistré', bon);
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
    }, 'Validation non enregistrée', bon);
  };

  const holdItem = (bon, plat) => {
    patchItems(new Set([plat.id]), { aSuivre: true });
    ecrire(() => legacySB.db.kdsSetSuite(plat.id, true), 'Mise à suivre non enregistrée', bon);
  };

  // La cuisine lance elle-même des plats tenus, sans attendre la réclamation.
  const lancer = (bon, plats) => {
    const tenus = plats.filter((p) => p.etat === 'tenu');
    if (tenus.length === 0) return;
    patchItems(new Set(tenus.map((p) => p.id)), { aSuivre: false });
    ecrire(async () => {
      for (const p of tenus) await legacySB.db.kdsSetSuite(p.id, false);
    }, 'Relance non enregistrée', bon);
  };

  const rouvrirBon = (bon) => {
    const fermes = bon.orders.filter((o) => o.status === 'open' && o.completedAt);
    if (fermes.length === 0) return;
    patchOrders(new Set(fermes.map((o) => o.id)), { completedAt: null });
    ecrire(async () => {
      for (const o of fermes) await legacySB.db.kdsCompleteOrder(o.id, false);
    }, 'Réouverture non enregistrée', bon);
  };

  // La caisse Lightspeed se relie dans Réglages, rubrique Connexions,
  // ouverte au consultant et au patron comme CONNECT_ROLES.
  const ouvrirConnexions = () => ouvrirCompte('connexions');

  // ── Onboarding : caisse pas encore connectée ──
  const renderOnboarding = (reconnect) => (
    <div style={s.onboard}>
      <h3 style={s.onboardTitle}>{reconnect ? 'Reconnexion Lightspeed requise' : 'Connecter la caisse Lightspeed'}</h3>
      <p style={s.onboardSub}>
        {reconnect
          ? 'Le KDS a besoin d’un nouveau droit (commandes en cours). Une reconnexion de 30 secondes suffit.'
          : 'Le KDS affiche les commandes en direct de la caisse. Connexion en 4 étapes, une seule fois.'}
      </p>
      <div style={s.onboardSteps}>
        <div style={s.onboardStep}>
          <span style={s.onboardNum}>1</span>
          <div>
            <div style={s.onboardText}>Ouvrir <strong>Connexions</strong> dans les Réglages</div>
            <div style={s.onboardHint}>{canConnect ? 'Bouton ci-dessous : la caisse Lightspeed se relie dans la rubrique Connexions.' : 'Réservé au patron ou au consultant : demandez-leur de faire ces étapes.'}</div>
          </div>
        </div>
        <div style={s.onboardStep}>
          <span style={s.onboardNum}>2</span>
          <div>
            <div style={s.onboardText}>Cliquer « {reconnect ? 'Reconnecter' : 'Relier'} » sur la carte Lightspeed et valider l’accès</div>
            <div style={s.onboardHint}>
              {canConnect
                ? 'Une fenêtre Lightspeed s’ouvre : accepter les droits ventes + commandes.'
                : 'Réservé au patron ou au consultant - demandez-leur de valider cette étape.'}
            </div>
          </div>
        </div>
        <div style={s.onboardStep}>
          <span style={s.onboardNum}>3</span>
          <div>
            <div style={s.onboardText}>Choisir le restaurant si le compte en a plusieurs</div>
            <div style={s.onboardHint}>Sélecteur affiché automatiquement après l’autorisation.</div>
          </div>
        </div>
        <div style={s.onboardStep}>
          <span style={s.onboardNum}>4</span>
          <div>
            <div style={s.onboardText}>Revenir ici - détection automatique</div>
            <div style={s.onboardHint}>Le KDS vérifie la connexion toutes les 15 secondes, rien d’autre à faire.</div>
          </div>
        </div>
      </div>
      {canConnect && <button style={s.onboardCta} onClick={ouvrirConnexions}>Ouvrir les connexions</button>}
      {conn.error ? <div style={s.onboardNote}>Détail technique : {conn.error}</div> : null}
    </div>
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
  const renderLibelle = (plat, genre) => (
    <span style={s.texte}>
      <span style={s.ligneNom}>
        {plat.qty != null && <span style={qteStyle(genre)} data-no-translate>{plat.qty}×</span>}
        <span style={nomStyle(genre)}>{plat.nom}</span>
      </span>
      {plat.modifiers.map((m, k) => (
        <span key={k} style={s.mods}>{m.quantity > 1 ? `${m.quantity}× ${m.name}` : m.name}</span>
      ))}
    </span>
  );

  const renderPlat = (bon, section, plat, grand) => {
    if (plat.etat === 'annule') {
      return (
        <div key={plat.id} style={s.voidRow}>
          <span style={s.voidText}>
            {plat.qty != null && <span data-no-translate>{plat.qty}× </span>}
            <span>{plat.nom}</span>
          </span>
          <span style={s.voidTag}>annulé</span>
        </div>
      );
    }
    if (plat.etat === 'tenu') {
      // Sur un bon de la caisse, la suite se lance d'un bloc (bouton de la
      // section). Ailleurs, plat par plat, comme la cuisine les a tenus.
      // Lancer une suite vaut pour toute la table : dans « Tous » seulement.
      const unParUn = enTous && (!bon.caisse || section.etat !== 'attente');
      return (
        <div key={plat.id} style={s.tenuRow} data-cadre="">
          {renderLibelle(plat, 'tenu')}
          {unParUn && <button style={s.relanceBtn} onClick={() => lancer(bon, [plat])}>Relancer</button>}
        </div>
      );
    }
    const fait = plat.etat === 'fait';
    const modifiable = bon.vivants.some((o) => o.id === plat.orderId) && !bon.sortant;
    let genre = 'faire';
    if (fait) genre = grand ? 'fait' : 'parti';
    return (
      <div key={plat.id} style={platStyle(fait, grand)}>
        <button style={s.mainBtn} disabled={!modifiable} onClick={() => toggleBump(bon, plat)}>
          <span style={marqueStyle(fait, grand)} aria-hidden="true">{fait ? '✓' : ''}</span>
          {renderLibelle(plat, genre)}
        </button>
        {/* Tenir un plat à la main : pour un bon sans suites (Lightspeed). Sur
            un bon de la caisse, c'est la salle qui range les suites : un plat
            tenu ici ne pourrait plus être réclamé depuis la caisse. */}
        {!fait && !bon.caisse && (
          <button style={s.tenirBtn} onClick={() => holdItem(bon, plat)}>À suivre</button>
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
      <div key={section.rang} style={sectionStyle(section.etat)} data-kds-suite={section.suite ?? ''} data-kds-etat={section.etat}>
        {nom && (
          <div style={s.sectionTete}>
            <span style={s.sectionNom(section.etat)}>{nom}</span>
            <span style={s.sectionEtat(section.etat)}>{etat}</span>
            {section.etat === 'attente' && enTous && (
              <button style={s.lancerBtn} onClick={() => lancer(bon, section.plats)}>Lancer</button>
            )}
          </div>
        )}
        {section.plats.map((plat) => renderPlat(bon, section, plat, grand))}
      </div>
    );
  };

  const renderTable = (bon, style) => {
    const no = bon.tableNo ? String(bon.tableNo) : '';
    if (!no) return <span style={style}>Sans table</span>;
    // Un numéro seul se lit « Table 12 » ; un nom de table (« Terrasse 3 »,
    // « Direct ») se suffit.
    if (/^\d+$/.test(no)) return <span style={style}><span>Table</span> <span data-no-translate>{no}</span></span>;
    return <span style={style} data-no-translate>{no}</span>;
  };

  const renderBon = (bon, enFile) => {
    const niveau = enFile && !bon.sortant ? niveauAge(bon.depuis, seuilsAge) : 'calme';
    const aFaire = bon.sections.filter((x) => x.etat === 'faire');
    const cible = aFaire.length === 1 ? nomSection(aFaire[0]) : '';
    return (
      // data-cadre : le bon garde son cadre (la règle « Plus de carrés » d'app.css
      // l'aplatirait). Au passe, le cadre est ce qui sépare une table de l'autre.
      <div key={bon.cle} style={bonStyle(niveau, enFile)} data-cadre="" data-kds-zone={enFile ? 'file' : 'fin'} data-kds-bon={bon.sortant ? 'sortant' : bon.etat}>
        <div style={enteteStyle(niveau)}>
          {renderTable(bon, s.table)}
          {bon.couverts != null && <span style={s.couv}><span data-no-translate>{bon.couverts}</span> <span>couv.</span></span>}
          {enFile && !bon.sortant && bon.reclame && <span style={s.reclame}>Réclamé</span>}
          <span style={s.enteteDroite}>
            {enFile && !bon.sortant && <span style={chronoStyle(niveau)} data-no-translate>{elapsedLabel(bon.depuis)}</span>}
            {bon.sortant && <span style={s.etatValide}>Validé</span>}
            {!enFile && <span style={s.etatBon}>{bon.etat === 'attente' ? 'en attente' : 'tout est parti'}</span>}
          </span>
        </div>

        {bon.sections.map((section) => renderSection(bon, section))}

        <div style={s.pied}>
          {enFile && !bon.sortant && (
            <button style={s.validerBtn} onClick={() => validerBon(bon)}>
              <span>Valider</span>
              {cible && <span>{cible}</span>}
            </button>
          )}
          {bon.sortant && <div style={s.valideInfo}>Validé</div>}
          {!enFile && bon.etat === 'attente' && (
            <>
              <div style={s.piedTexte}>La suite arrive à la réclamation</div>
              {enTous && <button style={s.terminerDiscret} onClick={() => terminerBon(bon)}>Terminer le bon</button>}
            </>
          )}
          {/* Terminer vaut pour toute la table : vu d'un poste, le bon dit
              seulement que le poste a tout envoyé. */}
          {!enFile && bon.etat === 'pret' && (enTous
            ? <button style={s.terminerBtn} onClick={() => terminerBon(bon)}>Terminer le bon</button>
            : <div style={s.piedTexte}>Tout est parti pour ce poste</div>)}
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
      <div style={s.recapCol} data-cadre="" data-kds-recap={genre}>
        <div style={s.recapTete}>
          <span style={s.recapTitre(genre)}>{titre}</span>
          <span style={s.recapTotal(genre)} data-no-translate>{total}</span>
        </div>
        {/* Deux lignes de plats qui défilent en largeur (une au téléphone) :
            le récap ne prend jamais la hauteur des bons. */}
        {liste.length === 0
          ? <div style={s.recapVide}>{genre === 'direct' ? 'Rien à faire' : 'Rien en attente'}</div>
          : (
            <div style={s.recapListe(telephone)}>
              {liste.map((x) => (
                <span key={x.nom} style={s.recapPlat}>
                  <span style={s.recapQte} data-no-translate>{x.qte}</span>
                  <span style={s.recapNom}>{x.nom}</span>
                </span>
              ))}
            </div>
          )}
      </div>
    );
  };

  const renderTerminees = () => (terminees.length === 0 ? (
    <div style={s.empty}>
      Aucun bon terminé pour l’instant.
      <div style={s.emptySub}>Les derniers bons terminés restent ici, pour revue.</div>
    </div>
  ) : (
    <div style={s.doneGrid} onPointerDown={noterGeste} data-kds-terminees="">
      {terminees.map((bon) => (
        <div key={bon.cle} style={s.doneCard} data-cadre="">
          <div style={s.doneCardHead}>
            {renderTable(bon, s.doneTable)}
            <span style={s.doneQuand}>
              {bon.fermeEnCaisse
                ? 'fermée en caisse'
                : <span><span>terminée</span> <span data-no-translate>{timeLabel(bon.termineLe)}</span></span>}
            </span>
          </div>
          {bon.sections.flatMap((x) => x.plats).map((plat) => (
            <div key={plat.id} style={{ ...s.doneLine, ...(plat.active ? {} : { textDecoration: 'line-through' }) }}>
              {plat.qty != null && <span data-no-translate>{plat.qty}× </span>}
              <span>{plat.nom}</span>
            </div>
          ))}
          {bon.orders.some((o) => o.status === 'open' && o.completedAt) && (
            <button style={s.reopenBtn} onClick={() => rouvrirBon(bon)}>Rouvrir au passe</button>
          )}
        </div>
      ))}
    </div>
  ));

  const contenu = (
    <div
      style={immersif ? s.plein : s.root}
      data-kds-source={lightspeed === null ? 'inconnue' : (avecLightspeed ? 'lightspeed' : 'caisse')}
      data-kds-plein={immersif ? 'oui' : 'non'}
      data-kds-onglet={onglet}
    >
      <div style={s.header}>
        <h2 style={s.title}>KDS Cuisine</h2>
        {enCours && (
          <>
            <button style={s.puce(true)} onClick={allerAuDebut}>
              <span style={s.puceNum} data-no-translate>{nbAFaire}</span>
              <span>à faire</span>
            </button>
            {aDroite > 0 && (
              <button style={s.puce(true)} onClick={avancer}>
                <span style={s.puceNum} data-no-translate>+{aDroite}</span>
                <span>à droite</span>
              </button>
            )}
            {fin.length > 0 && (
              <button style={s.puce(false)} onClick={allerALaFin}>
                <span style={s.puceNum} data-no-translate>{fin.length}</span>
                <span>en attente</span>
              </button>
            )}
          </>
        )}
        <div style={s.headerDroite}>
          {avecLightspeed && (
            <div style={s.syncWrap}>
              <span style={s.syncDot(conn.state === 'ok')} />
              {conn.state === 'ok' && conn.lastOkAt
                ? <span data-no-translate>sync {timeLabel(conn.lastOkAt)}</span>
                : <span>hors synchro</span>}
            </div>
          )}
          <span style={s.horloge} data-no-translate>{timeLabel(Date.now())}</span>
          <BoutonRegler section="kds" user={user} etablissement={etablissement} />
          <button style={s.pleinBtn} onClick={() => basculerPlein(!plein)}>
            {plein ? 'Quitter le plein écran' : 'Plein écran'}
          </button>
        </div>
      </div>

      {/* Ce que l'écran montre : les bons en cours ou terminés, puis le
          poste. Chaque poste ne voit que ses plats, le nombre dit ses bons à
          faire. Un plat sans poste ne se voit que dans « Tous ». */}
      <div style={s.vues(telephone)}>
        <div style={s.onglets} role="tablist" aria-label="Bons du passe">
          <button role="tab" aria-selected={enCours} style={s.onglet(enCours)} onClick={() => choisirOnglet('cours')}>
            <span>En cours</span>
            <span style={s.ongletNum} data-no-translate>{auPasse}</span>
          </button>
          <button role="tab" aria-selected={!enCours} style={s.onglet(!enCours)} onClick={() => choisirOnglet('terminees')}>
            <span>Terminés</span>
            <span style={s.ongletNum} data-no-translate>{terminees.length}</span>
          </button>
        </div>
        {ongletsPoste.length > 0 && (
          <div style={s.postes(telephone)} role="tablist" aria-label="Postes" data-kds-postes="">
            {ongletsPoste.map((p) => {
              const actif = p.id === posteVu;
              return (
                <button key={p.id} role="tab" aria-selected={actif} style={s.poste(actif)} onClick={() => choisirPoste(p.id)} data-kds-poste={p.id}>
                  <span>{p.label}</span>
                  <span style={s.posteNum} data-no-translate>{aFaireAuPoste(p.id)}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {lecture === 'echec' && (
        <div style={s.banner}>
          Connexion perdue - l’écran garde les derniers bons reçus et réessaie tout seul.
          <button style={s.bannerBtn} onClick={reload}>Réessayer</button>
        </div>
      )}
      {avecLightspeed && conn.state === 'error' && (
        <div style={s.banner}>
          Synchronisation Lightspeed en erreur - l’écran continue sur les dernières données.
          <span style={{ fontSize: 13, opacity: 0.8 }}>{conn.error}</span>
        </div>
      )}
      {avecLightspeed && (conn.state === 'not_connected' || conn.state === 'needs_reconnect') && auPasse > 0 && (
        <div style={s.banner}>
          {conn.state === 'needs_reconnect' ? 'Reconnexion Lightspeed requise (droit commandes).' : 'Caisse Lightspeed non connectée.'}
          {canConnect && <button style={s.bannerBtn} onClick={ouvrirConnexions}>Ouvrir les connexions</button>}
        </div>
      )}

      {loading ? (
        <div style={s.empty}>Chargement du passe…</div>
      ) : showOnboarding ? (
        renderOnboarding(conn.state === 'needs_reconnect')
      ) : !enCours ? (
        renderTerminees()
      ) : auPasse === 0 ? (
        auPasseTous > 0 ? (
          <div style={s.empty}>
            Rien pour ce poste.
            <div style={s.emptySub}>Les autres postes ont encore des bons.</div>
          </div>
        ) : (
          <div style={s.empty}>
            Aucune commande en cours.
            <div style={s.emptySub}>Les bons apparaissent automatiquement dès l’envoi en caisse.</div>
          </div>
        )
      ) : (
        <>
          {(recap.direct.length > 0 || recap.aSuivre.length > 0) && (
            <div style={s.recap} data-kds-recap-bandeau="">
              {renderRecapColonne('En direct', recap.direct, 'direct')}
              {renderRecapColonne('À suivre', recap.aSuivre, 'suivre')}
            </div>
          )}
          <div ref={railRef} style={s.rail} onScroll={surDefilement} onPointerDown={noterGeste} data-kds-rail="">
            {file.length === 0 && <div style={s.rienAFaire}>Rien à faire pour l’instant</div>}
            {file.map((bon) => renderBon(bon, true))}
            {fin.length > 0 && (
              <div style={s.separateur} data-kds-fin="">
                <span style={s.separateurTexte}>En attente</span>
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
