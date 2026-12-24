import { useState } from 'react';
import { Etat, NavPeriode } from '../../../components/ui/index.jsx';
import { useLangueAffichee } from '../../../components/ui/PetitMot.jsx';
import { jourEtMois, moisEnClair, periodeEnClair } from '../../../i18n/enClair.js';
import { metaType } from '../typesGroupe.js';
import { datesDeLaPeriode, datesVoisines, datesVoulues, etatAuCalendrier, joursDe, joursDuMois, lePire, moisDecale, sansReserve } from './disponibilite.js';
import { zurichAjouterJours } from '../../../utils/zurichTime.js';
import { JOURS_EN_BREF, jourSemaine, NOMS_JOURS } from './jours.js';
import { DateLue, JourLu } from './piecesDemande.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// « C'est libre le 12 juin ? » : la réponse pendant que le client parle. L'état
// de chaque date dont il est question, les places qui restent midi et soir, ce
// qui est déjà posé ce jour-là, les dates voisines quand elle est prise, et le
// mois entier. Jamais le nom d'un autre client : l'écran se tourne vers lui.
// ─────────────────────────────────────────────────────────────────────────────

const ETATS = {
  libre: { ton: 'success', mot: 'Libre' },
  occupe: { ton: 'info', mot: 'Possible' },
  option: { ton: 'warning', mot: 'Déjà gardée' },
  juste: { ton: 'warning', mot: 'Places insuffisantes' },
  complet: { ton: 'danger', mot: 'Complet' },
  ferme: { ton: 'danger', mot: 'Fermé' },
  passee: { ton: 'danger', mot: 'Date passée' },
};
export const motEtat = (jour) => (jour.connu || !['libre', 'occupe'].includes(jour.etat) ? ETATS[jour.etat] : { ton: 'neutre', mot: 'Lecture en cours' });

const nomType = (type) => (type ? metaType(type).label.toLowerCase() : 'groupe');

// Les places d'un service : ce qui est pris, ce groupe, ce qui reste.
function Service({ nom, chiffres, nb, vise }) {
  const { couverts, capacite, reste, manque } = chiffres;
  if (!capacite && !couverts) return null;
  const part = (n) => `${Math.min(100, (100 * n) / capacite)}%`;
  // Le service demandé compte ce groupe, dans la barre comme dans la phrase.
  const apres = vise && nb > 0 && !manque ? reste - nb : null;
  return (
    <div className="dmg-service" data-vise={vise ? '' : undefined}>
      <span>{nom}</span>
      {capacite ? (
        <span className="dmg-jauge" aria-hidden="true" data-manque={vise && manque ? '' : undefined}>
          <i style={{ width: part(couverts) }} />
          {vise && nb > 0 && <b style={{ width: part(Math.min(nb, reste)) }} />}
        </span>
      ) : null}
      {capacite ? (
        <span>
          {vise && manque > 0 && <><span data-no-translate="">{manque}</span> <span>{manque > 1 ? 'places manquantes' : 'place manquante'}</span></>}
          {apres > 0 && <><span data-no-translate="">{apres}</span> <span>{apres > 1 ? 'places restantes' : 'place restante'}</span></>}
          {apres === 0 && <span>Complet avec ce groupe</span>}
          {apres === null && !(vise && manque > 0) && (
            <><span data-no-translate="">{reste}</span> <span>{reste > 1 ? 'places libres sur' : 'place libre sur'}</span> <span data-no-translate="">{capacite}</span></>
          )}
        </span>
      ) : <span><span data-no-translate="">{couverts}</span> <span>{couverts > 1 ? 'couverts réservés' : 'couvert réservé'}</span></span>}
    </div>
  );
}

// Ce qui est déjà posé ce jour-là, sans dire chez qui.
function DejaLa({ jour }) {
  const lignes = [
    ...jour.groupes.map((g) => ({ ...g, option: false })),
    ...jour.options.map((g) => ({ ...g, option: true })),
  ];
  if (!lignes.length) return null;
  return (
    <ul className="dmg-deja">
      {lignes.map((g, i) => (
        <li key={i}>
          <span>{g.option ? 'Date gardée' : 'Déjà confirmé'}</span>
          <span> : </span>
          <span>{nomType(g.type)}</span>
          {g.nb ? <>, <span data-no-translate="">{g.nb}</span> <span>{g.nb > 1 ? 'personnes' : 'personne'}</span></> : null}
          , <span>{g.service === 'midi' ? 'à midi' : 'le soir'}</span>
        </li>
      ))}
    </ul>
  );
}

function BlocDate({ jour, nb }) {
  const m = motEtat(jour);
  return (
    <div className="dmg-jour" data-etat={jour.etat}>
      <div className="dmg-jour-tete">
        <h3><DateLue date={jour.date} /></h3>
        <Etat ton={m.ton}>{m.mot}</Etat>
      </div>
      {jour.ferme?.motif && <p className="dmg-motif" data-no-translate="">{jour.ferme.motif}</p>}
      {jour.connu && jour.etat !== 'passee' && !(jour.ferme && !jour.ferme.service) && (
        <div className="dmg-services">
          <Service nom="Midi" chiffres={jour.midi} nb={nb} vise={jour.service === 'midi'} />
          <Service nom="Soir" chiffres={jour.soir} nb={nb} vise={jour.service === 'soir'} />
        </div>
      )}
      <DejaLa jour={jour} />
    </div>
  );
}

// Un séjour de plusieurs jours : son état d'ensemble, puis les jours qui
// coincent.
function BlocJours({ jour, jours }) {
  const m = motEtat(lePire(jours));
  const coincent = jours.filter((x) => !sansReserve(x.etat));
  return (
    <div className="dmg-jour">
      <div className="dmg-jour-tete">
        <h3><JourLu jour={jour} /></h3>
        <Etat ton={m.ton}>{m.mot}</Etat>
      </div>
      {coincent.length > 0 && (
        <ul className="dmg-deja">
          {coincent.map((x) => <li key={x.date}><DateLue date={x.date} annee={false} /> : <span>{motEtat(x).mot}</span></li>)}
        </ul>
      )}
    </div>
  );
}

// Des dates à toucher, chacune avec son état. `duree` : les jours de plus d'un
// séjour, « Mar 16 au 18 février ».
function Dates({ titre, dates, etatDe, duree = 0, onChoisir }) {
  const langue = useLangueAffichee();
  if (!dates.length) return null;
  return (
    <div className="dmg-voisines">
      <p>{titre}</p>
      <div>
        {dates.map((date) => {
          const m = motEtat(etatDe(date));
          const fin = duree ? zurichAjouterJours(date, duree) : null;
          return (
            <button key={date} type="button" onClick={() => onChoisir(date)}>
              <span>
                <span>{JOURS_EN_BREF[jourSemaine(date) - 1]}</span> <span data-no-translate="">{fin ? periodeEnClair(date, fin, langue, { annee: false, du: false }) : jourEtMois(date, langue)}</span>
              </span>
              <Etat ton={m.ton}>{m.mot}</Etat>
            </button>
          );
        })}
      </div>
    </div>
  );
}

const LEGENDE = [
  ['occupe', 'Groupe prévu'],
  ['option', 'Date gardée'],
  ['juste', 'Places insuffisantes'],
  ['complet', 'Complet'],
  ['ferme', 'Fermé'],
];

function Mois({ mois, onMois, choisies, etatDe, aujourdhui, onChoisir }) {
  const langue = useLangueAffichee();
  const { vides, dates } = joursDuMois(mois);
  const etats = Object.fromEntries(dates.map((d) => [d, etatAuCalendrier(etatDe(d))]));
  const presents = new Set(Object.values(etats));
  return (
    <div className="dmg-mois">
      <NavPeriode
        titre={<span className="dmg-mois-nom" data-no-translate="">{moisEnClair(mois, langue)}</span>}
        precedent="Mois précédent" suivant="Mois suivant"
        peutPrecedent={mois > aujourdhui.slice(0, 7)}
        onPrecedent={() => onMois(moisDecale(mois, -1))} onSuivant={() => onMois(moisDecale(mois, 1))}
      >
        <span className="dmg-an">
          <button type="button" onClick={() => onMois(moisDecale(mois, 12))}>Un an plus tard</button>
        </span>
      </NavPeriode>
      <div className="dmg-grille" role="group" aria-label="Jours du mois">
        {JOURS_EN_BREF.map((j) => <span key={j}>{j}</span>)}
        {Array.from({ length: vides }, (_, i) => <span key={`v${i}`} aria-hidden="true" />)}
        {dates.map((date) => (
          <button
            key={date} type="button" data-etat={etats[date]} aria-pressed={choisies.has(date)}
            data-aujourdhui={date === aujourdhui ? '' : undefined} disabled={etats[date] === 'passee'}
            title={ETATS[etats[date]].mot} onClick={() => onChoisir(date)}
          >
            <span data-no-translate="">{Number(date.slice(8))}</span>
          </button>
        ))}
      </div>
      {LEGENDE.some(([id]) => presents.has(id)) && (
        <p className="dmg-legende">
          {LEGENDE.filter(([id]) => presents.has(id)).map(([id, mot]) => <span key={id} data-etat={id}>{mot}</span>)}
        </p>
      )}
    </div>
  );
}

export default function DemandeDate({ d, etatDe, mois, onMois, aujourdhui, onRetenir, repliable }) {
  const [deplie, setDeplie] = useState(false);
  const nb = d.nbMax || 0;
  const choisies = new Set(d.dates.flatMap(joursDe));
  const seule = d.dates.length === 1 ? d.dates[0] : null;
  // Les jours de plus d'un séjour, dits avec ou sans sa date.
  const duree = (seule ? joursDe(seule).length : d.nbJours || 1) - 1;
  // L'état d'un séjour qui commencerait ce jour-là.
  const etatDepart = (date) => (duree ? lePire(joursDe({ date, fin: zurichAjouterJours(date, duree) }).map(etatDe)) : etatDe(date));
  const voulues = seule ? datesVoulues(seule.date, seule.jourDit) : [];
  const voisines = seule && !voulues.length && !sansReserve(etatDepart(seule.date).etat)
    ? datesVoisines(seule.date, etatDepart, { aujourdhui }).map((x) => x.date) : [];
  const periode = d.dates.length ? [] : datesDeLaPeriode(d.periode, aujourdhui);

  return (
    <section className="dmg-date" aria-label="Disponibilité">
      <div className="dmg-reponse" role="status">
        {periode.length > 0 && <Dates titre="Dates possibles" dates={periode.slice(0, 10)} etatDe={etatDepart} duree={duree} onChoisir={onRetenir} />}
        {voulues.length > 0 && (
          <Dates
            titre={<><span>Date à vérifier</span> : <span>le client a dit</span> <span>{NOMS_JOURS[seule.jourDit - 1]}</span></>}
            dates={voulues} etatDe={etatDepart} duree={duree} onChoisir={onRetenir}
          />
        )}
        {d.dates.map((x) => {
          const jour = duree ? { ...x, fin: x.fin || zurichAjouterJours(x.date, duree) } : x;
          return jour.fin
            ? <BlocJours key={x.date} jour={jour} jours={joursDe(jour).map(etatDe)} />
            : <BlocDate key={x.date} jour={etatDe(x.date)} nb={nb} />;
        })}
        {voisines.length > 0 && <Dates titre="Dates libres proches" dates={voisines} etatDe={etatDepart} duree={duree} onChoisir={onRetenir} />}
      </div>
      {repliable ? (
        <details className="dmg-mois-pli" open={deplie} onToggle={(e) => setDeplie(e.currentTarget.open)}>
          <summary>Voir le mois</summary>
          {deplie && <Mois mois={mois} onMois={onMois} choisies={choisies} etatDe={etatDe} aujourdhui={aujourdhui} onChoisir={(date) => { setDeplie(false); onRetenir(date); }} />}
        </details>
      ) : <Mois mois={mois} onMois={onMois} choisies={choisies} etatDe={etatDe} aujourdhui={aujourdhui} onChoisir={onRetenir} />}
    </section>
  );
}
