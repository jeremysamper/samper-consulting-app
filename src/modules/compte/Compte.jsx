import React from 'react';
import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import SafeModule from '../../legacy/SafeModule.jsx';
import { getBrowserWindow } from '../../legacy/legacyApi.js';
import { Btn } from '../../components/ui/index.jsx';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { useCartes } from '../../hooks/useCartes.js';
import { goBack, quandRetoursArrives } from '../../services/historyNav.js';
import { effacerCibleCompte, lireCibleCompte, navigateToPage, ouvrirCarteInteractive } from '../../services/navigationService.js';
import { signalerReglage } from '../../services/reglagesSignal.js';
import { getPermissionsForRole } from '../../data/demoData.js';
import { readText, removeStorageKeys, UI_STORAGE_KEYS } from '../../utils/storage.js';
import { allerAncre } from '../../utils/ancreReglage.js';
import { MODULES, signauxDe } from './registreReglages.js';
import { PORTEES, chercher, fratrieDe, navigationVisible, ongletDe, titreEntree, titreSection } from './navigationReglages.js';
import { PICTO_CARTE, pictoDe } from './pictosReglages.js';
import { EtatMiseAJour } from './sections/EtatMiseAJour.jsx';
import './reglages.css';

// ─────────────────────────────────────────────────────────────────────────────
// PAGE DES RÉGLAGES (page hors menu 'compte') : tout ce qui se règle dans
// l'app, au même endroit. Née le 28.10.2026 comme espace Compte du consultant,
// elle porte depuis le 12.11.2026 une section par réglage (registreReglages.js),
// chacune sous la garde de son module : chaque personne n'y voit que ce
// qu'elle règle déjà ailleurs.
//
// Navigation (03.12.2026, navigationReglages.js) : Réglages → sujet →
// destination utile. L'index montre la recherche, l'accès à Mon compte et
// huit sujets au plus, chacun avec quelques exemples. Un sujet est une liste
// pleine largeur ; une ligne ouvre la section de son domicile, au repère
// précis quand elle en nomme un (« Pourboires », « Thème »). Une recherche
// mène au réglage précis ; son retour retrouve la requête, le défilement et le
// résultat qui avait le focus.
//
// Retour : un niveau ouvert dans la page (sujet, choix de la carte, section)
// est un calque d'historique, le geste retour et Échap le referment ; le fil
// au-dessus du titre remonte d'un ou deux niveaux. Une section ouverte par le
// raccourci d'un module (ouvrirCompte) s'ouvre directement : « Retour » et le
// geste retour ramènent au module, « Tous les réglages » à l'index.
//
// Chaque section monte l'écran d'origine tel quel, dans un SafeModule. En la
// quittant, la page signale son réglage : le module d'origine relit
// (services/reglagesSignal.js). Rien ne se lit à la simple visite de l'index,
// d'un sujet ou de la recherche : les écrans montent au choix d'une ligne.
//
// Clé et événement inchangés : sc_compte_tab (ponctuelle), 'sc:compte-tab'.
// ─────────────────────────────────────────────────────────────────────────────

// La section ouverte ne se pose dans une carte qu'à partir de cette largeur de
// contenu : en dessous, le retrait de la carte faisait perdre sa colonne à une
// grille de section (réservation en ligne, deux colonnes de 340 px à la
// tablette), mesuré au banc. La section reste alors posée sur la page.
const LARGEUR_CARTE_SECTION = 1100;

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
  // Avant la première mesure : la fenêtre moins la barre latérale et les marges.
  return w ? w.innerWidth - 290 : LARGEUR_CARTE_SECTION;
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
  logo: "Il s'affiche dans la barre latérale, sur la page d'accueil et sur les factures.",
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

  // Largeur du contenu : elle décide si la section ouverte se pose dans une carte.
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
  const enCarte = shellMode !== 'telephone' && largeur >= LARGEUR_CARTE_SECTION;

  // La pile des niveaux ouverts au-dessus de l'index :
  //   { niveau: 'sujet', sujet }
  //   { niveau: 'carte', dest, depuis }                  choix de la carte
  //   { niveau: 'section', id, cible, titre, depuis, n } (direct : raccourci)
  // `depuis` : 'index', 'recherche' ou 'sujet'. `n` remonte la section à
  // chaque ouverture précise (la cible l'emporte sur l'onglet d'avant).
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

  // Section quittée (autre section, autre page, page démontée) : son module
  // d'origine relit, la nouvelle valeur s'y applique sans recharger l'app.
  const actif = section?.id || null;
  React.useEffect(() => {
    if (!isActive || !actif) return undefined;
    return () => signalerSection(actif);
  }, [actif, isActive]);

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
    if (pile.length < avant) {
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

  // Échap : la recherche efface d'abord sa saisie (dans le champ) ; ailleurs,
  // il referme le niveau ouvert, sauf sous une fenêtre ou dans un champ.
  React.useEffect(() => {
    if (!isActive || !pile.length || direct) return undefined;
    const echap = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[data-fenetre], [role="dialog"]')) return;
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
    if (d.type === 'carte') { empiler({ niveau: 'carte', dest: d.id, depuis }, depuis); return; }
    empiler({ niveau: 'section', id: d.section, cible: d.cible || null, titre: d.titre, depuis, n: prochaine() }, depuis);
  };
  const choisirPilule = (id) => setPile((p) => {
    const dernier = p[p.length - 1];
    return [...p.slice(0, -1), { ...dernier, id, cible: null, titre: null, parPilule: true, n: prochaine() }];
  });
  const effacer = () => { setRequete(''); rechercheRef.current?.focus(); };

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
    const premier = { cle: 'index', libelle: enRecherche ? libelleResultats : 'Réglages', action: () => remonter(0) };
    if (haut.niveau !== 'sujet' && haut.depuis === 'sujet' && pile[0]?.niveau === 'sujet') {
      return [{ ...premier, libelle: 'Réglages' }, { cle: 'sujet', libelle: sujetDe(pile[0].sujet)?.libelle, action: () => remonter(1) }];
    }
    return [premier];
  };
  const fil = (
    <nav aria-label="Fil de navigation" className="no-print">
      <ol style={st.fil}>
        {filDe().map((item, i) => (
          <li key={item.cle} style={st.filItem}>
            {i > 0 && <span aria-hidden="true" style={st.filSep}>›</span>}
            <button type="button" className="reglages-fil" style={st.filBouton} onClick={item.action}>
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
    <div style={st.recherche} role="search" className="reglages-recherche">
      <Search size={18} strokeWidth={1.75} aria-hidden="true" style={st.rechercheIcone} />
      <input
        ref={rechercheRef}
        type="search"
        value={requete}
        onChange={(e) => setRequete(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape' && requete) { e.stopPropagation(); e.preventDefault(); setRequete(''); } }}
        placeholder="Chercher un réglage"
        aria-label="Chercher un réglage"
        style={st.rechercheChamp}
        data-reglages-recherche=""
      />
      {enRecherche && (
        <button type="button" onClick={effacer} aria-label="Effacer la recherche" style={st.rechercheEffacer}>
          <X size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}
    </div>
  );

  const nomMaison = maison ? <span data-no-translate="">{maison}</span> : null;

  const indexVue = (
    <div className="reglages-index" data-reglages-liste="">
      <div style={st.indexTete}>
        {nomMaison && <p style={st.maison}><span>Établissement</span> {nomMaison}</p>}
        {nav.compte && (
          <button
            type="button"
            className="reglages-lien"
            style={st.lienCompte}
            data-dest="mon_compte"
            onClick={() => ouvrir(nav.compte, 'index', '[data-dest="mon_compte"]')}
          >
            Mon compte
          </button>
        )}
      </div>
      {recherche}
      {enRecherche ? (
        <Resultats
          requete={requete}
          groupes={chercher(nav.index, requete)}
          phraseVide={nav.sansReglage(requete)}
          ouvrir={(d) => ouvrir(d, 'recherche', `[data-resultat="${d.id}"]`)}
          effacer={effacer}
          parcourir={() => { setRequete(''); }}
        />
      ) : (
        <nav aria-label="Rubriques des réglages">
          <ul className="reglages-sujets" data-cadre="" style={st.carteListe}>
            {nav.sujets.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  className="reglages-ligne"
                  style={st.ligneSujet}
                  data-sujet={s.id}
                  onClick={() => ouvrir({ type: 'sujet', id: s.id }, 'index', `[data-sujet="${s.id}"]`)}
                >
                  <Picto Icone={pictoDe({ type: 'sujet', id: s.id })} grand />
                  <span style={st.ligneTexte}>
                    <span style={st.sujetTitre}>{s.libelle}</span>
                    {s.exemples.length > 0 && <span style={st.ligneDetail}><Morceaux parties={s.exemples} /></span>}
                  </span>
                  <ChevronRight size={18} strokeWidth={1.75} aria-hidden="true" style={st.chevron} className="reglages-chevron" />
                </button>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {!enRecherche && <EtatMiseAJour />}
    </div>
  );

  const enTete = (titre, { portee = null, rappel = null } = {}) => (
    <div style={st.enTete} className="no-print">
      <div style={st.enTeteLigne}>
        {fil}
        {direct && <Btn variant="ghost" onClick={() => setPile([])} style={st.tous}>Tous les réglages</Btn>}
      </div>
      <h2 ref={titreRef} tabIndex={-1} style={st.titre}>{titre}</h2>
      {portee && <Portee portee={portee} maison={maison} />}
      {rappel && <p style={st.rappel}>{rappel}</p>}
    </div>
  );

  let corps = null;
  if (haut?.niveau === 'sujet') {
    const sujet = sujetDe(haut.sujet);
    corps = (
      <div className="reglages-index" data-reglages-sujet={sujet.id}>
        <div style={st.enTete} className="no-print">
          <div style={st.enTeteLigne}>
            {fil}
            {nomMaison && <p style={{ ...st.maison, marginLeft: 'auto' }}><span>Établissement</span> {nomMaison}</p>}
          </div>
          <h2 ref={titreRef} tabIndex={-1} style={st.titre}>{sujet.libelle}</h2>
        </div>
        {sujet.groupes.map((g) => (
          <section key={g.id} aria-label={g.libelle || sujet.libelle} style={st.groupe}>
            {g.libelle && <h3 style={st.groupeTitre}>{g.libelle}</h3>}
            {g.portee && <Portee portee={g.portee} maison={maison} petit />}
            <ul data-cadre="" style={st.carteListe} className="reglages-lignes">
              {g.items.map((d) => (
                <li key={d.id}>
                  <LigneDestination d={d} attribut={{ 'data-dest': d.id }} onClick={() => ouvrir(d, 'sujet', `[data-dest="${d.id}"]`)} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    );
  } else if (haut?.niveau === 'carte') {
    const d = nav.destination(haut.dest);
    corps = (
      <div className="reglages-index" data-reglages-carte={d.id}>
        {enTete(d.titre)}
        <ChoixCarte
          d={d}
          etablissement={etablissement}
          user={user}
        />
      </div>
    );
  } else if (section) {
    const fratrie = fratrieDe(section.id, sections);
    const plusieurs = fratrie.length > 1;
    const titre = plusieurs
      ? (section.groupe === 'modules' && section.module ? MODULES[section.module] : titreEntree(section.id))
      : (haut.titre || titreSection(section));
    corps = (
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
          section={section}
          cible={haut.cible}
          user={user}
          etablissement={etablissement}
          permissions={permissions}
          shellMode={shellMode}
          revenir={direct ? retourModule : undefined}
          enCarte={enCarte}
        />
      </>
    );
  }

  return (
    <div ref={racineRef} style={st.racine} data-reglages={haut ? haut.niveau : 'index'}>
      {haut ? corps : indexVue}
    </div>
  );
}

// La portée avant le contrôle : qui est concerné par le changement.
function Portee({ portee, maison, petit = false }) {
  const valeur = typeof portee === 'string' ? portee : portee?.portee;
  const id = typeof portee === 'string' ? null : portee?.id;
  const nom = maison ? <span data-no-translate="">{maison}</span> : null;
  let texte;
  if (valeur === 'appareil') texte = <span>{"S'applique à cet appareil."}</span>;
  else if (valeur === 'personne') {
    texte = (id === 'menu_perso' || (petit && nom))
      ? <><span>Pour vous seul, dans</span> {nom}.</>
      : <span>Pour vous seul.</span>;
  } else texte = nom ? <><span>{"Pour toute l'équipe de"}</span> {nom}.</> : <span>{"Pour toute l'équipe."}</span>;
  return <p style={petit ? st.porteePetite : st.portee} data-portee={valeur}>{texte}</p>;
}

// Une ligne de sujet ou de résultat : un seul bouton sur toute la largeur.
function LigneDestination({ d, onClick, attribut, chemin = false }) {
  const sous = d.scan || d.detail;
  const action = d.action || (d.type === 'renvoi' ? 'Y aller' : null);
  const montrerPortee = chemin && d.type !== 'sujet' && (d.sujet === 'apparence' || (d.portee && d.portee !== 'maison'));
  return (
    <button type="button" className="reglages-ligne" style={st.ligne} onClick={onClick} {...attribut}>
      <Picto Icone={pictoDe(d)} />
      <span style={st.ligneTexte}>
        <span style={st.ligneTitre}>{chemin ? (d.resultat || d.titre) : d.titre}</span>
        {sous && <span style={st.ligneDetail}>{Array.isArray(sous) ? <Morceaux parties={sous} /> : sous}</span>}
        {chemin && d.chemin?.length > 0 && (
          <span style={st.chemin}>
            {d.chemin.map((c, i) => (
              <React.Fragment key={`${c}-${i}`}>
                {i > 0 && <span aria-hidden="true"> › </span>}
                <span>{c}</span>
              </React.Fragment>
            ))}
          </span>
        )}
        {/* data-cadre : la puce garde sa pilule (« Pastilles en texte » d'app.css). */}
        {montrerPortee && <span style={st.puce} data-cadre="">{PORTEES[d.portee]?.court}</span>}
      </span>
      {action && !chemin && <span style={st.action} className="reglages-action">{action}</span>}
      <ChevronRight size={18} strokeWidth={1.75} aria-hidden="true" style={st.chevron} className="reglages-chevron" />
    </button>
  );
}

// Résultats d'une recherche, regroupés par sujet ; l'état vide propose
// d'effacer ou de parcourir, sans inventer d'option.
function Resultats({ requete, groupes, phraseVide = null, ouvrir, effacer, parcourir }) {
  const total = groupes.reduce((n, g) => n + g.items.length, 0);
  return (
    <section aria-label="Résultats" style={st.resultats}>
      <h2 style={st.resultatsTitre}>Résultats</h2>
      <p aria-live="polite" style={st.compte}>
        {total > 0 && <><span data-no-translate="">{total}</span> <span>{total > 1 ? 'résultats' : 'résultat'}</span></>}
      </p>
      {total === 0 && (
        <div style={st.vide}>
          {/* Un mot que l'on cherche ici sans qu'aucun réglage le porte
              (« imprimante ») : la phrase le dit, au lieu du refus nu. */}
          {phraseVide ? (
            <p style={st.videTexte} data-sans-reglage="">{phraseVide}</p>
          ) : (
            <p style={st.videTexte}>
              <span>Aucun réglage ne correspond à</span>
              {' « '}<span data-no-translate="">{requete.trim()}</span>{' ».'}
            </p>
          )}
          <div style={st.videActions}>
            <Btn variant="ghost" onClick={effacer} style={st.btn44}>Effacer la recherche</Btn>
            <Btn variant="ghost" onClick={parcourir} style={st.btn44}>Parcourir les rubriques</Btn>
          </div>
        </div>
      )}
      {groupes.map((g) => (
        <section key={g.id} aria-label={g.libelle} style={st.groupe}>
          <h3 style={st.groupeTitre}>{g.libelle}</h3>
          <ul data-cadre="" style={st.carteListe} className="reglages-lignes">
            {g.items.map((d) => (
              <li key={d.cle}>
                <LigneDestination d={d} chemin attribut={{ 'data-resultat': d.id }} onClick={() => ouvrir(d)} />
              </li>
            ))}
          </ul>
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
    <div style={st.groupe}>
      <p style={st.consigne}>
        {chevalet
          ? "Les chevalets se trouvent dans la carte interactive. Choisissez la carte : ses QR des tables s'ouvrent, avec la salle et la table de chacun. Réimprimer garde le même QR."
          : "Choisissez la carte à partager. Si elle n'est pas encore publiée, la carte interactive indique la marche à suivre."}
      </p>
      {status === 'error' && !cartes.length && (
        <div style={st.vide}>
          <p style={st.videTexte}>Les cartes ne se lisent pas.</p>
          <div style={st.videActions}><Btn variant="ghost" onClick={reload} style={st.btn44}>Réessayer</Btn></div>
        </div>
      )}
      {status === 'loading' && !cartes.length && <p style={st.attente}>Chargement…</p>}
      {status === 'ready' && !cartes.length && (
        <div style={st.vide}>
          <p style={st.videTexte}>{"Aucune carte dans cet établissement."}</p>
          <div style={st.videActions}><Btn variant="ghost" onClick={() => navigateToPage('cartes')} style={st.btn44}>Ouvrir Cartes & Recettes</Btn></div>
        </div>
      )}
      {cartes.length > 0 && (
        <ul data-cadre="" style={st.carteListe} className="reglages-lignes">
          {cartes.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className="reglages-ligne"
                style={st.ligne}
                data-carte={c.id}
                onClick={() => ouvrirCarteInteractive({ carteId: c.id, ancres: d.ancres })}
              >
                <Picto Icone={PICTO_CARTE} />
                <span style={st.ligneTexte}>
                  <span style={st.ligneTitre} data-no-translate="">{c.nom}</span>
                  <span style={st.ligneDetail}>{chevalet ? 'QR des tables de cette carte' : 'Publication de cette carte'}</span>
                </span>
                <span style={st.action} className="reglages-action">Ouvrir</span>
                <ChevronRight size={18} strokeWidth={1.75} aria-hidden="true" style={st.chevron} className="reglages-chevron" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Le picto d'une ligne (pictosReglages.js), au trait fin et sans cercle,
// comme la maquette : il aide à reconnaître la ligne, le libellé reste seul
// porteur du sens (aria-hidden). Sa taille suit le texte de la ligne :
// 24 px pour un sujet de l'index (titre en --t3), 20 px ailleurs (--t2).
function Picto({ Icone, grand = false }) {
  if (!Icone) return null;
  const taille = grand ? 24 : 20;
  return (
    <span style={{ ...st.picto, width: taille }} className="reglages-picto" aria-hidden="true">
      <Icone size={taille} strokeWidth={1.5} />
    </span>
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

// La section : l'écran d'origine, isolé (un écran qui plante ne fait pas
// tomber la page). Une section dont l'écran est une fenêtre la pose elle-même
// en ligne (EnSection, Fenetres.jsx) ; les fenêtres que les autres écrans
// ouvrent restent de vraies fenêtres. `revenir` n'est donné qu'à une section
// ouverte par le raccourci d'un module : un bouton qui fermait la fenêtre
// d'origine (« Enregistrer » des textes de facture) y ramène. `cible` : le
// repère où amener la personne (data-reglage-ancre), que l'écran peut aussi
// lire (Caisse : la sous-section à ouvrir).
function SectionMontee({ section, cible = null, user, etablissement, permissions, shellMode, revenir, enCarte = false }) {
  const Composant = composantDe(section);
  const signaler = React.useCallback(() => signalerSection(section.id), [section.id]);
  const ref = React.useRef(null);
  React.useEffect(() => (cible ? allerAncre(ref.current, cible) : undefined), [cible]);
  return (
    <div
      ref={ref}
      style={enCarte ? st.sectionCarte : st.section}
      className={enCarte ? 'reglages-section' : undefined}
      data-cadre={enCarte ? '' : undefined}
      data-section={section.id}
    >
      <SafeModule name={section.libelle}>
        <React.Suspense fallback={<p style={st.attente}>Chargement…</p>}>
          <Composant
            user={user}
            etablissement={etablissement}
            permissions={permissions}
            shellMode={shellMode}
            signaler={signaler}
            revenir={revenir}
            cible={cible}
          />
        </React.Suspense>
      </SafeModule>
    </div>
  );
}

const carte = {
  background: 'var(--zone)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--rule-soft)',
  borderRadius: 'var(--r-lg)', boxShadow: 'var(--sh)', boxSizing: 'border-box', minWidth: 0,
};

const st = {
  racine: { display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0, width: '100%' },
  // En-tête de l'index : l'établissement, et Mon compte à droite.
  indexTete: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', minWidth: 0 },
  maison: { margin: 0, fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.4, overflowWrap: 'anywhere' },
  lienCompte: {
    minHeight: 44, padding: '0 12px', marginLeft: 'auto', borderWidth: 0, borderStyle: 'none',
    borderRadius: 'var(--r-full)', color: 'var(--lien)', fontFamily: 'var(--font)', fontSize: 'var(--t2)', fontWeight: 'var(--g3)', cursor: 'pointer',
  },
  // Recherche : une pilule pleine largeur, comme le modèle.
  recherche: {
    display: 'flex', alignItems: 'center', gap: 8, minHeight: 48, padding: '0 6px 0 14px', boxSizing: 'border-box',
    width: '100%',
    background: 'var(--surface)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)', borderRadius: 'var(--r-full)',
    flexShrink: 0,
  },
  rechercheIcone: { flexShrink: 0, color: 'var(--text3)' },
  rechercheChamp: {
    flex: 1, minWidth: 0, minHeight: 44, padding: 0, background: 'transparent', borderWidth: 0, borderStyle: 'none',
    outline: 'none', color: 'var(--text)', fontFamily: 'var(--font)', fontSize: 'var(--t2)',
  },
  rechercheEffacer: {
    width: 40, height: 40, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    background: 'transparent', borderWidth: 0, borderStyle: 'none', borderRadius: 'var(--r-full)', color: 'var(--text2)', cursor: 'pointer',
  },
  // Une liste : une carte blanche, ses lignes séparées par un filet doux
  // (reglages.css), une ligne est un bouton pleine largeur.
  carteListe: { ...carte, listStyle: 'none', margin: 0, padding: '4px 0', overflow: 'hidden' },
  ligneSujet: {
    display: 'flex', alignItems: 'center', gap: 20, width: '100%', minHeight: 72, padding: '14px 20px', boxSizing: 'border-box',
    borderWidth: 0, borderStyle: 'none', color: 'var(--text)', fontFamily: 'var(--font)', textAlign: 'left', cursor: 'pointer',
  },
  ligne: {
    display: 'flex', alignItems: 'center', gap: 14, width: '100%', minHeight: 'var(--ligne-aeree)', padding: '12px 20px', boxSizing: 'border-box',
    borderWidth: 0, borderStyle: 'none', color: 'var(--text)', fontFamily: 'var(--font)', textAlign: 'left', cursor: 'pointer',
  },
  ligneTexte: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 3 },
  sujetTitre: { fontSize: 'var(--t3)', fontWeight: 'var(--g2)', lineHeight: 1.25, overflowWrap: 'anywhere' },
  ligneTitre: { fontSize: 'var(--t2)', fontWeight: 'var(--g2)', lineHeight: 1.3, overflowWrap: 'anywhere' },
  ligneDetail: { fontSize: 'var(--t2)', fontWeight: 'var(--g1)', color: 'var(--text2)', lineHeight: 1.4, overflowWrap: 'anywhere' },
  chemin: { fontSize: 'var(--t1)', color: 'var(--text3)', lineHeight: 1.4, overflowWrap: 'anywhere' },
  puce: {
    display: 'inline-block', marginTop: 4, padding: '2px 10px', borderRadius: 'var(--r-full)', background: 'var(--piste)',
    color: 'var(--text2)', fontSize: 'var(--t1)', fontWeight: 'var(--g2)', lineHeight: 1.5,
  },
  action: { flexShrink: 0, maxWidth: '45%', textAlign: 'right', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--lien)', lineHeight: 1.3 },
  chevron: { flexShrink: 0, color: 'var(--text3)' },
  picto: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, color: 'var(--text2)' },
  // Un groupe : son titre posé sur la page, sa portée, sa liste.
  groupe: { display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 },
  groupeTitre: { margin: '4px 0 0', fontSize: 'var(--t2)', fontWeight: 'var(--g3)', fontFamily: 'var(--font)', color: 'var(--lien)', lineHeight: 1.3 },
  resultats: { display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 },
  resultatsTitre: { margin: 0, fontSize: 'var(--t3)', fontWeight: 'var(--g2)', fontFamily: 'var(--font)', color: 'var(--text)', lineHeight: 1.25 },
  compte: { position: 'absolute', width: 1, height: 1, margin: -1, padding: 0, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' },
  vide: { display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'flex-start' },
  videTexte: { margin: 0, fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.5, overflowWrap: 'anywhere' },
  videActions: { display: 'flex', gap: 8, flexWrap: 'wrap' },
  consigne: { margin: 0, fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.5, maxWidth: 720 },
  // En-tête d'un niveau : le fil, le titre, la portée.
  enTete: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
  enTeteLigne: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', minWidth: 0 },
  fil: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 2, listStyle: 'none', margin: 0, padding: 0, minWidth: 0 },
  filItem: { display: 'inline-flex', alignItems: 'center', gap: 2, minWidth: 0 },
  filSep: { color: 'var(--text3)', fontSize: 'var(--t2)', padding: '0 2px' },
  filBouton: {
    display: 'inline-flex', alignItems: 'center', gap: 4, minHeight: 44, padding: '0 8px', marginLeft: -8,
    borderWidth: 0, borderStyle: 'none', borderRadius: 'var(--r-full)',
    color: 'var(--lien)', fontFamily: 'var(--font)', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', textAlign: 'left', cursor: 'pointer',
  },
  titre: { margin: 0, fontSize: 'var(--t5)', fontWeight: 'var(--g2)', fontFamily: 'var(--font)', color: 'var(--text)', lineHeight: 1.15, outline: 'none', overflowWrap: 'anywhere' },
  portee: { margin: '2px 0 0', fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.45, overflowWrap: 'anywhere' },
  porteePetite: { margin: '-4px 0 0', fontSize: 'var(--t1)', color: 'var(--text3)', lineHeight: 1.45, overflowWrap: 'anywhere' },
  rappel: { margin: 0, fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.45 },
  tous: { minHeight: 44, flexShrink: 0, marginLeft: 'auto' },
  btn44: { minHeight: 44 },
  section: { display: 'flex', flexDirection: 'column', minWidth: 0, width: '100%' },
  sectionCarte: { ...carte, display: 'flex', flexDirection: 'column', width: '100%', padding: '20px 22px' },
  attente: { margin: 0, fontSize: 'var(--t2)', color: 'var(--text2)' },
};
