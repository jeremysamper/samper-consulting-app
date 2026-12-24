import React from 'react';
import { Plus, X } from 'lucide-react';
import { Btn, Rangee } from '../../../components/ui/index.jsx';
import ChampRecherche from '../../../components/ui/ChampRecherche.jsx';
import { Fenetre, fen, st } from '../../../components/ui/Fenetres.jsx';
import { dbService } from '../../../services/dbService.js';
import { notifyLegacy } from '../../../legacy/legacyApi.js';
import { CATEGORIES_PLAT } from '../../../utils/categoriesPlat.js';
import { makeSearchMatcher } from '../../../utils/searchText.js';
import { messageErreur } from '../../../utils/messageErreur.js';
import PhotoUploader from '../../consultant-tools/PhotoUploader.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Créer ou modifier un plat, dans Cartes & Recettes : nom, photo, rubrique,
// description, cartes où il figure, recettes qui le composent. Entrée dans le
// nom enregistre. Rien n'est écrit avant « Créer le plat » / « Enregistrer » ;
// Annuler ne laisse rien. Le prix de vente se tient dans le Chiffrage : il
// n'apparaît pas ici et l'enregistrement le conserve.
//
// plat : le plat à modifier, ou null pour un nouveau plat, posé d'office sur
// carteIdDefaut (la carte affichée) ; décocher la carte retire ce seul lien.
// ─────────────────────────────────────────────────────────────────────────────

export default function PlatFenetre({ plat, carteIdDefaut, etabId, cartes = [], recettes = [], onClose, onEnregistre }) {
  const legacySB = dbService.getBridge();
  const nouveau = !plat?.id;
  const [p, setP] = React.useState(() => (plat
    ? { ...plat, carteIds: [...(plat.carteIds || [])] }
    : { nom: '', categorie: 'Plats', description: '', photoUrl: null, carteIds: carteIdDefaut ? [carteIdDefaut] : [] }));
  const depart = React.useMemo(() => (plat?.recettes || []).map(pr => pr.recetteId), [plat]);
  const [recetteIds, setRecetteIds] = React.useState(depart);
  const [recherche, setRecherche] = React.useState('');
  const [enCours, setEnCours] = React.useState(false);
  const [aSupprimer, setASupprimer] = React.useState(false);
  const maj = (patch) => setP(prev => ({ ...prev, ...patch }));

  // La fenêtre se ferme quand on veut : l'écriture va au bout et son message
  // dit la suite.
  const ouverte = React.useRef(true);
  React.useEffect(() => { ouverte.current = true; return () => { ouverte.current = false; }; }, []);

  const nomDe = (id) => recettes.find(r => r.id === id)?.nom || 'Recette';
  const match = makeSearchMatcher(recherche);
  const suggestions = match.active
    ? recettes.filter(r => !recetteIds.includes(r.id) && match(r.nom)).slice(0, 6)
    : [];
  const ajouter = (r) => { setRecetteIds(ids => [...ids, r.id]); setRecherche(''); };

  const enregistrer = async () => {
    if (enCours) return;
    if (!String(p.nom || '').trim()) { notifyLegacy('Donnez un nom au plat.', 'warning'); return; }
    if (!legacySB) return;
    setEnCours(true);
    try {
      // upsertPlat ne lit que ses colonnes : le prix de vente du plat suit tel quel.
      const enregistre = await legacySB.db.upsertPlat({ ...p, nom: String(p.nom).trim(), etablissementId: etabId });
      const platId = enregistre?.id || p.id;
      if (platId) {
        await legacySB.db.setPlatCartes(platId, p.carteIds || []);
        for (const rid of recetteIds.filter(id => !depart.includes(id))) {
          await legacySB.db.linkRecetteToPlat(platId, rid, 'composant', 0);
        }
        for (const rid of depart.filter(id => !recetteIds.includes(id))) {
          await legacySB.db.unlinkRecetteFromPlat(platId, rid);
        }
      }
      notifyLegacy(nouveau ? `Le plat « ${String(p.nom).trim()} » a été créé.` : 'Le plat a été enregistré.', 'success');
      onEnregistre?.();
      if (ouverte.current) onClose();
    } catch (err) {
      notifyLegacy(messageErreur(err, 'recettes', 'Vos modifications n’ont pas été enregistrées.'), 'error');
      setEnCours(false);
    }
  };

  const supprimer = async () => {
    if (!p.id || !legacySB || enCours) return;
    setEnCours(true);
    try {
      await legacySB.db.deletePlat(p.id);
      onEnregistre?.();
      if (ouverte.current) onClose();
    } catch (err) {
      notifyLegacy(messageErreur(err, 'recettes'), 'error');
      setEnCours(false);
    }
  };

  return (
    <Fenetre
      id="plat-fenetre"
      titre={nouveau ? 'Nouveau plat' : plat.nom}
      onClose={onClose}
      largeur={520}
      pied={aSupprimer ? (
        <>
          <p className="phrase" data-ton="danger" role="alert" style={{ flex: '1 1 100%', paddingBlock: 0 }}>Les recettes du plat sont gardées.</p>
          <Btn onClick={() => setASupprimer(false)}>Garder le plat</Btn>
          <Btn variant="danger" onClick={supprimer} disabled={enCours}>{enCours ? 'Suppression…' : 'Supprimer le plat'}</Btn>
        </>
      ) : (
        <>
          {!nouveau && <Btn variant="danger" onClick={() => setASupprimer(true)} style={{ marginRight: 'auto' }}>Supprimer</Btn>}
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" type="submit" form="plat-form" disabled={enCours}>{enCours ? 'Enregistrement…' : nouveau ? 'Créer le plat' : 'Enregistrer'}</Btn>
        </>
      )}
    >
      <form id="plat-form" onSubmit={(e) => { e.preventDefault(); enregistrer(); }} style={fen.colonne}>
        <label style={st.section}><span style={st.label}>Nom du plat</span>
          <input
            autoFocus={nouveau}
            type="text"
            value={p.nom || ''}
            onChange={e => maj({ nom: e.target.value })}
            enterKeyHint="done"
            placeholder="Filet de bœuf Rossini"
            style={st.champ}
          />
        </label>
        <PhotoUploader
          photoUrl={p.photoUrl}
          size={88}
          onUpload={async (file) => {
            // Un plat neuf n'a pas encore d'id : nom de fichier provisoire.
            const id = p.id || ('plat-temp-' + Date.now());
            try {
              const { url } = await legacySB.db.uploadRecettePhoto({ etabId, type: 'plat', id, file });
              maj({ photoUrl: url });
            } catch (err) { notifyLegacy(`Nous n’avons pas pu envoyer votre fichier. ${messageErreur(err, 'recettes')}`, 'error'); }
          }}
          onRemove={() => maj({ photoUrl: null })}
        />
        <label style={st.section}><span style={st.label}>Rubrique</span>
          <select value={p.categorie || 'Plats'} onChange={e => maj({ categorie: e.target.value })} style={st.champ}>
            {[...new Set([...CATEGORIES_PLAT, p.categorie].filter(Boolean))].map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label style={st.section}><span style={st.label}>Description pour la carte, si besoin</span>
          <textarea value={p.description || ''} onChange={e => maj({ description: e.target.value })} rows={2} style={{ ...st.champ, resize: 'vertical' }} />
        </label>
        <div>
          <h3 style={fen.rubrique}>Cartes</h3>
          {cartes.length === 0 && <p className="phrase" style={{ paddingBlock: 0 }}>Aucune carte pour l’instant. Vous pouvez ajouter votre première carte dans Gérer.</p>}
          <div className="cases">
            {cartes.map((c) => {
              const coche = (p.carteIds || []).includes(c.id);
              return (
                <label key={c.id}>
                  <input
                    type="checkbox"
                    checked={coche}
                    onChange={() => maj({ carteIds: coche ? (p.carteIds || []).filter(id => id !== c.id) : [...(p.carteIds || []), c.id] })}
                  />
                  <span>{c.nom}</span>
                </label>
              );
            })}
          </div>
        </div>
        <div>
          <h3 style={fen.rubrique}>Recettes du plat</h3>
          {recetteIds.map(id => (
            <Rangee
              key={id}
              titre={nomDe(id)}
              geste={(
                <button type="button" className="picto" aria-label="Retirer cette recette" title="Retirer" style={{ marginRight: -11 }} onClick={() => setRecetteIds(ids => ids.filter(x => x !== id))}>
                  <X size={18} strokeWidth={1.75} aria-hidden="true" />
                </button>
              )}
            />
          ))}
          <ChampRecherche
            value={recherche}
            onChange={setRecherche}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (suggestions[0]) ajouter(suggestions[0]); } }}
            placeholder="Ajouter une recette"
            libelle="Ajouter une recette au plat"
            style={{ display: 'flex', maxWidth: 'none', marginTop: 6 }}
          />
          {suggestions.map(r => (
            <Rangee key={r.id} titre={r.nom} droite={<Plus size={18} strokeWidth={1.75} aria-hidden="true" />} onClick={() => ajouter(r)} />
          ))}
          {match.active && suggestions.length === 0 && <p className="phrase">Vous n’avez pas d’autre recette portant ce nom.</p>}
        </div>
      </form>
    </Fenetre>
  );
}
