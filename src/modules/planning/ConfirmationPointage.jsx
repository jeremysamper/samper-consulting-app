import React from 'react';
import { Fenetre, st } from '../../components/ui/Fenetres.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Confirmation d'un pointage (lot D de l'audit du planning, 16.12.2026),
// partagée par la carte « Votre service » du tableau de bord et le pointage du
// module Planning. Deux cas seulement (gestePointage.js) : un départ moins de
// 10 minutes après l'arrivée du même horaire, une arrivée hors planning moins
// de 10 minutes après le dernier départ pointé du jour.
// Rien ne part avant la réponse : ni appel, ni affichage optimiste. Annuler,
// la croix, Échap, le voile ou le geste retour rendent false et n'envoient
// rien. L'heure s'écrit dans son propre nœud, hors traduction.
// ─────────────────────────────────────────────────────────────────────────────

const TEXTES = {
  depart: {
    titre: 'Pointer votre départ ?',
    rappel: 'Vous avez pointé votre arrivée à',
    question: 'Voulez-vous vraiment pointer votre départ maintenant ?',
    oui: 'Pointer le départ',
  },
  horsPlanning: {
    titre: 'Nouvelle arrivée ?',
    rappel: 'Vous avez pointé votre départ à',
    question: 'Voulez-vous pointer une nouvelle arrivée, hors planning ?',
    oui: "Pointer l'arrivée",
  },
};

export function ConfirmationPointage({ type, heure, onRepondre }) {
  const t = TEXTES[type];
  const non = React.useCallback(() => onRepondre(false), [onRepondre]);
  if (!t) return null;
  return (
    <Fenetre
      id="confirmation-pointage"
      titre={t.titre}
      onClose={non}
      largeur={420}
      // Au-dessus des messages (pile à 10000) : au téléphone, la feuille monte
      // du bas, là où le message de l'arrivée qui vient d'être pointée
      // cacherait ses deux boutons.
      zIndex={10001}
      pied={(
        <>
          <button type="button" style={st.secondaire} onClick={non}>Annuler</button>
          <button type="button" style={st.primaire} onClick={() => onRepondre(true)}>{t.oui}</button>
        </>
      )}
    >
      <p style={s.texte}>
        <span>{t.rappel}</span>{' '}<span data-no-translate>{heure}.</span>{' '}
        <span>{t.question}</span>
      </p>
    </Fenetre>
  );
}

// demander({ type, heure }) rend une promesse : true pour pointer, false sinon.
// Une demande encore ouverte (double geste) vaut une réponse négative.
// La fenêtre se rend par `fenetre`, n'importe où dans l'écran (portail).
export function useConfirmationPointage() {
  const [demande, setDemande] = React.useState(null);
  const demandeRef = React.useRef(null);
  const demander = React.useCallback((conf) => {
    demandeRef.current?.resolve(false);
    return new Promise((resolve) => {
      demandeRef.current = { ...conf, resolve };
      setDemande(demandeRef.current);
    });
  }, []);
  const repondre = React.useCallback((oui) => {
    const d = demandeRef.current;
    demandeRef.current = null;
    setDemande(null);
    d?.resolve(oui);
  }, []);
  // Écran démonté pendant la question : rien ne part.
  React.useEffect(() => () => { demandeRef.current?.resolve(false); demandeRef.current = null; }, []);
  const fenetre = demande ? <ConfirmationPointage type={demande.type} heure={demande.heure} onRepondre={repondre} /> : null;
  return { demander, fenetre };
}

const s = {
  texte: { margin: 0, fontSize: 'var(--t2)', lineHeight: 1.5, color: 'var(--text)' },
};
