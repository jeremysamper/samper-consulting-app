import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Settings2, Trash2 } from 'lucide-react';
import { Btn, NavPeriode, SegmentedTabs } from '../../components/ui/index.jsx';
import { useLangueAffichee } from '../../components/ui/PetitMot.jsx';
import { moisEnClair } from '../../i18n/enClair.js';
import { notify } from '../../components/toast/index.js';
import { canManageModule } from '../../data/demoData.js';
import { useGroupes } from '../../hooks/useGroupes.js';
import { useGroupeMenus } from '../../hooks/useGroupeMenus.js';
import { useDemandesGroupes } from '../../hooks/useDemandesGroupes.js';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { useOnlineStatus } from '../../hooks/useOnlineStatus.js';
import {
  enLigneMaintenant, estVue, lireDerniereLecture, marquerVue, noterLecture,
} from '../../services/offline/lecturesHorsLigne.js';
import { getBrowserWindow } from '../../legacy/legacyApi.js';
import { dbService } from '../../services/dbService.js';
import { formatDateCourte, formatJourSemaine, isoDate } from '../../utils/dateHelpers.js';
import { UI_STORAGE_KEYS, readJson, removeStorageKeys } from '../../utils/storage.js';
import { zurichToday } from '../../utils/zurichTime.js';
import AlerteAnticipation from './AlerteAnticipation.jsx';
import { choixEstVide, convives } from './choixMenu.js';
import CalendrierMois from './CalendrierMois.jsx';
import GroupeFiche from './GroupeFiche.jsx';
import ReperesGroupes from './ReperesGroupes.jsx';
import SyntheseGroupes from './SyntheseGroupes.jsx';
import { periodeParDefaut } from './calculSynthese.js';
import { reperesGroupes } from './accueilGroupes.js';
import MenusGroupe from './MenusGroupe.jsx';
import { dateComplete } from './pdfGroupe.js';
import {
  NUMERO_COMPLEMENTS, groupesAAnticiper, metaStatut, statutsActifs, typeMenu,
} from './typesGroupe.js';
import NomGroupe from './NomGroupe.jsx';
import { lieuxConnus, menuEcrit } from './deroule.js';
import { useReglagesGroupes } from './useReglagesGroupes.js';
import { useLargeur } from './useLargeur.js';
import AnnulerGroupe from './demande/AnnulerGroupe.jsx';
import ChangerGroupe from './demande/ChangerGroupe.jsx';
import { demandeDepuisGroupe, joursDuGroupe } from './demande/changement.js';
import DemandeEcran from './demande/DemandeEcran.jsx';
import DemandesEnCours from './demande/DemandesEnCours.jsx';
import { Resume } from './demande/DemandeChamps.jsx';
import { contactDuGroupe, estVide, memeClient, versDevis } from './demande/demande.js';
import { joursDe, optionValable } from './demande/disponibilite.js';
import { cleNeuve } from './demande/jours.js';
import BoutonRegler from '../../components/ui/BoutonRegler.jsx';
import GestesTete from '../../components/ui/GestesTete.jsx';
import { chiffresGroupes } from './serieGroupes.js';
import { BoutonActions, Fenetre, st as stFenetres } from '../../components/ui/Fenetres.jsx';
import { useFacturationGroupes } from '../../hooks/useFacturationGroupes.js';
import { quandRetoursArrives } from '../../services/historyNav.js';
import { ouvrirCompte } from '../../services/navigationService.js';
import FacturationGroupes, { telechargerCsv } from './facturation/FacturationGroupes.jsx';
import FacturationDuGroupe from './facturation/FacturationDuGroupe.jsx';
import FenetresFacturation, { useFenetresFacturation } from './facturation/FenetresFacturation.jsx';
import DevisEcran from './devis/DevisEcran.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// GROUPES - calendrier des événements de groupe.
//
// Un écran, deux onglets : le calendrier du mois (ce que tout le monde regarde)
// et les menus prédéfinis (ce que le patron et le chef composent une fois).
// Un troisième onglet, la synthèse des plats (SyntheseGroupes.jsx), additionne
// sur une période ce que les groupes réservés font produire, plat par plat.
//
// Le calendrier ne porte qu'une information en couleur : l'état de préparation
// de chaque groupe. Rouge pas encore lu, orange lu, vert prêt. Au-dessus, le
// bandeau d'anticipation rappelle les groupes des 14 prochains jours.
//
// Un groupe naît d'une demande (demande/DemandeEcran.jsx) : ce que dit le client,
// au téléphone ou en face, et la réponse sur la date et le prix. Celles qui
// attendent quelqu'un ouvrent l'écran, les dates gardées se lisent au calendrier.
// Il se modifie de la même façon (demande/ChangerGroupe.jsx), les jours d'un
// séjour ensemble.
//
// Droits : tout rôle ayant accès au module lit le calendrier et fait avancer
// l'état (c'est la brigade qui passe la case au vert). Créer, modifier et
// annuler un groupe relève du droit « gérer » du module (Rôles & accès,
// case « Modifier » ; défaut consultant / patron / resp. cuisine / cuisinier /
// hôte). Le prix des menus reste hors de vue du cuisinier.
//
// Annuler n'efface rien : le groupe reste visible, barré, dans « groupes
// annulés », et se rétablit d'un tap avec ses allergies. Reporté sans date, il
// attend de même, et une demande garde le client en tête de liste. Ce n'est qu'une fois
// barré qu'il peut être supprimé définitivement, par le patron ou le consultant.
// ─────────────────────────────────────────────────────────────────────────────

const MOIS = [
  'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre',
];
// Créer / modifier un groupe : la case « Modifier » de Rôles & accès, lue par
// canManageModule ici et par user_peut_gerer('groupes', …) en base (politique
// INSERT et trigger, migration 20261028). Cochable pour n'importe qui, un
// compte de salle par exemple.
// Composer un menu : rôles que la RLS de groupe_menus autorise en dur.
const ROLES_MENUS = ['consultant', 'patron', 'resp_cuisine'];
// Prix par personne des menus : la gestion commerciale, pas la brigade.
const ROLES_PRIX = ['consultant', 'patron', 'resp_cuisine', 'hote'];
// Miroir de la politique groupe_evenements_delete : une suppression refusée par
// la RLS ne renvoie pas d'erreur, le bouton ne doit donc apparaître qu'à ces rôles.
const ROLES_SUPPRESSION = ['consultant', 'patron'];
// Densité des cases du mois, d'après la largeur du calendrier lui-même et non
// de la fenêtre : sur desktop la barre latérale en mange une partie.
// < 620 : téléphone (« M4 »), < 910 : iPad debout (« Apéro n°1 »), au-delà :
// libellé complet et heure.
const LARGEUR_COMPACTE = 620;
const LARGEUR_MOYENNE = 910;

// Une fenêtre se referme avant l'écran qui la porte : dans le même geste,
// l'historique garderait une entrée morte (historyNav.js).
const apresFenetre = (fn) => { setTimeout(() => quandRetoursArrives(fn), 0); };

// Plats, fiches techniques et catalogue de l'établissement : ils servent à
// composer les menus et à calculer les listes de courses. Lecture stricte -
// une liste vide issue d'une erreur réseau produirait une liste de courses
// vide « qui a l'air juste ». Sans réseau, plats et fiches viennent du cache
// sb-recettes, le catalogue du cache sb-groupes (lot 24) : `derniereLecture`
// dit l'heure de la dernière lecture faite avec le réseau.
const SOURCE_CUISINE = 'groupes_cuisine';
// Fiches de groupe ouvertes avec le réseau sur cet appareil (lot 24, D2).
const SOURCE_FICHES = 'groupe_evenements';

function useCuisine(etabId) {
  const [etat, setEtat] = useState({ plats: [], recettes: [], catalogue: [], status: 'loading', derniereLecture: null });

  useEffect(() => {
    const db = dbService.getDb();
    if (!etabId || !db) { setEtat({ plats: [], recettes: [], catalogue: [], status: 'ready', derniereLecture: null }); return undefined; }
    let mounted = true;

    const charger = async () => {
      try {
        const [plats, recettes, catalogue] = await Promise.all([
          db.listPlats(etabId, { strict: true }),
          db.listRecettes(etabId, { strict: true }),
          db.listProduits(etabId),
        ]);
        if (!mounted) return;
        const enLigne = enLigneMaintenant();
        if (enLigne) noterLecture(etabId, SOURCE_CUISINE);
        setEtat({
          plats: plats || [],
          // Une fiche archivée ne doit plus nourrir une liste de courses.
          recettes: (recettes || []).filter((r) => r.statut !== 'archivée'),
          catalogue: catalogue || [],
          status: 'ready',
          derniereLecture: enLigne ? Date.now() : lireDerniereLecture(etabId, SOURCE_CUISINE),
        });
      } catch (err) {
        console.error('[Groupes] lecture plats/recettes', err);
        if (mounted) setEtat((p) => (p.status === 'ready' ? p : { ...p, status: 'error' }));
      }
    };

    charger();
    const realtime = dbService.getRealtime();
    const unsub = realtime?.subscribeReload
      ? realtime.subscribeReload(['plats', 'plat_recettes', 'recettes'], () => { if (mounted) charger(); })
      : null;
    return () => { mounted = false; if (unsub) unsub(); };
  }, [etabId]);

  return etat;
}

export default function Groupes({ user, etablissement }) {
  const etabId = etablissement?.id || null;
  // Délai d'alerte, libellés des états et types proposés de la maison.
  const { reglages: reglagesGroupes } = useReglagesGroupes(etabId);
  const canEdit = canManageModule(user?.role, 'groupes');
  const canEditMenus = canEdit && ROLES_MENUS.includes(user?.role);
  const canSupprimer = canEdit && ROLES_SUPPRESSION.includes(user?.role);
  const voirPrix = canEdit && ROLES_PRIX.includes(user?.role);
  // Devis, factures et paiements : droit d'action factures_groupes (Rôles &
  // accès, consultant et patron par défaut), vérifié en base par la RLS.
  const voirFacturation = canManageModule(user?.role, 'factures_groupes');
  // Dégustation d'un mariage : une table posée dans Réservations, donc le
  // droit Modifier de Réservations (reservations_insert en base).
  const peutReserverDegustation = canManageModule(user?.role, 'previsions');

  const aujourdhui = zurichToday();
  const auteur = user?.prenom || user?.nom || '';
  const [onglet, setOnglet] = useState('calendrier');
  const langue = useLangueAffichee();
  const [vue, setVue] = useState(() => {
    const [a, m] = aujourdhui.split('-').map(Number);
    return { annee: a, mois: m - 1 };
  });
  const [ficheId, setFicheId] = useState(null);
  const [ongletFiche, setOngletFiche] = useState('fiche'); // onglet à l'ouverture de la fiche
  const [formulaire, setFormulaire] = useState(null); // modifier : { groupe, saisie? }
  const [annulation, setAnnulation] = useState(null); // annuler ou reporter : { groupe, geste, note?, periode? }
  const [demandeOuverte, setDemandeOuverte] = useState(null); // { demande?, modele?, date? }
  const [jourOuvert, setJourOuvert] = useState(null); // ISO d'un jour à plusieurs groupes
  const [voirAnnules, setVoirAnnules] = useState(false);
  // Période de la synthèse des plats : gardée ici, elle survit aux changements
  // d'onglet. À l'ouverture, le mois en cours.
  const [periodeSynthese, setPeriodeSynthese] = useState(() => periodeParDefaut(aujourdhui));

  const {
    groupes, status, reload, assurerDepuis, creer, modifier, relire: relireGroupes, changerStatut, annuler, supprimer, enregistrerChoix,
    appliquerDevis, revenirAuModele, luHorsLigne, luDepuis, derniereLecture: luGroupesA,
  } = useGroupes(etabId);
  const {
    menus, status: menusStatus, reload: reloadMenus, menuDe, menusDuType,
    enregistrer: enregistrerMenu, enregistrerPlusieurs: enregistrerMenus, supprimer: supprimerMenu,
    derniereLecture: luMenusA,
  } = useGroupeMenus(etabId);
  const cuisine = useCuisine(etabId);
  // Hors ligne (lot 24) : la fiche se lit sur la dernière lecture gardée par le
  // service worker, rien ne s'écrit. Dernière lecture de la fiche : la plus
  // ancienne de ses trois lectures (groupes, menus, plats et catalogue).
  const enLigne = useOnlineStatus();
  const horsLigne = !enLigne;
  const lecturesConnues = [luGroupesA, luMenusA, cuisine.derniereLecture].filter(Boolean);
  const derniereLectureFiche = lecturesConnues.length ? Math.min(...lecturesConnues) : null;
  const demandesApi = useDemandesGroupes(etabId, canEdit);
  const facturation = useFacturationGroupes(etabId, { actif: voirFacturation });
  const fenetresFacturation = useFenetresFacturation();
  const memoireFacturation = useRef({});
  const [refCalendrier, largeurCalendrier] = useLargeur();
  const compact = largeurCalendrier > 0 && largeurCalendrier < LARGEUR_COMPACTE;
  const densite = compact ? 'compacte'
    : (largeurCalendrier > 0 && largeurCalendrier < LARGEUR_MOYENNE ? 'moyenne' : 'large');

  // Remonter dans le passé au-delà de la fenêtre chargée : on l'élargit.
  useEffect(() => {
    assurerDepuis(isoDate(new Date(vue.annee, vue.mois, 1)));
  }, [vue.annee, vue.mois, assurerDepuis]);

  // La synthèse additionne sur sa période : la fenêtre chargée doit la couvrir.
  useEffect(() => {
    if (onglet === 'synthese') assurerDepuis(periodeSynthese.debut);
  }, [onglet, periodeSynthese.debut, assurerDepuis]);

  const actifs = useMemo(() => groupes.filter((g) => !g.annule), [groupes]);
  // Les dates gardées pour un client, jour par jour.
  const { demandes, enregistrer: enregistrerDemande } = demandesApi;
  const gardees = useMemo(() => demandes.filter((x) => optionValable(x, aujourdhui))
    .flatMap((x) => x.dates.flatMap(joursDe).map((date) => ({ id: `${x.id}-${date}`, date, nom: x.nom, type: x.type || 'groupe', nb: x.nbMax, demande: x }))),
  [demandes, aujourdhui]);
  const aAnticiper = useMemo(() => groupesAAnticiper(groupes, aujourdhui), [groupes, aujourdhui, reglagesGroupes.delai_alerte_jours]);
  // Repères de l'accueil (direction Galet, ReperesGroupes.jsx).
  const reperes = useMemo(() => reperesGroupes(groupes, aujourdhui), [groupes, aujourdhui]);

  const prefixeMois = `${vue.annee}-${String(vue.mois + 1).padStart(2, '0')}-`;
  const duMois = useMemo(
    () => groupes.filter((g) => g.dateEvenement.startsWith(prefixeMois)),
    [groupes, prefixeMois]
  );
  const duMoisActifs = duMois.filter((g) => !g.annule);
  const duMoisAnnules = duMois.filter((g) => g.annule);
  // Compteurs du mois : calcul partagé avec les Statistiques (D3).
  const chiffresMois = chiffresGroupes(duMois);
  const nomDuMois = moisEnClair(`${vue.annee}-${String(vue.mois + 1).padStart(2, '0')}`, langue, { annee: false });

  const fiche = ficheId ? groupes.find((g) => g.id === ficheId) || null : null;
  // Un groupe se relit dans la liste : un collègue a pu le modifier.
  const vivant = (g) => groupes.find((x) => x.id === g.id) || g;
  // La demande qui attend la nouvelle date d'un groupe reporté.
  const reportDe = (g) => (g.annule ? demandes.find((x) => x.reporteDe.includes(g.id)) || null : null);

  // Fiche ouverte avec le réseau, sur une lecture fraîche : elle pourra se
  // rouvrir hors ligne. Une fiche jamais ouverte ainsi le dit (D2).
  useEffect(() => {
    if (ficheId && enLigne && status === 'ready' && !luHorsLigne) marquerVue(etabId, SOURCE_FICHES, ficheId);
  }, [ficheId, enLigne, status, luHorsLigne, etabId]);
  const ficheJamaisOuverte = Boolean(fiche) && horsLigne && !estVue(etabId, SOURCE_FICHES, fiche.id);
  const groupesDuJourOuvert = jourOuvert
    ? actifs.filter((g) => g.dateEvenement === jourOuvert)
    : [];
  const gardeesDuJourOuvert = jourOuvert ? gardees.filter((o) => o.date === jourOuvert) : [];

  const changerMois = (delta) => setVue((v) => {
    const d = new Date(v.annee, v.mois + delta, 1);
    return { annee: d.getFullYear(), mois: d.getMonth() };
  });
  const revenirAujourdhui = () => {
    const [a, m] = aujourdhui.split('-').map(Number);
    setVue({ annee: a, mois: m - 1 });
  };
  const surMoisCourant = aujourdhui.startsWith(prefixeMois);

  // Le geste retour (iPad, Android) referme la fiche ou le formulaire au lieu
  // de quitter le module : une entrée d'historique par fenêtre ouverte. Passer
  // de l'une à l'autre en retire une et en pose une, jamais deux retirées d'un
  // coup. La fenêtre du jour (Fenetre) et l'écran d'un changement tiennent la
  // leur.
  useBackLayer(Boolean(fiche) && !formulaire, fermerFiche, 'groupes-fiche');

  const ouvrirFiche = useCallback((g) => {
    setJourOuvert(null);
    setFicheId(g.id);
    const [a, m] = g.dateEvenement.split('-').map(Number);
    setVue({ annee: a, mois: m - 1 });
  }, []);

  // Synthèse des plats. Aucun total tant que la liste lue ne remonte pas
  // jusqu'au début de la période (luDepuis) : une liste partielle donnerait des
  // totaux faux. Une période déjà couverte garde ses totaux pendant qu'une
  // lecture plus large est en route ou a échoué (le bandeau du module le dit).
  const periodeCouverte = Boolean(luDepuis) && luDepuis <= periodeSynthese.debut;
  const etatSynthese = periodeCouverte && menusStatus === 'ready' ? 'pret'
    : (status === 'error' || menusStatus === 'error' ? 'indisponible' : 'chargement');
  const lecturesSynthese = [luGroupesA, luMenusA].filter(Boolean);
  // Une ligne de la synthèse ouvre la fiche du groupe, sur « Choix du client »
  // quand ce sont ses choix qui manquent et qu'on peut les saisir. Le mois du
  // calendrier ne bouge pas : on revient à la synthèse comme on l'a laissée.
  const ouvrirDepuisSynthese = useCallback((id, ongletVoulu = 'fiche') => {
    setOngletFiche(ongletVoulu === 'choix' && canEdit ? 'choix' : 'fiche');
    setFicheId(id);
  }, [canEdit]);

  // « Ouvrir le groupe » d'une réservation de groupe (Réservations) : clé
  // ponctuelle lue à l'arrivée, événement si le module est déjà monté. La fiche
  // s'ouvre une fois les groupes lus ; un groupe plus ancien que la fenêtre
  // chargée l'élargit d'abord, une seule fois.
  const demandeFiche = useRef(null);
  const [tourDemande, setTourDemande] = useState(0);
  useEffect(() => {
    const prendre = (d) => {
      removeStorageKeys([UI_STORAGE_KEYS.groupesOuvrir]);
      if (!d?.id) return;
      demandeFiche.current = { id: d.id, date: d.date || null, elargi: false };
      setTourDemande((n) => n + 1);
    };
    prendre(readJson(UI_STORAGE_KEYS.groupesOuvrir));
    const w = getBrowserWindow();
    if (!w) return undefined;
    const surEvenement = (e) => prendre(e?.detail);
    w.addEventListener('sc:groupes-ouvrir', surEvenement);
    return () => w.removeEventListener('sc:groupes-ouvrir', surEvenement);
  }, []);
  useEffect(() => {
    const d = demandeFiche.current;
    if (!d || status !== 'ready') return;
    const g = groupes.find((x) => x.id === d.id);
    if (g) { demandeFiche.current = null; ouvrirFiche(g); return; }
    if (d.date && !d.elargi) { d.elargi = true; assurerDepuis(d.date); return; }
    demandeFiche.current = null;
  }, [status, groupes, tourDemande, ouvrirFiche, assurerDepuis]);

  // Un devis accepté crée son groupe : la demande de ce client, pour ce jour-là,
  // est tenue.
  const creerDepuisDevis = useCallback(async (groupe, devis) => {
    const res = await creer(groupe, devis);
    const g = res.data;
    const demande = g && demandes.find((x) => memeClient(x, contactDuGroupe(g)) && x.dates.flatMap(joursDe).includes(g.dateEvenement));
    if (demande) enregistrerDemande({ ...demande, statut: 'confirmee', groupeIds: [g.id], echeanceDate: null, echeanceHeure: '' });
    return res;
  }, [creer, demandes, enregistrerDemande]);

  // Contexte partagé des écrans de devis et de factures (onglet et fiche).
  const { fermer: fermerFenetreFacturation } = fenetresFacturation;
  const ctxFacturation = useMemo(() => ({
    facturation,
    reglages: facturation.reglages,
    etablissement,
    user,
    aujourdhui,
    groupes,
    menus,
    menuDe,
    menusDuType,
    // Plats et fiches de la cuisine : remplacer ou ajouter un plat au devis.
    cuisine: { plats: cuisine.plats, recettes: cuisine.recettes },
    canEditGroupes: canEdit,
    peutReserverDegustation,
    creerGroupe: creerDepuisDevis,
    // Devis accepté : le groupe relié reçoit le menu ajusté et les convives.
    appliquerDevisAuGroupe: appliquerDevis,
    ouvrirGroupe: (g) => { fermerFenetreFacturation(); ouvrirFiche(g); },
  }), [facturation, etablissement, user, aujourdhui, groupes, menus, menuDe, menusDuType, cuisine.plats, cuisine.recettes, canEdit, peutReserverDegustation, creerDepuisDevis, appliquerDevis, fermerFenetreFacturation, ouvrirFiche]);

  const ouvrirDemande = (demande) => { setJourOuvert(null); setDemandeOuverte({ demande }); };
  function tapJour(iso, duJour, options = []) {
    if (duJour.length === 1 && !options.length) { setFicheId(duJour[0].id); return; }
    if (options.length === 1 && !duJour.length) { ouvrirDemande(options[0].demande); return; }
    if (duJour.length + options.length) { setJourOuvert(iso); return; }
    if (canEdit) setDemandeOuverte({ date: iso });
  }

  // Un groupe qui a son menu mais pas encore ses choix : sa fiche s'ouvre
  // directement sur « Choix du client », là où l'on coche les plats.
  function ouvrirApres(g) {
    if (g.menuNumero && choixEstVide(g.choix)) setOngletFiche('choix');
    ouvrirFiche(g);
  }

  // ── Modifier, annuler, reporter, refaire un groupe ───────────────────────
  // Les devis et les factures à revoir : l'accepté d'abord, sinon ceux en cours.
  const documentsDe = (ids) => {
    if (!voirFacturation || facturation.status !== 'ready') return { devis: [], factures: [] };
    const siens = facturation.devis.filter((x) => ids.includes(x.groupeEvenementId));
    const acceptes = siens.filter((x) => x.statut === 'accepte');
    const idsDevis = new Set(siens.map((x) => x.id));
    return {
      devis: acceptes.length ? acceptes : siens.filter((x) => x.statut !== 'refuse'),
      factures: facturation.factures.filter((f) => f.statut !== 'annulee' && (ids.includes(f.groupeEvenementId) || idsDevis.has(f.devisId))),
    };
  };
  // Le devis s'ouvre à jour (date, heure, convives), par-dessus la fiche :
  // Retour y ramène.
  const revoirDevis = (devis, groupe) => {
    setAnnulation(null);
    apresFenetre(() => {
      const g = vivant(groupe);
      setFormulaire(null);
      setDemandeOuverte(null);
      setOngletFiche('facturation');
      ouvrirFiche(g);
      const c = convives(g);
      const reprise = g.annule ? null : { dateEvenement: g.dateEvenement, heure: g.heure, convives: { adultes: c.adultes, enfants: c.enfants || null, vegetariens: c.vegetariens || null } };
      apresFenetre(() => fenetresFacturation.ouvrirDevis({ ...devis, reprise }));
    });
  };
  const refaire = (g) => apresFenetre(() => {
    fermerFiche();
    setDemandeOuverte({ modele: { groupeId: g.id, demande: demandeDepuisGroupe(g, { id: cleNeuve(), maintenant: new Date().toISOString(), auteur, jours: joursDuGroupe(g, groupes).length }) } });
  });
  // Un séjour se rétablit entier. Reporté sans date, il retrouve la sienne : sa
  // demande est tenue.
  async function retablir(g) {
    const jours = joursDuGroupe(g, groupes, { annules: true });
    for (const jour of jours) {
      const { error } = await annuler(jour.id, false);
      if (error) { notify(error, 'error'); return; }
    }
    const report = reportDe(g);
    if (report) enregistrerDemande({ ...report, statut: 'confirmee', groupeIds: report.reporteDe, echeanceDate: null, echeanceHeure: '' });
    notify(jours.length > 1 ? 'Séjour rétabli.' : 'Le groupe a été rétabli.', 'success');
  }

  // « Revenir au menu modèle » : le menu ajusté au devis part du groupe.
  async function revenirModele(g) {
    const numero = g.menuPersonnalise?.devisNumero || '';
    if (!window.confirm(`Revenir au menu modèle n°${g.menuNumero || ''} ? La cuisine ne verra plus les ajustements du devis ${numero}.`)) return;
    const { error } = await revenirAuModele(g.id);
    if (error) { notify(error, 'error'); return; }
    notify('Le groupe reprend le menu modèle.', 'success');
  }

  function fermerFiche() {
    setFicheId(null);
    setOngletFiche('fiche');
  }

  async function supprimerDefinitivement(g) {
    if (!g.annule) return;
    const ok = window.confirm(
      `Voulez-vous supprimer définitivement le groupe « ${g.nom} » du ${dateComplete(g.dateEvenement)} ?\n\n`
      + "Suppression définitive."
    );
    if (!ok) return;
    const { error } = await supprimer(g.id);
    if (error) { notify(error, 'error'); reload(); return; }
    notify('Groupe supprimé définitivement.', 'success');
    fermerFiche();
  }

  if (!etabId) {
    return (
      <section style={st.page}>
        <p className="phrase">Choisissez un établissement pour voir ses groupes.</p>
      </section>
    );
  }

  // Ce que lisent et écrivent les écrans d'une demande et d'un changement.
  const ctxGroupe = {
    etabId, etablissementNom: etablissement?.nom || '', auteur, aujourdhui, enLigne, groupes, demandes, menus, menuDe, menusDuType, menusPrets: menusStatus === 'ready',
    voirPrix, maison: reglagesGroupes.reponses, creerGroupe: creer, modifierGroupe: modifier, annulerGroupe: annuler, relireGroupes,
    enregistrerDemande, documentsDe, onFacture: fenetresFacturation.ouvrirFacture,
    cuisine: { plats: cuisine.plats, recettes: cuisine.recettes }, lieux: lieuxConnus(groupes),
  };
  const fenetreAnnuler = annulation && canEdit && (
    <AnnulerGroupe
      {...annulation} groupe={vivant(annulation.groupe)} ctx={ctxGroupe} onDevis={revoirDevis} onClose={() => setAnnulation(null)}
      onFini={() => { setAnnulation(null); apresFenetre(() => { setFormulaire(null); fermerFiche(); }); }}
    />
  );
  const fenetreFacture = voirFacturation && <FenetresFacturation fenetres={fenetresFacturation} ctx={ctxFacturation} />;

  // Prendre ou reprendre une demande : un écran à la place du module.
  if (demandeOuverte && canEdit) {
    return (
      <section style={st.page}>
        <DemandeEcran
          key={demandeOuverte.demande?.id || demandeOuverte.modele?.demande.id || 'nouvelle'}
          demande={demandeOuverte.demande || null}
          modele={demandeOuverte.modele || null}
          date={demandeOuverte.date || null}
          ctx={{ ...ctxGroupe, peutSupprimer: canSupprimer, onEcrireReponses: canEditMenus ? () => ouvrirCompte('groupes') : null, api: demandesApi }}
          onOuvrirGroupe={(g, saisie) => apresFenetre(() => {
            setDemandeOuverte(null);
            // Ce client a déjà son groupe : ce qu'il vient de dire le modifie.
            if (saisie && !estVide(saisie)) setFormulaire({ groupe: g, saisie });
            else ouvrirApres(g);
          })}
          onDevis={voirFacturation && enLigne ? (x, g) => apresFenetre(() => { setDemandeOuverte(null); fenetresFacturation.ouvrirDevis(versDevis(x, g?.id || null)); }) : null}
          onChoix={(g) => apresFenetre(() => { setDemandeOuverte(null); setOngletFiche('choix'); ouvrirFiche(g); })}
          onRevoirDevis={revoirDevis}
          onFermer={(x) => apresFenetre(() => {
            setDemandeOuverte(null);
            // Le mois de la date gardée ou confirmée, pour la voir posée.
            const jour = x?.statut && x.statut !== 'en_cours' ? x.dates[0]?.date : null;
            if (jour) setVue({ annee: Number(jour.slice(0, 4)), mois: Number(jour.slice(5, 7)) - 1 });
          })}
        />
        {fenetreFacture}
      </section>
    );
  }

  // Modifier un groupe : la même saisie, à la place du module.
  if (formulaire && canEdit) {
    return (
      <section style={st.page}>
        <ChangerGroupe
          key={formulaire.groupe.id} groupe={vivant(formulaire.groupe)} saisie={formulaire.saisie || null} ctx={ctxGroupe}
          onChoix={(g) => apresFenetre(() => { setFormulaire(null); setOngletFiche('choix'); ouvrirFiche(g); })}
          onDevis={revoirDevis}
          onAnnuler={setAnnulation}
          onFermer={(g) => apresFenetre(() => { setFormulaire(null); if (g) ouvrirFiche(g); })}
        />
        {fenetreAnnuler}
        {fenetreFacture}
      </section>
    );
  }

  // Un devis s'ouvre en écran plein, à la place du module (lot 2 des devis).
  // La fiche du groupe qui l'a ouvert reste ouverte derrière : Retour, le
  // geste retour et Échap y ramènent.
  const devisOuvert = voirFacturation && fenetresFacturation.ouvert?.type === 'devis' ? fenetresFacturation.ouvert.doc : null;
  if (devisOuvert) {
    return (
      <section style={st.page}>
        <DevisEcran
          key={devisOuvert.id || 'nouveau'}
          devis={devisOuvert}
          ctx={ctxFacturation}
          onFermer={fenetresFacturation.fermer}
          onRouvrir={fenetresFacturation.ouvrirDevis}
          onFacturer={fenetresFacturation.ouvrirPlan}
          onOuvrirFacture={fenetresFacturation.ouvrirFacture}
        />
        {fenetreFacture}
      </section>
    );
  }

  const gestesFacturation = [
    { titre: 'Exporter pour la fiduciaire', detail: 'Factures, TVA par taux et paiements, en CSV', Icone: Download, picto: true, onClick: () => telechargerCsv(facturation, aujourdhui, etablissement?.nom) },
    ['consultant', 'patron'].includes(user?.role)
      ? { titre: 'Réglages de facturation', detail: 'Raison sociale, adresse, IBAN, TVA, délais, messages types', Icone: Settings2, onClick: () => ouvrirCompte('groupes_facturation') }
      : null,
  ];

  return (
    <section style={st.page}>
      <div className="pile-tete">
        <SegmentedTabs
          tabs={[
            { id: 'calendrier', label: 'Calendrier' },
            { id: 'menus', label: 'Menus' },
            { id: 'synthese', label: 'Synthèse' },
            ...(voirFacturation ? [{ id: 'facturation', label: 'Devis et factures' }] : []),
          ]}
          active={onglet}
          onChange={setOnglet}
        />
        <div className="module-actions">
          {onglet === 'facturation' && voirFacturation && facturation.status === 'ready' && (
            <GestesTete id="groupes-facturation-gestes" titre="Devis et factures" gestes={gestesFacturation}>
              <BoutonActions
                id="groupes-facturation-plus" label="Plus" style={stFenetres.secondaire} titre="Devis et factures"
                sections={[{ items: gestesFacturation }]}
              />
            </GestesTete>
          )}
          {onglet !== 'facturation' && <BoutonRegler section="groupes" user={user} etablissement={etablissement} />}
          {onglet === 'facturation' && voirFacturation && facturation.status === 'ready' && (
            <Btn variant="primary" onClick={() => fenetresFacturation.ouvrirDevis({})}>Nouveau devis</Btn>
          )}
          {onglet !== 'facturation' && canEdit && status !== 'absent' && (
            <Btn variant="primary" data-tuto="groupe-demande" onClick={() => setDemandeOuverte({})}>Nouvelle demande</Btn>
          )}
        </div>
      </div>

      {(status === 'absent' || menusStatus === 'absent') && (
        <p className="phrase" data-ton="warning">
          Vous ne pouvez rien enregistrer tant que le module Groupes est indisponible.
        </p>
      )}

      {demandesApi.status === 'error' && (
        <div className="bandeau-alerte">
          <span>Nous n’avons pas pu récupérer les demandes. Vérifiez votre connexion.</span>
          <Btn onClick={demandesApi.relire}>Réessayer</Btn>
        </div>
      )}
      {(status === 'error' || menusStatus === 'error') && (
        <div className="bandeau-alerte">
          <span>{status === 'error' ? 'Nous n’avons pas pu récupérer les groupes. Vérifiez votre connexion.' : 'Nous n’avons pas pu récupérer les menus. Vérifiez votre connexion.'}</span>
          <Btn onClick={() => { reload(); reloadMenus(); }}>Réessayer</Btn>
        </div>
      )}

      {onglet === 'calendrier' && status !== 'absent' && (
        <>
          {/* La pile : repères, groupes à anticiper, le mois (groupes.css). */}
          <div className="grp-page">
          <DemandesEnCours demandes={demandes} aujourdhui={aujourdhui} surCetAppareil={demandesApi.status === 'absent'} onOuvrir={ouvrirDemande} />
          {status === 'ready' && <ReperesGroupes reperes={reperes} />}
          <AlerteAnticipation groupes={aAnticiper} aujourdhui={aujourdhui} compact={compact} onOuvrir={ouvrirFiche} />

          <div className="grp-mois">
          <NavPeriode
            titre={<>{MOIS[vue.mois]} <span data-no-translate>{vue.annee}</span></>}
            precedent="Mois précédent"
            suivant="Mois suivant"
            onPrecedent={() => changerMois(-1)}
            onSuivant={() => changerMois(1)}
            onAujourdhui={surMoisCourant ? null : revenirAujourdhui}
            style={{ marginBottom: 10 }}
          />

          <div ref={refCalendrier} style={{ minWidth: 0, opacity: status === 'loading' ? 0.55 : 1 }}>
            <CalendrierMois
              annee={vue.annee}
              mois={vue.mois}
              groupes={actifs}
              options={gardees}
              aujourdhui={aujourdhui}
              densite={densite}
              peutCreer={canEdit}
              onJour={tapJour}
            />
          </div>

          {/* ── Légende : les trois états, rien d'autre ── */}
          <div className="grp-legende">
            {statutsActifs().map((sid) => {
              const m = metaStatut(sid);
              return (
                <span key={sid}>
                  <span aria-hidden="true" className="grp-point" style={{ color: m.barre }} />
                  {m.detail}
                </span>
              );
            })}
          </div>
          </div>
          </div>

          {/* ── Le mois en liste : le détail que les cases ne peuvent pas porter
                 sur un téléphone (nom du client, heure) ── */}
          <div>
            <h2 className="grp-liste-titre">
              {chiffresMois.groupes > 0 && (
                <>
                  <span data-no-translate="">{chiffresMois.groupes}</span> <span>{chiffresMois.groupes > 1 ? 'groupes en' : 'groupe en'}</span> <span data-no-translate="">{nomDuMois}</span>,{' '}
                  <span data-no-translate="">{chiffresMois.convives}</span> <span>{chiffresMois.convives > 1 ? 'couverts' : 'couvert'}</span>
                </>
              )}
              {!chiffresMois.groupes && status === 'ready' && <><span>Vous n’avez aucun groupe en</span> <span data-no-translate="">{nomDuMois}</span>.</>}
            </h2>
            {duMoisActifs.length > 0 && (
              <div className="grille grp-recap">
                {duMoisActifs.map((g) => <LigneGroupe key={g.id} groupe={g} onClick={() => setFicheId(g.id)} />)}
              </div>
            )}

            {duMoisAnnules.length > 0 && (
              <div style={{ marginTop: 10 }}>
                <Btn onClick={() => setVoirAnnules((v) => !v)} aria-expanded={voirAnnules}>
                  <span><span>{voirAnnules ? 'Masquer les groupes annulés' : 'Voir les groupes annulés'}</span> <span data-no-translate="">({chiffresMois.annules})</span></span>
                </Btn>
                {voirAnnules && (
                  <div className="grille grp-recap" style={{ marginTop: 8 }}>
                    {duMoisAnnules.map((g) => (
                      <LigneGroupe
                        key={g.id}
                        groupe={g}
                        reporte={Boolean(reportDe(g))}
                        onClick={() => setFicheId(g.id)}
                        onSupprimer={canSupprimer ? () => supprimerDefinitivement(g) : undefined}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}

      {onglet === 'menus' && menusStatus !== 'absent' && (
        <MenusGroupe
          menus={menus}
          menuDe={menuDe}
          menusStatus={menusStatus}
          enregistrer={enregistrerMenu}
          enregistrerPlusieurs={enregistrerMenus}
          supprimer={supprimerMenu}
          plats={cuisine.plats}
          recettes={cuisine.recettes}
          platsStatus={cuisine.status}
          etablissement={etablissement}
          canEditMenus={canEditMenus}
          voirPrix={voirPrix}
        />
      )}

      {onglet === 'synthese' && status !== 'absent' && menusStatus !== 'absent' && (
        <SyntheseGroupes
          groupes={groupes}
          menus={menus}
          menuDe={menuDe}
          periode={periodeSynthese}
          onPeriode={setPeriodeSynthese}
          aujourdhui={aujourdhui}
          etat={etatSynthese}
          horsLigne={horsLigne}
          derniereLecture={lecturesSynthese.length ? Math.min(...lecturesSynthese) : null}
          onOuvrir={ouvrirDepuisSynthese}
        />
      )}

      {/* Devis, factures et paiements : en ligne seulement (lot 24). */}
      {onglet === 'facturation' && voirFacturation && horsLigne && (
        <p className="phrase">Disponible avec le réseau.</p>
      )}
      {onglet === 'facturation' && voirFacturation && !horsLigne && (
        <FacturationGroupes ctx={ctxFacturation} fenetres={fenetresFacturation} memoire={memoireFacturation} />
      )}

      {/* ── Jour portant plusieurs groupes : on choisit lequel ouvrir ── */}
      {jourOuvert && (
        <Fenetre
          id="groupes-jour" titre={dateComplete(jourOuvert)} onClose={() => setJourOuvert(null)}
          pied={canEdit ? (
            <Btn variant="primary" onClick={() => { setDemandeOuverte({ date: jourOuvert }); setJourOuvert(null); }}>Nouvelle demande ce jour-là</Btn>
          ) : null}
        >
          <div className="grp-feuille-liste">
            {groupesDuJourOuvert.map((g) => <LigneGroupe key={g.id} groupe={g} onClick={() => ouvrirFiche(g)} />)}
            {gardeesDuJourOuvert.map((o) => (
              <button key={o.id} type="button" className="grp-fiche" onClick={() => ouvrirDemande(o.demande)}>
                <span className="grp-fiche-nom" data-no-translate={o.nom ? '' : undefined}>{o.nom || 'Sans nom'}</span>
                <span><Resume d={o.demande} /></span>
                <span className="grp-etat"><span className="grp-point grp-point--garde" aria-hidden="true" />Date gardée</span>
              </button>
            ))}
          </div>
        </Fenetre>
      )}

      {fiche && (
        <GroupeFiche
          groupe={fiche}
          jours={joursDuGroupe(fiche, groupes, { annules: fiche.annule })}
          report={reportDe(fiche)}
          maison={reglagesGroupes.reponses}
          menu={fiche.menuNumero ? menuDe(typeMenu(fiche), fiche.menuNumero) : null}
          complements={menuDe(typeMenu(fiche), NUMERO_COMPLEMENTS)}
          menus={menus}
          menuDe={menuDe}
          menusStatus={menusStatus}
          cuisine={cuisine}
          etablissement={etablissement}
          canEdit={canEdit}
          voirPrix={voirPrix}
          peutReserverDegustation={peutReserverDegustation}
          onRevenirModele={revenirModele}
          onStatut={changerStatut}
          onEnregistrerChoix={enregistrerChoix}
          onEdit={(g) => setFormulaire({ groupe: g })}
          onAnnuler={(g, geste) => setAnnulation({ groupe: g, geste })}
          onRetablir={retablir}
          onNouvelleDate={(x) => { fermerFiche(); ouvrirDemande(x); }}
          onRefaire={refaire}
          onSupprimer={canSupprimer ? supprimerDefinitivement : undefined}
          ongletInitial={ongletFiche}
          onClose={fermerFiche}
          horsLigne={horsLigne}
          jamaisOuverte={ficheJamaisOuverte}
          derniereLecture={derniereLectureFiche}
          ongletSupplementaire={voirFacturation ? {
            id: 'facturation',
            label: 'Devis et factures',
            // Un devis ouvert depuis la fiche y revient sur cet onglet.
            rendu: () => (
              <FacturationDuGroupe
                groupe={fiche} ctx={ctxFacturation}
                fenetres={{ ...fenetresFacturation, ouvrirDevis: (d) => { setOngletFiche('facturation'); fenetresFacturation.ouvrirDevis(d); } }}
              />
            ),
          } : null}
        />
      )}

      {fenetreAnnuler}
      {fenetreFacture}
    </section>
  );
}

// Une fiche de groupe : la date, le nom, le détail, l'état. Un groupe annulé
// peut être supprimé pour de bon, sous sa fiche.
function LigneGroupe({ groupe, reporte = false, onClick, onSupprimer }) {
  const m = metaStatut(groupe.statut);
  const contenu = (
    <>
      <span>{formatJourSemaine(groupe.dateEvenement)} <span data-no-translate>{formatDateCourte(groupe.dateEvenement)}</span></span>
      <span className="grp-fiche-nom" data-no-translate={groupe.nom ? '' : undefined}>{groupe.nom || <NomGroupe g={groupe} />}</span>
      <span>
        {groupe.nom ? <><NomGroupe g={groupe} />, </> : null}{groupe.nbPax} <span>{groupe.nbPax > 1 ? 'couverts' : 'couvert'}</span>{groupe.heure ? `, ${groupe.heure}` : ''}
        {!groupe.menuNumero && !menuEcrit(groupe) ? ', menu à définir' : ''}
        {groupe.menuNumero && !groupe.annule && choixEstVide(groupe.choix) ? ', choix à cocher' : ''}
        {groupe.allergenesIds.length || groupe.allergiesNote ? ', allergies' : ''}
      </span>
      {!groupe.annule && (
        <span className="grp-etat"><span className="grp-point" style={{ color: m.barre }} aria-hidden="true" />{m.label}</span>
      )}
      {reporte && <span className="grp-etat">Reporté, date à définir</span>}
    </>
  );
  if (!onSupprimer) return <button type="button" className="grp-fiche" data-annule={groupe.annule ? '' : undefined} onClick={onClick}>{contenu}</button>;
  return (
    <div>
      <button type="button" className="grp-fiche grp-fiche-geste" data-annule={groupe.annule ? '' : undefined} onClick={onClick}>{contenu}</button>
      <Btn
        variant="danger"
        onClick={onSupprimer}
        title="Supprimer définitivement"
        ariaLabel={`Supprimer définitivement le groupe ${groupe.nom}`}
        style={{ marginTop: 6, marginLeft: -8 }}
      >
        <Trash2 size={16} aria-hidden="true" />
        Supprimer
      </Btn>
    </div>
  );
}
const st = {
  page: { position: 'relative', minHeight: '100%', minWidth: 0 },
};
