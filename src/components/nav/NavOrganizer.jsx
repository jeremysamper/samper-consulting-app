import React from 'react';
import { ChevronDown, ChevronUp, GripVertical } from 'lucide-react';
import { grouperParCategorie } from '../../modules/moduleConfig.js';

// ─────────────────────────────────────────────────────────────────────────────
// Mode « Organiser le menu » (consultant) : remplace la liste de navigation de
// la barre latérale le temps de ranger les modules.
//
// Depuis la refonte en catégories (01.12.2026), les cinq catégories sont
// fixées par moduleConfig (CATEGORIES_MENU) : on range un module à
// l'intérieur de sa catégorie, sans le faire passer dans une autre, et les
// catégories ne se renomment, ne s'ajoutent ni ne se suppriment plus.
//
//   - glisser la poignée pour déplacer un module dans sa catégorie ;
//   - ou les flèches haut et bas (au clavier aussi, sur la poignée).
// Rien n'est enregistré avant « Terminé ». L'ordre s'écrit dans
// app_settings.nav_order ([{ id, group }], group = nom de la catégorie, lu par
// les seuls paquets d'avant la refonte).
//
// Glisser-déposer en Pointer Events (pas d'API HTML5, morte au doigt) : les
// écouteurs sont posés dans le pointerdown, la position est portée par le
// geste et non relue dans l'état React.
// ─────────────────────────────────────────────────────────────────────────────

function construireGroupes(items) {
  return grouperParCategorie(items).categories.map((c) => ({ id: c.id, nom: c.label, ids: c.items.map((i) => i.id) }));
}

function deplacer(groupes, g, id, versIndex) {
  return groupes.map((groupe, index) => {
    if (index !== g) return groupe;
    const reste = groupe.ids.filter((x) => x !== id);
    const at = Math.max(0, Math.min(versIndex, reste.length));
    return { ...groupe, ids: [...reste.slice(0, at), id, ...reste.slice(at)] };
  });
}

export default function NavOrganizer({ items, getLabel, onSave, onCancel, onReset }) {
  const [groupes, setGroupes] = React.useState(() => construireGroupes(items));
  const [dragId, setDragId] = React.useState(null);
  const [slot, setSlot] = React.useState(null); // { g, i } emplacement de dépôt
  const [saving, setSaving] = React.useState(false);
  const listRef = React.useRef(null);
  const byId = React.useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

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
    const cible = i + sens;
    if (cible < 0 || cible >= groupes[g].ids.length) return;
    setGroupes((avant) => deplacer(avant, g, id, cible));
    // Le focus suit le module déplacé (le bouton est recréé à sa nouvelle place).
    requestAnimationFrame(() => listRef.current?.querySelector(`[data-grip="${id}"]`)?.focus());
  };

  // Emplacements de dépôt : avant chaque module de la catégorie du module
  // tenu, et en fin de catégorie.
  const calculerSlot = (clientY, idTenu, g) => {
    const section = listRef.current?.querySelector(`[data-group-index="${g}"]`);
    if (!section) return null;
    const rows = [...section.querySelectorAll('[data-item-id]')].filter((r) => r.dataset.itemId !== idTenu);
    const header = section.querySelector('[data-group-header]').getBoundingClientRect();
    const ys = rows.map((r) => r.getBoundingClientRect().top);
    ys.push(rows.length ? rows[rows.length - 1].getBoundingClientRect().bottom : header.bottom);
    let best = null;
    ys.forEach((y, i) => {
      const d = Math.abs(y - clientY);
      if (!best || d < best.d) best = { i, d };
    });
    return best && { g, i: best.i };
  };

  const onGripPointerDown = (e, id) => {
    if (e.button !== undefined && e.button !== 0) return;
    const at = situer(id);
    if (!at) return;
    e.preventDefault();
    const pointerId = e.pointerId;
    const scroller = listRef.current?.closest('[data-nav-scroll]');
    let current = null;
    let lastY = e.clientY;
    let raf = null;
    setDragId(id);

    const autoScroll = () => {
      if (!scroller) return;
      const r = scroller.getBoundingClientRect();
      if (lastY < r.top + 40) scroller.scrollTop -= 8;
      else if (lastY > r.bottom - 40) scroller.scrollTop += 8;
      raf = requestAnimationFrame(autoScroll);
    };
    raf = requestAnimationFrame(autoScroll);

    const move = (ev) => {
      if (ev.pointerId !== pointerId) return;
      lastY = ev.clientY;
      current = calculerSlot(ev.clientY, id, at.g);
      setSlot(current);
    };
    const up = (ev) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (raf) cancelAnimationFrame(raf);
      if (current && ev.type === 'pointerup') {
        const target = current;
        setGroupes((avant) => deplacer(avant, target.g, id, target.i));
      }
      setDragId(null);
      setSlot(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(groupes.flatMap((g) => g.ids.map((id) => ({ id, group: g.nom }))));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="nav-organizer" ref={listRef}>
      <div className="nav-organizer-intro">
        Glissez les modules par la poignée, ou utilisez les flèches, pour les ranger dans leur catégorie. Le nouvel ordre s'applique à tous les comptes.
      </div>
      {groupes.map((groupe, g) => (
        <div key={groupe.id} className="nav-organizer-group" data-group-index={g}>
          <div className="nav-organizer-header" data-group-header>
            <span className="nav-organizer-name">{groupe.nom}</span>
          </div>
          {groupe.ids.map((id, i) => {
            const item = byId.get(id);
            if (!item) return null;
            const label = getLabel(item.id, item.label);
            return (
              <React.Fragment key={id}>
                {slot && dragId !== id && slot.g === g && slot.i === groupe.ids.filter((x) => x !== dragId).indexOf(id) && <div className="nav-organizer-drop" aria-hidden="true" />}
                <div className={`nav-organizer-row${dragId === id ? ' is-dragging' : ''}`} data-item-id={id}>
                  <button
                    type="button"
                    className="nav-organizer-grip mini"
                    data-grip={id}
                    onPointerDown={(e) => onGripPointerDown(e, id)}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowUp') { e.preventDefault(); pas(id, -1); }
                      if (e.key === 'ArrowDown') { e.preventDefault(); pas(id, 1); }
                    }}
                    aria-label={`Déplacer ${label} (flèches haut et bas)`}
                  >
                    <GripVertical size={16} aria-hidden="true" />
                  </button>
                  <span className="nav-organizer-label">{label}</span>
                  <span className="nav-organizer-arrows">
                    <button type="button" className="mini" onClick={() => pas(id, -1)} disabled={i === 0} aria-label={`Monter ${label}`}><ChevronUp size={14} /></button>
                    <button type="button" className="mini" onClick={() => pas(id, 1)} disabled={i === groupe.ids.length - 1} aria-label={`Descendre ${label}`}><ChevronDown size={14} /></button>
                  </span>
                </div>
              </React.Fragment>
            );
          })}
          {slot && slot.g === g && slot.i === groupe.ids.filter((x) => x !== dragId).length && <div className="nav-organizer-drop" aria-hidden="true" />}
        </div>
      ))}
      <div className="nav-organizer-actions">
        <button type="button" className="nav-organizer-save" onClick={handleSave} disabled={saving}>
          {saving ? 'Enregistrement…' : 'Terminé'}
        </button>
        <button type="button" className="nav-organizer-ghost" onClick={onCancel} disabled={saving}>Annuler</button>
        <button type="button" className="nav-organizer-ghost" onClick={onReset} disabled={saving}>Ordre par défaut</button>
      </div>
    </div>
  );
}
