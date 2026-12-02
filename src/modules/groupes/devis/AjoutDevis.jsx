import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { st } from '../../../components/ui/Fenetres.jsx';
import { chf } from '../facturation/calculs.js';
import { sf } from '../facturation/ui.jsx';
import { metaType } from '../typesGroupe.js';
import { UNITES } from './referentiel.js';
import { resultatsAjout } from './catalogue.js';

// ─────────────────────────────────────────────────────────────────────────────
// Rangée du bas du tableau d'un devis (lot 4b, D10) : un champ « Ajouter »
// et le bouton « Ajouter un bloc », sur la même ligne.
//
// Les résultats s'ouvrent sous le champ (au-dessus s'il manque la place),
// groupés : Catalogue, Menus, Modèles. La dernière entrée est toujours
// « Créer « texte saisi » en ligne libre ». Liste role="listbox" : flèches,
// Entrée, Échap au clavier ; un toucher choisit (le champ garde le focus).
// L'écran fait le geste (onPrestation, onMenu, onModele, onLibre) ; ce
// composant ne touche pas au contenu.
// ─────────────────────────────────────────────────────────────────────────────

const ESPACE_MIN = 220;
const HAUTEUR_MAX = 380;
const HAUTEUR_MIN = 140;
const ECART = 8;

const s = {
  champ: { ...sf.champ, minHeight: 44, width: '100%' },
  bloc: { ...st.secondaire, minHeight: 44, padding: '8px 16px', fontSize: 'var(--t2)', whiteSpace: 'nowrap', flex: '0 0 auto' },
  srOnly: { position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', clip: 'rect(0,0,0,0)', whiteSpace: 'nowrap', borderWidth: 0 },
};

const libelleUnite = (id) => UNITES.find((u) => u.id === id)?.label || '';

function detailPrestation(p, categories) {
  const cat = categories.find((c) => c.id === p.categorieId);
  const morceaux = [];
  if (cat) morceaux.push(<span key="c">{cat.nom}</span>);
  morceaux.push(p.prixIndicatif === null || p.prixIndicatif === undefined
    ? <span key="p">Prix à saisir</span>
    : <span key="p" data-no-translate>{`CHF ${chf(p.prixIndicatif)}`}</span>);
  if (p.unite) morceaux.push(<span key="u">{libelleUnite(p.unite)}</span>);
  return morceaux.flatMap((m, i) => (i ? [<span key={`v${i}`}>, </span>, m] : [m]));
}

function detailMenu(m) {
  return (
    <>
      <span>{metaType(m.typeGroupe).label}</span> <span data-no-translate>{`n°${m.numero}`}</span>
      {m.prixPax != null && <>, <span data-no-translate>{`CHF ${chf(m.prixPax)}`}</span> <span>par personne</span></>}
    </>
  );
}

function detailModele(m) {
  const n = Array.isArray(m.contenu?.blocs) ? m.contenu.blocs.length : 0;
  return (
    <>
      <span>{m.typeGroupe ? metaType(m.typeGroupe).label : 'Tous les types'}</span>
      , <span data-no-translate>{n}</span> <span>{n > 1 ? 'blocs' : 'bloc'}</span>
    </>
  );
}

export default function AjoutDevis({
  prestations = [], categories = [], menus = [], modeles = [], typeGroupe = null, statutCatalogue = 'pret',
  onRelireCatalogue, onPrestation, onMenu, onModele, onLibre, onAjouterBloc, onForfait = null, etroit = false,
}) {
  const [texte, setTexte] = useState('');
  const [ouvert, setOuvert] = useState(false);
  const [actif, setActif] = useState(-1);
  const [place, setPlace] = useState({ haut: false, max: HAUTEUR_MAX });
  const racine = useRef(null);
  const liste = useRef(null);
  const base = `dva${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const idListe = `${base}-liste`;

  const r = useMemo(
    () => resultatsAjout(texte, { prestations, categories, menus, modeles, typeGroupe }),
    [texte, prestations, categories, menus, modeles, typeGroupe],
  );
  const saisi = texte.trim();

  // Options dans l'ordre de la liste, chacune avec son geste.
  const groupes = useMemo(() => {
    const g = [];
    if (statutCatalogue === 'erreur') {
      g.push({ id: 'catalogue', titre: 'Catalogue', options: [{ cle: 'relire', titre: "Le catalogue n'a pas pu être lu : réessayer", relire: true }] });
    } else if (r.catalogue.length) {
      g.push({ id: 'catalogue', titre: 'Catalogue', options: r.catalogue.map((p) => ({ cle: `c-${p.id}`, titre: p.nom, detail: detailPrestation(p, categories), choisir: () => onPrestation(p) })) });
    }
    if (r.menus.length) {
      g.push({ id: 'menus', titre: 'Menus', options: r.menus.map((m) => ({ cle: `m-${m.id || `${m.typeGroupe}-${m.numero}`}`, titre: m.nom || `${metaType(m.typeGroupe).label} n°${m.numero}`, detail: detailMenu(m), choisir: () => onMenu(m) })) });
    }
    if (r.modeles.length) {
      g.push({ id: 'modeles', titre: 'Modèles', options: r.modeles.map((m) => ({ cle: `d-${m.id}`, titre: m.nom, detail: detailModele(m), choisir: () => onModele(m) })) });
    }
    g.push({ id: 'libre', titre: null, options: [
      { cle: 'libre', libre: true, choisir: () => onLibre(saisi) },
      // Forfait mixte (lot 6) : un prix pour le client, fait de composants.
      ...(onForfait ? [{ cle: 'forfait', forfait: true, choisir: () => onForfait(saisi) }] : []),
    ] });
    return g;
  }, [r, categories, statutCatalogue, saisi, onPrestation, onMenu, onModele, onLibre, onForfait]);
  const options = useMemo(() => groupes.flatMap((g) => g.options), [groupes]);
  const idOption = (i) => `${base}-o${i}`;

  // Une saisie met en avant la première réponse ; un champ vide, aucune.
  useEffect(() => { setActif(saisi ? 0 : -1); }, [saisi]);

  // Place de la liste : sous le champ, au-dessus s'il manque la place (la
  // barre du total, en bas de l'écran étroit, compte comme un bord).
  const placer = useCallback(() => {
    const el = racine.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vv = window.visualViewport;
    const hautVue = vv ? vv.offsetTop : 0;
    let basVue = vv ? vv.offsetTop + vv.height : window.innerHeight;
    const barre = el.closest('.dv-page')?.querySelector('.dv-barre');
    if (barre) {
      const b = barre.getBoundingClientRect();
      if (b.top > rect.bottom) basVue = Math.min(basVue, b.top);
    }
    const dessous = basVue - rect.bottom - ECART;
    const dessus = rect.top - hautVue - ECART;
    const haut = dessous < ESPACE_MIN && dessus > dessous;
    const max = Math.max(HAUTEUR_MIN, Math.min(HAUTEUR_MAX, haut ? dessus : dessous));
    setPlace((p) => (p.haut === haut && p.max === max ? p : { haut, max }));
  }, []);
  useLayoutEffect(() => {
    if (!ouvert) return undefined;
    placer();
    window.addEventListener('resize', placer);
    window.addEventListener('scroll', placer, true);
    window.visualViewport?.addEventListener('resize', placer);
    return () => {
      window.removeEventListener('resize', placer);
      window.removeEventListener('scroll', placer, true);
      window.visualViewport?.removeEventListener('resize', placer);
    };
  }, [ouvert, placer]);

  // L'option mise en avant reste visible dans la liste.
  useEffect(() => {
    if (!ouvert || actif < 0) return;
    liste.current?.querySelector(`#${base}-o${actif}`)?.scrollIntoView({ block: 'nearest' });
  }, [actif, ouvert, base]);

  const fermer = () => { setOuvert(false); setActif(saisi ? 0 : -1); };
  const choisir = (o) => {
    if (!o) return;
    if (o.relire) { onRelireCatalogue?.(); return; }
    setTexte('');
    setOuvert(false);
    setActif(-1);
    o.choisir();
  };

  const surTouche = (e) => {
    const n = options.length;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!ouvert) { setOuvert(true); setActif(0); return; }
      setActif((i) => (i + 1) % n);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!ouvert) { setOuvert(true); setActif(n - 1); return; }
      setActif((i) => (i <= 0 ? n - 1 : i - 1));
    } else if (e.key === 'Enter') {
      if (!ouvert || actif < 0) return;
      e.preventDefault();
      choisir(options[actif]);
    } else if (e.key === 'Escape') {
      if (!ouvert && !texte) return;
      e.preventDefault();
      e.stopPropagation();
      if (ouvert) fermer(); else setTexte('');
    } else if (e.key === 'Tab') {
      fermer();
    }
  };

  let rang = -1;
  return (
    <div className="dv-ajout">
      <div className="dv-ajout-champ" ref={racine}>
        <label htmlFor={`${base}-champ`} style={s.srOnly}>Ajouter au devis</label>
        <input
          id={`${base}-champ`} style={s.champ} value={texte} autoComplete="off" data-ajout-devis=""
          placeholder={etroit ? 'Ajouter au devis' : 'Ajouter : une prestation, un menu, un modèle'}
          role="combobox" aria-autocomplete="list" aria-expanded={ouvert} aria-controls={idListe}
          aria-activedescendant={ouvert && actif >= 0 ? idOption(actif) : undefined}
          onChange={(e) => { setTexte(e.target.value); setOuvert(true); }}
          onFocus={() => setOuvert(true)}
          onClick={() => setOuvert(true)}
          onBlur={fermer}
          onKeyDown={surTouche}
        />
        {ouvert && (
          <div
            ref={liste} id={idListe} role="listbox" aria-label="Ajouter au devis" className="dv-ajout-liste"
            data-haut={place.haut ? '' : undefined} style={{ maxHeight: place.max }}
            onMouseDown={(e) => e.preventDefault()}
          >
            {statutCatalogue === 'chargement' && <div className="dv-ajout-attente">Chargement du catalogue…</div>}
            {groupes.map((g) => (
              <div key={g.id} role="group" aria-labelledby={g.titre ? `${base}-g-${g.id}` : undefined} aria-label={g.titre ? undefined : 'Ligne libre'}>
                {g.titre && <div id={`${base}-g-${g.id}`} className="dv-ajout-groupe" role="presentation">{g.titre}</div>}
                {g.options.map((o) => {
                  rang += 1;
                  const i = rang;
                  return (
                    <div
                      key={o.cle} id={idOption(i)} role="option" aria-selected={i === actif}
                      className="dv-ajout-option" data-option={o.cle} data-libre={o.libre ? '' : undefined}
                      onMouseEnter={() => setActif(i)} onClick={() => choisir(o)}
                    >
                      {o.libre ? (
                        <span className="dv-ajout-titre">
                          {saisi
                            ? <><span>Créer</span> « <span data-no-translate>{saisi}</span> » <span>en ligne libre</span></>
                            : <span>Créer une ligne libre</span>}
                        </span>
                      ) : o.forfait ? (
                        <>
                          <span className="dv-ajout-titre">
                            {saisi
                              ? <><span>Créer</span> « <span data-no-translate>{saisi}</span> » <span>en forfait mixte</span></>
                              : <span>Créer un forfait mixte</span>}
                          </span>
                          <span className="dv-ajout-detail">Un prix pour le client, fait de composants chacun à son taux de TVA</span>
                        </>
                      ) : (
                        <>
                          <span className="dv-ajout-titre">{o.titre}</span>
                          {o.detail && <span className="dv-ajout-detail">{o.detail}</span>}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>
      <button type="button" style={s.bloc} onClick={onAjouterBloc}>Ajouter un bloc</button>
    </div>
  );
}
