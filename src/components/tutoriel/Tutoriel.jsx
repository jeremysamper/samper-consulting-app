import React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Btn } from '../ui/index.jsx';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { mouvementReduit } from '../../utils/mouvement.js';
import { notify } from '../toast/index.js';
import { TUTORIELS } from './registre.js';
import { ancetres, aplatir, branche, communs, contour, etapesPresentes, lierGuillemets, memeCadre, placerPanneau } from './tutorielLogique.js';
import { amener, attendre, boiteDe, coupeurs, dormir, toucher, trouver, zoneVisible } from './reperage.js';
import './tutoriel.css';

// ─────────────────────────────────────────────────────────────────────────────
// Le tutoriel d'un module, joué sur son vrai écran : la page s'assombrit, la
// chose expliquée reste éclairée, une explication se pose à côté.
//
// Il n'écrit jamais rien. Une surface transparente couvre toute la page, aucun
// toucher ne la traverse ; il n'appuie lui-même que sur les boutons qui ouvrent
// ou ferment un écran (étapes à `dedans`, puis leur `fermer`). En sortant, il
// referme ce qu'il a ouvert.
//
// Une cible absente fait sauter son étape : chacun ne voit que ce que son
// compte montre. Aucune étape ne dépend de la fin d'une animation, toute
// attente est bornée.
// ─────────────────────────────────────────────────────────────────────────────

const ATTENTE_OUVERTURE = 2000; // un écran qui s'ouvre, ses données comprises
const ATTENTE_DEPART = 6000; // un module ouvert pour la première fois charge encore
const ATTENTE_CIBLE = 500;
const PERDUE = 1500; // une cible disparue (donnée retirée ailleurs) : l'étape se rejoue

export default function Tutoriel({ page, onFermer }) {
  const suite = React.useMemo(() => aplatir(TUTORIELS[page]), [page]);
  const [pas, setPas] = React.useState(null); // { index, rang, total }
  const [trou, setTrou] = React.useState(null);
  const [sortie, setSortie] = React.useState(false);
  const racine = React.useRef(null);
  const aire = React.useRef(null);
  const panneau = React.useRef(null);
  const suivantRef = React.useRef(null);
  const etat = React.useRef({ liste: [], ouverts: [], fixes: 0, cible: null, parents: [], enRoute: true, fini: false });
  const course = React.useRef(0);
  const idTitre = React.useId();

  const finir = React.useCallback(async () => {
    const e = etat.current;
    if (e.fini) return;
    e.fini = true;
    course.current += 1;
    setSortie(true);
    while (e.ouverts.length > e.fixes) {
      const porte = trouver(suite[e.ouverts.pop()].fermer);
      if (porte) await toucher(porte);
    }
    onFermer();
  }, [suite, onFermer]);

  // Va jusqu'à l'écran d'une étape, puis rend sa cible (null : absente).
  const atteindre = React.useCallback(async (index, encore) => {
    const e = etat.current;
    const chemin = ancetres(suite, index);
    const garde = Math.max(communs(e.ouverts, chemin), e.fixes);
    while (e.ouverts.length > garde) {
      const porte = trouver(suite[e.ouverts.pop()].fermer);
      if (porte) await toucher(porte);
      if (!encore()) return null;
    }
    for (const p of chemin.slice(garde)) {
      const porte = await attendre(suite[p].cible, ATTENTE_CIBLE, encore);
      if (!porte || !encore()) return null;
      e.ouverts.push(p);
      await toucher(porte);
      const contenu = suite.filter((s) => s.parent === p).flatMap((s) => s.cible);
      const venu = await attendre(contenu, ATTENTE_OUVERTURE, encore);
      if (!encore()) return null;
      // L'écran ne s'est pas ouvert : ses étapes partent d'un coup.
      if (!venu) { e.liste = e.liste.filter((i) => i === p || !branche(suite, p).includes(i)); return null; }
    }
    return attendre(suite[index].cible, ATTENTE_CIBLE, encore);
  }, [suite]);

  // Montre l'étape de ce rang ; absente, elle sort de la liste et la suivante
  // (ou la précédente, en revenant) prend sa place.
  const montrer = React.useCallback(async (versRang, sens) => {
    const e = etat.current;
    course.current += 1;
    const moi = course.current;
    const encore = () => course.current === moi;
    e.enRoute = true;
    let rang = versRang;
    let vers = sens;
    while (encore()) {
      if (rang < 0) { rang = 0; vers = 1; }
      if (rang >= e.liste.length) { finir(); return; }
      const index = e.liste[rang];
      const el = await atteindre(index, encore);
      if (!encore()) return;
      if (el) {
        e.cible = el;
        e.parents = amener(el, boiteDe(racine.current), mouvementReduit());
        e.enRoute = false;
        setPas({ index, rang, total: e.liste.length });
        return;
      }
      const absentes = branche(suite, index);
      e.liste = e.liste.filter((i) => !absentes.includes(i));
      if (vers < 0) rang -= 1;
    }
  }, [suite, atteindre, finir]);

  // Départ : l'écran peut encore charger. La liste se fige sur ce qui est là.
  React.useEffect(() => {
    let vivant = true;
    const e = etat.current;
    (async () => {
      const toutes = suite.flatMap((s) => s.cible);
      await attendre(toutes, ATTENTE_DEPART, () => vivant);
      await dormir(120);
      if (!vivant) return;
      const { liste, depuis } = etapesPresentes(suite, (s) => Boolean(trouver(s.cible)));
      if (!liste.length) {
        notify('Nous n’avons pas pu afficher le tutoriel sur cet écran. Vous pouvez l’ouvrir depuis l’accueil du module.', 'info');
        finir();
        return;
      }
      e.liste = liste;
      e.ouverts = depuis;
      e.fixes = depuis.length;
      montrer(0, 1);
    })();
    return () => { vivant = false; };
  }, [suite, montrer, finir]);

  React.useEffect(() => () => { course.current += 1; }, []);

  const suivant = React.useCallback(() => { if (pas && !etat.current.enRoute) montrer(pas.rang + 1, 1); }, [pas, montrer]);
  const precedent = React.useCallback(() => { if (pas?.rang > 0 && !etat.current.enRoute) montrer(pas.rang - 1, -1); }, [pas, montrer]);

  // La zone éclairée suit sa cible : défilement, rotation, données qui
  // arrivent. L'intervalle prend le relais quand le navigateur fige les images.
  React.useEffect(() => {
    if (!pas) return undefined;
    const e = etat.current;
    let perdueDepuis = 0;
    let image = 0;
    const suivre = () => {
      if (!racine.current || e.fini) return;
      if (!e.cible?.isConnected || !e.cible.getClientRects().length) {
        e.cible = e.enRoute ? null : trouver(suite[pas.index].cible);
        e.parents = e.cible ? coupeurs(e.cible) : [];
      }
      const zone = e.cible ? zoneVisible(e.cible, e.parents, boiteDe(racine.current)) : null;
      setTrou((avant) => (memeCadre(avant, zone) ? avant : zone));
      if (e.cible || e.enRoute) { perdueDepuis = 0; return; }
      if (!perdueDepuis) perdueDepuis = Date.now();
      else if (Date.now() - perdueDepuis > PERDUE) { perdueDepuis = 0; montrer(pas.rang, 1); }
    };
    const boucle = () => { suivre(); image = requestAnimationFrame(boucle); };
    boucle();
    const secours = setInterval(suivre, 300);
    return () => { cancelAnimationFrame(image); clearInterval(secours); };
  }, [pas, suite, montrer]);

  // La place de l'explication, posée sans second rendu.
  const placer = React.useCallback(() => {
    const el = panneau.current;
    if (!el || !pas || (!trou && el.dataset.pose !== undefined)) return;
    const { x, y } = placerPanneau({ trou, vue: boiteDe(aire.current), panneau: { l: el.offsetWidth, h: el.offsetHeight } });
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    // La première pose est immédiate, les suivantes glissent.
    if (el.dataset.pose === undefined) { el.getBoundingClientRect(); el.dataset.pose = ''; }
  }, [trou, pas]);
  React.useLayoutEffect(placer, [placer]);
  // Une fois traduite, l'explication n'a plus la même hauteur.
  React.useEffect(() => {
    if (!panneau.current || typeof ResizeObserver === 'undefined') return undefined;
    const taille = new ResizeObserver(placer);
    taille.observe(panneau.current);
    return () => taille.disconnect();
  }, [placer]);

  // Le clavier avance par le bouton : Entrée passe à la suite. Un champ que
  // l'écran ouvert aurait pris pour lui rend la main.
  React.useEffect(() => {
    if (!pas) return undefined;
    const t = setTimeout(() => suivantRef.current?.focus({ preventScroll: true }), 60);
    return () => clearTimeout(t);
  }, [pas]);

  React.useEffect(() => {
    const touche = (ev) => {
      if (ev.key === 'Escape') { ev.preventDefault(); finir(); }
      else if (ev.key === 'ArrowRight') { ev.preventDefault(); suivant(); }
      else if (ev.key === 'ArrowLeft') { ev.preventDefault(); precedent(); }
      else if (ev.key === 'Tab') {
        ev.preventDefault();
        const boutons = [...(panneau.current?.querySelectorAll('button:not([disabled])') || [])];
        const i = boutons.indexOf(document.activeElement);
        boutons[(i + (ev.shiftKey ? -1 : 1) + boutons.length) % boutons.length]?.focus();
      }
      // Aucun raccourci de l'app ni du module ne répond pendant le tutoriel.
      ev.stopPropagation();
    };
    window.addEventListener('keydown', touche, true);
    return () => window.removeEventListener('keydown', touche, true);
  }, [finir, suivant, precedent]);

  // Le retour de l'appareil ferme le tutoriel. Dans un écran qu'il a ouvert, ce
  // retour referme d'abord cet écran : le tutoriel suit, avec ceux du dessous.
  useBackLayer(true, finir, 'tutoriel');
  React.useEffect(() => {
    const retour = () => {
      const e = etat.current;
      if (e.enRoute || e.fini) return;
      if (e.ouverts.length > e.fixes) e.ouverts.pop();
      setTimeout(finir, 60);
    };
    window.addEventListener('popstate', retour);
    return () => window.removeEventListener('popstate', retour);
  }, [finir]);

  const etape = pas ? suite[pas.index] : null;
  const derniere = pas ? pas.rang >= pas.total - 1 : false;
  return createPortal(
    <div ref={racine} className="tuto" data-tutoriel={page} data-sortie={sortie ? '' : undefined}>
      <div className="tuto-voile" style={{ clipPath: contour(trou) }} />
      {trou && pas && (
        <button
          key={pas.index} type="button" tabIndex={-1} aria-hidden="true" className="tuto-zone" data-ouvre={etape.ouvre ? '' : undefined}
          style={{ left: trou.x, top: trou.y, width: trou.l, height: trou.h }}
          onClick={etape.ouvre ? suivant : undefined}
        />
      )}
      <div ref={aire} className="tuto-aire">
        <div ref={panneau} className="tuto-panneau" role="dialog" aria-modal="true" aria-labelledby={idTitre} hidden={!etape}>
          {etape && (
            <>
              <div aria-live="polite" className="tuto-texte">
                <p className="tuto-compte"><span data-no-translate="">{pas.rang + 1}</span> sur <span data-no-translate="">{pas.total}</span></p>
                <h2 id={idTitre} className="tuto-titre">{etape.titre}</h2>
                <p>{lierGuillemets(etape.texte)}</p>
              </div>
              <button type="button" className="ui-fermer tuto-fermer" aria-label="Fermer le tutoriel" title="Fermer le tutoriel" onClick={finir}>
                <X size={20} strokeWidth={2} aria-hidden="true" />
              </button>
              <div className="tuto-gestes">
                {pas.rang > 0 && <Btn onClick={precedent}>Retour</Btn>}
                <span className="tuto-suivant" ref={(n) => { suivantRef.current = n?.querySelector('button') || null; }}>
                  <Btn variant="primary" data-tutoriel-suite="" onClick={suivant}>{derniere ? 'Terminer' : 'Suivant'}</Btn>
                </span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
