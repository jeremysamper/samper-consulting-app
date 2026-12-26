import React from 'react';
import { useApparenceCompte } from '../components/apparence/ContexteApparence.jsx';
import { apparenceCoque } from '../components/apparence/fond.mjs';
import '../components/apparence/apparence.css';
import { navItems as NAV_ITEMS, ENTREE_COMPTE, ENTREE_SIGNALEMENTS, ENTREE_TUTORIELS, peutOuvrirCompte } from '../modules/moduleConfig.js';
import { getDemoData } from '../data/demoData.js';
import { useTheme } from '../hooks/useTheme.js';
import { useModuleLabels } from '../hooks/useModuleLabels.js';
import { useAlertInstances } from '../hooks/useAlertInstances.js';
import { useVisibleNav } from '../hooks/useVisibleNav.js';
import { usePointsRetour } from '../modules/points/usePointsRetour.js';
import { IndicateursPointsProvider } from '../modules/points/IndicateursPoints.jsx';
import PopupPoints from '../modules/points/PopupPoints.jsx';
import Nouveautes from '../components/nouveautes/Nouveautes.jsx';
import HoteTutoriel, { InvitationTutoriel, useTutoriel } from '../components/tutoriel/HoteTutoriel.jsx';
import { usePosConnectionHealth } from '../hooks/usePosConnectionHealth.js';
import PosTokenAlertBanner from '../components/PosTokenAlertBanner.jsx';
import OfflineBanner from '../components/OfflineBanner.jsx';
import HomeScreenIconBanner from '../components/HomeScreenIconBanner.jsx';
import DemenagementJouanet from '../components/DemenagementJouanet.jsx';
import LanguageToggle from '../components/LanguageToggle.jsx';
import MenuAffichage from '../components/nav/MenuAffichage.jsx';
import ChangePasswordModal from '../modules/auth/ChangePasswordModal.jsx';
import EdgeSwipeBack, { isEdgeSwipeEnabled } from '../components/EdgeSwipeBack.jsx';
import { CommandPalette, ShortcutsHelp, MOD_LABEL, buildPaletteEntries, useGlobalShortcuts } from '../components/shortcuts/KeyboardShortcuts.jsx';
import { Bell, Eye, GraduationCap, Moon, Search, Sun, X } from 'lucide-react';
import { useCanGoBack } from '../hooks/useBackLayer.js';
import { goBack } from '../services/historyNav.js';
import EtabSwitcher from '../components/nav/EtabSwitcher.jsx';
import ChangerDePersonne from '../components/nav/ChangerDePersonne.jsx';
import TotpRappel from '../components/nav/TotpRappel.jsx';
import { peutChangerLogo } from '../components/nav/gardesCoque.js';
import MessagerieBarre from '../components/nav/MessagerieBarre.jsx';
import CarteAlertes from '../components/CarteAlertes.jsx';
import { ShellProvider } from './ShellContext.js';
import CoqueEspaces from './CoqueEspaces.jsx';
import { getModuleIcon } from '../modules/moduleIcons.js';
import { ouvrirVueRole } from '../services/vueRole.js';
import { espaceDeLaPage, idPageEspace, libelleEspace } from '../utils/espaces.js';
import { etablissementsOuverts } from '../utils/etablissementsOuverts.js';
import { navigateToPage, ouvrirCompte as ouvrirSection, ouvrirFilEquipe } from '../services/navigationService.js';
import { Btn, Compte, Etat } from '../components/ui/index.jsx';
import { confirmLegacy, notifyLegacy, writeLegacyStorage } from '../legacy/legacyApi.js';
import { readJson, readText, removeStorageKeys, writeText } from '../utils/storage.js';
import { dbService } from '../services/dbService.js';
import { messageErreur } from '../utils/messageErreur.js';

// Marge de page : le jeton --marge (app.css), 32 px dès 768 px de large. Les
// pages de cette liste gardent en coque tactile la marge serrée d'avant, à
// toute largeur : à 32 px à la tablette, la grille des produits de la caisse
// passait de quatre colonnes à trois. Un écran ne perd jamais un geste pour une
// marge.
const PAGES_MARGE_SERREE = new Set(['caisse']);

// Ordinateur : les modules tiennent dans une colonne centrée de LARGEUR_CONTENU
// au plus : un écran de 1920 px est rempli bord à bord, comme l'iPad. Au-delà,
// la marge de côté de <main> grandit : aucune enveloppe ajoutée, un module qui
// prend 100 % de la hauteur la lit toujours sur <main>. La caisse et le KDS
// gardent toute la largeur : une colonne bornée leur retirerait des produits ou
// des bons par écran.
const LARGEUR_CONTENU = 1780;
const PAGES_PLEINE_LARGEUR = new Set(['caisse', 'kds']);

// Pages en bandeaux (22.12.2026, à la demande de Jérémy) : <main> n'a plus de
// marge de côté, chaque bandeau va d'un bord à l'autre de l'écran, à
// l'ordinateur, à la tablette et au téléphone. La marge devient --bord-page,
// lue par les bandeaux seuls : leur contenu reste aligné sur la marge des
// autres pages, et tient dans la même colonne de LARGEUR_CONTENU.
// Cartes & Recettes et Fiches salle en font autant : une bande nuit contre la
// barre du haut, puis des colonnes qui se touchent. --bord-haut et --bord-bas
// leur donnent les retraits de <main> à reprendre.
const PAGES_BORD_A_BORD = new Set(['dashboard', 'cartes', 'fiches_salle']);

// Pages hors navItems : réservées au consultant (ouvertes depuis le compte),
// la mise en route (widget du tableau de bord) et « accueil », le temps que la
// coque la remplace par l'accueil d'un espace.
const PAGES_HORS_MENU = { factures: 'Factures', parametres: 'Paramètres', roles: 'Rôles et accès', compte: 'Réglages', [ENTREE_SIGNALEMENTS.id]: ENTREE_SIGNALEMENTS.label, [ENTREE_TUTORIELS.id]: ENTREE_TUTORIELS.label, accueil: 'Accueil', demarrage: 'Mise en route', briefing: 'Briefing du service', pointage: 'Planning & Pointage', faq: 'Aide' };

/** Temps relatif lisible depuis une date ISO (ex: "il y a 3 min") */
function formatRelativeTime(isoString) {
  if (!isoString) return '';
  const diff = Date.now() - new Date(isoString).getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'À l\'instant';
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `il y a ${hours}h`;
  const days = Math.floor(hours / 24);
  return `il y a ${days} jour${days > 1 ? 's' : ''}`;
}

export default function AppLayout({
  user,
  currentPage,
  setPage,
  // Remplace la page sans entrée d'historique (redirections des espaces).
  remplacerPage,
  onLogout,
  children,
  etablissements = [],
  etablissement,
  onSelectEtablissement,
  permissions: permissionsOverride,
  // Mode de présentation de la coque (useShellMode, posé par App.jsx) :
  // 'ordinateur' | 'tablette' | 'telephone'.
  shellMode = 'ordinateur',
  // Page dont le contenu est à l'écran (visiblePage d'App.jsx) : suit
  // currentPage, 300 ms plus tard quand le module demandé charge encore.
  pageAffichee = currentPage,
  // Hydratation après la connexion finie (App.jsx) : la note de mise à jour
  // n'est décidée qu'après.
  donneesPretes = false
}) {
  // Tablette et téléphone : cibles plus grandes, marges du doigt.
  const tactile = shellMode !== 'ordinateur';
  const apparence = useApparenceCompte();
  const fond = apparence ? apparenceCoque(apparence.choix) : {};
  // Plein écran demandé par un module (la caisse, setPleinEcran du
  // ShellContext) : la coque retire sa barre du haut et son menu tant que la
  // page qui l'a demandé est à l'écran. Le module reste monté au même endroit de l'arbre : rien ne se recharge.
  const [pleinEcranPage, setPleinEcranPage] = React.useState(null);
  const pleinEcran = pleinEcranPage != null && pleinEcranPage === pageAffichee;
  // Téléphone, coque des espaces : la tête et le pied prêtés au module ouvert
  // (BordsTelephone.jsx).
  const [teteModule, setTeteModule] = React.useState(false);
  const [hotePied, setHotePied] = React.useState(null);
  // Au téléphone, ce que le module ouvert range dans le « … » de la barre du
  // haut : ses gestes rares, puis ses réglages (gestesCoque.js).
  const [gestesModule, setGestesModule] = React.useState({});
  const poserGestes = React.useCallback((place, demande) => {
    setGestesModule((vus) => ({ ...vus, [place]: demande }));
    return () => setGestesModule((vus) => (vus[place] === demande ? { ...vus, [place]: null } : vus));
  }, []);
  const { isDark, toggleTheme } = useTheme();
  const legacySB = dbService.getBridge();
  const DEMO_DATA = getDemoData();
  const scWrite = writeLegacyStorage;
  const setEtablissement = (nextEtablissement) => {
    if (!nextEtablissement?.id) return;
    onSelectEtablissement?.(nextEtablissement.id);
  };
  // Barre latérale : un rail d'icônes par défaut, déplié en menu à libellés
  // par son bouton (ou Ctrl/Cmd + B). Le choix est gardé sur le poste
  // (sc_menu_deplie) ; seuls ce bouton et la section Menu et gestes l'écrivent.
  const [sidebarOpen, setSidebarOpen] = React.useState(() => readText('sc_menu_deplie', '0') === '1');
  const menuDeplieRef = React.useRef(sidebarOpen);
  menuDeplieRef.current = sidebarOpen;
  const [notifOpen, setNotifOpen] = React.useState(false);
  const [msgOpen, setMsgOpen] = React.useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = React.useState(false);
  const [identityOverride, setIdentityOverride] = React.useState(null);
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [helpOpen, setHelpOpen] = React.useState(false);
  const canGoBack = useCanGoBack();

  const passwordModal = passwordModalOpen ? (
    <ChangePasswordModal email={user.email} onClose={() => setPasswordModalOpen(false)} />
  ) : null;

  // Logo applicatif = logo de l'établissement courant (stocké dans etablissements.logo_url DB).
  // Migration douce : si rien en DB et qu'il y a une valeur localStorage, on la pousse en DB.
  const appLogo = etablissement?.logo_url || null;

  // ─── Migration douce localStorage → DB pour le logo (one-shot par établissement) ───
  // Si le user a déjà un logo dans localStorage mais que l'établissement n'en a pas en DB,
  // on pousse le logo localStorage vers la DB une seule fois, puis on nettoie localStorage.
  React.useEffect(() => {
    if (!legacySB || !etablissement?.id) return;
    if (etablissement.logo_url) return; // déjà en DB, rien à faire
    const localLogo = readJson('sc_app_logo', null);
    if (!localLogo) return;
    // On pousse en DB et on nettoie le localStorage
    (async () => {
      try {
        await legacySB.db.updateEtablissementLogo(etablissement.id, localLogo);
        removeStorageKeys(['sc_app_logo']);
      } catch (err) {
        console.warn('[Migration logo] échec, on garde localStorage', err);
      }
    })();
  }, [etablissement?.id, etablissement?.logo_url]);

  // Permissions dynamiques (relues à chaque render depuis DEMO_DATA, hydraté depuis localStorage)
  const perms = permissionsOverride || DEMO_DATA.permissions[user.role] || {};

  // Établissements accessibles à l'utilisateur - en state live synchronisé avec Supabase
  const [etabsAll, setEtabsAll] = React.useState(() => etablissements.length ? etablissements : (DEMO_DATA.etablissements || []));
  React.useEffect(() => {
    if (etablissements.length) setEtabsAll(etablissements);
  }, [etablissements]);
  React.useEffect(() => {
    if (!legacySB) return;
    let mounted = true;
    let unsub = null;

    const reload = async () => {
      try {
        const rows = await legacySB.db.listEtablissements();
        if (!mounted) return;
        const mapped = (rows || []).map(r => ({
          id: r.id, nom: r.nom, type: r.type, adresse: r.adresse, tel: r.tel,
          email: r.email, couleur: r.couleur, actif: r.actif, notes: r.notes,
          ccntHeuresSemaine: r.ccnt_heures_semaine,
          logo_url: r.logo_url, // utilisé pour le logo applicatif et les PDF de facture
        }));
        // Ne jamais écraser une liste valide par un résultat vide (lecture
        // transitoirement KO) : le sélecteur d'établissement disparaîtrait
        // jusqu'au redémarrage de l'app.
        if (!mapped.length) return;
        setEtabsAll(mapped);
        DEMO_DATA.etablissements = mapped;
      } catch (err) { console.error('[Layout etabs]', err); }
    };

    reload();
    unsub = legacySB.realtime.subscribeReload('etablissements', reload);
    return () => { mounted = false; unsub && unsub(); };
  }, []);

  const etabs = etablissementsOuverts(user, user.etablissementIds?.length ? etabsAll.filter(e => user.etablissementIds.includes(e.id)) : etabsAll);

  // Persister l'établissement courant en DB (user_settings.current_etab_id) pour que
  // l'utilisateur retrouve son établissement à la connexion depuis n'importe quel device.
  // On garde aussi un mirror localStorage (legacy) pour pdf-utils qui est synchrone.
  React.useEffect(() => {
    if (!etablissement?.id) return;
    // 1. Mirror localStorage (legacy, lu par pdf-utils _getCurrentEtablissement de manière synchrone)
    try { scWrite('sc_current_etab', etablissement.id); } catch(e) {}
    // 2. Source de vérité : DB (user_settings)
    if (legacySB?.db?.setUserSetting) {
      legacySB.db.setUserSetting('current_etab_id', etablissement.id).catch(err => {
        console.warn('[Layout] save current_etab_id failed', err);
      });
    }
  }, [etablissement?.id]);

  // Modules visibles, rangés par espace, avec leurs badges : useVisibleNav
  // (filtres de rôle et d'établissement, menu rangé par la maison ou par la
  // personne).
  const { visibleNav, espaces, badges, points } = useVisibleNav({ user, etablissement, perms, page: currentPage, pret: donneesPretes });
  React.useEffect(() => {
    if (espaces.repli) remplacerPage?.(espaces.repli);
  }, [espaces.repli]);
  const [tiroirOuvert, setTiroirOuvert] = React.useState(false);
  // Retour immédiat « +N points » : un seul abonnement, posé ici, seulement
  // quand le système est allumé et que la personne y participe.
  usePointsRetour({ etabId: etablissement?.id, userId: user?.id, actif: points.actif && points.participant });
  const isConsultant = user.role === 'consultant';
  // ─── Alertes configurables - Supabase (remplace DEMO_DATA) ──────
  const {
    alerts,
    unreadCount,
    dismiss: dismissAlert,
    dismissAll: dismissAllAlerts,
    markAllRead,
    loading: alertsLoading,
  } = useAlertInstances(etablissement?.id);


  // ── Messagerie de la barre du haut ─────────────────────────────
  // Même garde que la tuile et l'entrée de menu : le module Messages est dans
  // le menu de la personne. Ouvrir la messagerie referme les alertes, et
  // inversement.
  const messagerieVisible = visibleNav.some((item) => item.id === 'messages');
  const toggleNotif = () => {
    const opening = !notifOpen;
    setNotifOpen(opening);
    if (opening) setMsgOpen(false);
    if (opening && unreadCount > 0) markAllRead();
  };
  const changerMessagerie = React.useCallback((ouvert) => {
    setMsgOpen(ouvert);
    if (ouvert) setNotifOpen(false);
  }, []);
  const renderMessagerie = (btnStyle, dotStyle, iconSize) => (messagerieVisible ? (
    <MessagerieBarre
      user={user}
      etabId={etablissement?.id}
      open={msgOpen}
      onOpenChange={changerMessagerie}
      unread={badges.messages}
      shellMode={shellMode}
      onToutVoir={() => { handleSetPage('messages'); setMsgOpen(false); }}
      btnStyle={btnStyle}
      dotStyle={dotStyle}
      iconSize={iconSize}
    />
  ) : null);

  // ── Carte d'activation des alertes ─────────────────────────────
  // Un seul exemplaire : elle ouvre la page d'accueil (tableau de bord, accueil
  // d'un espace), gardée montée et masquée ailleurs pour ne pas relire à chaque
  // retour.
  const voitReservations = visibleNav.some((item) => item.id === 'previsions');
  const carteAlertes = (
    <CarteAlertes user={user} etablissement={etablissement} voitReservations={voitReservations} bas={16} />
  );
  const surAccueil = pageAffichee === espaces.pageLogo || Boolean(espaceDeLaPage(pageAffichee));

  // « accueil » est celui de l'espace ouvert (la caisse y revient par ce nom).
  const handleSetPage = (p) => setPage(p === 'accueil' && espaces.courant ? idPageEspace(espaces.courant) : p);

  const currentItem = NAV_ITEMS.find(n => n.id === currentPage);

  // Labels personnalisés globaux (module_labels table - portée tous établissements)
  // getLabelForModule(key, defaultLabel) → custom label ou defaultLabel si non défini
  const { getLabelForModule } = useModuleLabels();
  // Titre de la barre du haut : les pages hors menu (ouvertes depuis le
  // compte) ont leur propre nom, sinon elles s'affichaient « Tableau de bord ».
  const titrePage = currentItem
    ? getLabelForModule(currentItem.id, currentItem.label)
    : (PAGES_HORS_MENU[currentPage] || espaces.menu.espaces.find((e) => idPageEspace(e.id) === currentPage)?.label || libelleEspace(espaceDeLaPage(currentPage)) || 'Tableau de bord');

  // ── Organiser le menu ─────────────────────────────────────────────
  // Le rangement vit dans la page des réglages (sections « Mon menu » et
  // « Menu de l'établissement », 02.12.2026), sur tous les appareils : la
  // palette et Mon compte y mènent, sur « Mon menu ».
  const organiserMenu = React.useCallback(() => ouvrirSection('menu_perso'), []);

  // ── Mon compte (clic sur son nom) ───────────────────────────────
  // Nom enregistré depuis le panneau : affiché tout de suite par surcharge
  // locale, sans recréer auth.profile. Un nouvel objet profil relancerait toute
  // la synchro post-login (App.jsx) ; le profil réel suit au prochain
  // rechargement naturel (retour au premier plan, connexion suivante).
  const accountUser = identityOverride?.id === user.id ? { ...user, ...identityOverride } : user;
  // « Mon compte » est une section de la page des réglages : le clic sur son
  // nom ouvre la page dessus.
  const ouvrirMonCompte = React.useCallback(() => ouvrirSection('mon_compte'), []);
  // Rôle affiché sous le nom, dans la barre du haut : le libellé du rôle
  // tel que l'app le connaît (données de démarrage, complétées de moduleConfig).
  const roleDuCompte = getDemoData()?.roles?.[user.role]?.label || '';
  // Page des réglages : entrée de la palette, pour toute personne connectée
  // (peutOuvrirCompte, la garde de LegacyModuleHost) ; chacune n'y voit que ses
  // sections.
  const compteOuvrable = peutOuvrirCompte(user);
  // Rappel du code à usage unique (consultant sans facteur vérifié) : même
  // rangée que les autres bandeaux, « Activer » ouvre Mon compte.
  const rappelTotp = <TotpRappel user={user} onActiver={ouvrirMonCompte} compteOuvert={currentPage === 'compte'} />;

  // L'écran d'où vient un signalement : la page quittée pour « Bugs et idées ».
  const pageAvant = React.useRef(null);
  if (currentPage !== ENTREE_SIGNALEMENTS.id) pageAvant.current = currentPage;

  // Ce que les modules lisent de la coque (ShellContext).
  const tutoriel = useTutoriel({ page: pageAffichee, onPage: handleSetPage, userId: user?.id, donneesPretes, permise: !pleinEcran && visibleNav.some((i) => i.id === pageAffichee) });
  const shellValue = {
    mode: shellMode, visibleNav, badges, getLabelForModule,
    setPage: handleSetPage, etablissement, etablissements: etabs, setEtablissement, accountUser, pageAvant: pageAvant.current,
    pleinEcran, setPleinEcran: setPleinEcranPage,
    espaces,
    setTeteModule, hotePied,
    ouvrirTutoriel: tutoriel.ouvrir,
    lancerTutoriel: tutoriel.lancer,
    poserGestes: shellMode === 'telephone' && !pleinEcran && !teteModule ? poserGestes : null,
  };

  // ── Raccourcis clavier, palette Ctrl/⌘+K, Échap ───────────────
  const toggleSidebar = React.useCallback(() => {
    const suivant = !menuDeplieRef.current;
    writeText('sc_menu_deplie', suivant ? '1' : '0');
    setSidebarOpen(suivant);
  }, []);
  // Ctrl ou Cmd + B replie la barre fixe, ou ouvre le tiroir.
  const basculerBarre = () => {
    if (window.matchMedia('(max-width: 1000px)').matches) setTiroirOuvert((o) => !o);
    else toggleSidebar();
  };
  const togglePalette = React.useCallback((forceOpen) => {
    setHelpOpen(false);
    setPaletteOpen((o) => (forceOpen === true ? true : !o));
  }, []);
  const openHelp = React.useCallback(() => { setPaletteOpen(false); setHelpOpen(true); }, []);
  useGlobalShortcuts({
    navItems: visibleNav,
    onNavigate: handleSetPage,
    onTogglePalette: togglePalette,
    onOpenHelp: openHelp,
    onToggleSidebar: basculerBarre,
  });

  // Échap referme ce que la coque a ouvert (alertes, messagerie).
  // Les modales des modules gèrent leur propre Échap.
  React.useEffect(() => {
    if (!notifOpen && !msgOpen) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      setNotifOpen(false);
      setMsgOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [notifOpen, msgOpen]);

  // Une navigation (clic, raccourci, retour) referme les panneaux flottants.
  React.useEffect(() => {
    setNotifOpen(false);
    setMsgOpen(false);
    setHelpOpen(false);
  }, [currentPage]);

  // Un clic dans la page referme les panneaux de la barre du haut.
  const fermerPanneaux = () => {
    if (notifOpen) setNotifOpen(false);
    if (msgOpen) setMsgOpen(false);
  };

  // Défilement de <main>, seul conteneur qui défile dans la coque. Un
  // module ouvert part du haut, en-tête en vue : sans remise, il gardait le
  // défilement de la page quittée, en-tête hors de l'écran. Une page
  // retrouvée par l'historique (retour) reprend sa place : gardée montée par
  // App.jsx, elle est restée telle quelle.
  // La remise suit la page affichée et non la page demandée : la page quittée
  // reste à l'écran le temps que le module demandé charge, sans sauter en haut.
  const mainRef = React.useRef(null);
  const positionsRef = React.useRef(new Map());
  const pageAfficheeRef = React.useRef(pageAffichee);
  const pageRetrouveeRef = React.useRef(null);
  React.useEffect(() => {
    const onPop = (e) => { pageRetrouveeRef.current = e.state?.page || null; };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  // Place de la page affichée, notée quand une autre est demandée : elle est
  // encore à l'écran, le module demandé est monté masqué.
  React.useLayoutEffect(() => {
    if (mainRef.current) positionsRef.current.set(pageAfficheeRef.current, mainRef.current.scrollTop);
  }, [currentPage]);
  React.useLayoutEffect(() => {
    if (pageAfficheeRef.current === pageAffichee) return;
    pageAfficheeRef.current = pageAffichee;
    const retrouvee = pageRetrouveeRef.current === pageAffichee;
    pageRetrouveeRef.current = null;
    if (mainRef.current) mainRef.current.scrollTop = retrouvee ? (positionsRef.current.get(pageAffichee) || 0) : 0;
  }, [pageAffichee]);

  // La palette ouvre les modules, l'accueil de chaque espace, et la page des
  // réglages en fin de liste pour qui peut l'ouvrir.
  const paletteNav = React.useMemo(() => {
    const liste = [...visibleNav, ...espaces.menu.espaces.map((e) => ({ id: idPageEspace(e.id), label: e.label, rattacheA: 'dashboard' }))];
    return compteOuvrable ? [...liste, ENTREE_TUTORIELS, ENTREE_SIGNALEMENTS, ENTREE_COMPTE] : liste;
  }, [visibleNav, compteOuvrable, espaces.menu]);
  const paletteEntries = React.useMemo(() => (paletteOpen ? buildPaletteEntries({
    navItems: paletteNav,
    getLabel: getLabelForModule,
    currentPage,
    onNavigate: handleSetPage,
    etabs,
    currentEtabId: etablissement?.id,
    onSelectEtab: setEtablissement,
    isDark,
    onToggleTheme: toggleTheme,
    onOpenHelp: openHelp,
    onBack: goBack,
    canGoBack,
    onOrganize: organiserMenu,
  }) : []), [paletteOpen, paletteNav, currentPage, etabs, etablissement?.id, isDark, canGoBack, isConsultant, organiserMenu]);

  const shortcutsLayer = (
    <>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} entries={paletteEntries} />
      <ShortcutsHelp open={helpOpen} onClose={() => setHelpOpen(false)} touch={isEdgeSwipeEnabled()} />
      <EdgeSwipeBack onRootSwipe={() => setTiroirOuvert(true)} />
    </>
  );

  // ── Bandeau alerte token POS expiré ────────────────────────────
  // Visible uniquement pour consultant / patron / resp_cuisine.
  // Les rôles cuisinier, serveur, hôte ne voient JAMAIS ce bandeau.
  const POS_BANNER_ROLES = ['consultant', 'patron', 'resp_cuisine'];
  const bannerEnabled = POS_BANNER_ROLES.includes(user?.role);
  const { unhealthy: posUnhealthy, hasIssue: posHasIssue, loading: posLoading } =
    usePosConnectionHealth({ enabled: bannerEnabled });
  const showPosBanner = bannerEnabled && !posLoading && posHasIssue;
  const handleReconnect = () => handleSetPage('parametres');

  // ── Logo de l'établissement (section Logo des réglages, consultant) ──
  const handleLogoUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      notifyLegacy('Choisissez une image au format PNG, JPG ou SVG.', 'warning');
      return;
    }
    if (file.size > 500 * 1024) {
      notifyLegacy('Votre image dépasse 500 Ko. Choisissez-en une plus légère.', 'warning');
      return;
    }
    if (!etablissement?.id) {
      notifyLegacy('Choisissez un établissement pour continuer.', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = async ev => {
      const dataUrl = ev.target.result;
      // 1. On met à jour la DB (synchronisé multi-device)
      if (legacySB) {
        try {
          await legacySB.db.updateEtablissementLogo(etablissement.id, dataUrl);
          notifyLegacy('Logo mis à jour pour ' + etablissement.nom, 'success');
        } catch (err) {
          notifyLegacy(`Nous n’avons pas pu enregistrer le logo. ${messageErreur(err, 'logo')}`, 'error');
          return;
        }
      }
      // 2. Petit delay puis le realtime de etablissements va rafraîchir l'UI naturellement.
      // Pas besoin de setState manuel : le subscribe sur 'etablissements' va déclencher la mise à jour.
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleLogoRemove = async () => {
    if (!etablissement?.id) return;
    if (!confirmLegacy(`Voulez-vous revenir au logo Jouanet par défaut pour ${etablissement.nom} ?`)) return;
    if (legacySB) {
      try {
        await legacySB.db.updateEtablissementLogo(etablissement.id, null);
      } catch (err) {
        notifyLegacy(`Nous n’avons pas pu supprimer le logo. ${messageErreur(err, 'logo')}`, 'error');
        return;
      }
    }
    removeStorageKeys(['sc_app_logo']) // nettoyage legacy
  };

  // Ce que la page des réglages reçoit de la coque (sections Mon compte,
  // Ordre du menu, Logo) : les mêmes gestes que la fenêtre Mon compte, le menu
  // du logo et la palette, sous les mêmes gardes (gardesCoque.js).
  shellValue.reglages = {
    compte: {
      onSaved: (updated) => setIdentityOverride({
        id: updated.id, prenom: updated.prenom, nom: updated.nom, avatar: updated.avatar,
      }),
      onChangePassword: () => setPasswordModalOpen(true),
      onLogout,
    },
    organiserMenu,
    // Menu déplié (section Menu et gestes) : le même état que le bouton de la
    // barre latérale ; la coque reste seule à écrire sc_menu_deplie.
    menu: tactile ? null : { deplie: sidebarOpen, basculer: toggleSidebar },
    logo: peutChangerLogo(user.role, shellMode)
      ? { url: appLogo, nom: etablissement?.nom || '', onUpload: handleLogoUpload, onRemove: handleLogoRemove }
      : null,
  };

  // ─── Panneau des alertes ─────────────────────────────────────────
  // panelStyle : la place du panneau ; le reste est dans app.css (.cloche).
  const handleAlertClick = async (alert) => {
    await dismissAlert(alert.id);
    setNotifOpen(false);
    if (alert.link_module) navigateToPage(alert.link_module);
  };
  // Plan 15, lot 5 : une alerte de la cuisine (relevé HACCP manquant, pertes
  // élevées) se transmet à la brigade en une touche : le fil Cuisine de
  // Messages s'ouvre avec le texte de l'alerte en brouillon, à relire avant
  // l'envoi. Seulement pour qui voit les Messages.
  const alertePourCuisine = (alert) => messagerieVisible && ['haccp', 'pertes'].includes(alert.link_module);
  const prevenirEquipe = (alert) => {
    setNotifOpen(false);
    ouvrirFilEquipe({ canal: 'cuisine', texte: [alert.title, alert.message].filter(Boolean).join(' : ') });
  };

  // Une alerte par ligne. Le point dit la gravité, la croix
  // efface l'alerte sans ouvrir son module.
  const TON_ALERTE = { critical: 'danger', info: 'info' };
  const renderAlertPanel = (panelStyle) => (
    <div className="cloche" style={panelStyle}>
      <div className="cloche-tete">
        <h2 className="groupe-titre"><Compte titre="Alertes" n={alerts.length || null} /></h2>
        {alerts.length > 0 && <Btn onClick={dismissAllAlerts}>Tout effacer</Btn>}
      </div>
      {alertsLoading && <p className="phrase">Chargement…</p>}
      {!alertsLoading && alerts.length === 0 && <p className="phrase">Vous n’avez aucune alerte active.</p>}
      {alerts.map((alert) => (
        <div key={alert.id} className="cloche-ligne">
          <button type="button" className="cloche-ouvrir" onClick={() => handleAlertClick(alert)}>
            <Etat ton={TON_ALERTE[alert.severity] || 'warning'}>{alert.title}</Etat>
            <span className="cloche-texte">{alert.message}</span>
            <span className="cloche-texte">{formatRelativeTime(alert.created_at)}</span>
          </button>
          <button type="button" className="picto" onClick={() => dismissAlert(alert.id)} aria-label="Effacer cette alerte" title="Effacer cette alerte">
            <X size={18} strokeWidth={2} aria-hidden="true" />
          </button>
          {alertePourCuisine(alert) && (
            <div className="cloche-geste" data-prevenir-equipe="">
              <Btn onClick={() => prevenirEquipe(alert)}>Prévenir l’équipe</Btn>
            </div>
          )}
        </div>
      ))}
    </div>
  );

  // ════════════════════════════════
  // LA COQUE : les quatre espaces, du téléphone à l'ordinateur
  // ════════════════════════════════
  // Le compte et les réglages sont au pied de la barre latérale,
  // l'établissement en haut. Le tableau de bord et les outils du consultant ne
  // sont dans aucun espace : boutons de la barre du haut, rangés dans le menu
  // « Plus d'options » au téléphone.
  const telephone = shellMode === 'telephone';
  const bouton = tactile ? mls : ls;
  const taille = tactile ? 20 : 18;
  const globaux = espaces.menu.globaux.filter((i) => i.id !== 'messages');
  const recherche = { id: 'recherche', label: 'Aller à un module', Icone: Search, onClick: () => togglePalette(true) };
  const outils = (
    <>
      {showPosBanner && tactile ? <PosTokenAlertBanner unhealthy={posUnhealthy} onReconnect={handleReconnect} variant="pill" /> : null}
      {telephone ? null : (
        <>
          <button type="button" className="app-bar-btn" style={bouton.iconBtn} onClick={(e) => { e.stopPropagation(); togglePalette(true); }} aria-label="Aller à un module" aria-keyshortcuts={MOD_LABEL === '⌘' ? 'Meta+K' : 'Control+K'} title={`Aller à… (${MOD_LABEL} K)`}>
            <Search size={taille} strokeWidth={2} aria-hidden="true" />
          </button>
          {tutoriel.ouvrir && (
            <button type="button" className="app-bar-btn" data-tuto="ouvrir" style={bouton.iconBtn} onClick={(e) => { e.stopPropagation(); fermerPanneaux(); tutoriel.ouvrir(); }} aria-label="Tutoriel" title="Tutoriel">
              <GraduationCap size={taille} strokeWidth={2} aria-hidden="true" />
            </button>
          )}
          {globaux.map((item) => {
            const Icone = getModuleIcon(item.id);
            const nom = getLabelForModule(item.id, item.label);
            return (
              <button key={item.id} type="button" className="app-bar-btn" data-module-id={item.id} style={bouton.iconBtn} onClick={(e) => { e.stopPropagation(); handleSetPage(item.id); }} aria-label={nom} title={nom} aria-current={currentPage === item.id ? 'page' : undefined}>
                <Icone size={taille} strokeWidth={2} aria-hidden="true" />
              </button>
            );
          })}
          {isConsultant && (
            <button type="button" className="app-bar-btn" style={bouton.iconBtn} onClick={(e) => { e.stopPropagation(); ouvrirVueRole(); }} aria-label="Voir l’application en tant que" title="Voir l’application en tant que">
              <Eye size={taille} strokeWidth={2} aria-hidden="true" />
            </button>
          )}
          <LanguageToggle compact etablissementId={etablissement?.id || null} />
          <button type="button" className="app-bar-btn" style={bouton.iconBtn} onClick={(e) => { e.stopPropagation(); toggleTheme(); }} aria-label={isDark ? 'Mode clair' : 'Mode sombre'} title={isDark ? 'Mode clair' : 'Mode sombre'}>
            {isDark ? <Sun size={taille} strokeWidth={2} aria-hidden="true" /> : <Moon size={taille} strokeWidth={2} aria-hidden="true" />}
          </button>
        </>
      )}
      {renderMessagerie(bouton.iconBtn, bouton.notifDot, taille)}
      <button type="button" className="app-bar-btn" style={bouton.iconBtn} onClick={(e) => { e.stopPropagation(); toggleNotif(); }} aria-label={unreadCount > 0 ? `Alertes (${unreadCount} non lues)` : 'Alertes'} aria-expanded={notifOpen} title="Alertes">
        <Bell size={taille} strokeWidth={2} aria-hidden="true" />
        {unreadCount > 0 && <div style={bouton.notifDot}>{unreadCount}</div>}
      </button>
      {notifOpen && renderAlertPanel(mls.notifPanel)}
      {telephone ? (
        <MenuAffichage
          etablissementId={etablissement?.id || null}
          isDark={isDark}
          onToggleTheme={toggleTheme}
          style={bouton.iconBtn}
          page={pageAffichee}
          lireGestes={() => [gestesModule.gestes, gestesModule.regler].flatMap((d) => d?.lire() || [])}
          entrees={[...(tutoriel.ouvrir ? [{ id: 'tutoriel', label: 'Tutoriel de cet écran', Icone: GraduationCap, onClick: tutoriel.ouvrir }] : []), recherche, ...globaux.map((item) => ({ id: item.id, label: getLabelForModule(item.id, item.label), Icone: getModuleIcon(item.id), onClick: () => handleSetPage(item.id) })), ...(isConsultant ? [{ id: 'vue-role', label: "Voir l’application en tant que", Icone: Eye, onClick: ouvrirVueRole }] : []), { id: ENTREE_TUTORIELS.id, label: ENTREE_TUTORIELS.label, Icone: getModuleIcon(ENTREE_TUTORIELS.id), onClick: () => handleSetPage(ENTREE_TUTORIELS.id) }, { id: ENTREE_SIGNALEMENTS.id, label: ENTREE_SIGNALEMENTS.label, Icone: getModuleIcon(ENTREE_SIGNALEMENTS.id), onClick: () => handleSetPage(ENTREE_SIGNALEMENTS.id) }]}
        />
      ) : null}
      <ChangerDePersonne compact={telephone} style={{ marginLeft: 6 }} />
    </>
  );
  return (
    <ShellProvider value={shellValue}>
    <IndicateursPointsProvider etabId={etablissement?.id} userId={user?.id} actif={points.actif && points.participant}>
    <CoqueEspaces
      espaces={espaces}
      deplie={sidebarOpen}
      onDeplier={toggleSidebar}
      repliForce={shellMode === 'tablette' && PAGES_PLEINE_LARGEUR.has(pageAffichee)}
      tiroirOuvert={tiroirOuvert}
      onTiroir={setTiroirOuvert}
      page={currentPage}
      onPage={handleSetPage}
      titre={titrePage}
      beta={currentPage === 'caisse'}
      surtitre={<EtabSwitcher title={titrePage} beta={currentPage === 'caisse'} etabs={etabs} current={etablissement} onSelect={setEtablissement} />}
      tactile={tactile}
      telephone={telephone}
      teteModule={teteModule}
      onHotePied={setHotePied}
      aLire={unreadCount > 0 || badges.messages > 0}
      pleinEcran={pleinEcran}
      outils={outils}
      barre={{
        getLabel: getLabelForModule, badges, etabs, etablissement, onEtablissement: setEtablissement,
        personne: accountUser, role: roleDuCompte, onCompte: ouvrirMonCompte,
      }}
      bandeaux={(
        <>
          {showPosBanner && !tactile ? <PosTokenAlertBanner unhealthy={posUnhealthy} onReconnect={handleReconnect} /> : null}
          <OfflineBanner />
          <HomeScreenIconBanner />
          <DemenagementJouanet />
          {rappelTotp}
          <InvitationTutoriel tutoriel={tutoriel} />
        </>
      )}
      racine={{ 'data-jouanet-verre': fond.mode, style: fond.style }}
      onFond={tactile ? undefined : fermerPanneaux}
      mainRef={mainRef}
      mainProps={tactile
        ? { style: PAGES_BORD_A_BORD.has(pageAffichee) ? mls.contentBord : mls.content, className: 'mobile-module-content', 'data-marge': PAGES_MARGE_SERREE.has(pageAffichee) ? 'serree' : undefined, onClick: fermerPanneaux }
        : { style: styleContenu(pageAffichee) }}
      apres={<>{passwordModal}{shortcutsLayer}</>}
    >
      <div hidden={!surAccueil} style={PAGES_BORD_A_BORD.has(pageAffichee) ? ls.dansLaMarge : undefined}>{carteAlertes}</div>
      {children}
    </CoqueEspaces>
    <PopupPoints actif={points.actif && points.participant} />
    <Nouveautes user={user} etablissement={etablissement} donneesPretes={donneesPretes} page={currentPage} modules={visibleNav} points={points} pointsAttendus={perms.points !== false} />
    <HoteTutoriel tutoriel={tutoriel} />
    </IndicateursPointsProvider>
    </ShellProvider>
  );
}

const ls = {
  // Les boutons du header : même cible de 44 px, le picto dans un cercle de
  // 40 px à la couleur des cartes (fond, retrait et survol : .app-bar-btn dans
  // app.css), comme le sélecteur de langue compact.
  iconBtn: { width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, background: 'none', border: 'none', borderRadius: 'var(--r-full)', color: 'var(--text2)', cursor: 'pointer', position: 'relative', padding: 0 },
  // Compteur d'alertes : une seule forme, ordinateur et téléphone (pilule qui
  // s'élargit au-delà de 9).
  notifDot: { position: 'absolute', top: 4, right: 4, background: 'var(--danger-fill)', color: 'var(--on-danger)', fontSize: 'var(--t1)', fontWeight: 'var(--g3)', minWidth: 16, height: 16, padding: '0 4px', boxSizing: 'border-box', borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1 },
  // minHeight 0 : sans lui <main> prend la hauteur de son contenu et ne défile pas.
  // La marge de page est le jeton --marge (app.css), lu ici et par la coque
  // tactile seulement, jamais par un module. Le haut démarre sous le header
  // (padding = header + marge). Un élément position: sticky des modules
  // s'arrête sous le padding de son conteneur de défilement : leurs top: 0
  // retombent donc une marge sous le header.
  // scroll-padding : « faire défiler jusqu'à » ne cache pas la cible sous lui.
  // Les quatre côtés en propriétés longues, mêmes clés que contentCentre :
  // passer de l'un à l'autre ne change que des valeurs (un raccourci padding
  // à côté d'un paddingLeft retiré au changement de page perdrait le côté).
  content: {
    flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', maxWidth: '100%',
    paddingTop: 'calc(var(--app-header-h) + var(--marge))', '--haut-page': 'var(--marge)', paddingBottom: 'var(--marge)', '--bas-page': 'var(--marge)',
    paddingLeft: 'var(--marge)', paddingRight: 'var(--marge)',
    scrollPaddingTop: 'var(--app-header-h)',
  },
};
// --bord-page : la marge de la page, en vw, la même valeur quel que soit
// l'élément qui la lit ; --largeur-menu est posée par la coque.
// --debord : ce qu'un bandeau déborde de son contenu pour toucher les deux
// bords de l'écran (app.css, « Bandeaux »). Toujours la marge, jamais plus : une
// case de grille en fait son retrait, et une marge qui grandit avec l'écran lui
// mangeait son texte. Au-delà de 1920 px, les bandeaux gardent donc la largeur
// de la colonne, centrée.
const BORD_CENTRE = `max(var(--marge), calc((100vw - var(--largeur-menu, 0px) - ${LARGEUR_CONTENU}px) / 2))`;
ls.contentCentre = {
  ...ls.content,
  '--bord-page': BORD_CENTRE, '--debord': 'var(--marge)', '--pan-haut': '22px',
  paddingLeft: 'var(--bord-page)', paddingRight: 'var(--bord-page)',
};
ls.contentPlein = { ...ls.content, '--bord-page': 'var(--marge)', '--debord': 'var(--bord-page)', '--pan-haut': '22px' };
// Bord à bord : ces pages posent elles-mêmes leurs bandeaux, <main> n'a plus de
// marge de côté.
ls.contentBord = { ...ls.content, paddingLeft: 0, paddingRight: 0, '--bord-page': BORD_CENTRE, '--debord': '0px', '--pan-haut': '22px', '--bord-haut': 'var(--marge)', '--bord-bas': 'var(--marge)' };
ls.dansLaMarge = { '--debord': 'var(--bord-page)', paddingLeft: 'var(--bord-page)', paddingRight: 'var(--bord-page)' };
const styleContenu = (page) => (PAGES_BORD_A_BORD.has(page) ? ls.contentBord : PAGES_PLEINE_LARGEUR.has(page) ? ls.contentPlein : ls.contentCentre);

// ═══════════════════════════════════════════════════════════════
// Tablette et téléphone : styles
// ═══════════════════════════════════════════════════════════════
const mls = {
  iconBtn: { width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, background: 'none', border: 'none', borderRadius: 'var(--r-full)', color: 'var(--text)', cursor: 'pointer', position: 'relative', padding: 0 },
  notifDot: { position: 'absolute', top: 6, right: 6, background: 'var(--danger-fill)', color: 'var(--on-danger)', fontSize: 'var(--t1)', fontWeight: 'var(--g3)', minWidth: 16, height: 16, padding: '0 4px', boxSizing: 'border-box', borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1 },
  notifPanel: { position: 'absolute', right: 0, top: 44, maxHeight: 'min(70vh, 560px)', zIndex: 100 },

  // minHeight 0 : sans lui, la taille minimale automatique d'un élément flex
  // vaut la hauteur de son contenu, <main> déborde la coque et ne défile pas.
  // Le haut démarre sous le header « verre » (voir ls.content). Marge de page :
  // le jeton --marge, que la feuille ramène à 14 px au téléphone et sur les
  // pages de PAGES_MARGE_SERREE (.mobile-module-content, app.css) ; le haut
  // et le bas gardent alors leurs 16 et 24 px d'avant.
  content: {
    flex: 1, minHeight: 0,
    paddingTop: 'calc(var(--app-header-h) + max(16px, var(--marge)))', '--haut-page': 'max(16px, var(--marge))', paddingBottom: 'max(24px, var(--marge))', '--bas-page': 'max(24px, var(--marge))',
    '--bord-page': 'var(--marge)', '--debord': 'var(--bord-page)', '--pan-haut': '18px',
    paddingLeft: 'var(--marge)', paddingRight: 'var(--marge)',
    overflowY: 'auto', overflowX: 'hidden', maxWidth: '100%',
    scrollPaddingTop: 'var(--app-header-h)',
  },
};
mls.contentBord = { ...mls.content, paddingLeft: 0, paddingRight: 0, '--debord': '0px', '--bord-haut': 'max(16px, var(--marge))', '--bord-bas': 'max(24px, var(--marge))' };
