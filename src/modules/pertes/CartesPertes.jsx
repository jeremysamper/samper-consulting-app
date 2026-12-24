import React from 'react';
import { Rangee } from '../../components/ui/index.jsx';
import { BandeCouleurs, CarteCouleur } from '../../components/ui/Couleurs.jsx';
import { Fenetre } from '../../components/ui/Fenetres.jsx';
import { septJoursPertes } from './calculPertes.js';

// ─────────────────────────────────────────────────────────────────────────────
// Rangée de couleur de l'écran Pertes. Elle ne lit rien de plus que l'écran :
// les pertes déjà chargées et filtrées par Pertes.jsx, comptées par
// calculPertes.js. Les montants en CHF existaient déjà ici, sous le même droit.
//
//   jaune  la valeur des sept derniers jours, en barres
//   blanc  le registre affiché : déclarations, à valider, première catégorie
//   bleu   la répartition par catégorie : les trois premières et le reste ; la
//          flèche ouvre la liste entière, avec les montants
//
// Sans perte valorisée, il ne reste que la carte blanche ; sans aucune perte,
// rien n'est rendu.
// ─────────────────────────────────────────────────────────────────────────────

const montant = (v) => Number(v || 0).toFixed(2);
const chf = (v) => `CHF ${montant(v)}`;

// Couleurs de série (app.css, miroir PDF présent), une par catégorie.
const SERIES = ['var(--serie-1)', 'var(--serie-2)', 'var(--serie-3)', 'var(--serie-4)', 'var(--serie-5)', 'var(--serie-6)'];
const EN_VUE = 3;

export function CouleursPertes({ pertes, aujourdhui, totalValeur, periode, declarations, nonValidees, parCategorie }) {
  const [detail, setDetail] = React.useState(false);
  if (!declarations && !nonValidees) return null;
  const jours = septJoursPertes(pertes, aujourdhui);
  const semaine = jours.reduce((a, j) => a + j.valeur, 0);
  const categories = Object.entries(parCategorie || {}).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const part = (v) => `${Math.round((v / totalValeur) * 100)} %`;
  // Une seule catégorie de plus que les trois en vue s'écrit à son nom.
  const enVue = categories.length <= EN_VUE + 1 ? categories.length : EN_VUE;
  const reste = categories.slice(enVue).reduce((a, [, v]) => a + v, 0);
  const parts = [
    ...categories.slice(0, enVue).map(([nom, v], i) => ({ id: nom, valeur: v, texte: part(v), mot: nom, couleur: SERIES[i] })),
    ...(reste > 0 ? [{ id: 'reste', valeur: reste, texte: part(reste), mot: 'Autres catégories', couleur: SERIES[5] }] : []),
  ];
  const mois = periode ? <span data-no-translate="">{periode.charAt(0).toUpperCase() + periode.slice(1)}</span> : null;
  return (
    <>
      <BandeCouleurs className="pertes-couleurs" data-pertes-couleurs="">
        {totalValeur > 0 && (
          <CarteCouleur
            data-carte="sept-jours" ton="soleil" titre="Sept derniers jours" sous="Valeur des pertes, en CHF" valeur={montant(semaine)} unite="au total"
            vide={semaine > 0 ? null : 'Vous n’avez aucune perte depuis sept jours.'}
            barres={{
              valeurs: jours.map((j) => Math.round(j.valeur)),
              libelles: jours.map((j, i) => (i === jours.length - 1 ? 'Auj.' : `${j.date.slice(8, 10)}.${j.date.slice(5, 7)}`)),
              fort: jours.length - 1,
            }}
          />
        )}
        <CarteCouleur
          data-carte="registre" titre="Registre des pertes" sous={mois} valeur={declarations} unite={declarations > 1 ? 'déclarations' : 'déclaration'}
          lignes={[
            { id: 'attente', titre: 'À valider', droite: nonValidees },
            ...(categories.length ? [{ id: 'premiere', titre: categories[0][0], detail: 'Première catégorie de perte', droite: chf(categories[0][1]) }] : []),
          ]}
        />
        {totalValeur > 0 && (
          <CarteCouleur
            data-carte="repartition" ton="ciel" titre="Par catégorie" sous={mois ? <>{mois}, <span>en CHF</span></> : 'En CHF'} valeur={montant(totalValeur)} unite="au total" arc={{ parts, total: totalValeur }}
            onOuvrir={() => setDetail(true)} libelleOuvrir="Voir toutes les catégories"
          />
        )}
      </BandeCouleurs>
      {detail && (
        <Fenetre id="pertes-categories" titre="Pertes par catégorie" sousTitre={<><span data-no-translate="">{chf(totalValeur)}</span> <span>au total</span></>} onClose={() => setDetail(false)}>
          <div className="fenetre-bandes">
            <div className="bandes">
              {categories.map(([nom, v]) => <Rangee key={nom} titre={nom} detail={<span data-no-translate="">{part(v)}</span>} droite={<span data-no-translate="" style={{ fontFamily: 'var(--font-num)' }}>{chf(v)}</span>} />)}
            </div>
          </div>
        </Fenetre>
      )}
    </>
  );
}
