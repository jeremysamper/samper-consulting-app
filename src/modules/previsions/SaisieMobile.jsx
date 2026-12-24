import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { Btn, NavPeriode } from '../../components/ui/index.jsx';
import { addDays, formatDateLongue, isoDate, parseLocalDate } from '../../utils/dateHelpers.js';
import './reservations.css';

// ═════════════════════════════════════════════════════════════════════════════
// Saisir une réservation sans clavier : le jour, l'heure et la tablée se
// choisissent d'un toucher, dans des touches jointives (.touches, app.css). Ce
// qui est choisi est souligné ; un contour veut dire « ici, on écrit ».
//
// - BandeJours : les deux prochaines semaines en une bande, un toucher par
//   jour ; « Autre jour » déplie un calendrier pour le reste de l'année.
// - CalendrierMois : les douze prochains mois en raccourcis, puis la grille du
//   mois. Une date de mars se prend en deux touchers, sans la roue d'iOS.
// - GrilleCouverts : 1 à 8 en touches, au-delà au clavier numérique.
// ═════════════════════════════════════════════════════════════════════════════

const JOURS = ['dim', 'lun', 'mar', 'mer', 'jeu', 'ven', 'sam'];
const MOIS_COURTS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const MOIS_LONGS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const NB_JOURS_BANDE = 14;
const NB_MOIS_RACCOURCIS = 12;

// « mer. 14 oct. » : le rappel de la barre du bas.
export function dateResumee(iso) {
  const d = parseLocalDate(iso);
  return `${JOURS[d.getDay()]}. ${d.getDate()} ${MOIS_COURTS[d.getMonth()]}`;
}

const debutMois = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
const cleMois = (d) => `${d.getFullYear()}-${d.getMonth()}`;

// Ce qui est choisi se voit d'emblée : la bande se place dessus.
const placerSurLeChoix = (bande) => {
  const actif = bande?.querySelector('[aria-pressed="true"]');
  if (bande && actif) bande.scrollLeft = Math.max(0, actif.offsetLeft - 8);
};

export function CalendrierMois({ date, aujourdhui, passeAutorise = false, onChoisir }) {
  const premierMois = debutMois(parseLocalDate(aujourdhui));
  const [mois, setMois] = useState(() => {
    const choisi = debutMois(parseLocalDate(date));
    return choisi < premierMois && !passeAutorise ? premierMois : choisi;
  });

  // Raccourcis : ce mois-ci et les onze suivants. L'année n'est écrite qu'en
  // janvier, là où elle change.
  const raccourcis = Array.from({ length: NB_MOIS_RACCOURCIS }, (_, i) => (
    new Date(premierMois.getFullYear(), premierMois.getMonth() + i, 1)
  ));

  const raccourcisRef = useRef(null);
  useEffect(() => { placerSurLeChoix(raccourcisRef.current); }, [mois]);

  const decaler = (n) => setMois((m) => new Date(m.getFullYear(), m.getMonth() + n, 1));

  // Grille du lundi au dimanche : cases vides avant le 1er.
  const decalage = (mois.getDay() + 6) % 7;
  const nbJours = new Date(mois.getFullYear(), mois.getMonth() + 1, 0).getDate();
  const cases = [
    ...Array.from({ length: decalage }, () => null),
    ...Array.from({ length: nbJours }, (_, i) => isoDate(new Date(mois.getFullYear(), mois.getMonth(), i + 1))),
  ];

  return (
    <div className="resa-calendrier">
      <div ref={raccourcisRef} className="mots resa-bande-mois">
        {raccourcis.map((m) => (
          <button key={cleMois(m)} type="button" aria-pressed={cleMois(m) === cleMois(mois)} onClick={() => setMois(m)}>
            {m.getMonth() === 0 ? `${MOIS_COURTS[0]} ${m.getFullYear()}` : MOIS_COURTS[m.getMonth()]}
          </button>
        ))}
      </div>

      <NavPeriode
        titre={`${MOIS_LONGS[mois.getMonth()]} ${mois.getFullYear()}`}
        precedent="Mois précédent"
        suivant="Mois suivant"
        peutPrecedent={passeAutorise || mois > premierMois}
        onPrecedent={() => decaler(-1)}
        onSuivant={() => decaler(1)}
      />

      <div className="resa-mois">
        {['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map((j) => <span key={j}>{j}</span>)}
        {cases.map((iso, i) => {
          if (!iso) return <span key={`vide-${i}`} />;
          return (
            <button
              key={iso}
              type="button"
              disabled={iso < aujourdhui && !passeAutorise}
              aria-pressed={iso === date}
              data-aujourdhui={iso === aujourdhui ? '' : undefined}
              aria-label={`${parseLocalDate(iso).getDate()} ${MOIS_LONGS[mois.getMonth()]}`}
              onClick={() => onChoisir(iso)}
            >
              {parseLocalDate(iso).getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// La date retenue s'écrit en toutes lettres au-dessus de la bande : « 23/12 »
// ne dit pas si c'est un samedi, et c'est ce que demande la personne au bout du
// fil. annee : écrite seulement quand ce n'est pas celle d'aujourd'hui.
export function BandeJours({ date, aujourdhui, passeAutorise = false, annee = '', onChange }) {
  const [calendrier, setCalendrier] = useState(false);
  const jours = useMemo(() => {
    const base = parseLocalDate(aujourdhui);
    return Array.from({ length: NB_JOURS_BANDE }, (_, i) => isoDate(addDays(base, i)));
  }, [aujourdhui]);
  // Jour pris au calendrier (ou résa existante) hors des deux semaines : il
  // s'affiche en tête de bande, choisi, pour rester sous les yeux.
  const horsBande = date && !jours.includes(date);

  // À l'ouverture, la bande se place sur le jour retenu (jour consulté dans le
  // planning, résa existante) au lieu de rester sur aujourd'hui.
  const bandeRef = useRef(null);
  useEffect(() => { placerSurLeChoix(bandeRef.current); }, []);

  function choisirAuCalendrier(iso) {
    onChange(iso);
    setCalendrier(false);
    if (bandeRef.current) bandeRef.current.scrollLeft = 0;
  }

  return (
    <div style={{ minWidth: 0 }}>
      <div className="resa-date">
        <strong>{formatDateLongue(date)}{annee}</strong>
        <Btn aria-expanded={calendrier} onClick={() => setCalendrier((o) => !o)}>
          <CalendarDays size={18} strokeWidth={1.75} aria-hidden="true" />
          <span>Autre jour</span>
        </Btn>
      </div>
      <div ref={bandeRef} className="touches resa-bande" role="group" aria-label="Date">
        {horsBande && (
          <button type="button" aria-pressed="true" onClick={() => setCalendrier(true)}>
            <small>{JOURS[parseLocalDate(date).getDay()]}</small>
            <span>{parseLocalDate(date).getDate()} {MOIS_COURTS[parseLocalDate(date).getMonth()]}</span>
          </button>
        )}
        {jours.map((iso, i) => {
          const d = parseLocalDate(iso);
          return (
            <button key={iso} type="button" aria-pressed={iso === date} onClick={() => onChange(iso)}>
              <small>{i === 0 ? 'auj.' : i === 1 ? 'demain' : JOURS[d.getDay()]}</small>
              <span>{d.getDate() === 1 ? `1 ${MOIS_COURTS[d.getMonth()]}` : d.getDate()}</span>
            </button>
          );
        })}
      </div>
      {calendrier && (
        <CalendrierMois date={date} aujourdhui={aujourdhui} passeAutorise={passeAutorise} onChoisir={choisirAuCalendrier} />
      )}
    </div>
  );
}

// Au-delà de 8, la tablée se tape : le champ ouvre le pavé numérique d'un
// toucher. Pendant la frappe il montre ce qui est tapé (« 1 » avant « 12 »).
export function GrilleCouverts({ value, onChange, libelle = 'Nombre de couverts', autre = 'Autre nombre de couverts' }) {
  const [saisie, setSaisie] = useState(null);
  const n = Number(value) || 0;
  const grand = n > 8;
  return (
    <div className="touches resa-cases" style={{ '--n': 5 }} role="group" aria-label={libelle}>
      {[1, 2, 3, 4, 5, 6, 7, 8].map((k) => (
        <button key={k} type="button" aria-pressed={n === k} onClick={() => onChange(k)}>{k}</button>
      ))}
      <input
        type="text" inputMode="numeric" pattern="[0-9]*" enterKeyHint="done"
        className="resa-autre" data-choisi={grand ? '' : undefined}
        aria-label={autre} placeholder="9 et +"
        value={saisie ?? (grand ? String(n) : '')}
        onFocus={(e) => { setSaisie(grand ? String(n) : ''); e.target.select(); }}
        onChange={(e) => {
          const chiffres = e.target.value.replace(/\D/g, '').slice(0, 2);
          setSaisie(chiffres);
          if (chiffres) onChange(Number(chiffres));
        }}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        onBlur={() => { setSaisie(null); if (n < 1) onChange(1); }}
      />
    </div>
  );
}
