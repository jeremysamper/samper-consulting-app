import React from 'react';
import { Btn } from '../../components/ui/index.jsx';

import { pls } from './Planning.styles.js';
import { notifyLegacy } from '../../legacy/legacyApi.js';

// ─────────────────────────────────────────────────────────────────────────────
// Personnes masquées du Planning & Pointage (consultant et patron).
//
// Une personne masquée disparaît de la grille, de la vue jour et du pointage
// pour toute l'équipe de l'établissement. Ses horaires restent en base, elle
// continue de voir les siens pour pointer, et le relevé CCNT la garde.
// ─────────────────────────────────────────────────────────────────────────────

// Le contenu seul, sans fenêtre : le Planning le pose dans sa fenêtre
// « Personnes masquées » (menu « Gérer », 18.11.2026).
export default function MasquesModal({ employees, masques, masquer, afficher, roles }) {
  const [enCours, setEnCours] = React.useState(null);

  const tries = React.useMemo(
    () => [...employees].sort((a, b) => `${a.prenom} ${a.nom}`.localeCompare(`${b.prenom} ${b.nom}`, 'fr')),
    [employees]
  );
  const nbMasques = tries.filter((e) => masques.has(e.id)).length;

  async function basculer(emp) {
    if (enCours) return;
    setEnCours(emp.id);
    try {
      const estMasque = masques.has(emp.id);
      const { error } = estMasque ? await afficher(emp.id) : await masquer(emp.id);
      if (error) notifyLegacy(error, 'error');
    } finally {
      setEnCours(null);
    }
  }

  return (
    <div role="region" aria-label="Personnes masquées" style={{ minWidth: 0 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={s.aide}>
            Une personne masquée disparaît du planning et du pointage pour toute l&apos;équipe. Ses horaires sont gardés et elle peut toujours pointer.
          </div>

          {!tries.length && <div style={s.vide}>Aucun équipier dans cet établissement.</div>}

          <div>
            {tries.map((emp) => {
              const estMasque = masques.has(emp.id);
              return (
                <div key={emp.id} className="rangee">
                  <span className="rangee-corps">
                    <span className="rangee-titre" data-no-translate>{emp.prenom} {emp.nom}</span>
                    <span className="rangee-detail"><span>{roles?.[emp.role]?.label || emp.role}</span>{estMasque && <>, <span>masqué</span></>}</span>
                  </span>
                  <Btn onClick={() => basculer(emp)} disabled={enCours === emp.id}>{estMasque ? 'Afficher' : 'Masquer'}</Btn>
                </div>
              );
            })}
          </div>

          {nbMasques > 0 && <div style={s.aide}>{nbMasques > 1 ? `${nbMasques} personnes masquées.` : `${nbMasques} personne masquée.`}</div>}
        </div>
    </div>
  );
}

const s = {
  aide: { fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.45 },
  vide: { fontSize: 'var(--t2)', color: 'var(--text2)', padding: '6px 0' },
};
