import React from 'react';
import { Fenetre, st } from '../../components/ui/Fenetres.jsx';
import { textesConfirmation } from './gestePointage.js';

// ─────────────────────────────────────────────────────────────────────────────
// Confirmation de chaque pointage d'arrivée ou de départ (19.12.2026), partagée
// par la carte « Mon service du jour » du tableau de bord et tous les pointages du
// module Planning (accueil, Pointage du jour, détail d'un horaire).
// La fenêtre dit qui pointe (utile sur une tablette partagée ou en mode PIN),
// et si c'est une arrivée ou un départ. Les deux cas limites du lot D
// (gestePointage.js) y ajoutent un rappel : un départ moins de 10 minutes
// après l'arrivée du même horaire, une arrivée hors planning moins de
// 10 minutes après le dernier départ pointé du jour.
// Rien ne part avant la réponse : ni appel, ni affichage optimiste. Annuler,
// la croix, Échap, le voile ou le geste retour rendent false et n'envoient
// rien. Aucune heure de l'appareil n'y est présentée comme l'heure
// enregistrée : c'est la base qui la pose. Le nom et l'heure du rappel
// s'écrivent dans leur propre nœud, hors traduction. Elle ne lit pas le
// réseau : elle s'ouvre et répond hors ligne.
// ─────────────────────────────────────────────────────────────────────────────

export function ConfirmationPointage({ type, nom, pourMoi = true, rappel = null, onRepondre }) {
  const t = textesConfirmation({ type, pourMoi, rappel });
  const non = React.useCallback(() => onRepondre(false), [onRepondre]);
  if (!t) return null;
  return (
    <Fenetre
      id="confirmation-pointage"
      titre={t.titre}
      onClose={non}
      largeur={420}
      // Au-dessus des messages (pile à 10000) : au téléphone, la feuille monte
      // du bas, là où le message du pointage précédent cacherait ses boutons.
      zIndex={10001}
      pied={(
        <>
          <button type="button" style={st.secondaire} onClick={non}>Annuler</button>
          <button type="button" style={st.primaire} onClick={() => onRepondre(true)}>{t.oui}</button>
        </>
      )}
    >
      {nom ? <p style={s.nom} data-no-translate>{nom}</p> : null}
      <p style={s.texte}>{t.phrase}</p>
      {t.rappel ? (
        <p style={s.texte}>
          <span>{t.rappel}</span>{' '}<span data-no-translate>{rappel.heure}.</span>
        </p>
      ) : null}
      <p style={s.note}>{t.heure}</p>
    </Fenetre>
  );
}

// demander({ type, nom, pourMoi, rappel }) rend une promesse : true pour
// pointer, false sinon. type : 'arrivee', 'depart' ou 'horsPlanning' ;
// rappel : ce que rendent confirmationDepart ou confirmationHorsPlanning.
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
  const fenetre = demande ? (
    <ConfirmationPointage
      type={demande.type}
      nom={demande.nom}
      pourMoi={demande.pourMoi !== false}
      rappel={demande.rappel || null}
      onRepondre={repondre}
    />
  ) : null;
  return { demander, fenetre };
}

const s = {
  nom: { margin: '0 0 8px', fontSize: 'var(--t4)', fontWeight: 600, lineHeight: 1.3, color: 'var(--text)' },
  texte: { margin: '0 0 8px', fontSize: 'var(--t2)', lineHeight: 1.5, color: 'var(--text)' },
  note: { margin: 0, fontSize: 'var(--t1)', lineHeight: 1.5, color: 'var(--text2)' },
};
