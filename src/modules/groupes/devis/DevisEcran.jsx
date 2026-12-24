import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import EcranTache from '../../../components/parcours/EcranTache.jsx';
import { usePageActive } from '../../../components/parcours/pageActive.js';
import { Panneau, Rangee, SegmentedTabs } from '../../../components/ui/index.jsx';
import { BoutonActions, Choix, Fenetre, st } from '../../../components/ui/Fenetres.jsx';
import { notify } from '../../../components/toast/index.js';
import { useBackLayer } from '../../../hooks/useBackLayer.js';
import { fenetreOuverte } from '../../../components/ui/fenetreOuverte.js';
import { lireVersionsDevis } from '../../../hooks/useFacturationGroupes.js';
import { apresDepart, jouer } from '../../../utils/mouvement.js';
import { readJson, removeStorageKeys, writeJson } from '../../../utils/storage.js';
import NomGroupe from '../NomGroupe.jsx';
import { NUMEROS_MENU, NUMERO_COMPLEMENTS, TYPES_GROUPE, metaType, typeMenu } from '../typesGroupe.js';
import {
  ETATS_FACTURE, STATUTS_DEVIS, ajouterJours, chf, dateFr, etatDevis, etatFacture, suiviDevis,
} from '../facturation/calculs.js';
import { objetDocument } from '../facturation/documents.js';
import { ouvrirBrouillon, pdfDevis } from '../facturation/actions.js';
import { Montant } from '../facturation/FacturationGroupes.jsx';
import { Champ, Pastille, TON_DEVIS, TON_FACTURE, sf } from '../facturation/ui.jsx';
import DegustationFenetre from '../DegustationFenetre.jsx';
import { sourceDepuisDevis } from '../degustation.js';
import AcceptationDevis from './AcceptationDevis.jsx';
import AjoutDevis from './AjoutDevis.jsx';
import DevisBlocs from './DevisBlocs.jsx';
import DevisRecap from './DevisRecap.jsx';
import { CONVIVES } from './referentiel.js';
import { useTauxTva } from './useTauxTva.js';
import { useCatalogueDevis } from './useCatalogueDevis.js';
import * as C from './catalogue.js';
import * as G from './gestes.js';
import { blocDepuisMenu, lignesSupplements } from './menuPersonnalise.js';
import { ID_MODELE_MARIAGE, MOMENTS_MARIAGE, modeleMariage, planCategoriesMariage } from './modeleMariage.js';
import * as V from './variantes.js';
import './devis.css';

// ─────────────────────────────────────────────────────────────────────────────
// Éditeur d'un devis de groupe en plein écran (lot 2 des devis, 01.12.2026).
//
// Un EcranTache : Retour, le geste retour et Échap le referment (avec une
// question s'il reste des changements, jamais bloquée pendant une écriture).
// Sections repliables à gauche (client et événement, convives, le devis,
// conditions et notes) ; le récapitulatif du moteur à droite dès que l'écran
// a la place, sinon dans une barre en bas qui se déplie sur place.
//
// Ce que l'écran calcule : rien. Le contenu riche (v2) passe par les gestes
// purs de gestes.js, le moteur (moteur.js) rend les montants et les lignes
// projetées ; l'enregistrement écrit le contenu et ces lignes en une écriture.
// Un brouillon local garde tout, en continu, jusqu'à l'enregistrement.
//
// Un devis accepté s'affiche en lecture seule ; ses notes restent modifiables
// et ses gestes (Facturer, relier, rouvrir) ne changent pas.
//
// Lot 5 (02.12.2026) : variantes en pilules au-dessus du tableau (le tableau
// montre la variante affichée, ses gestes passent par sa vue, variantes.js),
// options dans le récapitulatif, section « Acceptation » ouverte par le geste
// Accepté (elle remplace la fenêtre d'avant), versions figées par la base
// (en-tête, liste, lecture d'une version avec son PDF), section « Document
// client » pour les réglages du PDF.
// ─────────────────────────────────────────────────────────────────────────────

// Deux colonnes seulement si le tableau garde sa rangée unique (700 px, le
// palier de devis.css) à côté d'un récapitulatif d'au moins 280 px ; sinon le
// récapitulatif passe dans la barre du bas. Le seuil se déduit de cette règle :
// tableau + gouttière + récapitulatif. Aucune largeur de fenêtre n'est écrite.
const TABLEAU_UNE_RANGEE = 700;
const RECAP_MIN = 280;
const RECAP_MAX = 320;
const GOUTTIERE = 24;
const LARGEUR_DEUX_COLONNES = TABLEAU_UNE_RANGEE + GOUTTIERE + RECAP_MIN;
const ATTENTE_BROUILLON_MS = 500;
// Sous cette largeur d'écran, le champ « Ajouter » prend une invite courte :
// la longue (44 signes) ne tient pas à côté de « Ajouter un bloc ».
const LARGEUR_CHAMP_COMPLET = 560;

const CHAMPS_FORM = [
  'clientNom', 'clientContact', 'clientEmail', 'clientTelephone', 'clientAdresse', 'titre', 'typeGroupe',
  'dateEvenement', 'heure', 'menuNumero', 'conditions', 'notes', 'dateDevis', 'valideJusqu', 'groupeEvenementId',
];

function formDe(devis, reglages, aujourdhui) {
  const repris = Object.fromEntries(CHAMPS_FORM.filter((k) => devis?.[k] !== undefined && devis?.[k] !== null).map((k) => [k, devis[k]]));
  const dateDevis = devis?.dateDevis || aujourdhui;
  return {
    clientNom: '', clientContact: '', clientEmail: '', clientTelephone: '', clientAdresse: '',
    titre: '', typeGroupe: 'mariage', dateEvenement: '', heure: '', menuNumero: null, conditions: '', notes: '',
    groupeEvenementId: null,
    ...repris,
    dateDevis,
    valideJusqu: devis?.valideJusqu || ajouterJours(dateDevis, reglages?.validiteDevisJours ?? 30),
  };
}

const pluriel = (n, mot) => (n > 1 ? mot : mot.replace(/s$/, ''));
const momentFr = (ts) => {
  const d = new Date(ts);
  const jour = d.toLocaleDateString('fr-CH', { timeZone: 'Europe/Zurich', day: '2-digit', month: '2-digit', year: 'numeric' });
  const heure = d.toLocaleTimeString('fr-CH', { timeZone: 'Europe/Zurich', hour: '2-digit', minute: '2-digit' });
  return `${jour}, ${heure}`;
};
const jourFr = (ts) => (ts ? new Date(ts).toLocaleDateString('fr-CH', { timeZone: 'Europe/Zurich', day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
const ETAT_VERSION_LE = { envoye: 'envoyée le', accepte: 'acceptée le' };

function Section({ id, titre, resume, ouverte, onBascule, children }) {
  return (
    <Panneau style={{ padding: 0 }}>
      <section className="dv-section" data-section={id}>
        <button type="button" className="dv-section-tete" aria-expanded={ouverte} aria-controls={`dv-sec-${id}`} onClick={onBascule}>
          <span className="dv-section-titre">{titre}</span>
          {resume ? <span className="dv-section-resume">{resume}</span> : <span style={{ flex: '1 1 auto' }} />}
          <ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" className="dv-section-chevron" />
        </button>
        {ouverte && <div id={`dv-sec-${id}`} className="dv-section-corps">{children}</div>}
      </section>
    </Panneau>
  );
}

export default function DevisEcran({ devis, ctx, onFermer, onRouvrir, onFacturer, onOuvrirFacture }) {
  const { facturation, reglages, aujourdhui } = ctx;
  const existant = !!devis?.id;
  const cle = G.cleBrouillon(ctx.etablissement?.id, devis?.id);

  // La version enregistrée fait foi pour l'état et le suivi (relecture temps réel).
  const enBase = existant ? facturation.devis.find((d) => d.id === devis.id) || devis : null;
  const statut = enBase ? etatDevis(enBase, aujourdhui) : 'brouillon';
  const fige = enBase?.statut === 'accepte';
  const suivi = enBase ? suiviDevis(enBase, facturation.factures, facturation.paiements) : null;

  // `devis.reprise` : le groupe a changé de date, d'heure ou de nombre. Le devis
  // s'ouvre à jour, il reste à l'enregistrer ; accepté, il se rouvre d'abord.
  const reprise = devis?.reprise || null;
  const [form, setForm] = useState(() => formDe({ ...devis, ...reprise }, reglages, aujourdhui));
  const [contenu, setContenu] = useState(() => (reprise ? G.majConvives(G.contenuALOuverture(devis), reprise.convives) : G.contenuALOuverture(devis)));
  const [change, setChange] = useState(Boolean(reprise));
  const [enCours, setEnCours] = useState(false);
  const [accepter, setAccepter] = useState(false);
  const [modeleForm, setModeleForm] = useState(null); // { nom, typeGroupe } : « Enregistrer comme modèle »
  const [notes, setNotes] = useState(devis?.notes || '');
  const [confirmer, setConfirmer] = useState(false);
  const [retour, setRetour] = useState(0);
  const [recapOuvert, setRecapOuvert] = useState(false);
  // Un mariage (lot 6, D10) ouvre d'office « Convives » et « Le devis ».
  const [ouvertes, setOuvertes] = useState(() => (existant
    ? { client: false, convives: (devis?.typeGroupe || 'mariage') === 'mariage', devis: true, conditions: false, document: false, suivi: true, acceptation: true }
    : { client: true, convives: true, devis: true, conditions: false, document: false, suivi: true, acceptation: true }));
  // Variante affichée (lot 5) : celle choisie aux pilules, sinon la retenue,
  // sinon la première (V.varianteAffichee).
  const [vidChoisie, setVid] = useState(null);
  const vidRef = useRef(null);
  vidRef.current = vidChoisie;
  const [nommer, setNommer] = useState(null); // { id, nom } : nommer une variante
  // Versions figées par la base : lues à l'ouverture, puis après chaque envoi
  // ou acceptation (la table n'est pas en temps réel).
  const [versions, setVersions] = useState({ etat: 'attente', liste: [], erreur: null });
  const [fenetreVersions, setFenetreVersions] = useState(false);
  const [versionVue, setVersionVue] = useState(null);
  // Brouillon plus récent que la version enregistrée : lu ici (lecture
  // seule), proposé dans un bandeau, effacé seulement par un geste.
  const [brouillon, setBrouillon] = useState(() => {
    if (devis?.statut === 'accepte') return null;
    const b = readJson(cle, null);
    return G.brouillonAProposer(b, devis) ? b : null;
  });
  const nes = useRef(new Set());
  const verrou = useRef(false);
  const monte = useRef(true);
  // Remis à vrai à chaque montage : un effet rejoué (rechargement à chaud,
  // double montage) ne doit pas laisser l'écran sourd aux lectures.
  useEffect(() => { monte.current = true; return () => { monte.current = false; }; }, []);

  const idGroupe = enBase ? enBase.groupeEvenementId : form.groupeEvenementId;
  const groupeRelie = idGroupe ? ctx.groupes.find((g) => g.id === idGroupe) || null : null;
  const menuDuGroupe = groupeRelie?.menuNumero && typeMenu(groupeRelie) !== groupeRelie.typeGroupe
    ? ctx.menuDe(typeMenu(groupeRelie), groupeRelie.menuNumero) : null;

  // ── Versions ──
  const idDevis = devis?.id || null;
  const relireVersions = useCallback(async () => {
    if (!idDevis) return;
    setVersions((v) => ({ ...v, etat: 'chargement', erreur: null }));
    const r = await lireVersionsDevis(idDevis);
    if (!monte.current) return;
    setVersions(r.error ? { etat: 'erreur', liste: [], erreur: r.error } : { etat: 'pret', liste: r.data, erreur: null });
  }, [idDevis]);
  // Relue aussi quand le statut ou la date d'envoi changent (envoi,
  // acceptation, ici ou sur un autre appareil).
  useEffect(() => { relireVersions(); }, [relireVersions, enBase?.statut, enBase?.envoyeLe, enBase?.accepteLe]);
  const derniere = versions.liste[versions.liste.length - 1] || null;
  const numeroVersion = enBase?.versionCourante || 1;
  const enPreparation = Boolean(derniere) && numeroVersion > derniere.version;

  // ── Taux et calcul ──
  const { taux, statut: statutTaux, relire: relireTaux } = useTauxTva();
  const lecture = fige || Boolean(versionVue);
  const contenuVu = useMemo(() => {
    if (versionVue) return G.contenuALOuverture({ ...enBase, contenu: versionVue.contenu, lignes: versionVue.lignes });
    return fige ? G.contenuALOuverture(enBase) : contenu;
  }, [versionVue, fige, enBase, contenu]);
  const date = G.dateDesTaux(fige || versionVue ? enBase : form, aujourdhui);
  const contexteTaux = useMemo(() => ({ taux: taux || [], date }), [taux, date]);
  const variantesVues = contenuVu.variantes || [];
  const plusieurs = variantesVues.length > 1;
  const vid = V.varianteAffichee(contenuVu, vidChoisie);
  const nomVariante = variantesVues.find((v) => v.id === vid)?.nom || '';
  const vue = useMemo(() => V.vueDeVariante(contenuVu, vid), [contenuVu, vid]);
  // Dégustation d'un mariage : le menu de la variante affichée, à goûter à
  // une table posée dans Réservations (DegustationFenetre).
  const [degustation, setDegustation] = useState(false);
  const sourceDegustation = useMemo(() => (degustation
    ? sourceDepuisDevis({ ...(fige ? enBase : form), numero: enBase?.numero || '' }, vue.blocs, ctx.menuDe)
    : null), [degustation, fige, enBase, form, vue, ctx.menuDe]);
  // Le calcul de la variante affichée ; ses totaux par variante suivent.
  const calcul = useMemo(() => (statutTaux === 'pret'
    ? G.calculer(plusieurs ? { ...contenuVu, varianteRetenue: vid } : contenuVu, contexteTaux)
    : null), [statutTaux, contenuVu, plusieurs, vid, contexteTaux]);
  const autreEnErreur = useMemo(() => (statutTaux === 'pret' && calcul && !calcul.erreurs.length
    ? G.varianteEnErreur(contenuVu, contexteTaux) : null), [statutTaux, calcul, contenuVu, contexteTaux]);
  const partages = useMemo(() => {
    const m = new Map();
    variantesVues.forEach((v) => v.blocs.forEach((b) => m.set(b, (m.get(b) || 0) + 1)));
    return m;
  }, [variantesVues]);
  const codes = useMemo(() => (statutTaux === 'pret' ? G.codesALaDate(taux, date) : []), [statutTaux, taux, date]);
  const nbSansTaux = (calcul?.erreurs || []).filter((e) => e.motif === 'tva_a_choisir').length;

  // ── Catalogue de l'établissement (lot 4b) : copié au geste, jamais relu ──
  const catalogue = useCatalogueDevis(ctx.etablissement?.id);
  const ctxCatalogue = useMemo(() => ({ categories: catalogue.categories, ...contexteTaux }), [catalogue.categories, contexteTaux]);

  // ── Mise en page : suit la largeur réelle de l'écran ──
  const [page, setPage] = useState(null);
  const [largeur, setLargeur] = useState(0);
  useLayoutEffect(() => {
    if (!page) return undefined;
    setLargeur(page.clientWidth);
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => setLargeur(page.clientWidth));
    ro.observe(page);
    return () => ro.disconnect();
  }, [page]);
  const deuxColonnes = largeur >= LARGEUR_DEUX_COLONNES;
  // Le récapitulatif prend jusqu'à 320 px, sans jamais rendre au tableau
  // moins que sa rangée unique.
  const largeurRecap = Math.min(RECAP_MAX, largeur - GOUTTIERE - TABLEAU_UNE_RANGEE);
  // La barre du bas colle au bord de la zone qui défile ; une position
  // collante s'arrête à la marge intérieure de cette zone : on la compense.
  const [retraitBas, setRetraitBas] = useState(0);
  useLayoutEffect(() => {
    if (!page || deuxColonnes) return;
    let n = page.parentElement;
    while (n && n !== document.body) {
      const cs = getComputedStyle(n);
      if (/(auto|scroll)/.test(cs.overflowY)) { setRetraitBas(parseFloat(cs.paddingBottom) || 0); return; }
      n = n.parentElement;
    }
    setRetraitBas(0);
  }, [page, deuxColonnes, largeur]);

  // ── Brouillon local, écrit en continu ──
  const aEcrire = useRef(null);
  useEffect(() => {
    if (!change || fige || brouillon) return undefined;
    const charge = { ts: Date.now(), form, contenu };
    aEcrire.current = charge;
    const t = setTimeout(() => {
      if (aEcrire.current !== charge) return;
      writeJson(cle, { ...charge, ts: Date.now() });
      aEcrire.current = null;
    }, ATTENTE_BROUILLON_MS);
    return () => clearTimeout(t);
  }, [form, contenu, change, fige, brouillon, cle]);
  // Fermé avant l'attente : le dernier état part quand même au brouillon.
  useEffect(() => () => { if (aEcrire.current) writeJson(cle, aEcrire.current); }, [cle]);

  const reprendreBrouillon = () => {
    setForm({ ...formDe(devis, reglages, aujourdhui), ...brouillon.form });
    setContenu(G.normaliser(brouillon.contenu));
    setBrouillon(null);
    setChange(true);
  };
  const ignorerBrouillon = () => { removeStorageKeys([cle]); setBrouillon(null); };

  // ── Gestes ──
  const marquer = () => setChange(true);
  const set = (k, v) => { setForm((p) => ({ ...p, [k]: v })); marquer(); };
  // Un geste du tableau s'applique à la vue de la variante affichée, puis la
  // vue revient dans le devis (V.fusionnerVue) ; sans variante, c'est le devis.
  const geste = useCallback((f) => {
    setContenu((c) => {
      const id = V.varianteAffichee(c, vidRef.current);
      return V.fusionnerVue(c, id, f(V.vueDeVariante(c, id)));
    });
    setChange(true);
  }, []);
  // Même chose pour un geste qui rend { contenu, id, ... } (poser).
  const vidEdition = V.varianteAffichee(contenu, vidChoisie);
  const vueEdition = V.vueDeVariante(contenu, vidEdition);
  const surVue = (f) => {
    const r = f(vueEdition);
    return { ...r, contenu: V.fusionnerVue(contenu, vidEdition, r.contenu) };
  };
  const focaliser = (sel, choisir = false) => requestAnimationFrame(() => {
    const el = page?.querySelector(sel);
    if (!el) return;
    el.focus();
    if (choisir && el.select) el.select();
  });
  const poser = (r, focus) => {
    if (r.id) nes.current.add(r.id);
    setContenu(r.contenu);
    marquer();
    if (r.id && focus) focaliser(focus(r.id));
  };
  // Une ligne neuve prend le taux par défaut de la catégorie de son bloc, s'il
  // est posé ; sinon « TVA à choisir » (plan 2.4).
  const ajouterLigne = (blocId) => poser(surVue((x) => G.ajouterLigne(x, blocId, C.tvaDuBloc(x, blocId, ctxCatalogue))), (id) => `[data-champ-lib="${id}"]`);
  const ajouterBloc = () => poser(surVue((x) => G.ajouterBloc(x, { titre: '', categorieId: 'autre' })), (id) => `[data-titre-bloc="${id}"]`);
  const versLigne = (id) => requestAnimationFrame(() => page?.querySelector(`[data-ligne="${id}"]`)?.scrollIntoView({ block: 'nearest' }));
  // Champ « Ajouter » : une prestation du catalogue, une ligne libre, un modèle.
  const ajouterPrestation = (p) => {
    const r = surVue((x) => C.ajouterPrestation(x, p, ctxCatalogue));
    if (r.blocNe) nes.current.add(r.blocNe);
    poser(r, (id) => `[data-champ-lib="${id}"]`);
    versLigne(r.id);
    if (modePrix === 'ht' && Number(p?.prixIndicatif)) notify('Le catalogue indique un prix TTC. Le devis reprend le montant HT calculé avec le taux de la ligne.', 'info');
  };
  const ajouterLibre = (texte) => {
    poser(surVue((x) => C.ajouterLigneLibre(x, texte, ctxCatalogue)), (id) => `[data-champ-lib="${id}"]`);
  };
  const appliquerModele = (m) => {
    const r = surVue((x) => C.appliquerModele(x, m, statutTaux === 'pret' ? contexteTaux : {}));
    r.ids.forEach((id) => nes.current.add(id));
    setContenu(r.contenu);
    marquer();
    requestAnimationFrame(() => page?.querySelector(`[data-bloc="${r.ids[0]}"]`)?.scrollIntoView({ block: 'nearest' }));
    notify(r.remplace ? 'Le devis reprend le modèle.' : 'Les blocs du modèle sont ajoutés au devis.', 'success');
  };
  const modelesProposes = C.modelesDuType(catalogue.modeles, form.typeGroupe);
  const mariage = (fige ? enBase : form).typeGroupe === 'mariage';
  // Modèle mariage intégré (D10) : les catégories qui manquent naissent au
  // premier usage ; sans catalogue lu, chaque bloc garde sa famille.
  async function appliquerMariage() {
    if (verrou.current) return;
    verrou.current = true;
    setEnCours(true);
    let manque = false;
    let ids = {};
    try {
      const lu = catalogue.statut === 'pret';
      const plan = planCategoriesMariage(lu ? catalogue.categories : null);
      ids = { ...plan.ids };
      manque = !lu;
      for (const c of plan.aCreer) {
        const r = await catalogue.creerCategorie({ nom: c.nom, famille: c.famille, ordre: c.ordre });
        if (r.error || !r.data?.id) manque = true;
        else ids[c.cle] = r.data.id;
      }
    } finally {
      verrou.current = false;
      if (monte.current) setEnCours(false);
    }
    if (!monte.current) return;
    appliquerModele(modeleMariage(ids));
    if (manque) notify("Catégorie non créée. Les blocs gardent leur famille. Pour la modifier, ouvrez « Gérer » dans le bloc.", 'warning');
  }
  // Forfait mixte (D9), depuis le champ « Ajouter » : le texte saisi le nomme.
  const ajouterForfait = (texte) => poser(
    surVue((x) => G.ajouterForfait(x, { titre: String(texte || '').trim() || 'Forfait' })),
    (id) => `[data-prix-forfait="${id}"]`,
  );
  // Mode de prix (D7) : chaque prix est converti par son taux, et l'écran le
  // dit ; refusé, avec la raison, tant qu'un prix n'a pas de taux.
  const modePrix = contenu.prixMode === 'ht' ? 'ht' : 'ttc';
  const changerMode = (vers) => {
    if (lecture || vers === modePrix) return;
    if (statutTaux !== 'pret') { notify('Les taux de TVA sont indisponibles. Cette modification devra attendre.', 'warning'); return; }
    const r = G.convertirMode(contenu, vers, contexteTaux);
    if (r.erreur) {
      notify(r.erreur, 'warning');
      setOuvertes((o) => ({ ...o, devis: true }));
      requestAnimationFrame(() => signalerProbleme());
      return;
    }
    setContenu(r.contenu);
    marquer();
    const mode = vers === 'ht' ? 'Prix hors taxes' : 'Prix TTC';
    const n = r.n ? (r.n > 1 ? ` : ${r.n} prix convertis par leur taux de TVA, au centime.` : ' : un prix converti par son taux de TVA, au centime.') : '.';
    notify(`${mode}${n}${r.remiseGardee ? ' La remise globale en montant reste telle quelle : vérifiez-la.' : ''}`, 'success');
  };
  // Le modèle garde la variante affichée.
  const ouvrirEnregistrerModele = () => {
    if (C.devisVide(vue)) { notify('Votre devis est encore vide. Ajoutez du contenu pour l’enregistrer comme modèle.', 'warning'); return; }
    const type = (fige ? enBase : form).typeGroupe || null;
    setModeleForm({ nom: (fige ? enBase : form).titre || '', typeGroupe: type });
  };
  async function enregistrerModele() {
    const nom = String(modeleForm?.nom || '').trim();
    if (!nom) { notify('Donnez un nom au modèle.', 'warning'); return; }
    const r = await catalogue.creerModele({ nom, typeGroupe: modeleForm.typeGroupe || null, contenu: C.contenuDeModele(vue) });
    if (r.error) { notify(r.error, 'error'); return; }
    if (monte.current) setModeleForm(null);
    notify('Votre modèle est enregistré. Vous pourrez le choisir à la création d’un devis de ce type.', 'success');
  }
  const dupliquerLigne = (id) => poser(surVue((x) => G.dupliquerLigne(x, id)), (n) => `[data-champ-lib="${n}"]`);
  const dupliquerBloc = (id) => poser(surVue((x) => G.dupliquerBloc(x, id)), (n) => `[data-titre-bloc="${n}"]`);
  // Un menu choisi au champ « Ajouter » : la copie du menu en bloc menu. Devis relié à
  // un groupe qui a des suppléments (emprunts, formules, stations) : ils
  // arrivent une fois, en lignes, dans un bloc « Suppléments du menu ».
  const TITRE_SUPPLEMENTS = 'Suppléments du menu';
  const ajouterMenu = (menu) => {
    const base = vueEdition;
    const enHt = base.prixMode === 'ht';
    const bloc = enHt ? G.menuAuMode(blocDepuisMenu(menu, { convives: base.convives }), 'ttc', 'ht', contexteTaux) : blocDepuisMenu(menu, { convives: base.convives });
    const blocs = [...base.blocs, bloc];
    if (groupeRelie && !base.blocs.some((b) => b.titre === TITRE_SUPPLEMENTS)) {
      const lignes = lignesSupplements({
        groupe: groupeRelie,
        menu: ctx.menuDe(typeMenu(groupeRelie), groupeRelie.menuNumero),
        complements: ctx.menuDe(typeMenu(groupeRelie), NUMERO_COMPLEMENTS),
        menus: ctx.menus,
      });
      if (lignes.length) {
        const sup = G.blocDepuisLignesMenu(lignes, { titre: TITRE_SUPPLEMENTS });
        blocs.push(enHt ? { ...sup, lignes: sup.lignes.map((l) => G.ligneAuMode(l, 'ttc', 'ht', contexteTaux)) } : sup);
      }
    }
    poser(surVue(() => ({ contenu: G.normaliser({ ...base, blocs }), id: bloc.id })));
    // Le menu du devis, s'il n'était pas encore arrêté : celui qu'on ajoute.
    if (!form.menuNumero && menu.typeGroupe === form.typeGroupe) set('menuNumero', Number(menu.numero));
    requestAnimationFrame(() => page?.querySelector(`[data-bloc="${bloc.id}"]`)?.scrollIntoView({ block: 'nearest' }));
    notify(enHt ? 'Menu ajouté au devis : choisissez son taux de TVA, ses prix TTC passeront alors en HT.' : 'Menu ajouté au devis : choisissez son taux de TVA.', 'info');
  };
  const appliquerTaux = (code) => {
    const r = G.appliquerTauxSansTaux(contenu, code, contexteTaux);
    if (!r.n) return;
    setContenu(r.contenu);
    marquer();
    notify(r.n > 1 ? `Taux appliqué à ${r.n} lignes.` : 'Taux appliqué à une ligne.', 'success');
  };
  const majTaux = () => {
    const r = G.mettreAJourTaux(contenu, contexteTaux);
    if (!r.n) return;
    setContenu(r.contenu);
    marquer();
    notify(r.n > 1 ? `${r.n} lignes mises à jour.` : 'Une ligne mise à jour.', 'success');
  };

  // ── Variantes et options (lot 5) ──
  const modifier = (f) => { setContenu((c) => f(c)); marquer(); };
  const ajouterUneVariante = () => {
    const r = V.ajouterVariante(contenu, vidEdition);
    setContenu(r.contenu);
    marquer();
    setVid(r.id);
    setNommer({ id: r.id, nom: r.contenu.variantes.find((v) => v.id === r.id)?.nom || '' });
  };
  const validerNom = () => {
    if (!nommer) return;
    const nom = String(nommer.nom || '').trim();
    if (!nom) { notify('Donnez un nom à la variante.', 'warning'); return; }
    modifier((c) => V.renommerVariante(c, nommer.id, nom));
    setNommer(null);
  };
  const supprimerLaVariante = () => {
    if (!window.confirm(`Supprimer la variante « ${nomVariante || 'sans nom'} » et ses blocs ? Les autres variantes gardent les blocs partagés.`)) return;
    modifier((c) => V.supprimerVariante(c, vidEdition));
    setVid(null);
  };
  const dupliquerPourVariante = (blocId) => poser(V.dupliquerPourVariante(contenu, vidEdition, blocId), (n) => `[data-titre-bloc="${n}"]`);
  const retirerDeVariante = (blocId) => {
    const el = page?.querySelector(`[data-bloc="${blocId}"]`);
    const id = vidEdition;
    const suite = () => modifier((c) => V.retirerDeVariante(c, id, blocId));
    if (el) apresDepart(el, suite); else suite();
  };
  const changerEtatOption = (id, etat) => modifier((c) => V.etatOption(c, id, etat));

  // Ce qui refuse enregistrement, PDF, envoi et acceptation, avec la raison.
  const raisonRefus = () => {
    if (statutTaux !== 'pret') return 'Nous n’avons pas pu récupérer les taux de TVA nécessaires au calcul de votre devis.';
    if (calcul?.erreurs.length) return G.raisonErreurs(calcul.erreurs);
    if (autreEnErreur) {
      const r = G.raisonErreurs(autreEnErreur.erreurs);
      return `Dans la variante « ${autreEnErreur.nom || 'sans nom'} » : ${r.charAt(0).toLowerCase()}${r.slice(1)}`;
    }
    return null;
  };
  // Montre la ligne en cause ; si elle est dans une autre variante, l'affiche d'abord.
  const signalerProbleme = (varianteId = null) => {
    const montrer = () => {
      const el = page?.querySelector('[data-tva-a-choisir]') || page?.querySelector('[data-alerte="tva"]');
      if (!el) return;
      el.scrollIntoView({ block: 'center' });
      jouer(el, 'secousse');
    };
    if (varianteId && varianteId !== vid) {
      setVid(varianteId);
      requestAnimationFrame(() => requestAnimationFrame(montrer));
    } else montrer();
  };
  const verifier = () => {
    if (change || !enBase) { notify("Enregistrez d’abord le devis.", 'warning'); return false; }
    const r = raisonRefus();
    if (r) { notify(r, 'warning'); signalerProbleme(calcul?.erreurs.length ? null : autreEnErreur?.id); return false; }
    return true;
  };

  async function enregistrer() {
    if (verrou.current) return;
    const p = G.preparerEnregistrement({ form, contenu, ...contexteTaux });
    if (p.erreur) {
      notify(p.erreur, 'warning');
      if (!String(form.clientNom || '').trim()) { setOuvertes((o) => ({ ...o, client: true })); focaliser('[data-champ="clientNom"]'); } else signalerProbleme(p.varianteId || null);
      return;
    }
    verrou.current = true;
    setEnCours(true);
    try {
      const res = existant ? await facturation.modifierDevis(devis.id, p.donnees) : await facturation.creerDevis(p.donnees);
      if (res.error) { notify(res.error, 'error'); return; }
      removeStorageKeys([cle]);
      aEcrire.current = null;
      if (!G.memeTotal(res.data.total, p.total)) {
        notify(`Le total enregistré (CHF ${chf(res.data.total)}) diffère du calcul (CHF ${chf(p.total)}) : le devis est relu.`, 'error');
        facturation.reload();
      }
      if (!monte.current) return;
      if (!existant) {
        notify(`Votre devis ${res.data.numero} a été créé.`, 'success');
        onRouvrir(res.data);
        return;
      }
      setForm(formDe(res.data, reglages, aujourdhui));
      setContenu(G.contenuALOuverture(res.data));
      setChange(false);
      notify('Votre devis a été enregistré.', 'success');
    } finally {
      verrou.current = false;
      if (monte.current) setEnCours(false);
    }
  }

  // PDF et envoi partent de la version enregistrée (numéro, total de la base).
  // Un devis v2 sort au document v2, titré avec son numéro de version.
  const optionsPdf = (extra = {}) => ({
    ...contexteTaux, version: numeroVersion, varianteId: vid, categories: catalogue.categories, ...extra,
  });
  async function pdf(comparatif = false) {
    if (!fige && !verifier()) return;
    setEnCours(true);
    try { await pdfDevis(enBase, ctx, optionsPdf({ comparatif })); } finally { if (monte.current) setEnCours(false); }
  }
  // PDF d'une version figée : son contenu, ses lignes, son total.
  async function pdfVersion(comparatif = false) {
    if (!versionVue) return;
    const d = { ...enBase, contenu: versionVue.contenu, lignes: versionVue.lignes, total: versionVue.total, numero: versionVue.numero || enBase.numero };
    setEnCours(true);
    try {
      await pdfDevis(d, ctx, versionVue.contenu?.v === 2 ? optionsPdf({ version: versionVue.version, comparatif }) : null);
    } finally { if (monte.current) setEnCours(false); }
  }
  // Chaque envoi repose la date d'envoi avec le statut : la base fige une
  // version si le devis a changé depuis la dernière. Avec des variantes, le
  // PDF joint est le comparatif.
  async function envoyer() {
    if (!verifier()) return;
    if (!enBase.clientEmail) notify("Sans l’adresse e-mail du client, votre brouillon s’ouvrira sans destinataire.", 'info');
    ouvrirBrouillon('devis', enBase, ctx);
    setEnCours(true);
    try {
      await pdfDevis(enBase, ctx, optionsPdf({ comparatif: plusieurs }));
      const r = await facturation.envoyerDevis(enBase.id);
      if (r.error) notify(r.error, 'error');
    } finally { if (monte.current) setEnCours(false); }
  }
  async function marquerEnvoye() {
    if (!verifier()) return;
    setEnCours(true);
    const r = await facturation.envoyerDevis(enBase.id);
    if (monte.current) setEnCours(false);
    if (r.error) notify(r.error, 'error');
    else notify(enPreparation ? `Vous avez marqué la version ${numeroVersion} comme envoyée.` : 'Votre devis a été envoyé.', 'success');
  }
  const ouvrirAcceptation = () => {
    setOuvertes((o) => ({ ...o, acceptation: true }));
    setAccepter(true);
    requestAnimationFrame(() => page?.querySelector('[data-section="acceptation"]')?.scrollIntoView({ block: 'start' }));
  };
  const ouvrirVersions = () => {
    setFenetreVersions(true);
    if (versions.etat !== 'chargement') relireVersions();
  };
  const voirVersion = (v) => {
    setFenetreVersions(false);
    setAccepter(false);
    setVid(null);
    setVersionVue(v);
  };
  const revenirAuDevis = () => { setVersionVue(null); setVid(null); };
  async function statutVers(s, verifie = false) {
    if (verifie && !verifier()) return;
    setEnCours(true);
    const r = await facturation.changerStatutDevis(enBase.id, s);
    if (monte.current) setEnCours(false);
    if (r.error) notify(r.error, 'error');
    else notify(`Devis ${STATUTS_DEVIS[s].label.toLowerCase()}.`, 'success');
  }
  async function supprimer() {
    if (!window.confirm(`Voulez-vous supprimer le devis ${enBase.numero} ?`)) return;
    const r = await facturation.supprimerDevis(enBase.id);
    if (r.error) { notify(r.error, 'error'); return; }
    removeStorageKeys([cle]);
    aEcrire.current = null;
    notify('Votre devis a été supprimé.', 'success');
    onFermer();
  }
  async function enregistrerNotes() {
    const r = await facturation.notesDevis(enBase.id, notes);
    if (r.error) notify(r.error, 'error'); else notify('Les notes ont été enregistrées.', 'success');
  }

  // ── Fermer : Retour, geste retour, Échap ──
  const demanderFermeture = () => {
    if (versionVue) revenirAuDevis();
    else if (change && !fige && !enCours) setConfirmer(true);
    else onFermer();
  };
  const demanderRef = useRef(demanderFermeture);
  demanderRef.current = demanderFermeture;
  useBackLayer(!confirmer, () => demanderRef.current(), `devis-ecran-${retour}`);
  // Une version ouverte se referme par le retour avant l'écran.
  useBackLayer(Boolean(versionVue), revenirAuDevis, 'devis-version');
  const pageActive = usePageActive();
  useEffect(() => {
    if (!pageActive) return undefined;
    const echap = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (fenetreOuverte()) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) return;
      e.preventDefault();
      demanderRef.current();
    };
    document.addEventListener('keydown', echap);
    return () => document.removeEventListener('keydown', echap);
  }, [pageActive]);

  // ── En-tête ──
  const titre = existant ? <>Devis <span data-no-translate>{enBase?.numero || ''}</span></> : 'Nouveau devis';
  const nb = (n) => <span data-no-translate>{n}</span>;
  let texteVersion = null;
  if (versionVue) {
    texteVersion = <span>Version {nb(versionVue.version)}, {ETAT_VERSION_LE[versionVue.statut]} {nb(jourFr(versionVue.creeLe))}</span>;
  } else if (existant && enPreparation) {
    texteVersion = <span>Version {nb(numeroVersion)} en préparation, version {nb(derniere.version)} {ETAT_VERSION_LE[derniere.statut]} {nb(jourFr(derniere.creeLe))}</span>;
  } else if (existant && derniere && derniere.version === numeroVersion) {
    texteVersion = <span>Version {nb(numeroVersion)}, {ETAT_VERSION_LE[derniere.statut]} {nb(jourFr(derniere.creeLe))}</span>;
  } else if (existant) {
    texteVersion = <span>Version {nb(numeroVersion)}</span>;
  }
  const etat = (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '2px 14px' }}>
      {existant && <Pastille ton={TON_DEVIS[statut]}>{STATUTS_DEVIS[statut]?.label}</Pastille>}
      {texteVersion}
      {existant
        ? <span>Du <span data-no-translate>{dateFr(enBase.dateDevis)}</span>{enBase.valideJusqu ? <>, valable jusqu’au <span data-no-translate>{dateFr(enBase.valideJusqu)}</span></> : null}</span>
        : <span>Le numéro est donné à l’enregistrement.</span>}
      {fige && !versionVue && <span>Accepté : le devis est figé, ses notes restent modifiables.</span>}
      {!fige && !versionVue && change && <span style={{ color: 'var(--warning-text)' }}>Changements non enregistrés</span>}
    </span>
  );
  const enregistrable = !existant || change || !enBase?.contenu;
  const titreFenetres = existant ? `Devis ${enBase?.numero || ''}` : 'Nouveau devis';
  const itemModele = { titre: 'Enregistrer comme modèle', detail: 'Blocs et prix, sans client, dates ni notes', onClick: ouvrirEnregistrerModele };
  const itemVersions = existant ? { titre: 'Versions', detail: 'Envoyées et acceptées', onClick: ouvrirVersions } : null;
  const itemDegustation = existant && mariage && ctx.peutReserverDegustation
    ? { titre: 'Réserver la dégustation', detail: 'Table dans Réservations pour goûter le menu', onClick: () => setDegustation(true) }
    : null;
  // PDF : avec deux variantes ou plus, celle affichée ou le comparatif.
  const plusieursPdf = plusieurs && (versionVue ? versionVue.contenu?.v === 2 : enBase?.contenu?.v === 2);
  const lancerPdf = versionVue ? pdfVersion : pdf;
  const boutonPdf = plusieursPdf ? (
    <BoutonActions
      id="devis-pdf" label={versionVue ? 'PDF de cette version' : 'PDF'} style={st.secondaire} titre={titreFenetres}
      sections={[{ items: [
        { titre: 'PDF de cette variante', detail: nomVariante || undefined, onClick: () => lancerPdf(false) },
        { titre: 'PDF comparatif', detail: 'Une page qui compare les totaux, puis chaque variante', onClick: () => lancerPdf(true) },
      ] }]}
    />
  ) : (
    <button type="button" style={st.secondaire} onClick={() => lancerPdf(false)} disabled={enCours}>{versionVue ? 'PDF de cette version' : 'PDF'}</button>
  );
  const sectionVariantes = { titre: 'Variantes', items: [
    { titre: 'Ajouter une variante', detail: 'Copie des blocs de la variante affichée', onClick: ajouterUneVariante },
    plusieurs ? { titre: 'Renommer cette variante', onClick: () => setNommer({ id: vidEdition, nom: nomVariante }) } : null,
    plusieurs ? { titre: 'Supprimer cette variante', danger: true, onClick: supprimerLaVariante } : null,
  ] };
  let actions;
  if (versionVue) {
    actions = (
      <>
        {boutonPdf}
        <button type="button" style={st.primaire} onClick={revenirAuDevis}>Revenir au devis</button>
      </>
    );
  } else if (fige) {
    actions = (
      <>
        {boutonPdf}
        <BoutonActions
          id="devis-plus" label="Plus" style={st.secondaire} titre={titreFenetres}
          sections={[{ items: [
            groupeRelie ? { titre: 'Ouvrir le groupe', detail: <NomGroupe g={groupeRelie} />, onClick: () => ctx.ouvrirGroupe(groupeRelie) } : null,
            !groupeRelie ? { titre: 'Relier à un groupe', detail: 'Nouveau groupe ou groupe existant', onClick: ouvrirAcceptation } : null,
            itemDegustation,
            !suivi?.factures.length ? { titre: 'Rouvrir le devis', detail: 'Retour au statut « envoyé », modifiable', onClick: () => statutVers('envoye') } : null,
            itemVersions,
            itemModele,
          ] }]}
        />
        {suivi && suivi.resteAFacturer > 0.004 && (
          <button type="button" style={st.primaire} onClick={() => onFacturer(enBase)} disabled={enCours}>Facturer</button>
        )}
      </>
    );
  } else {
    actions = (
      <>
        {existant && boutonPdf}
        <BoutonActions
          id="devis-plus" label="Plus" style={st.secondaire} titre={titreFenetres}
          sections={existant ? [
            { items: [
              { titre: 'Accepté par le client', detail: 'Choisissez la variante, les options et le groupe. Vous pourrez alors transformer le devis en facture.', onClick: () => { if (verifier()) ouvrirAcceptation(); } },
              enBase.statut === 'brouillon' ? { titre: 'Marquer comme envoyé', onClick: marquerEnvoye } : null,
              enBase.statut === 'envoye' && enPreparation ? { titre: 'Marquer comme renvoyé', detail: 'Nous conserverons la version du devis que vous envoyez.', onClick: marquerEnvoye } : null,
              enBase.statut !== 'refuse' ? { titre: 'Refusé par le client', onClick: () => statutVers('refuse') } : null,
              { titre: 'Envoyer par e-mail', detail: plusieurs ? 'Votre brouillon Gmail est prêt. Il vous reste à joindre le PDF comparatif.' : 'Votre brouillon Gmail est prêt. Il vous reste à joindre le PDF.', onClick: envoyer },
              itemDegustation,
            ] },
            sectionVariantes,
            { items: [itemVersions, itemModele] },
            { items: [{ titre: 'Supprimer le devis', danger: true, onClick: supprimer }] },
          ] : [sectionVariantes, { items: [itemModele] }]}
        />
        <button type="button" style={st.primaire} onClick={enregistrer} disabled={enCours || !enregistrable}>Enregistrer</button>
      </>
    );
  }

  // ── Sections ──
  const champ = lecture ? sf.champFige : sf.champ;
  const zone = lecture ? { ...sf.champFige, minHeight: 72, resize: 'none', lineHeight: 1.45 } : sf.zone;
  const composes = ctx.menusDuType ? ctx.menusDuType(form.typeGroupe) : [];
  const numeros = composes.length ? composes.map((m) => m.numero) : NUMEROS_MENU;
  const formVu = fige ? enBase : form;
  const convives = contenuVu.convives || {};
  const pax = (Number(convives.adultes) || 0) + (Number(convives.enfants) || 0);
  const nbLignes = vue.blocs.reduce((n, b) => n + (b.type === 'menu' || b.type === 'forfait' ? 1
    : Array.isArray(b.lignes) ? b.lignes.filter((l) => !G.ligneVide(l)).length : 0), 0);
  const sources = { menus: ctx.menus, plats: ctx.cuisine?.plats, recettes: ctx.cuisine?.recettes };
  const nbBlocs = vue.blocs.length;
  const basculer = (k) => setOuvertes((o) => ({ ...o, [k]: !o[k] }));
  const resumeConvives = CONVIVES.filter((c) => Number(convives[c.id]) > 0)
    .map((c, i) => (
      <span key={c.id}>{i ? ', ' : ''}<span data-no-translate>{convives[c.id]}</span> {pluriel(Number(convives[c.id]), c.label.toLowerCase())}</span>
    ));

  const recap = (
    <DevisRecap
      calcul={calcul} statutTaux={statutTaux} onRelireTaux={relireTaux} codes={codes}
      onAppliquerTaux={appliquerTaux} onMajTaux={majTaux} remiseGlobale={contenuVu.remiseGlobale}
      onRemiseGlobale={(r) => modifier((c) => G.poserRemiseGlobale(c, r))} lectureSeule={lecture}
      assujetti={reglages.assujettiTva !== false} acomptePct={reglages.acomptePct || 0}
      totalEnregistre={versionVue ? versionVue.total : (enBase ? enBase.total : null)}
      varianteAffichee={vid} varianteComptee={contenuVu.varianteRetenue || variantesVues[0]?.id || null}
      accepte={versionVue ? versionVue.statut === 'accepte' : fige}
      onEtatOption={lecture ? null : changerEtatOption}
    />
  );
  const affichage = V.affichageDe(contenuVu);
  // Mode affiché : celui du contenu lu (version figée, devis accepté ou saisie).
  const modePrixVu = contenuVu.prixMode === 'ht' ? 'ht' : 'ttc';
  // L'état vide propose les modèles tant qu'aucun n'a été appliqué.
  const departVisible = !lecture && (modelesProposes.length > 0 || mariage) && C.devisVide(contenu)
    && !(contenu.blocs || []).some((b) => b.source?.modeleId);
  // Réglages du document client : sans objet pour un devis v1 figé, qui sort
  // au PDF d'avant.
  const contenuEnregistreV2 = versionVue ? versionVue.contenu?.v === 2 : enBase?.contenu?.v === 2;
  const avecDocument = !lecture || contenuEnregistreV2;
  const resumeDocument = V.REGLAGES_AFFICHAGE.filter((r) => affichage[r.id])
    .map((r, i) => <span key={r.id}>{i ? ', ' : ''}{r.label}</span>);

  return (
    <EcranTache titre={titre} etat={etat} onRetour={demanderFermeture} actions={actions}>
      <div ref={setPage} className="dv-page" data-brouillon={change && !fige ? '' : undefined}>
        {brouillon && (
          <div className="dv-bandeau" style={sf.encart('info')}>
            <span style={{ flex: '1 1 240px' }}>Modifications non enregistrées sur cet appareil.</span>
            <button type="button" style={{ ...st.secondaire, minHeight: 40, padding: '6px 14px' }} onClick={reprendreBrouillon}>
              Reprendre le brouillon du <span data-no-translate>{momentFr(brouillon.ts)}</span>
            </button>
            <button type="button" style={{ ...st.secondaire, minHeight: 40, padding: '6px 14px' }} onClick={ignorerBrouillon}>L&apos;ignorer</button>
          </div>
        )}
        {versionVue && (
          <div className="dv-bandeau" style={sf.encart('info')} data-version-vue={versionVue.version}>
            <span style={{ flex: '1 1 240px' }}>
              Vous consultez la version <span data-no-translate>{versionVue.version}</span> telle qu’elle a été enregistrée. Vous ne pouvez plus la modifier.
            </span>
          </div>
        )}

        <div
          className={`dv-grille${deuxColonnes ? ' dv-grille--deux' : ''}`}
          style={deuxColonnes ? { gridTemplateColumns: `minmax(0, 1fr) ${largeurRecap}px`, gap: GOUTTIERE } : undefined}
        >
          <fieldset className="dv-principal bandeaux" disabled={enCours}>
            {accepter && enBase && !versionVue && (
              <Section
                id="acceptation" titre={fige ? 'Relier à un groupe' : 'Acceptation'}
                ouverte={ouvertes.acceptation} onBascule={() => basculer('acceptation')}
                resume={fige ? null : 'Variante, options et groupe'}
              >
                <AcceptationDevis
                  devis={enBase} ctx={ctx} dejaAccepte={fige} contexteTaux={contexteTaux}
                  verifier={fige ? null : verifier}
                  onFermer={() => setAccepter(false)} onAccepte={() => { setVid(null); relireVersions(); }}
                />
              </Section>
            )}
            <Section
              id="client" titre="Client et événement" ouverte={ouvertes.client} onBascule={() => basculer('client')}
              resume={<><span data-no-translate>{formVu.clientNom || ''}</span>{formVu.clientNom ? ', ' : 'Client à saisir, '}{objetDocument({ ...formVu, nbPax: pax || formVu.nbPax })}</>}
            >
              <div className="dv-champs">
                <Champ label="Nom ou société">
                  <input style={champ} value={formVu.clientNom || ''} disabled={lecture} data-champ="clientNom" onChange={(e) => set('clientNom', e.target.value)} />
                </Champ>
                <Champ label="Personne de contact">
                  <input style={champ} value={formVu.clientContact || ''} disabled={lecture} onChange={(e) => set('clientContact', e.target.value)} />
                </Champ>
                <Champ label="E-mail">
                  <input style={champ} type="email" value={formVu.clientEmail || ''} disabled={lecture} onChange={(e) => set('clientEmail', e.target.value)} />
                </Champ>
                <Champ label="Téléphone">
                  <input style={champ} type="tel" value={formVu.clientTelephone || ''} disabled={lecture} onChange={(e) => set('clientTelephone', e.target.value)} />
                </Champ>
                <Champ label="Pour l’adresse de facturation, indiquez la rue et le numéro, puis le NPA et la localité." style={{ gridColumn: '1 / -1' }}>
                  <textarea style={zone} rows={2} value={formVu.clientAdresse || ''} disabled={lecture} onChange={(e) => set('clientAdresse', e.target.value)} />
                </Champ>
                <Champ label="Type">
                  <select
                    style={champ} value={formVu.typeGroupe || ''} disabled={lecture}
                    onChange={(e) => {
                      set('typeGroupe', e.target.value);
                      if (e.target.value === 'mariage') setOuvertes((o) => ({ ...o, convives: true, devis: true }));
                    }}
                  >
                    {TYPES_GROUPE.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </select>
                </Champ>
                <Champ label="Menu">
                  <select style={champ} value={formVu.menuNumero || ''} disabled={lecture} onChange={(e) => set('menuNumero', e.target.value ? Number(e.target.value) : null)}>
                    {/* Un groupe au menu d'un autre type : son menu se lit ici, le devis n'en porte pas le numéro. */}
                    {menuDuGroupe && !formVu.menuNumero
                      ? <option data-no-translate="" value="">{`${metaType(menuDuGroupe.typeGroupe).label} n°${menuDuGroupe.numero}, ${menuDuGroupe.nom}${menuDuGroupe.prixPax != null ? `, ${chf(menuDuGroupe.prixPax)} par personne` : ''}`}</option>
                      : <option value="">À définir</option>}
                    {numeros.map((n) => {
                      const m = ctx.menuDe(formVu.typeGroupe, n);
                      return <option data-no-translate="" key={n} value={n}>{`n°${n}${m?.nom ? `, ${m.nom}` : ''}${m?.prixPax != null ? `, ${chf(m.prixPax)} par personne` : ''}`}</option>;
                    })}
                  </select>
                </Champ>
                <Champ label="Date">
                  <input style={champ} type="date" value={formVu.dateEvenement || ''} disabled={lecture} onChange={(e) => set('dateEvenement', e.target.value)} />
                </Champ>
                <Champ label="Heure">
                  <input style={champ} type="time" value={formVu.heure || ''} disabled={lecture} onChange={(e) => set('heure', e.target.value)} />
                </Champ>
                <Champ label="Prix saisis">
                  {lecture ? (
                    <span style={{ ...champ, display: 'flex', alignItems: 'center' }} data-mode-prix={modePrixVu}>
                      {modePrixVu === 'ht' ? 'Prix HT, TVA ajoutée' : 'Prix TTC, TVA comprise'}
                    </span>
                  ) : (
                    <SegmentedTabs
                      tabs={[{ id: 'ttc', label: 'Prix TTC' }, { id: 'ht', label: 'Prix HT' }]}
                      active={modePrix} onChange={changerMode} deroulant={false} titre="Prix saisis"
                    />
                  )}
                </Champ>
                <Champ label="Objet du devis" style={{ gridColumn: '1 / -1' }}>
                  <input style={champ} value={formVu.titre || ''} disabled={lecture} placeholder={objetDocument({ ...formVu, titre: '', nbPax: pax || formVu.nbPax })} onChange={(e) => set('titre', e.target.value)} />
                </Champ>
              </div>
            </Section>

            <Section
              id="convives" titre="Convives" ouverte={ouvertes.convives} onBascule={() => basculer('convives')}
              resume={resumeConvives.length ? resumeConvives : 'À saisir'}
            >
              <div className="dv-convives">
                {CONVIVES.map((c) => (
                  <Champ key={c.id} label={c.label}>
                    <input
                      style={lecture ? sf.champFige : { ...sf.nombre, minHeight: 44 }} inputMode="numeric" value={lecture ? (convives[c.id] || 0) : (convives[c.id] ?? '')} disabled={lecture}
                      aria-label={c.label} onChange={(e) => geste((x) => G.majConvives(x, { [c.id]: e.target.value }))}
                    />
                  </Champ>
                ))}
              </div>
              <p style={{ ...sf.remarque, margin: 0 }}>Les quantités liées suivent ces nombres, enfants compris.</p>
            </Section>

            <Section
              id="devis" titre="Contenu du devis" ouverte={ouvertes.devis} onBascule={() => basculer('devis')}
              resume={<><span data-no-translate>{nbLignes}</span> {pluriel(nbLignes, 'lignes')} en <span data-no-translate>{nbBlocs}</span> {pluriel(nbBlocs, 'blocs')}</>}
            >
              {/* Remonté au gel : un devis accepté dans l'écran ouvert gardait ses
                  blocs sans boîte sous Chromium (requêtes de conteneur), alors
                  qu'il s'affichait à l'ouverture. Un conteneur neuf règle cela. */}
              {(plusieurs || (mariage && !lecture)) && (
                <div className="dv-variantes" data-variantes="">
                  {plusieurs ? (
                    <SegmentedTabs
                      tabs={variantesVues.map((v) => ({ id: v.id, label: v.nom || 'Variante sans nom' }))}
                      active={vid} onChange={setVid} titre="Variante affichée" intitule="Variante"
                    />
                  ) : <span className="dv-variantes-seule">Proposition unique</span>}
                  {mariage && !lecture && (
                    <button type="button" style={{ ...st.secondaire, minHeight: 40, padding: '6px 14px', flex: '0 0 auto' }} onClick={ajouterUneVariante} data-ajouter-proposition="">
                      Ajouter une proposition
                    </button>
                  )}
                  {calcul && plusieurs && (
                    <span className="dv-variantes-total">
                      <span>Total de la variante</span>
                      <span className="dv-variantes-chiffre" data-no-translate>CHF {chf(calcul.total)}</span>
                    </span>
                  )}
                </div>
              )}
              {departVisible && (
                <div className="dv-depart-modeles" data-depart-modeles="">
                  <span className="dv-depart-modeles-titre">Partir d&apos;un modèle</span>
                  <p className="dv-depart-modeles-aide">Blocs, lignes et prix déjà remplis, à ajuster ensuite.</p>
                  {mariage && (
                    <Choix
                      key={ID_MODELE_MARIAGE} titre="Mariage, un bloc par moment" onClick={appliquerMariage}
                      detail={<><span data-no-translate>{MOMENTS_MARIAGE.length}</span> <span>blocs vides · vin d’honneur, repas, boissons, soirée, nuit, lendemain, hébergement et organisation.</span></>}
                    />
                  )}
                  {modelesProposes.map((m) => {
                    const n = (m.contenu?.blocs || []).length;
                    return (
                      <Choix
                        key={m.id} titre={m.nom} onClick={() => appliquerModele(m)}
                        detail={<><span data-no-translate>{n}</span> <span>{n > 1 ? 'blocs' : 'bloc'}</span></>}
                      />
                    );
                  })}
                </div>
              )}
              <DevisBlocs
                key={versionVue ? `version-${versionVue.id}` : (fige ? 'fige' : 'edition')}
                contenu={vue} calcul={calcul} codes={codes} contexteTaux={contexteTaux} lectureSeule={lecture} prixMode={modePrixVu}
                assujetti={reglages.assujettiTva !== false} nes={nes.current} onGeste={geste}
                onAjouterLigne={ajouterLigne} categories={catalogue.categories}
                onDupliquerLigne={dupliquerLigne} onDupliquerBloc={dupliquerBloc} sources={sources}
                nbVariantes={(id) => partages.get(id) || 1}
                onDupliquerPourVariante={lecture ? null : dupliquerPourVariante}
                onRetirerDeVariante={lecture ? null : retirerDeVariante}
                barreAjout={(
                  <AjoutDevis
                    prestations={catalogue.prestations} categories={catalogue.categories} modeles={catalogue.modeles}
                    menus={ctx.menus} typeGroupe={form.typeGroupe} statutCatalogue={catalogue.statut}
                    onRelireCatalogue={catalogue.relire} onPrestation={ajouterPrestation} onMenu={ajouterMenu}
                    onModele={appliquerModele} onLibre={ajouterLibre} onAjouterBloc={ajouterBloc} onForfait={ajouterForfait}
                    etroit={largeur > 0 && largeur < LARGEUR_CHAMP_COMPLET}
                  />
                )}
              />
            </Section>

            <Section
              id="conditions" titre="Conditions et notes" ouverte={ouvertes.conditions} onBascule={() => basculer('conditions')}
              resume={formVu.valideJusqu ? <>Valable jusqu’au <span data-no-translate>{dateFr(formVu.valideJusqu)}</span></> : null}
            >
              <div className="dv-champs">
                <Champ label="Date du devis">
                  <input style={champ} type="date" value={formVu.dateDevis || ''} disabled={lecture} onChange={(e) => set('dateDevis', e.target.value)} />
                </Champ>
                <Champ label="Valable jusqu'au">
                  <input style={champ} type="date" value={formVu.valideJusqu || ''} disabled={lecture} onChange={(e) => set('valideJusqu', e.target.value)} />
                </Champ>
                <Champ label="Conditions : acompte, annulation, nombre définitif" style={{ gridColumn: '1 / -1' }}>
                  <textarea
                    style={zone} rows={3} value={formVu.conditions || ''} disabled={lecture}
                    placeholder={reglages.conditions || 'Conditions générales de Réglages, Groupes : devis et factures'}
                    onChange={(e) => set('conditions', e.target.value)}
                  />
                </Champ>
                <Champ label="Notes pour le client (imprimées sur le PDF)" style={{ gridColumn: '1 / -1' }}>
                  <textarea
                    style={zone} rows={2} value={contenuVu.notesClient || ''} disabled={lecture} data-champ="notesClient"
                    onChange={(e) => modifier((c) => V.poserNotesClient(c, e.target.value))}
                  />
                </Champ>
                <Champ label="Notes internes (jamais sur le PDF)" style={{ gridColumn: '1 / -1' }}>
                  {fige ? (
                    <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                      <textarea style={{ ...sf.zone, flex: '1 1 auto' }} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
                      {notes !== (enBase.notes || '') && <button type="button" style={st.secondaire} onClick={enregistrerNotes}>Enregistrer</button>}
                    </div>
                  ) : (
                    <textarea style={sf.zone} rows={2} value={form.notes || ''} onChange={(e) => set('notes', e.target.value)} />
                  )}
                </Champ>
              </div>
            </Section>

            {avecDocument && (
              <Section
                id="document" titre="Document client" ouverte={ouvertes.document} onBascule={() => basculer('document')}
                resume={resumeDocument.length ? resumeDocument : 'Total seul'}
              >
                <div className="dv-document" data-document-client="">
                  {V.REGLAGES_AFFICHAGE.map((r) => (
                    <label key={r.id} className="dv-document-reglage">
                      <input
                        type="checkbox" checked={affichage[r.id]} disabled={lecture}
                        onChange={(e) => modifier((c) => V.poserAffichage(c, { [r.id]: e.target.checked }))}
                        style={{ width: 20, height: 20, accentColor: 'var(--accent)', flex: '0 0 auto' }}
                      />
                      <span>{r.label}</span>
                    </label>
                  ))}
                </div>
                <p style={{ ...sf.remarque, margin: 0 }}>Contenu du PDF remis au client, sans les notes internes.</p>
              </Section>
            )}

            {suivi && (suivi.factures.length > 0 || fige) && (
              <Section
                id="suivi" titre="Facturation" ouverte={ouvertes.suivi} onBascule={() => basculer('suivi')}
                resume={<>Reste à facturer <span data-no-translate>CHF {chf(suivi.resteAFacturer)}</span></>}
              >
                <div style={sf.ligneTotal}>
                  <span>
                    Facturé <span data-no-translate>CHF {chf(suivi.facture)}</span>, encaissé <span data-no-translate>CHF {chf(suivi.encaisse)}</span>
                    {suivi.prevu > 0 ? <>, prévu <span data-no-translate>CHF {chf(suivi.prevu)}</span></> : null}
                  </span>
                </div>
                <div className="dv-liste">
                  {suivi.factures.slice().sort((a, b) => a.ordre - b.ordre).map((f) => {
                    const e = etatFacture(f, facturation.paiements, aujourdhui);
                    return (
                      <Rangee
                        key={f.id} titre={f.libelle || 'Facture'} onClick={() => onOuvrirFacture(f)}
                        detail={(
                          <>
                            {f.numero && <span data-no-translate>{f.numero}</span>}{f.numero && f.echeance ? ', ' : ''}
                            {f.echeance && <><span>échéance</span> <span data-no-translate>{dateFr(f.echeance)}</span></>}
                          </>
                        )}
                        droite={<Montant valeur={f.montant}><Pastille ton={TON_FACTURE[e.etat]}>{ETATS_FACTURE[e.etat].label}</Pastille></Montant>}
                      />
                    );
                  })}
                </div>
              </Section>
            )}
          </fieldset>

          {deuxColonnes && (
            <aside className="dv-cote" aria-label="Récapitulatif">
              <Panneau className="ton-ciel">{recap}</Panneau>
            </aside>
          )}
        </div>

        {!deuxColonnes && (
          <div className="dv-barre" data-ouvert={recapOuvert ? '' : undefined} style={{ bottom: -retraitBas }}>
            {recapOuvert && <div className="dv-barre-recap">{recap}</div>}
            <button type="button" className="dv-barre-bouton" aria-expanded={recapOuvert} onClick={() => setRecapOuvert((o) => !o)}>
              <span className="dv-barre-libelle">Total TTC</span>
              <span className="dv-barre-total" data-no-translate>{calcul ? `CHF ${chf(calcul.total)}` : (enBase ? `CHF ${chf(enBase.total)}` : '')}</span>
              {nbSansTaux > 0 && <span className="dv-barre-alerte">TVA à choisir</span>}
              <span style={{ flex: '1 1 auto' }} />
              <span className="dv-barre-action">{recapOuvert ? 'Replier' : 'Récapitulatif'}</span>
              <ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" className="dv-section-chevron" />
            </button>
          </div>
        )}
      </div>

      {fenetreVersions && (
        <Fenetre
          id="devis-versions" titre="Versions" sousTitre={titreFenetres}
          onClose={() => setFenetreVersions(false)}
        >
          {versions.etat === 'erreur' ? (
            <div style={{ ...sf.encart('danger'), display: 'flex', flexDirection: 'column', gap: 8 }} data-versions-erreur="">
              <span>Nous n’avons pas pu récupérer les versions&nbsp;: {versions.erreur}</span>
              <span><button type="button" style={st.secondaire} onClick={relireVersions}>Réessayer</button></span>
            </div>
          ) : versions.etat !== 'pret' ? (
            <p style={{ ...sf.remarque, margin: 0 }}>Nous récupérons les différentes versions…</p>
          ) : !versions.liste.length ? (
            <p style={{ ...sf.remarque, margin: 0 }}>Vous n’avez pas encore envoyé le devis. Aucune version n’est donc figée.</p>
          ) : (
            <div style={st.section} data-versions="">
              {versions.liste.slice().reverse().map((v) => (
                <Choix
                  key={v.id} onClick={() => voirVersion(v)}
                  titre={<>Version <span data-no-translate>{v.version}</span></>}
                  detail={(
                    <>
                      {v.statut === 'accepte' ? 'Acceptée le' : 'Envoyée le'} <span data-no-translate>{jourFr(v.creeLe)}</span>
                      {', total '}<span data-no-translate>CHF {chf(v.total)}</span>
                    </>
                  )}
                />
              ))}
              {enPreparation && (
                <p style={{ ...sf.remarque, margin: 0 }}>
                  La version <span data-no-translate>{numeroVersion}</span> est en préparation : elle sera figée au prochain envoi.
                </p>
              )}
            </div>
          )}
        </Fenetre>
      )}
      {nommer && (
        <Fenetre
          id="devis-variante-nom" titre="Nom de la variante"
          sousTitre="Affiché dans le devis et sur le PDF."
          onClose={() => setNommer(null)}
          pied={(
            <>
              <button type="button" style={st.secondaire} onClick={() => setNommer(null)}>Annuler</button>
              <button type="button" style={st.primaire} onClick={validerNom}>Valider le nom</button>
            </>
          )}
        >
          <Champ label="Nom">
            <input
              style={sf.champ} value={nommer.nom} autoFocus data-champ="nomVariante" placeholder="Par exemple : Premium"
              onChange={(e) => setNommer((n) => ({ ...n, nom: e.target.value }))}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); validerNom(); } }}
            />
          </Champ>
        </Fenetre>
      )}
      {modeleForm && (
        <Fenetre
          id="devis-modele"
          titre="Enregistrer comme modèle"
          sousTitre="Blocs, lignes et prix, sans client, dates ni notes."
          onClose={() => setModeleForm(null)}
          pied={(
            <>
              <button type="button" style={st.secondaire} onClick={() => setModeleForm(null)}>Annuler</button>
              <button type="button" style={st.primaire} onClick={enregistrerModele}>Enregistrer le modèle</button>
            </>
          )}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <Champ label="Nom du modèle">
              <input
                style={sf.champ} value={modeleForm.nom} autoFocus data-champ="nomModele"
                placeholder="Par exemple : mariage, formule complète"
                onChange={(e) => setModeleForm((m) => ({ ...m, nom: e.target.value }))}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); enregistrerModele(); } }}
              />
            </Champ>
            <Champ label="Proposé aux devis de type">
              <select style={sf.champ} value={modeleForm.typeGroupe || ''} onChange={(e) => setModeleForm((m) => ({ ...m, typeGroupe: e.target.value || null }))}>
                <option value="">Tous les types</option>
                {TYPES_GROUPE.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </Champ>
          </div>
        </Fenetre>
      )}

      {confirmer && (
        <Fenetre
          id="devis-quitter"
          // titre-libre : formulation validée par Jérémy, 24.12.2026.
          titre="Voulez-vous fermer sans enregistrer ?"
          onClose={() => { setConfirmer(false); setRetour((n) => n + 1); }}
          pied={(
            <>
              <button type="button" style={st.secondaire} onClick={() => { setConfirmer(false); setRetour((n) => n + 1); }}>Continuer</button>
              <button type="button" style={st.primaire} onClick={() => { setConfirmer(false); onFermer(); }}>Fermer sans enregistrer</button>
            </>
          )}
        >
          <p style={{ margin: 0, fontSize: 'var(--t2)', lineHeight: 1.5, color: 'var(--text2)' }}>
            Vos changements restent en brouillon sur cet appareil. Vous pourrez les reprendre.
          </p>
        </Fenetre>
      )}
      {degustation && sourceDegustation && (
        <DegustationFenetre
          etablissement={ctx.etablissement} source={sourceDegustation}
          onClose={() => setDegustation(false)}
        />
      )}
    </EcranTache>
  );
}
