import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Etat } from '../../../components/ui/index.jsx';
import PetitMot from '../../../components/ui/PetitMot.jsx';
import { ligneServieLe } from '../choixMenu.js';
import { chf } from '../facturation/calculs.js';
import { labelSection, rangSection } from '../typesGroupe.js';
import { joursDe } from './disponibilite.js';

// ─────────────────────────────────────────────────────────────────────────────
// Le prix des menus du type demandé, par personne et pour tout le groupe, sur le
// nombre ou sur la fourchette annoncée. Chacun se déplie sur ses
// plats, à lire au téléphone. Rien si la maison n'a écrit aucun prix, ou si le
// rôle ne les voit pas ; `tous` : le menu d'un groupe confirmé se choisit aussi
// sans son prix.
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
  if (!sections.length) return <p className="dmg-plats">Aucun plat dans ce menu.</p>;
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

export default function DemandePrix({ d, menus, onMenu, tous = false, voirPrix = true, prets = true }) {
  const [ouvert, setOuvert] = useState(null);
  const avecPrix = (m) => voirPrix && m.prixPax != null;
  const proposes = tous ? menus : menus.filter(avecPrix).sort((a, b) => a.prixPax - b.prixPax);
  if (!proposes.length) return null;
  const budget = budgetParPersonne(d);
  const jours = nbJours(d);
  const date = d.dates.length === 1 ? d.dates[0].date : null;
  return (
    <section className="dmg-prix" aria-labelledby="dmg-prix-titre">
      <h3 id="dmg-prix-titre">{proposes.some(avecPrix) ? 'Menus et prix' : 'Menu'}</h3>
      <ul>
        {proposes.map((m) => (
          <li key={m.numero} data-choisi={d.menuNumero === m.numero ? '' : undefined}>
            <button type="button" className="dmg-menu" aria-pressed={d.menuNumero === m.numero} onClick={() => onMenu(d.menuNumero === m.numero ? null : m.numero)}>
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
              {prets && date && (m.lignes.length > 0 || d.menuNumero === m.numero) && !servies(m, date).length ? <Etat ton="warning">{m.lignes.length ? 'Aucun plat à cette saison' : 'Menu à composer'}</Etat> : null}
              {budget && avecPrix(m) && m.prixPax > budget ? <Etat ton="warning">Au-dessus du budget</Etat> : null}
            </button>
            <button type="button" className="dmg-deplier" aria-expanded={ouvert === m.numero} aria-label="Voir les plats" title="Voir les plats" onClick={() => setOuvert(ouvert === m.numero ? null : m.numero)}>
              <ChevronDown size={20} strokeWidth={1.75} aria-hidden="true" />
            </button>
            {ouvert === m.numero && <Plats menu={m} date={date} />}
          </li>
        ))}
      </ul>
    </section>
  );
}
