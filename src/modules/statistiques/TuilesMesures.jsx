import { Marqueur, Valeur } from './Graphique.jsx';
import { Ecart } from './ChiffresDenses.jsx';
import { verdictObjectif } from './objectifs.js';

// ─────────────────────────────────────────────────────────────────────────────
// Tuiles de chiffres sous le graphique principal : les mesures tracées, puis
// leurs voisines de la même famille, quatre au plus. Chaque tuile dit la valeur
// de la période (celle de la fonction d'origine, comme la légende), son écart
// quand une comparaison est choisie, et l'allure de la série en petites barres
// muettes. Un toucher trace cette mesure seule ; celle qu'on trace est en jaune,
// son nom souligné. Cases jointives, de toute la largeur (statistiques.css).
// Aucun calcul ici : chaque série vient de composer() (composition.js).
// Une valeur absente n'est jamais tracée à zéro : sa barre manque (D9).
// ─────────────────────────────────────────────────────────────────────────────

const estNombre = (v) => typeof v === 'number' && Number.isFinite(v);

// Au-delà, les barres seraient plus fines qu'un trait : la tuile reste sans.
const MAX_BARRES = 62;

const st = {
  barres: { display: 'flex', alignItems: 'stretch', gap: 2, height: 40, marginTop: 8 },
  colonne: { flex: '1 1 0', minWidth: 0, position: 'relative' },
};

function PetitesBarres({ valeurs }) {
  const nombres = valeurs.filter(estNombre);
  if (!nombres.length || valeurs.length > MAX_BARRES) return null;
  const haut = Math.max(0, ...nombres);
  const bas = Math.min(0, ...nombres);
  const etendue = haut - bas;
  if (!(etendue > 0)) return null;
  let dernier = -1;
  valeurs.forEach((v, i) => { if (estNombre(v)) dernier = i; });
  return (
    <span style={st.barres} aria-hidden="true" data-stat-tuile-barres="">
      {valeurs.map((v, i) => {
        if (!estNombre(v)) return <span key={i} style={st.colonne} />;
        const de = Math.min(v, 0);
        const a = Math.max(v, 0);
        return (
          <span key={i} style={st.colonne}>
            <span style={{
              position: 'absolute', left: 0, right: 0, bottom: `${((de - bas) / etendue) * 100}%`, height: `${Math.max(((a - de) / etendue) * 100, 2)}%`,
              background: i === dernier ? 'var(--accent-encre)' : 'var(--stat-barre)', borderRadius: 2,
            }} />
          </span>
        );
      })}
    </span>
  );
}

// Objectif de la mesure (Réglages > Objectifs) : sa valeur, et pour un coût
// le verdict sur la période, dit en mots avec un point de couleur.
function LigneObjectif({ objectif, total, unite }) {
  const verdict = verdictObjectif(total, objectif);
  return (
    <span className="etat" data-ton={verdict ? (verdict === 'atteint' ? 'success' : 'danger') : undefined} data-sans-point={verdict ? undefined : ''} data-stat-tuile-objectif={verdict || 'rappel'}>
      <span>
        <span>Objectif</span> <span data-no-translate><Valeur v={objectif.valeur} unite={unite} /></span>
        {objectif.parMois && <> <span>par mois</span></>}
        {verdict === 'atteint' && <> <span>atteint</span></>}
        {verdict === 'manque' && <> <span>{objectif.sens === 'bas' ? 'dépassé' : 'pas atteint'}</span></>}
      </span>
    </span>
  );
}

//   tuiles : [{ id, libelle, unite, total, totalComparaison, ecart, valeurs,
//              tracee, rang, objectif }], rendues par Statistiques.jsx
//   colonnes : 2 ou 4, selon la largeur du module
export default function TuilesMesures({ tuiles, colonnes = 4, libelleComparaison = '', onChoisir }) {
  if (!tuiles || !tuiles.length) return null;
  return (
    <section className="no-print stat-tuiles" style={{ '--n': Math.min(colonnes, tuiles.length) }} data-front={colonnes} data-stat-tuiles="">
      {tuiles.map((t) => (
        <button
          key={t.id}
          type="button"
          className={`stat-tuile${t.tracee ? ' ton-soleil' : ''}`}
          data-stat-tuile={t.id}
          aria-pressed={t.tracee}
          onClick={() => onChoisir(t.id)}
        >
          <span className="stat-tuile-nom">
            {t.tracee && t.rang != null && tuiles.filter((x) => x.tracee).length > 1 ? <Marqueur rang={t.rang} /> : null}
            <span>{t.libelle}</span>
          </span>
          <span className="stat-tuile-chiffre"><Valeur v={t.total} unite={t.unite} /></span>
          {libelleComparaison && estNombre(t.totalComparaison) ? <span className="stat-note" data-no-translate><Ecart e={t.ecart} unite={t.unite} /></span> : null}
          {t.objectif && <LigneObjectif objectif={t.objectif} total={t.total} unite={t.unite} />}
          {t.couverture && estNombre(t.couverture.eligibles) && (
            // Durée mesurée sur une partie des lignes seulement : combien.
            <span className="stat-note" data-stat-couverture="">
              <span data-no-translate>{t.couverture.mesurees ?? 0}</span> <span>sur</span>{' '}
              <span data-no-translate>{t.couverture.eligibles}</span> <span>plats mesurés</span>
            </span>
          )}
          <PetitesBarres valeurs={t.valeurs} />
        </button>
      ))}
    </section>
  );
}
