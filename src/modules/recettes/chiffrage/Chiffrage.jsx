import React from 'react';
import { getDemoData } from '../../../data/demoData.js';
import { notifyLegacy, readLegacyStorage, writeLegacyStorage } from '../../../legacy/legacyApi.js';
import { pdfUtils } from '../../../services/pdf.js';
import { dbService } from '../../../services/dbService.js';
import SearchToggle from '../../../components/ui/SearchToggle.jsx';
import EcranTache from '../../../components/parcours/EcranTache.jsx';
import { useBackLayer } from '../../../hooks/useBackLayer.js';
import { useIsMobile } from '../../../hooks/useIsMobile.js';
import { useCartes } from '../../../hooks/useCartes.js';

// ─────────────────────────────────────────────────────────────────────────────
// CHIFFRAGE - coûts, prix de vente, food cost et marges des fiches et des plats.
// Venu des Outils consultant le 18.11.2026 : la direction et la comptabilité
// chiffrent seules, dans Cartes & Recettes, sous le droit d'action
// « chiffrage » (moduleConfig.droitsAction). Monté par Recettes.jsx sur son
// écran « Chiffrage », chargé à l'ouverture seulement : la brigade ne reçoit
// jamais ce code. À gauche les plats d'une carte et leur food cost, à droite le
// plat choisi : son prix, sa marge, puis ses recettes et leurs ingrédients.
// Une recette s'ouvre aussi seule (« Toutes les recettes », recherche, arrivée
// depuis une fiche). Au téléphone, la liste d'abord, le chiffrage ensuite.
// Réservé au consultant, comme avant : cacher ou rendre visible une recette,
// le transfert vers un autre établissement, la suggestion IA des
// correspondances. Les recettes cachées restent listées ici pour tous, avec
// leur badge : un plat se chiffre avec toutes ses préparations.
// ─────────────────────────────────────────────────────────────────────────────

import { ChevronDown } from 'lucide-react';
import { BoutonActions, st } from '../../../components/ui/Fenetres.jsx';
import { applyProductToIngredient, buildProduitIndex, detacherIngredient } from '../../../services/prixResolution.js';
import { choisirHomonyme } from '../../../services/recipeProductMatching.js';
import { ajouterAllergenes } from '../../../utils/allergenes.js';
import { BASE_FOOD_COST, chiffrerFiche, chiffrerPlat } from '../../../utils/chiffrage.js';
import AmbiguousMatchReview from '../AmbiguousMatchReview.jsx';
import BulkProductLinker from '../../consultant-tools/components/BulkProductLinker.jsx';
import { compterNonLiees } from '../../consultant-tools/bulkLinkLogic.js';
import EtablissementTransferModal from '../../consultant-tools/components/EtablissementTransferModal.jsx';
import { useSelection } from '../../../hooks/useSelection.js';
import { Btn, ChoixFiltre, Compte, Precisions } from '../../../components/ui/index.jsx';
import { SelectionToolbar } from '../../../components/ui/SelectionToolbar.jsx';
import { exportRowsToXlsx } from '../../../utils/exportXlsx.js';
import { buildRecettePdfData, slug } from '../../../utils/recettePdfData.js';
import { makeSearchMatcher, normalizeSearch } from '../../../utils/searchText.js';
import { messageErreur } from '../../../utils/messageErreur.js';
import { chf, Chiffres, Ingredients, LigneListe, N } from './PiecesChiffrage.jsx';
import './chiffrage.css';

// La liaison ingrédient -> produit vit dans prixResolution : elle est partagée
// avec AmbiguousMatchReview et ne doit surtout pas diverger d'un écran à l'autre.

// Ce que montre la liste, en plus des cartes.
const SANS_CARTE = '__sans_carte__';
const RECETTES = '__recettes__';
const SANS_PLAT = '__sans_plat__';
const ARCHIVEES = '__archivees__';

// depart : ce qui s'ouvre à l'arrivée, { type: 'plat' | 'recette', id, vue } ou
// null (le premier plat de la première carte ; au téléphone, la liste).
// onModifierFiche(id, depart) : ouvre l'éditeur de Cartes & Recettes, et rend
// l'endroit où revenir ; absent sans le droit « fiches ».
const Chiffrage = ({ user, etablissement, depart = null, onModifierFiche = null, onRetour }) => {
  const legacySB = dbService.getBridge();
  const demoData = getDemoData();
  const etabId = etablissement?.id || 'etab-1';
  const isConsultant = user?.role === 'consultant';
  const isMobile = useIsMobile();
  // Catalogue produits : prix des lignes liées, liaison en masse.
  const [catalogue, setCatalogue] = React.useState([]);
  const [catalogueEtat, setCatalogueEtat] = React.useState('chargement'); // 'pret' | 'erreur'
  React.useEffect(() => {
    if (!legacySB) return;
    let mounted = true;
    // Lecture stricte : une panne n'est pas un catalogue vide. La liste déjà lue
    // reste, et les coûts avec elle.
    const lire = async () => {
      try {
        const ps = await legacySB.db.listProduits(etabId, { strict: true });
        if (!mounted) return;
        setCatalogue(Array.isArray(ps) ? ps : []);
        setCatalogueEtat('pret');
      } catch (e) {
        if (mounted) setCatalogueEtat(etat => (etat === 'pret' ? etat : 'erreur'));
      }
    };
    lire();
    const unsub = legacySB.realtime.subscribeReload('produits', lire);
    return () => { mounted = false; unsub && unsub(); };
  }, [etabId]);

  // Index du catalogue pour le calcul de coût : le prix d'un ingrédient lié se
  // lit au catalogue, pas dans la copie figée de la recette. Tant que le
  // catalogue n'est pas chargé, chaque ingrédient retombe sur son prixUnit -
  // un repli, jamais un zéro qui ferait passer une recette pour gratuite.
  const produitIndex = React.useMemo(() => buildProduitIndex(catalogue), [catalogue]);

  // ─── Plats (hiérarchie) ───
  const [plats, setPlats] = React.useState([]);
  // La vue de la liste (une carte, ou une des vues ci-dessus), ce qui est
  // ouvert à côté, et les recettes dépliées ou repliées à la main.
  const [vue, setVue] = React.useState(depart?.vue || (depart?.type === 'recette' ? RECETTES : null));
  const [choix, setChoix] = React.useState(depart);
  const [plis, setPlis] = React.useState(() => new Set());
  // Transfert groupé : les recettes cochées vers un autre établissement.
  const [bulkTransferOpen, setBulkTransferOpen] = React.useState(false);
  // Établissements accessibles (cibles de transfert). Même filtre que le
  // sélecteur d'établissement de l'entête : un consultant LIT tous les
  // établissements, mais la RLS n'accepte l'écriture que sur ceux de son profil.
  const [etablissementsAll, setEtablissementsAll] = React.useState([]);
  React.useEffect(() => {
    if (!isConsultant) return undefined;
    if (!legacySB) { setEtablissementsAll(demoData.etablissements || []); return undefined; }
    let mounted = true;
    legacySB.db.listEtablissements()
      .then(list => { if (mounted) setEtablissementsAll(Array.isArray(list) ? list : []); })
      .catch(() => {});
    return () => { mounted = false; };
  }, [legacySB, demoData, isConsultant]);

  React.useEffect(() => {
    if (!legacySB) return;
    let mounted = true;
    legacySB.db.listPlats(etabId).then(ps => { if (mounted) setPlats(Array.isArray(ps) ? ps : []); }).catch(() => {});
    const unsub1 = legacySB.realtime.subscribeReload('plats', async () => {
      try { const ps = await legacySB.db.listPlats(etabId); if (mounted) setPlats(Array.isArray(ps) ? ps : []); } catch(e) {}
    });
    const unsub2 = legacySB.realtime.subscribeReload('plat_recettes', async () => {
      try { const ps = await legacySB.db.listPlats(etabId); if (mounted) setPlats(Array.isArray(ps) ? ps : []); } catch(e) {}
    });
    const unsub3 = legacySB.realtime.subscribeReload('carte_plats', async () => {
      try { const ps = await legacySB.db.listPlats(etabId); if (mounted) setPlats(Array.isArray(ps) ? ps : []); } catch(e) {}
    });
    return () => { mounted = false; unsub1 && unsub1(); unsub2 && unsub2(); unsub3 && unsub3(); };
  }, [etabId]);

  const [recettes, setRecettes] = React.useState(() => legacySB ? [] : readLegacyStorage('sc_recettes', demoData.recettes));
  const [lues, setLues] = React.useState(!legacySB);
  const [search, setSearch] = React.useState('');

  // Filtrer par établissement. La même liste d'un rendu à l'autre : la liaison en
  // masse refait son rapprochement quand elle change.
  const recettesEtab = React.useMemo(() => recettes.filter(r => (r.etablissementId || 'etab-1') === etabId), [recettes, etabId]);
  // Archivage : statut 'archivée' → section Archivées de la liste.
  const recettesActives = recettesEtab.filter(r => r.statut !== 'archivée');
  const recettesArchivees = recettesEtab.filter(r => r.statut === 'archivée');

  // Chargement initial + realtime depuis Supabase. Les écritures d'ici sont
  // ciblées (prix de vente, prix d'une ligne) : la version de la base fait foi.
  React.useEffect(() => {
    if (!legacySB) return;
    let unsub = null, mounted = true;
    (async () => {
      try {
        const recs = await legacySB.db.listRecettes(etabId);
        if (mounted) {
          setRecettes(Array.isArray(recs) ? recs : []);
          setLues(true);
        }
      } catch (err) { console.error('[Chiffrage load]', err); }
    })();
    unsub = legacySB.realtime.subscribeReload('recettes', async () => {
      try {
        const recs = await legacySB.db.listRecettes(etabId);
        if (mounted) setRecettes(Array.isArray(recs) ? recs : []);
      } catch (e) { /* refetch realtime silencieux */ }
    });
    return () => { mounted = false; unsub && unsub(); };
  }, [etabId]);

  // Recalcul des dérivés (foodCost, etc.) - local, pas de persistance auto
  React.useEffect(() => {
    recettes.forEach(r => {
      // Calcul partagé avec les Marges de la Comptabilité (src/utils/chiffrage.js).
      const c = chiffrerFiche(r, produitIndex);
      r.coutMatiere = c.coutMatiere;
      r.coutPortion = c.coutPortion;
      r.foodCost = c.foodCost;
      r.margeGrossePct = c.margeGrossePct;
      if (r.tempsPreparation != null && r.tempsCuisson != null) {
        r.tempsTotal = Number(r.tempsPreparation) + Number(r.tempsCuisson);
      }
    });
    if (!legacySB) writeLegacyStorage('sc_recettes', recettes);
    // produitIndex en dépendance : quand le catalogue finit de charger, ou qu'un
    // prix change en realtime, les coûts se recalculent sans réenregistrer les recettes.
  }, [recettes, produitIndex]);

  // Par mots, dans n'importe quel ordre (« confit de sanglier » trouve « Sanglier confit »).
  const matchRecette = makeSearchMatcher(search);
  const filtered = recettesActives.filter(r => matchRecette(r.nom));
  const archiveesFiltrees = recettesArchivees.filter(r => matchRecette(r.nom));
  // Correspondances catalogue incertaines (héritées d'un import) : compteur
  // affiché sur le bouton « Gérer » de la liste.
  const reviewCount = recettesEtab.reduce((s, r) => s + (r.ingredients || []).filter(i => i.needsReview).length, 0);
  // Ingrédients sans produit au catalogue (ou dont le produit a été supprimé) : tant qu'ils sont majoritaires, un prix tenu
  // au catalogue n'atteint presque aucune recette. C'est ce que débloque la liaison en masse.
  const unlinkedCount = compterNonLiees(recettesEtab, catalogue);

  // ═══ Écritures du chiffrage ═══
  const [saveStatus, setSaveStatus] = React.useState('idle'); // 'idle' | 'saving' | 'saved' | 'error'
  const [saveError, setSaveError] = React.useState('');
  const ecrire = async (action) => {
    setSaveStatus('saving');
    try {
      await action();
      setSaveStatus('saved');
      setSaveError('');
      setTimeout(() => setSaveStatus(prev => (prev === 'saved' ? 'idle' : prev)), 2000);
      return true;
    } catch (err) {
      console.error('[Chiffrage]', err);
      setSaveStatus('error');
      setSaveError(messageErreur(err, 'chiffrage', 'Nous n’avons pas pu synchroniser vos données.'));
      return false;
    }
  };
  const majLocale = (id, patch) => setRecettes(prev => prev.map(r => (r.id === id ? { ...r, ...patch } : r)));

  const enregistrerPrixVente = (recette, valeur) => {
    const prix = Number(valeur) || 0;
    if (prix === (Number(recette.prixVente) || 0)) return;
    majLocale(recette.id, { prixVente: prix });
    if (legacySB) ecrire(() => legacySB.db.setRecettePrixVente(recette.id, prix));
  };

  const enregistrerPrixLigne = (recette, ingId, valeur) => {
    const prix = Number(valeur) || 0;
    const ligne = (recette.ingredients || []).find(i => i.id === ingId);
    if (!ligne || prix === (Number(ligne.prixUnit) || 0)) return;
    majLocale(recette.id, { ingredients: (recette.ingredients || []).map(i => (i.id === ingId ? { ...i, prixUnit: prix } : i)) });
    if (legacySB) {
      ecrire(async () => {
        const ingredients = await legacySB.db.setRecetteIngredientPrix(recette.id, ingId, prix);
        majLocale(recette.id, { ingredients });
      });
    }
  };

  // affiche : le prix montré dans le champ (celui de la recette, quand le plat
  // n'a pas le sien). Un champ quitté sans changement n'écrit rien.
  const enregistrerPrixPlat = (plat, affiche, valeur) => {
    const prixVente = String(valeur).trim() === '' || !(Number(valeur) > 0) ? null : Number(valeur);
    if (prixVente === (affiche || null)) return;
    const poser = (prix) => setPlats(prev => prev.map(p => (p.id === plat.id ? { ...p, prixVente: prix } : p)));
    poser(prixVente);
    if (!legacySB) return;
    // upsertPlat ne lit que ses colonnes : nom, cartes et recettes restent.
    ecrire(() => legacySB.db.upsertPlat({ ...plat, prixVente, etablissementId: etabId }))
      .then((ok) => { if (!ok) poser(plat.prixVente ?? null); });
  };

  // Mode sélection multiple de recettes (export chiffré ; cacher et
  // transférer pour le consultant)
  const recSel = useSelection();
  const [recBulkBusy, setRecBulkBusy] = React.useState(false);
  const recettesRef = React.useRef(recettes);
  React.useEffect(() => { recettesRef.current = recettes; }, [recettes]);

  // Cache (flag=true) ou réaffiche des recettes dans Cartes & Recettes, pour
  // tous les rôles. Elles restent ici, entières, et continuent de servir la
  // production (MEP, commande, étiquettes). Update ciblé hors sauvegarde
  // automatique : cf. setRecettesMasquees. Renvoie le nombre de recettes
  // basculées, ou null si l'écriture a échoué (l'état local ne bouge pas).
  const masquerRecettes = async (ids, flag) => {
    const aBasculer = ids.filter(id => {
      const r = recettesRef.current.find(x => x.id === id);
      return r && (r.masquee === true) !== flag;
    });
    if (!aBasculer.length) return 0;
    if (legacySB) {
      try { await legacySB.db.setRecettesMasquees(aBasculer, flag); }
      catch (err) {
        // 42703 / PGRST204 = colonne `masquee` absente : migration 20260928 pas
        // encore appliquée. Message lisible plutôt qu'un code SQL brut.
        const colonneAbsente = err?.code === '42703' || err?.code === 'PGRST204';
        notifyLegacy(
          colonneAbsente
            ? 'Vous pourrez masquer une recette dès que la base de données aura été mise à jour.'
            : 'Recette non masquée. ' + messageErreur(err, 'chiffrage'),
          'error',
        );
        return null;
      }
    }
    const touchees = new Set(aBasculer);
    setRecettes(prev => prev.map(r => (touchees.has(r.id) ? { ...r, masquee: flag } : r)));
    return aBasculer.length;
  };

  const cacherRecette = async (recette, flag) => {
    const nom = recette.nom;
    const n = await masquerRecettes([recette.id], flag);
    if (!n) return;
    notifyLegacy(
      flag
        ? `« ${nom} » cachée : plus visible dans Cartes & Recettes, pour aucun rôle.`
        : `« ${nom} » de nouveau visible dans Cartes & Recettes.`,
      'success',
    );
  };

  // Mode sélection : si toutes les recettes cochées sont déjà cachées, le
  // bouton les rend visibles ; sinon il cache celles qui ne le sont pas.
  const selectionToutesCachees = recSel.count > 0
    && recettesEtab.filter(r => recSel.isSelected(r.id)).every(r => r.masquee === true);
  const cacherRecettesSelection = async () => {
    if (recSel.count === 0) return;
    const flag = !selectionToutesCachees;
    setRecBulkBusy(true);
    const n = await masquerRecettes(Array.from(recSel.ids), flag);
    setRecBulkBusy(false);
    if (n === null) return;
    recSel.exit();
    notifyLegacy(
      flag
        ? `Recettes cachées dans Cartes & Recettes : ${n}.`
        : `Recettes de nouveau visibles dans Cartes & Recettes : ${n}.`,
      'success',
    );
  };

  // ─── Mode sélection : export Excel chiffré ───
  const exporterRecettesSelection = async () => {
    const rows = recettesEtab.filter(r => recSel.ids.has(r.id));
    if (!rows.length) return;
    setRecBulkBusy(true);
    const headers = ['Nom', 'Catégorie', 'Statut', 'Portions', 'Prix vente (CHF)', 'Coût matière (CHF)', 'Coût/portion (CHF)', 'Food cost (%)', 'Nb ingrédients', 'Nb étapes'];
    const data = rows.map(r => [
      r.nom, r.categorie || '', r.statut || '', r.portions || 0,
      Number(r.prixVente) || 0,
      Number((r.coutMatiere || 0).toFixed(2)),
      Number((r.coutPortion || 0).toFixed(2)),
      r.foodCost != null ? Number(r.foodCost.toFixed(1)) : '',
      (r.ingredients || []).length, (r.etapes || []).length,
    ]);
    try {
      await exportRowsToXlsx(`recettes-${new Date().toISOString().slice(0, 10)}.xlsx`, 'Recettes', headers, data, [30, 14, 12, 9, 16, 18, 18, 13, 14, 11]);
      notifyLegacy(`Recettes exportées en Excel : ${rows.length}.`, 'success');
    } catch (err) {
      notifyLegacy(`Nous n’avons pas pu exporter vos données. ${messageErreur(err, 'chiffrage')}`, 'error');
    }
    setRecBulkBusy(false);
  };

  // ─── Transfert groupé vers un autre établissement (consultant) ───
  // Cibles possibles : les établissements du profil (la RLS refuse l'écriture
  // ailleurs, alors qu'un consultant les LIT tous), hors celui où l'on est déjà
  // et hors inactifs. Même filtre que le sélecteur d'établissement de l'entête.
  const etablissementsCibles = React.useMemo(() => {
    if (!isConsultant) return [];
    const autorises = user?.etablissementIds?.length
      ? (etablissementsAll || []).filter(e => user.etablissementIds.includes(e.id))
      : (etablissementsAll || []);
    return autorises.filter(e => e.id !== etabId && e.actif !== false);
  }, [etablissementsAll, user, etabId, isConsultant]);

  // Recopie les ingrédients pour l'établissement d'arrivée. Quand un produit du
  // même nom existe à SON catalogue, on relie dessus et on aligne unité + prix :
  // les tarifs fournisseurs ne se suivent pas d'un site à l'autre, garder ceux
  // du départ donnerait un food cost faux là-bas. Sans correspondance, la ligne
  // part sans lien produit, sans drapeau de correspondance et sans prix : les
  // trois désignent le catalogue de départ. Le prix figé est remis à zéro pour
  // la même raison que le lien : un tarif d'un site ne chiffre pas un autre
  // site (l'ingrédient apparaît « à lier » à l'arrivée).
  const recopierIngredients = (ings, catalogueCible) => {
    const parNom = new Map();
    (catalogueCible || []).forEach(p => {
      const k = normalizeSearch(p.nom);
      if (k) parNom.set(k, [...(parNom.get(k) || []), p]);
    });
    return (ings || []).map(ing => {
      const match = choisirHomonyme(ing.nom, parNom.get(normalizeSearch(ing.nom || '')), ing.unite);
      // Prix du départ retiré avant de relier : il resterait sur la ligne quand
      // les unités ne se convertissent pas.
      if (match) return applyProductToIngredient({ ...ing, prixUnit: 0 }, match);
      return detacherIngredient(ing);
    });
  };

  // « Copier » duplique (rien ne bouge ici). « Déplacer » change
  // l'établissement de la recette ET la retire des plats d'ici : un plat qui
  // garderait un composant parti ailleurs afficherait une ligne fantôme,
  // invisible depuis la bibliothèque.
  const transfererRecettesSelection = async ({ etablissementId, mode, ignorerDoublons, doublonsIds }) => {
    const cible = etablissementsCibles.find(e => e.id === etablissementId);
    if (!cible || !legacySB) return;
    const ignores = new Set(ignorerDoublons ? (doublonsIds || []) : []);
    const rows = recettesEtab.filter(r => recSel.ids.has(r.id) && !ignores.has(r.id));
    if (!rows.length) return;

    setRecBulkBusy(true);
    // Catalogue d'arrivée : une lecture en échec n'annule pas le transfert, les
    // ingrédients partent alors sans lien produit.
    let catalogueCible = [];
    try { catalogueCible = (await legacySB.db.listProduits(etablissementId)) || []; }
    catch (e) { /* ingrédients recopiés bruts */ }

    const deplacement = mode === 'deplacement';
    let ok = 0, ko = 0, liensRetires = 0;
    const deplacees = [];
    for (const r of rows) {
      const ingredients = recopierIngredients(r.ingredients, catalogueCible);
      const lies = catalogueCible.filter(p => ingredients.some(i => i.produitId === p.id));
      const payload = {
        ...r,
        // Copie : nouvel id, sinon l'upsert écraserait la recette d'origine et
        // la ferait changer d'établissement au lieu de la dupliquer.
        id: deplacement ? r.id : ('rec-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8)),
        etablissementId,
        ingredients,
        allergenesIds: ajouterAllergenes(r.allergenesIds, ...lies.map(p => p.allergenes)),
        modifiePar: user.id,
      };
      try {
        if (deplacement) {
          // Délier AVANT le déplacement : une fois la recette partie, les plats
          // d'ici ne la référencent plus visiblement et le nettoyage n'aurait
          // plus de liste sur laquelle s'appuyer.
          const platsLies = plats.filter(p => (p.recettes || []).some(pr => pr.recetteId === r.id));
          for (const p of platsLies) {
            try { await legacySB.db.unlinkRecetteFromPlat(p.id, r.id); liensRetires += 1; }
            catch (err) { console.error('[unlinkRecetteFromPlat]', err); }
          }
        }
        await legacySB.db.upsertRecette(payload);
        ok += 1;
        if (deplacement) deplacees.push(r.id);
      } catch (err) {
        console.error('[transfertRecette]', err);
        ko += 1;
      }
    }

    // Mise à jour optimiste du départ ; le realtime reste la source de vérité.
    if (deplacees.length) {
      const partis = new Set(deplacees);
      setPlats(prev => prev.map(p => ({ ...p, recettes: (p.recettes || []).filter(pr => !partis.has(pr.recetteId)) })));
      setRecettes(prev => prev.filter(r => !partis.has(r.id)));
    }

    setRecBulkBusy(false);
    setBulkTransferOpen(false);
    recSel.exit();

    const parts = [];
    if (ok) parts.push(`${ok} recette${ok > 1 ? 's' : ''} ${deplacement ? 'déplacée' : 'copiée'}${ok > 1 ? 's' : ''} vers « ${cible.nom} »`);
    if (ignores.size) parts.push(`${ignores.size} déjà présente${ignores.size > 1 ? 's' : ''} ignorée${ignores.size > 1 ? 's' : ''}`);
    if (liensRetires) parts.push(`${liensRetires} lien${liensRetires > 1 ? 's' : ''} plat retiré${liensRetires > 1 ? 's' : ''}`);
    if (ko) parts.push(`${ko} en erreur`);
    notifyLegacy(parts.join(', ') || 'Aucune recette n’a été transférée.', ko ? 'warning' : 'success');
  };

  // ═══ Cartes (dossiers de l'arbre) ═══
  // Cartes non archivées, par useCartes comme le reste du module : la carte
  // cachée n'y est servie qu'au consultant (filtrage à la source, jamais
  // refait ici). Les archivées gardent leurs liaisons en base.
  const { cartes: cartesActivesLocal, archivedCartes } = useCartes(etabId, { role: user?.role, genre: 'tous' });
  // Plats visibles : hors consultant, un plat rangé seulement sur des cartes
  // que useCartes ne sert pas (cartes cachées) ne paraît pas, pas même dans
  // « Non classés ». Un plat sans carte, ou sur une carte archivée, reste.
  const platsVisibles = React.useMemo(() => {
    if (isConsultant) return plats;
    const connues = new Set([...(cartesActivesLocal || []), ...(archivedCartes || [])].map(c => c.id));
    return (plats || []).filter(p => !(p.carteIds || []).length || (p.carteIds || []).some(id => connues.has(id)));
  }, [plats, cartesActivesLocal, archivedCartes, isConsultant]);

  // Écran de résolution des correspondances catalogue ambiguës
  const [showMatchReview, setShowMatchReview] = React.useState(false);
  const [showBulkLinker, setShowBulkLinker] = React.useState(false);

  // ═══ Ce que montre la liste ═══
  const parId = new Map(recettesEtab.map(r => [r.id, r]));
  const actives = new Set((cartesActivesLocal || []).map(c => c.id));
  const platsSansCarte = platsVisibles.filter(p => !(p.carteIds || []).some(id => actives.has(id)));
  // Une recette est « sans plat » seulement si aucun plat ne la cite, plats des
  // cartes cachées compris.
  const citees = new Set((plats || []).flatMap(p => (p.recettes || []).map(pr => pr.recetteId)));
  const sansPlat = recettesActives.filter(r => !citees.has(r.id));
  const vues = [
    ...(cartesActivesLocal || []).map(c => ({ id: c.id, label: `${c.nom}${c.masquee === true ? ' (cachée)' : ''}`, brut: true, plats: platsVisibles.filter(p => (p.carteIds || []).includes(c.id)) })),
    ...(platsSansCarte.length ? [{ id: SANS_CARTE, label: 'Plats sans carte', plats: platsSansCarte }] : []),
    { id: RECETTES, label: 'Toutes les recettes', recettes: recettesActives },
    ...(sansPlat.length ? [{ id: SANS_PLAT, label: 'Recettes sans plat', recettes: sansPlat }] : []),
    ...(recettesArchivees.length ? [{ id: ARCHIVEES, label: 'Recettes archivées', recettes: recettesArchivees }] : []),
  ];
  const vueOuverte = vues.find(v => v.id === vue) || vues.find(v => v.plats?.length) || vues.find(v => v.id === RECETTES);
  const cherche = matchRecette.active;
  // En recherche, tout l'établissement répond : les plats par leur nom ou celui
  // d'une de leurs recettes, puis les recettes.
  const platsListe = cherche
    ? platsVisibles.filter(p => matchRecette(p.nom) || (p.recettes || []).some(pr => { const r = parId.get(pr.recetteId); return r && matchRecette(r.nom); }))
    : (vueOuverte.plats || []);
  const recettesListe = cherche ? [...filtered, ...archiveesFiltrees] : (vueOuverte.recettes || []);

  const calculs = new Map(platsVisibles.map(p => [p.id, chiffrerPlat(p, parId, produitIndex)]));

  // Ce qui est ouvert à côté : le choix, tant qu'il existe encore ; sinon, sur un
  // écran large, le premier de la liste.
  const existe = (c) => (c?.type === 'plat' ? platsVisibles.some(p => p.id === c.id) : c?.type === 'recette' && parId.has(c.id));
  const premier = platsListe[0] ? { type: 'plat', id: platsListe[0].id } : recettesListe[0] ? { type: 'recette', id: recettesListe[0].id } : null;
  const ouvert = existe(choix) ? choix : (isMobile ? null : premier);
  const platOuvert = ouvert?.type === 'plat' ? platsVisibles.find(p => p.id === ouvert.id) : null;
  const recetteOuverte = ouvert?.type === 'recette' ? parId.get(ouvert.id) : null;
  const fermer = React.useCallback(() => setChoix(null), []);
  // Au téléphone, ce qui est ouvert prend l'écran entier.
  const seulAuTelephone = isMobile && Boolean(ouvert);
  useBackLayer(seulAuTelephone, fermer, 'chiffrage-ouvert');

  const exporterPdf = (r, options) => pdfUtils?.exportRecettePdf(buildRecettePdfData(r, { isConsultant: true, portions: r.portions }), { etablissement, ...options });
  const gestes = (r) => (
    <>
      {onModifierFiche && <Btn onClick={() => onModifierFiche(r.id, { ...ouvert, vue: vueOuverte.id })}>Modifier la recette</Btn>}
      <BoutonActions
        id={`chiffrage-recette-${r.id}`}
        label={isConsultant ? 'Gérer' : 'Exporter'}
        style={st.secondaire}
        titre={r.nom}
        sections={[{ items: [
          { titre: 'Télécharger le PDF', detail: 'La fiche technique sur une page, food cost compris.', onClick: () => exporterPdf(r, { filename: `Fiche_${slug(r.nom)}.pdf` }) },
          { titre: 'Imprimer', detail: 'La même fiche, envoyée à l’imprimante.', onClick: () => exporterPdf(r, { autoPrint: true }) },
          isConsultant && (r.masquee === true
            ? { titre: 'Rendre visible', detail: 'La recette réapparaît dans Cartes & Recettes.', onClick: () => cacherRecette(r, false) }
            : { titre: 'Cacher', detail: 'Invisible dans Cartes & Recettes, toujours utilisée en production.', onClick: () => cacherRecette(r, true) }),
        ].filter(Boolean) }]}
      />
    </>
  );
  const cachee = (r) => r.masquee === true && (
    <p className="phrase" data-ton="warning">Recette masquée dans Cartes & Recettes. Elle sert toujours à la mise en place, aux commandes, aux étiquettes et aux allergènes.</p>
  );
  const portions = (r) => (Number(r.portions) > 0 ? <><N>{r.portions}</N> <span>{Number(r.portions) > 1 ? 'portions' : 'portion'}</span></> : <span>portions à préciser</span>);
  const detailRecette = (r) => (
    <>
      <span>{r.categorie}</span>{r.categorie && ', '}
      {portions(r)}
      {r.masquee === true && <>, <span>cachée</span></>}
    </>
  );
  const sansPrix = (n) => n > 0 && (
    <p className="phrase" data-ton="warning"><span>Ingrédients sans prix :</span> <N>{n}</N>. <span>Le coût réel est plus élevé.</span></p>
  );

  // ── Le plat choisi ──
  const calcul = platOuvert ? calculs.get(platOuvert.id) : null;
  const recettesDuPlat = calcul ? [...calcul.comptees, ...calcul.citees] : [];
  const depliee = (r) => plis.has(`${platOuvert?.id}:${r.id}`);
  // Un plat à une seule recette se lit comme elle : ses ingrédients tout de
  // suite, ses gestes en haut.
  const seule = recetteOuverte || (recettesDuPlat.length === 1 ? recettesDuPlat[0] : null);
  const plier = (r) => setPlis(prev => { const cle = `${platOuvert.id}:${r.id}`; const s = new Set(prev); if (s.has(cle)) s.delete(cle); else s.add(cle); return s; });

  const chiffrage = recetteOuverte ? chiffrerFiche(recetteOuverte, produitIndex) : null;

  const tete = (nom, ligne) => (
    <div className="chf-tete">
      {/* Au téléphone, l'en-tête de l'écran porte déjà ce nom. */}
      {!isMobile && (
        <div>
          <h2 className="chf-tete-nom">{nom}</h2>
          <p className="chf-tete-ligne">{ligne}</p>
        </div>
      )}
      {seule && <div className="chf-gestes">{gestes(seule)}</div>}
    </div>
  );
  const ingredients = (r) => <Ingredients recette={r} produitIndex={produitIndex} onPrix={(ingId, v) => enregistrerPrixLigne(r, ingId, v)} />;
  const lignePlat = platOuvert && (
    <>
      {platOuvert.categorie && <span>{platOuvert.categorie}</span>}
      {seule && <>{platOuvert.categorie && ', '}{portions(seule)}</>}
      {seule && seule.nom !== platOuvert.nom && <>, <span>recette :</span> <span>{seule.nom}</span></>}
    </>
  );

  const detail = !ouvert ? (
    <section className="chf-fiche"><p className="phrase">{lues ? 'Choisissez un plat ou une recette.' : 'Chargement…'}</p></section>
  ) : (
    <section className="chf-fiche" key={ouvert.id}>
      {platOuvert ? tete(platOuvert.nom, lignePlat) : tete(recetteOuverte.nom, <>{detailRecette(recetteOuverte)}, <span>{recetteOuverte.statut || 'brouillon'}</span></>)}
      {recetteOuverte && cachee(recetteOuverte)}
      {platOuvert ? (
        <Chiffres
          cle={`plat-${platOuvert.id}`} prix={calcul.prix} cout={calcul.cout} foodCost={calcul.foodCost}
          onPrix={v => enregistrerPrixPlat(platOuvert, calcul.prix, v)}
          note={calcul.sourcePrix === 'fiche' ? 'Prix noté dans la recette' : null}
        />
      ) : (
        <Chiffres
          cle={`recette-${recetteOuverte.id}`} prix={Number(recetteOuverte.prixVente) || 0} cout={chiffrage.coutPortion} foodCost={chiffrage.foodCost}
          onPrix={v => enregistrerPrixVente(recetteOuverte, v)}
        />
      )}
      {platOuvert && !seule && sansPrix(calcul.nonChiffrees)}
      {platOuvert && recettesDuPlat.length === 0 && <p className="phrase">Vous n’avez pas encore associé de recette à ce plat.</p>}
      {seule && (
        <div className="groupe">
          <h3 className="groupe-titre" style={{ paddingBottom: 10 }}><Compte titre="Ingrédients" n={(seule.ingredients || []).length} /></h3>
          {ingredients(seule)}
        </div>
      )}
      {!seule && recettesDuPlat.length > 0 && (
        <div className="groupe">
          <h3 className="groupe-titre" style={{ paddingBottom: 10 }}><Compte titre="Recettes du plat" n={recettesDuPlat.length} /></h3>
          {recettesDuPlat.map(r => (
            <div key={r.id}>
              <button type="button" className="chf-pli" aria-expanded={depliee(r)} onClick={() => plier(r)}>
                <span className="rangee-corps">
                  <span className="rangee-titre">{r.nom}</span>
                  <span className="rangee-detail">{calcul.citees.includes(r) ? <span>déjà comptée dans une autre recette du plat</span> : detailRecette(r)}</span>
                </span>
                <span className="rangee-droite"><N>{chf(chiffrerFiche(r, produitIndex).coutPortion)}</N> <span className="rangee-detail" style={{ display: 'inline' }}>la portion</span></span>
                <ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
              {depliee(r) && <>{ingredients(r)}<div className="chf-pli-pied">{gestes(r)}</div></>}
            </div>
          ))}
        </div>
      )}
      <Precisions titre="Calcul du food cost"><p>{BASE_FOOD_COST}</p></Precisions>
    </section>
  );

  // ── La liste ──
  const ouvrirPlat = (p) => setChoix({ type: 'plat', id: p.id });
  const ouvrirRecette = (r) => setChoix({ type: 'recette', id: r.id });
  const barre = (
    <div className="chf-liste-tete no-print">
      {cherche
        ? <span className="rangee-detail">Dans toutes les cartes</span>
        : <ChoixFiltre libelle="Plats ou recettes à montrer" valeur={vueOuverte.id} options={vues} onChange={(id) => { setVue(id); setChoix(null); }} />}
      <SearchToggle value={search} onChange={setSearch} placeholder="Rechercher un plat ou une recette" />
    </div>
  );
  const liste = (
    <div className="chf-liste no-print">
      {barre}
      {cherche && platsListe.length > 0 && <p className="chf-rubrique">Plats</p>}
      {platsListe.map(p => {
        const c = calculs.get(p.id);
        return (
          <LigneListe
            key={p.id} nom={p.nom} foodCost={c.foodCost} choisie={platOuvert?.id === p.id} onClick={() => ouvrirPlat(p)}
            detail={c.prix != null ? <N>{chf(c.prix)}</N> : c.cout == null ? <span>Vous n’avez pas encore de recette.</span> : <span>prix à écrire</span>}
          />
        );
      })}
      {cherche && recettesListe.length > 0 && <p className="chf-rubrique">Recettes</p>}
      {recettesListe.map(r => (
        <LigneListe key={r.id} nom={r.nom} foodCost={r.foodCost} choisie={recetteOuverte?.id === r.id} onClick={() => ouvrirRecette(r)} detail={detailRecette(r)} />
      ))}
      {lues && platsListe.length === 0 && recettesListe.length === 0 && (
        <p className="phrase">{cherche ? 'Nous n’avons trouvé ni plat ni recette correspondant à votre recherche.' : vueOuverte.plats ? 'Vous n’avez pas encore ajouté de plat à cette carte.' : 'Vous n’avez pas encore de recette.'}</p>
      )}
    </div>
  );

  // Cocher plusieurs recettes : la liste seule, sur toute la largeur.
  const deLaCarte = new Set((vueOuverte.plats || []).flatMap(p => (p.recettes || []).map(pr => pr.recetteId)));
  const aCocher = cherche ? [...filtered, ...archiveesFiltrees] : (vueOuverte.recettes || recettesActives.filter(r => deLaCarte.has(r.id)));
  const selection = (
    <>
      <SelectionToolbar
        count={recSel.count}
        total={aCocher.length}
        allSelected={recSel.count > 0 && recSel.count === aCocher.length}
        onToggleAll={() => (recSel.count === aCocher.length ? recSel.clear() : recSel.selectAll(aCocher.map(r => r.id)))}
        onExport={exporterRecettesSelection}
        exportLabel="Exporter en Excel"
        onCancel={recSel.exit}
        busy={recBulkBusy}
      >
        {isConsultant && (
          <Btn onClick={cacherRecettesSelection} disabled={recSel.count === 0 || recBulkBusy}>
            {selectionToutesCachees ? 'Rendre visible' : 'Cacher'}
          </Btn>
        )}
        {/* legacySB : le transfert écrit en base, il n'a pas de sens sans elle. */}
        {legacySB && etablissementsCibles.length > 0 && (
          <Btn onClick={() => setBulkTransferOpen(true)} disabled={recSel.count === 0 || recBulkBusy}>Transférer</Btn>
        )}
      </SelectionToolbar>
      <div className="chf-liste">
        {/* La recherche reste là : filtrer, puis tout cocher. */}
        {barre}
        {aCocher.length === 0 && <p className="phrase">Vous n’avez pas encore de recette ici.</p>}
        {aCocher.map(r => (
          <LigneListe key={r.id} nom={r.nom} foodCost={r.foodCost} detail={detailRecette(r)} coche={recSel.isSelected(r.id)} onCoche={() => recSel.toggle(r.id)} />
        ))}
      </div>
    </>
  );

  return (
    <div className="chf-page">
      <EcranTache
        titre={seulAuTelephone ? (platOuvert || recetteOuverte).nom : 'Chiffrage'}
        etat={saveStatus === 'saving' ? 'Enregistrement…' : saveStatus === 'saved' ? 'Enregistré'
          : !seulAuTelephone ? 'Comparez vos coûts, vos prix de vente et vos marges.' : platOuvert ? lignePlat : detailRecette(recetteOuverte)}
        onRetour={seulAuTelephone ? fermer : onRetour}
        retour={seulAuTelephone ? 'Toute la liste' : 'Retour'}
        actions={!recSel.active && !seulAuTelephone && (
          <BoutonActions
            id="chiffrage-gerer"
            label="Gérer"
            style={st.secondaire}
            titre="Gérer le chiffrage"
            sections={[{ items: [
              { titre: 'Sélectionner des recettes', detail: isConsultant ? 'Pour les exporter en Excel, les cacher ou les transférer.' : 'Pour les exporter en Excel.', onClick: () => { setChoix(null); recSel.enter(); } },
              reviewCount > 0 && { titre: 'Confirmer des produits', detail: 'Vérifiez ces ingrédients. Le lien proposé avec votre catalogue reste à confirmer.', onClick: () => setShowMatchReview(true) },
              unlinkedCount > 0 && { titre: 'Relier les ingrédients au catalogue', detail: 'Leur prix suivra celui du catalogue.', onClick: () => setShowBulkLinker(true) },
            ].filter(Boolean) }]}
          />
        )}
      />
      {saveStatus === 'error' && <p className="phrase" data-ton="danger" role="alert">{saveError}</p>}
      {reviewCount > 0 && !recSel.active && !seulAuTelephone && (
        <div className="bandeau-alerte no-print">
          <span><span>Produits du catalogue à confirmer :</span> <N>{reviewCount}</N></span>
          <Btn onClick={() => setShowMatchReview(true)}>Vérifier</Btn>
        </div>
      )}
      {recSel.active ? <div className="pile">{selection}</div>
        : isMobile ? <div className="pile">{ouvert ? detail : liste}</div>
          : <div className="chf-corps">{liste}{detail}</div>}

      {showBulkLinker && (
        <BulkProductLinker
          recettes={recettesEtab}
          catalogue={catalogue}
          catalogueEtat={catalogueEtat}
          legacySB={legacySB}
          etabId={etabId}
          onClose={() => setShowBulkLinker(false)}
          onDone={async () => {
            try {
              const [recs, ps] = await Promise.all([
                legacySB.db.listRecettes(etabId),
                legacySB.db.listProduits(etabId, { strict: true }),
              ]);
              if (Array.isArray(recs)) setRecettes(recs);
              if (Array.isArray(ps)) setCatalogue(ps);
            } catch (e) { /* le realtime rafraîchira les listes */ }
          }}
        />
      )}
      {showMatchReview && (
        <AmbiguousMatchReview
          recettes={recettesEtab}
          catalogue={catalogue}
          catalogueEtat={catalogueEtat}
          legacySB={legacySB}
          avecIA={isConsultant}
          onClose={() => setShowMatchReview(false)}
          onResolved={async () => {
            try {
              const recs = await legacySB.db.listRecettes(etabId);
              setRecettes(Array.isArray(recs) ? recs : []);
            } catch (e) { /* le realtime rafraîchira la liste */ }
          }}
        />
      )}
      {/* ─── Modale transfert de la sélection vers un autre établissement ─── */}
      {bulkTransferOpen && (
        <EtablissementTransferModal
          recettes={recettesEtab.filter(r => recSel.ids.has(r.id))}
          etablissements={etablissementsCibles}
          sourceNom={etablissement?.nom || ''}
          loadRecettesCible={(id) => legacySB.db.listRecettes(id, { strict: true })}
          busy={recBulkBusy}
          onConfirm={transfererRecettesSelection}
          onClose={() => setBulkTransferOpen(false)}
        />
      )}
    </div>
  );
};

export default Chiffrage;
