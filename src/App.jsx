import { useCallback, useEffect, useRef, useState } from 'react';
import BootScreen from './components/brand/BootScreen.jsx';
import { ToastContainer, installToastGlobals, notify } from './components/toast/index.js';
import AppLayout from './layouts/AppLayout.jsx';
import { ContexteApparence } from './components/apparence/ContexteApparence.jsx';
import Auth from './modules/auth/Auth.jsx';
import QuiEtesVous from './modules/auth/QuiEtesVous.jsx';
import ResetPassword from './modules/auth/ResetPassword.jsx';
import LegacyModuleHost, { prefetchCommonModules } from './modules/LegacyModuleHost.jsx';
import { useAuth } from './hooks/useAuth.js';
import { useVueRole } from './hooks/useVueRole.js';
import VueRole from './components/vueRole/VueRole.jsx';
import { usePasswordRecovery } from './hooks/usePasswordRecovery.js';
import { useCurrentEtablissement } from './hooks/useCurrentEtablissement.js';
import { usePostePartage } from './hooks/usePostePartage.js';
import { useIsMobile } from './hooks/useIsMobile.js';
import { useShellMode } from './hooks/useShellMode.js';
import SafeModule from './legacy/SafeModule.jsx';
import { loadLegacyModules } from './legacy/loadLegacyModules.js';
import { getHydrateFromSupabase, removeLegacyGlobal, writeLegacyGlobal } from './legacy/legacyApi.js';
import { getPermissionsForRole } from './data/demoData.js';
import { getConsultantToolsTabForPage, isModuleActiveForEtab, normalizePage, pageAccueil, peutOuvrirPage } from './modules/moduleConfig.js';
import { espacesActifsPour, pageAccueilDe } from './services/espacesActifs.js';
import { bonEnAttente, oublierBonEnAttente, retenirBonDuLien } from './modules/caisse/bonsCadeaux/bonEnAttente.js';
import { readText, UI_STORAGE_KEYS, writeText } from './utils/storage.js';
import { pageDeDemarrage } from './services/preferencesAppareil.js';
import { dbService } from './services/dbService.js';
import { setNavigationHandler } from './services/navigationService.js';
import { pushPage, replacePage, startHistory } from './services/historyNav.js';
import { getPendingPunchCount, startPunchSync } from './services/offline/punchSync.js';
import { startInventaireSync } from './services/offline/inventaireSync.js';
import { startHaccpReleveSync } from './services/offline/haccpReleveSync.js';
import { startEtagesSync } from './services/offline/etagesSync.js';
import { startCaisseSync } from './services/offline/caisseSync.js';
import { startDemandesSync } from './services/offline/demandesGroupesSync.js';
import { purgeEtabDataCaches } from './services/offline/offlineCaches.js';
import { purgerSessionAppareil } from './services/sessionAppareil.js';
import { changerDePersonne, installerNettoyageMarquePin, lirePoste, sessionPinAFermer, surveillerFinSessionPin } from './services/postePartage.js';
import { messageErreur } from './utils/messageErreur.js';
import { Btn } from './components/ui/index.jsx';

// Ouverture depuis une notification push (public/push-sw.js) :
// /?page=previsions&etab=<id>. Lu une fois au chargement, puis retiré de l'URL
// (le hash, lien de réinitialisation du mot de passe, est conservé).
function lireLienNotification() {
  try {
    const u = new URL(window.location.href);
    const page = u.searchParams.get('page');
    const etab = u.searchParams.get('etab');
    if (!page && !etab) return null;
    u.searchParams.delete('page');
    u.searchParams.delete('etab');
    window.history.replaceState(window.history.state, '', u.pathname + u.search + u.hash);
    return { page, etab };
  } catch {
    return null;
  }
}
const LIEN_NOTIFICATION = typeof window !== 'undefined' ? lireLienNotification() : null;
// Bon cadeau ouvert depuis son QR (/?bon=CODE) : gardé le temps de la connexion.
const BON_DU_LIEN = typeof window !== 'undefined' ? retenirBonDuLien() : null;
// Page de démarrage choisie dans Réglages > Démarrage : lue une fois, au
// lancement, et posée comme page courante avant le premier rendu (un
// rechargement dans le même onglet garde la page en cours, pageDeDemarrage).
// Écrite ici et non dans readInitialPage, que le rendu d'App rappelle.
const PAGE_DEMARRAGE = typeof window !== 'undefined' && !LIEN_NOTIFICATION?.page ? pageDeDemarrage() : null;
if (PAGE_DEMARRAGE) writeText(UI_STORAGE_KEYS.page, normalizePage(PAGE_DEMARRAGE));

function readInitialPage() {
  if (LIEN_NOTIFICATION?.page) {
    const page = normalizePage(LIEN_NOTIFICATION.page);
    writeText(UI_STORAGE_KEYS.page, page);
    return page;
  }
  return normalizePage(readText(UI_STORAGE_KEYS.page, 'dashboard'));
}

// Keep-alive : nombre maximum de modules gardés montés simultanément.
// Revenir sur un module récent est alors instantané (données déjà chargées,
// pas de réécran « Chargement… »). Plafonné pour borner les abonnements
// realtime restés actifs en arrière-plan.
const KEEP_ALIVE_MAX = 3;

export default function App() {
  const [page, setPageState] = useState(readInitialPage);
  // Transition douce entre modules : la nav (highlight) suit `page` immédiatement,
  // mais le CONTENU suit `deferredPage`. Pendant le chargement d'un module non
  // encore en cache, React garde le module précédent affiché (pas de flash du
  // fallback Suspense) ; quand c'est prêt, le nouveau module apparaît en fondu.
  // Transition sans écran « Chargement… » : le module cible est monté tout de
  // suite mais MASQUÉ (display:none), le temps qu'il charge chunk + données en
  // arrière-plan ; on ne l'affiche (`visiblePage`) qu'une fois prêt. Un module
  // déjà chargé (revisité, gardé monté) s'affiche instantanément.
  const [visiblePage, setVisiblePage] = useState(readInitialPage);
  const readyPagesRef = useRef(new Set([readInitialPage()]));
  const [mountedPages, setMountedPages] = useState(() => [readInitialPage()]);
  const isModuleSwitching = page !== visiblePage;

  // Monte la page cible (chargement en arrière-plan, masqué). Plafond + 1 pour
  // tolérer la cible en cours de chargement en plus des modules gardés.
  useEffect(() => {
    setMountedPages(prev => (prev.includes(page) ? prev : [page, ...prev].slice(0, KEEP_ALIVE_MAX + 1)));
  }, [page]);

  // Bascule l'affichage : immédiate si le module est déjà chargé, sinon après un
  // court délai pendant lequel il charge ses données (masqué) → aucun « Chargement… ».
  useEffect(() => {
    if (page === visiblePage) return undefined;
    if (readyPagesRef.current.has(page)) { setVisiblePage(page); return undefined; }
    const timer = setTimeout(() => { readyPagesRef.current.add(page); setVisiblePage(page); }, 300);
    return () => clearTimeout(timer);
  }, [page, visiblePage]);

  // Promeut la page affichée en tête du LRU et resserre au plafond (libère les
  // abonnements realtime des modules les plus anciens).
  useEffect(() => {
    setMountedPages(prev => [visiblePage, ...prev.filter(p => p !== visiblePage)].slice(0, KEEP_ALIVE_MAX));
  }, [visiblePage]);

  // Garde l'ensemble « prêt » en phase avec les modules réellement montés : un
  // module évincé du LRU est démonté → il devra recharger à la prochaine visite.
  useEffect(() => {
    const ready = readyPagesRef.current;
    ready.forEach(p => { if (!mountedPages.includes(p)) ready.delete(p); });
  }, [mountedPages]);

  const pagesToRender = Array.from(new Set([page, visiblePage, ...mountedPages]));
  const [legacyState, setLegacyState] = useState({ loading: true, error: null });
  const [legacyVersion, setLegacyVersion] = useState(0);
  const auth = useAuth();
  // « Voir en tant que » du consultant : `profil` est le profil que voit
  // l'interface (rôle choisi), auth.profile reste le vrai, pour l'auth,
  // l'établissement, l'hydratation et tout ce qui part au serveur.
  const vue = useVueRole(auth.profile, auth.loading);
  const profil = vue.profilVu;
  const hasSession = Boolean(auth.session);
  // Arrivée depuis un lien « mot de passe oublié » : cet écran passe AVANT tout
  // le reste, y compris une session déjà ouverte - le lien crée une session
  // valide, sans quoi l'utilisateur atterrissait sur le tableau de bord sans
  // jamais pouvoir choisir son nouveau mot de passe.
  const recovery = usePasswordRecovery();
  // Écran « Bienvenue » : posé PAR-DESSUS le contenu, pas à sa place. L'app
  // (connexion ou tableau de bord) se monte dessous pendant l'intro et charge
  // ses données ; l'écran s'efface quand l'intro est finie ET le démarrage
  // terminé. S'il faut à nouveau attendre plus tard (préparation de l'espace
  // juste après la connexion), il revient le temps du chargement.
  const [bootSplashDone, setBootSplashDone] = useState(false);
  const finishBootSplash = useCallback(() => setBootSplashDone(true), []);
  // bridgeReady : l'abonnement temps réel aux établissements passe par le
  // bridge SB, installé par loadLegacyModules souvent APRÈS le profil.
  const currentEtablissement = useCurrentEtablissement(auth.profile, {
    bridgeReady: !legacyState.loading && !legacyState.error,
  });
  const isMobile = useIsMobile();
  // Coque : barre latérale (ordinateur) ou page d'accueil tactile (tablette,
  // téléphone). Décision distincte d'isMobile, qui reste le seuil des modules.
  const shellMode = useShellMode();
  // Tablette partagée (mode PIN) : poste de cet appareil et ouverture d'une
  // session par code en cours. Sur un poste, la connexion par mot de passe
  // reste à un toucher de la liste des prénoms.
  const { poste, ouverture, fermeture } = usePostePartage();
  const [motDePasse, setMotDePasse] = useState(false);
  useEffect(() => { if (auth.profile) setMotDePasse(false); }, [auth.profile]);
  // Session ouverte par code : elle se ferme à son heure de fin (4 h, Zurich),
  // ou aussitôt si ce poste ne l'a jamais vue bornée par le serveur, avec ou
  // sans réseau, et même si le poste a été oublié entre-temps.
  useEffect(() => {
    if (!auth.profile || ouverture) return undefined;
    return surveillerFinSessionPin(auth.profile.id);
  }, [auth.profile, ouverture]);
  // Une marque de session PIN ne survit pas à la session qu'elle borne.
  useEffect(() => installerNettoyageMarquePin(), []);

  useEffect(() => {
    installToastGlobals();
    writeLegacyGlobal('SafeModule', SafeModule);
    // Files hors-ligne : rejeu au retour du réseau + compteur global.
    startPunchSync();
    startInventaireSync();
    startHaccpReleveSync();
    startEtagesSync();
    startCaisseSync();
    startDemandesSync();
  }, []);

  useEffect(() => {
    if (!auth.profile || legacyState.loading || legacyState.error) return;
    let mounted = true;

    (async () => {
      try {
        const legacyDb = dbService.getDb();
        const hydrateFromSupabase = getHydrateFromSupabase();

        // Les deux sont indépendants (user_settings d'un côté ; etabs/profils/
        // permissions de l'autre) → on les lance en parallèle au lieu de les
        // enchaîner en série, ce qui retire un aller-retour réseau de la synchro
        // post-login. Optimisation sûre quelle que soit la cause de la lenteur.
        await Promise.all([
          legacyDb?.loadAllUserSettings ? legacyDb.loadAllUserSettings() : null,
          hydrateFromSupabase ? hydrateFromSupabase({ id: auth.profile.id, role: auth.profile.role }) : null,
        ]);
        if (mounted) setLegacyVersion((version) => version + 1);
        // La synchro critique est terminée : on précharge les chunks des
        // modules courants en idle pour des navigations instantanées.
        prefetchCommonModules();
      } catch (err) {
        console.warn('[Vite legacy] Synchronisation post-login echouee', err);
      }
    })();

    return () => {
      mounted = false;
    };
    // hasSession : un démarrage sur le dernier profil connu (réseau absent, JWT
    // pas encore rafraîchi) fait tourner cette synchro SANS session - réglages
    // et permissions partent alors à vide. Elle est rejouée quand la session
    // arrive ; le booléen ne bascule qu'une fois par connexion (pas à chaque
    // TOKEN_REFRESHED) et, au boot normal, session et profil sont posés ensemble.
  }, [auth.profile, hasSession, legacyState.loading, legacyState.error]);

  useEffect(() => {
    let mounted = true;

    loadLegacyModules()
      .then(() => {
        if (mounted) setLegacyState({ loading: false, error: null });
      })
      .catch((err) => {
        console.error('[Vite legacy] Chargement impossible', err);
        if (mounted) setLegacyState({ loading: false, error: err });
      });

    return () => {
      mounted = false;
    };
  }, []);

  const setPageRef = useRef(null);
  // options.parDessus : la page se pose au-dessus de l'écran de travail ouvert
  // dans le module quitté (historyNav.pushPage), qui le retrouve au retour.
  function setPage(nextPage, options) {
    const consultantToolsTab = getConsultantToolsTabForPage(nextPage);
    if (consultantToolsTab) {
      writeText(UI_STORAGE_KEYS.consultantToolsTab, consultantToolsTab);
    }
    const normalized = normalizePage(nextPage);
    setPageState(normalized);
    writeText(UI_STORAGE_KEYS.page, normalized);
    pushPage(normalized, options?.parDessus ? { parDessus: true } : undefined);
  }
  setPageRef.current = setPage;
  // Redirection : la page demandée est remplacée, « retour » ne la rejoue pas.
  const remplacerPage = useCallback((suivante) => {
    const normalized = normalizePage(suivante);
    setPageState(normalized);
    writeText(UI_STORAGE_KEYS.page, normalized);
    replacePage(normalized);
  }, []);

  // Retour / avancer du navigateur (geste Android, glissé depuis le bord,
  // Alt+←, boutons de souris) : on affiche la page de l'entrée atteinte, sans
  // reposer d'entrée d'historique.
  useEffect(() => startHistory(readInitialPage(), (historyPage) => {
    const normalized = normalizePage(historyPage);
    setPageState(normalized);
    writeText(UI_STORAGE_KEYS.page, normalized);
  }), []);

  // Établissement sans tableau de bord (spa) : « dashboard » mène à sa page
  // d'accueil (la page tactile en coque tactile, le module Spa sur
  // ordinateur), et « accueil » sur ordinateur y mène aussi. Remplacement de
  // l'entrée, pas empilement : « retour » ne rejoue pas la redirection.
  // Avec un tableau de bord, rien ne bouge : « accueil » sur ordinateur
  // affiche le tableau de bord sans redirection (LegacyModuleHost).
  const etabCourant = currentEtablissement.current;
  const roleCourant = profil?.role;
  useEffect(() => {
    if (!etabCourant || !roleCourant) return;
    if (page !== 'dashboard' && page !== 'accueil') return;
    if (page === 'accueil' && (shellMode !== 'ordinateur' || espacesActifsPour(etabCourant.id))) return;
    if (isModuleActiveForEtab(etabCourant, 'dashboard')) return;
    const accueil = pageAccueil(etabCourant, getPermissionsForRole(roleCourant), shellMode);
    if (accueil === page) return;
    remplacerPage(accueil);
  }, [page, etabCourant, roleCourant, shellMode, remplacerPage]);

  // Bon cadeau ouvert depuis son QR : la Caisse l'ouvre sur sa fiche, pour un
  // compte qui a la caisse dans cet établissement ; sinon le module Bons
  // cadeaux, s'il est actif et permis (maison qui encaisse sur sa propre
  // caisse). Les autres sont prévenus.
  useEffect(() => {
    if (!auth.profile || !etabCourant || !bonEnAttente()) return;
    const droits = getPermissionsForRole(auth.profile.role);
    if (isModuleActiveForEtab(etabCourant, 'caisse') && peutOuvrirPage('caisse', auth.profile, droits)) {
      if (readText(UI_STORAGE_KEYS.page, '') !== 'caisse') setPageRef.current('caisse');
      return;
    }
    if (isModuleActiveForEtab(etabCourant, 'bons_cadeaux') && peutOuvrirPage('bons_cadeaux', auth.profile, droits)) {
      if (readText(UI_STORAGE_KEYS.page, '') !== 'bons_cadeaux') setPageRef.current('bons_cadeaux');
      return;
    }
    oublierBonEnAttente();
    notify('Ce bon cadeau se lit dans la Caisse ou dans Bons cadeaux, avec un compte qui y a accès.', 'info');
  }, [auth.profile, etabCourant]);

  // Notification touchée : l'app bascule sur l'établissement de la réservation
  // (s'il fait partie des siens), au démarrage ou si elle était déjà ouverte.
  const [etabDemande, setEtabDemande] = useState(() => LIEN_NOTIFICATION?.etab || null);
  const etabsDispo = currentEtablissement.etablissements;
  const etabCourantId = currentEtablissement.currentId;
  const selectEtab = currentEtablissement.selectEtablissement;
  useEffect(() => {
    if (!etabDemande || !etabsDispo?.length) return;
    setEtabDemande(null);
    if (etabDemande !== etabCourantId && etabsDispo.some((e) => e.id === etabDemande)) {
      purgeEtabDataCaches();
      Promise.resolve(selectEtab(etabDemande)).catch(() => {});
    }
  }, [etabDemande, etabsDispo, etabCourantId, selectEtab]);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return undefined;
    const surMessage = (e) => {
      if (e.data?.type !== 'sc-naviguer') return;
      if (e.data.page) setPageRef.current(e.data.page);
      if (e.data.etab) setEtabDemande(e.data.etab);
    };
    navigator.serviceWorker.addEventListener('message', surMessage);
    return () => navigator.serviceWorker.removeEventListener('message', surMessage);
  }, []);

  useEffect(() => {
    setNavigationHandler(setPage);
    writeLegacyGlobal('setPage', setPage);
    return () => {
      setNavigationHandler(null);
      removeLegacyGlobal('setPage');
    };
  }, []);

  async function handleLogout() {
    // Tablette partagée : se déconnecter, c'est changer de personne. La session
    // se ferme sur ce poste seulement (le téléphone de la personne reste
    // ouvert), avec ou sans réseau, puis la page repart sur la liste des prénoms.
    if (lirePoste()) {
      await changerDePersonne();
      return;
    }
    try {
      const pendingPunches = getPendingPunchCount();
      await auth.signOut();
      // Purge commune avec le changement de personne (sessionAppareil.js) :
      // vue choisie, réglages en cache, caches de données du service worker,
      // cache de traduction (noms de recettes), copie du profil. La file de
      // punches (IndexedDB) est conservée : elle repartira à la prochaine
      // session de ce compte.
      await purgerSessionAppareil();
      // Page mémorisée pour la prochaine connexion sur cet appareil : la page
      // d'accueil de la coque (gros boutons en tactile, tableau de bord sinon).
      setPage(pageAccueilDe(currentEtablissement.current, getPermissionsForRole(auth.profile?.role), shellMode));
      notify('Déconnexion effectuée.', 'info');
      if (pendingPunches > 0) {
        notify(pendingPunches > 1
          ? `${pendingPunches} pointages non synchronisés partiront à la prochaine connexion de ce compte.`
          : 'Un pointage non synchronisé partira à la prochaine connexion de ce compte.', 'warning');
      }
    } catch (err) {
      notify(messageErreur(err, 'déconnexion', 'La déconnexion a échoué. Réessayez.'), 'error');
    }
  }

  async function handleSelectEtablissement(id) {
    // Purge des caches de données scopés établissement (défense en profondeur,
    // les clés d'URL portent déjà etablissement_id). Avec le réseau, elle part
    // AVANT la bascule (lot 24) : selectEtablissement bascule l'écran tout de
    // suite et les premières lectures du nouvel établissement finissaient avant
    // la persistance du choix ; purgées après coup, elles manquaient au cache
    // et une fiche ouverte juste après ne se rouvrait pas hors ligne. Sans
    // réseau, rien ne change : la purge suit une bascule réussie.
    const purgeAvant = typeof navigator === 'undefined' || navigator.onLine !== false;
    if (purgeAvant) await purgeEtabDataCaches();
    try {
      await currentEtablissement.selectEtablissement(id);
      if (!purgeAvant) purgeEtabDataCaches();
      notify('Établissement changé.', 'info');
    } catch (err) {
      notify(messageErreur(err, 'établissement', "Impossible de changer d'établissement. Réessayez."), 'error');
    }
  }

  let content;

  if (recovery.active) {
    content = (
      <ResetPassword
        ready={!auth.loading}
        hasSession={Boolean(auth.session)}
        email={auth.user?.email || auth.profile?.email || ''}
        linkErrorCode={recovery.linkErrorCode}
        onDismiss={recovery.dismiss}
      />
    );
  } else if (auth.loading) {
    content = null;
  } else if (fermeture || (auth.profile && !ouverture && sessionPinAFermer(auth.profile.id))) {
    // Session qui se ferme (changement de personne, fin d'une session PIN) :
    // rien de la personne ne reste à l'écran jusqu'au rechargement.
    content = null;
  } else if (!auth.profile || (poste && ouverture && !auth.mfa)) {
    // Tablette partagée sans session : « Qui êtes-vous ? ». La session ouverte
    // par code n'entre dans l'app qu'une fois bornée par le serveur.
    if (poste && !auth.mfa && !motDePasse && !BON_DU_LIEN) {
      content = <QuiEtesVous poste={poste} onMotDePasse={() => setMotDePasse(true)} />;
    } else {
      content = <Auth bonCadeau={BON_DU_LIEN} tablettePartagee={Boolean(poste)} onRevenirTablette={poste && !auth.mfa ? () => setMotDePasse(false) : null} onSignIn={auth.signIn} onResetPassword={auth.resetPassword} mfa={auth.mfa} onVerifyMfa={auth.verifyMfa} onCancelMfa={auth.signOut} onNavigateToDashboard={() => setPage(pageAccueil(null, {}, shellMode))} />;
    }
  } else if (auth.profile.actif === false) {
    content = <DisabledAccount onLogout={handleLogout} />;
  } else if (legacyState.loading) {
    content = null;
  } else if (legacyState.error) {
    content = <LegacyLoadError error={legacyState.error} />;
  } else {
    content = (
      <ContexteApparence key={auth.user?.id || auth.profile.id} compteId={auth.user?.id || auth.profile.id}>
      <AppLayout
        user={profil}
        currentPage={page}
        setPage={setPage}
        remplacerPage={remplacerPage}
        onLogout={handleLogout}
        etablissements={currentEtablissement.etablissements}
        etablissement={currentEtablissement.current}
        onSelectEtablissement={handleSelectEtablissement}
        permissions={getPermissionsForRole(profil.role)}
        shellMode={shellMode}
        pageAffichee={visiblePage}
        donneesPretes={legacyVersion > 0}
      >
        {/* Keep-alive : chaque module visité reste monté ; seul le module prêt
            (visiblePage) est affiché. display:contents préserve la mise en page
            (le module reste enfant direct de <main>). Les modules en cours de
            chargement sont montés mais masqués → pas d'écran « Chargement… ».
            La clé inclut l'établissement courant : en changer REMONTE tous les
            modules à neuf (états internes compris - fiche ouverte, onglet,
            sélection…). Sans ça, un module gardé monté rechargeait ses données
            mais conservait l'état de l'ancien établissement à l'écran. */}
        {pagesToRender.map((p) => (
          <div key={`${p}::${currentEtablissement.currentId || 'boot'}::${profil.role}`} data-module={p} style={{ display: p === visiblePage ? 'contents' : 'none' }}>
            <LegacyModuleHost
              page={p}
              user={profil}
              etablissement={currentEtablissement.current}
              isMobile={isMobile}
              shellMode={shellMode}
              loadingEtablissement={currentEtablissement.loading}
              error={currentEtablissement.error}
              onRetryEtablissement={currentEtablissement.retry}
              setPage={setPage}
              legacyVersion={legacyVersion}
              isActivePage={p === visiblePage}
            />
          </div>
        ))}
      </AppLayout>
      </ContexteApparence>
    );
  }

  // Changer de vue : la page d'accueil du rôle choisi, modules remontés à neuf
  // (la clé de chaque module porte le rôle).
  const changerDeVue = (role) => {
    vue.choisir(role);
    const voulu = role === 'consultant' ? auth.profile?.role : role;
    setPage(pageAccueilDe(currentEtablissement.current, getPermissionsForRole(voulu), shellMode));
  };
  const boutonVue = vue.possible && content && !recovery.active && auth.profile?.actif !== false && !legacyState.loading && !legacyState.error
    ? <VueRole roleVu={vue.roleVu} autreVue={vue.autreVue} onChoisir={changerDeVue} />
    : null;

  // Démarrage en cours = les deux branches ci-dessus qui n'ont rien à afficher.
  const booting = !recovery.active && content === null;
  const showBootSplash = !recovery.active && (booting || !bootSplashDone);

  return (
    <>
      {isModuleSwitching && <div className="route-progress" aria-hidden="true" />}
      {content}
      {boutonVue}
      {showBootSplash && (
        <BootScreen
          loading={booting}
          title={auth.loading ? 'Connexion à votre espace' : 'Préparation de votre espace'}
          onFinished={finishBootSplash}
        />
      )}
      <ToastContainer />
    </>
  );
}

// L'erreur brute part dans la console ; l'écran dit seulement quoi faire.
function LegacyLoadError({ error }) {
  useEffect(() => { console.error('[App] chargement des modules', error); }, [error]);
  return (
    <main className="migration-page">
      <section className="migration-panel">
        <h1>L'application n'a pas pu démarrer.</h1>
        <p className="intro">Rechargez la page.</p>
        <Btn variant="primary" onClick={() => window.location.reload()} style={{ marginTop: 20 }}>Recharger la page</Btn>
      </section>
    </main>
  );
}

function DisabledAccount({ onLogout }) {
  return (
    <main className="migration-page">
      <section className="migration-panel">
        <h1>Accès suspendu</h1>
        <p className="intro">Votre compte est désactivé. Contactez votre consultant pour le réactiver.</p>
        <Btn variant="primary" onClick={onLogout} style={{ marginTop: 20 }}>Se déconnecter</Btn>
      </section>
    </main>
  );
}
