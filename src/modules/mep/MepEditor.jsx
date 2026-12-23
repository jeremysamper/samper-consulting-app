import React from 'react';
import { dbService } from '../../services/dbService.js';
import { notifyLegacy } from '../../legacy/legacyApi.js';
import { useCartes } from '../../hooks/useCartes.js';
import { s } from './MiseEnPlace.styles.js';
import { makeSearchMatcher } from '../../utils/searchText.js';
import { messageErreur } from '../../utils/messageErreur.js';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import { Btn, Panneau } from '../../components/ui/index.jsx';

let _tmpSeq = 0;
const tmpKey = () => `tmp-${Date.now()}-${_tmpSeq++}`;

// Editeur d'une liste de mise en place : selection de recettes de l'etablissement
// (recherche + multi-selection) AVEC ajouts manuels libres (label + quantite +
// congelable oui/non). Le flag congelable est copie de la recette a l'ajout et
// reste modifiable sur l'item.
const MepEditor = ({ liste, user, etablissement, onClose }) => {
  const etabId = etablissement?.id || 'etab-1';
  const legacySB = dbService.getBridge();
  const isEdit = Boolean(liste?.id);

  // Rôle transmis : le sélecteur de carte ne propose pas les cartes cachées
  // (elles ne sont servies qu'au consultant).
  const { cartes } = useCartes(etabId, { role: user?.role, genre: 'tous' });
  const [nom, setNom] = React.useState(liste?.nom || '');
  const [dateService, setDateService] = React.useState(liste?.dateService ? String(liste.dateService).slice(0, 10) : '');
  const [recettes, setRecettes] = React.useState([]);
  const [plats, setPlats] = React.useState([]);
  const [carteId, setCarteId] = React.useState('');
  const [items, setItems] = React.useState([]);        // { key, id?, recetteId|null, label, quantite, unite, congelable }
  const [removedIds, setRemovedIds] = React.useState([]);
  const [search, setSearch] = React.useState('');
  const [manual, setManual] = React.useState({ label: '', quantite: '', unite: '', congelable: false });
  const [saving, setSaving] = React.useState(false);
  const [loading, setLoading] = React.useState(true);

  // Chargement des recettes + plats de l'etab + (si edition) des items existants.
  React.useEffect(() => {
    let mounted = true;
    (async () => {
      if (!legacySB) { setLoading(false); return; }
      try {
        const [recs, pls] = await Promise.all([
          legacySB.db.listRecettes(etabId),
          legacySB.db.listPlats(etabId),
        ]);
        if (mounted) { setRecettes(recs || []); setPlats(pls || []); }
        if (isEdit) {
          const existing = await legacySB.db.listMepItems(liste.id);
          if (mounted) {
            setItems((existing || []).map(i => ({
              key: i.id, id: i.id, recetteId: i.recetteId, label: i.label,
              quantite: i.quantite != null ? String(i.quantite) : '', unite: i.unite || '', congelable: i.congelable,
            })));
          }
        }
      } catch (err) {
        console.error('[MepEditor load]', err);
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => { mounted = false; };
  }, [legacySB, etabId, isEdit, liste?.id]);

  const selectedRecetteIds = new Set(items.filter(i => i.recetteId).map(i => i.recetteId));

  const recetteById = React.useMemo(() => {
    const m = new Map();
    (recettes || []).forEach(r => m.set(r.id, r));
    return m;
  }, [recettes]);

  // Recettes composant une carte : plats de la carte -> recettes (ordre de
  // composition), dedupliquees. Meme relation M2M que « Cartes & Recettes ».
  const recettesForCarte = React.useCallback((cid) => {
    const seen = new Set();
    const out = [];
    (plats || [])
      .filter(p => p.actif !== false && (p.carteIds || []).includes(cid))
      .forEach(p => {
        (p.recettes || [])
          .slice()
          .sort((a, b) => (a.ordre || 0) - (b.ordre || 0))
          .forEach(pr => {
            const rec = recetteById.get(pr.recetteId);
            if (rec && !seen.has(rec.id)) { seen.add(rec.id); out.push(rec); }
          });
      });
    return out;
  }, [plats, recetteById]);

  const addFromCarte = () => {
    if (!carteId) { notifyLegacy('Choisissez une carte à générer.', 'warning'); return; }
    const recs = recettesForCarte(carteId);
    if (recs.length === 0) { notifyLegacy('Cette carte ne contient aucune recette liée.', 'info'); return; }
    const already = new Set(items.filter(i => i.recetteId).map(i => i.recetteId));
    const toAdd = recs.filter(r => !already.has(r.id));
    if (toAdd.length === 0) { notifyLegacy('Toutes les recettes de cette carte sont déjà dans la liste.', 'info'); return; }
    setItems(prev => [...prev, ...toAdd.map(r => ({
      key: tmpKey(), recetteId: r.id, label: r.nom,
      quantite: '', unite: '', congelable: r.congelable ?? null,
    }))]);
    const carte = (cartes || []).find(c => c.id === carteId);
    if (!nom.trim() && carte?.nom) setNom(`Mise en place ${carte.nom}`);
    notifyLegacy(`${toAdd.length} recette${toAdd.length > 1 ? 's' : ''} ajoutée${toAdd.length > 1 ? 's' : ''} depuis « ${carte?.nom || 'la carte'} ».`, 'success');
  };

  const toggleRecette = (rec) => {
    if (selectedRecetteIds.has(rec.id)) {
      // Deselection : retire l'item ; s'il existait en base, on le marque a supprimer.
      setItems(prev => {
        const target = prev.find(i => i.recetteId === rec.id);
        if (target?.id) setRemovedIds(r => [...r, target.id]);
        return prev.filter(i => i.recetteId !== rec.id);
      });
    } else {
      setItems(prev => [...prev, {
        key: tmpKey(), recetteId: rec.id, label: rec.nom,
        quantite: '', unite: '', congelable: rec.congelable ?? null,
      }]);
    }
  };

  const removeItem = (item) => {
    if (item.id) setRemovedIds(r => [...r, item.id]);
    setItems(prev => prev.filter(i => i.key !== item.key));
  };

  const patchItem = (key, patch) => setItems(prev => prev.map(i => i.key === key ? { ...i, ...patch } : i));

  const addManual = () => {
    const label = manual.label.trim();
    if (!label) { notifyLegacy('Donne un nom à la préparation manuelle.', 'warning'); return; }
    setItems(prev => [...prev, {
      key: tmpKey(), recetteId: null, label,
      quantite: manual.quantite, unite: manual.unite, congelable: manual.congelable,
    }]);
    setManual({ label: '', quantite: '', unite: '', congelable: false });
  };

  const save = async () => {
    if (!nom.trim()) { notifyLegacy('Donne un nom à la liste.', 'warning'); return; }
    if (!legacySB) { notifyLegacy('Base de données indisponible.', 'error'); return; }
    setSaving(true);
    try {
      const savedListe = await legacySB.db.upsertMepListe({
        id: liste?.id,
        etablissementId: etabId,
        nom: nom.trim(),
        dateService: dateService || null,
        createdBy: user?.id || null,
      });
      const listeId = savedListe?.id || liste?.id;
      for (const id of removedIds) {
        try { await legacySB.db.deleteMepItem(id); } catch (e) { console.error('[deleteMepItem]', e); }
      }
      let ordre = 0;
      for (const it of items) {
        await legacySB.db.upsertMepItem({
          id: it.id,
          listeId,
          recetteId: it.recetteId,
          label: it.label,
          quantite: it.quantite,
          unite: it.unite,
          congelable: it.congelable,
          ordre: ordre++,
        });
      }
      notifyLegacy(isEdit ? 'Liste mise à jour.' : 'Liste créée.', 'success');
      onClose();
    } catch (err) {
      console.error('[MepEditor save]', err);
      notifyLegacy(messageErreur(err, 'mise en place', 'Enregistrement impossible.'), 'error');
      setSaving(false);
    }
  };

  const congChip = (val) => {
    if (val === true) return <span style={{ ...s.chipCong, ...s.chipGrosse }}>Congelable</span>;
    if (val === false) return <span style={{ ...s.chipCong, ...s.chipUrgent }}>Non congelable</span>;
    return <span style={{ ...s.chipCong, background: 'var(--bg)', color: 'var(--text2)', border: '1px solid var(--border)' }}>À qualifier</span>;
  };

  // Même recherche que partout : sans accents, par mots, dans n'importe quel ordre.
  const matchRecette = makeSearchMatcher(search);
  const recettesFiltered = (recettes || [])
    .filter(r => matchRecette(r.nom))
    .slice(0, 60);

  return (
    <div style={s.root} data-brouillon={items.length > 0 || removedIds.length > 0 ? '' : undefined}>
      <EcranTache titre={isEdit ? 'Modifier la liste' : 'Nouvelle liste de mise en place'} onRetour={onClose} />

      {/* Meta */}
      <Panneau style={s.editorCard}>
        <div style={s.formRow2}>
          <div style={s.field}>
            <label htmlFor="mep-nom" style={s.fieldLabel}>Nom de la liste</label>
            <input id="mep-nom" style={s.input} value={nom} onChange={e => setNom(e.target.value)} placeholder="Ex : Production week-end" />
          </div>
          <div style={s.field}>
            <label htmlFor="mep-date" style={s.fieldLabel}>Date de service</label>
            <input id="mep-date" type="date" style={s.input} value={dateService} onChange={e => setDateService(e.target.value)} />
          </div>
        </div>
      </Panneau>

      {/* Generer depuis une carte */}
      <Panneau style={s.editorCard}>
        <label htmlFor="mep-carte" style={s.fieldLabel}>Générer depuis une carte</label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div style={{ ...s.field, flex: 1, minWidth: 180 }}>
            <select id="mep-carte" style={s.input} value={carteId} onChange={e => setCarteId(e.target.value)}>
              <option value="">Choisir une carte…</option>
              {(cartes || []).map(c => <option key={c.id} value={c.id}>{c.nom}</option>)}
            </select>
          </div>
          <Btn variant="ghost" onClick={addFromCarte} disabled={!carteId} style={s.boutonBloc}>Ajouter les recettes de la carte</Btn>
        </div>
        <div style={{ fontSize: 'var(--t1)', color: 'var(--text2)', lineHeight: 1.5 }}>
          Ajoute toutes les recettes des plats de la carte, sans doublon. Vous pouvez ensuite compléter à la main.
        </div>
      </Panneau>

      {/* Selection courante */}
      <Panneau style={s.editorCard}>
        <div style={s.fieldLabel}>Préparations de la liste ({items.length})</div>
        {items.length === 0 ? (
          <div style={{ fontSize: 'var(--t2)', color: 'var(--text2)' }}>Sélectionnez des recettes ci-dessous ou ajoutez une préparation manuelle.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {items.map(it => (
              <div key={it.key} style={s.selItem}>
                <span style={s.selName}>{it.label}{it.recetteId ? '' : ' (manuel)'}</span>
                <div style={s.toggleGroup}>
                  <button type="button" style={{ ...s.toggleBtn, ...(it.congelable === true ? s.toggleActive : null) }} onClick={() => patchItem(it.key, { congelable: true })}>Grosse</button>
                  <button type="button" style={{ ...s.toggleBtn, ...(it.congelable === false ? s.toggleActive : null) }} onClick={() => patchItem(it.key, { congelable: false })}>Urgent</button>
                </div>
                <input style={s.qtyInput} value={it.quantite} onChange={e => patchItem(it.key, { quantite: e.target.value })} placeholder="Qté" inputMode="decimal" />
                <input style={s.uniteInput} value={it.unite} onChange={e => patchItem(it.key, { unite: e.target.value })} placeholder="Unité" />
                <button type="button" style={s.itemDel} title="Retirer" aria-label={`Retirer ${it.label}`} onClick={() => removeItem(it)}>×</button>
              </div>
            ))}
          </div>
        )}
      </Panneau>

      {/* Ajout manuel */}
      <Panneau style={s.editorCard}>
        <div style={s.fieldLabel}>Ajout manuel</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div style={{ ...s.field, flex: 2, minWidth: 160 }}>
            <input style={s.input} value={manual.label} onChange={e => setManual({ ...manual, label: e.target.value })} placeholder="Nom de la préparation" onKeyDown={e => { if (e.key === 'Enter') addManual(); }} />
          </div>
          <input style={s.qtyInput} value={manual.quantite} onChange={e => setManual({ ...manual, quantite: e.target.value })} placeholder="Qté" inputMode="decimal" />
          <input style={s.uniteInput} value={manual.unite} onChange={e => setManual({ ...manual, unite: e.target.value })} placeholder="Unité" />
          <div style={s.toggleGroup}>
            <button type="button" style={{ ...s.toggleBtn, ...(manual.congelable === true ? s.toggleActive : null) }} onClick={() => setManual({ ...manual, congelable: true })}>Grosse</button>
            <button type="button" style={{ ...s.toggleBtn, ...(manual.congelable === false ? s.toggleActive : null) }} onClick={() => setManual({ ...manual, congelable: false })}>Urgent</button>
          </div>
          <Btn variant="ghost" onClick={addManual} style={s.boutonBloc}>Ajouter</Btn>
        </div>
      </Panneau>

      {/* Recettes de l'etablissement */}
      <Panneau style={s.editorCard}>
        <label htmlFor="mep-recherche" style={s.fieldLabel}>Recettes de l'établissement</label>
        {/* Champ enveloppé : enfant direct, il gardait le cadre de la carte (exception :has(> input) de « Plus de carrés »). */}
        <div>
          <input id="mep-recherche" style={s.input} value={search} onChange={e => setSearch(e.target.value)} placeholder="Rechercher une recette…" />
        </div>
        {loading ? (
          <div style={{ fontSize: 'var(--t2)', color: 'var(--text2)' }}>Chargement des recettes…</div>
        ) : recettesFiltered.length === 0 ? (
          <div style={{ fontSize: 'var(--t2)', color: 'var(--text2)' }}>Aucune recette pour cette recherche.</div>
        ) : (
          <div style={s.pickList}>
            {recettesFiltered.map(r => {
              const sel = selectedRecetteIds.has(r.id);
              // La ligne est un label : un clic n'importe où coche la case, et la
              // case se coche aussi au clavier (Espace).
              return (
                <label key={r.id} style={{ ...s.pickRow, ...(sel ? s.pickRowSel : null) }}>
                  <input type="checkbox" style={{ width: 20, height: 20, accentColor: 'var(--accent)' }} checked={sel} onChange={() => toggleRecette(r)} aria-label={r.nom} />
                  <span style={s.pickName}>{r.nom}</span>
                  {congChip(r.congelable ?? null)}
                </label>
              );
            })}
          </div>
        )}
      </Panneau>

      <div style={s.actionsRow}>
        <Btn variant="ghost" onClick={onClose} disabled={saving} style={s.boutonBloc}>Annuler</Btn>
        <Btn variant="primary" onClick={save} disabled={saving} style={s.boutonBloc}>{saving ? 'Enregistrement…' : (isEdit ? 'Enregistrer' : 'Créer la liste')}</Btn>
      </div>
    </div>
  );
};

export default MepEditor;
