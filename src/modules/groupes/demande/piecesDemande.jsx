import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { jouer } from '../../../utils/mouvement.js';
import PetitMot, { useLangueAffichee } from '../../../components/ui/PetitMot.jsx';
import { dateEnClair, periodeEnClair } from '../../../i18n/enClair.js';

// ─────────────────────────────────────────────────────────────────────────────
// Petites pièces de l'écran d'une demande de groupe.
// ─────────────────────────────────────────────────────────────────────────────

// « samedi 12 juin 2027 », dans la langue de l'écran. En tête d'un titre, la
// feuille y met sa majuscule.
export function DateLue({ date, annee = true }) {
  const langue = useLangueAffichee();
  return <span className="dmg-date-lue" data-no-translate="">{dateEnClair(date, langue, { annee })}</span>;
}

// Un jour, ou « du 9 au 11 février 2027 ».
export function JourLu({ jour, annee = true }) {
  const langue = useLangueAffichee();
  if (!jour.fin) return <DateLue date={jour.date} annee={annee} />;
  return <span className="dmg-date-lue" data-no-translate="">{periodeEnClair(jour.date, jour.fin, langue, { annee })}</span>;
}

// Un texte libre, qui grandit avec ce qu'on y écrit.
export function TexteLibre({ valeur, onChange, autoFocus = false, rows = 2, ...props }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [valeur]);
  useEffect(() => {
    if (!autoFocus) return;
    const el = ref.current;
    el?.focus({ preventScroll: true });
    el?.setSelectionRange(el.value.length, el.value.length);
  }, [autoFocus]);
  return <textarea ref={ref} className="dmg-champ" rows={rows} value={valeur} onChange={(e) => onChange(e.target.value)} {...props} />;
}

// Un nombre écrit au clavier. Le champ garde ce que l'on tape tant qu'on y est :
// « 80 » commence par un 8, et rien ne doit bouger entre les deux.
export function ChampNombre({ valeur, onChange, onSortie, max = 5000, ...props }) {
  const [texte, setTexte] = useState(null);
  return (
    <input
      type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" className="dmg-champ dmg-champ--nombre"
      value={texte ?? (valeur ?? '')}
      onFocus={(e) => { setTexte(String(valeur ?? '')); e.target.select(); }}
      onChange={(e) => {
        const t = e.target.value.replace(/\D/g, '').slice(0, 4);
        setTexte(t);
        onChange(t ? Math.min(max, Number(t)) : null);
      }}
      onBlur={() => { setTexte(null); onSortie?.(); }}
      {...props}
    />
  );
}

// Un nombre entre ses deux touches, une de moins et une de plus.
export function NombreEtPas({ valeur, onChange, moins, plus, max = 5000, ...props }) {
  return (
    <span className="dmg-pas">
      <button type="button" className="picto" aria-label={moins} title={moins} disabled={!valeur || valeur <= 1} onClick={() => onChange(valeur - 1)}><Minus size={20} strokeWidth={1.75} aria-hidden="true" /></button>
      <ChampNombre valeur={valeur} max={max} onChange={onChange} {...props} />
      <button type="button" className="picto" aria-label={plus} title={plus} disabled={valeur >= max} onClick={() => onChange((valeur || 0) + 1)}><Plus size={20} strokeWidth={1.75} aria-hidden="true" /></button>
    </span>
  );
}

// Un choix en mots soulignés. `valeur` : un identifiant, ou une liste quand on
// peut en cocher plusieurs. Retoucher le mot choisi le retire si `vidable`.
export function Mots({ libelle, choix, valeur, onChange, plusieurs = false, vidable = true, brut = false, ...props }) {
  const pris = plusieurs ? (valeur || []) : [valeur];
  const toucher = (id) => {
    if (plusieurs) onChange(pris.includes(id) ? pris.filter((x) => x !== id) : [...pris, id]);
    else if (!pris.includes(id)) onChange(id);
    else if (vidable) onChange(null);
  };
  return (
    <div className="mots" role="group" aria-label={libelle} {...props}>
      {choix.map(({ id, label }) => (
        <button key={id} type="button" aria-pressed={pris.includes(id)} onClick={() => toucher(id)} data-no-translate={brut ? '' : undefined}>{label}</button>
      ))}
    </div>
  );
}

// ── Ce qui manque ──────────────────────────────────────────────────────────
const NOMS_MANQUES = {
  date: 'date', choix: 'date à choisir', nombre: 'nombre de personnes', nom: 'nom', contact: 'nom ou téléphone',
};
export function ACompleter({ manquants }) {
  if (manquants.includes('repartition')) return <p className="phrase" data-ton="danger" role="alert">Vérifiez le nombre d’enfants et de végétariens. Il dépasse le nombre de personnes annoncé.</p>;
  return (
    <p className="phrase" data-ton="danger" role="alert">
      <span>À compléter</span> : {manquants.map((m, i) => <Fragment key={m}>{i > 0 && ', '}<span>{NOMS_MANQUES[m]}</span></Fragment>)}
    </p>
  );
}

// La case à remplir se montre : elle se secoue, et le clavier s'y pose.
const CASE_DE = { choix: 'date', contact: 'nom', repartition: 'nombre' };
export function montrerManques(racine, liste) {
  const cases = liste.map((m) => racine?.querySelector(`[data-manque="${CASE_DE[m] || m}"]`)).filter(Boolean);
  cases.forEach((el) => jouer(el, 'secousse'));
  cases[0]?.scrollIntoView({ block: 'center' });
  cases[0]?.querySelector('input, button:not(.picto)')?.focus({ preventScroll: true });
}

// Le nom d'un champ, au-dessus de lui.
export function Champ({ nom, large = false, className = '', children, ...props }) {
  return (
    <label className={`dmg-case${large ? ' dmg-case--large' : ''}${className ? ` ${className}` : ''}`} {...props}>
      <span className="dmg-nom">{nom}</span>
      {children}
    </label>
  );
}

// Des mots séparés par des virgules, chacun dans son nœud.
export const Liste = ({ de }) => de.map((x, i) => <Fragment key={x}>{i > 0 && ', '}<span>{x}</span></Fragment>);

// « 80 personnes », « 80 à 100 personnes ».
export function PersonnesLues({ min, max }) {
  if (!max) return null;
  const plusieurs = min && min !== max;
  return (
    <span>
      <span data-no-translate="">{plusieurs ? min : max}</span>{plusieurs && <> <PetitMot mot="a" /> <span data-no-translate="">{max}</span></>} <span>{max > 1 ? 'personnes' : 'personne'}</span>
    </span>
  );
}
