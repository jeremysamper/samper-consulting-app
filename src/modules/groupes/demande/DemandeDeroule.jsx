import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Btn } from '../../../components/ui/index.jsx';
import { jouer } from '../../../utils/mouvement.js';
import SelecteurFiche, { liaisonDeValeur, valeurLiaison } from '../SelecteurFiche.jsx';
import { ajouterAuDeroule, genreMoment, momentsProposes, platsDuMoment, relierDeroule, relierPlat } from '../deroule.js';
import { Champ, ChampNombre, TexteLibre } from './piecesDemande.jsx';
import { questionsPour, texteQuestion, typeDe } from './questions.js';

// ─────────────────────────────────────────────────────────────────────────────
// Le déroulé : l'apéritif, le repas, la soirée, ou ce que le client veut d'autre.
// Un moment se touche, puis se précise : son heure, son lieu, son nombre et ses
// plats, tapés ou collés. Un menu qui n'existe pas dans la maison s'écrit là, et la
// cuisine le lit comme un autre.
//
// Les moments ne changent pas de place pendant la saisie : ils se rangent par
// heure à l'enregistrement.
// ─────────────────────────────────────────────────────────────────────────────

const LANGUES_ECRITES = { en: 'en', de: 'de', it: 'it', fr: 'fr' };

// Tant que rien n'est noté : la question à poser, dans la langue du client.
function Question({ d }) {
  const questions = questionsPour(d).filter((q) => q.deroule);
  if (!questions.length) return null;
  const langue = LANGUES_ECRITES[d.langue] || 'fr';
  const ecrite = d.langue ? { lang: langue, 'data-no-translate': '' } : {};
  return questions.map((q) => <p key={q.id} className="dmg-dit" {...ecrite}>{texteQuestion(q, langue).replace(/ \?$/, `${String.fromCharCode(160)}?`)}</p>);
}

// Ce que le moment replié contient déjà.
function Contenu({ m, plats }) {
  const morceaux = [
    m.fin && <span>{`Fin à ${m.fin}`}</span>,
    m.lieu && <span>{m.lieu}</span>,
    m.nb && <><span data-no-translate="">{m.nb}</span> <span>{m.nb > 1 ? 'personnes' : 'personne'}</span></>,
    plats.length > 0 && <><span data-no-translate="">{plats.length}</span> <span>{plats.length > 1 ? 'plats' : 'plat'}</span></>,
  ].filter(Boolean);
  if (!morceaux.length) return <span className="dmg-geste">Lieu, personnes et plats</span>;
  return morceaux.map((x, i) => <span key={i}>{i > 0 && ', '}{x}</span>);
}

// Chaque plat, et la fiche qui en donne les courses et les allergènes.
function Fiches({ m, plats, cuisine, onLier }) {
  if (!plats.length || (!cuisine.plats?.length && !cuisine.recettes?.length)) return null;
  return (
    <ul className="dmg-fiches">
      {plats.map((p) => (
        <li key={p.id}>
          <span>{p.libelle}{p.vege ? <>, <span>végétarien</span></> : null}{p.nombre ? <>, <span data-no-translate="">{p.nombre}</span></> : null}{p.parPersonne !== 1 ? <>, <span data-no-translate="">{String(p.parPersonne).replace('.', ',')}</span> <span>par personne</span></> : null}</span>
          <SelecteurFiche
            className="dmg-champ" valeur={valeurLiaison(p)} plats={cuisine.plats} recettes={cuisine.recettes} libelleVide="Sans fiche technique"
            onChange={(v) => onLier(relierPlat(m, p.libelle, liaisonDeValeur(v)))}
          />
        </li>
      ))}
    </ul>
  );
}

function Moment({ m, vu, nbGroupe, cuisine, lieux, ouvert, onOuvrir, onChange, onRetirer }) {
  const plats = platsDuMoment(vu);
  return (
    <li data-moment={m.id} data-ouvert={ouvert ? '' : undefined}>
      <div className="dmg-moment">
        <input type="time" className="dmg-champ dmg-champ--heure" value={m.heure} aria-label="Heure du moment" onChange={(e) => onChange({ heure: e.target.value })} />
        <input type="text" className="dmg-champ" value={m.titre} maxLength={80} aria-label="Nom du moment" placeholder="Nom du moment" autoComplete="off" onChange={(e) => onChange({ titre: e.target.value })} />
      </div>
      <button type="button" className="dmg-moment-plus" aria-expanded={ouvert} onClick={onOuvrir}>
        {ouvert ? <span className="dmg-geste">Replier</span> : <Contenu m={m} plats={plats} />}
      </button>
      {ouvert && (
        <div className="dmg-moment-detail">
          <div className="dmg-ligne">
            <Champ nom="Heure de fin">
              <input type="time" className="dmg-champ dmg-champ--heure" value={m.fin} onChange={(e) => onChange({ fin: e.target.value })} />
            </Champ>
            <Champ nom="Personnes" className="dmg-case--court">
              <ChampNombre valeur={m.nb} placeholder={nbGroupe ? String(nbGroupe) : ''} onChange={(n) => onChange({ nb: n })} />
            </Champ>
            <Champ nom="Lieu" large>
              <input type="text" className="dmg-champ" list={lieux} value={m.lieu} maxLength={160} autoComplete="off" onChange={(e) => onChange({ lieu: e.target.value })} />
            </Champ>
          </div>
          <Champ nom="Plats, un par ligne">
            <TexteLibre valeur={m.plats} data-plats="" rows={2} spellCheck={false} placeholder="Exemple : croûtes au fromage, 3 par personne" onChange={(t) => onChange({ plats: t })} />
          </Champ>
          <Fiches m={m} plats={plats} cuisine={cuisine} onLier={(x) => onChange({ liens: x.liens })} />
          <Btn variant="danger" onClick={onRetirer} style={{ marginLeft: -8 }}>Retirer ce moment</Btn>
        </div>
      )}
    </li>
  );
}

// `aEcrire` : { id, fois }, le moment dont on vient écrire les plats.
export default function DemandeDeroule({ d, cuisine = {}, lieux = [], aEcrire = null, onPoser }) {
  const [ouverts, setOuverts] = useState([]);
  const ref = useRef(null);
  const liste = useId();
  const { deroule } = d;
  const { plats, recettes } = cuisine;
  // Les fiches du même nom se relient seules : montrées ici, écrites à
  // l'enregistrement.
  const vus = useMemo(() => relierDeroule(deroule, { plats, recettes }), [deroule, plats, recettes]);
  const poser = (suite) => onPoser({ deroule: suite });

  // Un moment sans nom se nomme d'abord.
  const [neuf, setNeuf] = useState(null);
  useEffect(() => {
    if (neuf) ref.current?.querySelector(`[data-moment="${neuf}"] input[type="text"]`)?.focus();
  }, [neuf]);
  const ajouter = (titre) => {
    const { deroule: suite, id } = ajouterAuDeroule(d, titre);
    poser(suite);
    if (!titre) setNeuf(id);
  };

  const cible = aEcrire?.id;
  const fois = aEcrire?.fois;
  useEffect(() => {
    if (cible) setOuverts((p) => (p.includes(cible) ? p : [...p, cible]));
  }, [cible, fois]);
  const deplie = ouverts.includes(cible);
  useEffect(() => {
    if (!cible || !deplie) return;
    const el = ref.current?.querySelector(`[data-moment="${cible}"]`);
    el?.scrollIntoView({ block: 'center' });
    el?.querySelector('[data-plats]')?.focus({ preventScroll: true });
    if (el) jouer(el, 'battement');
  }, [cible, deplie, fois]);

  // Les moments à toucher : ceux du type, moins ceux déjà notés.
  const poses = new Set(deroule.map((m) => m.titre));
  const unRepas = deroule.some((m) => genreMoment(m.titre) === 'repas');
  const restants = momentsProposes(typeDe(d)).filter((t) => !poses.has(t) && !(t === 'Repas' && unRepas));
  return (
    <section className="dmg-deroule" aria-labelledby="dmg-deroule-titre" ref={ref}>
      <h3 id="dmg-deroule-titre">Déroulé</h3>
      {!deroule.length && <Question d={d} />}
      {deroule.length > 0 && (
        <ol className="dmg-moments">
          {deroule.map((m, i) => (
            <Moment
              key={m.id} m={m} vu={vus[i]} nbGroupe={d.nbMax} cuisine={cuisine} lieux={liste}
              ouvert={ouverts.includes(m.id)} onOuvrir={() => setOuverts((p) => (p.includes(m.id) ? p.filter((x) => x !== m.id) : [...p, m.id]))}
              onChange={(champs) => poser(deroule.map((x) => (x.id === m.id ? { ...x, ...champs } : x)))}
              onRetirer={() => poser(deroule.filter((x) => x.id !== m.id))}
            />
          ))}
        </ol>
      )}
      <datalist id={liste}>{lieux.map((lieu) => <option key={lieu} value={lieu} />)}</datalist>
      <div className="mots dmg-ajouts" role="group" aria-label="Moments à ajouter">
        {restants.map((titre) => <button key={titre} type="button" onClick={() => ajouter(titre)}>{titre}</button>)}
        <button type="button" onClick={() => ajouter('')}>Autre moment</button>
      </div>
    </section>
  );
}
