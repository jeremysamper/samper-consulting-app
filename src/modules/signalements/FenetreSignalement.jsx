import React from 'react';
import { Fenetre, st } from '../../components/ui/Fenetres.jsx';
import { Btn, Etat } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import { userDisplayName } from '../../utils/userDisplay.js';
import { MESSAGE_MAX, STATUTS, STATUT_NOUVEAU, dateDe, dateHeureDe, etatDe, libelleAppareil, libelleGenre, tailleEcran } from './regles.js';
import { ChampsSignalement, useFormulaire } from './FormulaireSignalement.jsx';
import { lienPhoto, messageSignalement, repondreSignalement, supprimerSignalement } from './signalementsService.js';

// ─────────────────────────────────────────────────────────────────────────────
// Un signalement ouvert : le message, la photo, d'où il vient. Le consultant
// choisit son état et y répond ; l'auteur lit la réponse, et le retire tant que
// personne ne l'a lu.
//
// Pendant une écriture la fenêtre se ferme toujours : l'écriture continue, son
// issue arrive en message.
// ─────────────────────────────────────────────────────────────────────────────

export default function FenetreSignalement({ signalement, consultant, userId, nomEcran, nomEtab, onClose, onEcrit }) {
  const [statut, setStatut] = React.useState(signalement.statut);
  const [reponse, setReponse] = React.useState(signalement.reponse);
  const [enCours, setEnCours] = React.useState(false);
  const [erreur, setErreur] = React.useState(null);
  const [confirme, setConfirme] = React.useState(false);
  // Lien signé de la photo : undefined pendant la lecture, null s'il manque.
  const [lien, setLien] = React.useState(undefined);
  const ouvertRef = React.useRef(true);
  React.useEffect(() => { ouvertRef.current = true; return () => { ouvertRef.current = false; }; }, []);
  React.useEffect(() => {
    let vivant = true;
    if (signalement.photoPath) lienPhoto(signalement.photoPath).then((u) => { if (vivant) setLien(u); });
    return () => { vivant = false; };
  }, [signalement.photoPath]);

  const peutSupprimer = consultant || (signalement.creePar === userId && signalement.statut === STATUT_NOUVEAU);

  const ecrire = async (geste, reussite) => {
    if (enCours) return;
    setErreur(null);
    setEnCours(true);
    const { error } = await geste();
    onEcrit?.();
    if (!ouvertRef.current) {
      notify(error ? messageSignalement(error) : reussite, error ? 'error' : 'success');
      return;
    }
    setEnCours(false);
    if (error) { setErreur(messageSignalement(error)); return; }
    notify(reussite, 'success');
    onClose();
  };
  const enregistrer = () => ecrire(() => repondreSignalement(signalement.id, { statut, reponse: reponse.trim() }), 'Votre réponse a été enregistrée.');
  const supprimer = () => (confirme ? ecrire(() => supprimerSignalement(signalement), 'Signalement supprimé.') : setConfirme(true));

  const etat = etatDe(signalement);
  const appareil = libelleAppareil(signalement.contexte);
  const taille = tailleEcran(signalement.contexte);

  return (
    <Fenetre
      id="signalement"
      titre={libelleGenre(signalement.genre)}
      onClose={onClose}
      largeur={600}
      pied={(
        <>
          {peutSupprimer && (
            <Btn variant="danger" onClick={supprimer} disabled={enCours} style={{ marginRight: 'auto' }}>
              {confirme ? 'Confirmer la suppression' : 'Supprimer'}
            </Btn>
          )}
          <Btn onClick={onClose}>Fermer</Btn>
          {consultant && <Btn variant="primary" onClick={enregistrer} disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</Btn>}
        </>
      )}
    >
      {signalement.bloquant && <Etat ton="danger">Bloque le travail</Etat>}
      <p className="sig-message">{signalement.message}</p>

      {signalement.photoPath && (lien ? (
        <a href={lien} target="_blank" rel="noreferrer" className="sig-image"><img src={lien} alt="Photo du signalement" /></a>
      ) : (
        <p className="phrase">{lien === undefined ? 'Nous chargeons la photo…' : "Nous n’avons pas pu afficher la photo."}</p>
      ))}

      <dl className="donnees">
        <dt>Écran</dt><dd>{nomEcran(signalement.page)}</dd>
        {nomEtab && <><dt>Établissement</dt><dd data-no-translate="">{nomEtab}</dd></>}
        {consultant && <><dt>Envoyé par</dt><dd data-no-translate="">{userDisplayName(signalement.creePar)}</dd></>}
        <dt>Envoyé le</dt><dd data-no-translate="">{dateHeureDe(signalement.creeLe)}</dd>
        {consultant && appareil && (
          <><dt>Appareil</dt><dd title={signalement.contexte.navigateur || undefined}><span>{appareil}</span>{taille && <span data-no-translate="">{`, ${taille}`}</span>}</dd></>
        )}
      </dl>

      {consultant ? (
        <>
          <div className="sig-champ">
            <span style={st.label}>État</span>
            <div className="mots" role="group" aria-label="État">
              {STATUTS.map((s) => (
                <button key={s.id} type="button" aria-pressed={s.id === statut} onClick={() => setStatut(s.id)}>{s.label}</button>
              ))}
            </div>
          </div>
          <label className="sig-champ">
            <span style={st.label}>Réponse</span>
            <textarea rows={4} maxLength={MESSAGE_MAX} value={reponse} onChange={(e) => setReponse(e.target.value)} style={{ ...st.champ, resize: 'vertical', lineHeight: 1.45 }} />
          </label>
        </>
      ) : (
        <div className="sig-champ">
          <span className="sig-retour"><Etat ton={etat.ton}>{etat.label}</Etat>{signalement.traiteLe && <span data-no-translate="" className="rangee-detail">{dateDe(signalement.traiteLe)}</span>}</span>
          {signalement.reponse
            ? <p className="sig-message">{signalement.reponse}</p>
            : signalement.statut === STATUT_NOUVEAU && <p className="phrase">Vous n’avez aucune réponse pour le moment.</p>}
        </div>
      )}
      {erreur && <p role="alert" className="phrase" data-ton="danger">{erreur}</p>}
    </Fenetre>
  );
}

// Nouveau signalement, en fenêtre : chez le consultant, la page est d'abord la
// liste de ce qu'il a à lire.
export function FenetreNouveau({ onClose, onEnvoye, ...props }) {
  const formulaire = useFormulaire({ ...props, onEnvoye: () => { onEnvoye?.(); onClose(); } });
  return (
    <Fenetre
      id="nouveau-signalement" titre="Nouveau signalement" onClose={onClose} largeur={560}
      pied={(
        <>
          <Btn onClick={onClose}>{formulaire.enCours ? 'Fermer' : 'Annuler'}</Btn>
          <Btn variant="primary" onClick={formulaire.envoyer} disabled={formulaire.enCours}>{formulaire.enCours ? 'Envoi…' : 'Envoyer'}</Btn>
        </>
      )}
    >
      <ChampsSignalement formulaire={formulaire} />
    </Fenetre>
  );
}
