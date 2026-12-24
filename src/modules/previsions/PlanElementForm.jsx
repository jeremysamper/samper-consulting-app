import { useState, useRef, useEffect } from 'react';
import { Btn } from '../../components/ui/index.jsx';
import { Fenetre, st } from '../../components/ui/Fenetres.jsx';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { ELEMENT_PAR_TYPE } from './planDecor.jsx';

// ════════════════════════════════════════════════════════════════════════════
// Nom d'un élément de décor : la zone « Cuisine », le bar « Bar à vins ».
// Seuls le bar, la banque d'accueil et les zones portent un nom ; le reste
// (tourner, dupliquer, supprimer) se fait depuis la barre du plan, l'élément
// sélectionné.
// ════════════════════════════════════════════════════════════════════════════

const SUGGESTIONS = {
  zone: 'Cuisine, WC, vestiaire, escalier, terrasse…',
  bar: 'Bar, bar à vins…',
  accueil: 'Accueil, réception…',
};

export default function PlanElementForm({ element, onClose, onSave }) {
  const isMobile = useIsMobile();
  const def = ELEMENT_PAR_TYPE.get(element.type);
  const [libelle, setLibelle] = useState(element.libelle || '');
  const [loading, setLoading] = useState(false);

  // Faux dès que la fenêtre est fermée : l'écriture partie va à son terme
  // mais ne referme plus rien (voir PlanTableForm).
  const ouvertRef = useRef(true);
  useEffect(() => {
    ouvertRef.current = true;
    return () => { ouvertRef.current = false; };
  }, []);

  async function enregistrer(e) {
    e?.preventDefault();
    setLoading(true);
    try {
      const nom = libelle.trim().slice(0, 60);
      const ok = await onSave(element.id, { libelle: nom || null });
      if (ok && ouvertRef.current) onClose();
    } finally {
      setLoading(false);
    }
  }

  return (
    <Fenetre
      id="plan-element" titre={def?.label ?? 'Élément'} largeur={420} onClose={onClose}
      pied={(
        <>
          {/* Jamais désactivé, même pendant l'écriture (voir ouvertRef). */}
          <Btn onClick={onClose}>{loading ? 'Fermer' : 'Annuler'}</Btn>
          <Btn variant="primary" type="submit" form="plan-element-nom" disabled={loading}>{loading ? 'Enregistrement…' : 'Enregistrer'}</Btn>
        </>
      )}
    >
      <form id="plan-element-nom" onSubmit={enregistrer}>
        <label>
          <span style={st.label}>Nom affiché sur le plan</span>
          <input
            type="text" value={libelle} maxLength={60} autoFocus={!isMobile}
            onChange={(e) => setLibelle(e.target.value)}
            placeholder={SUGGESTIONS[element.type] || ''} style={{ ...st.champ, marginTop: 5 }}
          />
        </label>
        <p style={{ ...st.remarque, margin: '6px 0 0' }}>Si vous laissez ce champ vide, le plan affiche « {def?.label} ».</p>
      </form>
    </Fenetre>
  );
}
