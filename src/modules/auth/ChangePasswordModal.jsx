import { useEffect, useId, useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { notify } from '../../components/toast/index.js';
import { Btn } from '../../components/ui/index.jsx';
import { Fenetre, st } from '../../components/ui/Fenetres.jsx';
import { fen } from '../../components/ui/fenetreStyles.js';
import { authService } from '../../services/supabase.js';
import { jouer } from '../../utils/mouvement.js';
import { authErrorMessage, MIN_PASSWORD_LENGTH, validateNewPassword } from './authMessages.js';

/**
 * Changement volontaire du mot de passe, pour un utilisateur déjà connecté.
 * Le mot de passe actuel est revérifié avant d'en poser un nouveau : un poste
 * laissé ouvert en cuisine ne doit pas suffire à s'approprier le compte.
 *
 * La fenêtre se ferme toujours, même pendant l'écriture. Si la réponse arrive
 * après, un message dit ce qui s'est passé.
 */
export default function ChangePasswordModal({ email, onClose }) {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [reveal, setReveal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const idForm = useId();
  const champActuel = useRef(null);
  const champNeuf = useRef(null);
  const champConfirmation = useRef(null);
  const ouvert = useRef(true);
  useEffect(() => {
    ouvert.current = true;
    return () => { ouvert.current = false; };
  }, []);

  const refuser = (message, champ) => {
    if (!ouvert.current) { notify(message, 'error'); return; }
    setError(message);
    jouer(champ.current, 'secousse');
    champ.current?.focus();
  };

  async function handleSubmit(event) {
    event.preventDefault();
    if (loading) return;
    setError('');

    if (!current) { refuser('Saisissez votre mot de passe actuel.', champActuel); return; }
    const invalid = validateNewPassword(password, confirmation);
    if (invalid) { refuser(invalid, password.length < MIN_PASSWORD_LENGTH ? champNeuf : champConfirmation); return; }
    if (current === password) { refuser('Choisissez un mot de passe différent de l’ancien.', champNeuf); return; }

    setLoading(true);
    try {
      try {
        await authService.verifyPassword(email, current);
      } catch (_) {
        // On ne relaie pas le message Supabase ici : la seule cause utile est
        // « ce n'est pas le bon mot de passe actuel ».
        refuser('Vérifiez le mot de passe actuel.', champActuel);
        return;
      }

      await authService.updatePassword(password);
      notify('Votre mot de passe a été mis à jour.', 'success');
      if (ouvert.current) onClose();
    } catch (err) {
      refuser(authErrorMessage(err, 'Nous n’avons pas pu mettre à jour votre mot de passe.'), champNeuf);
    } finally {
      if (ouvert.current) setLoading(false);
    }
  }

  const Oeil = reveal ? EyeOff : Eye;
  return (
    <Fenetre
      id="mot-de-passe"
      titre="Changer mon mot de passe"
      sousTitre={<span data-no-translate="" style={{ overflowWrap: 'anywhere' }}>{email}</span>}
      onClose={onClose}
      largeur={420}
      pied={(
        <>
          <Btn onClick={onClose}>{loading ? 'Fermer' : 'Annuler'}</Btn>
          <Btn variant="primary" type="submit" form={idForm} disabled={loading}>{loading ? 'Enregistrement…' : 'Enregistrer'}</Btn>
        </>
      )}
    >
      <form id={idForm} onSubmit={handleSubmit} style={fen.colonne}>
        <label>
          <span style={st.label}>Mot de passe actuel</span>
          <input
            ref={champActuel}
            type="password"
            autoComplete="current-password"
            style={st.champ}
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
            required
            autoFocus
          />
        </label>
        <label>
          <span style={st.label}>Nouveau mot de passe</span>
          <input
            ref={champNeuf}
            type={reveal ? 'text' : 'password'}
            autoComplete="new-password"
            style={st.champ}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={`${MIN_PASSWORD_LENGTH} caractères minimum`}
            required
          />
        </label>
        <div>
          <label>
            <span style={st.label}>Confirmer le nouveau mot de passe</span>
            <input
              ref={champConfirmation}
              type={reveal ? 'text' : 'password'}
              autoComplete="new-password"
              style={st.champ}
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              required
            />
          </label>
          <Btn onClick={() => setReveal((v) => !v)} style={{ marginLeft: -8, marginTop: 4 }}>
            <Oeil size={18} strokeWidth={2} aria-hidden="true" />
            {reveal ? 'Masquer les mots de passe' : 'Afficher les mots de passe'}
          </Btn>
        </div>
        {error && <p className="phrase" data-ton="danger" role="alert" style={{ paddingBlock: 0 }}>{error}</p>}
      </form>
    </Fenetre>
  );
}
