import React from 'react';
import { MoreHorizontal } from 'lucide-react';
import { Btn } from '../../components/ui/index.jsx';
import { notifyLegacy } from '../../legacy/legacyApi.js';
import { formatTime, rangerFil } from './conversations.js';
import { estVocal } from './vocal.js';
import { useUrlsVocales } from './useUrlsVocales.js';
import BulleVocale from './BulleVocale.jsx';

const auteurDe = (m) => m.auteur;
const PRES_DU_BAS = 80;

// Le fil reste calé sur le dernier message : à l'ouverture, à chaque message que
// j'envoie, et à ceux que je reçois si je n'ai pas remonté le fil. Il le reste
// aussi quand sa zone change de hauteur (clavier de la tablette, champ qui
// grandit). Le parent donne une `key` par conversation : ouvrir en remonte un.
function useCaleEnBas(ref, dernier, moi) {
  const enBas = React.useRef(true);
  const caler = React.useCallback(() => { const el = ref.current; if (el) el.scrollTop = el.scrollHeight; }, [ref]);
  React.useLayoutEffect(() => {
    if (enBas.current || dernier?.auteur === moi) caler();
  }, [dernier?.id, dernier?.auteur, moi, caler]);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => { if (enBas.current) caler(); });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, caler]);
  return () => {
    const el = ref.current;
    if (el?.clientHeight) enBas.current = el.scrollHeight - el.scrollTop - el.clientHeight < PRES_DU_BAS;
  };
}

async function copier(texte) {
  try {
    await navigator.clipboard.writeText(texte);
    notifyLegacy('Le message a été copié.', 'success');
  } catch { notifyLegacy('Nous n’avons pas pu copier le message.', 'error'); }
}

// Les messages d'un fil, à deux ou d'équipe. Du plus ancien au plus récent :
//   { id, auteur, createdAt, texte, readAt, audioPath, audioDureeS, pour }
// Les messages rapprochés d'une même personne se suivent sans rien répéter :
// son nom au premier (nomDe, fil d'équipe), l'heure au dernier. « Lu » ne se dit
// que sous mon dernier message : ceux d'avant le sont aussi.
//
// Les gestes d'un message (Copier, Supprimer) ne se montrent qu'à la demande :
// en touchant le message, ou par le « … » qui paraît au survol et au clavier. La
// suppression se confirme sur place.
export default function FilMessages({ messages, moi, repere, nomDe, onSupprimer, suivi = false, label, vide, cible }) {
  const ref = React.useRef(null);
  const [ouvert, setOuvert] = React.useState(null); // { id, confirmer }
  const surDefilement = useCaleEnBas(ref, messages[messages.length - 1], moi);
  // Les gestes du dernier message s'ouvrent sous lui : le fil remonte d'autant.
  React.useLayoutEffect(() => {
    const el = ref.current;
    const gestes = ouvert && el?.querySelector('.msg-gestes');
    const depasse = gestes ? gestes.getBoundingClientRect().bottom + 12 - el.getBoundingClientRect().bottom : 0;
    if (depasse > 0) el.scrollTop += depasse;
  }, [ouvert]);
  const { urlDe, charger } = useUrlsVocales(messages);
  const lignes = React.useMemo(() => rangerFil(messages, { auteurDe, repere }), [messages, repere]);
  const monDernier = suivi ? messages.findLast?.((m) => m.auteur === moi) || [...messages].reverse().find((m) => m.auteur === moi) : null;
  const petit = { minHeight: cible, flexShrink: 0 };

  const basculer = (id) => setOuvert((o) => (o?.id === id ? null : { id, confirmer: false }));
  const surTexte = (e, id) => {
    // Un texte sélectionné à la souris, un bouton du vocal : ce n'est pas un geste.
    if (e.target.closest('button, a') || String(window.getSelection?.() || '')) return;
    basculer(id);
  };

  return (
    <div className="msg-fil" ref={ref} onScroll={surDefilement} role="log" aria-live="polite" aria-label={label}>
      <div className="msg-fil-corps">
        {messages.length === 0 && vide}
        {lignes.map((l) => {
          if (l.type === 'jour') return <div key={l.cle} className="msg-jour">{l.jour}</div>;
          if (l.type === 'nouveaux') return <div key={l.cle} className="msg-nouveaux">Nouveaux messages</div>;
          const m = l.message;
          const mien = m.auteur === moi;
          const vocal = estVocal(m);
          const effacer = mien && onSupprimer;
          const gestes = !vocal || effacer;
          const montre = ouvert?.id === m.id ? ouvert : null;
          return (
            <div key={l.cle} className="msg-message" data-mien={mien ? '' : undefined} data-debut={l.debut ? '' : undefined}>
              {nomDe && !mien && l.debut && <div className="msg-auteur" data-no-translate>{nomDe(m.auteur)}</div>}
              <div className="msg-bulle-rang">
                <div className="msg-bulle" data-ouvrable={gestes ? '' : undefined} onClick={gestes ? (e) => surTexte(e, m.id) : undefined}>
                  {m.pour?.length > 0 && <div className="msg-pour"><span>Pour</span>{' '}<span data-no-translate>{m.pour.join(', ')}</span></div>}
                  {vocal
                    ? <BulleVocale src={urlDe(m.audioPath)} duree={m.audioDureeS} onCharger={() => charger(m.audioPath)} cible={cible} />
                    : <div className="msg-texte" data-no-translate>{m.texte}</div>}
                </div>
                {gestes && (
                  <button type="button" className="picto msg-plus" onClick={() => basculer(m.id)} aria-expanded={Boolean(montre)} aria-label="Actions du message" title="Actions du message">
                    <MoreHorizontal size={18} strokeWidth={1.75} aria-hidden="true" />
                  </button>
                )}
              </div>
              {montre && !montre.confirmer && (
                <div className="msg-gestes">
                  {!vocal && <Btn style={petit} onClick={() => { setOuvert(null); copier(m.texte); }}>Copier</Btn>}
                  {effacer && <Btn variant="danger" style={petit} onClick={() => setOuvert({ id: m.id, confirmer: true })}>Supprimer</Btn>}
                </div>
              )}
              {montre?.confirmer && (
                <div className="msg-gestes" role="alert">
                  <span className="msg-confirmer">Voulez-vous supprimer ce message ? Il disparaîtra aussi chez votre interlocuteur.</span>
                  <Btn style={petit} onClick={() => setOuvert(null)}>Annuler</Btn>
                  <Btn variant="danger" style={petit} onClick={() => { setOuvert(null); onSupprimer(m); }}>Supprimer</Btn>
                </div>
              )}
              {(l.fin || m === monDernier) && (
                <div className="msg-heure">
                  <span data-no-translate>{formatTime(m.createdAt)}</span>
                  {m === monDernier && <span>{m.readAt ? 'Lu' : 'Envoyé'}</span>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
