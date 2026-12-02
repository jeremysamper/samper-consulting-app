import React from 'react';
import { ChevronDown, ChevronUp, GripVertical, Pencil, X } from 'lucide-react';
import { getCategorieIcon, ICONES_CATEGORIE_AU_CHOIX } from '../../modules/moduleIcons.js';
import { MAX_CATEGORIES, MAX_NOM_CATEGORIE, nettoyerNom, nouvelIdCategorie } from '../../utils/menuConfig.js';
import useGlissement from '../../hooks/useGlissement.js';

// ─────────────────────────────────────────────────────────────────────────────
// Éditeur du menu (02.12.2026), monté par la page des réglages : « Mon menu »
// et « Menu de l'établissement » (compte/sections/SectionMenu.jsx).
//
//   - glisser la poignée pour déplacer un module, y compris vers une autre
//     catégorie ; ou les flèches (au clavier aussi, sur la poignée) : en haut
//     ou en bas d'une catégorie, la flèche fait passer le module dans la
//     voisine ;
//   - une catégorie se renomme (crayon), change de picto (son cercle), monte
//     ou descend, se supprime (ses modules passent dans la voisine : rien ne
//     disparaît du menu) ; « Ajouter une catégorie » en crée une.
// Rien n'est écrit avant « Enregistrer ». Une catégorie restée vide n'est pas
// gardée.
//
// Glisser en Pointer Events (pas d'API HTML5, morte au doigt) : les écouteurs
// sont posés dans le pointerdown, la place de dépôt est portée par le geste.
// Les lignes sont toutes enfants directs de la liste : useGlissement les fait
// glisser à leur nouvelle place, d'une catégorie à l'autre aussi.
// Noms accessibles composés par aria-labelledby (le geste, puis le nom), pour
// que chaque morceau passe seul au traducteur.
// ─────────────────────────────────────────────────────────────────────────────

const NOM_PAR_DEFAUT = 'Nouvelle catégorie';

function deplacer(groupes, id, versGroupe, versIndex) {
  const suite = groupes.map((g) => ({ ...g, ids: g.ids.filter((x) => x !== id) }));
  const cible = suite[versGroupe];
  const at = Math.max(0, Math.min(versIndex, cible.ids.length));
  cible.ids = [...cible.ids.slice(0, at), id, ...cible.ids.slice(at)];
  return suite;
}

// Premier ancêtre qui défile (la page des réglages, ou la page elle-même).
function ancetreDefilant(el) {
  for (let n = el?.parentElement; n; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight) return n;
  }
  return document.scrollingElement || document.documentElement;
}

export default function NavOrganizer({ depart, items, getLabel, onEnregistrer, onRevenir = null, libelleRevenir = '', intro = null }) {
  const cleDepart = React.useMemo(() => JSON.stringify(depart), [depart]);
  const [groupes, setGroupes] = React.useState(depart);
  const [edition, setEdition] = React.useState(null); // { id, brouillon, erreur }
  const [pictos, setPictos] = React.useState(null); // id de la catégorie au sélecteur ouvert
  const [dragId, setDragId] = React.useState(null);
  const [slot, setSlot] = React.useState(null); // { g, i } place de dépôt
  const [enCours, setEnCours] = React.useState(false);
  const fusionsRef = React.useRef({});
  const listeRef = React.useRef(null);
  const uid = React.useId().replace(/:/g, '');
  const byId = React.useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const modifie = JSON.stringify(groupes) !== cleDepart;
  const groupesRef = React.useRef(groupes);
  groupesRef.current = groupes;
  // Le départ que l'éditeur a repris en dernier : un changement en cours se
  // mesure contre lui, pas contre le départ qui vient d'arriver.
  const adopteRef = React.useRef(cleDepart);
  const repartirRef = React.useRef(false);

  // Le menu de départ change (enregistré ici ou ailleurs, retour au menu de
  // l'établissement, temps réel) : sans changement en cours, ou juste après
  // un enregistrement ou un retour, l'éditeur repart de lui.
  React.useEffect(() => {
    if (cleDepart === adopteRef.current) return;
    const intact = JSON.stringify(groupesRef.current) === adopteRef.current;
    adopteRef.current = cleDepart;
    if (!intact && !repartirRef.current) return;
    repartirRef.current = false;
    setGroupes(JSON.parse(cleDepart));
    fusionsRef.current = {};
  }, [cleDepart]);

  useGlissement(listeRef, groupes.map((g) => `${g.id}:${g.ids.join(',')}`).join('|'));

  const nomDe = (id) => {
    const item = byId.get(id);
    return item ? getLabel(item.id, item.label) : id;
  };
  const vid = (suffixe) => `${uid}-${suffixe}`;

  const situer = (id) => {
    for (let g = 0; g < groupes.length; g += 1) {
      const i = groupes[g].ids.indexOf(id);
      if (i !== -1) return { g, i };
    }
    return null;
  };

  const pas = (id, sens) => {
    const at = situer(id);
    if (!at) return;
    const { g, i } = at;
    if (sens < 0) {
      if (i > 0) setGroupes((p) => deplacer(p, id, g, i - 1));
      else if (g > 0) setGroupes((p) => deplacer(p, id, g - 1, p[g - 1].ids.length));
    } else if (i < groupes[g].ids.length - 1) {
      setGroupes((p) => deplacer(p, id, g, i + 1));
    } else if (g < groupes.length - 1) {
      setGroupes((p) => deplacer(p, id, g + 1, 0));
    }
    // Le focus suit le module déplacé.
    requestAnimationFrame(() => listeRef.current?.querySelector(`[data-grip="${id}"]`)?.focus());
  };

  const pasGroupe = (g, sens) => {
    const vers = g + sens;
    if (vers < 0 || vers >= groupes.length) return;
    setGroupes((p) => {
      const suite = [...p];
      [suite[g], suite[vers]] = [suite[vers], suite[g]];
      return suite;
    });
  };

  // ── Catégories : renommer, picto, ajouter, supprimer ─────────────────
  const nomPris = (nom, saufId) => groupes.some(
    (g) => g.id !== saufId && g.label.toLocaleLowerCase('fr') === nom.toLocaleLowerCase('fr'),
  );

  // Entrée : un nom vide ou déjà pris montre l'erreur et garde la saisie.
  // Sortie du champ : un nom invalide est abandonné.
  const validerNom = ({ garderSiErreur }) => {
    if (!edition) return;
    const nom = nettoyerNom(edition.brouillon);
    const erreur = !nom ? 'Le nom ne peut pas être vide.'
      : nomPris(nom, edition.id) ? 'Une catégorie porte déjà ce nom.' : '';
    if (erreur) {
      if (garderSiErreur) setEdition({ ...edition, erreur });
      else setEdition(null);
      return;
    }
    setGroupes((p) => p.map((g) => (g.id === edition.id ? { ...g, label: nom } : g)));
    setEdition(null);
  };

  const ajouter = () => {
    if (groupes.length >= MAX_CATEGORIES) return;
    let nom = NOM_PAR_DEFAUT;
    for (let n = 2; nomPris(nom); n += 1) nom = `${NOM_PAR_DEFAUT} ${n}`;
    const id = nouvelIdCategorie();
    setGroupes((p) => [...p, { id, label: nom, icone: 'dossier', ids: [] }]);
    setEdition({ id, brouillon: nom, erreur: '' });
  };

  // Les modules d'une catégorie supprimée rejoignent celle du dessus (celle du
  // dessous pour la première).
  const supprimer = (g) => {
    if (groupes.length < 2) return;
    const cible = g > 0 ? g - 1 : 1;
    const retiree = groupes[g];
    fusionsRef.current[retiree.id] = groupes[cible].id;
    setGroupes((p) => p
      .map((grp, index) => {
        if (index !== cible) return grp;
        return { ...grp, ids: cible < g ? [...grp.ids, ...retiree.ids] : [...retiree.ids, ...grp.ids] };
      })
      .filter((_, index) => index !== g));
    if (edition?.id === retiree.id) setEdition(null);
    if (pictos === retiree.id) setPictos(null);
  };

  const choisirPicto = (id, cle) => {
    setGroupes((p) => p.map((g) => (g.id === id ? { ...g, icone: cle } : g)));
    setPictos(null);
  };

  // ── Glisser ─────────────────────────────────────────────────────────
  // Places de dépôt : avant chaque module et en fin de catégorie.
  const calculerSlot = (clientY, idTenu) => {
    const racine = listeRef.current;
    if (!racine) return null;
    let mieux = null;
    groupes.forEach((_, g) => {
      const lignes = [...racine.querySelectorAll(`[data-group-index="${g}"][data-item-id]`)].filter((r) => r.dataset.itemId !== idTenu);
      const tete = racine.querySelector(`[data-group-index="${g}"][data-group-header]`);
      if (!tete) return;
      const ys = lignes.map((r) => r.getBoundingClientRect().top);
      ys.push(lignes.length ? lignes[lignes.length - 1].getBoundingClientRect().bottom : tete.getBoundingClientRect().bottom);
      ys.forEach((y, i) => {
        const d = Math.abs(y - clientY);
        if (!mieux || d < mieux.d) mieux = { g, i, d };
      });
    });
    return mieux && { g: mieux.g, i: mieux.i };
  };

  const onPoigneeDown = (e, id) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    const pointerId = e.pointerId;
    const defilant = ancetreDefilant(listeRef.current);
    let courant = null;
    let dernierY = e.clientY;
    let raf = null;
    setDragId(id);

    const defiler = () => {
      const r = defilant === document.scrollingElement || defilant === document.documentElement
        ? { top: 0, bottom: window.innerHeight }
        : defilant.getBoundingClientRect();
      if (dernierY < r.top + 48) defilant.scrollTop -= 10;
      else if (dernierY > r.bottom - 48) defilant.scrollTop += 10;
      raf = requestAnimationFrame(defiler);
    };
    raf = requestAnimationFrame(defiler);

    const bouge = (ev) => {
      if (ev.pointerId !== pointerId) return;
      dernierY = ev.clientY;
      courant = calculerSlot(ev.clientY, id);
      setSlot(courant);
    };
    const lache = (ev) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', bouge);
      window.removeEventListener('pointerup', lache);
      window.removeEventListener('pointercancel', lache);
      if (raf) cancelAnimationFrame(raf);
      if (courant && ev.type === 'pointerup') {
        const cible = courant;
        setGroupes((p) => deplacer(p, id, cible.g, cible.i));
      }
      setDragId(null);
      setSlot(null);
    };
    window.addEventListener('pointermove', bouge);
    window.addEventListener('pointerup', lache);
    window.addEventListener('pointercancel', lache);
  };

  // ── Actions ─────────────────────────────────────────────────────────
  const enregistrer = async () => {
    if (enCours) return;
    setEnCours(true);
    // Posé avant l'écriture : le nouveau départ peut arriver avant sa réponse.
    repartirRef.current = true;
    let ok = false;
    try {
      ok = await onEnregistrer(groupes, { ...fusionsRef.current });
    } finally {
      if (!ok) repartirRef.current = false;
      setEnCours(false);
    }
    if (ok) {
      // Une catégorie vide n'est pas gardée : elle quitte l'écran aussi.
      fusionsRef.current = {};
      setGroupes((p) => p.filter((g) => g.ids.length > 0));
      setEdition(null);
      setPictos(null);
    }
  };
  const annuler = () => {
    setGroupes(JSON.parse(cleDepart));
    fusionsRef.current = {};
    setEdition(null);
    setPictos(null);
  };
  const revenir = async () => {
    if (!onRevenir || enCours) return;
    setEnCours(true);
    repartirRef.current = true;
    // onRevenir rend true une fois le menu effacé (false : refusé ou en échec).
    let ok = false;
    try {
      ok = await onRevenir();
    } finally {
      if (!ok) repartirRef.current = false;
      setEnCours(false);
    }
  };

  // ── Rendu : une liste plate (têtes, sélecteurs, lignes) ──────────────
  const enfants = [];
  groupes.forEach((groupe, g) => {
    const IconeCat = getCategorieIcon(groupe.id, groupe.icone);
    const idNom = vid(`c-${groupe.id}`);
    const enEdition = edition?.id === groupe.id;
    const visibles = groupe.ids.filter((x) => x !== dragId);
    const dropFin = slot && slot.g === g && slot.i === visibles.length;
    enfants.push(
      <div
        key={`t-${groupe.id}`}
        className={`nav-organizer-header${dropFin && visibles.length === 0 ? ' is-drop-apres' : ''}`}
        data-group-header=""
        data-group-index={g}
      >
        <button
          type="button"
          className="nav-organizer-picto"
          aria-expanded={pictos === groupe.id}
          aria-labelledby={`${vid('v-picto')} ${idNom}`}
          onClick={() => setPictos((p) => (p === groupe.id ? null : groupe.id))}
        >
          <IconeCat size={18} strokeWidth={1.75} aria-hidden="true" />
        </button>
        {enEdition ? (
          <input
            className="nav-organizer-input"
            value={edition.brouillon}
            maxLength={MAX_NOM_CATEGORIE}
            autoFocus
            onFocus={(e) => e.target.select()}
            onChange={(e) => setEdition({ ...edition, brouillon: e.target.value, erreur: '' })}
            onKeyDown={(e) => {
              // preventDefault : l'Échap global de la coque ne se déclenche pas.
              if (e.key === 'Enter') { e.preventDefault(); validerNom({ garderSiErreur: true }); }
              if (e.key === 'Escape') { e.preventDefault(); setEdition(null); }
            }}
            onBlur={() => validerNom({ garderSiErreur: false })}
            aria-label="Nom de la catégorie"
            aria-invalid={edition.erreur ? 'true' : undefined}
            aria-describedby={edition.erreur ? vid('erreur') : undefined}
          />
        ) : (
          <span id={idNom} className="nav-organizer-name">{groupe.label}</span>
        )}
        <span className="nav-organizer-arrows">
          {!enEdition && (
            <button type="button" onClick={() => setEdition({ id: groupe.id, brouillon: groupe.label, erreur: '' })} aria-labelledby={`${vid('v-renommer')} ${idNom}`}>
              <Pencil size={15} aria-hidden="true" />
            </button>
          )}
          <button type="button" onClick={() => pasGroupe(g, -1)} disabled={g === 0} aria-labelledby={`${vid('v-monter-cat')} ${idNom}`}>
            <ChevronUp size={17} aria-hidden="true" />
          </button>
          <button type="button" onClick={() => pasGroupe(g, 1)} disabled={g === groupes.length - 1} aria-labelledby={`${vid('v-descendre-cat')} ${idNom}`}>
            <ChevronDown size={17} aria-hidden="true" />
          </button>
          <button type="button" onClick={() => supprimer(g)} disabled={groupes.length < 2} aria-labelledby={`${vid('v-supprimer')} ${idNom}`}>
            <X size={17} aria-hidden="true" />
          </button>
        </span>
      </div>,
    );
    if (enEdition && edition.erreur) {
      enfants.push(<div key={`err-${groupe.id}`} id={vid('erreur')} className="nav-organizer-error" role="alert">{edition.erreur}</div>);
    }
    if (pictos === groupe.id) {
      enfants.push(
        <div key={`p-${groupe.id}`} className="nav-organizer-pictos" role="group" aria-labelledby={`${vid('v-picto')} ${idNom}`}>
          {ICONES_CATEGORIE_AU_CHOIX.map(({ cle, libelle, Icone }) => (
            <button
              key={cle}
              type="button"
              className="nav-organizer-picto"
              aria-pressed={getCategorieIcon(groupe.id, groupe.icone) === Icone}
              aria-label={libelle}
              title={libelle}
              onClick={() => choisirPicto(groupe.id, cle)}
            >
              <Icone size={18} strokeWidth={1.75} aria-hidden="true" />
            </button>
          ))}
        </div>,
      );
    }
    if (groupe.ids.length === 0) {
      enfants.push(
        <div key={`v-${groupe.id}`} className="nav-organizer-empty">
          Catégorie vide : glissez-y un module, sinon elle ne sera pas gardée.
        </div>,
      );
    }
    groupe.ids.forEach((id, i) => {
      const idLibelle = vid(`m-${id}`);
      const premier = g === 0 && i === 0;
      const dernier = g === groupes.length - 1 && i === groupe.ids.length - 1;
      const iVisible = visibles.indexOf(id);
      const dropAvant = slot && dragId !== id && slot.g === g && slot.i === iVisible;
      const dropApres = dropFin && dragId !== id && iVisible === visibles.length - 1;
      const classes = ['nav-organizer-row'];
      if (dragId === id) classes.push('is-dragging');
      if (dropAvant) classes.push('is-drop-avant');
      if (dropApres) classes.push('is-drop-apres');
      enfants.push(
        <div key={`m-${id}`} className={classes.join(' ')} data-item-id={id} data-group-index={g}>
          <button
            type="button"
            className="nav-organizer-grip"
            data-grip={id}
            onPointerDown={(e) => onPoigneeDown(e, id)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp') { e.preventDefault(); pas(id, -1); }
              if (e.key === 'ArrowDown') { e.preventDefault(); pas(id, 1); }
            }}
            aria-labelledby={`${vid('v-deplacer')} ${idLibelle}`}
          >
            <GripVertical size={18} aria-hidden="true" />
          </button>
          <span id={idLibelle} className="nav-organizer-label">{nomDe(id)}</span>
          <span className="nav-organizer-arrows">
            <button type="button" onClick={() => pas(id, -1)} disabled={premier} aria-labelledby={`${vid('v-monter')} ${idLibelle}`}>
              <ChevronUp size={17} aria-hidden="true" />
            </button>
            <button type="button" onClick={() => pas(id, 1)} disabled={dernier} aria-labelledby={`${vid('v-descendre')} ${idLibelle}`}>
              <ChevronDown size={17} aria-hidden="true" />
            </button>
          </span>
        </div>,
      );
    });
  });

  return (
    <div className="nav-organizer-page">
      {/* Gestes nommés une fois, lus par aria-labelledby avec le nom de la ligne. */}
      <span hidden>
        <span id={vid('v-deplacer')}>Déplacer</span>
        <span id={vid('v-monter')}>Monter</span>
        <span id={vid('v-descendre')}>Descendre</span>
        <span id={vid('v-renommer')}>Renommer la catégorie</span>
        <span id={vid('v-monter-cat')}>Monter la catégorie</span>
        <span id={vid('v-descendre-cat')}>Descendre la catégorie</span>
        <span id={vid('v-supprimer')}>Supprimer la catégorie</span>
        <span id={vid('v-picto')}>Picto de la catégorie</span>
      </span>
      {intro}
      <div className="nav-organizer" ref={listeRef}>
        {enfants}
      </div>
      <button type="button" className="nav-organizer-add" onClick={ajouter} disabled={enCours || groupes.length >= MAX_CATEGORIES}>
        Ajouter une catégorie
      </button>
      <div className="nav-organizer-actions">
        <button type="button" className="nav-organizer-save" onClick={enregistrer} disabled={enCours || !modifie}>
          {enCours ? 'Enregistrement…' : 'Enregistrer'}
        </button>
        <button type="button" className="nav-organizer-ghost" onClick={annuler} disabled={enCours || !modifie}>Annuler</button>
        {onRevenir && (
          <button type="button" className="nav-organizer-ghost" onClick={revenir} disabled={enCours}>{libelleRevenir}</button>
        )}
      </div>
    </div>
  );
}
