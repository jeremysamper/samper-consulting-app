import React from 'react';
import { Btn, Panneau, ligneStyle } from '../../components/ui/index.jsx';
import {
  LIBELLES_OPERATION, OPERATION_INCONNUE, abonnerRegularisation, libelleMotif, listerRegularisation,
  pourPersonne, retirerRegularisation,
} from '../../services/offline/inventaireRegularisation.js';

// ─────────────────────────────────────────────────────────────────────────────
// Carte « À régulariser » (P0-B-24, étape 4, décision D-24-5) : les gestes
// faits hors ligne que le serveur n'a pas pris en compte au rejeu, gardés sur
// l'appareil. Rien n'y est rejoué : la personne recompte si besoin, puis
// retire la ligne. Elle voit ses propres gestes et ceux dont l'auteur est
// inconnu, dans l'établissement ouvert. Sans geste, la carte n'est pas rendue.
// ─────────────────────────────────────────────────────────────────────────────

const INTRO = "Ces gestes faits hors ligne n'ont pas été pris en compte. Recomptez ou corrigez si besoin, puis retirez-les de la liste.";

const momentDuGeste = (iso) => {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('fr-CH', {
    timeZone: 'Europe/Zurich', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  });
};

// Quantité comptée (chiffre et unité, non traduits) ; une modification de
// produit dit son geste en phrase fixe, traduite par le glossaire.
const quantite = (e) => {
  const n = Number(e.stockReel);
  return Number.isFinite(n) && e.stockReel !== null ? `${+n.toFixed(3)} ${e.unite || ''}`.trim() : '';
};

export default function ARegulariser({ userId, etablissementId }) {
  const [liste, setListe] = React.useState(() => listerRegularisation());
  React.useEffect(() => abonnerRegularisation(() => setListe(listerRegularisation())), []);
  const visibles = pourPersonne(liste, { userId, etablissementId })
    .slice()
    .sort((a, b) => String(b.geste || '').localeCompare(String(a.geste || '')));
  if (!visibles.length) return null;

  return (
    <Panneau style={st.carte}>
      <div className="no-print" data-regularisation="">
        <div style={st.titre}>À régulariser</div>
        <p style={st.intro}>{INTRO}</p>
        <div style={st.liste}>
          {visibles.map((e, i) => (
            <div key={e.id} style={{ ...ligneStyle({ derniere: i === visibles.length - 1 }), ...st.ligne }} data-regularisation-ligne={e.motif}>
              <span style={st.texte}>
                <span style={st.produit}>
                  <span data-no-translate>{e.produit || '?'}</span>
                  {e.zone ? <span data-no-translate style={st.detail}> ({e.zone})</span> : null}
                </span>
                <span style={st.detail}>
                  {e.type === 'modif'
                    ? <span>{LIBELLES_OPERATION[e.operation] || OPERATION_INCONNUE}</span>
                    : <span data-no-translate>{quantite(e)}</span>}
                  {e.geste ? <span data-no-translate>{`, ${momentDuGeste(e.geste)}`}</span> : null}
                </span>
                <span style={st.motif}>{libelleMotif(e.motif)}</span>
              </span>
              <Btn small onClick={() => setListe(retirerRegularisation(e.id))}>Retirer de la liste</Btn>
            </div>
          ))}
        </div>
      </div>
    </Panneau>
  );
}

const st = {
  carte: { marginTop: 4 },
  titre: { fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)' },
  intro: { margin: '6px 0 4px', fontSize: 'var(--t2)', lineHeight: 1.45, color: 'var(--text2)' },
  liste: { display: 'flex', flexDirection: 'column', minWidth: 0 },
  ligne: { justifyContent: 'space-between', flexWrap: 'wrap', padding: '8px 0' },
  texte: { display: 'flex', flexDirection: 'column', gap: 2, flex: '1 1 220px', minWidth: 0 },
  produit: { fontWeight: 'var(--g2)', wordBreak: 'break-word' },
  detail: { fontSize: 'var(--t1)', color: 'var(--text2)' },
  motif: { fontSize: 'var(--t1)', color: 'var(--warning-text)' },
};
