import React from 'react';
import { ChevronLeft, ChevronRight, SlidersHorizontal, X } from 'lucide-react';
import SafeModule from '../../legacy/SafeModule.jsx';
import { getBrowserWindow } from '../../legacy/legacyApi.js';
import { Btn, Etat, Rangee } from '../../components/ui/index.jsx';
import ChampRecherche from '../../components/ui/ChampRecherche.jsx';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { fenetreOuverte } from '../../components/ui/fenetreOuverte.js';
import { useCartes } from '../../hooks/useCartes.js';
import { goBack, quandRetoursArrives } from '../../services/historyNav.js';
import { effacerCibleCompte, lireCibleCompte, navigateToPage, ouvrirCarteInteractive } from '../../services/navigationService.js';
import { signalerReglage } from '../../services/reglagesSignal.js';
import { getPermissionsForRole } from '../../data/demoData.js';
import { readText, removeStorageKeys, UI_STORAGE_KEYS } from '../../utils/storage.js';
import { allerAncre } from '../../utils/ancreReglage.js';
import { MODULES, signauxDe } from './registreReglages.js';
import { PORTEES, chercher, fratrieDe, navigationVisible, ongletDe, sujetDeSection, titreEntree, titreSection } from './navigationReglages.js';
import { PICTO_CARTE, pictoDe } from './pictosReglages.js';
import { accesRapide } from './etatsReglages.js';
import { useEtatsReglages, useMemoireReglages } from './useEtatsReglages.js';
import { CONTROLES, ChoixLangue, ChoixTexte, ChoixTheme } from './ControlesAppareil.jsx';
import { EtatMiseAJour } from './sections/EtatMiseAJour.jsx';
import './reglages.css';

// ─────────────────────────────────────────────────────────────────────────────
// PAGE DES RÉGLAGES (page hors menu 'compte') : tout ce qui se règle dans
// l'app, au même endroit. Une section par réglage (registreReglages.js),
// chacune sous la garde de son module : chaque personne n'y voit que ce
// qu'elle règle déjà ailleurs.
//
// Dessin (23.12.2026) : la page répond avant qu'on l'interroge.
//   À gauche, dès LARGEUR_VOLETS de contenu, la recherche et les rubriques
//   restent en vue ; à droite, ce qui est ouvert. Plus étroit, un niveau
//   remplace l'autre, comme avant : rubriques, rubrique, réglage.
//   La vue d'ensemble dit ce qui manque à la maison (etatsReglages.js), laisse
//   changer sur place les choix de l'appareil et rouvre les derniers réglages.
//   Une rubrique dit où en est chaque réglage au bout de sa ligne. Les réglages
//   de l'appareil (DIRECTES) s'y changent sans ouvrir un écran de plus, et dans
//   un résultat de recherche aussi (CONTROLES).
//
// Navigation (navigationReglages.js) : une ligne ouvre la section de son
// domicile, au repère précis quand elle en nomme un (« Pourboires »). Le
// retour d'une recherche retrouve la requête, le défilement et le résultat qui
// avait le focus.
//
// Retour : un niveau ouvert dans la page (sujet, choix de la carte, section)
// est un calque d'historique, le geste retour et Échap le referment ; le fil
// au-dessus du titre remonte d'un ou deux niveaux. Une section ouverte par le
// raccourci d'un module (ouvrirCompte) s'ouvre directement : « Retour » et le
// geste retour ramènent au module.
//
// Chaque section monte l'écran d'origine tel quel, dans un SafeModule. En la
// quittant, la page signale son réglage : le module d'origine relit
// (services/reglagesSignal.js). La recherche ne lit rien ; les états viennent
// de lectures légères, gardées une minute (useEtatsReglages.js).
//
// Clé et événement inchangés : sc_compte_tab (ponctuelle), 'sc:compte-tab'.
// ─────────────────────────────────────────────────────────────────────────────

// Largeur de contenu à partir de laquelle les rubriques restent à gauche.
const LARGEUR_VOLETS = 900;
// Des écrans à deux colonnes, ou un plan : ils prennent toute la page tant que
// le volet de gauche leur retirerait une colonne.
const LARGES = new Set(['roles', 'parametres', 'plan_salle']);
const LARGEUR_LARGES = 1240;
// Les écrans qui posent leurs propres bandeaux ; les autres reçoivent un
// bandeau blanc.
const NUES = new Set(['roles', 'parametres', 'plan_salle', 'caisse']);
// Les réglages de l'appareil, changés dans leur rubrique.
const DIRECTES = new Set(['apparence', 'langue', 'demarrage_gestes', 'mise_a_jour', 'notifications']);

// Le changement d'une section, signalé à ses lecteurs (son module d'origine).
const signalerSection = (id) => signauxDe(id).forEach(signalerReglage);

// Un composant paresseux par section, créé une fois.
const composants = new Map();
function composantDe(section) {
  if (!composants.has(section.id)) composants.set(section.id, React.lazy(section.charger));
  return composants.get(section.id);
}

// Section demandée par un raccourci (clé ponctuelle). Lecture seule : React
// peut rejouer un premier rendu avant de l'afficher (une section paresseuse
// qui charge), la clé n'est donc effacée qu'une fois la page montée.
function sectionDemandee(ids) {
  try {
    const pre = readText(UI_STORAGE_KEYS.compteTab, '');
    if (pre && ids.includes(pre)) return pre;
  } catch (e) { /* stockage indisponible */ }
  return null;
}

function largeurInitiale() {
  const w = getBrowserWindow();
  // Avant la première mesure : la fenêtre moins le menu et les marges.
  return w ? w.innerWidth - 150 : LARGEUR_VOLETS;
}

// Le parent qui défile (le contenu de la coque, ou la page) : son défilement
// est retenu en quittant un niveau et rendu au retour.
function parentDefilant(el) {
  const w = getBrowserWindow();
  let n = el?.parentElement || null;
  while (n && w) {
    const oy = w.getComputedStyle(n).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight) return n;
    n = n.parentElement;
  }
  return w?.document?.scrollingElement || null;
}

// Rappels avant de modifier : la portée dit qui est concerné, le rappel dit
// où le réglage se voit.
const RAPPELS = {
  logo: "Affiché dans le menu, sur la page d’accueil et sur les factures.",
};

let compteurOuvertures = 0;
const prochaine = () => { compteurOuvertures += 1; return compteurOuvertures; };

export default function Compte({ user, etablissement, shellMode = 'ordinateur', isActive = true }) {
  const permissions = getPermissionsForRole(user?.role);
  const ctx = { user, permissions, etablissement, shellMode };
  const nav = navigationVisible(ctx);
  const sections = nav.sections;
  const ids = sections.map((s) => s.id);
  const idsRef = React.useRef(ids);
  idsRef.current = ids;
  const maison = etablissement?.nom || '';

  // Largeur du contenu : elle décide des deux volets.
  const racineRef = React.useRef(null);
  const [largeur, setLargeur] = React.useState(largeurInitiale);
  React.useLayoutEffect(() => {
    const el = racineRef.current;
    if (!el) return undefined;
    const mesurer = () => { if (el.offsetWidth > 0) setLargeur(el.offsetWidth); };
    mesurer();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(mesurer);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const large = shellMode !== 'telephone' && largeur >= LARGEUR_VOLETS;

  // La pile des niveaux ouverts au-dessus de l'index :
  //   { niveau: 'sujet', sujet }
  //   { niveau: 'carte', dest, depuis }                  choix de la carte
  //   { niveau: 'section', id, cible, titre, depuis, n } (direct : raccourci)
  // `depuis` : 'index', 'recherche' ou 'sujet'. `n` remonte la section à
  // chaque ouverture précise (la cible l'emporte sur l'onglet d'avant).
  // `parVolet` : ouvert depuis la colonne de gauche, qui garde le focus.
  const [pile, setPile] = React.useState(() => {
    const demandee = sectionDemandee(ids);
    return demandee ? [{ niveau: 'section', id: demandee, cible: lireCibleCompte(), direct: true, n: prochaine() }] : [];
  });
  const [requete, setRequete] = React.useState('');
  const enRecherche = requete.trim().length > 0;

  React.useEffect(() => { removeStorageKeys([UI_STORAGE_KEYS.compteTab]); effacerCibleCompte(); }, []);

  // Page déjà montée (keep-alive) : ouvrirCompte prévient par un événement.
  React.useEffect(() => {
    const browserWindow = getBrowserWindow();
    if (!browserWindow) return undefined;
    const surSection = (event) => {
      const tab = event?.detail?.tab;
      if (!idsRef.current.includes(tab)) return;
      removeStorageKeys([UI_STORAGE_KEYS.compteTab]);
      effacerCibleCompte();
      setPile([{ niveau: 'section', id: tab, cible: event?.detail?.cible || null, direct: true, n: prochaine() }]);
    };
    browserWindow.addEventListener('sc:compte-tab', surSection);
    return () => browserWindow.removeEventListener('sc:compte-tab', surSection);
  }, []);

  // Un niveau devenu invalide (module retiré, droit changé, plus aucune ligne
  // dans le sujet) : retour au premier niveau autorisé, l'index.
  const sujetDe = (id) => nav.sujets.find((s) => s.id === id) || null;
  const valide = pile.every((l) => (
    (l.niveau === 'sujet' && sujetDe(l.sujet))
    || (l.niveau === 'section' && ids.includes(l.id))
    || (l.niveau === 'carte' && nav.destination(l.dest))
  ));
  React.useEffect(() => { if (!valide) setPile([]); }, [valide]);

  const haut = valide ? pile[pile.length - 1] || null : null;
  const direct = Boolean(pile[0]?.direct);
  const section = haut?.niveau === 'section' ? sections.find((s) => s.id === haut.id) || null : null;
  const deux = large && !(section && LARGES.has(section.id) && largeur < LARGEUR_LARGES);

  // Section quittée (autre section, autre page, page démontée) : son module
  // d'origine relit, la nouvelle valeur s'y applique sans recharger l'app.
  const actif = section?.id || null;
  React.useEffect(() => {
    if (!isActive || !actif) return undefined;
    return () => signalerSection(actif);
  }, [actif, isActive]);

  // Ce que la page sait : où en est chaque réglage, ce qui manque, ce qui a
  // été ouvert en dernier.
  const { etats, conseils } = useEtatsReglages({ nav, user, etablissement, section: actif, isActive });
  const { recents, retenir: retenirRecent, masques, masquer, toutMontrer } = useMemoireReglages(etablissement?.id || null);

  // Calques d'historique : un par niveau ouvert depuis la page (jamais pour un
  // raccourci, dont le retour est l'entrée du module).
  const fermer1 = React.useCallback(() => setPile([]), []);
  const fermer2 = React.useCallback(() => setPile((p) => p.slice(0, 1)), []);
  useBackLayer(isActive && valide && pile.length >= 1 && !direct, fermer1, 'reglages-niveau-1');
  useBackLayer(isActive && valide && pile.length >= 2 && !direct, fermer2, 'reglages-niveau-2');

  // Remonter de deux niveaux d'un geste (fil « Réglages » depuis une section
  // d'un sujet) : un niveau, puis l'autre une fois le premier retour arrivé
  // (deux calques refermés dans le même rendu laisseraient une entrée orpheline).
  const profondeurVisee = React.useRef(null);
  const remonter = React.useCallback((profondeur) => {
    profondeurVisee.current = profondeur;
    setPile((p) => (p.length > profondeur ? p.slice(0, p.length - 1) : p));
  }, []);
  React.useEffect(() => {
    const vise = profondeurVisee.current;
    if (vise === null) return;
    if (pile.length <= vise) { profondeurVisee.current = null; return; }
    quandRetoursArrives(() => setPile((p) => (p.length > vise ? p.slice(0, p.length - 1) : p)));
  }, [pile]);
  const retourModule = () => { if (!goBack()) setPile([]); };

  // Défilement et focus : retenus en quittant un niveau, rendus au retour ;
  // un niveau neuf s'ouvre en haut, le focus sur son titre (ou sur le repère
  // de sa cible, posé par la section).
  const memoire = React.useRef({});
  const titreRef = React.useRef(null);
  const rechercheRef = React.useRef(null);
  const longueurAvant = React.useRef(pile.length);
  const retenir = (selecteur) => {
    const defilant = parentDefilant(racineRef.current);
    memoire.current[pile.length] = { defilement: defilant ? defilant.scrollTop : 0, focus: selecteur };
  };
  React.useLayoutEffect(() => {
    const avant = longueurAvant.current;
    longueurAvant.current = pile.length;
    if (!isActive) return;
    const defilant = parentDefilant(racineRef.current);
    if (haut?.parVolet) { if (defilant) defilant.scrollTop = 0; return; }
    if (pile.length < avant) {
      // La recherche a refermé le niveau : le curseur reste dans son champ.
      if (racineRef.current?.contains(document.activeElement) && document.activeElement === rechercheRef.current) return;
      const m = memoire.current[pile.length];
      if (!m) return;
      if (defilant) defilant.scrollTop = m.defilement;
      const el = m.focus ? racineRef.current?.querySelector(m.focus) : null;
      try { el?.focus({ preventScroll: true }); } catch { /* focus refusé */ }
      return;
    }
    if (!haut || haut.parPilule) return;
    if (!haut.cible && defilant) defilant.scrollTop = 0;
    if (!haut.cible || haut.niveau !== 'section') {
      try { titreRef.current?.focus({ preventScroll: true }); } catch { /* focus refusé */ }
    }
  }, [pile]);

  // À l'ordinateur, le curseur attend dans la recherche : on tape, Entrée
  // ouvre le premier résultat.
  const attendRecherche = isActive && large && shellMode === 'ordinateur' && !pile.length;
  React.useEffect(() => {
    if (attendRecherche && document.activeElement === document.body) {
      try { rechercheRef.current?.focus({ preventScroll: true }); } catch { /* focus refusé */ }
    }
  }, [attendRecherche]);

  // Échap : la recherche efface d'abord sa saisie (dans le champ) ; ailleurs,
  // il referme le niveau ouvert, sauf sous une fenêtre ou dans un champ.
  React.useEffect(() => {
    if (!isActive || !pile.length || direct) return undefined;
    const echap = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (fenetreOuverte()) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable) return;
      remonter(pile.length - 1);
    };
    document.addEventListener('keydown', echap);
    return () => document.removeEventListener('keydown', echap);
  }, [isActive, pile.length, direct, remonter]);

  if (!sections.length) return null;

  // ── Ouvrir une destination ──
  const empiler = (niveau, depuis) => {
    if (depuis === 'sujet') setPile((p) => [p[0], niveau]);
    else setPile([niveau]);
  };
  const ouvrir = (d, depuis, selecteur) => {
    if (d.type === 'renvoi') { navigateToPage(d.page); return; }
    retenir(selecteur);
    if (d.type === 'sujet') { setPile([{ niveau: 'sujet', sujet: d.id }]); return; }
    retenirRecent(d.id);
    if (d.type === 'carte') { empiler({ niveau: 'carte', dest: d.id, depuis }, depuis); return; }
    empiler({ niveau: 'section', id: d.section, cible: d.cible || null, titre: d.titre, depuis, n: prochaine() }, depuis);
  };
  // Depuis la colonne de gauche : la recherche est finie, la rubrique s'ouvre à
  // côté et la colonne garde le focus.
  const ouvrirVolet = (niveau) => { setRequete(''); setPile(niveau ? [{ ...niveau, parVolet: true }] : []); };
  const choisirPilule = (id) => setPile((p) => {
    const dernier = p[p.length - 1];
    return [...p.slice(0, -1), { ...dernier, id, cible: null, titre: null, parPilule: true, n: prochaine() }];
  });
  // Les résultats se lisent à la place de ce qui est ouvert à droite.
  const saisir = (texte) => {
    setRequete(texte);
    if (texte.trim() && pile.length) { memoire.current = {}; setPile([]); }
  };
  const effacer = () => { setRequete(''); rechercheRef.current?.focus(); };
  const groupesTrouves = enRecherche ? chercher(nav.index, requete) : [];
  const ouvrirPremier = () => {
    const premier = groupesTrouves[0]?.items[0];
    if (premier) ouvrir(premier, 'recherche', `[data-resultat="${premier.id}"]`);
  };

  // ── Fil de navigation ──
  const libelleResultats = (
    <>
      <span>Résultats pour</span>
      {' « '}<span data-no-translate="">{requete.trim()}</span>{' »'}
    </>
  );
  const filDe = () => {
    if (!haut) return [];
    if (direct) return [{ cle: 'retour', libelle: 'Retour', action: retourModule }];
    const surSujet = haut.niveau !== 'sujet' && haut.depuis === 'sujet' && pile[0]?.niveau === 'sujet';
    const versSujet = surSujet ? { cle: 'sujet', libelle: sujetDe(pile[0].sujet)?.libelle, action: () => remonter(1) } : null;
    if (deux) {
      if (versSujet) return [versSujet];
      if (haut.parVolet || haut.niveau === 'sujet') return [];
      return [{ cle: 'index', libelle: enRecherche ? libelleResultats : "Vue d'ensemble", action: () => remonter(0) }];
    }
    const premier = { cle: 'index', libelle: enRecherche && !versSujet ? libelleResultats : 'Réglages', action: () => remonter(0) };
    return versSujet ? [premier, versSujet] : [premier];
  };
  const etapes = filDe();
  const fil = etapes.length > 0 && (
    <nav aria-label="Fil de navigation">
      <ol className="regl-fil">
        {etapes.map((item, i) => (
          <li key={item.cle}>
            {i > 0 && <span aria-hidden="true">›</span>}
            <button type="button" onClick={item.action}>
              {i === 0 && <ChevronLeft size={18} strokeWidth={1.75} aria-hidden="true" />}
              <span>{item.libelle}</span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );

  // ── Pièces ──
  const recherche = (
    <div role="search" className="regl-recherche">
      <ChampRecherche
        ref={rechercheRef} value={requete} onChange={saisir} placeholder="Chercher un réglage" data-reglages-recherche=""
        onKeyDown={(e) => {
          if (e.key === 'Escape' && requete) { e.stopPropagation(); e.preventDefault(); setRequete(''); }
          if (e.key === 'Enter' && enRecherche && !e.nativeEvent.isComposing) { e.preventDefault(); ouvrirPremier(); }
        }}
      />
    </div>
  );
  const enTete = (titre, { portee = null, rappel = null } = {}) => (
    <div className="regl-tete no-print">
      {direct && !deux
        ? <div className="regl-tete-ligne">{fil}<Btn onClick={() => setPile([])}>Tous les réglages</Btn></div>
        : fil}
      <h2 ref={titreRef} tabIndex={-1}>{titre}</h2>
      {portee && <Portee portee={portee} maison={maison} />}
      {rappel && <p>{rappel}</p>}
    </div>
  );
  const props = { user, etablissement, permissions, shellMode };
  const resultats = enRecherche && (
    <Resultats
      requete={requete} groupes={groupesTrouves} phraseVide={nav.sansReglage(requete)} etats={etats} {...props}
      ouvrir={(d) => ouvrir(d, 'recherche', `[data-resultat="${d.id}"]`)}
      effacer={effacer} parcourir={() => setRequete('')}
    />
  );
  const visibles = conseils.filter((c) => !masques.includes(c.id));
  const manques = visibles.length > 0 && (
    <section className="bandeau ton-nuit regl-manques" aria-label="À compléter">
      <h2 className="groupe-titre">À compléter</h2>
      <div className={visibles.length > 1 ? 'deux-colonnes' : undefined}>
        {visibles.map((c) => (
          <Rangee
            key={c.id} data-manque={c.id} titre={c.titre} detail={<Mots mots={c.detail} />}
            onClick={() => ouvrir(nav.destination(c.dest), 'index', `[data-manque="${c.id}"] .rangee-bouton`)}
            geste={(
              <button type="button" className="picto" aria-label="Masquer ce rappel" title="Masquer ce rappel" onClick={() => masquer(c.id)}>
                <X size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
          />
        ))}
      </div>
    </section>
  );
  const caches = conseils.length - visibles.length;
  const rappelsMasques = caches > 0 && (
    <div className="regl-masques">
      <Btn onClick={toutMontrer}><span><span>Rappels masqués :</span> <span data-no-translate="">{caches}</span></span></Btn>
    </div>
  );
  const surCetAppareil = (
    <section className="bandeau" aria-label="Sur cet appareil">
      <h2 className="groupe-titre">Sur cet appareil</h2>
      <div className="regl-choix">
        <span>Thème</span><ChoixTheme />
        <span>Taille du texte</span><ChoixTexte />
        <span>Langue</span><ChoixLangue etablissement={etablissement} />
        <span>Mise à jour</span><EtatMiseAJour />
      </div>
    </section>
  );

  // ── Vue de droite (ou seule vue) ──
  let vue;
  if (haut?.niveau === 'sujet') {
    const sujet = sujetDe(haut.sujet);
    vue = (
      <div className="regl-niveau" data-reglages-sujet={sujet.id}>
        {enTete(sujet.libelle)}
        {sujet.groupes.map((g) => (
          <Groupe
            key={g.id} g={g} sujet={sujet} sections={sections} etats={etats} {...props}
            ouvrir={(d) => ouvrir(d, 'sujet', `[data-dest="${d.id}"]`)}
          />
        ))}
      </div>
    );
  } else if (haut?.niveau === 'carte') {
    const d = nav.destination(haut.dest);
    vue = (
      <div className="regl-niveau" data-reglages-carte={d.id}>
        {enTete(d.titre)}
        <ChoixCarte d={d} etablissement={etablissement} user={user} />
      </div>
    );
  } else if (section) {
    const fratrie = fratrieDe(section.id, sections);
    const plusieurs = fratrie.length > 1;
    const titre = plusieurs
      ? (section.groupe === 'modules' && section.module ? MODULES[section.module] : titreEntree(section.id))
      : (haut.titre || titreSection(section));
    vue = (
      <>
        {enTete(titre, { portee: section, rappel: RAPPELS[section.id] })}
        {plusieurs && (
          <SegmentedTabs
            tabs={fratrie.map((s) => ({ id: s.id, label: ongletDe(s) }))}
            active={section.id}
            onChange={choisirPilule}
            retourLigne
          />
        )}
        <SectionMontee
          key={`${section.id}:${haut.cible || ''}:${haut.n || 0}`}
          section={section} cible={haut.cible} {...props} revenir={direct ? retourModule : undefined}
        />
      </>
    );
  } else if (enRecherche) {
    vue = deux ? resultats : <div className="regl-niveau" data-reglages-liste="">{recherche}{resultats}</div>;
  } else if (deux) {
    const rapides = accesRapide(recents, (id) => { const d = nav.destination(id); return Boolean(d) && d.type !== 'renvoi'; }, 8);
    vue = (
      <div className="regl-niveau regl-ensemble" data-reglages-liste="">
        {manques}
        {surCetAppareil}
        {rapides.length > 0 && (
          <section className="bandeau doux regl-rapide" aria-label="Accès rapide">
            <h2 className="groupe-titre">Accès rapide</h2>
            <div className="deux-colonnes">
              {rapides.map((id) => {
                const d = nav.destination(id);
                return <LigneDestination key={id} d={d} etat={etats[id]} court attribut={{ 'data-rapide': id }} onClick={() => ouvrir(d, 'index', `[data-rapide="${id}"]`)} />;
              })}
            </div>
          </section>
        )}
        {rappelsMasques}
      </div>
    );
  } else {
    vue = (
      <div className="regl-niveau" data-reglages-liste="">
        {recherche}
        {manques}
        <nav aria-label="Rubriques des réglages">
          <ul className="bandes regl-rubriques">
            {nav.compte && (
              <li>
                <LigneRubrique
                  Icone={pictoDe(nav.compte)} titre="Mon compte" detail={<span data-no-translate="">{[user?.prenom, user?.nom].filter(Boolean).join(' ')}</span>}
                  attribut={{ 'data-dest': 'mon_compte' }} onClick={() => ouvrir(nav.compte, 'index', '[data-dest="mon_compte"]')}
                />
              </li>
            )}
            {nav.sujets.map((s) => (
              <li key={s.id}>
                <LigneRubrique
                  Icone={pictoDe({ type: 'sujet', id: s.id })} titre={s.libelle} detail={<Morceaux parties={s.exemples} />}
                  attribut={{ 'data-sujet': s.id }} onClick={() => ouvrir({ type: 'sujet', id: s.id }, 'index', `[data-sujet="${s.id}"]`)}
                />
              </li>
            ))}
          </ul>
        </nav>
        {surCetAppareil}
        {rappelsMasques}
      </div>
    );
  }

  // La rubrique où l'on se trouve, quel que soit le chemin pris pour y venir.
  const sujetCourant = pile[0]?.sujet || (haut && (nav.destination(haut.dest)?.sujet || sujetDeSection(haut.id))) || null;
  const surCompte = section?.id === 'mon_compte';

  return (
    <div ref={racineRef} className="regl" data-reglages={haut ? haut.niveau : 'index'}>
      <div className={`regl-corps${deux ? ' regl-corps--deux' : ''}`}>
        {deux && (
          <div className="regl-colonne no-print">
            <div>
              {recherche}
              <nav aria-label="Rubriques des réglages">
                <ul>
                  <li>
                    <LigneRubrique
                      Icone={SlidersHorizontal} titre="Vue d'ensemble" choisie={!haut && !enRecherche}
                      attribut={{ 'data-dest': 'ensemble' }} onClick={() => ouvrirVolet(null)}
                    />
                  </li>
                  {nav.compte && (
                    <li>
                      <LigneRubrique
                        Icone={pictoDe(nav.compte)} titre="Mon compte" choisie={surCompte}
                        attribut={{ 'data-dest': 'mon_compte' }}
                        onClick={() => ouvrirVolet({ niveau: 'section', id: 'mon_compte', cible: null, titre: 'Mon compte', depuis: 'index', n: prochaine() })}
                      />
                    </li>
                  )}
                  {nav.sujets.map((s) => (
                    <li key={s.id}>
                      <LigneRubrique
                        Icone={pictoDe({ type: 'sujet', id: s.id })} titre={s.libelle} choisie={!surCompte && Boolean(haut) && sujetCourant === s.id}
                        attribut={{ 'data-sujet': s.id }} onClick={() => ouvrirVolet({ niveau: 'sujet', sujet: s.id })}
                      />
                    </li>
                  ))}
                </ul>
              </nav>
            </div>
          </div>
        )}
        <div className="regl-vue">{vue}</div>
      </div>
    </div>
  );
}

// Une suite de mots, chacun dans son nœud : le traducteur prend l'un, laisse la
// donnée (etatsReglages.js dit lesquels). La virgule colle au mot d'avant.
function Mots({ mots }) {
  return mots.map((m, i) => (
    <React.Fragment key={i}>
      {i > 0 && m !== ',' && ' '}
      {typeof m === 'string' ? (m === ',' ? ',' : <span>{m}</span>) : <span data-no-translate="">{m.brut}</span>}
    </React.Fragment>
  ));
}

// Où en est un réglage : une encre calme, un point de couleur quand il demande
// un geste ou qu'il est ouvert au public.
function EtatReglage({ etat }) {
  if (etat.ton) return <Etat ton={etat.ton}><Mots mots={etat.mots} /></Etat>;
  return <span className="regl-etat"><Mots mots={etat.mots} /></span>;
}

// La portée avant le contrôle : qui est concerné par le changement.
function Portee({ portee, maison }) {
  const nom = maison ? <span data-no-translate="">{maison}</span> : null;
  let texte;
  if (portee.portee === 'appareil') texte = <span>{"S’applique à cet appareil."}</span>;
  else if (portee.portee === 'personne') {
    texte = portee.id === 'menu_perso'
      ? <><span>Pour vous seul, dans</span> {nom}.</>
      : <span>Pour vous seul.</span>;
  } else texte = nom ? <><span>{"Pour toute l’équipe de"}</span> {nom}.</> : <span>{"Pour toute l’équipe."}</span>;
  return <p data-portee={portee.portee}>{texte}</p>;
}

// Une rubrique, dans la colonne de gauche ou dans la liste du téléphone.
function LigneRubrique({ Icone, titre, detail = null, choisie = false, onClick, attribut }) {
  return (
    <button type="button" className="rangee regl-rubrique" aria-current={choisie ? 'page' : undefined} onClick={onClick} {...attribut}>
      <Icone size={20} strokeWidth={1.5} aria-hidden="true" className="regl-picto" />
      <span className="rangee-corps">
        <span className="rangee-titre">{titre}</span>
        {detail && <span className="rangee-detail">{detail}</span>}
      </span>
      {detail && <ChevronRight size={18} strokeWidth={1.75} aria-hidden="true" className="regl-chevron" />}
    </button>
  );
}

// Un groupe d'une rubrique : ses réglages d'appareil, changés ici même, puis
// ses lignes à ouvrir.
function Groupe({ g, sujet, sections, etats, ouvrir, ...props }) {
  const directs = g.items.filter((d) => DIRECTES.has(d.id));
  const lignes = g.items.filter((d) => !DIRECTES.has(d.id));
  return (
    <section className="groupe" aria-label={g.libelle || sujet.libelle}>
      {g.libelle && <div className="groupe-tete"><h3 className="groupe-titre">{g.libelle}</h3></div>}
      {directs.length > 0 && (
        <div className="bandeau regl-section">
          {directs.flatMap((d) => fratrieDe(d.section, sections)).map((s) => <SectionDirecte key={s.id} section={s} {...props} />)}
        </div>
      )}
      {lignes.length > 0 && (
        <div className="bandes">
          {lignes.map((d) => <LigneDestination key={d.id} d={d} etat={etats[d.id]} attribut={{ 'data-dest': d.id }} onClick={() => ouvrir(d)} />)}
        </div>
      )}
    </section>
  );
}

// Une ligne à ouvrir : son picto, son nom, ce qu'elle règle, et au bout où elle
// en est. chemin : dans un résultat, où elle se range sous le titre du groupe
// (une liste, vide quand le titre suffit). court : le nom et l'état.
function LigneDestination({ d, etat = null, onClick, attribut, chemin = null, court = false }) {
  const Icone = pictoDe(d);
  const sous = court ? null : (d.scan || d.detail);
  const action = !chemin && !court ? (d.action || (d.type === 'renvoi' ? 'Y aller' : null)) : null;
  const montrerPortee = chemin && d.type !== 'sujet' && (d.sujet === 'apparence' || (d.portee && d.portee !== 'maison'));
  const ou = [...(chemin || []), montrerPortee && PORTEES[d.portee]?.court].filter(Boolean);
  return (
    <button type="button" className="rangee regl-ouvre" onClick={onClick} {...attribut}>
      <Icone size={20} strokeWidth={1.5} aria-hidden="true" className="regl-picto" />
      <span className="rangee-corps">
        <span className="rangee-titre">{chemin ? (d.resultat || d.titre) : d.titre}</span>
        {sous && <span className="rangee-detail">{Array.isArray(sous) ? <Morceaux parties={sous} /> : sous}</span>}
        {chemin && ou.length > 0 && <span className="regl-chemin"><Morceaux parties={ou} /></span>}
      </span>
      {etat && <span className="rangee-droite"><EtatReglage etat={etat} /></span>}
      {!etat && action && <span className="rangee-droite regl-action">{action}</span>}
      {!court && <ChevronRight size={18} strokeWidth={1.75} aria-hidden="true" className="regl-chevron" />}
    </button>
  );
}

// Résultats d'une recherche, regroupés par sujet. Un réglage de l'appareil se
// change dans son résultat. L'état vide propose d'effacer ou de parcourir,
// sans inventer d'option.
function Resultats({ requete, groupes, phraseVide = null, etats, ouvrir, effacer, parcourir, shellMode, etablissement }) {
  const total = groupes.reduce((n, g) => n + g.items.length, 0);
  return (
    <section className="regl-niveau" aria-label="Résultats">
      <p aria-live="polite" className="regl-compte">
        {total > 0 && <><span data-no-translate="">{total}</span> <span>{total > 1 ? 'résultats' : 'résultat'}</span></>}
      </p>
      {total === 0 && (
        <div className="regl-vide">
          {/* Un mot que l'on cherche ici sans qu'aucun réglage le porte
              (« imprimante ») : la phrase le dit, au lieu du refus nu. */}
          {phraseVide ? (
            <p className="phrase" data-sans-reglage="">{phraseVide}</p>
          ) : (
            <p className="phrase">
              <span>Nous n’avons trouvé aucun réglage correspondant à</span>
              {' « '}<span data-no-translate="">{requete.trim()}</span>{' ».'}
            </p>
          )}
          <div className="regl-gestes">
            <Btn onClick={effacer}>Effacer la recherche</Btn>
            <Btn onClick={parcourir}>Parcourir les rubriques</Btn>
          </div>
        </div>
      )}
      {groupes.map((g) => (
        <section key={g.id} className="groupe" aria-label={g.libelle}>
          <div className="groupe-tete"><h3 className="groupe-titre">{g.libelle}</h3></div>
          <div className="bandes">
            {g.items.map((d) => {
              const direct = CONTROLES[d.id];
              if (!direct) {
                return (
                  <LigneDestination
                    key={d.cle} d={d} etat={etats[d.id]} chemin={(d.chemin || []).filter((c) => c !== g.libelle && c !== 'Réglages')}
                    attribut={{ 'data-resultat': d.id }} onClick={() => ouvrir(d)}
                  />
                );
              }
              const Icone = pictoDe(d);
              return (
                <div key={d.cle} className={`rangee regl-sur-place${direct.auBout ? ' regl-sur-place--bout' : ''}`} data-resultat={d.id}>
                  <Icone size={20} strokeWidth={1.5} aria-hidden="true" className="regl-picto" />
                  <span className="rangee-titre">{direct.titre || d.titre}</span>
                  <direct.Controle shellMode={shellMode} etablissement={etablissement} />
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </section>
  );
}

// Choix de la carte (QR codes et liens) : la carte à partager ou dont on
// imprime les chevalets. Les cartes se lisent ici, à l'ouverture de ce
// niveau seulement, comme dans Cartes & Recettes (cartes de mets, cartes
// cachées pour le consultant seul). Rien n'est choisi d'office, rien n'est
// publié : la carte interactive dit l'état de la carte et la suite.
function ChoixCarte({ d, etablissement, user }) {
  const { cartes, status, reload } = useCartes(etablissement?.id, { role: user?.role });
  const chevalet = d.id === 'qr_chevalet';
  return (
    <>
      <p className="phrase">
        {chevalet
          ? "Choisissez la carte pour ouvrir ses QR de table. Une réimpression garde le même QR."
          : "Choisissez la carte à partager."}
      </p>
      {status === 'error' && !cartes.length && (
        <div className="regl-gestes"><span className="phrase" data-ton="danger">Nous n’avons pas pu afficher vos cartes.</span><Btn onClick={reload}>Réessayer</Btn></div>
      )}
      {status === 'loading' && !cartes.length && <p className="phrase">Chargement…</p>}
      {status === 'ready' && !cartes.length && (
        <div className="regl-gestes"><span className="phrase">{'Vous n’avez aucune carte dans cet établissement.'}</span><Btn onClick={() => navigateToPage('cartes')}>Ouvrir Cartes & Recettes</Btn></div>
      )}
      {cartes.length > 0 && (
        <div className="bandes">
          {cartes.map((c) => (
            <button key={c.id} type="button" className="rangee regl-ouvre" data-carte={c.id} onClick={() => ouvrirCarteInteractive({ carteId: c.id, ancres: d.ancres })}>
              <PICTO_CARTE size={20} strokeWidth={1.5} aria-hidden="true" className="regl-picto" />
              <span className="rangee-corps">
                <span className="rangee-titre" data-no-translate="">{c.nom}</span>
                <span className="rangee-detail">{chevalet ? 'QR des tables de cette carte' : 'Publication de cette carte'}</span>
              </span>
              <ChevronRight size={18} strokeWidth={1.75} aria-hidden="true" className="regl-chevron" />
            </button>
          ))}
        </div>
      )}
    </>
  );
}

// Une liste de libellés, chacun dans son nœud : le traducteur les prend un par
// un dans le glossaire au lieu d'envoyer à l'IA chaque assemblage.
function Morceaux({ parties }) {
  return parties.map((partie, i) => (
    <React.Fragment key={partie}>
      {i > 0 && ', '}
      <span>{partie}</span>
    </React.Fragment>
  ));
}

// Un réglage de l'appareil posé dans sa rubrique ; le quitter prévient ses
// lecteurs, comme une section ouverte.
function SectionDirecte({ section, ...props }) {
  const Composant = composantDe(section);
  React.useEffect(() => () => signalerSection(section.id), [section.id]);
  return (
    <SafeModule name={section.libelle}>
      <React.Suspense fallback={<p className="phrase">Chargement…</p>}>
        <Composant {...props} signaler={() => signalerSection(section.id)} />
      </React.Suspense>
    </SafeModule>
  );
}

// La section : l'écran d'origine, isolé (un écran qui plante ne fait pas
// tomber la page). Une section dont l'écran est une fenêtre la pose elle-même
// en ligne (EnSection, Fenetres.jsx) ; les fenêtres que les autres écrans
// ouvrent restent de vraies fenêtres. `revenir` n'est donné qu'à une section
// ouverte par le raccourci d'un module : un bouton qui fermait la fenêtre
// d'origine (« Enregistrer » des textes de facture) y ramène. `cible` : le
// repère où amener la personne (data-reglage-ancre), que l'écran peut aussi
// lire (Caisse : la sous-section à ouvrir).
function SectionMontee({ section, cible = null, revenir, ...props }) {
  const Composant = composantDe(section);
  const signaler = React.useCallback(() => signalerSection(section.id), [section.id]);
  const ref = React.useRef(null);
  React.useEffect(() => (cible ? allerAncre(ref.current, cible) : undefined), [cible]);
  return (
    <div ref={ref} className={NUES.has(section.id) ? 'regl-section regl-section--nue' : 'bandeau regl-section'} data-section={section.id}>
      <SafeModule name={section.libelle}>
        <React.Suspense fallback={<p className="phrase">Chargement…</p>}>
          <Composant {...props} signaler={signaler} revenir={revenir} cible={cible} />
        </React.Suspense>
      </SafeModule>
    </div>
  );
}
