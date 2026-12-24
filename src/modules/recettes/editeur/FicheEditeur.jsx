import React from 'react';
import { Link2, MoreHorizontal, Unlink2, X } from 'lucide-react';
import EcranTache from '../../../components/parcours/EcranTache.jsx';
import DebouncedField from '../../../components/ui/DebouncedField.jsx';
import { BoutonActions, Fenetre, st as fst } from '../../../components/ui/Fenetres.jsx';
import { Btn, Compte, Etat, GroupeListe, Rangee } from '../../../components/ui/index.jsx';
import { ListeAncree } from '../../../components/ui/ListeAncree.jsx';
import { getBrowserWindow, notifyLegacy } from '../../../legacy/legacyApi.js';
import { dbService } from '../../../services/dbService.js';
import { quandRetoursArrives } from '../../../services/historyNav.js';
import { propositionsUtiles } from '../../../services/recipeProductMatching.js';
import { applyProductToIngredient } from '../../../services/prixResolution.js';
import { estSurCarteActive, publierSurCarteActive } from '../../../services/carteActive.js';
import { useIsMobile } from '../../../hooks/useIsMobile.js';
import ChoixAllergenes from '../../../components/fiches/ChoixAllergenes.jsx';
import { ajouterAllergenes, partitionAllergenes, normalizeAllergenes, labelAllergene } from '../../../utils/allergenes.js';
import { normalizeSearch } from '../../../utils/searchText.js';
import { messageErreur } from '../../../utils/messageErreur.js';
import {
  effacerBrouillon, ecrireBrouillon, empreinteRecette, fusionnerChampsExternes, lireBrouillon,
  peutSupprimerRecette,
} from '../../../utils/brouillonRecette.js';
import PhotoUploader from '../../consultant-tools/PhotoUploader.jsx';
import ListeTriable from '../../caisse/ListeTriable.jsx';
import { LigneInterrupteur } from '../../roles/Interrupteur.jsx';
import { ALLERGENES_OPTIONS, CATEGORIES_REC, UNITES_REC } from '../../consultant-tools/ConsultantTools.constants.js';
import {
  changerUniteLigne, delierLigne, finirNom, lierParNom, poserProduit, renommerLigne, signalerDoute,
} from './lignesLogic.js';
import CataloguePicker from './CataloguePicker.jsx';
import ColleListe from './ColleListe.jsx';
import PlatPicker from './PlatPicker.jsx';
import './ficheEditeur.css';

// ─────────────────────────────────────────────────────────────────────────────
// Éditeur d'une fiche (recette), dans Cartes & Recettes. Venu des Outils
// consultant le 27.10.2026 sans le chiffrage : aucun prix ni coût ici, ils se
// tiennent dans l'onglet Chiffrage des Outils consultant.
//
// Ordre : nom, ingrédients, étapes (ce qu'on change le plus), puis les
// paramètres, les allergènes, le dressage et les notes. Entrée dans le nom
// d'une ligne passe à sa quantité, dans la quantité à la ligne suivante
// (créée au besoin).
//
// Sauvegarde automatique reprise telle quelle : état local immédiat, brouillon
// local anti-crash, écriture différée de 600 ms, reprise au retour du réseau,
// avertissement si la fiche change ailleurs pendant une saisie (la saisie
// locale garde la main, sauf sur les champs tenus ailleurs : prix, masquage,
// congélation, durées de vie, cf. fusionnerChampsExternes).
//
// Produit du catalogue choisi sur une ligne : il remplit le lien, le prix de
// repli (non affiché, lu par le Chiffrage) et ajoute ses allergènes à la fiche.
// Un produit du même nom se lie seul quand on quitte le champ, jamais pendant la
// frappe. Délier la ligne ou retaper son nom remet le prix de repli d'avant
// le choix ; l'unité reste (visible) et les allergènes ajoutés restent : un
// allergène ne se retire que d'un geste explicite.
//
// IA (allergènes, analyse HACCP, suggestions) : consultant seul.
// ─────────────────────────────────────────────────────────────────────────────

const DELAI_SAUVEGARDE = 600;

// Une écriture part quand la précédente de la même fiche a répondu, même si
// l'éditeur s'est fermé puis rouvert entre les deux : la dernière saisie gagne.
const ecritures = new Map(); // id de la fiche -> dernière écriture demandée

const N = ({ children }) => <span data-no-translate="">{children}</span>;

// Hauteur d'un texte qui grandit avec lui (field-sizing), estimée pour les
// navigateurs qui ne savent pas encore le faire.
const rangsPour = (texte, parLigne, mini) => Math.max(mini, Math.ceil(String(texte || '').length / parLigne));

// Le champ du nom est un texte qui grandit : ni saut de ligne ni espaces de trop.
const nomPropre = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

// « validée » se lit « Validée » : le statut est écrit tel quel en base.
const enMajuscule = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);

export default function FicheEditeur({
  recette, user, etablissement, plats = [], cartes = [], reloadCartes,
  nomEnMain = false, onChange, onEcriture, onFermer, onSupprimee, onRecharger,
}) {
  const legacySB = dbService.getBridge();
  const etabId = etablissement?.id || 'etab-1';
  const isConsultant = user?.role === 'consultant';
  const isMobile = useIsMobile();

  const [fiche, setFiche] = React.useState(recette || null);
  const ficheRef = React.useRef(fiche);
  const [saveStatus, setSaveStatus] = React.useState('idle'); // idle | saving | saved | error
  const [saveError, setSaveError] = React.useState('');
  const timerRef = React.useRef(null);
  const onChangeRef = React.useRef(onChange);
  onChangeRef.current = onChange;
  const dirtyRef = React.useRef(false);
  const dernierEnregistreRef = React.useRef(empreinteRecette(recette));
  const avertiRef = React.useRef('');
  // Une étape n'est qu'un texte : un identifiant par rang, gardé ici, pour que
  // la ligne garde son champ quand on la déplace.
  const clesEtapes = React.useRef([]);
  const suivanteCle = React.useRef(0);
  // Brouillon égal à la fiche de la liste : la liste garde la saisie d'ici, la
  // base ne l'a jamais confirmée. L'écriture repart à l'ouverture.
  const aRelancerRef = React.useRef(false);
  // Brouillon local plus récent que la base, trouvé à l'ouverture.
  const [brouillon, setBrouillon] = React.useState(() => {
    const d = recette ? lireBrouillon(recette.id) : null;
    if (!d?.recipe) return null;
    if (empreinteRecette(d.recipe) === empreinteRecette(recette)) { aRelancerRef.current = true; return null; }
    return d;
  });

  // ─── Sauvegarde ───────────────────────────────────────────────────────────
  const envoyer = React.useCallback(async () => {
    const courante = ficheRef.current;
    if (!legacySB || !courante || !dirtyRef.current) return;
    setSaveStatus('saving');
    const empreinte = empreinteRecette(courante);
    try {
      await legacySB.db.upsertRecette(courante);
      // Une frappe plus récente garde son brouillon : sa propre écriture suit.
      if (empreinteRecette(ficheRef.current) === empreinte) { dirtyRef.current = false; effacerBrouillon(courante.id); }
      dernierEnregistreRef.current = empreinte;
      setSaveStatus('saved');
      setSaveError('');
      setTimeout(() => setSaveStatus(s => (s === 'saved' ? 'idle' : s)), 2000);
    } catch (err) {
      console.error('[FicheEditeur upsertRecette]', err);
      setSaveStatus('error');
      setSaveError(messageErreur(err, 'recettes', 'Nous n’avons pas pu synchroniser vos données.'));
      // Le brouillon local reste : nouvel essai au retour du réseau.
    }
  }, [legacySB]);
  const enregistrer = React.useCallback(() => {
    // La liste a pu relire l'ancienne version pendant la saisie : elle garde la bonne.
    if (dirtyRef.current && ficheRef.current) onChangeRef.current?.(ficheRef.current);
    const id = ficheRef.current?.id;
    onEcriture?.(true);
    const suite = (ecritures.get(id) || Promise.resolve()).then(envoyer).finally(() => {
      if (ecritures.get(id) === suite) ecritures.delete(id);
      onEcriture?.(false);
    });
    ecritures.set(id, suite);
  }, [envoyer, onEcriture]);

  React.useEffect(() => {
    if (!aRelancerRef.current) return;
    aRelancerRef.current = false;
    dirtyRef.current = true;
    enregistrer();
  }, [enregistrer]);

  const maj = (patch) => {
    const actuelle = ficheRef.current;
    if (!actuelle) return;
    const next = { ...actuelle, ...patch, modifie: new Date().toISOString().slice(0, 10), modifiePar: user?.id || actuelle.modifiePar || null };
    ficheRef.current = next;
    setFiche(next);
    onChange?.(next);
    if (!legacySB) return;
    dirtyRef.current = true;
    ecrireBrouillon(next.id, next);
    setSaveStatus('saving');
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => { timerRef.current = null; enregistrer(); }, DELAI_SAUVEGARDE);
  };

  // Nom en cours de frappe à la fermeture (retour par un geste, le champ encore
  // actif) ou quand l'app passe derrière une autre : traité comme si on avait
  // quitté le champ, avant la dernière écriture.
  // { id, nom, produitId } à l'entrée dans le champ, puis `brut` (la frappe, avant
  // le délai du champ) et `retape` (le nom a bougé).
  const saisieNomRef = React.useRef(null);
  const finirSaisieNomRef = React.useRef(() => {});
  React.useEffect(() => {
    const finir = () => { if (document.visibilityState === 'hidden') finirSaisieNomRef.current(); };
    document.addEventListener('visibilitychange', finir);
    return () => { document.removeEventListener('visibilitychange', finir); finirSaisieNomRef.current(); };
  }, []);

  // Écriture en attente partie tout de suite à la fermeture de l'éditeur.
  React.useEffect(() => () => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; enregistrer(); }
  }, [enregistrer]);

  React.useEffect(() => {
    const w = getBrowserWindow();
    if (!w || !legacySB) return undefined;
    const enLigne = () => { if (dirtyRef.current) enregistrer(); };
    w.addEventListener('online', enLigne);
    return () => w.removeEventListener('online', enLigne);
  }, [legacySB, enregistrer]);

  // La fiche de la liste du module change (relecture realtime, Chiffrage,
  // autre appareil) : adoptée si rien n'est en cours, sinon la saisie locale
  // garde la main et seuls les champs tenus ailleurs suivent.
  React.useEffect(() => {
    const locale = ficheRef.current;
    if (!recette || !locale || recette.id !== locale.id) return;
    const serveur = empreinteRecette(recette);
    if (serveur === empreinteRecette(locale) && recette === locale) return;
    if (!dirtyRef.current) {
      ficheRef.current = recette;
      setFiche(recette);
      return;
    }
    const fusion = fusionnerChampsExternes(locale, recette);
    ficheRef.current = fusion;
    setFiche(fusion);
    if (serveur !== dernierEnregistreRef.current && serveur !== empreinteRecette(locale) && avertiRef.current !== serveur) {
      avertiRef.current = serveur;
      notifyLegacy('Fiche modifiée depuis un autre appareil. Vos modifications en cours sont conservées.', 'warning');
    }
  }, [recette]);

  // ─── Catalogue (liaison des lignes, suggestions) ──────────────────────────
  const [catalogue, setCatalogue] = React.useState([]);
  React.useEffect(() => {
    if (!legacySB) return undefined;
    let monte = true;
    const lire = () => legacySB.db.listProduits(etabId).then(ps => { if (monte) setCatalogue(Array.isArray(ps) ? ps : []); }).catch(() => {});
    lire();
    const fin = legacySB.realtime.subscribeReload('produits', lire);
    return () => { monte = false; fin && fin(); };
  }, [legacySB, etabId]);

  // Lignes nommées avant que le catalogue soit lu : rapprochées à son arrivée.
  const sansCatalogueRef = React.useRef(new Set());
  const rattraperRef = React.useRef(() => {});
  React.useEffect(() => { if (catalogue.length) rattraperRef.current(); }, [catalogue]);

  // Prix de repli d'une ligne avant qu'un produit lui soit choisi : rendu si
  // le choix est abandonné dans la même séance d'édition (lignesLogic).
  const prixAvantLienRef = React.useRef(new Map());
  const [ligneFocus, setLigneFocus] = React.useState(null);
  const [champsNeufs, setChampsNeufs] = React.useState({}); // ligne -> nombre de champs de nom recréés
  const [aFocaliser, setAFocaliser] = React.useState(null); // { id, champ: 'nom' | 'qte' }
  const [picker, setPicker] = React.useState(null); // null | 'multi' | id de ligne
  const [rechercheCatalogue, setRechercheCatalogue] = React.useState('');
  const [coller, setColler] = React.useState(false);
  const [rattacher, setRattacher] = React.useState(false);
  const [supprimer, setSupprimer] = React.useState(false);
  const [occupe, setOccupe] = React.useState(false);
  const [iaAllergenes, setIaAllergenes] = React.useState(false);
  const [iaHaccp, setIaHaccp] = React.useState(false);
  const [haccp, setHaccp] = React.useState(null);
  const [iaSuggestions, setIaSuggestions] = React.useState(false);
  const [suggestions, setSuggestions] = React.useState(null);

  React.useEffect(() => {
    if (!aFocaliser) return;
    const el = document.querySelector(`[data-ing-${aFocaliser.champ}="${aFocaliser.id}"]`);
    if (el) { el.focus(); if (typeof el.select === 'function') el.select(); }
    setAFocaliser(null);
  }, [aFocaliser, fiche?.ingredients?.length]);

  React.useEffect(() => {
    if (!nomEnMain) return;
    const el = document.querySelector('[data-fiche-nom]');
    if (el) { el.focus(); el.select(); }
  }, [nomEnMain]);

  if (!fiche) {
    return (
      <EcranTache titre="Nous n’avons pas retrouvé cette fiche." etat={<>supprimée ou déplacée</>} onRetour={onFermer} />
    );
  }

  const ingredients = fiche.ingredients || [];
  const etapes = fiche.etapes || [];
  // Les gestes lisent la fiche courante, pas celle du dernier rendu : toucher
  // un bouton fait d'abord partir le champ qu'on quitte (blur), et sa valeur
  // doit être dans la liste que le bouton complète.
  const lignesCourantes = () => ficheRef.current.ingredients || [];
  const etapesCourantes = () => ficheRef.current.etapes || [];
  const nouvelId = (k = 0) => 'i' + Date.now() + '_' + k + Math.floor(Math.random() * 1000);

  // ─── Lignes ───────────────────────────────────────────────────────────────
  const fusionAllergenes = (ids) => {
    const actuels = ficheRef.current.allergenesIds || [];
    const fusion = ajouterAllergenes(actuels, ids);
    return fusion.length > actuels.length ? { allergenesIds: fusion } : {};
  };

  const ajouterLigne = () => {
    const ligne = { id: nouvelId(), nom: '', quantite: 0, unite: 'g', prixUnit: 0, categorie: 'Autres' };
    maj({ ingredients: [...lignesCourantes(), ligne] });
    setAFocaliser({ id: ligne.id, champ: 'nom' });
  };

  const poserLigne = (idx, ligne, allergenes) => {
    const lignes = [...lignesCourantes()];
    lignes[idx] = ligne;
    maj({ ingredients: lignes, ...fusionAllergenes(allergenes) });
  };

  const majLigne = (idx, patch) => poserLigne(idx, { ...lignesCourantes()[idx], ...patch });

  const retirerLigne = (idx) => {
    const lignes = (ficheRef.current.ingredients || []).filter((_, i) => i !== idx);
    maj({ ingredients: lignes });
  };

  const lierProduit = (idx, produit) => {
    const avant = lignesCourantes()[idx];
    if (!avant) return;
    poserLigne(idx, poserProduit(avant, produit, prixAvantLienRef.current, catalogue), produit.allergenes);
    // Le champ du nom repart à neuf : une frappe encore en attente déferait ce choix.
    saisieNomRef.current = null;
    setChampsNeufs(n => ({ ...n, [avant.id]: (n[avant.id] || 0) + 1 }));
    setLigneFocus(null);
  };

  const delier = (idx) => {
    saisieNomRef.current = null;
    const ligne = lignesCourantes()[idx];
    if (ligne) poserLigne(idx, delierLigne(ligne, prixAvantLienRef.current, catalogue));
  };

  // Produits proposés pour une ligne au nom incertain, faute de frappe comprise.
  const propositionsDe = (ligne) => propositionsUtiles(ligne.nom, catalogue, ligne.matchSuggestions, ligne.unite).map(s => s.product);

  // Nom enregistré pendant la frappe : l'ancien lien tombe, un nom voisin se
  // propose. Le lien attend la sortie du champ : « Beurre » s'écrit en route vers
  // « Beurre de cacahuète », et ses allergènes resteraient sur la fiche.
  const validerNom = (idx, nom) => {
    const avant = lignesCourantes()[idx];
    if (!avant || avant.nom === nom) return;
    if (saisieNomRef.current?.id === avant.id) saisieNomRef.current.retape = true;
    poserLigne(idx, renommerLigne(avant, nom, prixAvantLienRef.current, catalogue));
  };

  const quitterNom = () => {
    const entree = saisieNomRef.current;
    saisieNomRef.current = null;
    if (!entree) return;
    setLigneFocus(cur => (cur === entree.id ? null : cur));
    const idx = lignesCourantes().findIndex(l => l.id === entree.id);
    const ligne = lignesCourantes()[idx];
    if (ligne && !catalogue.length && (entree.retape || ligne.nom !== entree.nom)) sansCatalogueRef.current.add(ligne.id);
    const lie = finirNom(ligne, entree, prixAvantLienRef.current, catalogue);
    if (lie) { poserLigne(idx, lie.ligne, lie.produit.allergenes); return; }
    // Nom validé avant l'arrivée du catalogue : le signal « à vérifier » manque.
    if (!ligne || ligne.produitId || !entree.retape) return;
    const signalee = signalerDoute(ligne, catalogue);
    if (!!signalee.needsReview !== !!ligne.needsReview) poserLigne(idx, signalee);
  };
  finirSaisieNomRef.current = () => {
    const { id, brut } = saisieNomRef.current || {};
    const idx = lignesCourantes().findIndex(l => l.id === id);
    if (idx === -1) return;
    if (brut !== undefined) validerNom(idx, nomPropre(brut));
    quitterNom();
    // Le champ peut rester actif (app revenue devant) : la saisie continue de là.
    saisieNomRef.current = { ...lignesCourantes()[idx] };
  };

  const changerUnite = (idx, unite) => {
    const ligne = lignesCourantes()[idx];
    if (ligne) poserLigne(idx, changerUniteLigne(ligne, unite, prixAvantLienRef.current, catalogue));
  };

  const ajouterProduits = (produits) => {
    const lignes = [...lignesCourantes()];
    const allergenes = [];
    produits.forEach((p, k) => {
      lignes.push(applyProductToIngredient({ id: nouvelId(k), nom: p.nom, quantite: 0, unite: p.uniteRef || 'g', prixUnit: 0, categorie: 'Autres' }, p));
      (p.allergenes || []).forEach(a => allergenes.push(a));
    });
    maj({ ingredients: lignes, ...fusionAllergenes(allergenes) });
    setPicker(null);
  };

  // Lignes nommées ailleurs que dans leur champ : le même rapprochement que le nom.
  const rapprocher = (lignes) => {
    const allergenes = [];
    // Quantité en cours de frappe, pas encore validée : la ligne n'est pas neuve,
    // elle garde l'unité que la personne a sous les yeux.
    const enSaisie = document.activeElement?.getAttribute?.('data-ing-qte');
    const faites = lignes.map((ligne) => {
      if (!catalogue.length) sansCatalogueRef.current.add(ligne.id);
      const tenue = ligne.id === enSaisie;
      const lie = lierParNom(tenue ? { ...ligne, quantite: null } : ligne, prixAvantLienRef.current, catalogue);
      if (lie && tenue) lie.ligne.quantite = ligne.quantite;
      if (lie) allergenes.push(...(lie.produit.allergenes || []));
      return lie ? lie.ligne : signalerDoute(ligne, catalogue);
    });
    return { faites, allergenes };
  };
  const ajouterLignes = (neuves) => {
    const { faites, allergenes } = rapprocher(neuves);
    maj({ ingredients: [...lignesCourantes(), ...faites], ...fusionAllergenes(allergenes) });
  };
  rattraperRef.current = () => {
    const ids = sansCatalogueRef.current;
    if (!ids.size) return;
    sansCatalogueRef.current = new Set();
    // Le nom encore sous le curseur attend la sortie de son champ.
    const enCours = saisieNomRef.current;
    if (enCours && ids.delete(enCours.id)) enCours.retape = true;
    const { faites, allergenes } = rapprocher(lignesCourantes().filter(l => ids.has(l.id) && !l.produitId));
    if (!faites.length) return;
    const parId = new Map(faites.map(l => [l.id, l]));
    maj({ ingredients: lignesCourantes().map(l => parId.get(l.id) || l), ...fusionAllergenes(allergenes) });
  };

  const ajouterListe = (lues) => {
    ajouterLignes(lues.map((l, k) => ({ id: nouvelId(k), nom: l.nom, quantite: l.quantite, unite: l.unite, prixUnit: 0, categorie: 'Autres' })));
    setColler(false);
    notifyLegacy(`${lues.length} ingrédient${lues.length > 1 ? 's' : ''} ajouté${lues.length > 1 ? 's' : ''}.`, 'success');
  };

  const entreeNom = (e, ligne) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    setAFocaliser({ id: ligne.id, champ: 'qte' });
  };
  const entreeQte = (e, idx) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const suivante = lignesCourantes()[idx + 1];
    if (suivante) setAFocaliser({ id: suivante.id, champ: 'nom' });
    else { e.target.blur(); ajouterLigne(); }
  };

  // ─── Étapes ───────────────────────────────────────────────────────────────
  const majEtape = (idx, v) => { const l = [...etapesCourantes()]; l[idx] = v; maj({ etapes: l }); };
  while (clesEtapes.current.length < etapes.length) clesEtapes.current.push(`etape-${suivanteCle.current++}`);
  if (clesEtapes.current.length > etapes.length) clesEtapes.current.length = etapes.length;
  const ordonnerEtapes = (cles) => {
    const avant = clesEtapes.current;
    const textes = etapesCourantes();
    clesEtapes.current = [...cles];
    maj({ etapes: cles.map(c => textes[avant.indexOf(c)]) });
  };
  const retirerEtape = (idx) => {
    clesEtapes.current.splice(idx, 1);
    maj({ etapes: etapesCourantes().filter((_, i) => i !== idx) });
  };

  // ─── Allergènes ───────────────────────────────────────────────────────────
  const basculerAllergene = (id) => {
    const a = ficheRef.current.allergenesIds || [];
    maj({ allergenesIds: a.includes(id) ? a.filter(x => x !== id) : [...a, id] });
  };
  const inconnus = partitionAllergenes(fiche.allergenesIds).inconnus;

  const detecterAllergenes = async () => {
    const noms = ingredients.map(i => i.nom).filter(Boolean);
    if (!noms.length) { notifyLegacy('Ajoutez des ingrédients avant la détection.', 'info'); return; }
    setIaAllergenes(true);
    try {
      const { detectAllergens } = await import('../../../services/aiService.js');
      const res = await detectAllergens(noms, fiche.nom);
      const valides = new Set(ALLERGENES_OPTIONS.map(a => a.id));
      const libelle = (id) => (ALLERGENES_OPTIONS.find(a => a.id === id) || {}).label || id;
      const trouves = (res.allergenes || []).filter(id => valides.has(id));
      const douteux = (res.incertains || []).filter(id => valides.has(id));
      const actuels = ficheRef.current.allergenesIds || [];
      const ajoutes = trouves.filter(id => !actuels.includes(id));
      if (ajoutes.length) maj({ allergenesIds: [...new Set([...actuels, ...trouves])] });
      let msg = ajoutes.length ? `Allergènes ajoutés : ${ajoutes.map(libelle).join(', ')}.` : 'Nous n’avons détecté aucun nouvel allergène.';
      if (douteux.length) msg += ` À vérifier : ${douteux.map(libelle).join(', ')}.`;
      notifyLegacy(msg, ajoutes.length ? 'success' : 'info');
    } catch (err) {
      notifyLegacy(`Nous n’avons pas pu terminer la détection. ${messageErreur(err, 'recettes')}`, 'error');
    } finally {
      setIaAllergenes(false);
    }
  };

  const genererHaccp = async () => {
    if (!ingredients.length) { notifyLegacy('Ajoutez des ingrédients avant de générer l’analyse HACCP.', 'info'); return; }
    setIaHaccp(true);
    try {
      const { generateHaccp } = await import('../../../services/aiService.js');
      const res = await generateHaccp(ficheRef.current);
      if (!res.points.length && !res.conservation && !res.remarques) notifyLegacy('Nous n’avons pas pu produire l’analyse HACCP. Réessayez dans un instant.', 'info');
      else setHaccp(res);
    } catch (err) {
      notifyLegacy(`Nous n’avons pas pu préparer l’analyse HACCP. ${messageErreur(err, 'recettes')}`, 'error');
    } finally {
      setIaHaccp(false);
    }
  };

  const insererHaccp = () => {
    if (!haccp) return;
    const lignes = ['L’analyse HACCP est générée automatiquement. Un responsable doit la valider.'];
    (haccp.points || []).forEach(p => {
      lignes.push(`${p.etape || '-'} : ${p.danger || '-'} [${p.type || '-'}]${p.ccp ? ' (CCP)' : ''}`);
      if (p.mesure) lignes.push(`  Maîtrise : ${p.mesure}`);
      if (p.limiteCritique) lignes.push(`  Limite critique : ${p.limiteCritique}`);
      if (p.surveillance) lignes.push(`  Surveillance : ${p.surveillance}`);
    });
    if (haccp.conservation) lignes.push(`Conservation : ${haccp.conservation}`);
    if (haccp.remarques) lignes.push(`Remarques : ${haccp.remarques}`);
    const bloc = lignes.join('\n');
    const notes = ficheRef.current.notesConsultant || '';
    maj({ notesConsultant: notes ? `${notes}\n\n${bloc}` : bloc });
    notifyLegacy('Vous retrouverez l’analyse HACCP dans les notes du consultant.', 'success');
    setHaccp(null);
  };

  const suggerer = async () => {
    if (!String(fiche.nom || '').trim()) { notifyLegacy('Donnez d’abord un nom à la fiche.', 'info'); return; }
    setIaSuggestions(true);
    try {
      const { suggestRecipe } = await import('../../../services/aiService.js');
      const res = await suggestRecipe(ficheRef.current, catalogue.map(p => p.nom));
      if (!res.ingredients.length && !res.etapes.length) notifyLegacy('Votre fiche semble complète. Nous n’avons pas d’autre suggestion.', 'info');
      else setSuggestions(res);
    } catch (err) {
      notifyLegacy(`Nous n’avons pas pu vous proposer de suggestions. ${messageErreur(err, 'recettes')}`, 'error');
    } finally {
      setIaSuggestions(false);
    }
  };
  const ajouterIngredientsSuggeres = (liste) => {
    ajouterLignes(liste.map((ing, k) => ({ id: nouvelId(k), nom: ing.nom, quantite: ing.quantite || 0, unite: ing.unite || 'g', prixUnit: 0, categorie: 'Autres' })));
    setSuggestions(prev => (prev ? { ...prev, ingredients: prev.ingredients.filter(i => !liste.includes(i)) } : prev));
  };
  const ajouterEtapesSuggerees = (liste) => {
    maj({ etapes: [...(ficheRef.current.etapes || []), ...liste] });
    setSuggestions(prev => (prev ? { ...prev, etapes: prev.etapes.filter(e => !liste.includes(e)) } : prev));
  };

  // ─── Carte active, plats, suppression ─────────────────────────────────────
  const surCarte = estSurCarteActive(fiche, cartes, etabId);
  const basculerCarte = async (actif) => {
    try {
      const statut = await publierSurCarteActive(ficheRef.current, actif, cartes, etabId);
      maj({ statut });
      reloadCartes?.();
    } catch (err) {
      notifyLegacy(`Nous n’avons pas pu synchroniser votre carte. ${messageErreur(err, 'recettes')}`, 'error');
    }
  };

  const platsDeLaFiche = plats.filter(p => (p.recettes || []).some(pr => pr.recetteId === fiche.id));
  const appliquerPlats = async (platIds) => {
    if (!legacySB) return;
    const avant = new Set(platsDeLaFiche.map(p => p.id));
    const cible = new Set(platIds);
    const aLier = platIds.filter(id => !avant.has(id));
    const aDelier = [...avant].filter(id => !cible.has(id));
    setOccupe(true);
    let ko = 0;
    for (const id of aLier) { try { await legacySB.db.linkRecetteToPlat(id, fiche.id, 'composant', 0); } catch (e) { console.error('[linkRecetteToPlat]', e); ko += 1; } }
    for (const id of aDelier) { try { await legacySB.db.unlinkRecetteFromPlat(id, fiche.id); } catch (e) { console.error('[unlinkRecetteFromPlat]', e); ko += 1; } }
    setOccupe(false);
    setRattacher(false);
    onRecharger?.();
    const parts = [];
    if (aLier.length) parts.push(`${aLier.length} plat${aLier.length > 1 ? 's' : ''} rattaché${aLier.length > 1 ? 's' : ''}`);
    if (aDelier.length) parts.push(`${aDelier.length} lien${aDelier.length > 1 ? 's' : ''} retiré${aDelier.length > 1 ? 's' : ''}`);
    if (ko) parts.push(`${ko} en erreur`);
    if (parts.length) notifyLegacy(parts.join(', '), ko ? 'warning' : 'success');
  };

  const confirmerSuppression = async () => {
    setOccupe(true);
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    try {
      await ecritures.get(fiche.id); // une écriture en route recréerait la fiche
      if (legacySB) await legacySB.db.deleteRecette(fiche.id);
      effacerBrouillon(fiche.id);
      dirtyRef.current = false;
      notifyLegacy(`« ${fiche.nom} » supprimée.`, 'success');
      // La fenêtre se referme d'abord ; l'éditeur ne part qu'une fois son
      // retour arrivé (deux calques refermés d'un coup laisseraient une
      // entrée d'historique orpheline).
      setSupprimer(false);
      const id = fiche.id;
      setTimeout(() => quandRetoursArrives(() => onSupprimee?.(id)), 0);
    } catch (err) {
      setOccupe(false);
      notifyLegacy(`Nous n’avons pas pu terminer la suppression. ${messageErreur(err, 'recettes')}`, 'error');
    }
  };

  const archivee = fiche.statut === 'archivée';
  const ligneChoisie = ingredients.find(i => i.id === picker) || null;
  const ouvrirCatalogue = (ing) => { setRechercheCatalogue(ing.nom || ''); setPicker(ing.id); };
  // Ce que dit le sous-titre de l'écran : ce qui se passe, sinon où en est la fiche.
  const etat = iaHaccp ? 'Analyse HACCP en cours…'
    : iaSuggestions ? 'Recherche de suggestions…'
      : saveStatus === 'saving' ? 'Enregistrement…'
        : saveStatus === 'error' ? <span style={{ color: 'var(--danger-text)' }}>{saveError || 'Vos modifications n’ont pas été enregistrées.'}</span>
          : saveStatus === 'saved' ? 'Enregistré'
            : archivee ? 'Fiche archivée' : 'Enregistrée au fil de la saisie';

  return (
    <>
      <EcranTache
        titre={nomEnMain ? 'Nouvelle recette' : 'Modifier la recette'}
        etat={etat}
        onRetour={onFermer}
        actions={(
          <>
            <BoutonActions
              id="fiche-actions"
              label="Actions"
              style={fst.secondaire}
              titre="Actions sur la fiche"
              sousTitre={fiche.nom}
              sections={[
                { items: [
                  { titre: platsDeLaFiche.length ? `Rattacher à un plat (déjà dans ${platsDeLaFiche.length})` : 'Rattacher à un plat', detail: 'La fiche entre dans la composition d’un plat.', onClick: () => setRattacher(true) },
                  archivee
                    ? { titre: 'Désarchiver', detail: 'La fiche repasse en brouillon.', onClick: () => maj({ statut: 'brouillon' }) }
                    : { titre: 'Archiver', detail: 'Sort la fiche de la bibliothèque et des plats, sans la supprimer.', onClick: () => maj({ statut: 'archivée' }) },
                ] },
                isConsultant && { titre: 'Aide à la rédaction', items: [
                  !iaHaccp && { titre: 'Analyse HACCP', detail: 'Points de contrôle proposés, à valider par un responsable.', onClick: genererHaccp },
                  !iaSuggestions && { titre: 'Suggestions', detail: 'Points à compléter sur la fiche', onClick: suggerer },
                ] },
                peutSupprimerRecette(fiche, user) && { items: [
                  { titre: 'Supprimer la recette', danger: true, onClick: () => setSupprimer(true) },
                ] },
              ].filter(Boolean)}
            />
          </>
        )}
      />

      {brouillon && (
        <div className="bandeau-alerte no-print" role="alert">
          <span>Modifications non enregistrées sur cet appareil.</span>
          <span style={{ display: 'flex', gap: 20 }}>
            <Btn onClick={() => { effacerBrouillon(fiche.id); setBrouillon(null); }}>Les oublier</Btn>
            <Btn onClick={() => { maj({ ...brouillon.recipe, id: fiche.id, masquee: fiche.masquee }); setBrouillon(null); }}>Les reprendre</Btn>
          </span>
        </div>
      )}
      {fiche.masquee === true && (
        <div className="bandeau-alerte no-print">
          <span>Recette masquée dans Cartes & Recettes. Elle sert toujours à la mise en place, aux commandes, aux étiquettes et aux allergènes.</span>
        </div>
      )}

      <div className="fed">
        <section className="fed-tete">
          <DebouncedField
            data-fiche-nom=""
            as="textarea"
            rows={rangsPour(fiche.nom, isMobile ? 26 : 60, 1)}
            className="fed-champ fed-nom"
            value={fiche.nom || ''}
            onCommit={v => { const nom = v.replace(/\s+/g, ' '); if (nom !== ficheRef.current.nom) maj({ nom }); }}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } }}
            enterKeyHint="done"
            placeholder="Nom de la recette"
            aria-label="Nom de la recette"
          />
          <PhotoUploader
            photoUrl={fiche.photoUrl}
            size={72}
            onUpload={async (file) => {
              try {
                const { url } = await legacySB.db.uploadRecettePhoto({ etabId, type: 'recette', id: fiche.id, file });
                maj({ photoUrl: url });
              } catch (err) { notifyLegacy(`Nous n’avons pas pu envoyer votre fichier. ${messageErreur(err, 'recettes')}`, 'error'); }
            }}
            onRemove={() => maj({ photoUrl: null })}
          />
        </section>

        <div className="fed-corps">
          <section className="fed-ings">
            <h2 className="groupe-titre" style={{ paddingBlock: '10px 8px' }}><Compte titre="Ingrédients" n={ingredients.length} /></h2>
            {ingredients.map((ing, idx) => {
              const lie = !!ing.produitId;
              const montrerSugg = ligneFocus === ing.id && (ing.nom || '').length >= 3 && catalogue.length > 0 && !lie;
              const sugg = montrerSugg
                ? [...new Set([...(ing.needsReview ? propositionsDe(ing) : []), ...catalogue.filter(p => normalizeSearch(p.nom).includes(normalizeSearch(ing.nom)))])].slice(0, 5)
                : [];
              return (
                <div key={ing.id} className="fed-ing" data-menu={isMobile ? '' : undefined}>
                  <span className="fed-ing-nom">
                    <DebouncedField
                      key={`${ing.id}:${champsNeufs[ing.id] || 0}`}
                      data-ing-nom={ing.id}
                      as="textarea"
                      rows={rangsPour(ing.nom, isMobile ? 18 : 34, 1)}
                      className="fed-champ"
                      value={ing.nom || ''}
                      onCommit={v => validerNom(idx, nomPropre(v))}
                      onKeyDown={e => entreeNom(e, ing)}
                      onFocus={() => { saisieNomRef.current = { ...lignesCourantes()[idx] }; setLigneFocus(ing.id); }}
                      onInput={e => { if (saisieNomRef.current) saisieNomRef.current.brut = e.target.value; }}
                      onBlur={quitterNom}
                      enterKeyHint="next"
                      autoComplete="off"
                      placeholder="Ingrédient"
                      aria-label="Nom de l’ingrédient"
                    />
                    {!lie && ing.needsReview && <Etat ton="warning">produit à confirmer</Etat>}
                    {sugg.length > 0 && (
                      <ListeAncree style={{ background: 'var(--surface)', borderRadius: 'var(--r)', boxShadow: 'var(--sh-lg)', overflow: 'hidden' }}>
                        {sugg.map(p => (
                          <div key={p.id} className="fed-suggestion" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44, padding: '6px 14px', color: 'var(--text)', fontSize: 'var(--t2)', cursor: 'pointer' }} onMouseDown={() => lierProduit(idx, p)}>
                            <span style={{ minWidth: 0 }}>{p.nom}</span>
                            {p.uniteRef && <span style={{ color: 'var(--text2)' }}><N>{p.uniteRef}</N></span>}
                          </div>
                        ))}
                      </ListeAncree>
                    )}
                  </span>
                  <DebouncedField
                    data-ing-qte={ing.id}
                    type="number" min="0" step="any" inputMode="decimal"
                    className="fed-champ fed-qte"
                    value={ing.quantite}
                    onCommit={v => { if (Number(v) !== Number(ing.quantite)) majLigne(idx, { quantite: Number(v) }); }}
                    onKeyDown={e => entreeQte(e, idx)}
                    onWheel={e => e.target.blur()}
                    enterKeyHint="next"
                    aria-label="Quantité"
                  />
                  <select className="fed-champ fed-unite" value={ing.unite} onChange={e => changerUnite(idx, e.target.value)} aria-label="Unité">
                    {[...new Set([...UNITES_REC, ing.unite].filter(Boolean))].map(u => <option key={u} value={u}>{u}</option>)}
                  </select>
                  {isMobile ? (
                    <BoutonActions
                      id={`ingredient-${ing.id}`}
                      className="picto"
                      label={<MoreHorizontal size={20} strokeWidth={1.75} aria-hidden="true" />}
                      ariaLabel="Autres actions"
                      titre={ing.nom || 'Ingrédient'}
                      sections={[{ items: [
                        { titre: lie ? 'Changer de produit' : 'Relier au catalogue', detail: lie ? 'Relié à un produit du catalogue' : 'Prix et allergènes repris du produit', onClick: () => ouvrirCatalogue(ing) },
                        lie && { titre: 'Délier du catalogue', onClick: () => delier(idx) },
                        { titre: 'Retirer', danger: true, onClick: () => retirerLigne(idx) },
                      ].filter(Boolean) }]}
                    />
                  ) : (
                    <>
                      <button type="button" className="picto" data-catalogue="" data-lie={lie ? '' : undefined} title={lie ? 'Relié au catalogue' : 'Relier au catalogue'} aria-label={lie ? 'Relié au catalogue' : 'Relier au catalogue'} onClick={() => ouvrirCatalogue(ing)}>
                        {lie ? <Link2 size={18} strokeWidth={1.75} aria-hidden="true" /> : <Unlink2 size={18} strokeWidth={1.75} aria-hidden="true" />}
                      </button>
                      <button type="button" className="picto" title="Retirer" aria-label="Retirer l’ingrédient" onClick={() => retirerLigne(idx)}>
                        <X size={18} strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    </>
                  )}
                </div>
              );
            })}
            <div className="fed-gestes">
              <Btn onClick={ajouterLigne} ariaLabel="Ajouter un ingrédient">Ajouter</Btn>
              <Btn onClick={() => setColler(true)}>Coller une liste</Btn>
              {catalogue.length > 0 && <Btn onClick={() => { setRechercheCatalogue(''); setPicker('multi'); }}>Depuis le catalogue</Btn>}
            </div>
          </section>

          <section className="fed-etapes">
            <h2 className="groupe-titre" style={{ paddingBlock: '10px 8px' }}><Compte titre="Étapes" n={etapes.length} /></h2>
            {etapes.length > 0 && (
              <ListeTriable
                items={etapes.map((texte, rang) => ({ cle: clesEtapes.current[rang], texte, rang }))}
                cle={(x) => x.cle}
                desactive={etapes.length < 2}
                onOrdonner={ordonnerEtapes}
                rendu={({ texte, rang }) => (
                  <div className="fed-etape">
                    <span data-no-translate="">{rang + 1}</span>
                    <DebouncedField
                      as="textarea"
                      className="fed-champ"
                      rows={rangsPour(texte, isMobile ? 30 : 52, 1)}
                      value={texte || ''}
                      onCommit={v => { if (v !== texte) majEtape(rang, v); }}
                      placeholder="Décrivez l’étape…"
                      aria-label="Étape"
                    />
                    <button type="button" className="picto" title="Retirer" aria-label="Retirer l’étape" onClick={() => retirerEtape(rang)}>
                      <X size={18} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </div>
                )}
              />
            )}
            <div className="fed-gestes">
              <Btn onClick={() => maj({ etapes: [...etapesCourantes(), ''] })} ariaLabel="Ajouter une étape">Ajouter</Btn>
            </div>
          </section>
        </div>

        <section className="fed-bande" data-doux="">
          <div className="fed-bande-tete"><h2 className="groupe-titre">Allergènes</h2>
            {isConsultant && <Btn onClick={detecterAllergenes} disabled={iaAllergenes}>{iaAllergenes ? 'Analyse…' : 'Les détecter'}</Btn>}
          </div>
          <ChoixAllergenes choisis={fiche.allergenesIds} onBasculer={basculerAllergene} />
          {inconnus.length > 0 && (
            <>
              <p className="phrase" data-ton="warning">Mots d’un ancien import, absents de la liste des allergènes.</p>
              {inconnus.map(v => {
                const { ids } = normalizeAllergenes([v]);
                const restant = (fiche.allergenesIds || []).filter(a => a !== v);
                return (
                  <Rangee
                    key={v}
                    titre={v}
                    geste={(
                      <span className="rangee-gestes">
                        {ids.length > 0 && <Btn onClick={() => maj({ allergenesIds: [...new Set([...restant, ...ids])] })}><span><span>Remplacer par</span> <span>{ids.map(labelAllergene).join(', ')}</span></span></Btn>}
                        <Btn onClick={() => maj({ allergenesIds: restant })}>Retirer</Btn>
                      </span>
                    )}
                  />
                );
              })}
            </>
          )}
        </section>

        <section className="fed-bande">
          <div className="fed-bande-tete"><h2 className="groupe-titre">Service et durées</h2></div>
          <div className="fed-grille">
            <label style={fst.section}><span style={fst.label}>Portions</span>
              <DebouncedField type="number" min="1" inputMode="decimal" value={fiche.portions || 1} onCommit={v => { if (Number(v) !== Number(fiche.portions)) maj({ portions: Number(v) }); }} style={fst.champ} />
            </label>
            <label style={fst.section}><span style={fst.label}>Préparation, en minutes</span>
              <DebouncedField type="number" min="0" inputMode="numeric" value={fiche.tempsPreparation || 0} onCommit={v => { if (Number(v) !== Number(ficheRef.current.tempsPreparation || 0)) maj({ tempsPreparation: Number(v), tempsTotal: Number(v) + (Number(ficheRef.current.tempsCuisson) || 0) }); }} style={fst.champ} />
            </label>
            <label style={fst.section}><span style={fst.label}>Cuisson, en minutes</span>
              <DebouncedField type="number" min="0" inputMode="numeric" value={fiche.tempsCuisson || 0} onCommit={v => { if (Number(v) !== Number(ficheRef.current.tempsCuisson || 0)) maj({ tempsCuisson: Number(v), tempsTotal: (Number(ficheRef.current.tempsPreparation) || 0) + Number(v) }); }} style={fst.champ} />
            </label>
            <label style={fst.section}><span style={fst.label}>Rubrique</span>
              <select value={fiche.categorie || 'Plats'} onChange={e => maj({ categorie: e.target.value })} style={fst.champ}>
                {[...new Set([...CATEGORIES_REC, fiche.categorie].filter(Boolean))].map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label style={fst.section}><span style={fst.label}>État de la fiche</span>
              <select value={fiche.statut || 'brouillon'} onChange={e => maj({ statut: e.target.value })} style={fst.champ}>
                <option value="brouillon">Brouillon</option>
                <option value="active">Active</option>
                <option value="archivée">Archivée</option>
                {fiche.statut && !['brouillon', 'active', 'archivée'].includes(fiche.statut) && <option value={fiche.statut}>{enMajuscule(fiche.statut)}</option>}
              </select>
            </label>
            <label style={fst.section}><span style={fst.label}>Version</span>
              <DebouncedField type="number" min="1" inputMode="numeric" value={fiche.version || 1} onCommit={v => { if ((Number(v) || 1) !== Number(fiche.version || 1)) maj({ version: Number(v) || 1 }); }} style={fst.champ} />
            </label>
          </div>
          <div className="fed-actif">
            <LigneInterrupteur checked={surCarte} onChange={() => basculerCarte(!surCarte)} label="Sur la carte active">Sur la carte active</LigneInterrupteur>
          </div>
        </section>

        <section className="fed-bande" data-doux="">
          <div className="fed-bande-tete"><h2 className="groupe-titre">Dressage et conservation</h2></div>
          <div className="fed-deux">
            <label style={fst.section}><span style={fst.label}>Dressage</span>
              <DebouncedField as="textarea" value={fiche.dressage || ''} onCommit={v => { if (v !== (fiche.dressage || '')) maj({ dressage: v }); }} placeholder="Comment dresser l’assiette" rows={3} style={{ ...fst.champ, resize: 'vertical' }} />
            </label>
            <label style={fst.section}><span style={fst.label}>Conservation</span>
              <DebouncedField as="textarea" value={fiche.conservation || ''} onCommit={v => { if (v !== (fiche.conservation || '')) maj({ conservation: v }); }} placeholder="Durée, température, conditionnement" rows={3} style={{ ...fst.champ, resize: 'vertical' }} />
            </label>
          </div>
        </section>

        {(isConsultant || fiche.notesConsultant) && (
          <section className="fed-bande">
            <div className="fed-bande-tete"><h2 className="groupe-titre">Notes du consultant</h2></div>
            {isConsultant ? (
              <DebouncedField as="textarea" value={fiche.notesConsultant || ''} onCommit={v => { if (v !== (fiche.notesConsultant || '')) maj({ notesConsultant: v }); }} placeholder="Conseils techniques, points d’attention, tours de main" rows={4} aria-label="Notes du consultant" style={{ ...fst.champ, resize: 'vertical' }} />
            ) : (
              <p className="phrase" style={{ paddingTop: 0, color: 'var(--text)', whiteSpace: 'pre-wrap' }}>{fiche.notesConsultant}</p>
            )}
          </section>
        )}
      </div>

      {picker !== null && (
        <CataloguePicker
          catalogue={catalogue}
          mode={picker === 'multi' ? 'multi' : 'ligne'}
          rechercheInitiale={rechercheCatalogue}
          propositions={picker === 'multi' ? [] : ingredients.filter(i => i.id === picker && i.nom).flatMap(propositionsDe)}
          onClose={() => setPicker(null)}
          onAjouter={ajouterProduits}
          onDelier={ligneChoisie?.produitId ? () => { delier(ingredients.findIndex(i => i.id === picker)); setPicker(null); } : null}
          onChoisir={(p) => {
            const idx = ingredients.findIndex(i => i.id === picker);
            if (idx !== -1) lierProduit(idx, p);
            setPicker(null);
          }}
        />
      )}
      {coller && <ColleListe onAjouter={ajouterListe} onClose={() => setColler(false)} />}
      {rattacher && (
        <PlatPicker
          key={fiche.id}
          title="Rattacher à un plat"
          subtitle={fiche.nom}
          plats={plats}
          cartes={cartes}
          initialSelected={platsDeLaFiche.map(p => p.id)}
          emptyHint="Aucun plat pour le moment. Pour créer le premier, touchez « Ajouter », puis « Ajouter un plat »."
          busy={occupe}
          onConfirm={appliquerPlats}
          onClose={() => setRattacher(false)}
        />
      )}
      {supprimer && (
        <Fenetre
          id="fiche-supprimer"
          // titre-libre : formulation validée par Jérémy, 24.12.2026.
          titre="Voulez-vous supprimer cette recette ?"
          sousTitre={fiche.nom}
          onClose={() => setSupprimer(false)}
          pied={(
            <>
              <Btn onClick={() => setSupprimer(false)}>Garder la recette</Btn>
              <Btn variant="danger" onClick={confirmerSuppression} disabled={occupe}>
                {occupe ? 'Suppression…' : platsDeLaFiche.length ? 'Supprimer quand même' : 'Supprimer'}
              </Btn>
            </>
          )}
        >
          <p className="phrase" style={{ paddingTop: 0 }}>Suppression définitive.</p>
          {platsDeLaFiche.length > 0 && (
            <p className="phrase" data-ton="danger" role="alert" style={{ paddingTop: 0 }}>
              <span>{platsDeLaFiche.length > 1 ? 'Ces plats la perdront :' : 'Ce plat la perdra :'}</span>{' '}
              {platsDeLaFiche.slice(0, 8).map((p, i) => <React.Fragment key={p.id}>{i > 0 && ', '}<span>{p.nom}</span></React.Fragment>)}
              {platsDeLaFiche.length > 8 && <>, <span>et</span> <N>{platsDeLaFiche.length - 8}</N> <span>autres</span></>}.
            </p>
          )}
        </Fenetre>
      )}
      {haccp && (
        <Fenetre
          id="fiche-haccp"
          titre="Analyse HACCP"
          sousTitre={fiche.nom}
          onClose={() => setHaccp(null)}
          largeur={640}
          pied={(
            <>
              <Btn onClick={() => setHaccp(null)}>Fermer</Btn>
              <Btn variant="primary" onClick={insererHaccp}>Insérer dans les notes</Btn>
            </>
          )}
        >
          <p className="phrase" data-ton="warning" style={{ paddingTop: 0 }}>Écrit par une IA. À relire par un responsable avant usage.</p>
          {(haccp.points || []).length === 0 && <p className="phrase">Nous n’avons repéré aucun point à surveiller.</p>}
          {(haccp.points || []).length > 0 && (
            <div className="fenetre-bandes">
              <div className="bandes">
                {haccp.points.map((p, i) => (
                  <Rangee
                    key={i}
                    titre={<><span>{p.etape || 'Étape'}</span>{p.ccp && <>, <span>point critique</span></>}</>}
                    detail={(
                      <>
                        {[['Danger', p.danger], ['Maîtrise', p.mesure], ['Limite critique', p.limiteCritique], ['Surveillance', p.surveillance]].filter(([, v]) => v).map(([nom, v]) => (
                          <span key={nom} style={{ display: 'block' }}><span>{nom}</span> : <span style={{ color: 'var(--text)' }}>{v}</span></span>
                        ))}
                      </>
                    )}
                  />
                ))}
              </div>
            </div>
          )}
          {haccp.conservation && <p className="phrase"><span>Conservation</span> : <span style={{ color: 'var(--text)' }}>{haccp.conservation}</span></p>}
          {haccp.remarques && <p className="phrase">{haccp.remarques}</p>}
        </Fenetre>
      )}
      {suggestions && (
        <Fenetre id="fiche-suggestions" titre="Suggestions" sousTitre={fiche.nom} onClose={() => setSuggestions(null)} largeur={600} pied={<Btn variant="primary" onClick={() => setSuggestions(null)}>Terminé</Btn>}>
          <div className="fenetre-bandes">
            <GroupeListe
              style={{ paddingTop: 0 }}
              titre={<Compte titre="Ingrédients" n={suggestions.ingredients.length} />}
              outils={suggestions.ingredients.length > 1 && <Btn onClick={() => ajouterIngredientsSuggeres(suggestions.ingredients)}>Tout ajouter</Btn>}
            >
              {suggestions.ingredients.length === 0 && <p>Nous n’avons pas d’autre suggestion pour le moment.</p>}
              {suggestions.ingredients.map((ing, i) => (
                <Rangee key={i} titre={ing.nom} detail={ing.quantite ? <><N>{ing.quantite}</N> <span>{ing.unite}</span></> : null} geste={<Btn onClick={() => ajouterIngredientsSuggeres([ing])}>Ajouter</Btn>} />
              ))}
            </GroupeListe>
            <GroupeListe
              titre={<Compte titre="Étapes" n={suggestions.etapes.length} />}
              outils={suggestions.etapes.length > 1 && <Btn onClick={() => ajouterEtapesSuggerees(suggestions.etapes)}>Tout ajouter</Btn>}
            >
              {suggestions.etapes.length === 0 && <p>Nous n’avons pas d’autre suggestion pour le moment.</p>}
              {suggestions.etapes.map((e, i) => (
                <Rangee key={i} titre={<span style={{ fontWeight: 'var(--g1)' }}>{e}</span>} geste={<Btn onClick={() => ajouterEtapesSuggerees([e])}>Ajouter</Btn>} />
              ))}
            </GroupeListe>
          </div>
        </Fenetre>
      )}
    </>
  );
}
