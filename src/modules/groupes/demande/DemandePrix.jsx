import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Btn, Etat } from '../../../components/ui/index.jsx';
import PetitMot from '../../../components/ui/PetitMot.jsx';
import { ligneServieLe } from '../choixMenu.js';
import { chf } from '../facturation/calculs.js';
import { labelSection, metaType, rangSection } from '../typesGroupe.js';
import { joursDe } from './disponibilite.js';

// ─────────────────────────────────────────────────────────────────────────────
// Les menus du type demandé, leur prix par personne et pour tout le groupe, sur le
// nombre ou sur la fourchette annoncée. Chacun se déplie sur ses plats, à lire au
// téléphone. Ceux des autres types se prennent aussi : une fête d'entreprise au
// menu d'un mariage. Et un menu qui n'existe pas s'écrit dans le déroulé.
// ─────────────────────────────────────────────────────────────────────────────

// Un prix qui se dit : « 4'640 », et « 58.50 » quand il a des centimes.
const montant = (n) => chf(n).replace(/\.00$/, '');

// Un séminaire de trois jours : trois repas par personne.
const nbJours = (d) => (d.dates.length === 1 ? joursDe(d.dates[0]).length : 1);

// Le budget par personne et par jour : dit ainsi, ou le total partagé.
function budgetParPersonne(d) {
  if (!d.budget?.max) return null;
  if (d.budget.par !== 'total') return d.budget.max;
  return d.nbMax ? d.budget.max / d.nbMax / nbJours(d) : null;
}

// « 1'020 à 1'224 », sur la fourchette annoncée.
function EnTout({ d, prix, fois = 1 }) {
  return (
    <>
      {d.nbMin && d.nbMin !== d.nbMax && <><span data-no-translate="">{montant(prix * d.nbMin * fois)}</span> <PetitMot mot="a" /> </>}
      <span data-no-translate="">{montant(prix * d.nbMax * fois)}</span>
    </>
  );
}

const servies = (menu, date) => menu.lignes.filter((l) => !date || ligneServieLe(l, date));

function Plats({ menu, date }) {
  const par = new Map();
  servies(menu, date).forEach((l) => par.set(l.section, [...(par.get(l.section) || []), l]));
  const sections = [...par.entries()].sort((a, b) => rangSection(a[0]) - rangSection(b[0]));
  if (!sections.length) return <p className="dmg-plats">Vous n’avez aucun plat dans ce menu.</p>;
  return (
    <div className="dmg-plats">
      {sections.map(([section, lignes]) => (
        <p key={section}>
          <span>{labelSection(section)}</span>
          <span>{lignes.map((l, i) => <span key={l.id || i}>{l.libelle}{l.description ? <>, <span>{l.description}</span></> : null}</span>)}</span>
        </p>
      ))}
    </div>
  );
}

// Un menu, qu'il soit du type du groupe (`menuType` vide) ou d'un autre.
function Menus({ d, liste, menuType = null, avecPrix, prets, onMenu }) {
  const [ouvert, setOuvert] = useState(null);
  const budget = budgetParPersonne(d);
  const jours = nbJours(d);
  const date = d.dates.length === 1 ? d.dates[0].date : null;
  const estPris = (m) => d.menuNumero === m.numero && (d.menuType || null) === menuType;
  return (
      <ul>
        {liste.map((m) => (
          <li key={m.numero}>
            <button type="button" className="dmg-menu" aria-pressed={estPris(m)} onClick={() => onMenu(estPris(m) ? { menuNumero: null, menuType: null } : { menuNumero: m.numero, menuType })}>
              <span className="dmg-menu-nom">{m.nom || <><span>Menu n°</span><span data-no-translate="">{m.numero}</span></>}</span>
              {avecPrix(m) && (
                <span className="dmg-menu-prix">
                  <b data-no-translate="">{montant(m.prixPax)}</b> <span>CHF par personne</span>
                </span>
              )}
              {avecPrix(m) && d.nbMax ? (
                <span className="dmg-menu-total">
                  {jours > 1 && <><EnTout d={d} prix={m.prixPax} /> <span>CHF par jour</span>, </>}
                  <EnTout d={d} prix={m.prixPax} fois={jours} /> <span>CHF en tout</span>
                </span>
              ) : null}
              {prets && date && (m.lignes.length > 0 || estPris(m)) && !servies(m, date).length ? <Etat ton="warning">{m.lignes.length ? 'Vous n’avez aucun plat à cette saison.' : 'Menu à composer'}</Etat> : null}
              {budget && avecPrix(m) && m.prixPax > budget ? <Etat ton="warning">Au-dessus du budget</Etat> : null}
            </button>
            <button type="button" className="dmg-deplier" aria-expanded={ouvert === m.numero} aria-label="Voir les plats" title="Voir les plats" onClick={() => setOuvert(ouvert === m.numero ? null : m.numero)}>
              <ChevronDown size={20} strokeWidth={1.75} aria-hidden="true" />
            </button>
            {ouvert === m.numero && <Plats menu={m} date={date} />}
          </li>
        ))}
      </ul>
  );
}

// `choix` : { siens, parType: [{ type, menus }] }, voir menusProposes.js.
export default function DemandePrix({ d, choix, onMenu, onEcrire, voirPrix = true, prets = true }) {
  const { siens, parType } = choix;
  // Ouverts d'office quand le type n'a pas de menu, ou que le choix est ailleurs.
  const [deplie, setDeplie] = useState(null);
  const autres = deplie ?? (Boolean(d.menuType) || !siens.length);
  const avecPrix = (m) => voirPrix && m.prixPax != null;
  const trier = (liste) => [...liste].sort((a, b) => avecPrix(b) - avecPrix(a) || (avecPrix(a) ? a.prixPax - b.prixPax : 0) || a.numero - b.numero);
  const commun = { d, avecPrix, prets, onMenu };
  return (
    <section className="dmg-prix" aria-labelledby="dmg-prix-titre">
      <h3 id="dmg-prix-titre">{[siens, ...parType.map((x) => x.menus)].flat().some(avecPrix) ? 'Menus et prix' : 'Menu'}</h3>
      {siens.length > 0 && <Menus {...commun} liste={trier(siens)} />}
      {autres && parType.map((x) => (
        <div key={x.type} className="dmg-prix-type">
          <h4>{metaType(x.type).label}</h4>
          <Menus {...commun} liste={trier(x.menus)} menuType={x.type} />
        </div>
      ))}
      <div className="dmg-gestes">
        <Btn onClick={onEcrire}>Écrire un autre menu</Btn>
        {parType.length > 0 && siens.length > 0 && <Btn onClick={() => setDeplie(!autres)} aria-expanded={autres}>{autres ? 'Masquer les autres menus' : 'Menus des autres types'}</Btn>}
      </div>
    </section>
  );
}
