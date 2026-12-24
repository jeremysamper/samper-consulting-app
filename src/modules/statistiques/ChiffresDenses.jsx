// ─────────────────────────────────────────────────────────────────────────────
// Présentation dense (S3) : sous les graphiques, les valeurs d'une vue en
// lignes, une par mesure, avec la période comparée et l'écart. Elle porte plus
// de mesures qu'un graphique (D6 tient pour le graphique, pas pour ces lignes)
// et reprend d'un coup d'œil ce que montraient les écrans d'analyse partis.
// Aucun calcul ici : chaque ligne est la série d'une composition d'une seule
// mesure (composition.js), le total de la période et son écart compris.
// ─────────────────────────────────────────────────────────────────────────────

import { Fragment, useState } from 'react';
import { Btn, ChoixFiltre, Precisions, Rangee } from '../../components/ui/index.jsx';
import SearchToggle from '../../components/ui/SearchToggle.jsx';
import { makeSearchMatcher } from '../../utils/searchText.js';
import { Valeur } from './Graphique.jsx';
import { SANS_CHIFFRE, nombreDe } from './echelles.js';

const estNombre = (v) => typeof v === 'number' && Number.isFinite(v);

// Écart, comme le tableau : en points pour un pourcentage, sinon relatif.
export function Ecart({ e, unite }) {
  if (!e || e.valeur == null) return <span>{SANS_CHIFFRE}</span>;
  if (unite === 'pct') return <span>{e.valeur > 0 ? '+' : ''}{nombreDe(e.valeur, unite)} pts</span>;
  return <span>{e.pct == null ? SANS_CHIFFRE : `${e.pct > 0 ? '+' : ''}${nombreDe(e.pct, 'pct')} %`}</span>;
}

const NonLu = ({ onReessayer }) => <Btn onClick={onReessayer}>Non lu, réessayer</Btn>;

//   lignes : [{ id, libelle, phrase, unite, total, totalComparaison, ecart, etat, detail, aide }]
// Au pied, ce que compte chacune (la phrase du catalogue, D2), à ouvrir.
export default function ChiffresDenses({ lignes, libelleComparaison = '', explications = false, onReessayer }) {
  if (!lignes || !lignes.length) return null;
  const phrases = explications ? lignes.filter((l) => l.phrase) : [];
  return (
    <section className="groupe" data-stat-chiffres="">
      <div className="groupe-tete">
        <h2 className="groupe-titre">Chiffres de la période</h2>
        {libelleComparaison ? <span className="stat-note"><span>En petit :</span> <span>{libelleComparaison}</span></span> : null}
      </div>
      <div className="bandeau stat-chiffres">
        <div className={lignes.length > 1 ? 'deux-colonnes' : undefined}>
          {lignes.map((l) => (
            <Rangee
              key={l.id}
              data-stat-chiffre={l.id}
              titre={l.libelle}
              detail={!l.etat && l.aide ? <span data-stat-aide="">{l.aide.map((x, i) => <Fragment key={i}>{x}</Fragment>)}</span> : null}
              geste={l.etat === 'error' ? <NonLu onReessayer={onReessayer} /> : null}
              droite={l.etat ? (l.etat === 'loading' ? 'Lecture en cours' : null) : (
                <>
                  <span className="stat-valeur"><Valeur v={l.total} unite={l.unite} /></span>
                  {l.detail ? <span className="rangee-detail">{l.detail.jour ? <><span>{l.detail.jour}</span> </> : null}<span data-no-translate>{l.detail.date}</span></span> : null}
                  {libelleComparaison && estNombre(l.totalComparaison) ? (
                    <span className="rangee-detail" data-no-translate><Valeur v={l.totalComparaison} unite={l.unite} />, <Ecart e={l.ecart} unite={l.unite} /></span>
                  ) : null}
                </>
              )}
            />
          ))}
        </div>
      </div>
      {phrases.length ? (
        <Precisions data-stat-chiffres-phrases="">
          {phrases.map((l) => <p key={l.id}><strong style={{ fontWeight: 'var(--g3)' }}>{l.libelle}</strong> : <span>{l.phrase}</span></p>)}
        </Precisions>
      ) : null}
    </section>
  );
}

// Tableau dense (S3) : une ligne par catégorie (plat, fiche), une colonne par
// mesure, et la ligne d'ensemble ; toutes les catégories, lues telles quelles
// dans la ventilation ou les valeurs d'aujourd'hui de la fonction d'origine.
//   tableau : { rangs: [{ cle, libelle, brut }], colonnes: [{ id, libelle, unite, parCle, total, mot?, note? }],
//               libelleCategories, libelleTotal, choix: { cle, libelle, options, valeur } | null, etat }
// Une colonne peut qualifier ses chiffres : mot(valeur) → { texte, ton } écrit
// avant le chiffre (les chiffres restent alignés à droite), et note, la phrase
// écrite sous le tableau (le food cost : son niveau et la base de son calcul).
const MOT = { fontSize: 'var(--t2)', fontWeight: 'var(--g2)', marginRight: 8 };
const TONS = { succes: 'var(--success-text)', alerte: 'var(--warning-text)', danger: 'var(--danger-text)' };

// Cellule : un écart porte son signe ; une catégorie vendue seulement sur la
// période est « Nouveau », comme le classement d'origine.
function Cellule({ c, v, cle }) {
  if (c.nouveaux && cle != null && c.nouveaux.has(cle)) return <span>Nouveau</span>;
  const mot = c.mot && estNombre(v) ? c.mot(v) : null;
  return (
    <span>
      {mot ? <span style={{ ...MOT, color: TONS[mot.ton] }} data-stat-mot={mot.ton}>{mot.texte}</span> : null}
      {c.signe && estNombre(v) && v > 0 ? '+' : ''}<Valeur v={v} unite={c.unite} />
    </span>
  );
}

// Au-delà de huit lignes, une loupe filtre les catégories par leur nom, comme
// la recherche des écrans d'origine (makeSearchMatcher). Une longue liste montre
// ses premières lignes ; une recherche les montre toutes.
const SEUIL_RECHERCHE = 8;
const LIGNES_VISIBLES = 12;

export function TableauDense({ tableau, onChoix, onReessayer }) {
  const [recherche, setRecherche] = useState('');
  const [tout, setTout] = useState(false);
  if (!tableau) return null;
  const titre = tableau.titre ? <h2 className="groupe-titre" data-stat-tableau-titre={tableau.titre}>{tableau.titre}</h2> : <span />;
  if (tableau.etat) {
    return (
      <section className="groupe">
        <div className="groupe-tete">{titre}</div>
        {tableau.etat === 'error' ? <NonLu onReessayer={onReessayer} /> : <p className="phrase">Lecture en cours</p>}
      </section>
    );
  }
  const { colonnes, choix } = tableau;
  const notes = [...new Set(colonnes.map((c) => c.note).filter(Boolean))];
  const correspond = makeSearchMatcher(recherche);
  const trouves = tableau.rangs.filter((r) => correspond(String(r.libelle || '')));
  const rangs = tout || recherche.trim() ? trouves : trouves.slice(0, LIGNES_VISIBLES);
  return (
    <section className="groupe" data-stat-tableau-bloc={tableau.titre || ''}>
      <div className="groupe-tete">
        {titre}
        <span className="stat-outils">
          {choix && choix.options.length > 1 ? (
            <ChoixFiltre libelle={choix.libelle} valeur={choix.valeur || ''} onChange={(v) => onChoix(choix.cle, v)} options={choix.options.map((o) => ({ id: o.cle, label: o.libelle, brut: true }))} />
          ) : null}
          {tableau.rangs.length > SEUIL_RECHERCHE ? <SearchToggle value={recherche} onChange={setRecherche} placeholder="Rechercher…" /> : null}
        </span>
      </div>
      <div className="tableau stat-lignes" data-stat-tableau="">
        <table>
          <thead>
            <tr>
              <th>{tableau.libelleCategories}</th>
              {colonnes.map((c) => <th key={c.id} className="num">{c.libelle}</th>)}
            </tr>
          </thead>
          <tbody>
            {/* La ligne d'ensemble en tête, sous les intitulés : elle se lit
                sans faire défiler une longue liste. */}
            {colonnes.some((c) => estNombre(c.total)) ? (
              <tr className="total" data-stat-rang-total="">
                <td>{tableau.libelleTotal}</td>
                {colonnes.map((c) => <td key={c.id} className="num"><Cellule c={c} v={c.total} /></td>)}
              </tr>
            ) : null}
            {rangs.map((r) => (
              <tr key={r.cle} data-stat-rang={r.cle}>
                <td data-no-translate={r.brut && !r.parties ? true : undefined}>
                  {r.parties ? r.parties.map((x, k) => (typeof x === 'string' ? <Fragment key={k}>{x}</Fragment> : <span key={k} data-no-translate>{x.brut}</span>)) : r.libelle}
                </td>
                {colonnes.map((c) => <td key={c.id} className="num"><Cellule c={c} v={c.parCle.get(r.cle)} cle={r.cle} /></td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!recherche.trim() && trouves.length > LIGNES_VISIBLES ? (
        <div className="stat-suite">
          <Btn onClick={() => setTout((v) => !v)}>{tout ? 'Voir moins' : <span><span>Voir les</span> <span data-no-translate>{trouves.length}</span> <span>lignes</span></span>}</Btn>
        </div>
      ) : null}
      {notes.map((n) => <p key={n} className="phrase" data-stat-tableau-note="">{n}</p>)}
    </section>
  );
}
