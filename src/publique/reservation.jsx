import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CHAMPS_CONTACT } from './contact.js';
import { dernierJour, jourCourt, jourLong, joursProposes, quantieme } from './jours.js';
import { defilement } from './page.js';
import { AttenteTouches, Champ, EnTete, montrerMot, refuse } from './pieces.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Pièces d'une réservation en ligne, d'une table ou d'un soin : la page qui se
// charge ou qui est fermée, la bande des jours, le rappel du choix, les
// coordonnées, et ce qui manque à un champ.
// ─────────────────────────────────────────────────────────────────────────────

const RIEN = { erreur: null, fautif: null };

// Ce qui ne va pas, et le champ que cela concerne (son id). Un champ refusé le
// dit sous lui et prend la main : au téléphone, le bouton d'envoi est loin du
// haut de la page. Sans champ, l'erreur se lit en haut de l'étape, ou au-dessus
// du bouton d'envoi.
export function useRefus() {
  const [{ erreur, fautif }, poser] = useState(RIEN);
  const effacer = useCallback(() => poser(RIEN), []);
  const dire = useCallback((texte) => poser({ erreur: texte, fautif: null }), []);
  const refuser = useCallback((texte, id) => {
    poser({ erreur: texte, fautif: id });
    const el = document.getElementById(id);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'center', behavior: defilement() });
  }, []);
  const corriger = useCallback((id) => poser((r) => (r.fautif === id ? RIEN : r)), []);
  const refusDe = (id) => (fautif === id ? erreur : null);
  return { erreur, fautif, dire, refuser, corriger, effacer, refusDe };
}

// La hauteur du contenu, dite au site : posée dans sa page, le cadre la suit.
export function useHauteur(parler) {
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => parler('hauteur', Math.ceil(document.documentElement.scrollHeight)));
    ro.observe(document.body);
    return () => ro.disconnect();
  }, [parler]);
}

// Avant la page : elle se charge, elle est fermée (`ferme` le dit), ou la
// connexion a manqué.
export function AvantPage({ etat, ferme, onFermer }) {
  if (etat === 'chargement') {
    return (
      <div aria-live="polite" aria-label="Chargement">
        <EnTete onFermer={onFermer} />
        <div className="pub-bande"><AttenteTouches n={8} /></div>
        <div className="pub-bande pub-bande--doux"><AttenteTouches n={8} /></div>
      </div>
    );
  }
  return (
    <>
      <EnTete titre="Réservation en ligne" onFermer={onFermer} />
      <div className="pub-bande pub-entre">
        {etat === 'ferme' ? <p className="pub-phrase">{ferme}</p> : (
          <>
            <p className="pub-phrase">Nous n’avons pas pu afficher votre réservation. Vérifiez votre connexion.</p>
            <div className="pub-gestes">
              <button type="button" className="pub-plein" onClick={() => window.location.reload()}>Réessayer</button>
            </div>
          </>
        )}
      </div>
    </>
  );
}

// Trois semaines de jours qui glissent sous le doigt, et une autre date au-delà.
export function BandeJours({ infos, date, onChoisir }) {
  const jours = useMemo(() => joursProposes(infos), [infos]);
  const bande = useRef(null);
  // Le jour choisi revient en vue quand il était caché (jour suivant, autre
  // date). La bande seule défile : jamais la page ni le site qui l'affiche.
  useEffect(() => { montrerMot(bande.current, defilement()); }, [date]);
  return (
    <>
      <div ref={bande} className="pub-jours pub-pleine" role="listbox" aria-label="Jour">
        {jours.map(({ iso, ouvert }) => (
          <button
            key={iso}
            type="button"
            role="option"
            aria-selected={iso === date}
            aria-label={`${jourLong(iso)}${ouvert ? '' : ', fermé'}`}
            disabled={!ouvert}
            className="pub-touche pub-jour"
            onClick={() => onChoisir(iso)}
          >
            <span>{iso === infos.aujourdhui ? 'Auj.' : jourCourt(iso)}</span>
            <b>{quantieme(iso)}</b>
          </button>
        ))}
      </div>
      <label className="pub-autre-jour">
        Autre date
        <input
          type="date"
          className="pub-champ"
          value={date || ''}
          min={infos.aujourdhui}
          max={dernierJour(infos)}
          onChange={(e) => e.target.value && onChoisir(e.target.value)}
        />
      </label>
    </>
  );
}

// Ce que le visiteur a choisi, en tête de l'étape suivante.
export function Recap({ titre, libelle = 'Changer', onChanger, children, ...reste }) {
  return (
    <div className="pub-bande pub-bande--ciel">
      <div className="pub-recap">
        <div>
          <strong {...reste}>{titre}</strong>
          {children}
        </div>
        <button type="button" onClick={onChanger} className="pub-texte">{libelle}</button>
      </div>
    </div>
  );
}

// Prénom, nom, e-mail, téléphone.
//   prefixe  : début des id (« t » donne « t-prenom »)
//   onChange : (cle, valeur, id)
//   aides    : { [cle]: phrase sous le champ }
export function ChampsContact({ prefixe, form, refusDe, onChange, aides = {} }) {
  return (
    <div className="pub-champs">
      {CHAMPS_CONTACT.map(({ cle, suffixe, libelle, attributs }) => {
        const id = `${prefixe}-${suffixe}`;
        const refus = refusDe(id);
        return (
          <Champ key={cle} id={id} libelle={libelle} erreur={refus} aide={aides[cle]}>
            <input id={id} className="pub-champ" required value={form[cle]} onChange={(e) => onChange(cle, e.target.value, id)} {...attributs} {...refuse(id, refus)} />
          </Champ>
        );
      })}
    </div>
  );
}

// Les heures d'un jour : elles arrivent, elles n'ont pas pu se charger, il n'y
// en a plus ce jour-là (`vide` le dit), ou les voici.
//   suivant : le prochain jour ouvert, ou null
export function Heures({ etat, attente, vide, suivant, onJour, onReessayer, children }) {
  if (etat === 'attente') return <AttenteTouches n={8} libelle={attente} />;
  if (etat === 'pret') return children;
  return (
    <div className="pub-recap pub-entre">
      <p className="pub-phrase">{etat === 'echec' ? 'Nous n’avons pas pu afficher les horaires disponibles. Vérifiez votre connexion.' : vide}</p>
      {etat === 'echec' && <button type="button" className="pub-texte" onClick={onReessayer}>Réessayer</button>}
      {etat === 'vide' && suivant && <button type="button" className="pub-texte" onClick={() => onJour(suivant)}>Voir le jour suivant</button>}
    </div>
  );
}

// Champ piège : invisible pour un humain, rempli par les robots.
export function Piege({ id, valeur, onChange }) {
  return (
    <div aria-hidden="true" className="pub-piege">
      <label htmlFor={id}>Site web</label>
      <input id={id} tabIndex={-1} autoComplete="off" value={valeur} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
