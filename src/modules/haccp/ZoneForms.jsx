import React from 'react';
import { alertLegacy } from '../../legacy/legacyApi.js';
import { CRENEAU_LABELS, CTRL_TYPES, FREQ_OPTIONS, ZONE_TYPES } from './HACCP.constants.js';
import { hs } from './HACCP.styles.js';
import { heureEnMinutes } from './HACCP.utils.js';
import { peutEtreNegatif } from './haccpJour.js';
import ChampTemperature from './ChampTemperature.jsx';
import { JOURS_SEMAINE } from './JoursCreneau.jsx';
import { ChoixMultiple } from '../compte/sections/reglagesMaisonUi.jsx';
import { LigneInterrupteur } from '../roles/Interrupteur.jsx';
import { Btn } from '../../components/ui/index.jsx';

const TOUS_LES_JOURS = [1, 2, 3, 4, 5, 6, 7];

// Un réglage oui ou non d'un formulaire : sa phrase, puis l'interrupteur.
// Le pied d'un formulaire : supprimer à gauche, annuler, puis enregistrer.
function PiedForm({ onDelete, onCancel, onSave, libelle }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 18px', justifyContent: 'flex-end', marginTop: 20 }}>
      {onDelete && <Btn variant="danger" onClick={onDelete} style={{ marginRight: 'auto' }}>Supprimer</Btn>}
      <Btn onClick={onCancel}>Annuler</Btn>
      <Btn variant="primary" onClick={onSave}>{libelle}</Btn>
    </div>
  );
}

export const ZoneForm = ({ zone, onSave, onDelete, onCancel }) => {
  const [f, setF] = React.useState(zone || { nom:'', type:'froid', cible:'', min:'', max:'', unite:'°C', icone:'❄', actif:true });

  const handleSave = () => {
    if (!f.nom.trim() || f.cible === '') { alertLegacy('Indiquez le nom et la température cible.'); return; }
    onSave({
      ...f,
      id: f.id || 'z'+Date.now(),
      cible: parseFloat(f.cible),
      min: f.min !== '' ? parseFloat(f.min) : null,
      max: f.max !== '' ? parseFloat(f.max) : null,
    });
  };

  return (
    <div className="modal-full-overlay" style={hs.overlay} onClick={onCancel}>
      <div className="modal-full" style={{...hs.modal, width:520}} onClick={e=>e.stopPropagation()}>
        <div style={hs.modalHeader}>
          <div style={hs.modalTitle}>{zone?.id ? 'Modifier la zone' : 'Ajouter une zone'}</div>
          <button type="button" className="ui-fermer" aria-label="Fermer" style={hs.closeBtn} onClick={onCancel}>×</button>
        </div>
        <div style={hs.modalBody}>
          <div style={{display:'flex',flexDirection:'column',gap:14}}>

            {/* Nom */}
            <div style={hs.field}>
              <label style={hs.fLabel}>Nom de la zone / équipement *</label>
              <input style={hs.fInput} placeholder="ex. Friteuse 1, Vitrine réfrigérée…"
                value={f.nom} onChange={e=>setF({...f,nom:e.target.value})}/>
            </div>

            {/* Type (l'icône suit le type, elle n'est plus affichée) */}
            <div style={hs.field}>
              <label style={hs.fLabel}>Type d'équipement</label>
              <select style={hs.fInput} value={f.type} onChange={e=>setF({...f,type:e.target.value,icone:ZONE_TYPES.find(t=>t.id===e.target.value)?.icones[0]||'◉'})}>
                {ZONE_TYPES.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            </div>

            {/* Températures */}
            <div>
              <div style={hs.rubrique}>Plage de conformité</div>
              <div style={{display:'grid',gridTemplateColumns:`repeat(auto-fit, minmax(${peutEtreNegatif(f) ? 140 : 104}px, 1fr))`,gap:10}}>
                <div style={hs.field}>
                  <label style={hs.fLabel}>Cible *</label>
                  <ChampTemperature zone={f} step="0.5" style={hs.fInput} placeholder="ex. 4"
                    valeur={f.cible} onValeur={cible=>setF({...f,cible})}/>
                </div>
                <div style={hs.field}>
                  <label style={hs.fLabel}>Min autorisé</label>
                  <ChampTemperature zone={f} step="0.5" style={hs.fInput} placeholder="ex. 0"
                    valeur={f.min} onValeur={min=>setF({...f,min})}/>
                </div>
                <div style={hs.field}>
                  <label style={hs.fLabel}>Max autorisé</label>
                  <ChampTemperature zone={f} step="0.5" style={hs.fInput} placeholder="Si vous laissez ce champ vide, aucun élément ne sera retenu."
                    valeur={f.max} onValeur={max=>setF({...f,max})}/>
                </div>
                <div style={hs.field}>
                  <label style={hs.fLabel}>Unité</label>
                  <select style={hs.fInput} value={f.unite} onChange={e=>setF({...f,unite:e.target.value})}>
                    {['°C','°F','%','bar','pH'].map(u=><option key={u}>{u}</option>)}
                  </select>
                </div>
              </div>
              {/* Aperçu plage */}
              {f.cible !== '' && (
                <div style={{marginTop:10,fontSize: 'var(--t2)',color:'var(--text2)',display:'flex',flexWrap:'wrap',gap:'4px 16px'}}>
                  <span>Cible : <strong style={{color: 'var(--text)'}}>{f.cible}{f.unite}</strong></span>
                  <span>Plage : <strong style={{color: 'var(--text)'}}>{f.min!==''?f.min:'-'} à {f.max!==''?f.max:'+∞'}{f.unite}</strong></span>
                </div>
              )}
            </div>

            {/* Actif */}
            <LigneInterrupteur checked={f.actif} onChange={()=>setF({...f,actif:!f.actif})} label="Zone active">Zone active (visible dans les relevés)</LigneInterrupteur>
          </div>

          <PiedForm onDelete={zone?.id ? onDelete : null} onCancel={onCancel} onSave={handleSave} libelle={zone?.id ? 'Enregistrer' : 'Ajouter la zone'} />
        </div>
      </div>
    </div>
  );
};

// ─── Formulaire contrôle (add/edit) ───
export const CtrlForm = ({ ctrl, onSave, onDelete, onCancel }) => {
  const [f, setF] = React.useState(ctrl || { label:'', type:'hygiene', frequence:'Quotidien', actif:true, description:'' });

  const handleSave = () => {
    if (!f.label.trim()) { alertLegacy('Donnez un nom à cet élément pour continuer.'); return; }
    onSave({ ...f, id: f.id || 'c'+Date.now() });
  };

  return (
    <div className="modal-full-overlay" style={hs.overlay} onClick={onCancel}>
      <div className="modal-full" style={{...hs.modal,width:480}} onClick={e=>e.stopPropagation()}>
        <div style={hs.modalHeader}>
          <div style={hs.modalTitle}>{ctrl?.id ? 'Modifier le contrôle' : 'Ajouter un contrôle'}</div>
          <button type="button" className="ui-fermer" aria-label="Fermer" style={hs.closeBtn} onClick={onCancel}>×</button>
        </div>
        <div style={hs.modalBody}>
          <div style={{display:'flex',flexDirection:'column',gap:14}}>
            <div style={hs.field}>
              <label style={hs.fLabel}>Intitulé du contrôle *</label>
              <input style={hs.fInput} placeholder="ex. Nettoyage friteuse, Relevé huile friture…"
                value={f.label} onChange={e=>setF({...f,label:e.target.value})}/>
            </div>
            <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:12}}>
              <div style={hs.field}>
                <label style={hs.fLabel}>Catégorie</label>
                <select style={hs.fInput} value={f.type} onChange={e=>setF({...f,type:e.target.value})}>
                  {CTRL_TYPES.map(t=><option key={t.id} value={t.id}>{t.label}</option>)}
                </select>
              </div>
              <div style={hs.field}>
                <label style={hs.fLabel}>Fréquence</label>
                <select style={hs.fInput} value={f.frequence} onChange={e=>setF({...f,frequence:e.target.value})}>
                  {FREQ_OPTIONS.map(o=><option key={o}>{o}</option>)}
                </select>
              </div>
            </div>
            <div style={hs.field}>
              <label style={hs.fLabel}>Description / procédure (optionnel)</label>
              <textarea style={{...hs.fInput,resize:'vertical',minHeight:72}}
                placeholder="Détail du contrôle, méthode, seuils attendus…"
                value={f.description||''} onChange={e=>setF({...f,description:e.target.value})}/>
            </div>
            <LigneInterrupteur checked={f.actif} onChange={()=>setF({...f,actif:!f.actif})} label="Contrôle actif">Contrôle actif</LigneInterrupteur>
          </div>
          <PiedForm onDelete={ctrl?.id ? onDelete : null} onCancel={onCancel} onSave={handleSave} libelle={ctrl?.id ? 'Enregistrer' : 'Ajouter le contrôle'} />
        </div>
      </div>
    </div>
  );
};

// ─── Formulaire créneau de relevé (add/edit) ───
// L'unicité de l'heure est garantie en base (uq_haccp_creneaux_etab_heure) ;
// on la vérifie aussi ici pour rendre un message lisible plutôt qu'une erreur
// Postgres brute en pleine configuration.
export const CreneauForm = ({ creneau, creneaux = [], onSave, onDelete, onCancel }) => {
  const [f, setF] = React.useState(() => {
    const base = creneau || { label: '', heure: '', actif: true };
    // Sans jours réglés, le créneau vaut chaque jour : les sept sont choisis.
    return { ...base, jours: Array.isArray(base.jours) && base.jours.length ? base.jours : TOUS_LES_JOURS };
  });

  const handleSave = () => {
    if (!f.label.trim()) { alertLegacy('Indiquez le nom du créneau pour continuer.'); return; }
    if (heureEnMinutes(f.heure) == null) { alertLegacy('Renseignez une heure valide.'); return; }
    const doublon = creneaux.find(c => c.id !== f.id && c.heure === f.heure);
    if (doublon) { alertLegacy(`Un créneau existe déjà à ${f.heure} (« ${doublon.label} »).`); return; }
    if (!f.jours.length) { alertLegacy('Choisissez au moins un jour de relevé.'); return; }
    // Les sept jours : aucun réglage (null), le créneau vaut chaque jour.
    const jours = f.jours.length === 7 ? null : f.jours;
    onSave({ ...f, jours, label: f.label.trim(), id: f.id || 'hcr-' + Date.now() });
  };

  return (
    <div className="modal-full-overlay" style={hs.overlay} onClick={onCancel}>
      <div className="modal-full" style={{ ...hs.modal, width: 440 }} onClick={e => e.stopPropagation()}>
        <div style={hs.modalHeader}>
          <div style={hs.modalTitle}>{creneau?.id ? 'Modifier le créneau' : 'Ajouter un créneau'}</div>
          <button type="button" className="ui-fermer" aria-label="Fermer" style={hs.closeBtn} onClick={onCancel}>×</button>
        </div>
        <div style={hs.modalBody}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={hs.field}>
              <label style={hs.fLabel}>Nom de la tournée *</label>
              <input style={hs.fInput} placeholder="ex. Ouverture, Avant service du soir…"
                value={f.label} onChange={e => setF({ ...f, label: e.target.value })} />
              <div className="mots" role="group" aria-label="Noms proposés">
                {CRENEAU_LABELS.map(l => (
                  <button key={l} type="button" aria-pressed={f.label === l} onClick={() => setF({ ...f, label: l })}>{l}</button>
                ))}
              </div>
            </div>

            <div style={hs.field}>
              <label style={hs.fLabel}>Heure prévue *</label>
              <input type="time" style={{ ...hs.fInput, fontSize: 'var(--t3)', maxWidth: 180 }}
                value={f.heure} onChange={e => setF({ ...f, heure: e.target.value })} />
              <div style={{ fontSize: 'var(--t1)', color: 'var(--text2)', lineHeight: 1.4 }}>
                Vous pouvez aussi faire un relevé à une autre heure.
              </div>
            </div>

            <div style={hs.field}>
              <span style={hs.fLabel}>Jours de relevé</span>
              <ChoixMultiple label="Jours de relevé" options={JOURS_SEMAINE} valeurs={f.jours} onChange={(jours) => setF({ ...f, jours })} />
              <div style={{ fontSize: 'var(--t1)', color: 'var(--text2)', lineHeight: 1.4 }}>
                Jours où ce relevé est attendu.
              </div>
            </div>

            <LigneInterrupteur checked={f.actif} onChange={() => setF({ ...f, actif: !f.actif })} label="Créneau actif">Créneau actif (proposé à la saisie)</LigneInterrupteur>
          </div>

          <PiedForm onDelete={creneau?.id ? onDelete : null} onCancel={onCancel} onSave={handleSave} libelle={creneau?.id ? 'Enregistrer' : 'Ajouter le créneau'} />
        </div>
      </div>
    </div>
  );
};

// ─── MODULE PRINCIPAL ───
// ─── ZoneTile : composant global (PAS imbriqué dans HACCP) ───
// Reçoit toutes ses données via props pour éviter le problème des hooks inline
