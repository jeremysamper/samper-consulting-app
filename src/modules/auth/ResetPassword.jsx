import { useState } from 'react';
import { notify } from '../../components/toast/index.js';
import { authService } from '../../services/supabase.js';
import { authErrorMessage, MIN_PASSWORD_LENGTH, validateNewPassword } from './authMessages.js';
import CadreConnexion, { ChampMotDePasse, Erreur, Titre } from './CadreConnexion.jsx';

/**
 * Écran « nouveau mot de passe », affiché quand l'app est ouverte depuis le
 * lien reçu par mail. Le lien a déjà ouvert une session côté supabase-js : il
 * ne reste qu'à poser le nouveau mot de passe.
 *
 * @param ready       l'état d'auth est résolu (INITIAL_SESSION passé)
 * @param hasSession  le lien a bien ouvert une session (sinon lien mort)
 * @param email       adresse du compte concerné, pour lever tout doute
 * @param linkErrorCode  code d'erreur renvoyé dans l'URL (otp_expired…)
 * @param onDismiss   quitte l'écran (URL nettoyée par le hook appelant)
 */
export default function ResetPassword({ ready, hasSession, email, linkErrorCode, onDismiss }) {
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [reveal, setReveal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Lien mort : soit Supabase l'a explicitement refusé (#error=…), soit il n'a
  // ouvert aucune session. Dans les deux cas, inutile d'afficher le formulaire.
  const linkIsDead = ready && (Boolean(linkErrorCode) || !hasSession);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    const invalid = validateNewPassword(password, confirmation);
    if (invalid) {
      setError(invalid);
      return;
    }

    setLoading(true);
    try {
      await authService.updatePassword(password);
      notify('Mot de passe mis à jour', 'success');
      // La session ouverte par le lien reste valable : on entre dans l'app sans
      // refaire saisir l'identifiant qui vient d'être choisi.
      onDismiss();
    } catch (err) {
      setError(authErrorMessage(err, 'Impossible de mettre à jour le mot de passe.'));
    } finally {
      setLoading(false);
    }
  }

  if (!ready) {
    return (
      <CadreConnexion etape="verification">
        <Titre>Nouveau mot de passe</Titre>
        <p className="cx-texte" role="status">Vérification du lien…</p>
      </CadreConnexion>
    );
  }

  if (linkIsDead) {
    return (
      <CadreConnexion etape="lien-mort">
        <Titre>Lien expiré</Titre>
        <p className="cx-texte">Un lien est valable une heure, pour une seule utilisation.</p>
        <p className="cx-texte">Demandez-en un nouveau avec « Mot de passe oublié ? », puis ouvrez l&apos;e-mail sur ce même appareil.</p>
        <button type="button" className="cx-action" onClick={onDismiss}>Retour à la connexion</button>
      </CadreConnexion>
    );
  }

  return (
    <CadreConnexion etape="mot-de-passe" retour={{ enBas: true, libelle: 'Annuler', court: 'Annuler', onClick: onDismiss, desactive: loading }}>
      <Titre>Nouveau mot de passe</Titre>
      {email && <p className="cx-texte"><span>Pour le compte</span> <b data-no-translate="">{email}</b></p>}
      <form onSubmit={handleSubmit}>
        <ChampMotDePasse
          id="cx-nouveau" libelle="Mot de passe" visible={reveal} onVisible={setReveal}
          autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)}
          placeholder={`${MIN_PASSWORD_LENGTH} caractères minimum`} required disabled={loading} autoFocus
        />
        <ChampMotDePasse
          id="cx-confirmation" libelle="Confirmer le mot de passe" visible={reveal} onVisible={setReveal}
          autoComplete="new-password" value={confirmation} onChange={(event) => setConfirmation(event.target.value)}
          placeholder="Retapez le même mot de passe" required disabled={loading}
        />
        <Erreur>{error}</Erreur>
        <button type="submit" className="cx-action" disabled={loading}>{loading ? 'Enregistrement…' : 'Enregistrer le mot de passe'}</button>
      </form>
    </CadreConnexion>
  );
}
