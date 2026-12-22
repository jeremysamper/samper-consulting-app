import React from 'react';
import { ChevronDown, ChevronUp, GripVertical, X } from 'lucide-react';
import { getModuleIcon } from '../../modules/moduleIcons.js';
import { deplacerDansEspaces, dernierAccesRetire } from '../../utils/espaces.js';
import useGlissement from '../../hooks/useGlissement.js';
import useGlisserListe from '../../hooks/useGlisserListe.js';
import { ICONES_ACCUEIL } from './iconesEspaces.js';
import './editeurEspaces.css';

// ─────────────────────────────────────────────────────────────────────────────
// Éditeur des quatre espaces (22.12.2026) : ce que chacun montre, et dans quel
// ordre. Un module peut se ranger dans plusieurs espaces ; il reste un seul
// module, avec ses données, ses badges et ses droits. Monté par les réglages
// (SectionMenu) et par la première configuration.
//
//   groupes    [{ id, label, ids }], les quatre espaces dans l'ordre fixe
//   onGroupes  (groupes) : rien n'est écrit ici, l'appelant enregistre
//   items      les modules à ranger
// Ordre : la poignée au doigt ou à la souris, les flèches, ou les touches haut
// et bas sur la poignée. La croix retire le module de cet espace seulement :
// elle n'éteint rien et ne change aucun droit. Un module sorti de tous les
// espaces est dit en bas, la recherche l'ouvre encore.
// ─────────────────────────────────────────────────────────────────────────────

const cleDe = (g, id) => `${g.id}/${id}`;

export default function EditeurEspaces({ groupes, onGroupes, items, getLabel, depart = null }) {
  const listeRef = React.useRef(null);
  const uid = React.useId().replace(/:/g, '');
  const vid = (suffixe) => `${uid}-${suffixe}`;
  const parId = React.useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const nomDe = (id) => { const item = parId.get(id); return item ? getLabel(item.id, item.label) : id; };
  const triees = React.useMemo(() => [...items].sort((a, b) => getLabel(a.id, a.label).localeCompare(getLabel(b.id, b.label), 'fr')), [items, getLabel]);

  const deposer = (cle, { g, i }) => {
    const [espace, id] = cle.split('/');
    onGroupes(deplacerDansEspaces(groupes, { espace, id }, { espace: groupes[g].id, index: i }));
  };
  const { dragId, slot, onPoigneeDown } = useGlisserListe({ listeRef, nbGroupes: groupes.length, onDeposer: deposer });

  const pas = (g, i, sens) => {
    const vers = i + sens;
    if (vers < 0 || vers >= groupes[g].ids.length) return;
    const cle = cleDe(groupes[g], groupes[g].ids[i]);
    deposer(cle, { g, i: vers });
    requestAnimationFrame(() => listeRef.current?.querySelector(`[data-grip="${cle}"]`)?.focus());
  };
  const changer = (g, ids) => onGroupes(groupes.map((x, n) => (n === g ? { ...x, ids } : x)));

  const sortis = dernierAccesRetire(depart || [{ ids: items.map((i) => i.id) }], groupes).filter((id) => parId.has(id));

  return (
    <div className="editeur-espaces">
      <span hidden>
        <span id={vid('deplacer')}>Déplacer</span>
        <span id={vid('monter')}>Monter</span>
        <span id={vid('descendre')}>Descendre</span>
        <span id={vid('retirer')}>Retirer de cet espace</span>
        <span id={vid('ajouter')}>Ajouter un module</span>
      </span>
      <div className="editeur-espaces-grille" ref={listeRef}>
        {groupes.map((groupe, g) => (
          <Colonne
            key={groupe.id}
            groupe={groupe}
            g={g}
            vid={vid}
            nomDe={nomDe}
            absents={triees.filter((i) => !groupe.ids.includes(i.id))}
            dragId={dragId}
            slot={slot}
            onPoigneeDown={onPoigneeDown}
            onPas={(i, sens) => pas(g, i, sens)}
            onRetirer={(id) => changer(g, groupe.ids.filter((x) => x !== id))}
            onAjouter={(id) => changer(g, [...groupe.ids, id])}
          />
        ))}
      </div>
      {sortis.length ? (
        <p className="editeur-espaces-alerte" role="status">
          <span>Ces modules ne sont plus dans aucun espace. La recherche les ouvre encore, et leurs droits ne changent pas.</span>
          {' '}<span className="editeur-espaces-sortis">{sortis.map((id) => <span key={id}>{nomDe(id)}</span>)}</span>
        </p>
      ) : null}
    </div>
  );
}

function Colonne({ groupe, g, vid, nomDe, absents, dragId, slot, onPoigneeDown, onPas, onRetirer, onAjouter }) {
  const corps = React.useRef(null);
  useGlissement(corps, groupe.ids.join(','));
  const Icone = ICONES_ACCUEIL[groupe.id];
  const visibles = groupe.ids.filter((id) => cleDe(groupe, id) !== dragId);
  const depotFin = slot && slot.g === g && slot.i === visibles.length;
  return (
    <section className="editeur-espace" data-cadre="" aria-labelledby={vid(`e-${groupe.id}`)}>
      <h4 className={`editeur-espace-tete${depotFin && !visibles.length ? ' is-drop-apres' : ''}`} data-group-header="" data-group-index={g}>
        <Icone size={18} strokeWidth={1.75} aria-hidden="true" />
        <span id={vid(`e-${groupe.id}`)}>{groupe.label}</span>
        <span className="editeur-espace-compte" data-no-translate="">{groupe.ids.length}</span>
      </h4>
      <div ref={corps} className="editeur-espace-lignes">
        {groupe.ids.map((id, i) => {
          const cle = cleDe(groupe, id);
          const idNom = vid(`m-${groupe.id}-${id}`);
          const place = visibles.indexOf(id);
          const ModuleIcone = getModuleIcon(id);
          const classes = ['nav-organizer-row'];
          if (dragId === cle) classes.push('is-dragging');
          else if (slot && slot.g === g && slot.i === place) classes.push('is-drop-avant');
          else if (depotFin && place === visibles.length - 1) classes.push('is-drop-apres');
          return (
            <div key={id} className={classes.join(' ')} data-item-id={cle} data-group-index={g}>
              <button
                type="button"
                className="nav-organizer-grip"
                data-grip={cle}
                onPointerDown={(e) => onPoigneeDown(e, cle)}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowUp') { e.preventDefault(); onPas(i, -1); }
                  if (e.key === 'ArrowDown') { e.preventDefault(); onPas(i, 1); }
                }}
                aria-labelledby={`${vid('deplacer')} ${idNom}`}
              >
                <GripVertical size={18} aria-hidden="true" />
              </button>
              <ModuleIcone size={16} strokeWidth={1.75} aria-hidden="true" className="editeur-espace-picto" />
              <span id={idNom} className="nav-organizer-label">{nomDe(id)}</span>
              <span className="nav-organizer-arrows">
                <button type="button" onClick={() => onPas(i, -1)} disabled={i === 0} aria-labelledby={`${vid('monter')} ${idNom}`}><ChevronUp size={17} aria-hidden="true" /></button>
                <button type="button" onClick={() => onPas(i, 1)} disabled={i === groupe.ids.length - 1} aria-labelledby={`${vid('descendre')} ${idNom}`}><ChevronDown size={17} aria-hidden="true" /></button>
                <button type="button" onClick={() => onRetirer(id)} aria-labelledby={`${vid('retirer')} ${idNom}`}><X size={17} aria-hidden="true" /></button>
              </span>
            </div>
          );
        })}
        {groupe.ids.length === 0 ? <p className="nav-organizer-empty">Espace vide : il ne se montre pas dans l'app.</p> : null}
      </div>
      {absents.length ? (
        <select
          className="editeur-espace-ajout"
          value=""
          aria-labelledby={`${vid('ajouter')} ${vid(`e-${groupe.id}`)}`}
          onChange={(e) => { if (e.target.value) onAjouter(e.target.value); }}
        >
          <option value="">Ajouter un module</option>
          {absents.map((item) => <option key={item.id} value={item.id}>{nomDe(item.id)}</option>)}
        </select>
      ) : null}
    </section>
  );
}
