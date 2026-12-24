import React from 'react';
import { X } from 'lucide-react';
import { dbService } from '../../services/dbService.js';
import { notifyLegacy } from '../../legacy/legacyApi.js';
import { useCartes } from '../../hooks/useCartes.js';
import { makeSearchMatcher } from '../../utils/searchText.js';
import { messageErreur } from '../../utils/messageErreur.js';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import { Btn, Compte } from '../../components/ui/index.jsx';
import ChampRecherche from '../../components/ui/ChampRecherche.jsx';
import { st } from '../../components/ui/Fenetres.jsx';
import { jouer } from '../../utils/mouvement.js';
import './mep.css';

let _tmpSeq = 0;
const tmpKey = () => `tmp-${Date.now()}-${_tmpSeq++}`;

// Urgent (à faire au plus près du service) ou grosse production (en avance).
function Moment({ valeur, onChange, libelle }) {
  return (
    <span className="mots" role="group" aria-label={libelle}>
      <button type="button" aria-pressed={valeur === false} onClick={() => onChange(false)}>Urgent</button>
      <button type="button" aria-pressed={valeur === true} onClick={() => onChange(true)}>Grosse production</button>
    </span>
  );
}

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
  const champNom = React.useRef(null);
  const champManuel = React.useRef(null);

  const refuser = (champ, message) => {
    notifyLegacy(message, 'warning');
    jouer(champ.current, 'secousse');
    champ.current?.focus();
  };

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
    if (!label) { refuser(champManuel, 'Donnez un nom à la préparation.'); return; }
    setItems(prev => [...prev, {
      key: tmpKey(), recetteId: null, label,
      quantite: manual.quantite, unite: manual.unite, congelable: manual.congelable,
    }]);
    setManual({ label: '', quantite: '', unite: '', congelable: false });
  };

  const save = async () => {
    if (!nom.trim()) { refuser(champNom, 'Donnez un nom à la liste.'); return; }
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

  const libelleCongelable = (val) => (val === true ? 'congelable' : val === false ? 'non congelable' : 'congelable ou non, à préciser');

  // Même recherche que partout : sans accents, par mots, dans n'importe quel ordre.
  const matchRecette = makeSearchMatcher(search);
  const recettesFiltered = (recettes || [])
    .filter(r => matchRecette(r.nom))
    .slice(0, 60);

  return (
    <div className="mep-page" data-brouillon={items.length > 0 || removedIds.length > 0 ? '' : undefined}>
      <EcranTache titre={isEdit ? 'Modifier la liste' : 'Nouvelle liste de mise en place'} onRetour={onClose} />

      <div className="mep-editeur">
        <div className="mep-choix">
          <div className="mep-champs">
            <label>
              <span style={st.label}>Nom de la liste</span>
              <input ref={champNom} style={st.champ} value={nom} onChange={e => setNom(e.target.value)} placeholder="Ex : Production week-end" />
            </label>
            <label>
              <span style={st.label}>Date de service</span>
              <input type="date" style={st.champ} value={dateService} onChange={e => setDateService(e.target.value)} />
            </label>
          </div>

          <section>
            <h3 className="groupe-titre">Choisir des recettes</h3>
            <div className="mep-carte">
              <select style={st.champ} value={carteId} onChange={e => setCarteId(e.target.value)} aria-label="Carte">
                <option value="">Toute une carte</option>
                {(cartes || []).map(c => <option key={c.id} value={c.id}>{c.nom}</option>)}
              </select>
              <Btn onClick={addFromCarte} disabled={!carteId}>Ajouter ses recettes</Btn>
            </div>
            <ChampRecherche value={search} onChange={setSearch} placeholder="Rechercher une recette" libelle="Rechercher une recette" />
            {loading ? <p className="phrase">Chargement des recettes…</p>
              : recettesFiltered.length === 0 ? <p className="phrase">Aucune recette pour cette recherche.</p>
                : (
                  <div className="cases cases--une mep-recettes">
                    {/* La ligne est un label : toucher n'importe où coche la case. */}
                    {recettesFiltered.map(r => (
                      <label key={r.id}>
                        <input type="checkbox" checked={selectedRecetteIds.has(r.id)} onChange={() => toggleRecette(r)} />
                        <span><span>{r.nom}</span><span className="cases-aide">{libelleCongelable(r.congelable ?? null)}</span></span>
                      </label>
                    ))}
                  </div>
                )}
          </section>

          <section>
            <h3 className="groupe-titre">Ajouter autre chose</h3>
            <div className="mep-manuel">
              <input ref={champManuel} style={st.champ} value={manual.label} onChange={e => setManual({ ...manual, label: e.target.value })} placeholder="Nom de la préparation" aria-label="Nom de la préparation" onKeyDown={e => { if (e.key === 'Enter') addManual(); }} />
              <input style={st.champ} value={manual.quantite} onChange={e => setManual({ ...manual, quantite: e.target.value })} placeholder="Quantité" aria-label="Quantité" inputMode="decimal" />
              <input style={st.champ} value={manual.unite} onChange={e => setManual({ ...manual, unite: e.target.value })} placeholder="Unité" aria-label="Unité" />
            </div>
            <div className="mep-manuel-pied">
              <Moment valeur={manual.congelable} onChange={(congelable) => setManual({ ...manual, congelable })} libelle="Moment de préparation" />
              <Btn onClick={addManual}>Ajouter</Btn>
            </div>
          </section>
        </div>

        <section className="mep-composition">
          <h3 className="groupe-titre"><Compte titre="Dans la liste" n={items.length} /></h3>
          <div className="bandes">
            {items.length === 0 && <p>Cochez des recettes, ajoutez toute une carte ou écrivez une préparation.</p>}
            {items.map(it => (
              <div key={it.key} className="mep-item">
                <span className="mep-item-nom">
                  <span className="rangee-titre">{it.label}</span>
                  <Moment valeur={it.congelable} onChange={(congelable) => patchItem(it.key, { congelable })} libelle="Moment de préparation" />
                </span>
                <span className="mep-item-quantite">
                  <input style={st.champ} value={it.quantite} onChange={e => patchItem(it.key, { quantite: e.target.value })} placeholder="Quantité" aria-label="Quantité" inputMode="decimal" />
                  <input style={st.champ} value={it.unite} onChange={e => patchItem(it.key, { unite: e.target.value })} placeholder="Unité" aria-label="Unité" />
                </span>
                <button type="button" className="picto mep-retirer" title="Retirer de la liste" aria-label="Retirer de la liste" onClick={() => removeItem(it)}>
                  <X size={18} strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>

      <div className="barre-bas">
        <span />
        <Btn onClick={onClose} disabled={saving}>Annuler</Btn>
        <Btn variant="primary" onClick={save} disabled={saving}>{saving ? 'Enregistrement…' : (isEdit ? 'Enregistrer' : 'Créer la liste')}</Btn>
      </div>
    </div>
  );
};

export default MepEditor;
