import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import EcranTache from '../../../components/parcours/EcranTache.jsx';
import { usePageActive } from '../../../components/parcours/pageActive.js';
import { Panneau } from '../../../components/ui/index.jsx';
import { BoutonActions, Choix, Fenetre, st } from '../../../components/ui/Fenetres.jsx';
import { notify } from '../../../components/toast/index.js';
import { useBackLayer } from '../../../hooks/useBackLayer.js';
import { jouer } from '../../../utils/mouvement.js';
import { readJson, removeStorageKeys, writeJson } from '../../../utils/storage.js';
import { NUMEROS_MENU, NUMERO_COMPLEMENTS, TYPES_GROUPE, libelleGroupe } from '../typesGroupe.js';
import {
  ETATS_FACTURE, STATUTS_DEVIS, ajouterJours, chf, dateFr, etatDevis, etatFacture, suiviDevis,
} from '../facturation/calculs.js';
import { objetDocument } from '../facturation/documents.js';
import { ouvrirBrouillon, pdfDevis } from '../facturation/actions.js';
import { Champ, Pastille, TON_DEVIS, TON_FACTURE, sf } from '../facturation/ui.jsx';
import AccepterDevis from './AccepterDevis.jsx';
import AjoutDevis from './AjoutDevis.jsx';
import DevisBlocs from './DevisBlocs.jsx';
import DevisRecap from './DevisRecap.jsx';
import { CONVIVES } from './referentiel.js';
import { useTauxTva } from './useTauxTva.js';
import { useCatalogueDevis } from './useCatalogueDevis.js';
import * as C from './catalogue.js';
import * as G from './gestes.js';
import { blocDepuisMenu, lignesSupplements } from './menuPersonnalise.js';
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
// ─────────────────────────────────────────────────────────────────────────────

// Deux colonnes seulement si le tableau garde sa rangée unique (700 px, le
// palier de devis.css) à côté d'un récapitulatif d'au moins 280 px ; sinon le
// récapitulatif passe dans la barre du bas. Le seuil se déduit de cette règle :
// tableau + retrait de sa carte (marge intérieure et filets) + gouttière +
// récapitulatif. Aucune largeur de fenêtre n'est écrite.
const TABLEAU_UNE_RANGEE = 700;
const RECAP_MIN = 280;
const RECAP_MAX = 320;
const GOUTTIERE = 24;
const RETRAIT_SECTION = 18; // marge intérieure d'une section (--dv-retrait)
const FILET_CARTE = 1; // filet du Panneau, de chaque côté
const RETRAIT_TABLEAU = 2 * (RETRAIT_SECTION + FILET_CARTE);
const LARGEUR_DEUX_COLONNES = TABLEAU_UNE_RANGEE + RETRAIT_TABLEAU + GOUTTIERE + RECAP_MIN;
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

  const [form, setForm] = useState(() => formDe(devis, reglages, aujourdhui));
  const [contenu, setContenu] = useState(() => G.contenuALOuverture(devis));
  const [change, setChange] = useState(false);
  const [enCours, setEnCours] = useState(false);
  const [accepter, setAccepter] = useState(false);
  const [modeleForm, setModeleForm] = useState(null); // { nom, typeGroupe } : « Enregistrer comme modèle »
  const [notes, setNotes] = useState(devis?.notes || '');
  const [confirmer, setConfirmer] = useState(false);
  const [retour, setRetour] = useState(0);
  const [recapOuvert, setRecapOuvert] = useState(false);
  const [ouvertes, setOuvertes] = useState(() => (existant
    ? { client: false, convives: false, devis: true, conditions: false, suivi: true }
    : { client: true, convives: true, devis: true, conditions: false, suivi: true }));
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
  useEffect(() => () => { monte.current = false; }, []);

  const idGroupe = enBase ? enBase.groupeEvenementId : form.groupeEvenementId;
  const groupeRelie = idGroupe ? ctx.groupes.find((g) => g.id === idGroupe) || null : null;

  // ── Taux et calcul ──
  const { taux, statut: statutTaux, relire: relireTaux } = useTauxTva();
  const contenuVu = useMemo(() => (fige ? G.contenuALOuverture(enBase) : contenu), [fige, enBase, contenu]);
  const date = G.dateDesTaux(fige ? enBase : form, aujourdhui);
  const contexteTaux = useMemo(() => ({ taux: taux || [], date }), [taux, date]);
  const calcul = useMemo(() => (statutTaux === 'pret' ? G.calculer(contenuVu, contexteTaux) : null), [statutTaux, contenuVu, contexteTaux]);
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
  const largeurRecap = Math.min(RECAP_MAX, largeur - GOUTTIERE - RETRAIT_TABLEAU - TABLEAU_UNE_RANGEE);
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
  const geste = useCallback((f) => { setContenu((c) => f(c)); setChange(true); }, []);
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
  const ajouterLigne = (blocId) => poser(G.ajouterLigne(contenu, blocId, C.tvaDuBloc(contenu, blocId, ctxCatalogue)), (id) => `[data-champ-lib="${id}"]`);
  const ajouterBloc = () => poser(G.ajouterBloc(contenu, { titre: '', categorieId: 'autre' }), (id) => `[data-titre-bloc="${id}"]`);
  const versLigne = (id) => requestAnimationFrame(() => page?.querySelector(`[data-ligne="${id}"]`)?.scrollIntoView({ block: 'nearest' }));
  // Champ « Ajouter » : une prestation du catalogue, une ligne libre, un modèle.
  const ajouterPrestation = (p) => {
    const r = C.ajouterPrestation(contenu, p, ctxCatalogue);
    if (r.blocNe) nes.current.add(r.blocNe);
    poser(r, (id) => `[data-champ-lib="${id}"]`);
    versLigne(r.id);
  };
  const ajouterLibre = (texte) => {
    poser(C.ajouterLigneLibre(contenu, texte, ctxCatalogue), (id) => `[data-champ-lib="${id}"]`);
  };
  const appliquerModele = (m) => {
    const r = C.appliquerModele(contenu, m, statutTaux === 'pret' ? contexteTaux : {});
    r.ids.forEach((id) => nes.current.add(id));
    setContenu(r.contenu);
    marquer();
    requestAnimationFrame(() => page?.querySelector(`[data-bloc="${r.ids[0]}"]`)?.scrollIntoView({ block: 'nearest' }));
    notify(r.remplace ? 'Le devis reprend le modèle.' : 'Les blocs du modèle sont ajoutés au devis.', 'success');
  };
  const modelesProposes = C.modelesDuType(catalogue.modeles, form.typeGroupe);
  const ouvrirEnregistrerModele = () => {
    if (C.devisVide(contenuVu)) { notify('Le devis est vide : rien à garder comme modèle.', 'warning'); return; }
    const type = (fige ? enBase : form).typeGroupe || null;
    setModeleForm({ nom: (fige ? enBase : form).titre || '', typeGroupe: type });
  };
  async function enregistrerModele() {
    const nom = String(modeleForm?.nom || '').trim();
    if (!nom) { notify('Donnez un nom au modèle.', 'warning'); return; }
    const r = await catalogue.creerModele({ nom, typeGroupe: modeleForm.typeGroupe || null, contenu: C.contenuDeModele(contenuVu) });
    if (r.error) { notify(r.error, 'error'); return; }
    if (monte.current) setModeleForm(null);
    notify('Modèle enregistré : il se propose aux devis neufs de ce type.', 'success');
  }
  const dupliquerLigne = (id) => poser(G.dupliquerLigne(contenu, id), (n) => `[data-champ-lib="${n}"]`);
  const dupliquerBloc = (id) => poser(G.dupliquerBloc(contenu, id), (n) => `[data-titre-bloc="${n}"]`);
  // Un menu choisi au champ « Ajouter » : la copie du menu en bloc menu. Devis relié à
  // un groupe qui a des suppléments (emprunts, formules, stations) : ils
  // arrivent une fois, en lignes, dans un bloc « Suppléments du menu ».
  const TITRE_SUPPLEMENTS = 'Suppléments du menu';
  const ajouterMenu = (menu) => {
    const bloc = blocDepuisMenu(menu, { convives: contenu.convives });
    const blocs = [...contenu.blocs, bloc];
    if (groupeRelie && !contenu.blocs.some((b) => b.titre === TITRE_SUPPLEMENTS)) {
      const lignes = lignesSupplements({
        groupe: groupeRelie,
        menu: ctx.menuDe(groupeRelie.typeGroupe, groupeRelie.menuNumero),
        complements: ctx.menuDe(groupeRelie.typeGroupe, NUMERO_COMPLEMENTS),
        menus: ctx.menus,
      });
      if (lignes.length) blocs.push(G.blocDepuisLignesMenu(lignes, { titre: TITRE_SUPPLEMENTS }));
    }
    poser({ contenu: G.normaliser({ ...contenu, blocs }), id: bloc.id });
    // Le menu du devis, s'il n'était pas encore arrêté : celui qu'on ajoute.
    if (!form.menuNumero && menu.typeGroupe === form.typeGroupe) set('menuNumero', Number(menu.numero));
    requestAnimationFrame(() => page?.querySelector(`[data-bloc="${bloc.id}"]`)?.scrollIntoView({ block: 'nearest' }));
    notify('Menu ajouté au devis : choisissez son taux de TVA.', 'info');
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

  // Ce qui refuse enregistrement, PDF, envoi et acceptation, avec la raison.
  const raisonRefus = () => {
    if (statutTaux !== 'pret') return 'Les taux de TVA ne sont pas lus : le devis ne peut pas être calculé.';
    if (calcul?.erreurs.length) return G.raisonErreurs(calcul.erreurs);
    return null;
  };
  const signalerProbleme = () => {
    const el = page?.querySelector('[data-tva-a-choisir]') || page?.querySelector('[data-alerte="tva"]');
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    jouer(el, 'secousse');
  };
  const verifier = () => {
    if (change || !enBase) { notify("Enregistrez d'abord le devis.", 'warning'); return false; }
    const r = raisonRefus();
    if (r) { notify(r, 'warning'); signalerProbleme(); return false; }
    return true;
  };

  async function enregistrer() {
    if (verrou.current) return;
    const p = G.preparerEnregistrement({ form, contenu, ...contexteTaux });
    if (p.erreur) {
      notify(p.erreur, 'warning');
      if (!String(form.clientNom || '').trim()) { setOuvertes((o) => ({ ...o, client: true })); focaliser('[data-champ="clientNom"]'); } else signalerProbleme();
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
        notify(`Devis ${res.data.numero} créé.`, 'success');
        onRouvrir(res.data);
        return;
      }
      setForm(formDe(res.data, reglages, aujourdhui));
      setContenu(G.contenuALOuverture(res.data));
      setChange(false);
      notify('Devis enregistré.', 'success');
    } finally {
      verrou.current = false;
      if (monte.current) setEnCours(false);
    }
  }

  // PDF et envoi partent de la version enregistrée (numéro, total de la base).
  async function pdf() {
    if (!fige && !verifier()) return;
    setEnCours(true);
    try { await pdfDevis(enBase, ctx); } finally { if (monte.current) setEnCours(false); }
  }
  async function envoyer() {
    if (!verifier()) return;
    if (!enBase.clientEmail) notify("Pas d'e-mail client : le brouillon s'ouvre sans destinataire.", 'info');
    ouvrirBrouillon('devis', enBase, ctx);
    setEnCours(true);
    try {
      await pdfDevis(enBase, ctx);
      if (enBase.statut === 'brouillon') {
        const r = await facturation.changerStatutDevis(enBase.id, 'envoye');
        if (r.error) notify(r.error, 'error');
      }
    } finally { if (monte.current) setEnCours(false); }
  }
  async function statutVers(s, verifie = false) {
    if (verifie && !verifier()) return;
    setEnCours(true);
    const r = await facturation.changerStatutDevis(enBase.id, s);
    if (monte.current) setEnCours(false);
    if (r.error) notify(r.error, 'error');
    else notify(`Devis ${STATUTS_DEVIS[s].label.toLowerCase()}.`, 'success');
  }
  async function supprimer() {
    if (!window.confirm(`Supprimer le devis ${enBase.numero} ?`)) return;
    const r = await facturation.supprimerDevis(enBase.id);
    if (r.error) { notify(r.error, 'error'); return; }
    removeStorageKeys([cle]);
    aEcrire.current = null;
    notify('Devis supprimé.', 'success');
    onFermer();
  }
  async function enregistrerNotes() {
    const r = await facturation.notesDevis(enBase.id, notes);
    if (r.error) notify(r.error, 'error'); else notify('Notes enregistrées.', 'success');
  }

  // ── Fermer : Retour, geste retour, Échap ──
  const demanderFermeture = () => {
    if (change && !fige && !enCours) setConfirmer(true);
    else onFermer();
  };
  const demanderRef = useRef(demanderFermeture);
  demanderRef.current = demanderFermeture;
  useBackLayer(!confirmer, () => demanderRef.current(), `devis-ecran-${retour}`);
  const pageActive = usePageActive();
  useEffect(() => {
    if (!pageActive) return undefined;
    const echap = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[data-fenetre], [role="dialog"]')) return;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '')) return;
      e.preventDefault();
      demanderRef.current();
    };
    document.addEventListener('keydown', echap);
    return () => document.removeEventListener('keydown', echap);
  }, [pageActive]);

  // ── En-tête ──
  const titre = existant ? <>Devis <span data-no-translate>{enBase?.numero || ''}</span></> : 'Nouveau devis';
  const etat = (
    <span style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
      {existant && <Pastille ton={TON_DEVIS[statut]}>{STATUTS_DEVIS[statut]?.label}</Pastille>}
      {existant
        ? <span>Du <span data-no-translate>{dateFr(enBase.dateDevis)}</span>{enBase.valideJusqu ? <>, valable jusqu&apos;au <span data-no-translate>{dateFr(enBase.valideJusqu)}</span></> : null}</span>
        : <span>Le numéro est donné à l&apos;enregistrement.</span>}
      {fige && <span>Accepté : le devis est figé, ses notes restent modifiables.</span>}
      {!fige && change && <span style={{ color: 'var(--warning-text)' }}>Changements non enregistrés</span>}
    </span>
  );
  const enregistrable = !existant || change || !enBase?.contenu;
  const titreFenetres = existant ? `Devis ${enBase?.numero || ''}` : 'Nouveau devis';
  const itemModele = { titre: 'Enregistrer comme modèle', detail: 'Blocs et prix, sans client, sans dates ni notes', onClick: ouvrirEnregistrerModele };
  const actions = fige ? (
    <>
      {suivi && suivi.resteAFacturer > 0.004 && (
        <button type="button" style={st.primaire} onClick={() => onFacturer(enBase)} disabled={enCours}>Facturer</button>
      )}
      <button type="button" style={st.secondaire} onClick={pdf} disabled={enCours}>PDF</button>
      <BoutonActions
        id="devis-plus" label="Plus" style={st.secondaire} titre={titreFenetres}
        sections={[{ items: [
          groupeRelie ? { titre: 'Ouvrir le groupe', detail: libelleGroupe(groupeRelie.typeGroupe, groupeRelie.menuNumero), onClick: () => ctx.ouvrirGroupe(groupeRelie) } : null,
          !groupeRelie ? { titre: 'Relier à un groupe', detail: 'Créer le groupe au calendrier ou le relier à un groupe existant', onClick: () => setAccepter(true) } : null,
          !suivi?.factures.length ? { titre: 'Rouvrir le devis', detail: 'Il repasse en envoyé et redevient modifiable', onClick: () => statutVers('envoye') } : null,
          itemModele,
        ] }]}
      />
    </>
  ) : (
    <>
      <button type="button" style={st.primaire} onClick={enregistrer} disabled={enCours || !enregistrable}>Enregistrer</button>
      {existant && <button type="button" style={st.secondaire} onClick={pdf} disabled={enCours}>PDF</button>}
      <BoutonActions
        id="devis-plus" label="Plus" style={st.secondaire} titre={titreFenetres}
        sections={[{ items: existant ? [
          { titre: 'Accepté par le client', detail: 'Crée ou relie le groupe, puis le devis se facture', onClick: () => { if (verifier()) setAccepter(true); } },
          enBase.statut === 'brouillon' ? { titre: 'Marquer comme envoyé', onClick: () => statutVers('envoye', true) } : null,
          enBase.statut !== 'refuse' ? { titre: 'Refusé par le client', onClick: () => statutVers('refuse') } : null,
          { titre: 'Envoyer par e-mail', detail: 'Brouillon Gmail préécrit, et le PDF à joindre', onClick: envoyer },
          itemModele,
          { titre: 'Supprimer le devis', danger: true, onClick: supprimer },
        ] : [itemModele] }]}
      />
    </>
  );

  // ── Sections ──
  const champ = fige ? sf.champFige : sf.champ;
  const zone = fige ? { ...sf.champFige, minHeight: 72, resize: 'none', lineHeight: 1.45 } : sf.zone;
  const composes = ctx.menusDuType ? ctx.menusDuType(form.typeGroupe) : [];
  const numeros = composes.length ? composes.map((m) => m.numero) : NUMEROS_MENU;
  const formVu = fige ? enBase : form;
  const convives = contenuVu.convives || {};
  const pax = (Number(convives.adultes) || 0) + (Number(convives.enfants) || 0);
  const nbLignes = contenuVu.blocs.reduce((n, b) => n + (b.type === 'menu' ? 1
    : Array.isArray(b.lignes) ? b.lignes.filter((l) => !G.ligneVide(l)).length : 0), 0);
  const sources = { menus: ctx.menus, plats: ctx.cuisine?.plats, recettes: ctx.cuisine?.recettes };
  const nbBlocs = contenuVu.blocs.length;
  const basculer = (k) => setOuvertes((o) => ({ ...o, [k]: !o[k] }));
  const resumeConvives = CONVIVES.filter((c) => Number(convives[c.id]) > 0)
    .map((c, i) => (
      <span key={c.id}>{i ? ', ' : ''}<span data-no-translate>{convives[c.id]}</span> {pluriel(Number(convives[c.id]), c.label.toLowerCase())}</span>
    ));

  const recap = (
    <DevisRecap
      calcul={calcul} statutTaux={statutTaux} onRelireTaux={relireTaux} codes={codes}
      onAppliquerTaux={appliquerTaux} onMajTaux={majTaux} remiseGlobale={contenuVu.remiseGlobale}
      onRemiseGlobale={(r) => geste((c) => G.poserRemiseGlobale(c, r))} lectureSeule={fige}
      assujetti={reglages.assujettiTva !== false} acomptePct={reglages.acomptePct || 0}
      totalEnregistre={enBase ? enBase.total : null}
    />
  );

  return (
    <EcranTache titre={titre} etat={etat} onRetour={demanderFermeture} actions={actions}>
      <div ref={setPage} className="dv-page" style={{ '--dv-retrait': `${RETRAIT_SECTION}px` }}>
        {brouillon && (
          <div className="dv-bandeau" style={sf.encart('info')}>
            <span style={{ flex: '1 1 240px' }}>Des changements de ce devis n&apos;ont pas été enregistrés sur cet appareil.</span>
            <button type="button" style={{ ...st.secondaire, minHeight: 40, padding: '6px 14px' }} onClick={reprendreBrouillon}>
              Reprendre le brouillon du <span data-no-translate>{momentFr(brouillon.ts)}</span>
            </button>
            <button type="button" style={{ ...st.secondaire, minHeight: 40, padding: '6px 14px' }} onClick={ignorerBrouillon}>L&apos;ignorer</button>
          </div>
        )}

        <div
          className={`dv-grille${deuxColonnes ? ' dv-grille--deux' : ''}`}
          style={deuxColonnes ? { gridTemplateColumns: `minmax(0, 1fr) ${largeurRecap}px`, gap: GOUTTIERE } : undefined}
        >
          <fieldset className="dv-principal" disabled={enCours}>
            <Section
              id="client" titre="Client et événement" ouverte={ouvertes.client} onBascule={() => basculer('client')}
              resume={<><span data-no-translate>{formVu.clientNom || ''}</span>{formVu.clientNom ? ', ' : 'Client à saisir, '}{objetDocument({ ...formVu, nbPax: pax || formVu.nbPax })}</>}
            >
              <div className="dv-champs">
                <Champ label="Nom ou société">
                  <input style={champ} value={formVu.clientNom || ''} disabled={fige} data-champ="clientNom" onChange={(e) => set('clientNom', e.target.value)} />
                </Champ>
                <Champ label="Personne de contact">
                  <input style={champ} value={formVu.clientContact || ''} disabled={fige} onChange={(e) => set('clientContact', e.target.value)} />
                </Champ>
                <Champ label="E-mail">
                  <input style={champ} type="email" value={formVu.clientEmail || ''} disabled={fige} onChange={(e) => set('clientEmail', e.target.value)} />
                </Champ>
                <Champ label="Téléphone">
                  <input style={champ} type="tel" value={formVu.clientTelephone || ''} disabled={fige} onChange={(e) => set('clientTelephone', e.target.value)} />
                </Champ>
                <Champ label="Adresse (rue et numéro, puis NPA et localité), reprise sur la facture et sa QR-facture" style={{ gridColumn: '1 / -1' }}>
                  <textarea style={zone} rows={2} value={formVu.clientAdresse || ''} disabled={fige} onChange={(e) => set('clientAdresse', e.target.value)} />
                </Champ>
                <Champ label="Type">
                  <select style={champ} value={formVu.typeGroupe || ''} disabled={fige} onChange={(e) => set('typeGroupe', e.target.value)}>
                    {TYPES_GROUPE.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </select>
                </Champ>
                <Champ label="Menu">
                  <select data-no-translate style={champ} value={formVu.menuNumero || ''} disabled={fige} onChange={(e) => set('menuNumero', e.target.value ? Number(e.target.value) : null)}>
                    <option value="">À définir</option>
                    {numeros.map((n) => {
                      const m = ctx.menuDe(formVu.typeGroupe, n);
                      return <option key={n} value={n}>{`n°${n}${m?.nom ? `, ${m.nom}` : ''}${m?.prixPax != null ? `, ${chf(m.prixPax)} par personne` : ''}`}</option>;
                    })}
                  </select>
                </Champ>
                <Champ label="Date">
                  <input style={champ} type="date" value={formVu.dateEvenement || ''} disabled={fige} onChange={(e) => set('dateEvenement', e.target.value)} />
                </Champ>
                <Champ label="Heure">
                  <input style={champ} type="time" value={formVu.heure || ''} disabled={fige} onChange={(e) => set('heure', e.target.value)} />
                </Champ>
                <Champ label="Objet du devis" style={{ gridColumn: '1 / -1' }}>
                  <input style={champ} value={formVu.titre || ''} disabled={fige} placeholder={objetDocument({ ...formVu, titre: '', nbPax: pax || formVu.nbPax })} onChange={(e) => set('titre', e.target.value)} />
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
                      style={{ ...sf.nombre, minHeight: 44 }} inputMode="numeric" value={convives[c.id] ?? ''} disabled={fige}
                      aria-label={c.label} onChange={(e) => geste((x) => G.majConvives(x, { [c.id]: e.target.value }))}
                    />
                  </Champ>
                ))}
              </div>
              <p style={{ ...sf.remarque, margin: 0 }}>Les quantités liées suivent ces nombres. Le devis compte adultes et enfants comme nombre de personnes.</p>
            </Section>

            <Section
              id="devis" titre="Le devis" ouverte={ouvertes.devis} onBascule={() => basculer('devis')}
              resume={<><span data-no-translate>{nbLignes}</span> {pluriel(nbLignes, 'lignes')} en <span data-no-translate>{nbBlocs}</span> {pluriel(nbBlocs, 'blocs')}</>}
            >
              {/* Remonté au gel : un devis accepté dans l'écran ouvert gardait ses
                  blocs sans boîte sous Chromium (requêtes de conteneur), alors
                  qu'il s'affichait à l'ouverture. Un conteneur neuf règle cela. */}
              {!fige && modelesProposes.length > 0 && C.devisVide(contenu) && (
                <div className="dv-depart-modeles" data-depart-modeles="">
                  <span className="dv-depart-modeles-titre">Partir d&apos;un modèle</span>
                  <p className="dv-depart-modeles-aide">Le modèle remplit le devis : blocs, lignes et prix, à ajuster ensuite.</p>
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
                key={fige ? 'fige' : 'edition'}
                contenu={contenuVu} calcul={calcul} codes={codes} contexteTaux={contexteTaux} lectureSeule={fige}
                assujetti={reglages.assujettiTva !== false} nes={nes.current} onGeste={geste}
                onAjouterLigne={ajouterLigne} categories={catalogue.categories}
                onDupliquerLigne={dupliquerLigne} onDupliquerBloc={dupliquerBloc} sources={sources}
                barreAjout={(
                  <AjoutDevis
                    prestations={catalogue.prestations} categories={catalogue.categories} modeles={catalogue.modeles}
                    menus={ctx.menus} typeGroupe={form.typeGroupe} statutCatalogue={catalogue.statut}
                    onRelireCatalogue={catalogue.relire} onPrestation={ajouterPrestation} onMenu={ajouterMenu}
                    onModele={appliquerModele} onLibre={ajouterLibre} onAjouterBloc={ajouterBloc}
                    etroit={largeur > 0 && largeur < LARGEUR_CHAMP_COMPLET}
                  />
                )}
              />
            </Section>

            <Section
              id="conditions" titre="Conditions et notes" ouverte={ouvertes.conditions} onBascule={() => basculer('conditions')}
              resume={formVu.valideJusqu ? <>Valable jusqu&apos;au <span data-no-translate>{dateFr(formVu.valideJusqu)}</span></> : null}
            >
              <div className="dv-champs">
                <Champ label="Date du devis">
                  <input style={champ} type="date" value={formVu.dateDevis || ''} disabled={fige} onChange={(e) => set('dateDevis', e.target.value)} />
                </Champ>
                <Champ label="Valable jusqu'au">
                  <input style={champ} type="date" value={formVu.valideJusqu || ''} disabled={fige} onChange={(e) => set('valideJusqu', e.target.value)} />
                </Champ>
                <Champ label="Conditions (acompte, annulation, nombre définitif de personnes)" style={{ gridColumn: '1 / -1' }}>
                  <textarea
                    style={zone} rows={3} value={formVu.conditions || ''} disabled={fige}
                    placeholder={reglages.conditions || 'Conditions générales de Réglages, Groupes : devis et factures'}
                    onChange={(e) => set('conditions', e.target.value)}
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
                      <button key={f.id} type="button" style={{ ...sf.boutonLigne, borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--rule-soft)' }} onClick={() => onOuvrirFacture(f)}>
                        <span style={{ flex: '1 1 auto', minWidth: 0 }}>
                          <span style={{ display: 'block', fontSize: 'var(--t2)', fontWeight: 'var(--g2)' }}>
                            <span data-no-translate>{f.numero || ''}</span>{f.numero ? ', ' : ''}{f.libelle || 'Facture'}
                          </span>
                          {f.echeance && <span style={{ display: 'block', fontSize: 'var(--t1)', color: 'var(--text2)' }}>Échéance <span data-no-translate>{dateFr(f.echeance)}</span></span>}
                        </span>
                        <span style={{ ...sf.chiffre, fontSize: 'var(--t2)' }} data-no-translate>{chf(f.montant)}</span>
                        <Pastille ton={TON_FACTURE[e.etat]}>{ETATS_FACTURE[e.etat].label}</Pastille>
                      </button>
                    );
                  })}
                </div>
              </Section>
            )}
          </fieldset>

          {deuxColonnes && (
            <aside className="dv-cote" aria-label="Récapitulatif">
              <Panneau style={{ padding: '18px 18px 20px' }}>{recap}</Panneau>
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

      {accepter && <AccepterDevis devis={enBase} ctx={ctx} dejaAccepte={fige} onClose={() => setAccepter(false)} />}
      {modeleForm && (
        <Fenetre
          id="devis-modele"
          titre="Enregistrer comme modèle"
          sousTitre="Les blocs, les lignes et les prix sont gardés ; ni le client, ni les dates, ni les notes."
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
          titre="Fermer sans enregistrer ?"
          onClose={() => { setConfirmer(false); setRetour((n) => n + 1); }}
          pied={(
            <>
              <button type="button" style={st.secondaire} onClick={() => { setConfirmer(false); setRetour((n) => n + 1); }}>Continuer</button>
              <button type="button" style={st.primaire} onClick={() => { setConfirmer(false); onFermer(); }}>Fermer sans enregistrer</button>
            </>
          )}
        >
          <p style={{ margin: 0, fontSize: 'var(--t2)', lineHeight: 1.5, color: 'var(--text2)' }}>
            Vos changements restent dans le brouillon de cet appareil : le devis vous proposera de les reprendre.
          </p>
        </Fenetre>
      )}
    </EcranTache>
  );
}
