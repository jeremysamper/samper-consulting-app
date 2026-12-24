import React from 'react';
import DebouncedField from '../../../components/ui/DebouncedField.jsx';
import { Anneau, Etat } from '../../../components/ui/index.jsx';
import { st } from '../../../components/ui/Fenetres.jsx';
import { describePrixIngredient } from '../../../services/prixResolution.js';
import { chiffrerFiche, motFoodCost, niveauFoodCost } from '../../../utils/chiffrage.js';
import { fmtQte } from '../../../utils/echelleRecette.js';
import { prixAffiche, prixALUnite } from '../../catalogue/prixAffiche.js';

// Pièces de l'écran Chiffrage (Chiffrage.jsx) : elles montrent, l'écran calcule
// et écrit. Les seuils du food cost viennent de niveauFoodCost, l'écran ne
// choisit que ses jetons.

const TON = { succes: 'success', alerte: 'warning', danger: 'danger' };
const ANNEAU = { succes: 'var(--success-strong)', alerte: 'var(--warning-strong)', danger: 'var(--danger-strong)' };

export const N = ({ children }) => <span data-no-translate="">{children}</span>;
export const chf = (n) => `CHF ${(Number(n) || 0).toFixed(2)}`;
const pct = (n) => `${n.toFixed(1)} %`;

// Un food cost bon se lit sans marque : seuls ceux à revoir portent leur point.
export function FoodCost({ valeur }) {
  const niveau = niveauFoodCost(valeur);
  if (!niveau) return null;
  const chiffre = <N>{pct(valeur)}</N>;
  return niveau === 'succes' ? chiffre : <Etat ton={TON[niveau]} title={motFoodCost(valeur)}>{chiffre}</Etat>;
}

// Une ligne de la liste : un plat ou une recette, son détail, son food cost.
export function LigneListe({ nom, detail, foodCost, choisie, onClick, coche, onCoche }) {
  const contenu = (
    <>
      <span className="rangee-corps">
        <span><span className="rangee-titre chf-nom">{nom}</span></span>
        {detail && <span className="rangee-detail">{detail}</span>}
      </span>
      <span className="rangee-droite"><FoodCost valeur={foodCost} /></span>
    </>
  );
  if (onCoche) {
    return <label className="chf-ligne"><input type="checkbox" checked={coche} onChange={onCoche} />{contenu}</label>;
  }
  return <button type="button" className="chf-ligne" aria-pressed={choisie} onClick={onClick}>{contenu}</button>;
}

// Le bandeau de chiffres : le prix s'y écrit, le reste s'en déduit.
//   prix : celui qui sert au calcul ; onPrix reçoit le prix écrit
export function Chiffres({ cle, prix, cout, foodCost, onPrix, note = null }) {
  const niveau = niveauFoodCost(foodCost);
  const marge = prix > 0 && cout != null ? prix - cout : null;
  return (
    <section className="bandeau ton-ciel chf-chiffres">
      <label>
        <span>Prix de vente</span>
        <span className="chf-valeur">
          <DebouncedField
            key={cle} type="number" min="0" step="0.10" inputMode="decimal" placeholder="0.00" style={st.champ}
            value={prix > 0 ? prix : ''} onCommit={onPrix}
          />
          <span>CHF</span>
        </span>
        <span>{note || 'TVA comprise'}</span>
      </label>
      <div>
        <span>Food cost</span>
        {niveau ? (
          <>
            <span className="chf-valeur">
              <Anneau part={Math.min(1, foodCost / 100)} couleur={ANNEAU[niveau]} piste="var(--surface)" taille={34} />
              <span className="chf-nombre" data-no-translate="">{pct(foodCost)}</span>
            </span>
            <span>{motFoodCost(foodCost)}</span>
          </>
        ) : <span style={{ paddingTop: 10 }}>{prix > 0 ? 'Ajoutez une recette à ce plat.' : 'Écrivez un prix de vente.'}</span>}
      </div>
      {cout != null && (
        <div>
          <span>Coût d'une portion</span>
          <span className="chf-valeur"><span className="chf-nombre" data-no-translate="">{chf(cout)}</span></span>
        </div>
      )}
      {marge != null && (
        <div>
          <span>Marge par portion</span>
          <span className="chf-valeur"><span className="chf-nombre" data-no-translate="" style={marge < 0 ? { color: 'var(--danger-text)' } : undefined}>{chf(marge)}</span></span>
        </div>
      )}
    </section>
  );
}

// Le prix d'une ligne sans produit du catalogue s'écrit à l'unité de vente
// (au kilo, au litre), comme au catalogue ; la fiche le garde par son unité.
function PrixALaMain({ ing, onPrix }) {
  const { valeur: facteur, unite } = prixALUnite(1, ing.unite) || { valeur: 1, unite: ing.unite };
  const affiche = Number(((Number(ing.prixUnit) || 0) * facteur).toPrecision(8));
  return (
    <label className="chf-main">
      <DebouncedField
        type="number" min="0" step="0.05" inputMode="decimal" placeholder="0.00" style={st.champ} value={affiche || ''}
        // Un champ quitté sans changement n'écrit rien : la conversion aller et
        // retour peut différer d'un dernier chiffre.
        onCommit={(v) => { if ((Number(v) || 0) !== affiche) onPrix(ing.id, Number(((Number(v) || 0) / facteur).toPrecision(10))); }}
      />
      <span><span>CHF par</span> <N>{unite || 'unité'}</N></span>
    </label>
  );
}

// Les ingrédients d'une recette : quantité (elle se change dans la recette),
// prix (écrit ici quand il ne vient pas du catalogue) et coût.
export function Ingredients({ recette, produitIndex, onPrix }) {
  const lignes = recette.ingredients || [];
  if (!lignes.length) return <p className="phrase">Cette recette n'a pas encore d'ingrédient.</p>;
  const portions = Number(recette.portions) || 0;
  return (
    <div className="bandes">
      {lignes.map((ing) => {
        // Le prix retenu pour le coût : sur une ligne reliée il vient du
        // catalogue et ne s'écrit pas ici.
        const info = describePrixIngredient(ing, produitIndex);
        return (
          <div key={ing.id} className="chf-ing">
            <span className="rangee-corps">
              <span className="rangee-titre">{ing.nom || 'Sans nom'}</span>
              {!ing.produitId && ing.needsReview && <Etat ton="warning">produit à confirmer</Etat>}
              {info.source === 'incompatible' && (
                <Etat ton="warning"><span>Le catalogue compte ce produit en</span> <N>{info.produit?.uniteRef}</N>. <span>Écrivez son prix ici.</span></Etat>
              )}
              {!(info.prix > 0) && <Etat ton="danger">sans prix</Etat>}
            </span>
            <span className="chf-quantite" data-no-translate="">{fmtQte(Number(ing.quantite) || 0)} {ing.unite}</span>
            <span className="chf-prix">
              {info.source === 'catalogue' ? <N>{prixAffiche(info.prix, ing.unite)}</N> : <PrixALaMain key={`${recette.id}:${ing.id}`} ing={ing} onPrix={onPrix} />}
            </span>
            <span className="chf-cout" data-no-translate="">{chf((Number(ing.quantite) || 0) * info.prix)}</span>
          </div>
        );
      })}
      <div className="chf-ing chf-total">
        <span className="rangee-corps"><span className="rangee-titre">Coût de la recette</span></span>
        <span className="chf-quantite">{portions > 0 && <><N>{portions}</N> <span>{portions > 1 ? 'portions' : 'portion'}</span></>}</span>
        <span className="chf-prix" />
        <span className="chf-cout" data-no-translate="">{chf(chiffrerFiche(recette, produitIndex).coutMatiere)}</span>
      </div>
    </div>
  );
}
