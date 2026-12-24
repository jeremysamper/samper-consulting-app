import { useEffect, useRef, useState } from 'react';
import ChoixAllergenes from '../../../components/fiches/ChoixAllergenes.jsx';
import { Btn } from '../../../components/ui/index.jsx';
import PetitMot from '../../../components/ui/PetitMot.jsx';
import { labelAllergene } from '../../../utils/allergenes.js';
import { jouer } from '../../../utils/mouvement.js';
import { aussiNote, estRepondue, lueDansLaNote, questionsPour, reponseA, reponsesDe, reponsesMaison, texteQuestion, typeDe } from './questions.js';
import { ChampNombre, Mots } from './piecesDemande.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// « Questions à poser » : celles qui évitent de rappeler, écrites dans la
// langue du client pour être lues telles quelles, avec leur réponse à toucher.
// Ce que la note dit déjà ne se redemande pas. Une question répondue reste à sa
// place : rien ne bouge sous les yeux de celui qui parle.
// ─────────────────────────────────────────────────────────────────────────────

const VISIBLES = 6;
const LANGUES_ECRITES = { en: 'en', de: 'de', it: 'it', fr: 'fr' };

function Allergies({ d, onPoser, onRepondre }) {
  const aucune = d.reponses.regimes?.[0] === 'Aucune';
  const [ouvert, setOuvert] = useState(d.allergenesIds.length > 0);
  const basculer = (id) => onPoser({ allergenesIds: d.allergenesIds.includes(id) ? d.allergenesIds.filter((x) => x !== id) : [...d.allergenesIds, id] });
  return (
    <>
      <Mots
        libelle="Allergies" choix={[{ id: 'Aucune', label: 'Aucune' }, { id: 'oui', label: 'Oui' }]}
        valeur={aucune ? 'Aucune' : ouvert || d.allergenesIds.length || d.allergiesNote ? 'oui' : null}
        onChange={(v) => {
          setOuvert(v === 'oui');
          onRepondre('regimes', v === 'Aucune' ? ['Aucune'] : []);
          if (v === 'Aucune' && (d.allergenesIds.length || d.allergiesNote)) onPoser({ allergenesIds: [], allergiesNote: '' });
        }}
      />
      {!aucune && (ouvert || d.allergenesIds.length > 0 || d.allergiesNote) ? (
        <>
          <ChoixAllergenes choisis={d.allergenesIds} onBasculer={basculer} />
          <input
            type="text" className="dmg-champ" value={d.allergiesNote} aria-label="Allergies et régimes, en clair" autoComplete="off"
            placeholder="Nombre de personnes et régimes" onChange={(e) => onPoser({ allergiesNote: e.target.value })}
          />
        </>
      ) : null}
    </>
  );
}

function Reponse({ q, d, onPoser, onRepondre }) {
  switch (q.champ) {
    case 'surprise':
      return <Mots libelle={q.sujet} choix={[{ id: true, label: 'Oui' }, { id: false, label: 'Non' }]} valeur={d.surprise} onChange={(v) => onPoser({ surprise: v })} />;
    case 'age':
      return <span className="dmg-suite"><ChampNombre valeur={d.age} max={120} aria-label="Âge" onChange={(n) => onPoser({ age: n })} /> <span>ans</span></span>;
    case 'enfants':
      return (
        <span className="dmg-suite">
          <Mots libelle={q.sujet} choix={[{ id: 0, label: 'Aucun' }]} valeur={d.enfants} onChange={(v) => onPoser({ enfants: v })} />
          <ChampNombre valeur={d.enfants || null} aria-label="Enfants" onChange={(n) => onPoser({ enfants: n })} />
        </span>
      );
    case 'chambres':
      return (
        <span className="dmg-suite">
          <Mots libelle={q.sujet} choix={[{ id: 0, label: 'Aucune' }]} valeur={d.chambres} onChange={(v) => onPoser({ chambres: v })} />
          <ChampNombre valeur={d.chambres || null} aria-label="Chambres" onChange={(n) => onPoser({ chambres: n })} />
        </span>
      );
    case 'heureFin':
      return (
        <span className="dmg-suite">
          <input type="time" className="dmg-champ dmg-champ--heure" value={d.heureFin} aria-label={q.sujet} onChange={(e) => onPoser({ heureFin: e.target.value })} />
          <Mots libelle={q.sujet} choix={[{ id: 'libre', label: 'Sans heure précise' }]} valeur={d.reponses[q.id]?.[0] || null} onChange={(v) => { onRepondre(q.id, v ? [v] : []); if (v && d.heureFin) onPoser({ heureFin: '' }); }} />
        </span>
      );
    case 'budget':
      return (
        <span className="dmg-suite">
          <ChampNombre
            valeur={d.budget?.par === 'total' ? null : d.budget?.max ?? null} aria-label="Budget par personne"
            onChange={(n) => onPoser({ budget: n ? { min: n, max: n, par: 'personne' } : null })}
          />
          <span>CHF par personne</span>
          <Mots libelle={q.sujet} choix={[{ id: 'aucun', label: 'Vous n’avez pas encore fixé de budget.' }]} valeur={d.reponses.budget?.[0] || null} onChange={(v) => { onRepondre('budget', v ? [v] : []); if (v && d.budget) onPoser({ budget: null }); }} />
        </span>
      );
    case 'allergies':
      return <Allergies d={d} onPoser={onPoser} onRepondre={onRepondre} />;
    case 'texte':
      return <input type="text" className="dmg-champ" value={reponsesDe(d)[q.id]?.[0] || ''} aria-label={q.sujet} autoComplete="off" onChange={(e) => onRepondre(q.id, e.target.value ? [e.target.value] : [])} />;
    default: {
      const donnees = reponsesDe(d)[q.id] || [];
      return (
        <Mots
          libelle={q.sujet} choix={q.reponses.map(([label]) => ({ id: label, label }))} plusieurs={q.plusieurs}
          valeur={q.plusieurs ? donnees : donnees[0] ?? null} onChange={(v) => onRepondre(q.id, q.plusieurs ? v : v === null ? [] : [v])}
        />
      );
    }
  }
}

// Ce que la note dit et qui n'a pas de case : on voit que c'est compris, on
// touche pour corriger.
function Lu({ q, d }) {
  switch (q.champ) {
    case 'surprise': return <span>Surprise</span>;
    case 'age': return <><span data-no-translate="">{d.age}</span> <span>ans</span></>;
    case 'chambres': return d.chambres ? <><span data-no-translate="">{d.chambres}</span> <span>{d.chambres > 1 ? 'chambres' : 'chambre'}</span></> : <span>Aucune chambre</span>;
    case 'heureFin': return <><span>Jusqu&apos;à</span> <span data-no-translate="">{d.heureFin}</span></>;
    case 'budget': {
      const { min, max, par } = d.budget;
      return (
        <>
          <span>Budget</span> : {min && min !== max ? <><span data-no-translate="">{min}</span> <PetitMot mot="a" /> </> : null}<span data-no-translate="">{max}</span> <span>{par === 'total' ? 'CHF en tout' : 'CHF par personne'}</span>
        </>
      );
    }
    case 'allergies':
      return (
        <>
          <span>Allergies</span> : {d.allergenesIds.length
            ? d.allergenesIds.map((id, i) => <span key={id}>{i > 0 && ', '}<span>{labelAllergene(id)}</span></span>)
            : <span data-no-translate="">{d.allergiesNote}</span>}
        </>
      );
    default:
      return <><span>{q.sujet}</span> : {(reponsesDe(d)[q.id] || []).map((x, i) => <span key={x}>{i > 0 && ', '}<span>{x}</span></span>)}</>;
  }
}

export function AussiNote({ d, onCorriger }) {
  const lues = aussiNote(d).filter((q) => !q.deroule && !(q.champ === 'heureFin' && d.deroule.some((m) => m.fin === d.heureFin)));
  if (!lues.length) return null;
  return (
    <div className="dmg-lu">
      <span>Autres informations</span>
      {lues.map((q) => <button key={q.id} type="button" data-alerte={q.champ === 'allergies' ? '' : undefined} onClick={() => onCorriger(q.id)}><Lu q={q} d={d} /></button>)}
    </div>
  );
}

// `montrer` : la question que l'on vient corriger. L'écran remonte alors ce
// bloc, tout déplié.
export default function DemandeQuestions({ d, montrer = null, onPoser, onRepondre }) {
  const [tout, setTout] = useState(Boolean(montrer));
  const ref = useRef(null);
  useEffect(() => {
    const el = montrer && ref.current?.querySelector(`[data-question="${montrer}"]`);
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    el.querySelector('button, input')?.focus({ preventScroll: true });
    jouer(el, 'battement');
  }, [montrer]);
  // Les moments, les pauses et les repas se notent dans le déroulé.
  const toutes = questionsPour(d).filter((q) => !q.deroule);
  if (!typeDe(d) && !toutes.some((q) => estRepondue(q, d))) return null;
  const restantes = toutes.filter((q) => !lueDansLaNote(q, d));
  const lues = toutes.filter((q) => lueDansLaNote(q, d));
  const montrees = tout ? [...restantes, ...lues] : restantes.slice(0, VISIBLES);
  const cachees = toutes.length - montrees.length;
  const langue = LANGUES_ECRITES[d.langue] || 'fr';
  // Dans sa langue : la traduction de l'écran n'y touche pas. Langue inconnue :
  // la question suit celle de l'écran.
  const ecrite = d.langue ? { lang: langue, 'data-no-translate': '' } : {};
  return (
    <section className="dmg-questions" aria-labelledby="dmg-questions-titre" ref={ref}>
      <h3 id="dmg-questions-titre">Questions à poser</h3>
      <ul>
        {montrees.map((q) => (
          <li key={q.id} data-question={q.id}>
            <p {...ecrite}>{texteQuestion(q, langue).replace(/ \?$/, '\u00a0?')}</p>
            <Reponse q={q} d={d} onPoser={onPoser} onRepondre={onRepondre} />
          </li>
        ))}
      </ul>
      {(cachees > 0 || tout) && (
        <Btn onClick={() => setTout((v) => !v)} aria-expanded={tout}>
          {tout ? <span>Voir moins de questions</span> : <><span>Voir les autres questions</span> <span data-no-translate="">({cachees})</span></>}
        </Btn>
      )}
    </section>
  );
}

// « Réponses aux clients » : écrites une fois pour toutes dans Réglages. Les
// questions du client qui n'en ont pas se lisent en premier, puis les réponses à
// son message, puis les autres sujets, à toucher.
export function ReponsesMaison({ maison, demandes, onEcrire }) {
  const [ouvert, setOuvert] = useState(null);
  const reponses = reponsesMaison(maison, demandes);
  const siennes = reponses.filter((r) => r.demande);
  const autres = reponses.filter((r) => !r.demande);
  const texte = autres.find((r) => r.id === ouvert)?.texte;
  const sansReponse = demandes.filter((q) => !reponseA(q, maison));
  if (!reponses.length && !sansReponse.length && !onEcrire) return null;
  return (
    <section className="dmg-reponses" aria-labelledby="dmg-reponses-titre">
      <h3 id="dmg-reponses-titre">Réponses aux clients</h3>
      {sansReponse.length > 0 && (
        <div className="dmg-attend">
          <p>Questions du client</p>
          <ul data-no-translate="">{sansReponse.map((q) => <li key={q}>{q}</li>)}</ul>
        </div>
      )}
      {siennes.map((r) => <p key={r.id} className="dmg-dit"><b>{r.label}</b><span>{r.texte}</span></p>)}
      {autres.length > 0 && <Mots libelle="Réponses aux clients" choix={autres.map(({ id, label }) => ({ id, label }))} valeur={ouvert} onChange={setOuvert} />}
      {texte && <p className="dmg-dit" role="status">{texte}</p>}
      {!reponses.length && onEcrire && <Btn onClick={onEcrire}>Écrire les réponses</Btn>}
    </section>
  );
}
