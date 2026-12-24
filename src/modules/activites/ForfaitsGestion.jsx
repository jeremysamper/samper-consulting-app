import React from 'react';
import { Plus, X } from 'lucide-react';
import { Btn, Rangee } from '../../components/ui/index.jsx';
import { Fenetre } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import { Champ, Liste, Puce, Vide, h } from '../hebergement/hotelUi.jsx';
import { CATEGORIES_DROIT, chf, libelleDe } from '../hebergement/hotelData.js';

// ─────────────────────────────────────────────────────────────────────────────
// Forfaits (lot H5), direction seulement : une formule (all inclusive, spa,
// famille…), son prix par nuit facultatif, et ses droits (ce qu'elle donne,
// avec une quantité par séjour ou par jour). La base refuse l'écriture aux
// autres rôles (policies consultant et patron).
// ─────────────────────────────────────────────────────────────────────────────

const forfaitVide = () => ({ nom: '', description: '', prixParNuit: '', actif: true, ordre: 0 });
const droitVide = () => ({ libelle: '', categorie: 'boissons', quantiteParSejour: '', quantiteParJour: '' });

function ForfaitForm({ forfait, forfaits, droits, onClose }) {
  const [f, setF] = React.useState(() => (forfait ? { ...forfait, prixParNuit: forfait.prixParNuit ? String(forfait.prixParNuit) : '' } : forfaitVide()));
  const [d, setD] = React.useState(droitVide);
  const [erreur, setErreur] = React.useState('');
  const [enCours, setEnCours] = React.useState(false);
  const champ = (k) => (ev) => setF((p) => ({ ...p, [k]: ev.target.value }));
  const champD = (k) => (ev) => setD((p) => ({ ...p, [k]: ev.target.value }));
  const mesDroits = forfait ? droits.rows.filter((x) => x.forfaitId === forfait.id) : [];

  const enregistrer = async () => {
    setErreur('');
    if (!f.nom.trim()) { setErreur('Indiquez le nom du forfait pour continuer.'); return; }
    setEnCours(true);
    const valeurs = { nom: f.nom.trim(), description: f.description.trim() || null, prix_par_nuit: Number(String(f.prixParNuit).replace(',', '.')) || 0, actif: !!f.actif, ordre: parseInt(f.ordre, 10) || 0 };
    const res = forfait ? await forfaits.modifier(forfait.id, valeurs) : await forfaits.inserer(valeurs);
    setEnCours(false);
    if (res.error) { setErreur(res.error); return; }
    notify(forfait ? 'Forfait modifié.' : 'Forfait créé. Ajoutez maintenant ses droits.', 'success');
    onClose(res.data);
  };
  const ajouterDroit = async () => {
    setErreur('');
    if (!d.libelle.trim()) { setErreur('Indiquez le libellé du droit pour continuer.'); return; }
    setEnCours(true);
    const r = await droits.inserer({
      forfait_id: forfait.id, libelle: d.libelle.trim(), categorie: d.categorie,
      quantite_par_sejour: String(d.quantiteParSejour).trim() === '' ? null : Math.max(1, parseInt(d.quantiteParSejour, 10) || 1),
      quantite_par_jour: String(d.quantiteParJour).trim() === '' ? null : Math.max(1, parseInt(d.quantiteParJour, 10) || 1),
      ordre: mesDroits.length + 1,
    });
    setEnCours(false);
    if (r.error) { setErreur(r.error); return; }
    notify('Le droit a été ajouté.', 'success');
    setD(droitVide());
  };

  return (
    <Fenetre
      id="forfait-form"
      titre={forfait ? 'Modifier le forfait' : 'Nouveau forfait'}
      onClose={() => onClose(null)}
      largeur={620}
      pied={(
        <>
          <Btn onClick={() => onClose(null)}>Fermer</Btn>
          <Btn variant="primary" onClick={enregistrer} disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</Btn>
        </>
      )}
    >
      <div style={h.grille}>
        <Champ label="Nom du forfait" large><input style={h.saisie} value={f.nom} onChange={champ('nom')} placeholder="All inclusive, Spa et bien-être, Famille…" autoFocus /></Champ>
        <Champ label="Prix par nuit (CHF, 0 = compris dans le tarif)"><input type="number" min="0" step="0.05" inputMode="decimal" style={h.saisie} value={f.prixParNuit} onChange={champ('prixParNuit')} /></Champ>
        <Champ label="Ordre d'affichage"><input type="number" inputMode="numeric" style={h.saisie} value={f.ordre} onChange={champ('ordre')} /></Champ>
        <Champ label="Description" large><textarea style={{ ...h.saisie, minHeight: 56 }} value={f.description} onChange={champ('description')} placeholder="Contenu du forfait, en une phrase" /></Champ>
      </div>
      <div className="cases cases--une">
        <label>
          <input type="checkbox" checked={!!f.actif} onChange={(ev) => setF((p) => ({ ...p, actif: ev.target.checked }))} />
          <span>Forfait actif</span>
        </label>
      </div>

      {forfait && (
        <div>
          <div style={h.sousTitre}>Droits du forfait</div>
          {!mesDroits.length && <div style={h.detail}>Vous n’avez pas encore défini de droits. Ajoutez les prestations comprises dans la formule.</div>}
          {mesDroits.map((x) => (
            <Rangee
              key={x.id} brut titre={x.libelle}
              detail={(
                <>
                  <span>{libelleDe(CATEGORIES_DROIT, x.categorie)}</span>,{' '}
                  {x.quantiteParSejour != null && <><span data-no-translate>{x.quantiteParSejour}</span> <span>par séjour</span></>}
                  {x.quantiteParSejour != null && x.quantiteParJour != null && ', '}
                  {x.quantiteParJour != null && <><span data-no-translate>{x.quantiteParJour}</span> <span>par jour</span></>}
                  {x.quantiteParSejour == null && x.quantiteParJour == null && <span>sans limite</span>}
                </>
              )}
              geste={(
                <button type="button" className="picto picto--danger" aria-label="Retirer le droit" title="Retirer le droit" onClick={async () => { const r = await droits.supprimer(x.id); if (r.error) setErreur(r.error); else notify('Le droit a été retiré.', 'success'); }}>
                  <X size={18} strokeWidth={1.75} aria-hidden="true" />
                </button>
              )}
            />
          ))}
          <div style={{ ...h.grille, marginTop: 10 }}>
            <Champ label="Nouveau droit" large><input style={h.saisie} value={d.libelle} onChange={champD('libelle')} placeholder="Boissons au bar, massage de 50 minutes, vélo…" /></Champ>
            <Champ label="Catégorie">
              <select style={h.saisie} value={d.categorie} onChange={champD('categorie')}>
                {CATEGORIES_DROIT.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </Champ>
            <Champ label="Quantité par séjour (laissez vide pour ne pas fixer de limite)"><input type="number" min="1" inputMode="numeric" style={h.saisie} value={d.quantiteParSejour} onChange={champD('quantiteParSejour')} /></Champ>
            <Champ label="Quantité par jour (laissez vide pour ne pas fixer de limite)"><input type="number" min="1" inputMode="numeric" style={h.saisie} value={d.quantiteParJour} onChange={champD('quantiteParJour')} /></Champ>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
            <Btn onClick={ajouterDroit} disabled={enCours}>Ajouter le droit</Btn>
          </div>
        </div>
      )}
      {erreur && <div style={h.erreur} role="alert">{erreur}</div>}
    </Fenetre>
  );
}

export default function ForfaitsGestion({ forfaits, droits }) {
  const [form, setForm] = React.useState(null); // { forfait }
  const nbDroits = (f) => droits.rows.filter((x) => x.forfaitId === f.id).length;
  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
      <div className="pile-tete" style={{ paddingBottom: 0 }}>
        <p className="phrase">{forfaits.rows.length > 0 && <><span data-no-translate="">{forfaits.rows.length}</span> <span>{forfaits.rows.length > 1 ? 'forfaits' : 'forfait'}</span></>}</p>
        <Btn variant="primary" onClick={() => setForm({ forfait: null })}>
          <Plus size={18} strokeWidth={1.75} aria-hidden="true" />
          <span>Nouveau forfait</span>
        </Btn>
      </div>
      {forfaits.status === 'absent' && <Vide>Les forfaits ne sont pas disponibles pour le moment.</Vide>}
      {forfaits.status === 'ready' && !forfaits.rows.length && <Vide>Créez un premier forfait pour regrouper boissons, repas, spa et activités du séjour.</Vide>}
      {forfaits.rows.length > 0 && (
        <Liste>
          {forfaits.rows.map((f) => (
            <Rangee
              key={f.id} data-forfait={f.id} onClick={() => setForm({ forfait: f })} brut titre={f.nom}
              detail={f.description ? <span data-no-translate>{f.description}</span> : null}
              droite={(
                <>
                  {f.prixParNuit > 0 && <span data-no-translate>CHF {chf(f.prixParNuit)}</span>}
                  <span className="rangee-detail"><span>{nbDroits(f)}</span> <span>{nbDroits(f) > 1 ? 'droits' : 'droit'}</span></span>
                  {!f.actif && <Puce ton="neutre">Inactif</Puce>}
                </>
              )}
            />
          ))}
        </Liste>
      )}
      {form && <ForfaitForm forfait={form.forfait} forfaits={forfaits} droits={droits} onClose={(cree) => setForm(cree && !form.forfait ? { forfait: cree } : null)} />}
    </section>
  );
}
