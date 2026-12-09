import React from 'react';
import { Btn } from '../../components/ui/index.jsx';
import { Fenetre, st } from '../../components/ui/Fenetres.jsx';
import { dateCH } from './inventaireLignes.js';

// ─────────────────────────────────────────────────────────────────────────────
// Date d'un inventaire en cours (lot A, A1) : les deux fenêtres de l'écran de
// comptage.
//   mode 'changer'  : la date se change à la main tant que rien n'est validé ;
//   mode 'proposer' : D1, un inventaire compté en partie et daté de plus de
//                     trois jours propose la date du jour, la personne choisit.
// onEnregistrer(date) n'écrit que la date (les quantités comptées restent) et
// rend false quand elle n'a pas été enregistrée : la fenêtre reste ouverte.
// Nombres dans leur propre nœud : la phrase reste une entrée du glossaire.
// ─────────────────────────────────────────────────────────────────────────────

const N = ({ children }) => <span data-no-translate="">{children}</span>;

export default function FenetreDateInventaire({ mode, date, aujourdhui, onEnregistrer, onClose }) {
  const [valeur, setValeur] = React.useState(date || aujourdhui);
  const [busy, setBusy] = React.useState(false);

  const enregistrer = async (nouvelle) => {
    if (busy) return;
    setBusy(true);
    let fait = false;
    try { fait = (await onEnregistrer(nouvelle)) !== false; }
    finally { setBusy(false); }
    if (fait) onClose();
  };

  if (mode === 'proposer') {
    return (
      <Fenetre
        id="inventaire-date-proposee"
        titre="Date de l'inventaire"
        onClose={onClose}
        largeur={420}
        pied={(
          <>
            <Btn onClick={onClose} disabled={busy}>Garder cette date</Btn>
            <Btn variant="primary" onClick={() => enregistrer(aujourdhui)} disabled={busy}>Dater d'aujourd'hui</Btn>
          </>
        )}
      >
        <p style={styles.phrase}>
          <span>Cet inventaire date du</span> <N>{dateCH(date)}</N>. <span>Voulez-vous le dater d'aujourd'hui ?</span>
        </p>
      </Fenetre>
    );
  }

  return (
    <Fenetre
      id="inventaire-date"
      titre="Changer la date"
      sousTitre="Seule la date change : les quantités comptées restent."
      onClose={onClose}
      largeur={420}
      pied={(
        <>
          <Btn onClick={onClose} disabled={busy}>Annuler</Btn>
          <Btn variant="primary" onClick={() => enregistrer(valeur)} disabled={busy || !valeur || valeur === date}>Enregistrer</Btn>
        </>
      )}
    >
      <label style={styles.champ}>
        <span style={st.label}>Date de l'inventaire</span>
        <input type="date" style={st.champ} value={valeur} onChange={e => setValeur(e.target.value)} />
      </label>
    </Fenetre>
  );
}

const styles = {
  phrase: { margin: 0, fontSize: 'var(--t2)', lineHeight: 1.5, color: 'var(--text)' },
  champ: { display: 'flex', flexDirection: 'column', gap: 6 },
};
