import React from 'react';
import { Trash2 } from 'lucide-react';
import { pls } from './Planning.styles.js';
import { Btn, encadreStyle } from '../../components/ui/index.jsx';
import { fen } from '../../components/ui/fenetreStyles.js';
import { notifyLegacy, confirmLegacy } from '../../legacy/legacyApi.js';
import { useBackLayer } from '../../hooks/useBackLayer.js';
import { userDisplayName } from '../../utils/userDisplay.js';
import { MOTIFS_ABSENCE, metaMotif, periodeAbsence } from '../../utils/absences.js';

// ─────────────────────────────────────────────────────────────────────────────
// Absences de l'équipe (Planning) : congé, formation, absence.
//
// La direction les pose ici (équipier, motif, du / au) ; toute l'équipe les
// voit, dans la grille du planning et sur le tableau de bord. Les autres rôles
// ouvrent la même fenêtre en lecture seule.
//
// Pas de champ libre : le motif « Absence » couvre maladie ou raison
// personnelle sans la nommer (la ligne est lue par toute l'équipe).
// ─────────────────────────────────────────────────────────────────────────────

export default function AbsencesModal({ onClose, employees, absences, status, canWrite, creer, supprimer, aujourdhui }) {
  const [form, setForm] = React.useState({ userId: '', motif: 'conge', dateDebut: aujourdhui, dateFin: aujourdhui });
  const [enCours, setEnCours] = React.useState(false);
  useBackLayer(true, onClose, 'absences');

  const aVenir = React.useMemo(
    () => (absences || []).filter((a) => a.dateFin >= aujourdhui).sort((a, b) => a.dateDebut.localeCompare(b.dateDebut)),
    [absences, aujourdhui]
  );
  const set = (cle, valeur) => setForm((f) => {
    const suivant = { ...f, [cle]: valeur };
    // Une date de début posée après la fin entraîne la fin avec elle.
    if (cle === 'dateDebut' && suivant.dateFin < valeur) suivant.dateFin = valeur;
    return suivant;
  });

  async function ajouter(e) {
    e.preventDefault();
    if (!form.userId) { notifyLegacy('Choisissez un équipier.', 'error'); return; }
    if (!form.dateDebut || !form.dateFin) { notifyLegacy('Indiquez les dates.', 'error'); return; }
    setEnCours(true);
    try {
      const { error } = await creer(form);
      if (error) { notifyLegacy(error, 'error'); return; }
      notifyLegacy(`Enregistré : ${metaMotif(form.motif).label.toLowerCase()} pour ${userDisplayName(form.userId)}.`, 'success');
      setForm((f) => ({ ...f, userId: '' }));
    } finally {
      setEnCours(false);
    }
  }

  async function retirer(a) {
    if (!confirmLegacy(`Voulez-vous retirer cette absence de ${userDisplayName(a.userId)} (${metaMotif(a.motif).label.toLowerCase()}, ${periodeAbsence(a)}) ?`)) return;
    const { error } = await supprimer(a.id);
    if (error) notifyLegacy(error, 'error');
  }

  return (
    <div className="modal-full-overlay" style={pls.overlay} onClick={onClose}>
      <div className="modal-full" style={{ ...pls.modal, width: 520 }} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Absences de l’équipe">
        <div style={pls.modalHeader}>
          <div style={pls.modalTitle}>Absences de l’équipe</div>
          <button type="button" style={pls.closeBtn} onClick={onClose} aria-label="Fermer" className="ui-fermer">
            <span aria-hidden="true">×</span>
          </button>
        </div>

        <div style={{ ...fen.corpsSuivi, display: 'flex', flexDirection: 'column', gap: 22 }}>
          {status === 'absent' && (
            <div style={s.info}>Les absences ne sont pas encore activées sur la base de données.</div>
          )}

          {canWrite && status !== 'absent' && (
            <form onSubmit={ajouter} style={s.formulaire}>
              <div>
                <label style={pls.fieldLabel} htmlFor="absence-equipier">Équipier</label>
                <select id="absence-equipier" style={pls.fieldInput} value={form.userId} onChange={(e) => set('userId', e.target.value)}>
                  <option value="">Sélectionner…</option>
                  {employees.map((emp) => <option data-no-translate="" key={emp.id} value={emp.id}>{emp.prenom} {emp.nom}</option>)}
                </select>
              </div>
              <div>
                <span style={pls.fieldLabel}>Motif</span>
                <div className="mots" role="radiogroup" aria-label="Motif">
                  {MOTIFS_ABSENCE.map((m) => (
                    <button key={m.id} type="button" role="radio" aria-checked={form.motif === m.id} onClick={() => set('motif', m.id)}>
                      <span aria-hidden="true" style={{ ...s.point, background: m.texte }} />
                      <span>{m.label}</span>
                    </button>
                  ))}
                </div>
                <div style={s.aide}>« Absence » : maladie ou raison personnelle.</div>
              </div>
              <div style={s.dates}>
                <div>
                  <label style={pls.fieldLabel} htmlFor="absence-du">Du</label>
                  <input id="absence-du" type="date" style={pls.fieldInput} value={form.dateDebut} onChange={(e) => set('dateDebut', e.target.value)} />
                </div>
                <div>
                  <label style={pls.fieldLabel} htmlFor="absence-au">Au (inclus)</label>
                  <input id="absence-au" type="date" style={pls.fieldInput} value={form.dateFin} min={form.dateDebut} onChange={(e) => set('dateFin', e.target.value)} />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Btn type="submit" variant="primary" disabled={enCours}>{enCours ? 'Enregistrement…' : 'Ajouter l\'absence'}</Btn>
              </div>
            </form>
          )}

          {status !== 'absent' && (
            <div>
              <h3 style={fen.rubrique}>En cours et à venir</h3>
              {status === 'loading' && !aVenir.length && <div style={s.vide}>Chargement…</div>}
              {status !== 'loading' && !aVenir.length && <div style={s.vide}>Vous n’avez aucune absence prévue.</div>}
              <div>
                {aVenir.map((a) => {
                  const m = metaMotif(a.motif);
                  const enCoursAbs = a.dateDebut <= aujourdhui;
                  return (
                    <div key={a.id} className="rangee">
                      <span className="rangee-corps">
                        <span className="rangee-titre" data-no-translate>{userDisplayName(a.userId)}</span>
                        <span className="rangee-detail">
                          <span aria-hidden="true" style={{ ...s.point, display: 'inline-block', marginRight: 7, background: m.texte }} />
                          <span>{m.label}</span>, <span>{periodeAbsence(a)}</span>{enCoursAbs && <>, <span>en cours</span></>}
                        </span>
                      </span>
                      {canWrite && (
                        <button type="button" className="picto picto--danger" onClick={() => retirer(a)} aria-label={`Retirer l’absence de ${userDisplayName(a.userId)}`}>
                          <Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const s = {
  formulaire: { display: 'flex', flexDirection: 'column', gap: 16 },
  dates: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 },
  aide: { fontSize: 'var(--t2)', color: 'var(--text2)', marginTop: 6, lineHeight: 1.45 },
  // Le point de couleur d'un motif : le même que dans la grille.
  point: { width: 10, height: 10, borderRadius: '50%', flexShrink: 0 },
  vide: { fontSize: 'var(--t2)', color: 'var(--text2)', padding: '6px 0' },
  info: encadreStyle('info'),
};
