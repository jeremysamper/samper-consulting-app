import React from 'react';
import { useApparenceCompte } from '../components/apparence/ContexteApparence.jsx';
import { apparenceCoque } from '../components/apparence/fond.mjs';
import '../components/apparence/apparence.css';
import { navItems as NAV_ITEMS, ENTREE_COMPTE, peutOuvrirCompte, pageAccueil } from '../modules/moduleConfig.js';
import { getDemoData } from '../data/demoData.js';
import { useTheme } from '../hooks/useTheme.js';
import usePiluleGlissante from '../hooks/usePiluleGlissante.js';
import { useModuleLabels } from '../hooks/useModuleLabels.js';
import { useAlertInstances } from '../hooks/useAlertInstances.js';
import { useVisibleNav } from '../hooks/useVisibleNav.js';
import { usePointsRetour } from '../modules/points/usePointsRetour.js';
import { IndicateursPointsProvider } from '../modules/points/IndicateursPoints.jsx';
import PopupPoints from '../modules/points/PopupPoints.jsx';
import Nouveautes from '../components/nouveautes/Nouveautes.jsx';
import { usePosConnectionHealth } from '../hooks/usePosConnectionHealth.js';
import SamperMark from '../components/brand/SamperMark.jsx';
import PosTokenAlertBanner from '../components/PosTokenAlertBanner.jsx';
import OfflineBanner from '../components/OfflineBanner.jsx';
import HomeScreenIconBanner from '../components/HomeScreenIconBanner.jsx';
import DemenagementJouanet from '../components/DemenagementJouanet.jsx';
import LanguageToggle from '../components/LanguageToggle.jsx';
import MenuAffichage from '../components/nav/MenuAffichage.jsx';
import ChangePasswordModal from '../modules/auth/ChangePasswordModal.jsx';
import EdgeSwipeBack, { isEdgeSwipeEnabled } from '../components/EdgeSwipeBack.jsx';
import { CommandPalette, ShortcutsHelp, MOD_LABEL, buildPaletteEntries, useGlobalShortcuts } from '../components/shortcuts/KeyboardShortcuts.jsx';
import { Bell, Eye, House, Moon, PanelLeftClose, PanelLeftOpen, Pencil, Search, Settings, Sun, X } from 'lucide-react';
import { useCanGoBack } from '../hooks/useBackLayer.js';
import { goBack, goHome as goHomeHistory } from '../services/historyNav.js';
import EtabSwitcher from '../components/nav/EtabSwitcher.jsx';
import AccountButton from '../components/nav/AccountButton.jsx';
import ChangerDePersonne from '../components/nav/ChangerDePersonne.jsx';
import TotpRappel from '../components/nav/TotpRappel.jsx';
import { peutChangerLogo, regleLaCoque } from '../components/nav/gardesCoque.js';
import MessagerieBarre from '../components/nav/MessagerieBarre.jsx';
import CarteAlertes from '../components/CarteAlertes.jsx';
import { ShellProvider } from './ShellContext.js';
import CoqueEspaces from './CoqueEspaces.jsx';
import { getModuleIcon } from '../modules/moduleIcons.js';
import { ouvrirVueRole } from '../services/vueRole.js';
import { espaceDeLaPage, idPageEspace, libelleEspace } from '../utils/espaces.js';
import { navigateToPage, ouvrirCompte as ouvrirSection, ouvrirFilEquipe } from '../services/navigationService.js';
import { Btn, Compte, Etat } from '../components/ui/index.jsx';
import { confirmLegacy, notifyLegacy, readLegacyStorage, writeLegacyStorage } from '../legacy/legacyApi.js';
import { readJson, readText, removeStorageKeys, writeText } from '../utils/storage.js';
import MenuCategories, { stylesBarre } from '../components/nav/MenuCategories.jsx';
import { useCategorieOuverte } from '../hooks/useCategorieOuverte.js';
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

// Barre latérale de la tablette, dans les deux orientations (26.11.2026, à la
// demande de Jérémy : plus de grille de modules sur la tablette) : tous les
// modules de la personne, rangés dans les cinq catégories du menu de
// l'ordinateur (01.12.2026 : un cercle par catégorie, qui déplie ses modules
// juste dessous, une catégorie à la fois), un cercle et son libellé court
// chacun, la liste qui défile ;
// les Réglages au pied, toujours en vue. Le passe du KDS et la caisse ne la
// portent pas : ils gardent toute la largeur (une colonne de moins retirerait
// des bons au KDS, des tables au plan). Le plein écran de la caisse retire en
// plus la barre du haut. La grille des modules (bouton Accueil) non plus :
// elle montre déjà tous les modules.
// La borne de pointage est rendue hors de la coque (main.jsx).
const LARGEUR_RACCOURCIS = 88;
const PAGES_SANS_RACCOURCIS = new Set(['kds', 'caisse', 'accueil']);
// Tablette : les modules du service sont des pilules de la barre du haut, à
// côté de l'Accueil, et quittent la barre latérale. Toujours en vue, sur le
// KDS et la caisse aussi, qui n'ont pas de barre latérale.
const MODULES_BARRE_HAUT = ['kds', 'caisse'];

// Pages hors navItems : réservées au consultant (ouvertes depuis le compte),
// la mise en route (widget du tableau de bord) et la page d'accueil de la
// coque tactile.
const PAGES_HORS_MENU = { factures: 'Factures', parametres: 'Paramètres', roles: 'Rôles et accès', compte: 'Réglages', accueil: 'Accueil', demarrage: 'Mise en route', briefing: 'Briefing du service', pointage: 'Planning & Pointage', faq: 'Aide' };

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
  // Tablette et téléphone partagent la coque tactile (page d'accueil, bouton
  // Accueil) ; l'ordinateur garde barre latérale et raccourcis.
  const tactile = shellMode !== 'ordinateur';
  const apparence = useApparenceCompte();
  const fond = apparence ? apparenceCoque(apparence.choix) : {};
  // Barre latérale : la tablette, jamais le téléphone ; elle suit la page
  // affichée, comme la marge de page.
  // Plein écran demandé par un module (la caisse, setPleinEcran du
  // ShellContext) : la coque retire sa barre du haut, ses raccourcis et le
  // menu de l'ordinateur tant que la page qui l'a demandé est à l'écran. Le
  // module reste monté au même endroit de l'arbre : rien ne se recharge.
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
  const avecRaccourcis = shellMode === 'tablette' && !pleinEcran && !PAGES_SANS_RACCOURCIS.has(pageAffichee);
  const { isDark, toggleTheme } = useTheme();
  const legacySB = dbService.getBridge();
  const DEMO_DATA = getDemoData();
  const scRead = readLegacyStorage;
  const scWrite = writeLegacyStorage;
  const setEtablissement = (nextEtablissement) => {
    if (!nextEtablissement?.id) return;
    onSelectEtablissement?.(nextEtablissement.id);
  };
  // Barre latérale (ordinateur) : reste ouverte tant que l'utilisateur ne la
  // replie pas lui-même ; un passage transitoire par la coque tactile (iPad
  // qui change de pointeur) ne la touche pas.
  // Menu de l'ordinateur : un rail d'icônes par défaut, déplié en menu à
  // libellés par le bouton de la barre du haut (ou Ctrl/Cmd + B). Le choix est
  // gardé sur le poste (sc_menu_deplie) ; seul ce bouton l'écrit.
  const [sidebarOpen, setSidebarOpen] = React.useState(() => readText('sc_menu_deplie', '0') === '1');
  const menuDeplieRef = React.useRef(sidebarOpen);
  menuDeplieRef.current = sidebarOpen;
  const [notifOpen, setNotifOpen] = React.useState(false);
  const [msgOpen, setMsgOpen] = React.useState(false);
  const [logoHover, setLogoHover] = React.useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = React.useState(false);
  const [identityOverride, setIdentityOverride] = React.useState(null);
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const [helpOpen, setHelpOpen] = React.useState(false);
  const canGoBack = useCanGoBack();

  // Modale « changer mon mot de passe » : rendue à l'identique dans la coque
  // mobile et la coque desktop, qui ont deux arbres de rendu séparés.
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

  const etabs = user.etablissementIds?.length ? etabsAll.filter(e => user.etablissementIds.includes(e.id)) : etabsAll;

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

  // Modules visibles, rangés par catégorie, avec leurs badges : useVisibleNav
  // (filtres de rôle et d'établissement, menu rangé par la maison ou par la
  // personne). La page d'accueil tactile lit la même liste par ShellContext.
  // espaces : les quatre espaces de travail, quand l'établissement les a
  // allumés (CoqueEspaces) ; sinon rien ne change.
  const { visibleNav, menu, espaces, badges, points } = useVisibleNav({ user, etablissement, perms, telephone: shellMode === 'telephone', page: currentPage, pret: donneesPretes });
  React.useEffect(() => {
    if (!espaces.repli) return;
    remplacerPage?.(espaces.repli === 'ancien' ? pageAccueil(etablissement, perms, shellMode) : espaces.repli);
  }, [espaces.repli]);
  const [tiroirOuvert, setTiroirOuvert] = React.useState(false);
  // Catégorie dépliée du menu, une à la fois, partagée par les trois menus et
  // l'accueil tactile (ShellContext).
  const { ouverte: categorieOuverte, basculer: basculerCategorie } = useCategorieOuverte(currentPage, menu);
  // Pilules de la barre du haut (tablette) : les modules de MODULES_BARRE_HAUT
  // que la personne a dans son menu ; la barre latérale ne les répète pas.
  const modulesBarreHaut = shellMode === 'tablette'
    ? MODULES_BARRE_HAUT.map((id) => visibleNav.find((item) => item.id === id)).filter(Boolean)
    : [];
  const menuRaccourcis = React.useMemo(() => (modulesBarreHaut.length
    ? {
      tete: menu.tete,
      categories: menu.categories
        .map((categorie) => ({ ...categorie, items: categorie.items.filter((item) => !MODULES_BARRE_HAUT.includes(item.id)) }))
        .filter((categorie) => categorie.items.length > 0),
    }
    : menu), [menu, modulesBarreHaut.length]);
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
  // Un seul exemplaire : l'accueil du téléphone la pose sous son en-tête
  // (ShellContext) ; à l'ordinateur et à la tablette elle ouvre la page
  // d'accueil de l'établissement (tableau de bord, sinon premier module),
  // gardée montée et masquée ailleurs pour ne pas relire à chaque retour.
  const voitReservations = visibleNav.some((item) => item.id === 'previsions');
  const carteAlertes = (
    <CarteAlertes user={user} etablissement={etablissement} voitReservations={voitReservations} bas={shellMode === 'telephone' && !espaces.actif ? 0 : 16} />
  );
  const surAccueilOrdinateur = espaces.actif
    ? pageAffichee === 'dashboard' || Boolean(espaceDeLaPage(pageAffichee))
    : pageAffichee === 'accueil' || pageAffichee === pageAccueil(etablissement, perms, 'ordinateur');

  // Avec les espaces, « accueil » est celui de l'espace ouvert (la caisse y
  // revient par ce nom).
  const handleSetPage = (p) => setPage(p === 'accueil' && espaces.actif && espaces.courant ? idPageEspace(espaces.courant) : p);
  // Bouton Accueil et glissé depuis le bord (coque tactile) : retour à
  // l'entrée « accueil » déjà dans l'historique, sinon nouvelle entrée.
  const goHome = () => goHomeHistory('accueil', () => handleSetPage('accueil'));

  const currentItem = NAV_ITEMS.find(n => n.id === currentPage);

  // Labels personnalisés globaux (module_labels table - portée tous établissements)
  // getLabelForModule(key, defaultLabel) → custom label ou defaultLabel si non défini
  const { getLabelForModule } = useModuleLabels();
  // Titre de la barre du haut : les pages hors menu (ouvertes depuis le
  // compte) ont leur propre nom, sinon elles s'affichaient « Tableau de bord ».
  const titrePage = currentItem
    ? getLabelForModule(currentItem.id, currentItem.label)
    : (PAGES_HORS_MENU[currentPage] || libelleEspace(espaceDeLaPage(currentPage)) || 'Tableau de bord');

  // ── Organiser le menu ─────────────────────────────────────────────
  // Le rangement vit dans la page des réglages (sections « Mon menu » et
  // « Menu de l'établissement », 02.12.2026), sur tous les appareils : la
  // palette et Mon compte y mènent, sur « Mon menu ».
  const organiserMenu = React.useCallback(() => ouvrirSection('menu_perso'), []);

  // ── Liste des modules, seul contenu du milieu de la barre ────────
  // Les cinq catégories (MenuCategories) : menu de l'ordinateur (variante
  // ordinateur, une structure pour le rail et le menu déplié) ou barre de la
  // tablette (variante barre). Page « accueil » sur ordinateur (iPad passé de
  // tactile à clavier) : elle affiche le tableau de bord, c'est lui qui est
  // surligné.
  const renderMenu = (variante, menuAffiche = menu, deplie = false) => (
    <MenuCategories
      variante={variante}
      menu={menuAffiche}
      currentPage={currentPage}
      onNavigate={handleSetPage}
      getLabel={getLabelForModule}
      badges={badges}
      ouverte={categorieOuverte}
      basculer={basculerCategorie}
      deplie={deplie}
    />
  );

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
  const renderAccountButton = (variant, style) => (
    <AccountButton
      user={accountUser}
      variant={variant}
      role={variant === 'barre' ? roleDuCompte : ''}
      onOpen={ouvrirMonCompte}
      style={style}
    />
  );
  // Page des réglages : bouton sur la ligne de « Mon compte », entrée de la
  // palette et de l'accueil tactile, pour toute personne connectée
  // (peutOuvrirCompte, la garde de LegacyModuleHost) ; chacune n'y voit que ses
  // sections.
  const compteOuvrable = peutOuvrirCompte(user);
  const ouvrirCompte = compteOuvrable ? () => handleSetPage('compte') : null;
  // Rappel du code à usage unique (consultant sans facteur vérifié) : même
  // rangée que les autres bandeaux, « Activer » ouvre Mon compte.
  const rappelTotp = <TotpRappel user={user} onActiver={ouvrirMonCompte} compteOuvert={currentPage === 'compte'} />;

  // Ce que la page d'accueil tactile lit (ShellContext) : la même liste de
  // modules et les mêmes badges que la barre latérale, le compte, la navigation.
  const shellValue = {
    mode: shellMode, visibleNav, menu, categorieOuverte, basculerCategorie, badges, getLabelForModule,
    setPage: handleSetPage, etablissement, etabs, accountUser,
    openAccount: ouvrirMonCompte,
    openCompte: ouvrirCompte, compteActif: currentPage === 'compte',
    carteAlertes: shellMode === 'telephone' ? carteAlertes : null,
    pleinEcran, setPleinEcran: setPleinEcranPage,
    espaces: espaces.actif ? espaces : null,
    setTeteModule, hotePied,
    poserGestes: espaces.actif && shellMode === 'telephone' && !pleinEcran && !teteModule ? poserGestes : null,
  };

  // ── Raccourcis clavier, palette Ctrl/⌘+K, Échap ───────────────
  const toggleSidebar = React.useCallback(() => {
    const suivant = !menuDeplieRef.current;
    writeText('sc_menu_deplie', suivant ? '1' : '0');
    setSidebarOpen(suivant);
  }, []);
  // Coque des espaces : Ctrl ou Cmd + B replie la barre fixe, ou ouvre le tiroir.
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
    onToggleSidebar: espaces.actif ? basculerBarre : tactile ? null : toggleSidebar,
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

  // Défilement de <main>, seul conteneur qui défile dans les trois coques. Un
  // module ouvert part du haut, en-tête en vue : sans remise, il gardait le
  // défilement de la page quittée (accueil tactile défilé, en-tête hors de
  // l'écran). Une page retrouvée par l'historique (retour, bouton Accueil)
  // reprend sa place : gardée montée par App.jsx, elle est restée telle quelle.
  // La remise suit la page affichée et non la page demandée : la page quittée
  // reste à l'écran le temps que le module demandé charge, sans sauter en haut.
  // Mouvement de la coque : la pilule du menu glisse vers l'entrée choisie
  // (.mvt-pilule et .sc-nav-pilule, app.css). Posé avant le retour de la
  // coque tactile, qui n'a pas de menu : ses références restent vides.
  const navRef = React.useRef(null);
  const navPiluleRef = React.useRef(null);
  usePiluleGlissante(navRef, navPiluleRef, {
    // Le module ouvert, ou la catégorie repliée qui le contient.
    selecteur: '.sc-nav-item[aria-current="page"], .sc-nav-categorie[data-actif-replie]',
    cle: currentPage,
    forme: `${sidebarOpen}|${visibleNav.length}|${tactile}|${categorieOuverte}`,
  });
  // Barre latérale de la tablette : les catégories du menu de l'ordinateur, la
  // même pilule qui glisse, posée sur le cercle du module ouvert ou sur celui
  // de sa catégorie repliée.
  const raccourcisRef = React.useRef(null);
  const raccourcisPiluleRef = React.useRef(null);
  usePiluleGlissante(raccourcisRef, raccourcisPiluleRef, {
    selecteur: '.sc-raccourci[aria-current="page"] .sc-raccourci-cercle, .sc-raccourci[data-actif-replie] .sc-raccourci-cercle',
    cle: currentPage,
    forme: `${avecRaccourcis}|${visibleNav.map((item) => item.id).join(',')}|${categorieOuverte}`,
  });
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

  // En coque tactile, la page d'accueil est une entrée de la palette comme un
  // module (elle n'est pas dans visibleNav : pas un module, pas de permission).
  // L'espace Compte aussi, en fin de liste, pour qui peut l'ouvrir.
  const paletteNav = React.useMemo(() => {
    const liste = espaces.actif
      ? [...visibleNav, ...espaces.menu.espaces.map((e) => ({ id: idPageEspace(e.id), label: e.label, rattacheA: 'dashboard' }))]
      : tactile ? [{ id: 'accueil', label: 'Accueil' }, ...visibleNav] : visibleNav;
    return compteOuvrable ? [...liste, ENTREE_COMPTE] : liste;
  }, [tactile, visibleNav, compteOuvrable, espaces.actif, espaces.menu]);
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
    onToggleSidebar: tactile || espaces.actif ? null : toggleSidebar,
    sidebarOpen,
    onOpenHelp: openHelp,
    onBack: goBack,
    canGoBack,
    onOrganize: organiserMenu,
  }) : []), [paletteOpen, paletteNav, currentPage, etabs, etablissement?.id, isDark, tactile, sidebarOpen, canGoBack, isConsultant, organiserMenu]);

  const shortcutsLayer = (
    <>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} entries={paletteEntries} />
      <ShortcutsHelp open={helpOpen} onClose={() => setHelpOpen(false)} touch={isEdgeSwipeEnabled()} />
      <EdgeSwipeBack onRootSwipe={() => (espaces.actif ? setTiroirOuvert(true) : tactile ? goHome() : setSidebarOpen(true))} />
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

  // ── Logo upload (consultant uniquement)
  const canEditLogo = regleLaCoque(user.role);

  const handleLogoUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      notifyLegacy('Veuillez sélectionner une image (PNG, JPG, SVG).', 'warning');
      return;
    }
    if (file.size > 500 * 1024) {
      notifyLegacy('Image trop lourde (max 500 Ko). Merci d\'en choisir une plus petite.', 'warning');
      return;
    }
    if (!etablissement?.id) {
      notifyLegacy('Aucun établissement sélectionné.', 'warning');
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
          notifyLegacy('Logo non enregistré. ' + messageErreur(err, 'logo'), 'error');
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
    if (!confirmLegacy('Revenir au logo Jouanet par défaut pour ' + etablissement.nom + ' ?')) return;
    if (legacySB) {
      try {
        await legacySB.db.updateEtablissementLogo(etablissement.id, null);
      } catch (err) {
        notifyLegacy('Logo non supprimé. ' + messageErreur(err, 'logo'), 'error');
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
    // Menu déplié (section Menu et gestes) : le même état que le bouton à
    // gauche du titre ; la coque reste seule à écrire sc_menu_deplie.
    menu: tactile ? null : { deplie: sidebarOpen, basculer: toggleSidebar },
    logo: peutChangerLogo(user.role, shellMode)
      ? { url: appLogo, nom: etablissement?.nom || '', onUpload: handleLogoUpload, onRemove: handleLogoRemove }
      : null,
  };

  // LogoMark : fonction de rendu (pas un composant React)
  // afin d'éviter le problème des composants définis à l'intérieur d'autres composants.
  // Consultant : le logo est un vrai <button> (atteignable au clavier) ; .mini
  // le soustrait à la règle tactile globale qui l'étirerait à 44 px de haut.
  const renderLogoMark = (size = 34) => {
    const LogoTag = canEditLogo ? 'button' : 'div';
    return (
      <LogoTag
        {...(canEditLogo ? {
          type: 'button',
          className: 'mini',
          'aria-label': 'Changer le logo',
        } : {})}
        style={{
          width: size, height: size, borderRadius: 'var(--r-sm)', padding: 0,
          // Le logo d'un établissement se pose sur une pastille à la couleur
          // du menu d'avant Office (--logo-fond) : un logo importé clair, sur
          // fond transparent, garde l'allure qu'il avait sur le menu sombre.
          // Sans logo, on affiche la marque Jouanet (fond pétrole intégré au
          // SVG) et le conteneur reste transparent.
          background: appLogo ? 'var(--logo-fond)' : 'transparent',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          flexShrink: 0,
          overflow: 'hidden', position: 'relative',
          cursor: canEditLogo ? 'pointer' : 'default',
          // --nav-accent et non --accent : le pointillé pétrole disparaissait
          // sur l'encre de la barre.
          border: canEditLogo && logoHover ? '2px dashed var(--nav-accent)' : '2px solid transparent',
          transition: 'border 0.15s',
        }}
        onMouseEnter={() => canEditLogo && setLogoHover(true)}
        onMouseLeave={() => setLogoHover(false)}
        onClick={canEditLogo ? (e) => { e.stopPropagation(); ouvrirSection('logo'); } : undefined}
        title={canEditLogo ? 'Cliquer pour changer le logo' : undefined}
      >
        {appLogo
          ? <img src={appLogo} alt="logo" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          : <SamperMark size={size} radius={0} title="Jouanet" style={{ width: '100%', height: '100%', display: 'block' }} />}
        {canEditLogo && logoHover && (
          <div style={{
            position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.5)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: size > 30 ? 14 : 11, color: '#fff',
          }}>
            <Pencil size={size > 30 ? 16 : 12} aria-hidden="true" />
          </div>
        )}
      </LogoTag>
    );
  };

  // Le logo se change dans la page des réglages (section 'logo', mêmes gestes
  // et mêmes limites) : le clic sur le logo de la barre y mène.

  // ─── Panel d'alertes - rendu partagé desktop + mobile ────────────
  // panelStyle vient de ls ou mls selon le contexte : la place du panneau ; le
  // reste est dans app.css (.cloche).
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

  // Une alerte par ligne, un ton sur deux. Le point dit la gravité, la croix
  // efface l'alerte sans ouvrir son module.
  const TON_ALERTE = { critical: 'danger', info: 'info' };
  const renderAlertPanel = (panelStyle) => (
    <div className="cloche" style={panelStyle}>
      <div className="cloche-tete">
        <h2 className="groupe-titre"><Compte titre="Alertes" n={alerts.length || null} /></h2>
        {alerts.length > 0 && <Btn onClick={dismissAllAlerts}>Tout effacer</Btn>}
      </div>
      {alertsLoading && <p className="phrase">Chargement…</p>}
      {!alertsLoading && alerts.length === 0 && <p className="phrase">Aucune alerte active</p>}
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
              <Btn onClick={() => prevenirEquipe(alert)}>Prévenir l&apos;équipe</Btn>
            </div>
          )}
        </div>
      ))}
    </div>
  );

  // ════════════════════════════════
  // COQUE DES QUATRE ESPACES (établissement qui l'a allumée)
  // ════════════════════════════════
  // Mêmes outils que les deux coques d'avant ; le compte et les réglages sont
  // au pied de la barre latérale, l'établissement en haut. Le tableau de bord
  // et les outils du consultant ne sont dans aucun espace : boutons de la barre
  // du haut, rangés dans le menu « Plus d'options » au téléphone.
  if (espaces.actif) {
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
              <button type="button" className="app-bar-btn" style={bouton.iconBtn} onClick={(e) => { e.stopPropagation(); ouvrirVueRole(); }} aria-label="Voir l'app en tant que" title="Voir l'app en tant que">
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
            entrees={[recherche, ...globaux.map((item) => ({ id: item.id, label: getLabelForModule(item.id, item.label), Icone: getModuleIcon(item.id), onClick: () => handleSetPage(item.id) })), ...(isConsultant ? [{ id: 'vue-role', label: "Voir l'app en tant que", Icone: Eye, onClick: ouvrirVueRole }] : [])]}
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
        surtitre={<EtabSwitcher variant="mobile" title={titrePage} beta={currentPage === 'caisse'} etabs={etabs} current={etablissement} onSelect={setEtablissement} />}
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
        <div hidden={!surAccueilOrdinateur} style={PAGES_BORD_A_BORD.has(pageAffichee) ? ls.dansLaMarge : undefined}>{carteAlertes}</div>
        {children}
      </CoqueEspaces>
      <PopupPoints actif={points.actif && points.participant} />
      <Nouveautes user={user} etablissement={etablissement} donneesPretes={donneesPretes} page={currentPage} modules={visibleNav} points={points} pointsAttendus={perms.points !== false} />
      </IndicateursPointsProvider>
      </ShellProvider>
    );
  }

  // ════════════════════════════════
  // COQUE TACTILE (tablette et téléphone)
  // ════════════════════════════════
  // Téléphone : ni barre latérale ni tiroir, la liste des modules est la page
  // d'accueil (AccueilTactile, rendue par LegacyModuleHost). La tablette porte
  // à la place une barre latérale de tous les modules, Réglages au pied
  // (avecRaccourcis), et son accueil est le tableau de bord. Header « verre » : bouton
  // Accueil à gauche, titre et établissement au centre, langue, thème et
  // alertes à droite. Les bandeaux restent au-dessus du header.
  if (tactile) {
    return (
      <ShellProvider value={shellValue}>
      <IndicateursPointsProvider etabId={etablissement?.id} userId={user?.id} actif={points.actif && points.participant}>
      <div data-jouanet-verre={fond.mode} style={{ ...mls.root, ...fond.style, ...(avecRaccourcis ? { '--largeur-menu': `${LARGEUR_RACCOURCIS}px` } : {}) }}>
        <OfflineBanner />
        <HomeScreenIconBanner />
        <DemenagementJouanet />
        {rappelTotp}

        {/* La scène garde sa place dans l'arbre, avec ou sans la barre : un
            iPad qu'on tourne ne remonte aucun module. */}
        <div style={mls.corps}>
        {avecRaccourcis ? (
          <aside style={mls.barre} className="sc-barre-laterale" aria-label="Menu principal">
            <nav ref={raccourcisRef} style={mls.raccourcis} className="sc-raccourcis" aria-label="Modules" data-nav-scroll>
              <span ref={raccourcisPiluleRef} className="mvt-pilule sc-nav-pilule" aria-hidden="true" />
              {renderMenu('barre', menuRaccourcis)}
            </nav>
            {/* Réglages au pied de la barre, comme à l'ordinateur : toujours
                en vue, quelle que soit la longueur de la liste. */}
            {ouvrirCompte ? (
              <div style={mls.raccourcisPied}>
                <button
                  type="button"
                  className="sc-raccourci"
                  data-reglages=""
                  style={currentPage === 'compte' ? stylesBarre.raccourciActif : stylesBarre.raccourci}
                  aria-current={currentPage === 'compte' ? 'page' : undefined}
                  onClick={ouvrirCompte}
                >
                  <span className="sc-raccourci-cercle" style={currentPage === 'compte' ? stylesBarre.raccourciCercleActif : stylesBarre.raccourciCercle} aria-hidden="true">
                    <Settings size={20} strokeWidth={1.75} />
                  </span>
                  <span className="sc-raccourci-libelle">Réglages</span>
                </button>
              </div>
            ) : null}
          </aside>
        ) : null}
        <div style={pleinEcran ? mls.stagePlein : mls.stage}>
          <header style={pleinEcran ? mls.topbarPlein : mls.topbar} className="app-glass-bar">
            <div style={mls.barreGauche}>
              <button
                type="button"
                className="app-bar-btn"
                style={mls.iconBtn}
                onClick={goHome}
                aria-label="Accueil"
                aria-current={currentPage === 'accueil' ? 'page' : undefined}
                title="Accueil"
              >
                <House size={24} strokeWidth={2} aria-hidden="true" />
              </button>
              {modulesBarreHaut.map((item) => {
                const actif = currentPage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="app-bar-module"
                    data-module-id={item.id}
                    style={actif ? mls.moduleBarreActif : mls.moduleBarre}
                    aria-current={actif ? 'page' : undefined}
                    onClick={() => handleSetPage(item.id)}
                  >
                    {getLabelForModule(item.id, item.mobileLabel || item.label)}
                  </button>
                );
              })}
            </div>

            <EtabSwitcher
              variant="mobile"
              title={titrePage}
              beta={currentPage === 'caisse'}
              etabs={etabs}
              current={etablissement}
              onSelect={setEtablissement}
            />

            <div style={{ display: 'flex', alignItems: 'center', gap: 2, position: 'relative' }}>
              {showPosBanner && (
                <PosTokenAlertBanner
                  unhealthy={posUnhealthy}
                  onReconnect={handleReconnect}
                  variant="pill"
                />
              )}
              {/* Téléphone : la langue et le thème dans un menu secondaire,
                  pour laisser la place au titre et à l'établissement. La
                  tablette les garde en ligne. */}
              {shellMode === 'telephone' ? (
                <MenuAffichage etablissementId={etablissement?.id || null} isDark={isDark} onToggleTheme={toggleTheme} style={mls.iconBtn} />
              ) : (
                <>
                  <LanguageToggle compact etablissementId={etablissement?.id || null} />
                  <button
                    type="button"
                    className="app-bar-btn"
                    style={mls.iconBtn}
                    onClick={(e) => { e.stopPropagation(); toggleTheme(); }}
                    aria-label={isDark ? 'Mode clair' : 'Mode sombre'}
                    title={isDark ? 'Mode clair' : 'Mode sombre'}
                  >
                    {isDark ? <Sun size={20} strokeWidth={2} aria-hidden="true" /> : <Moon size={20} strokeWidth={2} aria-hidden="true" />}
                  </button>
                </>
              )}
              {renderMessagerie(mls.iconBtn, mls.notifDot, 20)}
              <button
                type="button"
                className="app-bar-btn"
                style={mls.iconBtn}
                onClick={toggleNotif}
                aria-label={unreadCount > 0 ? `Alertes (${unreadCount} non lues)` : 'Alertes'}
                aria-expanded={notifOpen}
              >
                <Bell size={20} strokeWidth={2} aria-hidden="true" />
                {unreadCount > 0 && <div style={mls.notifDot}>{unreadCount}</div>}
              </button>
              {notifOpen && renderAlertPanel(mls.notifPanel)}
              {/* Tablette partagée seulement (rien ailleurs). */}
              <ChangerDePersonne compact={shellMode === 'telephone'} style={{ marginLeft: 6 }} />
            </div>
          </header>

          <main ref={mainRef} style={PAGES_BORD_A_BORD.has(pageAffichee) ? mls.contentBord : mls.content} className="mobile-module-content" data-marge={PAGES_MARGE_SERREE.has(pageAffichee) ? 'serree' : undefined} onClick={fermerPanneaux}>
            {shellMode === 'tablette' ? <div hidden={!surAccueilOrdinateur} style={PAGES_BORD_A_BORD.has(pageAffichee) ? ls.dansLaMarge : undefined}>{carteAlertes}</div> : null}
            {children}
          </main>
        </div>
        </div>

        {passwordModal}
        {shortcutsLayer}
      </div>
      <PopupPoints actif={points.actif && points.participant} />
      <Nouveautes user={user} etablissement={etablissement} donneesPretes={donneesPretes} page={currentPage} modules={visibleNav} points={points} pointsAttendus={perms.points !== false} />
      </IndicateursPointsProvider>
      </ShellProvider>
    );
  }

  // ════════════════════════════════
  // DESKTOP
  // ════════════════════════════════
  const menuLarge = sidebarOpen;
  // --largeur-menu : place prise par la barre latérale, pour les barres fixes
  // en bas d'écran qui doivent commencer après elle (sélection du Planning).
  return (
    <ShellProvider value={shellValue}>
    <IndicateursPointsProvider etabId={etablissement?.id} userId={user?.id} actif={points.actif && points.participant}>
    <div data-jouanet-verre={fond.mode} style={{ ...ls.root, ...fond.style, '--largeur-menu': menuLarge ? '234px' : '76px' }} onClick={fermerPanneaux}>
      {/* Menu de l'ordinateur : le logo en haut, les modules, les réglages en
          bas. Replié, c'est un rail d'icônes de 76 px (un cercle par module,
          l'entrée choisie en aplat sombre) ; déplié, le menu à libellés de
          234 px. Les deux états partagent les mêmes lignes : seule la largeur
          change, les cercles ne bougent pas, les libellés apparaissent quand
          la place est là (.sc-menu, app.css). L'établissement et le compte
          sont dans la barre du haut, le bouton de la barre replie et déplie.
          Le rangement du menu garde sa liste à libellés. */}
      <aside
        id="app-sidebar"
        aria-label="Menu principal"
        className="sc-menu"
        data-deplie={menuLarge ? '' : undefined}
        style={{ ...ls.sidebar, width: menuLarge ? 234 : 76, ...(pleinEcran ? { display: 'none' } : null) }}
      >
        <div style={ls.sidebarTop}>
          <div style={{ position: 'relative' }}>
            {renderLogoMark(36, 13)}
          </div>
        </div>

        <nav ref={navRef} style={ls.navMenu} className="sc-nav-rail" aria-label="Modules" data-nav-scroll>
          <span ref={navPiluleRef} className="mvt-pilule sc-nav-pilule" aria-hidden="true" />
          {renderMenu('ordinateur', menu, menuLarge)}
        </nav>

        {ouvrirCompte ? (
          <div style={ls.userArea}>
            <button
              type="button"
              className="sc-menu-ligne sc-menu-reglages"
              aria-current={currentPage === 'compte' ? 'page' : undefined}
              title={menuLarge ? undefined : 'Réglages'}
              onClick={(e) => { e.stopPropagation(); ouvrirCompte(); }}
            >
              <span className="sc-menu-cercle" aria-hidden="true"><Settings size={20} strokeWidth={1.75} /></span>
              <span className="sc-menu-texte">Réglages</span>
            </button>
          </div>
        ) : null}
      </aside>

      <div style={ls.main}>
        {showPosBanner && (
          <PosTokenAlertBanner
            unhealthy={posUnhealthy}
            onReconnect={handleReconnect}
          />
        )}
        {/* Bandeau d'état hors-ligne / sync pointages / mise à jour */}
        <OfflineBanner />
        <HomeScreenIconBanner />
        <DemenagementJouanet />
        {rappelTotp}
        {/* Scène : le header « verre » est posé en absolu sur la zone qui
            défile, le contenu passe dessous (--app-header-h, app.css). */}
        <div style={pleinEcran ? ls.stagePlein : ls.stage}>
          <header style={pleinEcran ? ls.topbarPlein : ls.topbar} className="topbar-desktop app-glass-bar">
            <div style={ls.topbarLeft}>
              {/* Un seul bouton, toujours au même endroit, pour replier et
                  rouvrir la barre (remplace ❮ dans la barre et la languette). */}
              <button
                type="button"
                className="app-bar-btn"
                style={ls.sidebarToggle}
                onClick={(e) => { e.stopPropagation(); toggleSidebar(); }}
                aria-controls="app-sidebar"
                aria-expanded={sidebarOpen}
                aria-label={sidebarOpen ? 'Masquer le menu' : 'Afficher le menu'}
                aria-keyshortcuts={MOD_LABEL === '⌘' ? 'Meta+B' : 'Control+B'}
                title={`${sidebarOpen ? 'Masquer le menu' : 'Afficher le menu'} (${MOD_LABEL} B)`}
              >
                {sidebarOpen
                  ? <PanelLeftClose size={18} strokeWidth={2} aria-hidden="true" />
                  : <PanelLeftOpen size={18} strokeWidth={2} aria-hidden="true" />}
              </button>
              {/* Titre + établissement (sélecteur s'il y en a plusieurs). */}
              <EtabSwitcher
                title={titrePage}
                beta={currentPage === 'caisse'}
                etabs={etabs}
                current={etablissement}
                onSelect={setEtablissement}
              />
            </div>
            {/* Trois groupes séparés par un filet : les outils (recherche,
                langue, thème), ce qui attend (messages, alertes), le compte.
                Les boutons sont transparents au repos (.app-bar-btn). La
                déconnexion est dans « Mon compte » (clic sur son nom, à droite
                de la barre). */}
            <div style={ls.topbarRight} className="topbar-right">
              <button
                type="button"
                className="app-bar-recherche"
                onClick={(e) => { e.stopPropagation(); togglePalette(true); }}
                aria-label="Aller à un module"
                aria-keyshortcuts={MOD_LABEL === '⌘' ? 'Meta+K' : 'Control+K'}
                title={`Aller à… (${MOD_LABEL} K)`}
              >
                <Search size={18} strokeWidth={2} aria-hidden="true" />
                <span>Aller à un module</span>
                <span className="sc-kbd" data-no-translate="">{MOD_LABEL} K</span>
              </button>
              <LanguageToggle compact etablissementId={etablissement?.id || null} />
              <button
                type="button"
                className="app-bar-btn"
                style={ls.iconBtn}
                onClick={(e) => { e.stopPropagation(); toggleTheme(); }}
                aria-label={isDark ? 'Mode clair' : 'Mode sombre'}
                title={isDark ? 'Mode clair' : 'Mode sombre'}
              >
                {isDark ? <Sun size={18} strokeWidth={2} aria-hidden="true" /> : <Moon size={18} strokeWidth={2} aria-hidden="true" />}
              </button>
              <span className="app-bar-sep" aria-hidden="true" />
              {renderMessagerie(ls.iconBtn, ls.notifDot, 18)}
              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  className="app-bar-btn"
                  style={ls.iconBtn}
                  onClick={(e) => { e.stopPropagation(); toggleNotif(); }}
                  aria-label={unreadCount > 0 ? `Alertes (${unreadCount} non lues)` : 'Alertes'}
                  aria-expanded={notifOpen}
                  title="Alertes"
                >
                  <Bell size={18} strokeWidth={2} aria-hidden="true" />
                  {unreadCount > 0 && <div style={ls.notifDot}>{unreadCount}</div>}
                </button>
                {notifOpen && renderAlertPanel(ls.notifPanel)}
              </div>
              <span className="app-bar-sep" aria-hidden="true" />
              {/* Tablette partagée seulement (rien ailleurs). */}
              <ChangerDePersonne style={{ marginLeft: 4 }} />
              {renderAccountButton('barre', { marginLeft: 0 })}
            </div>
          </header>

          <main ref={mainRef} style={styleContenu(pageAffichee)}>
            <div hidden={!surAccueilOrdinateur} style={PAGES_BORD_A_BORD.has(pageAffichee) ? ls.dansLaMarge : undefined}>{carteAlertes}</div>
            {children}
          </main>
        </div>
      </div>

      {passwordModal}
      {shortcutsLayer}
    </div>
    <PopupPoints actif={points.actif && points.participant} />
    <Nouveautes user={user} etablissement={etablissement} donneesPretes={donneesPretes} page={currentPage} modules={visibleNav} points={points} pointsAttendus={perms.points !== false} />
    </IndicateursPointsProvider>
    </ShellProvider>
  );
}

const ls = {
  // Ordinateur : le menu est posé sur le fond de page (--nav vaut --bg), sans
  // filet à droite ; ses entrées sont des pilules, l'entrée choisie un aplat
  // sombre (--nav-active, texte --nav-text-active). La coque tactile (mls)
  // n'a pas de menu. Fond transparent sur la coque : la couleur de page est
  // celle de <body>.
  // height 100% et non 100vh : #root porte déjà les zones de sécurité iOS, une
  // coque en 100vh dépasse par le bas de la hauteur de l'indicateur d'accueil et
  // fait sortir de l'écran le bas de la zone de contenu (barres d'action posées).
  // isolation : le fond des bandeaux (z-index -1) se peint au-dessus de celui
  // de la coque, jamais dessous.
  root: { display: 'flex', height: '100%', fontFamily: 'var(--font)', background: 'transparent', overflow: 'hidden', isolation: 'isolate' },
  // minWidth 0 + overflow hidden : la barre peut s'animer jusqu'à width 0 sans
  // être bloquée par la taille min-content de ses enfants flex.
  // Largeur : --mvt-menu (app.css, 210 ms), que les animations réduites
  // mettent à zéro.
  sidebar: { background: 'var(--nav)', display: 'flex', flexDirection: 'column', flexShrink: 0, minWidth: 0, overflow: 'hidden', transition: 'width var(--mvt-menu) var(--courbe)' },
  // Haut de barre : le logo seul, centré sur la colonne des cercles (20 px
  // du bord, dans le rail comme dans le menu déplié).
  sidebarTop: { display: 'flex', alignItems: 'center', padding: '18px 0 12px 20px', flexShrink: 0 },
  // position relative : le menu est le repère de la pilule qui glisse.
  // Menu de l'ordinateur (variante ordinateur de MenuCategories) : une
  // colonne qui défile, la même dans le rail et déplié. 16 px de chaque côté :
  // dans le rail, la ligne fait juste la largeur de son cercle (44 px).
  navMenu: { position: 'relative', flex: 1, display: 'flex', flexDirection: 'column', padding: '8px 16px 12px', overflowY: 'auto', overflowX: 'hidden' },
  // Pied du menu : les réglages, une ligne du menu (cercle et libellé).
  userArea: { padding: '8px 16px 12px', display: 'flex', flexDirection: 'column', borderTop: '1px solid var(--nav-border)', flexShrink: 0 },
  main: { flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' },
  // Scène du header « verre » : il est posé en absolu, <main> défile dessous.
  // --app-header-h = hauteur du header, reprise par le padding haut de <main>.
  stage: { position: 'relative', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', '--app-header-h': '56px' },
  // Fond, flou et filet : classe .app-glass-bar (app.css). zIndex 20 : au-dessus
  // des en-têtes collants des modules (≤ 10), sous leurs modales (≥ 1000).
  topbar: { position: 'absolute', top: 0, left: 0, right: 0, height: 56, zIndex: 20, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 16px 0 18px' },
  // Le côté gauche cède la place (titre en points de suspension), le côté
  // droit jamais : ses boutons écrasés devenaient intouchables.
  topbarLeft: { display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: '1 1 auto', marginRight: 12 },
  topbarRight: { display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0 },
  // Bouton de repli : la même cible de 44 px que les autres, son cercle de
  // 40 px peint par .app-bar-btn ; les marges gardent le titre à sa place.
  sidebarToggle: { width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, marginLeft: -10, marginRight: -2, background: 'none', border: 'none', borderRadius: 'var(--r-full)', color: 'var(--text2)', cursor: 'pointer', padding: 0 },
  // Les boutons du header : même cible de 44 px, le picto dans un cercle de
  // 40 px à la couleur des cartes (fond, retrait et survol : .app-bar-btn dans
  // app.css), comme le sélecteur de langue compact.
  iconBtn: { width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, background: 'none', border: 'none', borderRadius: 'var(--r-full)', color: 'var(--text2)', cursor: 'pointer', position: 'relative', padding: 0 },
  // Compteur d'alertes : une seule forme, ordinateur et téléphone (pilule qui
  // s'élargit au-delà de 9).
  notifDot: { position: 'absolute', top: 4, right: 4, background: 'var(--danger-fill)', color: 'var(--on-danger)', fontSize: 'var(--t1)', fontWeight: 'var(--g3)', minWidth: 16, height: 16, padding: '0 4px', boxSizing: 'border-box', borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1 },
  // Hauteur bornée : une longue liste d'alertes sortait du bas de la zone
  // (overflow hidden) sans pouvoir défiler.
  notifPanel: { position: 'absolute', right: 0, top: 46, maxHeight: 'calc(100vh - 120px)', zIndex: 200 },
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
// Plein écran : ni barre du haut ni menu, <main> remonte.
ls.stagePlein = { ...ls.stage, '--app-header-h': '0px' };
ls.topbarPlein = { ...ls.topbar, display: 'none' };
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
// COQUE TACTILE (tablette et téléphone) : styles
// ═══════════════════════════════════════════════════════════════
const mls = {
  // Coque de hauteur FIXE dont seul <main> défile, exactement comme en desktop.
  // Avec l'ancien minHeight:100vh, c'est #root qui défilait et <main> prenait la
  // hauteur de son contenu : il restait une « boîte de défilement » (overflowY
  // auto) qui ne défilait jamais, ce qui neutralise position:sticky. Les barres
  // d'action posées en bas d'un module - dont « Générer les étiquettes » -
  // repartaient donc tout en bas de la page au lieu de rester sous la main.
  // height 100% et non 100vh : #root est déjà borné aux zones de sécurité iOS,
  // 100vh déborderait par le bas de la hauteur de l'indicateur d'accueil.
  root: { height: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column', background: 'transparent', fontFamily: 'var(--font)', isolation: 'isolate' },

  // Rangée de la barre de raccourcis et de la scène. Sans barre, la scène y
  // est seule et garde toute la largeur.
  corps: { flex: 1, minHeight: 0, minWidth: 0, display: 'flex' },

  // Scène du header « verre » (voir ls.stage). minWidth 0 : enfant d'une
  // rangée, elle ne s'élargit pas au contenu d'un module.
  stage: { position: 'relative', flex: 1, minHeight: 0, minWidth: 0, display: 'flex', flexDirection: 'column', '--app-header-h': '60px' },

  // Barre latérale de la tablette : posée sur le fond de page comme le menu
  // de l'ordinateur, un cercle de 44 px par module à la couleur des cartes,
  // son libellé court dessous, l'entrée choisie en aplat sombre
  // (--nav-active, porté par la pilule qui glisse dès qu'elle est posée).
  // La liste défile (raccourcis, repère de la pilule, position relative) ;
  // les Réglages restent au pied, sous un filet, comme à l'ordinateur. Le
  // premier cercle s'aligne sur les boutons de la barre du haut (8 px). Les
  // états et le libellé sur deux lignes sont dans app.css (.sc-raccourci).
  barre: {
    width: LARGEUR_RACCOURCIS, flexShrink: 0, minHeight: 0, boxSizing: 'border-box',
    display: 'flex', flexDirection: 'column', background: 'var(--nav)',
  },
  raccourcis: {
    position: 'relative', flex: 1, minHeight: 0, boxSizing: 'border-box',
    display: 'flex', flexDirection: 'column', gap: 8, padding: '8px 4px 12px',
    overflowY: 'auto', overflowX: 'hidden', overscrollBehavior: 'contain',
  },
  raccourcisPied: {
    flexShrink: 0, padding: '8px 4px 12px', display: 'flex', justifyContent: 'center',
    borderTopWidth: 1, borderTopStyle: 'solid', borderTopColor: 'var(--nav-border)',
  },

  // Header « verre » posé en absolu sur la zone qui défile. Fond, flou et
  // filet : classe .app-glass-bar (app.css).
  topbar: {
    position: 'absolute', top: 0, left: 0, right: 0, zIndex: 50, height: 60,
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4,
    padding: '0 8px',
  },
  iconBtn: { width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, background: 'none', border: 'none', borderRadius: 'var(--r-full)', color: 'var(--text)', cursor: 'pointer', position: 'relative', padding: 0 },
  // Accueil et pilules des modules du service (tablette).
  barreGauche: { display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 },
  moduleBarre: {
    position: 'relative', display: 'inline-flex', alignItems: 'center', flexShrink: 0,
    height: 'var(--controle)', padding: '0 16px', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--btn-bord)',
    borderRadius: 'var(--r-full)', background: 'var(--btn-fond)', color: 'var(--btn-texte)',
    fontFamily: 'var(--font)', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', whiteSpace: 'nowrap', cursor: 'pointer',
    transition: 'background-color var(--mvt-2) var(--courbe), color var(--mvt-2) var(--courbe), scale var(--mvt-1) var(--courbe-ressort)',
  },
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
// Module ouvert : la pilule prend l'aplat sombre.
mls.moduleBarreActif = { ...mls.moduleBarre, background: 'var(--accent)', color: 'var(--on-accent)', borderColor: 'var(--accent)' };
// Plein écran (pleinEcran) : la barre du haut part, <main> remonte (son
// padding haut lit --app-header-h).
mls.stagePlein = { ...mls.stage, '--app-header-h': '0px' };
mls.topbarPlein = { ...mls.topbar, display: 'none' };
