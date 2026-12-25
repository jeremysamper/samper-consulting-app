import React from 'react';
import { ArrowUp, Plus, X } from 'lucide-react';
import { Btn } from '../../components/ui/index.jsx';
import { Fenetre, fen, st } from '../../components/ui/Fenetres.jsx';
import { dbService } from '../../services/dbService.js';
import { enregistrerFormats } from '../../services/formatsService.js';
import { notifyLegacy } from '../../legacy/legacyApi.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { NOMS_RUBRIQUES, RUBRIQUE_DEFAUT } from '../../utils/categoriesBoisson.js';
import { LIBELLE_FORMAT_MAX, validerFormats } from '../../utils/formatsBoisson.js';
import PhotoUploader from '../consultant-tools/PhotoUploader.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Ajouter ou modifier une boisson (Carte des boissons) : nom, photo, rubrique,
// description, cartes de boissons où elle figure, prix de vente ou formats.
// Entrée dans un champ enregistre. Rien n'est écrit avant « Ajouter la
// boisson » ou « Enregistrer ».
//
// Une boisson est une ligne de plats : upsertPlat en garde les colonnes qu'il
// ne connaît pas. Les liens vers des cartes de mets (Cartes & Recettes, que ce
// module ne montre pas) sont conservés tels quels : seules les cartes de
// boissons se cochent ici.
//
// Formats : avec au moins un format, la caisse demande le format et prend son
// prix ; le prix de vente du plat reste en base sans servir à la caisse.
// ─────────────────────────────────────────────────────────────────────────────

const FORMATS_COURANTS = ['1 dl', '2 dl', '3 dl', '37,5 cl', '50 cl', '75 cl', '150 cl'];
const texteDePrix = (n) => (n == null || n === '' || !Number.isFinite(Number(n)) ? '' : Number(n).toFixed(2));

export default function BoissonFenetre({ boisson, carteIdDefaut, etabId, cartes = [], idsBoissons, onClose, onEnregistre }) {
  const legacySB = dbService.getBridge();
  const nouveau = !boisson?.id;
  const [b, setB] = React.useState(() => ({
    nom: boisson?.nom || '',
    categorie: boisson?.categorie || '',
    description: boisson?.description || '',
    photoUrl: boisson?.photoUrl || null,
    prix: texteDePrix(boisson?.prixVente),
    carteIds: (boisson?.carteIds || (carteIdDefaut ? [carteIdDefaut] : [])).filter((id) => idsBoissons?.has(id)),
  }));
  const [formats, setFormats] = React.useState(() => (boisson?.formats || []).map((f) => ({ id: f.id, libelle: f.libelle, prix: texteDePrix(f.prix) })));
  const [enCours, setEnCours] = React.useState(false);
  const [aSupprimer, setASupprimer] = React.useState(false);
  const maj = (patch) => setB((prev) => ({ ...prev, ...patch }));
  const majFormat = (i, patch) => setFormats((liste) => liste.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const avecFormats = formats.length > 0;

  // La fenêtre se ferme quand on veut : l'écriture va au bout et son message
  // dit la suite.
  const ouverte = React.useRef(true);
  React.useEffect(() => { ouverte.current = true; return () => { ouverte.current = false; }; }, []);

  const enregistrer = async () => {
    if (enCours || !legacySB) return;
    const nom = b.nom.trim();
    if (!nom) { notifyLegacy('Donnez un nom à la boisson.', 'warning'); return; }
    const verifies = validerFormats(formats);
    if (verifies.erreur) { notifyLegacy(verifies.erreur, 'warning'); return; }
    let prixVente = boisson?.prixVente ?? null;
    if (!verifies.formats.length) {
      const brut = b.prix.trim().replace(',', '.');
      const n = brut === '' ? null : Number(brut);
      if (n != null && (!Number.isFinite(n) || n < 0)) { notifyLegacy('Saisissez le prix en chiffres, par exemple 6.50.', 'warning'); return; }
      prixVente = n == null ? null : Math.round(n * 100) / 100;
    }
    setEnCours(true);
    try {
      const enregistre = await legacySB.db.upsertPlat({
        ...(boisson || {}),
        nom,
        categorie: b.categorie.trim() || RUBRIQUE_DEFAUT,
        description: b.description,
        photoUrl: b.photoUrl,
        prixVente,
        etablissementId: etabId,
      });
      const platId = enregistre?.id || boisson?.id;
      if (platId) {
        // Les cartes de mets du plat restent ; les cartes de boissons suivent les cases.
        const mets = (boisson?.carteIds || []).filter((id) => !idsBoissons?.has(id));
        await legacySB.db.setPlatCartes(platId, [...mets, ...b.carteIds]);
        const { error } = await enregistrerFormats({ platId, etablissementId: etabId, formats: verifies.formats, avant: boisson?.formats || [] });
        if (error) { notifyLegacy(error, 'error'); setEnCours(false); onEnregistre?.(); return; }
      }
      notifyLegacy(nouveau ? 'Boisson ajoutée à la carte.' : 'La boisson a été enregistrée.', 'success');
      onEnregistre?.();
      if (ouverte.current) onClose();
    } catch (err) {
      notifyLegacy(messageErreur(err, 'boissons', 'Vos modifications n’ont pas été enregistrées.'), 'error');
      setEnCours(false);
    }
  };

  const supprimer = async () => {
    if (!boisson?.id || !legacySB || enCours) return;
    setEnCours(true);
    try {
      await legacySB.db.deletePlat(boisson.id);
      notifyLegacy('La boisson a été supprimée.', 'success');
      onEnregistre?.();
      if (ouverte.current) onClose();
    } catch (err) {
      notifyLegacy(messageErreur(err, 'boissons'), 'error');
      setEnCours(false);
    }
  };

  const monter = (i) => setFormats((liste) => {
    if (i <= 0) return liste;
    const copie = [...liste];
    [copie[i - 1], copie[i]] = [copie[i], copie[i - 1]];
    return copie;
  });

  return (
    <Fenetre
      id="boisson-fenetre"
      titre={nouveau ? 'Nouvelle boisson' : boisson.nom}
      brut={!nouveau}
      onClose={onClose}
      largeur={540}
      pied={aSupprimer ? (
        <>
          <p className="phrase" data-ton="danger" role="alert" style={{ flex: '1 1 100%', paddingBlock: 0 }}>
            La boisson quitte les cartes et la caisse. Sa recette et les ventes passées sont gardées.
          </p>
          <Btn onClick={() => setASupprimer(false)}>Garder la boisson</Btn>
          <Btn variant="danger" onClick={supprimer} disabled={enCours}>{enCours ? 'Suppression…' : 'Supprimer la boisson'}</Btn>
        </>
      ) : (
        <>
          {!nouveau && <Btn variant="danger" onClick={() => setASupprimer(true)} style={{ marginRight: 'auto' }}>Supprimer</Btn>}
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" data-tuto="boisson-enregistrer" type="submit" form="boisson-form" disabled={enCours}>{enCours ? 'Enregistrement…' : nouveau ? 'Ajouter la boisson' : 'Enregistrer'}</Btn>
        </>
      )}
    >
      <form id="boisson-form" onSubmit={(e) => { e.preventDefault(); enregistrer(); }} style={fen.colonne}>
        <label data-tuto="boisson-nom" style={st.section}><span style={st.label}>Nom de la boisson</span>
          <input
            autoFocus={nouveau}
            type="text"
            value={b.nom}
            onChange={(e) => maj({ nom: e.target.value })}
            enterKeyHint="done"
            placeholder="Fendant du Valais"
            style={st.champ}
          />
        </label>
        <PhotoUploader
          photoUrl={b.photoUrl}
          size={88}
          onUpload={async (file) => {
            // Une boisson neuve n'a pas encore d'id : nom de fichier provisoire.
            const id = boisson?.id || ('plat-temp-' + Date.now());
            try {
              const { url } = await legacySB.db.uploadRecettePhoto({ etabId, type: 'plat', id, file });
              maj({ photoUrl: url });
            } catch (err) { notifyLegacy(`Nous n’avons pas pu envoyer votre fichier. ${messageErreur(err, 'boissons')}`, 'error'); }
          }}
          onRemove={() => maj({ photoUrl: null })}
        />
        <label data-tuto="boisson-rubrique" style={st.section}><span style={st.label}>Rubrique</span>
          <input type="text" list="boisson-rubriques" value={b.categorie} onChange={(e) => maj({ categorie: e.target.value })} placeholder="Vins blancs, Cocktails, Softs…" style={st.champ} />
          <datalist id="boisson-rubriques">
            {NOMS_RUBRIQUES.map((r) => <option key={r} value={r} />)}
          </datalist>
        </label>
        <label style={st.section}><span style={st.label}>Description pour la carte, si besoin</span>
          <textarea value={b.description} onChange={(e) => maj({ description: e.target.value })} rows={2} placeholder="Cépage, millésime, notes de dégustation…" style={{ ...st.champ, resize: 'vertical' }} />
        </label>

        <div>
          <h3 style={fen.rubrique}>Prix de vente</h3>
          <p className="phrase" style={{ paddingBlock: '0 12px' }}>
            {avecFormats
              ? 'En caisse : un seul bouton, qui demande le format.'
              : 'Pour vendre au verre et à la bouteille, ajoutez un format pour chacun.'}
          </p>
          {formats.map((f, i) => (
            <div key={f.id || `neuf-${i}`} className="boissons-ligne-format" data-boisson-format="">
              <input
                type="text"
                list="boisson-formats-courants"
                value={f.libelle}
                maxLength={LIBELLE_FORMAT_MAX}
                onChange={(e) => majFormat(i, { libelle: e.target.value })}
                placeholder="1 dl"
                aria-label="Nom du format"
                style={st.champ}
              />
              <input
                type="text"
                inputMode="decimal"
                value={f.prix}
                onChange={(e) => majFormat(i, { prix: e.target.value })}
                placeholder="0.00"
                aria-label="Prix du format"
                style={{ ...st.champ, textAlign: 'right' }}
              />
              <button type="button" className="picto" onClick={() => monter(i)} disabled={i === 0} aria-label="Monter ce format" title="Monter">
                <ArrowUp size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
              <button type="button" className="picto picto--danger" onClick={() => setFormats((liste) => liste.filter((_, j) => j !== i))} aria-label="Retirer ce format" title="Retirer">
                <X size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          ))}
          <datalist id="boisson-formats-courants">
            {FORMATS_COURANTS.map((x) => <option key={x} value={x} />)}
          </datalist>
          {!avecFormats && (
            <input type="text" inputMode="decimal" value={b.prix} onChange={(e) => maj({ prix: e.target.value })} placeholder="0.00" aria-label="Prix de vente" style={{ ...st.champ, maxWidth: 160 }} />
          )}
          <div style={{ marginTop: 6 }}>
            <Btn data-tuto="boisson-format" onClick={() => setFormats((liste) => [...liste, { id: null, libelle: '', prix: '' }])} style={{ marginLeft: -8 }}>
              <Plus size={18} strokeWidth={1.75} aria-hidden="true" />Ajouter un format
            </Btn>
          </div>
        </div>

        <div>
          <h3 style={fen.rubrique}>Cartes des boissons</h3>
          {cartes.length === 0 && <p className="phrase" style={{ paddingBlock: 0 }}>Aucune carte pour l’instant. Vous pouvez ajouter votre première carte dans Gérer.</p>}
          <div className="cases">
            {cartes.map((c) => {
              const coche = b.carteIds.includes(c.id);
              return (
                <label key={c.id}>
                  <input
                    type="checkbox"
                    checked={coche}
                    onChange={() => maj({ carteIds: coche ? b.carteIds.filter((id) => id !== c.id) : [...b.carteIds, c.id] })}
                  />
                  <span data-no-translate="">{c.nom}</span>
                </label>
              );
            })}
          </div>
        </div>
      </form>
    </Fenetre>
  );
}
