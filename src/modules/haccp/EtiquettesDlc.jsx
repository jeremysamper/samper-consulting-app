import React from 'react';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import ChampRecherche from '../../components/ui/ChampRecherche.jsx';
import { BoutonActions, st as stFenetre } from '../../components/ui/Fenetres.jsx';
import { Btn, Compte, GroupeListe } from '../../components/ui/index.jsx';
import { confirmLegacy, notifyLegacy } from '../../legacy/legacyApi.js';
import { pdfUtils } from '../../services/pdf.js';
import { makeSearchMatcher, normalizeSearch } from '../../utils/searchText.js';
import { agentDisponible } from '../../services/printQueue.js';
import { zurichToday } from '../../utils/zurichTime.js';
import {
  ETIQUETTE_MEDIA, ETIQUETTE_MODES, ETIQUETTE_PERSO_CATEGORIE,
  QUANTITE_MAX, QUANTITE_MIN,
  calculerDlc, diversPourMode, dureeVieMode, estDivers, estEligible, formatDateFr, getMode,
  lignesEtiquette, motifNonEligible,
} from '../../utils/etiquettesDlc.js';
import EtiquettePersoForm from './EtiquettePersoForm.jsx';
import { DernierLot, imprimerLot } from './impressionEtiquettes.jsx';
import { hs } from './HACCP.styles.js';

// ─────────────────────────────────────────────────────────────────────────────
// ÉTIQUETTES DLC - poste d'étiquetage du module HACCP
//
// Imprime en une seule opération les étiquettes de DLC de plusieurs
// préparations, vers une Brother QL-820NWB en AirPrint. Le transport
// d'impression est le système natif de l'OS : l'app produit un PDF à la
// dimension exacte de l'étiquette (une page = une étiquette), la tablette
// imprime. Aucun driver, aucun SDK, aucune configuration matérielle.
//
// Le PDF est OUVERT, jamais imprimé par le navigateur : imprimer une page web
// fait ajouter au système son en-tête et son pied de page, et l'URL du document
// ressortait imprimée en bas de l'étiquette. Le visualiseur PDF, lui, sort la
// page telle quelle.
//
// ─── UN LOT, PLUSIEURS MODES ─────────────────────────────────────────────────
// Un lot portait UN seul mode : changer de mode purgeait la sélection devenue
// inéligible. En service, l'étiquetage ne se range pas comme ça : on compte
// 3 étiquettes de guacamole frais, puis on passe au congélateur pour 2 abricots
// confits, et les trois premières ne doivent pas disparaître.
//
// La sélection est donc tenue PAR MODE (`lots`), et les dates aussi
// (`datesParMode`). Changer d'onglet ne retire plus rien : il montre un autre
// plan de travail. La génération parcourt les modes dans l'ordre et sort un PDF
// unique, les étiquettes groupées par mode, une pile par destination.
//
// Les dates sont par mode et NON partagées, même pour un champ de même nom :
// une préparation fabriquée lundi et surgelée mercredi porte une date de
// fabrication qui n'est pas celle du lot frais du jour. Partager le champ
// aurait réécrit en silence la date d'un lot déjà composé, inacceptable sur un
// document d'autocontrôle.
//
// ─── LA LISTE EST LE MIROIR DE CARTES & RECETTES ─────────────────────────────
// Elle se recharge sur event realtime, donc une fiche créée, renommée, archivée
// ou supprimée là-bas se voit ici sans rechargement de page. Une fiche
// supprimée pendant qu'elle était cochée quitte aussi la sélection, sinon le
// compteur du bas annoncerait des étiquettes que la génération ne produirait
// pas.
//
// Les lectures sont STRICTES : une erreur remonte au lieu de rendre []. Sans
// ça, le réveil d'une tablette (JWT expiré, réseau pas encore revenu) rendait
// une liste vide, la purge prenait toutes les lignes cochées pour des fiches
// supprimées, et la sélection s'effaçait sous les doigts de l'opérateur :
// « je coche et ça ne coche pas ». On garde désormais la dernière liste valide,
// on le dit, et on réessaie.
//
// En tête de liste, hors recherche, les cases « Divers » : des étiquettes
// génériques (3 / 5 / 7 jours au froid positif, 90 jours au congélateur) pour
// un bac qui n'a pas de fiche. Elles vivent dans utils/etiquettesDlc.js, pas en
// base : elles valent pour tous les établissements, ne polluent aucun
// référentiel, et restent imprimables même quand la base est injoignable.
//
// Viennent ensuite les « étiquettes maison » (table etiquettes_perso) : la liste
// propre à l'établissement, pour les préparations courantes qui n'ont pas de
// fiche recette et méritent mieux qu'un bac étiqueté « Divers 3 jours ». Elles
// se créent depuis cet onglet, en plein service, par qui étiquette.
//
// Modifier ou supprimer, en revanche, s'arrête au responsable cuisine : une
// durée de vie relève de l'autocontrôle, la corriger alors que la brigade
// l'utilise déjà est une décision de responsable. La garde d'interface
// (canGererEtiquettes) est doublée par les politiques RLS de la table : le front
// cache les boutons, la base refuse l'écriture.
//
// La sélection est en état de composant : quitter l'onglet la perd, comportement
// accepté pour cette version.
// ─────────────────────────────────────────────────────────────────────────────

// Rôles autorisés à modifier et supprimer une étiquette maison. Liste explicite
// et non canManageModule('haccp') : le droit « gérer » du module HACCP est
// configurable dans Rôles & accès et exclut le responsable cuisine par défaut,
// alors que c'est précisément lui le garant des durées de vie. Miroir exact des
// politiques etiquettes_perso_update / _delete (migration 20260802).
const ROLES_GESTION_ETIQUETTES = ['consultant', 'patron', 'resp_cuisine'];

// Réessai après un échec de lecture (réveil de tablette, coupure réseau) :
// l'attente double à chaque échec, plafonnée à 30 s. Même contrat que le module
// Recettes, qui a essuyé le même défaut.
const RETRY_MIN_MS = 4000;
const RETRY_MAX_MS = 30000;

const MODE_IDS = ETIQUETTE_MODES.map(m => m.id);

// Identité stable pour un mode sans sélection : sert de dépendance à des
// useMemo / useCallback, un `{}` neuf à chaque rendu les invaliderait tous.
const VIDE = Object.freeze({});

const lotsVides = () => Object.fromEntries(MODE_IDS.map(id => [id, {}]));

// Chaque mode part avec SES dates, toutes au jour même : le cas courant est
// « tout ce que j'étiquette maintenant a été fait maintenant ».
const datesInitiales = (jour) => Object.fromEntries(
  ETIQUETTE_MODES.map(m => [m.id, Object.fromEntries(m.dates.map(d => [d.id, jour]))]),
);

const es = {
  dlc: { fontWeight: 'var(--g3)', color: 'var(--text)' },
  pas: { width: 44, height: 44, flexShrink: 0, padding: 0, borderWidth: 0, background: 'transparent', color: 'var(--text)', fontSize: 'var(--t5)', lineHeight: 1, cursor: 'pointer', touchAction: 'manipulation' },
  quantite: { width: 56, minHeight: 44, boxSizing: 'border-box', padding: '4px 6px', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)', borderRadius: 'var(--r)', fontSize: 'var(--t3)', textAlign: 'center', color: 'var(--text)', background: 'var(--surface)', fontFamily: 'var(--font)', outline: 'none' },
  // Le nombre d'étiquettes déjà choisies dans un mode, à côté de son nom : un
  // autre mode en contient, cela se lit sans quitter l'écran.
  compte: { marginLeft: 7, fontWeight: 'var(--g1)', color: 'var(--text2)' },
};

// Traduction des seules erreurs Postgres qui veulent dire quelque chose au
// poste d'étiquetage. Le reste part en message générique : un code SQL brut
// affiché en cuisine n'aide personne à finir son service.
const messageErreurPerso = (err) => {
  if (err?.code === '23505') return 'Une étiquette porte déjà ce nom.';
  if (err?.code === '42501' || /row.level security/i.test(err?.message || '')) {
    return 'Votre rôle ne permet pas cette action.';
  }
  return 'Vos modifications n’ont pas été enregistrées. Réessayez dans un instant.';
};

const EtiquettesDlc = ({ etabId, legacySB, user }) => {
  const today = zurichToday();

  const [recettes, setRecettes] = React.useState([]);
  // Étiquettes maison de l'établissement (table etiquettes_perso).
  const [perso, setPerso] = React.useState([]);
  // 'loading' = premier chargement, 'ready' = liste à jour, 'error' = la
  // dernière lecture a échoué (la liste affichée est celle d'avant, conservée).
  const [status, setStatus] = React.useState(() => (legacySB ? 'loading' : 'ready'));
  // null = modale fermée, {} = création, étiquette = modification.
  const [formPerso, setFormPerso] = React.useState(null);
  const [savingPerso, setSavingPerso] = React.useState(false);
  const canGererEtiquettes = ROLES_GESTION_ETIQUETTES.includes(user?.role);
  const [modeId, setModeId] = React.useState('frais');
  // Sélection PAR MODE : { frais: { id → quantité }, surgelation: {…}, … }.
  // La présence de la clé = sélection. Changer de mode change de plan de
  // travail, il ne retire jamais rien.
  const [lots, setLots] = React.useState(lotsVides);
  // Dates PAR MODE, jamais partagées entre modes (cf. en-tête de fichier).
  const [datesParMode, setDatesParMode] = React.useState(() => datesInitiales(today));
  const [search, setSearch] = React.useState('');
  const [searchApplied, setSearchApplied] = React.useState('');
  // Miroir des sélections lisible depuis le rechargement realtime, dont les
  // dépendances ne comportent pas `lots` : sans lui, la purge des fiches
  // supprimées travaillerait sur une sélection périmée.
  const lotsRef = React.useRef(lots);
  React.useEffect(() => { lotsRef.current = lots; }, [lots]);
  // id → 'recette' | 'perso', photo du dernier chargement. Sert uniquement à
  // nommer la bonne origine quand une ligne sélectionnée disparaît des deux
  // listes : à ce moment-là, plus rien d'autre ne sait d'où elle venait.
  const sourcesRef = React.useRef(new Map());
  const [busy, setBusy] = React.useState(false);
  const [progress, setProgress] = React.useState(null);
  // Dernier lot produit. Le lien vers le PDF n'apparaît QUE si l'ouverture
  // automatique a échoué : en marche normale l'opérateur a déjà le PDF sous les
  // yeux, un lien de plus en bas de l'écran n'est que du bruit.
  const [dernierLot, setDernierLot] = React.useState(null);
  // Agent d'impression du restaurant : présent = le lot part directement sur
  // l'imprimante, absent = feuille d'impression système. Jamais bloquant.
  const [agent, setAgent] = React.useState(null);
  const urlsRef = React.useRef([]);
  React.useEffect(() => () => {
    urlsRef.current.forEach(u => { try { URL.revokeObjectURL(u); } catch { /* déjà libérée */ } });
  }, []);

  const modeCourant = getMode(modeId);
  // Sélection et dates du mode affiché. Tout le reste de l'écran (liste,
  // steppers, DLC) ne connaît que celles-là.
  const quantites = lots[modeId] || VIDE;
  const dates = datesParMode[modeId] || VIDE;
  // Cases Divers du mode courant. Épinglées en tête et rendues hors du filtre :
  // la recherche ne les masque jamais.
  const divers = React.useMemo(() => diversPourMode(modeId), [modeId]);

  // ─── Chargement des recettes + étiquettes maison, et realtime ───
  // L'onglet suit Cartes & Recettes en direct : toute création, modification ou
  // suppression de fiche y déclenche un event Postgres, donc un rechargement de
  // cette liste. `listRecettes` n'est pas mise en cache, il n'y a rien à
  // invalider : la liste affichée est toujours celle de la base.
  //
  // Les deux tables sont rechargées ENSEMBLE et non par deux effets séparés :
  // la purge ci-dessous compare la sélection à l'ensemble des lignes vivantes,
  // et un rechargement partiel prendrait les lignes de l'autre table pour des
  // disparues : elle viderait la sélection à chaque event.
  const reloadRef = React.useRef(null);
  React.useEffect(() => {
    if (!legacySB) { setRecettes([]); setPerso([]); setStatus('ready'); return; }
    let mounted = true;
    let retryTimer = null;
    let retryDelay = RETRY_MIN_MS;

    const reload = async () => {
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      try {
        // Lecture stricte des fiches : une erreur remonte et interrompt le
        // rechargement, au lieu de rendre [] - sinon un réveil de tablette avec
        // une lecture ratée viderait la liste ET la sélection d'étiquettes en
        // cours (la purge plus bas prendrait toutes les lignes pour supprimées).
        // Les étiquettes maison restent tolérantes (la migration 20260802 peut
        // ne pas être appliquée) mais on retient si leur lecture a abouti.
        let persoOk = true;
        const [list, listPerso] = await Promise.all([
          legacySB.db.listRecettes(etabId, { strict: true }),
          legacySB.db.listEtiquettesPerso
            ? legacySB.db.listEtiquettesPerso(etabId, { strict: true }).catch(() => { persoOk = false; return []; })
            : [],
        ]);
        if (!mounted) return;
        // Les recettes archivées ne sont plus produites : pas d'étiquette.
        const actives = (list || []).filter(r => r.statut !== 'archivée');
        // `categorie` posée ici et non en base : c'est un libellé d'affichage,
        // qui sert aussi de matière à la recherche (cf. `visibles`).
        const maison = (listPerso || []).map(p => ({ ...p, categorie: ETIQUETTE_PERSO_CATEGORIE }));
        setRecettes(actives);
        // Lecture maison en échec : on garde la liste déjà affichée plutôt que
        // de la remplacer par du vide.
        if (persoOk) setPerso(maison);

        // Purge des lignes sélectionnées puis supprimées (ou archivées) depuis
        // un autre poste, TOUS MODES CONFONDUS : une fiche supprimée doit
        // quitter le lot frais comme le lot surgélation. Sans elle, le compteur
        // du bas annoncerait des étiquettes que la génération ne produirait pas.
        const vivants = new Set([...actives.map(r => r.id), ...maison.map(p => p.id)]);
        const perdues = new Set();
        MODE_IDS.forEach((id) => {
          Object.keys(lotsRef.current[id] || {}).forEach((ligneId) => {
            if (estDivers(ligneId) || vivants.has(ligneId)) return;
            // Une ligne dont la liste d'origine n'a pas pu être relue n'est pas
            // « disparue » : on ne retire de la sélection que ce qu'on a
            // réellement vérifié auprès de la base.
            if (!persoOk && sourcesRef.current.get(ligneId) === 'perso') return;
            perdues.add(ligneId);
          });
        });
        if (perdues.size) {
          setLots(prev => Object.fromEntries(MODE_IDS.map((id) => {
            const restant = {};
            Object.entries(prev[id] || {}).forEach(([ligneId, n]) => {
              if (!perdues.has(ligneId)) restant[ligneId] = n;
            });
            return [id, restant];
          })));
          // Provenance relevée AVANT mise à jour de la table des sources : une
          // ligne disparue n'est plus dans aucune des deux listes, seule la
          // photo précédente sait laquelle des deux la portait. L'opérateur doit
          // savoir où la ligne a été supprimée pour la recréer au bon endroit.
          const disparues = [...perdues];
          const nbMaison = disparues.filter(id => sourcesRef.current.get(id) === 'perso').length;
          const nbFiches = disparues.length - nbMaison;
          const motifs = [];
          if (nbFiches) motifs.push(`${nbFiches} supprimée${nbFiches > 1 ? 's' : ''} de Cartes & Recettes`);
          if (nbMaison) motifs.push(`${nbMaison} étiquette${nbMaison > 1 ? 's' : ''} maison supprimée${nbMaison > 1 ? 's' : ''}`);
          notifyLegacy(
            `${disparues.length} ligne${disparues.length > 1 ? 's' : ''} retirée${disparues.length > 1 ? 's' : ''} de la sélection : ${motifs.join(', ')}.`,
            'warning',
          );
        }
        sourcesRef.current = new Map([
          ...actives.map(r => [r.id, 'recette']),
          // Si la lecture maison a échoué, on conserve les provenances connues :
          // sans elles, la purge du prochain rechargement ne saurait plus dire
          // d'où venait une ligne retirée.
          ...(persoOk
            ? maison.map(p => [p.id, 'perso'])
            : [...sourcesRef.current].filter(([, src]) => src === 'perso')),
        ]);
        retryDelay = RETRY_MIN_MS;
        setStatus('ready');
      } catch (err) {
        if (!mounted) return;
        console.error('[EtiquettesDlc load]', err);
        // Ni la liste ni la sélection ne sont touchées : on le signale et on
        // reprogramme un essai. Les cases Divers restent imprimables, elles ne
        // viennent pas de la base.
        setStatus('error');
        retryTimer = setTimeout(reload, retryDelay);
        retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS);
      }
    };

    reloadRef.current = reload;
    reload();
    // subscribeReload rejoue aussi ce reload au réveil de l'appareil : pendant
    // la veille le canal realtime est mort et aucun event n'arrive.
    const unsub = legacySB.realtime.subscribeReload(['recettes', 'etiquettes_perso'], reload);
    return () => {
      mounted = false;
      if (retryTimer) clearTimeout(retryTimer);
      if (reloadRef.current === reload) reloadRef.current = null;
      if (unsub) unsub();
    };
  }, [etabId, legacySB]);

  const reessayer = React.useCallback(() => { reloadRef.current && reloadRef.current(); }, []);

  // ─── Disponibilité de l'impression directe ───
  React.useEffect(() => {
    let vivant = true;
    agentDisponible(etabId).then(a => { if (vivant) setAgent(a); });
    return () => { vivant = false; };
  }, [etabId]);

  // ─── Préchargement de jsPDF ───
  // Au montage et non au clic : iOS refuse la feuille de partage dès qu'une
  // promesse s'est intercalée depuis le geste, fût-ce celle d'un import déjà
  // résolu. C'est ce préchargement qui rend la construction du PDF synchrone.
  React.useEffect(() => { pdfUtils.precharger?.(); }, []);

  // ─── Recherche : filtre local, debounce 200 ms, aucune requête par frappe ───
  React.useEffect(() => {
    const t = setTimeout(() => setSearchApplied(search), 200);
    return () => clearTimeout(t);
  }, [search]);

  // Filtre commun aux deux blocs filtrables (étiquettes maison et recettes).
  // Une ligne déjà sélectionnée DANS LE MODE COURANT reste visible même hors du
  // filtre, sinon on imprimerait un lot dont une partie a disparu de l'écran.
  const filtrer = React.useCallback((liste, q) => {
    if (!q) return liste;
    const match = makeSearchMatcher(q);
    return liste.filter(r => {
      if (Object.prototype.hasOwnProperty.call(quantites, r.id)) return true;
      return match(r.nom, r.categorie);
    });
  }, [quantites]);

  const requete = React.useMemo(() => normalizeSearch(searchApplied.trim()), [searchApplied]);
  const visibles = React.useMemo(() => filtrer(recettes, requete), [recettes, requete, filtrer]);
  // Les étiquettes maison suivent la recherche, contrairement aux cases Divers :
  // ce sont de vraies lignes de référentiel, et la liste d'un établissement
  // rodé pousserait sinon les recettes hors de l'écran.
  const persoVisibles = React.useMemo(() => filtrer(perso, requete), [perso, requete, filtrer]);

  // ─── Compteurs du lot ───
  // Un mode compte pour lui-même : une même préparation cochée en frais et en
  // surgélation, ce sont bien deux étiquettes différentes à imprimer.
  const compteurs = React.useMemo(() => {
    const parMode = ETIQUETTE_MODES
      .map((m) => {
        const q = lots[m.id] || VIDE;
        const ids = Object.keys(q);
        return {
          mode: m,
          nbLignes: ids.length,
          nbEtiquettes: ids.reduce((s, id) => s + (Number(q[id]) || 0), 0),
        };
      })
      .filter(c => c.nbLignes > 0);
    return {
      parMode,
      nbLignes: parMode.reduce((s, c) => s + c.nbLignes, 0),
      nbEtiquettes: parMode.reduce((s, c) => s + c.nbEtiquettes, 0),
    };
  }, [lots]);

  const nbEtiquettesMode = React.useMemo(
    () => Object.values(quantites).reduce((s, n) => s + (Number(n) || 0), 0),
    [quantites],
  );
  const lotMultiMode = compteurs.parMode.length > 1;

  // ─── Mutations de la sélection : toujours sur le mode affiché ───
  const majLot = (id, updater) => setLots(prev => ({ ...prev, [id]: updater(prev[id] || {}) }));

  const setQuantite = (id, valeur) => {
    const n = Math.min(QUANTITE_MAX, Math.max(QUANTITE_MIN, Math.round(Number(valeur) || QUANTITE_MIN)));
    majLot(modeId, q => ({ ...q, [id]: n }));
  };

  const toggleSelection = (recette) => {
    majLot(modeId, (q) => {
      const next = { ...q };
      if (Object.prototype.hasOwnProperty.call(next, recette.id)) delete next[recette.id];
      else next[recette.id] = 1;
      return next;
    });
  };

  const viderMode = (id) => setLots(prev => ({ ...prev, [id]: {} }));

  // Vider TOUT le lot efface aussi le travail fait dans les autres modes, que
  // l'écran courant ne montre pas : on demande confirmation dès qu'il y en a.
  const viderLot = () => {
    if (lotMultiMode && !confirmLegacy(
      `Vider le lot ?\n\nVous désélectionnerez ${compteurs.nbEtiquettes} étiquettes dans ${compteurs.parMode.length} modes.`,
    )) return;
    setLots(lotsVides());
  };

  // ─── Génération : une étiquette = une page, tous modes du lot ───
  const genererEtiquettes = async () => {
    if (busy || compteurs.nbEtiquettes === 0) return;

    // Chaque mode du lot valide SES dates. On bascule sur le mode fautif :
    // demander une date sans montrer le champ à remplir n'aide personne.
    for (const { mode: m } of compteurs.parMode) {
      const manquante = m.dates.find(d => !datesParMode[m.id]?.[d.id]);
      if (manquante) {
        setModeId(m.id);
        notifyLegacy(`${m.label} : renseignez la ${manquante.label.toLowerCase()}.`, 'warning');
        return;
      }
    }

    // Ordre des pages : les modes dans l'ordre des onglets, et dans chacun
    // l'ordre de la liste : cases Divers épinglées en tête, puis les étiquettes
    // maison, puis les recettes, les deux triées par nom côté DB. La brigade
    // récupère donc une pile par destination, pas un paquet à trier.
    const etiquettes = [];
    compteurs.parMode.forEach(({ mode: m }) => {
      const q = lots[m.id] || VIDE;
      const datesMode = datesParMode[m.id];
      [...diversPourMode(m.id), ...perso, ...recettes].forEach((r) => {
        const n = q[r.id];
        if (!n || !estEligible(r, m.id)) return;
        const lignes = lignesEtiquette({ recette: r, modeId: m.id, dates: datesMode });
        for (let i = 0; i < n; i += 1) etiquettes.push({ lignes });
      });
    });
    if (!etiquettes.length) { notifyLegacy('Vous n’avez aucune étiquette à générer.', 'warning'); return; }

    const modesDuLot = compteurs.parMode.map(c => c.mode);
    const seulMode = modesDuLot.length === 1 ? modesDuLot[0] : null;
    const nomFichier = seulMode
      ? `etiquettes-dlc-${seulMode.id}-${datesParMode[seulMode.id][seulMode.dlcDepuis]}.pdf`
      : `etiquettes-dlc-lot-${today}.pdf`;

    // Pas d'await avant cet appel : le partage iOS exige la tâche du geste.
    imprimerLot({
      etiquettes,
      nomFichier,
      // Trace du lot côté file d'impression : les modes réellement présents.
      modeLot: modesDuLot.map(m => m.id).join('+'),
      agent,
      etabId,
      userId: user?.id,
      urls: urlsRef.current,
      setBusy, setProgress, setDernierLot, setAgent,
    });
  };

  // ─── Étiquettes maison : création, modification, suppression ───
  // Créer reste ouvert à qui étiquette : le cuisinier au poste doit pouvoir
  // nommer son bac sans attendre son responsable. Modifier et supprimer, non :
  // une durée déjà en service engage l'autocontrôle. Les deux gardes ci-dessous
  // doublent les politiques RLS de la table, elles ne les remplacent pas.
  const enregistrerPerso = async (valeurs) => {
    if (savingPerso || !legacySB) return;
    if (valeurs.id && !canGererEtiquettes) return;
    setSavingPerso(true);
    try {
      const saved = await legacySB.db.upsertEtiquettePerso({
        ...valeurs,
        etablissementId: etabId,
        createdBy: user?.id || null,
      });
      const ligne = { ...saved, categorie: ETIQUETTE_PERSO_CATEGORIE };
      // Insertion immédiate dans la liste : l'event realtime confirmera, mais
      // l'opérateur ne doit pas attendre l'aller-retour pour voir sa ligne.
      setPerso(prev => [...prev.filter(p => p.id !== ligne.id), ligne]
        .sort((a, b) => (a.nom || '').localeCompare(b.nom || '', 'fr')));
      // Une étiquette qu'on vient de créer est une étiquette qu'on va imprimer :
      // elle entre dans le lot du mode courant. Une modification ne touche pas à
      // la sélection. Une étiquette non congelable créée depuis l'onglet
      // Surgélation, elle, n'a rien à y faire : on le dit plutôt que de la
      // cocher dans un mode où elle sortirait grisée.
      const entreDansLeLot = !valeurs.id && estEligible(ligne, modeId);
      if (entreDansLeLot) majLot(modeId, q => ({ ...q, [ligne.id]: q[ligne.id] || 1 }));
      setFormPerso(null);
      if (valeurs.id) notifyLegacy(`« ${ligne.nom} » modifiée.`, 'success');
      else if (entreDansLeLot) notifyLegacy(`« ${ligne.nom} » ajoutée et sélectionnée.`, 'success');
      else notifyLegacy(`« ${ligne.nom} » ajoutée. Non congelable : elle ne peut pas entrer dans un lot ${modeCourant.label}.`, 'warning');
    } catch (err) {
      console.error('[EtiquettesDlc upsertEtiquettePerso]', err);
      notifyLegacy(messageErreurPerso(err), 'error');
    } finally {
      setSavingPerso(false);
    }
  };

  const supprimerPerso = async (etiquette) => {
    if (!canGererEtiquettes || !legacySB) return;
    // Les étiquettes déjà collées sur les bacs restent valables : c'est le
    // modèle qui part, pas la traçabilité. Le dire évite l'hésitation.
    if (!confirmLegacy(
      `Voulez-vous supprimer l’étiquette « ${etiquette.nom} » ?\n\nLes étiquettes déjà imprimées restent valables.`,
    )) return;
    try {
      await legacySB.db.deleteEtiquettePerso(etiquette.id);
      setPerso(prev => prev.filter(p => p.id !== etiquette.id));
      // Retrait de TOUS les modes : le modèle n'existe plus nulle part.
      setLots(prev => Object.fromEntries(MODE_IDS.map((id) => {
        const q = prev[id] || {};
        if (!Object.prototype.hasOwnProperty.call(q, etiquette.id)) return [id, q];
        const restant = { ...q };
        delete restant[etiquette.id];
        return [id, restant];
      })));
      notifyLegacy(`« ${etiquette.nom} » supprimée.`, 'success');
    } catch (err) {
      console.error('[EtiquettesDlc deleteEtiquettePerso]', err);
      notifyLegacy(messageErreurPerso(err), 'error');
    }
  };

  if (status === 'loading') return <div style={{ padding: 40, textAlign: 'center', color: 'var(--text2)' }}>Nous chargeons les recettes…</div>;

  // Une seule écriture de la ligne pour les trois blocs : cases Divers et
  // étiquettes maison ne sont pas un affichage à part, ce sont des lignes comme
  // les autres : mêmes cases à cocher, même stepper, même DLC calculée.
  // `actions` : boutons de fin de ligne (Modifier / Supprimer des étiquettes
  // maison). Toujours appeler renderLigne dans une lambda explicite : passé
  // directement à .map(), le second argument serait l'index et s'afficherait.
  const renderLigne = (r, actions = null) => {
    const eligible = estEligible(r, modeId);
    const selected = Object.prototype.hasOwnProperty.call(quantites, r.id);
    const dlc = eligible ? calculerDlc(r, modeId, dates) : null;
    const duree = dureeVieMode(r, modeId);
    return (
      <div key={r.id} className="rangee" style={{ flexWrap: 'wrap', opacity: eligible ? 1 : 0.65 }}>
        {/* Toute la ligne coche : une case de 20 px seule se rate en service. */}
        <label className="haccp-lot-choix" style={eligible ? undefined : { cursor: 'not-allowed' }}>
          <input
            type="checkbox"
            checked={selected}
            disabled={!eligible}
            onChange={() => toggleSelection(r)}
            aria-label={`Sélectionner ${r.nom}`}
          />
          <span className="rangee-corps">
            <span className="rangee-titre">{r.nom}</span>
            <span className="rangee-detail">
              {r.categorie || 'Sans catégorie'}
              {eligible
                ? <>, {`${duree} ${duree > 1 ? 'jours' : 'jour'}`}, <span style={es.dlc}>DLC {formatDateFr(dlc)}</span></>
                : <>, <strong>{motifNonEligible(r)}</strong></>}
            </span>
          </span>
        </label>
        {selected && (
          <span className="haccp-pas">
            <button type="button" style={es.pas} onClick={() => setQuantite(r.id, quantites[r.id] - 1)} aria-label="Retirer une étiquette">−</button>
            <input
              type="number"
              inputMode="numeric"
              min={QUANTITE_MIN}
              max={QUANTITE_MAX}
              style={es.quantite}
              value={quantites[r.id]}
              onChange={e => setQuantite(r.id, e.target.value)}
              aria-label={`Nombre d’étiquettes pour ${r.nom}`}
            />
            <button type="button" style={es.pas} onClick={() => setQuantite(r.id, quantites[r.id] + 1)} aria-label="Ajouter une étiquette">+</button>
          </span>
        )}
        {actions}
      </div>
    );
  };

  return (
    <div className="pile">

      {/* ── Mode du lot, et la recherche ──
          Le compteur sur l'onglet est ce qui rend un lot multi-mode lisible :
          sans lui, les étiquettes composées dans un autre mode seraient
          invisibles depuis l'écran courant. La recherche filtre les étiquettes
          maison et les recettes, jamais les cases Divers. */}
      <div className="pile-tete">
        <SegmentedTabs
          tabs={ETIQUETTE_MODES.map((m) => {
            const compte = compteurs.parMode.find(c => c.mode.id === m.id);
            return {
              id: m.id,
              label: compte
                ? <>{m.label}<span style={es.compte} data-no-translate="">{compte.nbEtiquettes}</span></>
                : m.label,
            };
          })}
          active={modeId}
          onChange={setModeId}
        />
        <ChampRecherche value={search} onChange={setSearch} placeholder="Rechercher une préparation…" libelle="Rechercher une préparation" />
      </div>

      {/* ── Lecture en échec ──
          Ni la liste ni la sélection ne sont perdues : on l'annonce et un essai
          est déjà reprogrammé. Les cases Divers restent imprimables. */}
      {status === 'error' && (
        <div className="bandeau-alerte" role="status">
          <span>
            <strong>La liste des préparations n’est pas disponible pour le moment.</strong>
            <span style={{ display: 'block', marginTop: 3 }}>
              Nouvel essai en cours. Votre sélection est gardée et les cases Divers restent imprimables.
            </span>
          </span>
          <Btn onClick={reessayer}>Réessayer</Btn>
        </div>
      )}

      {/* ── Dates du lot (globales au mode, jamais par ligne) ── */}
      <section className="bandeau haccp-lot-dates">
        {modeCourant.dates.map(champ => (
          <div key={champ.id} style={hs.field}>
            <label style={hs.fLabel}>{champ.label}</label>
            <input
              type="date"
              style={hs.fInput}
              value={dates[champ.id] || ''}
              onChange={e => setDatesParMode(prev => ({
                ...prev,
                [modeId]: { ...(prev[modeId] || {}), [champ.id]: e.target.value },
              }))}
            />
          </div>
        ))}
        <p className="haccp-lot-note">
          {lotMultiMode && (
            <>Ces dates ne valent que pour le mode <strong>{modeCourant.label}</strong> : chaque mode du lot porte les siennes. </>
          )}
          {modeId === 'surgelation' && (
            <>La DLC part de la date de surgélation, pas de la date de fabrication. </>
          )}
          {/* Le seul renseignement qui serve au poste : quel rouleau charger.
              Le format de papier iOS et le parcours d'impression relèvent de la
              mise en service, pas de l'écran quotidien de la brigade. */}
          Rouleau {ETIQUETTE_MEDIA.ref}
          {agent && (
            <>, impression <strong style={{ color: 'var(--success-text)' }}>directe</strong> sur
              {' '}<strong style={{ color: 'var(--text)' }}>{agent.imprimante || agent.nom}</strong></>
          )}
        </p>
      </section>

      {/* Cases Divers : jamais filtrées, donc toujours à l'écran, recherche
          saisie ou non. Un bac sans fiche s'étiquette sans détour. */}
      <GroupeListe titre="Divers">{divers.map(d => renderLigne(d))}</GroupeListe>

      {/* Étiquettes maison : le référentiel de l'établissement. Le bouton
          d'ajout reste affiché liste vide et recherche en cours : c'est par là
          qu'on crée la première, et en service on ne cherche pas un bouton. */}
      <GroupeListe
        titre={<Compte titre="Étiquettes maison" n={perso.length} />}
        outils={<Btn onClick={() => setFormPerso({})}>Ajouter une étiquette</Btn>}
      >
        {persoVisibles.map(p => renderLigne(p, canGererEtiquettes ? (
          <BoutonActions
            id={`etiquette-${p.id}`} label="Gérer" style={stFenetre.secondaire}
            titre="Gérer" sousTitre={<span data-no-translate="">{p.nom}</span>}
            sections={[{ items: [
              { titre: 'Modifier', onClick: () => setFormPerso(p) },
              { titre: 'Supprimer', danger: true, onClick: () => supprimerPerso(p) },
            ] }]}
          />
        ) : null))}
        {persoVisibles.length === 0 && (
          <p>
            {status !== 'ready'
              ? 'La liste n’est pas disponible pour le moment.'
              : perso.length === 0
                ? 'Vous n’avez pas encore d’étiquette maison. Vous pouvez en créer une pour les préparations sans fiche recette.'
                : 'Nous n’avons trouvé aucune étiquette maison correspondant à votre recherche.'}
          </p>
        )}
      </GroupeListe>

      {/* « Aucune recette » n'est affirmé que si la lecture a VRAIMENT abouti
          sur zéro fiche : une lecture en échec annoncerait sinon un
          établissement vide, ce qu'il n'est pas. */}
      <GroupeListe titre={<Compte titre="Fiches recettes" n={visibles.length} />}>
        {visibles.length === 0 && (
          <p>
            {status !== 'ready'
              ? 'Nous ne pouvons pas encore afficher votre liste. Nous réessayons.'
              : recettes.length === 0
                ? 'Vous n’avez aucune recette dans cet établissement.'
                : 'Nous n’avons trouvé aucune préparation correspondant à votre recherche.'}
          </p>
        )}
        {visibles.map(r => renderLigne(r))}
      </GroupeListe>

      {/* ── Récapitulatif d'un lot multi-mode ──
          Affiché seulement quand le lot porte plusieurs modes : c'est le seul
          cas où l'onglet courant ne montre pas tout ce qui va sortir. */}
      {lotMultiMode && (
        <GroupeListe titre="Lot en préparation">
          {compteurs.parMode.map(({ mode: m, nbLignes, nbEtiquettes }) => (
            <div key={m.id} className="rangee">
              <span className="rangee-corps">
                <span className="rangee-titre">{m.label}</span>
                <span className="rangee-detail">
                  <span>{`${nbLignes} ${nbLignes > 1 ? 'préparations' : 'préparation'}`}</span>
                  {', '}<strong style={{ color: 'var(--text)' }}>{nbEtiquettes}</strong> <span>{nbEtiquettes > 1 ? 'étiquettes' : 'étiquette'}</span>
                  {', '}<span>DLC dès le</span> {formatDateFr(datesParMode[m.id]?.[m.dlcDepuis])}
                </span>
              </span>
              <span className="rangee-gestes">
                {m.id !== modeId && <Btn onClick={() => setModeId(m.id)}>Ouvrir</Btn>}
                <Btn onClick={() => viderMode(m.id)}>Vider</Btn>
              </span>
            </div>
          ))}
        </GroupeListe>
      )}

      <div style={{ marginTop: 18 }}><DernierLot lot={dernierLot} /></div>

      {/* ── Résumé du lot + génération ──
          Les totaux sont ceux du LOT ENTIER, tous modes confondus : c'est ce
          que le bouton va imprimer. Le détail du mode courant reste rappelé
          quand le lot en porte plusieurs. */}
      <div className="barre-bas">
        <span>
          <strong style={{ color: 'var(--text)' }}>{compteurs.nbLignes}</strong> <span>{compteurs.nbLignes > 1 ? 'préparations' : 'préparation'}</span>
          {', '}
          <strong style={{ color: 'var(--text)' }}>{compteurs.nbEtiquettes}</strong> <span>{compteurs.nbEtiquettes > 1 ? 'étiquettes' : 'étiquette'}</span>
          {lotMultiMode && (
            <span style={{ color: 'var(--text2)' }}>
              {', '}<span>{modeCourant.label}</span>{' : '}{nbEtiquettesMode}
            </span>
          )}
          {progress && <span style={{ marginLeft: 8, color: 'var(--lien)' }}>(génération {progress.done}/{progress.total})</span>}
        </span>
        {compteurs.nbLignes > 0 && (
          <Btn disabled={busy} onClick={viderLot}>{lotMultiMode ? 'Vider le lot' : 'Tout désélectionner'}</Btn>
        )}
        <Btn variant="primary" disabled={compteurs.nbEtiquettes === 0 || busy} onClick={genererEtiquettes}>
          {busy
            ? (agent ? 'Envoi…' : 'Génération…')
            : (agent ? 'Envoyer à l\'imprimante' : 'Générer les étiquettes')}
        </Btn>
      </div>

      {/* ── Création / modification d'une étiquette maison ── */}
      {formPerso && (
        <EtiquettePersoForm
          etiquette={formPerso.id ? formPerso : null}
          existantes={perso}
          busy={savingPerso}
          onSave={enregistrerPerso}
          onCancel={() => { if (!savingPerso) setFormPerso(null); }}
        />
      )}
    </div>
  );
};

export default EtiquettesDlc;
