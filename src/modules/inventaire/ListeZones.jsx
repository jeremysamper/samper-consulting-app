import React from 'react';
import { Anneau, Panneau, Coche, ligneStyle } from '../../components/ui/index.jsx';
import { estCompte } from './inventaireLignes.js';
import { SANS_ZONE } from './zones.js';

// Lot B, B1 : « Je compte » ouvre l'inventaire sur la liste de ses zones, dans
// l'ordre du tour (avancementZones : zones principales, autres, « Sans zone »
// en dernier, L-5). Chaque zone dit son avancement ; un toucher ouvre ses
// produits. La progression d'ensemble et « Reprendre la quantité précédente
// pour les N restants » restent ici. Un nom de zone tapé par l'équipe est une
// donnée : jamais traduit.

export default function ListeZones({ lignes, avancement, canEdit, onOuvrirZone, onReprendreRestants }) {
  const total = lignes.length;
  const nbComptes = lignes.filter(estCompte).length;
  const restants = total - nbComptes;
  return (
    <div style={st.root}>
      <Panneau style={st.progression}>
        <Anneau part={total ? nbComptes / total : 0} couleur="var(--success-strong)" />
        <div style={st.progressionTexte}>
          <span style={{ fontSize: 'var(--t2)', color: 'var(--text)' }}>
            <span style={st.chiffre}>{nbComptes}</span> / <span>{total}</span> {total > 1 ? 'produits comptés' : 'produit compté'}
          </span>
          {canEdit && restants > 0 && nbComptes > 0 && lignes.some(l => !estCompte(l) && l.precedent != null) && (
            <button type="button" style={st.lienBtn} onClick={onReprendreRestants}>
              {restants > 1
                ? <>Reprendre la quantité précédente pour les <span>{restants}</span> restants</>
                : 'Reprendre la quantité précédente pour le dernier produit'}
            </button>
          )}
        </div>
      </Panneau>

      <Panneau style={st.liste}>
        {avancement.map((a, i) => {
          const fini = a.total > 0 && a.comptes >= a.total;
          return (
            <button
              key={a.zone || '__sans__'}
              type="button"
              className="inv-zone-ligne"
              style={{ ...ligneStyle({ derniere: i === avancement.length - 1 }), ...st.ligneBouton }}
              onClick={() => onOuvrirZone(a.zone)}
            >
              <span style={st.nom}>
                {a.zone === SANS_ZONE ? SANS_ZONE : <span data-no-translate>{a.zone}</span>}
              </span>
              <span style={{ ...st.compte, ...(fini ? st.fini : null) }}>
                {fini && <Coche taille={16} />}
                <span><span>{a.comptes}</span> / <span>{a.total}</span> comptés</span>
              </span>
              <span aria-hidden="true" style={st.chevron}>›</span>
            </button>
          );
        })}
      </Panneau>
    </div>
  );
}

const st = {
  root: { display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 },
  progression: { display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 14, padding: '12px 16px' },
  progressionTexte: { flex: '1 1 200px', minWidth: 0, display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
  chiffre: { fontSize: 'var(--t5)', fontFamily: 'var(--font-num)', fontWeight: 'var(--g-chiffre)' },
  lienBtn: { background: 'none', border: 'none', padding: '6px 0', color: 'var(--lien)', fontSize: 'var(--t1)', fontWeight: 'var(--g2)', cursor: 'pointer', fontFamily: 'var(--font)', textAlign: 'left', minHeight: 44 },
  liste: { display: 'flex', flexDirection: 'column', padding: '4px 16px', minWidth: 0 },
  ligneBouton: { width: '100%', gap: 12, background: 'transparent', borderTopWidth: 0, borderLeftWidth: 0, borderRightWidth: 0, borderRadius: 0, padding: '6px 0', cursor: 'pointer', fontFamily: 'var(--font)', textAlign: 'left', color: 'var(--text)', boxSizing: 'border-box' },
  nom: { flex: '1 1 auto', minWidth: 0, fontSize: 'var(--t3)', fontWeight: 'var(--g2)', wordBreak: 'break-word' },
  compte: { display: 'inline-flex', alignItems: 'center', gap: 6, flexShrink: 0, fontSize: 'var(--t2)', color: 'var(--text2)', whiteSpace: 'nowrap' },
  fini: { color: 'var(--success-strong)' },
  chevron: { flexShrink: 0, fontSize: 'var(--t4)', color: 'var(--text3)', lineHeight: 1 },
};
