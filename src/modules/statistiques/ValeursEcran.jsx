import { useState } from 'react';
import { Btn } from '../../components/ui/index.jsx';
import { zurichToday } from '../../utils/zurichTime.js';
import { libelleTranche } from './agregation.js';
import { SANS_CHIFFRE, libelleUnite, nombreDe } from './echelles.js';
import { Marqueur, NomSerie, Valeur } from './Graphique.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Les valeurs exactes de ce qui est tracé (D8), à l'écran. Une seule mesure :
// un mois se lit comme un calendrier, du lundi au dimanche, le meilleur jour en
// jaune ; des semaines ou des mois, en cases. Plusieurs mesures : un tableau,
// la période entière en tête. Une valeur d'aujourd'hui (marges, coûts) : un
// classement, du plus fort au plus faible ; une répartition sur la période, les
// mêmes lignes dans leur ordre.
//
// Le papier garde le tableau d'origine (TableauValeurs.jsx), caché à l'écran
// par statistiques.css : un export PDF n'a pas changé.
// Une tranche sans chiffre reste vide, jamais à zéro (D9).
// ─────────────────────────────────────────────────────────────────────────────

const estNombre = (v) => typeof v === 'number' && Number.isFinite(v);

const TITRES = { jour: 'Jour par jour', semaine: 'Semaine par semaine', mois: 'Mois par mois' };
const JOURS = ['lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'];
const LIGNES_VISIBLES = 12;

// Rang d'un jour ISO dans sa semaine, lundi en tête.
const rangJour = (iso) => (new Date(`${iso}T12:00:00Z`).getUTCDay() + 6) % 7;

function Suite({ tout, nombre, onClick }) {
  return (
    <div className="stat-suite">
      <Btn onClick={onClick}>{tout ? 'Voir moins' : <span><span>Voir les</span> <span data-no-translate>{nombre}</span> <span>lignes</span></span>}</Btn>
    </div>
  );
}

// Une mesure dans le temps, une case par tranche.
function Cases({ tableau, etroit }) {
  const c = tableau.colonnes[0];
  const { lignes, avecComparaison } = tableau;
  const parJour = lignes[0].tranche.pas === 'jour';
  const valeurs = lignes.map((l) => l.valeurs[0]);
  const connues = valeurs.filter(estNombre);
  const max = connues.length > 1 ? Math.max(...connues) : 0;
  const fort = max > 0 ? valeurs.indexOf(max) : -1;
  const aujourdhui = zurichToday();
  const debut = parJour ? rangJour(lignes[0].tranche.debut) : 0;
  // Les cases d'après le dernier jour : le bandeau de la semaine va au bout.
  const fin = parJour ? (7 - ((debut + lignes.length) % 7)) % 7 : 0;
  const court = etroit && parJour;
  return (
    <div className="stat-cal" data-pas={parJour ? 'jour' : 'autre'} data-stat-cases="">
      {parJour && <div className="stat-cal-tete" aria-hidden="true">{JOURS.map((j) => <span key={j}>{j}</span>)}</div>}
      <ul className="stat-cal-cases">
        {Array.from({ length: debut }, (_, i) => <li key={`vide-${i}`} className="stat-case" data-hors="" aria-hidden="true" />)}
        {lignes.map((l, i) => {
          const v = l.valeurs[0];
          return (
            <li key={l.tranche.cle} className="stat-case" data-fort={i === fort ? '' : undefined} data-aujourdhui={parJour && l.tranche.cle === aujourdhui ? '' : undefined}>
              <span className="stat-case-date" data-no-translate>{libelleTranche(l.tranche, { court: parJour })}</span>
              {estNombre(v) ? <span className="stat-case-valeur" data-no-translate>{nombreDe(v, c.unite, { court })}</span> : null}
              {avecComparaison && estNombre(l.avant[0]) ? <small data-no-translate>{nombreDe(l.avant[0], c.unite, { court })}</small> : null}
            </li>
          );
        })}
        {Array.from({ length: fin }, (_, i) => <li key={`suite-${i}`} className="stat-case" data-hors="" aria-hidden="true" />)}
      </ul>
    </div>
  );
}

// Plusieurs mesures : une ligne par tranche, la période entière en tête. Une
// tranche sans aucun chiffre n'a pas de ligne.
function Lignes({ tableau }) {
  const [tout, setTout] = useState(false);
  const { colonnes, lignes, periode, avecComparaison } = tableau;
  const pleines = lignes.filter((l) => l.valeurs.some(estNombre) || (avecComparaison && l.avant.some(estNombre)));
  const montrees = tout ? pleines : pleines.slice(0, LIGNES_VISIBLES);
  const cellule = (v, avant, c) => (
    <>
      <Valeur v={v} unite={c.unite} />
      {avecComparaison && estNombre(avant) ? <small><Valeur v={avant} unite={c.unite} /></small> : null}
    </>
  );
  return (
    <>
      <div className="tableau stat-lignes" data-stat-lignes="">
        <table>
          <thead>
            <tr>
              <th>{tableau.libelleCategories || 'Période'}</th>
              {colonnes.map((c) => <th key={c.id} className="num"><span className="stat-entete"><Marqueur rang={c.rang} /><NomSerie s={c} /></span></th>)}
            </tr>
          </thead>
          <tbody>
            {tableau.sansTotal ? null : (
              <tr className="total">
                <td>{tableau.etat ? tableau.libelleTotal || 'Ensemble' : 'Période entière'}</td>
                {colonnes.map((c, i) => <td key={c.id} className="num">{cellule(periode.valeurs[i], periode.avant[i], c)}</td>)}
              </tr>
            )}
            {montrees.map((l) => (
              <tr key={l.tranche.cle}>
                <td data-no-translate>{libelleTranche(l.tranche)}</td>
                {colonnes.map((c, i) => <td key={c.id} className="num">{cellule(l.valeurs[i], l.avant[i], c)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pleines.length > LIGNES_VISIBLES ? <Suite tout={tout} nombre={pleines.length} onClick={() => setTout((v) => !v)} /> : null}
    </>
  );
}

// Le nom, sa barre, son chiffre ; au pied, la ligne d'ensemble quand elle existe.
//   lignes : [{ cle, nom, v, avant, unite }] ; total : { nom, v, unite }
function Rangs({ lignes, total = null }) {
  const [tout, setTout] = useState(false);
  const max = Math.max(0, ...lignes.map((l) => (estNombre(l.v) ? l.v : 0)));
  const montrees = tout ? lignes : lignes.slice(0, LIGNES_VISIBLES);
  return (
    <div className="no-print" data-stat-classement="">
      <ul className="stat-rang">
        {montrees.map((l) => (
          <li key={l.cle} data-fort={l.fort ? '' : undefined}>
            <span className="stat-rang-nom">{l.nom}</span>
            <span className="stat-rang-piste" aria-hidden="true">{estNombre(l.v) && max > 0 ? <span style={{ width: `${Math.max(0, (l.v / max) * 100)}%` }} /> : null}</span>
            <span className="stat-rang-valeur">
              <Valeur v={l.v} unite={l.unite} />
              {estNombre(l.avant) ? <small><span>avant :</span> <Valeur v={l.avant} unite={l.unite} /></small> : null}
            </span>
          </li>
        ))}
        {total && estNombre(total.v) ? (
          <li className="stat-rang-total">
            <span className="stat-rang-nom">{total.nom}</span>
            <span aria-hidden="true" />
            <span className="stat-rang-valeur"><Valeur v={total.v} unite={total.unite} /></span>
          </li>
        ) : null}
      </ul>
      {lignes.length > LIGNES_VISIBLES ? <Suite tout={tout} nombre={lignes.length} onClick={() => setTout((v) => !v)} /> : null}
    </div>
  );
}

// Une valeur d'aujourd'hui par plat ou par fiche. Il tient lieu de graphique et
// de tableau à l'écran.
export function Classement({ tableau }) {
  const c = tableau.colonnes[0];
  const lignes = tableau.lignes
    .map((l) => ({ cle: l.tranche.cle, libelle: l.tranche.libelle, nom: <span data-no-translate>{l.tranche.libelle}</span>, v: l.valeurs[0], unite: c.unite }))
    .sort((a, b) => (estNombre(b.v) ? b.v : -Infinity) - (estNombre(a.v) ? a.v : -Infinity) || a.libelle.localeCompare(b.libelle, 'fr'));
  return <Rangs lignes={lignes} total={tableau.sansTotal ? null : { nom: tableau.libelleTotal || 'Ensemble', v: tableau.periode.valeurs[0], unite: c.unite }} />;
}

// Une répartition sur la période : les jours du lundi au dimanche, les services
// du midi au soir, le reste dans l'ordre reçu. La plus forte est en jaune.
const ORDRES = [
  ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'],
  ['Midi', 'Brunch', 'Soir'],
];
export function Repartition({ series }) {
  const ordre = ORDRES.find((o) => series.every((s) => o.includes(s.libelle)));
  const rangees = ordre ? [...series].sort((a, b) => ordre.indexOf(a.libelle) - ordre.indexOf(b.libelle)) : series;
  const max = Math.max(0, ...series.map((s) => (estNombre(s.total) ? s.total : 0)));
  return <Rangs lignes={rangees.map((s) => ({ cle: s.id, nom: <NomSerie s={s} />, v: s.total, avant: s.totalComparaison, unite: s.unite, fort: series.length > 1 && max > 0 && s.total === max }))} />;
}

export default function ValeursEcran({ tableau, libelleComparaison = '', etroit = false }) {
  const { colonnes, lignes, arrondis } = tableau;
  if (!colonnes.length || !lignes.length) return null;
  const pas = lignes[0].tranche.pas;
  const enCases = colonnes.length === 1 && Boolean(TITRES[pas]);
  const unite = enCases ? libelleUnite(colonnes[0].unite) : '';
  return (
    <section className="groupe no-print" data-stat-valeurs="">
      <div className="groupe-tete">
        <h2 className="groupe-titre">
          <span>{TITRES[pas] || 'Valeurs exactes'}</span>{unite ? <span>, <span>en</span> <span data-no-translate>{unite}</span></span> : null}
        </h2>
        {libelleComparaison && tableau.avecComparaison ? <span className="stat-note"><span>En petit :</span> <span>{libelleComparaison}</span></span> : null}
      </div>
      {enCases ? <Cases tableau={tableau} etroit={etroit} /> : <Lignes tableau={tableau} />}
      {arrondis.map((a) => (
        <p key={a.id} className="phrase">
          <span>Arrondi par taux :</span> <NomSerie s={a} /><span>, la somme des lignes diffère du total de</span>{' '}
          <span data-no-translate>{a.ecart == null ? SANS_CHIFFRE : nombreDe(Math.abs(a.ecart), a.unite)}</span>. <span>Le total est celui de l'écran d'origine.</span>
        </p>
      ))}
    </section>
  );
}
