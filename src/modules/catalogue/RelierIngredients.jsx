import React from 'react';
import { ChevronDown } from 'lucide-react';
import { supabase } from '../../services/supabase.js';
import { dbService } from '../../services/dbService.js';
import { notify } from '../../components/toast/index.js';
import { Btn, Etat, Panneau } from '../../components/ui/index.jsx';
import {
  collectIngredientGroups, detectPerteDePrix, detectUniteSansPrix, matchGroup, MOT_PRIX_NUL, MOT_SANS_CONVERSION,
} from '../consultant-tools/bulkLinkLogic.js';
import CataloguePicker from '../recettes/editeur/CataloguePicker.jsx';
import { applyProductToIngredient, resolvePrixProduit } from '../../services/prixResolution.js';
import { propositionsUtiles } from '../../services/recipeProductMatching.js';

// ─────────────────────────────────────────────────────────────────────────────
// « Relier les ingrédients » (plan 15, lot 4) : les lignes de fiches sans
// produit du catalogue, regroupées par nom (« Échalote » et « échalotes »
// ensemble) et triées par fréquence. Un produit n'est choisi d'avance que s'il
// porte le même nom ; les autres propositions viennent en tête de la loupe, et
// c'est la personne qui choisit : un geste relie toutes les lignes du groupe,
// par recettes_relier_ingredients. La fonction ne réécrit que ces lignes (prix
// et unité calculés ici), le reste des fiches est gardé, et une ligne renommée
// depuis la lecture est laissée. Elle ajoute les allergènes du produit à la fiche.
// ─────────────────────────────────────────────────────────────────────────────

// Une maison compte plus de mille noms et huit cents produits : les noms
// s'affichent par tranches, et la liste des produits ne s'ouvre que pour un nom.
const TRANCHE = 50;

// Suggestions gardées sur les lignes à l'import des fiches, par ligne.
function suggestionsEnBase(recettes) {
  const parLigne = new Map();
  recettes.forEach((r) => (r.ingredients || []).forEach((ing) => {
    if (ing?.id && Array.isArray(ing.matchSuggestions)) parLigne.set(ing.id, ing.matchSuggestions);
  }));
  return parLigne;
}

export function useGroupesARelier(etabId, produits) {
  const [etat, setEtat] = React.useState({ status: 'loading', recettes: [] });
  const relire = React.useCallback(async () => {
    const db = dbService.getDb();
    if (!etabId || !db) return;
    try {
      const recettes = await db.listRecettes(etabId, { strict: true });
      setEtat({ status: 'ready', recettes: (recettes || []).filter((r) => r.statut !== 'archivée') });
    } catch (e) {
      console.error('[catalogue] fiches à relier', e);
      setEtat((x) => ({ ...x, status: 'error' }));
    }
  }, [etabId]);
  React.useEffect(() => { relire(); }, [relire]);
  const groupes = React.useMemo(() => {
    if (etat.status !== 'ready') return [];
    const enBase = suggestionsEnBase(etat.recettes);
    return collectIngredientGroups(etat.recettes, produits).groups
      .map((g) => {
        const m = matchGroup(g, produits);
        const propositions = m.product ? [] : propositionsUtiles(g.nom, produits, g.occurrences.flatMap((o) => enBase.get(o.ingId) || []), g.occurrences.map((o) => o.unite));
        return { ...m, proposeId: m.product?.id || null, propositions: propositions.map((s) => s.product), occurrences: g.occurrences.filter((o) => o.ingId) };
      })
      .filter((g) => g.statut !== 'exclu' && g.occurrences.length > 0);
  }, [etat, produits]);
  return { status: etat.status, groupes, relire };
}

export default function RelierIngredients({ etablissement, produits }) {
  const etabId = etablissement?.id || null;
  const { status, groupes, relire } = useGroupesARelier(etabId, produits);
  const [choix, setChoix] = React.useState({}); // clé du groupe -> produit choisi
  const [enCours, setEnCours] = React.useState(null);
  const [montres, setMontres] = React.useState(TRANCHE);
  const [ouvert, setOuvert] = React.useState(null); // groupe dont on choisit le produit
  const produitChoisi = (g) => produits.find((p) => p.id === (choix[g.key] ?? g.proposeId)) || null;

  const relier = async (g) => {
    const produit = produitChoisi(g);
    if (!produit) { notify('Choisissez le produit du catalogue.', 'warning'); return; }
    setEnCours(g.key);
    // Un produit sans prix laisse à la fiche celui qu'elle portait.
    const aUnPrix = resolvePrixProduit(produit) > 0;
    const liens = g.occurrences.map((o) => {
      const relie = applyProductToIngredient({ unite: o.unite }, produit);
      // L'unité lue à l'ouverture a pu changer depuis, avec sa quantité : elle ne
      // part que pour une ligne qui n'en a pas.
      return { recette_id: o.recetteId, ingredient_id: o.ingId, nom: o.nom, ...(o.unite ? {} : { unite: relie.unite }), ...(aUnPrix ? { prix_unit: relie.prixUnit } : {}) };
    });
    const { data, error } = await supabase.rpc('recettes_relier_ingredients', { p_produit_id: produit.id, p_liens: liens });
    setEnCours(null);
    if (error) {
      console.error('[catalogue] relier', error);
      notify(String(error.code) === '42501' ? 'Votre rôle ne permet pas de modifier les fiches.' : "Nous n’avons pas pu relier les lignes. Réessayez dans un instant.", 'error');
      return;
    }
    const r = Array.isArray(data) ? data[0] : data;
    const n = Number(r?.relies ?? liens.length);
    if (n < Number(r?.attendus ?? liens.length)) notify("Des lignes ont changé entre-temps, elles n’ont pas été reliées. La liste est relue.", 'warning');
    if (n > 0) notify(`${n} ${n > 1 ? 'lignes reliées' : 'ligne reliée'} à ${produit.nom}.`, 'success');
    relire();
  };

  if (status === 'loading') return <Panneau><div style={st.vide}>Chargement…</div></Panneau>;
  if (status === 'error') return <Panneau style={st.carteVide}><div style={st.vide}>Nous n’avons pas pu récupérer les fiches.</div><Btn variant="ghost" onClick={relire}>Réessayer</Btn></Panneau>;
  if (groupes.length === 0) return <Panneau><div style={st.vide}>Toutes les lignes des fiches sont reliées au catalogue.</div></Panneau>;

  return (
    <div className="bandes" data-relier-ingredients="">
      {groupes.slice(0, montres).map((g, i) => {
        const produit = produitChoisi(g);
        const sansPrix = detectPerteDePrix(g, produit);
        const idNom = `relier-${i}`;
        return (
          <div key={g.key} style={st.ligne} data-groupe-a-relier="">
            <div style={st.colNom}>
              <div id={idNom} style={st.nom}><span data-no-translate="">{g.nom}</span></div>
              <div style={st.detail}>
                <span data-no-translate="">{g.occurrences.length}</span> {g.occurrences.length > 1 ? 'lignes' : 'ligne'} dans <span data-no-translate="">{g.nbRecettes}</span> {g.nbRecettes > 1 ? 'fiches' : 'fiche'}
              </div>
            </div>
            <button type="button" id={`${idNom}-choix`} style={st.choix} aria-haspopup="dialog" aria-labelledby={`${idNom} ${idNom}-choix`} onClick={() => setOuvert(g)}>
              {produit ? <span style={st.produit} data-no-translate="">{produit.nom}</span> : <span style={{ ...st.produit, color: 'var(--text2)' }}>Choisir un produit</span>}
              <ChevronDown size={18} strokeWidth={1.75} aria-hidden="true" style={{ flexShrink: 0, color: 'var(--text2)' }} />
            </button>
            <Btn disabled={!produit || enCours === g.key} onClick={() => relier(g)}>
              <span style={st.relier}>Relier <span data-no-translate="">{g.occurrences.length}</span> {g.occurrences.length > 1 ? 'lignes' : 'ligne'}</span>
            </Btn>
            {sansPrix && <div style={st.mot}><Etat ton="warning">{MOT_PRIX_NUL}</Etat></div>}
            {!sansPrix && detectUniteSansPrix(g, produit) && <div style={st.mot}>{MOT_SANS_CONVERSION}</div>}
          </div>
        );
      })}
      {groupes.length > montres && (
        <div style={st.suite}><Btn onClick={() => setMontres((n) => n + TRANCHE)}>Voir plus</Btn></div>
      )}
      {ouvert && (
        <CataloguePicker
          catalogue={produits}
          propositions={ouvert.propositions}
          onClose={() => setOuvert(null)}
          onChoisir={(p) => { setChoix((c) => ({ ...c, [ouvert.key]: p.id })); setOuvert(null); }}
        />
      )}
    </div>
  );
}

const st = {
  carteVide: { padding: 24, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 },
  ligne: { display: 'flex', alignItems: 'center', gap: '4px 16px', paddingBlock: 10, flexWrap: 'wrap' },
  colNom: { flex: '1 1 180px', minWidth: 0 },
  nom: { fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text)' },
  detail: { fontSize: 'var(--t1)', color: 'var(--text2)', marginTop: 2 },
  choix: { flex: '1 1 200px', minWidth: 0, minHeight: 44, padding: '0 10px', display: 'flex', alignItems: 'center', gap: 8, textAlign: 'left', cursor: 'pointer', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)', borderRadius: 'var(--r)', background: 'var(--surface)', color: 'var(--text)', fontFamily: 'var(--font)', fontSize: 'var(--t2)' },
  produit: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  // Une largeur commune : les champs de toutes les lignes restent alignés.
  relier: { minWidth: 104, textAlign: 'right' },
  mot: { flex: '1 0 100%', fontSize: 'var(--t1)', color: 'var(--text2)' },
  suite: { paddingBlock: 10, display: 'flex' },
  vide: { padding: 24, textAlign: 'center', color: 'var(--text3)', fontSize: 'var(--t2)' },
};
