import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { SectionHeader, SegmentedTabs } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import { canManageModule } from '../../data/demoData.js';
import { useGroupes } from '../../hooks/useGroupes.js';
import { useGroupeMenus } from '../../hooks/useGroupeMenus.js';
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
import { choixEstVide } from './choixMenu.js';
import CalendrierMois from './CalendrierMois.jsx';
import GroupeFiche from './GroupeFiche.jsx';
import GroupeForm from './GroupeForm.jsx';
import ReperesGroupes from './ReperesGroupes.jsx';
import SyntheseGroupes from './SyntheseGroupes.jsx';
import { periodeParDefaut } from './calculSynthese.js';
import { reperesGroupes } from './accueilGroupes.js';
import MenusGroupe from './MenusGroupe.jsx';
import { dateComplete } from './pdfGroupe.js';
import {
  NUMERO_COMPLEMENTS, groupesAAnticiper, libelleGroupe, metaStatut, statutsActifs,
} from './typesGroupe.js';
import { useReglagesGroupes } from './useReglagesGroupes.js';
import BoutonRegler from '../../components/ui/BoutonRegler.jsx';
import { chiffresGroupes } from './serieGroupes.js';
import { BoutonActions, st as stFenetres } from '../../components/ui/Fenetres.jsx';
import { useFacturationGroupes } from '../../hooks/useFacturationGroupes.js';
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
// Droits : tout rôle ayant accès au module lit le calendrier et fait avancer
// l'état (c'est la brigade qui passe la case au vert). Créer, modifier et
// annuler un groupe relève du droit « gérer » du module (Rôles & accès,
// case « Modifier » ; défaut consultant / patron / resp. cuisine / cuisinier /
// hôte). Le prix des menus reste hors de vue du cuisinier.
//
// Annuler n'efface rien : le groupe reste visible, barré, dans « groupes
// annulés », et se rétablit d'un tap avec ses allergies. Ce n'est qu'une fois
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

// Largeur d'un élément, suivie par ResizeObserver. Ref en CALLBACK et non en
// objet : le calendrier est démonté quand on passe sur l'onglet Menus, et un
// effet à dépendances vides continuerait d'observer l'ancien nœud détaché -
// la densité des cases restait figée après un aller-retour puis une rotation.
function useLargeur() {
  const [largeur, setLargeur] = useState(0);
  const observateur = useRef(null);
  const ref = useCallback((el) => {
    if (observateur.current) { observateur.current.disconnect(); observateur.current = null; }
    if (!el) return;
    const initiale = el.getBoundingClientRect().width;
    if (initiale > 0) setLargeur(initiale);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width;
      // Module gardé monté en arrière-plan (display:none) : largeur 0, ignorée.
      if (w > 0) setLargeur(w);
    });
    ro.observe(el);
    observateur.current = ro;
  }, []);
  return [ref, largeur];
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
  const [onglet, setOnglet] = useState('calendrier');
  const [vue, setVue] = useState(() => {
    const [a, m] = aujourdhui.split('-').map(Number);
    return { annee: a, mois: m - 1 };
  });
  const [ficheId, setFicheId] = useState(null);
  const [ongletFiche, setOngletFiche] = useState('fiche'); // onglet à l'ouverture de la fiche
  const [formulaire, setFormulaire] = useState(null); // { groupe?, date? }
  const [jourOuvert, setJourOuvert] = useState(null); // ISO d'un jour à plusieurs groupes
  const [voirAnnules, setVoirAnnules] = useState(false);
  // Période de la synthèse des plats : gardée ici, elle survit aux changements
  // d'onglet. À l'ouverture, le mois en cours.
  const [periodeSynthese, setPeriodeSynthese] = useState(() => periodeParDefaut(aujourdhui));

  const {
    groupes, status, reload, assurerDepuis, creer, modifier, changerStatut, annuler, supprimer, enregistrerChoix,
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
  const peutCreer = canEdit && enLigne;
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

  const fiche = ficheId ? groupes.find((g) => g.id === ficheId) || null : null;

  // Fiche ouverte avec le réseau, sur une lecture fraîche : elle pourra se
  // rouvrir hors ligne. Une fiche jamais ouverte ainsi le dit (D2).
  useEffect(() => {
    if (ficheId && enLigne && status === 'ready' && !luHorsLigne) marquerVue(etabId, SOURCE_FICHES, ficheId);
  }, [ficheId, enLigne, status, luHorsLigne, etabId]);
  const ficheJamaisOuverte = Boolean(fiche) && horsLigne && !estVue(etabId, SOURCE_FICHES, fiche.id);
  const groupesDuJourOuvert = jourOuvert
    ? actifs.filter((g) => g.dateEvenement === jourOuvert)
    : [];

  const changerMois = (delta) => setVue((v) => {
    const d = new Date(v.annee, v.mois + delta, 1);
    return { annee: d.getFullYear(), mois: d.getMonth() };
  });
  const revenirAujourdhui = () => {
    const [a, m] = aujourdhui.split('-').map(Number);
    setVue({ annee: a, mois: m - 1 });
  };
  const surMoisCourant = aujourdhui.startsWith(prefixeMois);

  // Le geste retour (iPad, Android) referme la fiche, le formulaire ou la
  // feuille du jour au lieu de quitter le module : une entrée d'historique par
  // fenêtre ouverte. Passer de l'une à l'autre (fiche vers formulaire, feuille
  // vers fiche) en retire une et en pose une, jamais deux retirées d'un coup.
  useBackLayer(Boolean(fiche) && !formulaire, fermerFiche, 'groupes-fiche');
  useBackLayer(Boolean(formulaire) && canEdit, () => setFormulaire(null), 'groupes-formulaire');
  useBackLayer(Boolean(jourOuvert), () => setJourOuvert(null), 'groupes-jour');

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

  // « Modifier dans Groupes » d'une réservation de groupe (Réservations) : clé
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
    creerGroupe: creer,
    // Devis accepté : le groupe relié reçoit le menu ajusté et les convives.
    appliquerDevisAuGroupe: appliquerDevis,
    ouvrirGroupe: (g) => { fermerFenetreFacturation(); ouvrirFiche(g); },
  }), [facturation, etablissement, user, aujourdhui, groupes, menus, menuDe, menusDuType, cuisine.plats, cuisine.recettes, canEdit, peutReserverDegustation, creer, appliquerDevis, fermerFenetreFacturation, ouvrirFiche]);

  function tapJour(iso, duJour) {
    if (duJour.length === 1) { setFicheId(duJour[0].id); return; }
    if (duJour.length > 1) { setJourOuvert(iso); return; }
    if (peutCreer) setFormulaire({ date: iso });
  }

  async function sauver(contenu) {
    const cible = formulaire?.groupe;
    const res = cible ? await modifier(cible.id, contenu) : await creer(contenu);
    // Un groupe qui a son menu mais pas encore ses choix : sa fiche s'ouvre
    // directement sur « Choix du client », là où l'on coche les plats.
    if (!res.error && res.data?.menuNumero && choixEstVide(res.data.choix)) {
      setOngletFiche('choix');
      setFicheId(res.data.id);
    }
    return res;
  }

  // « Revenir au menu modèle » : le menu ajusté au devis part du groupe.
  async function revenirModele(g) {
    const numero = g.menuPersonnalise?.devisNumero || '';
    if (!window.confirm(`Le groupe reprend le menu modèle n°${g.menuNumero || ''} : les ajustements du devis ${numero} ne seront plus lus par la cuisine. Continuer ?`)) return;
    const { error } = await revenirAuModele(g.id);
    if (error) { notify(error, 'error'); return; }
    notify('Le groupe reprend le menu modèle.', 'success');
  }

  function fermerFiche() {
    setFicheId(null);
    setOngletFiche('fiche');
  }

  async function basculerAnnulation(g, annule) {
    if (annule && !window.confirm(`Annuler le groupe « ${g.nom} » du ${dateComplete(g.dateEvenement)} ?`)) return;
    const { error } = await annuler(g.id, annule);
    if (error) { notify(error, 'error'); return; }
    notify(
      annule ? 'Groupe annulé : il reste barré dans « groupes annulés ».' : 'Groupe rétabli.',
      'success'
    );
    if (annule) fermerFiche();
  }

  async function supprimerDefinitivement(g) {
    if (!g.annule) return;
    const ok = window.confirm(
      `Supprimer définitivement le groupe « ${g.nom} » du ${dateComplete(g.dateEvenement)} ?\n\n`
      + "Il disparaîtra de la liste des annulés et ne pourra plus être rétabli."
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
        <div style={st.encartAttention}>
          Aucun établissement sélectionné. Sélectionnez un établissement pour voir ses groupes.
        </div>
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
        <FenetresFacturation fenetres={fenetresFacturation} ctx={ctxFacturation} />
      </section>
    );
  }

  return (
    <section style={st.page}>
      <div className="module-toolbar" style={{ marginBottom: 12 }}>
        <SectionHeader
          sub="Mariages, anniversaires, séminaires, groupes et apéros dînatoires"
          style={{ marginBottom: 0 }}
        />
        <div className="module-actions">
          <SegmentedTabs
            tabs={[
              { id: 'calendrier', label: 'Calendrier' },
              { id: 'menus', label: 'Menus' },
              // Libellé court : avec « Synthèse des plats », « Régler » passait seul à
              // la ligne à la tablette en portrait.
              { id: 'synthese', label: 'Synthèse' },
              ...(voirFacturation ? [{ id: 'facturation', label: 'Devis et factures' }] : []),
            ]}
            active={onglet}
            onChange={setOnglet}
          />
          {onglet === 'facturation' && voirFacturation && facturation.status === 'ready' && (
            <>
              {/* L'action principale avant « Plus » : au téléphone la rangée
                  défile, la pilule sombre reste la plus proche. */}
              <button type="button" className="touch-target" onClick={() => fenetresFacturation.ouvrirDevis({})} style={st.nouveau}>
                Nouveau devis
              </button>
              <BoutonActions
                id="groupes-facturation-plus" label="Plus" style={stFenetres.secondaire} titre="Devis et factures"
                sections={[{ items: [
                  { titre: 'Exporter pour la fiduciaire', detail: 'Factures, TVA par taux et paiements, en CSV', onClick: () => telechargerCsv(facturation, aujourdhui, etablissement?.nom) },
                  ['consultant', 'patron'].includes(user?.role)
                    ? { titre: 'Réglages de facturation', detail: 'Raison sociale, adresse, IBAN, TVA, délais, messages types', onClick: () => ouvrirCompte('groupes_facturation') }
                    : null,
                ] }]}
              />
            </>
          )}
          {onglet !== 'facturation' && canEdit && status !== 'absent' && (
            <button
              type="button" className="touch-target" onClick={() => setFormulaire({})}
              disabled={horsLigne} title={horsLigne ? 'Disponible avec le réseau.' : undefined}
              style={{ ...st.nouveau, ...(horsLigne ? st.eteint : null) }}
            >
              Nouveau groupe
            </button>
          )}
          <BoutonRegler section="groupes" user={user} etablissement={etablissement} />
        </div>
      </div>

      {(status === 'absent' || menusStatus === 'absent') && (
        <div style={st.encartAttention}>
          Le module Groupes est en cours d'activation : sa base de données n'est pas encore en place.
          Rien ne peut être enregistré pour l'instant.
        </div>
      )}

      {(status === 'error' || menusStatus === 'error') && (
        <div style={st.encartDanger}>
          {status === 'error' ? 'Lecture des groupes impossible' : 'Lecture des menus impossible'} (connexion ?).{' '}
          <button type="button" onClick={() => { reload(); reloadMenus(); }} style={st.lien}>Réessayer</button>
        </div>
      )}

      {onglet === 'calendrier' && status !== 'absent' && (
        <>
          {/* Direction Galet : repères, bandeau d'anticipation, puis le mois
                 dans une carte blanche (groupes.css). */}
          <div className="grp-page">
          {status === 'ready' && <ReperesGroupes reperes={reperes} />}
          <AlerteAnticipation groupes={aAnticiper} aujourdhui={aujourdhui} compact={compact} onOuvrir={ouvrirFiche} />

          <div className="grp-carte" data-cadre="">
          {/* ── Navigation du mois ── */}
          <div style={st.barreMois}>
            <button type="button" onClick={() => changerMois(-1)} aria-label="Mois précédent" style={st.fleche}>‹</button>
            <div style={st.titreMois}>
              {MOIS[vue.mois]} <span style={{ color: 'var(--text2)' }} data-no-translate>{vue.annee}</span>
            </div>
            <button type="button" onClick={() => changerMois(1)} aria-label="Mois suivant" style={st.fleche}>›</button>
            {!surMoisCourant && (
              <button type="button" onClick={revenirAujourdhui} style={st.aujourdhui}>Aujourd'hui</button>
            )}
          </div>

          <div ref={refCalendrier} style={{ minWidth: 0, opacity: status === 'loading' ? 0.55 : 1 }}>
            <CalendrierMois
              annee={vue.annee}
              mois={vue.mois}
              groupes={actifs}
              aujourdhui={aujourdhui}
              densite={densite}
              peutCreer={peutCreer}
              onJour={tapJour}
            />
          </div>

          {/* ── Légende : les trois états, rien d'autre ── */}
          <div style={st.legende}>
            {statutsActifs().map((sid) => {
              const m = metaStatut(sid);
              return (
                <span key={sid} style={st.legendeItem}>
                  <span aria-hidden="true" style={{ ...st.pastille, background: m.barre }} />
                  {m.detail}
                </span>
              );
            })}
          </div>
          </div>
          </div>

          {/* ── Le mois en liste : le détail que les cases ne peuvent pas porter
                 sur un téléphone (nom du client, heure) ── */}
          <div style={{ marginTop: 18 }}>
            <div style={st.titreListe}>
              {chiffresMois.groupes
                ? `${chiffresMois.groupes} groupe${chiffresMois.groupes > 1 ? 's' : ''} en ${MOIS[vue.mois].toLowerCase()}, ${chiffresMois.convives} couvert${chiffresMois.convives > 1 ? 's' : ''}`
                : status === 'ready' ? `Aucun groupe en ${MOIS[vue.mois].toLowerCase()}.` : ''}
            </div>
            <div style={st.liste}>
              {duMoisActifs.map((g) => <LigneGroupe key={g.id} groupe={g} onClick={() => setFicheId(g.id)} />)}
            </div>

            {duMoisAnnules.length > 0 && (
              <div style={{ marginTop: 10 }}>
                <button type="button" onClick={() => setVoirAnnules((v) => !v)} style={st.lien}>
                  {voirAnnules ? 'Masquer' : 'Voir'} les groupes annulés ({chiffresMois.annules})
                </button>
                {voirAnnules && (
                  <div style={{ ...st.liste, marginTop: 8 }}>
                    {duMoisAnnules.map((g) => (
                      <LigneGroupe
                        key={g.id}
                        groupe={g}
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
        <div style={st.encartAttention}>Disponible avec le réseau.</div>
      )}
      {onglet === 'facturation' && voirFacturation && !horsLigne && (
        <FacturationGroupes ctx={ctxFacturation} fenetres={fenetresFacturation} memoire={memoireFacturation} />
      )}

      {/* ── Jour portant plusieurs groupes : on choisit lequel ouvrir ── */}
      {jourOuvert && (
        <div
          className="modal-sheet-overlay"
          style={st.voile}
          onClick={() => setJourOuvert(null)}
        >
          <div className="modal-sheet" style={st.feuille} onClick={(e) => e.stopPropagation()}>
            <div style={st.feuilleTitre}>{dateComplete(jourOuvert)}</div>
            <div style={st.liste}>
              {groupesDuJourOuvert.map((g) => <LigneGroupe key={g.id} groupe={g} onClick={() => ouvrirFiche(g)} />)}
            </div>
            {canEdit && (
              <button
                type="button"
                onClick={() => { setFormulaire({ date: jourOuvert }); setJourOuvert(null); }}
                disabled={horsLigne} title={horsLigne ? 'Disponible avec le réseau.' : undefined}
                style={{ ...st.nouveau, marginTop: 12, width: '100%', ...(horsLigne ? st.eteint : null) }}
              >
                Ajouter un groupe ce jour-là
              </button>
            )}
          </div>
        </div>
      )}

      {fiche && !formulaire && (
        <GroupeFiche
          groupe={fiche}
          menu={fiche.menuNumero ? menuDe(fiche.typeGroupe, fiche.menuNumero) : null}
          complements={menuDe(fiche.typeGroupe, NUMERO_COMPLEMENTS)}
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
          onAnnuler={basculerAnnulation}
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

      {formulaire && canEdit && (
        <GroupeForm
          groupe={formulaire.groupe || null}
          dateInitiale={formulaire.date || null}
          menuDe={menuDe}
          menusDuType={menusDuType}
          menusStatus={menusStatus}
          voirPrix={voirPrix}
          onSave={sauver}
          onClose={() => setFormulaire(null)}
        />
      )}

      {voirFacturation && <FenetresFacturation fenetres={fenetresFacturation} ctx={ctxFacturation} />}
    </section>
  );
}

function LigneGroupe({ groupe, onClick, onSupprimer }) {
  const ligne = <CorpsLigneGroupe groupe={groupe} onClick={onClick} enRangee={Boolean(onSupprimer)} />;
  if (!onSupprimer) return ligne;
  return (
    <div style={st.ligneAvecAction}>
      {ligne}
      <button
        type="button"
        onClick={onSupprimer}
        title="Supprimer définitivement"
        aria-label={`Supprimer définitivement le groupe ${groupe.nom}`}
        style={st.boutonSupprimer}
      >
        <Trash2 size={16} aria-hidden="true" />
        <span>Supprimer</span>
      </button>
    </div>
  );
}

function CorpsLigneGroupe({ groupe, onClick, enRangee }) {
  const m = metaStatut(groupe.statut);
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ ...st.ligne, ...(enRangee ? st.ligneEnRangee : null), opacity: groupe.annule ? 0.6 : 1 }}
    >
      <span aria-hidden="true" style={{ ...st.ligneBarre, background: groupe.annule ? 'var(--border)' : m.barre }} />
      <span style={st.ligneDate}>
        <span style={{ fontSize: 11, color: 'var(--text2)', fontWeight: 500 }}>{formatJourSemaine(groupe.dateEvenement)}</span>
        <span style={{ fontSize: 15, fontWeight: 700, fontFamily: 'var(--font-num)' }} data-no-translate>
          {formatDateCourte(groupe.dateEvenement)}
        </span>
      </span>
      <span style={{ flex: '1 1 auto', minWidth: 0 }}>
        <span style={{
          display: 'block', fontSize: 14, fontWeight: 700,
          textDecoration: groupe.annule ? 'line-through' : 'none',
          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
        }}>
          {groupe.nom || libelleGroupe(groupe.typeGroupe, groupe.menuNumero)}
        </span>
        <span style={{ display: 'block', fontSize: 12, color: 'var(--text2)' }}>
          {groupe.nom ? `${libelleGroupe(groupe.typeGroupe, groupe.menuNumero)}, ` : ''}{groupe.nbPax} couvert{groupe.nbPax > 1 ? 's' : ''}{groupe.heure ? `, ${groupe.heure}` : ''}
          {!groupe.menuNumero ? ', menu à définir' : ''}
          {groupe.menuNumero && !groupe.annule && choixEstVide(groupe.choix) ? ', choix à cocher' : ''}
          {groupe.allergenesIds.length || groupe.allergiesNote ? ', allergies' : ''}
        </span>
      </span>
      {!groupe.annule && (
        <span style={{
          flexShrink: 0, padding: '4px 9px', borderRadius: 12, fontSize: 11, fontWeight: 700,
          background: m.fond, color: m.texte, whiteSpace: 'nowrap',
        }}>
          {m.label}
        </span>
      )}
    </button>
  );
}

const st = {
  page: { position: 'relative', minHeight: '100%', minWidth: 0 },
  nouveau: {
    minHeight: 40, padding: '9px 18px', borderRadius: 'var(--r-full)', border: 'none', cursor: 'pointer',
    background: 'var(--accent)', color: 'var(--on-accent)', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', fontFamily: 'var(--font)',
  },
  // Action éteinte hors ligne : lisible (0,65 au plus bas, direction Galet).
  eteint: { opacity: 0.65, cursor: 'not-allowed' },
  encartAttention: {
    marginBottom: 14, padding: '10px 0 10px 12px',  fontSize: 13, lineHeight: 1.5,  borderLeft: '2px solid var(--warning-bd)', color: 'var(--warning-text)',
  },
  encartDanger: {
    marginBottom: 14, padding: '10px 0 10px 12px',  fontSize: 13, lineHeight: 1.5,  borderLeft: '2px solid var(--danger-bd)', color: 'var(--danger-text)',
  },
  lien: {
    background: 'none', border: 'none', padding: '4px 0', cursor: 'pointer',
    color: 'var(--lien)', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', fontFamily: 'var(--font)',
    textDecoration: 'underline',
  },
  barreMois: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 },
  titreMois: {
    flex: '1 1 auto', minWidth: 0, textAlign: 'center',
    fontSize: 'var(--t4)', fontWeight: 'var(--g3)', fontFamily: 'var(--font)', color: 'var(--text)',
  },
  fleche: {
    width: 44, minHeight: 44, flexShrink: 0, borderRadius: '50%', cursor: 'pointer',
    border: '1px solid var(--btn-bord)', background: 'var(--btn-fond)', color: 'var(--btn-texte)',
    fontSize: 'var(--t5)', lineHeight: 1, fontFamily: 'var(--font)',
  },
  aujourdhui: {
    minHeight: 44, flexShrink: 0, padding: '0 16px', borderRadius: 'var(--r-full)', cursor: 'pointer',
    border: '1px solid var(--btn-bord)', background: 'var(--btn-fond)', color: 'var(--btn-texte)',
    fontSize: 'var(--t2)', fontWeight: 'var(--g2)', fontFamily: 'var(--font)',
  },
  legende: { display: 'flex', flexWrap: 'wrap', gap: '6px 16px', marginTop: 10 },
  legendeItem: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 'var(--t1)', color: 'var(--text2)' },
  pastille: { width: 10, height: 10, borderRadius: 5, flexShrink: 0 },
  titreListe: { fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text2)', marginBottom: 8 },
  liste: { display: 'flex', flexDirection: 'column', gap: 6 },
  ligne: {
    display: 'flex', alignItems: 'center', gap: 12, width: '100%', minWidth: 0,
    minHeight: 56, flexShrink: 0, boxSizing: 'border-box',
    padding: '8px 12px 8px 0', borderRadius: 10, cursor: 'pointer', textAlign: 'left',
    background: 'var(--surface)', border: '1px solid var(--border)', overflow: 'hidden',
    fontFamily: 'var(--font)', color: 'var(--text)',
  },
  ligneBarre: { alignSelf: 'stretch', width: 5, flexShrink: 0, margin: '-8px 0' },
  ligneAvecAction: { display: 'flex', alignItems: 'stretch', gap: 6, minWidth: 0, flexShrink: 0 },
  ligneEnRangee: { flex: '1 1 auto', width: 'auto' },
  boutonSupprimer: {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
    flexShrink: 0, minHeight: 56, padding: '0 12px', borderRadius: 10, cursor: 'pointer',
    background: 'var(--danger-bg-soft)', color: 'var(--danger-text)', border: '1px solid transparent',
    fontSize: 13, fontWeight: 500, fontFamily: 'var(--font)',
  },
  ligneDate: {
    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
    width: 46, flexShrink: 0, lineHeight: 1.15,
  },
  voile: {
    position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', zIndex: 1000,
    display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
  },
  feuille: {
    background: 'var(--surface)', width: 460, maxWidth: '100%', maxHeight: '80vh', overflowY: 'auto',
    borderRadius: 14, padding: 18, boxShadow: '0 20px 60px rgba(0,0,0,0.2)',
  },
  feuilleTitre: {
    fontSize: 15, fontWeight: 700, fontFamily: 'var(--font-serif)', color: 'var(--text)', marginBottom: 12,
  },
};
