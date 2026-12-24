import { useRef, useState } from 'react';
import { KeyRound, LockKeyhole, Store, UserRound } from 'lucide-react';
import { notify } from '../../components/toast/index.js';
import { getSupabaseConfigState } from '../../services/supabase.js';
import { ouvrirEtablissement } from '../../services/postePartage.js';
import { jouer } from '../../utils/mouvement.js';
import { authErrorMessage } from './authMessages.js';
import CadreConnexion, { AIDE, AideConnexion, Champ, ChampMotDePasse, Erreur, Titre } from './CadreConnexion.jsx';
import { messageConnexionPin } from './messagesPin.js';

const ONGLETS = [
  { id: 'etablissement', libelle: 'Établissement', Icone: Store },
  { id: 'personnel', libelle: 'Personnel', Icone: UserRound },
];

// À la souris, le premier champ est prêt à l'écriture. Au doigt, il ouvrirait
// le clavier sur une page que personne n'a encore lue.
function pointeurFin() {
  return Boolean(window.matchMedia?.('(hover: hover) and (pointer: fine)').matches);
}

// mfa : { factorId } quand le compte a un facteur vérifié et que la session
// est encore aal1 (juste après le mot de passe, ou à l'ouverture de l'app) ;
// l'écran passe alors à l'étape « code ».
// bonCadeau : code d'un bon ouvert depuis son QR par l'appareil photo d'un
// téléphone (App.jsx). Un client qui le lit apprend où le présenter ; un
// membre de l'équipe se connecte et la Caisse ouvre le bon.
// tablettePartagee : l'appareil est un poste ouvert (mode PIN). La case
// « Rester connecté » n'y est pas proposée.
// ongletInitial : l'onglet ouvert à l'arrivée ('personnel' ou 'etablissement').
// L'onglet Établissement demande l'identifiant et le mot de passe de la maison
// (Réglages > Comptes > Établissement) : l'appareil montre ensuite les profils
// de l'équipe pendant 30 jours (onEtablissementOuvert), et chacun entre par son
// code PIN. onRevenirTablette : l'appareil est déjà ouvert, l'onglet
// Établissement ramène à ses profils.
export default function Auth({ bonCadeau = null, ongletInitial = 'personnel', tablettePartagee = false, onRevenirTablette = null, onEtablissementOuvert, onSignIn, onResetPassword, onNavigateToDashboard, mfa, onVerifyMfa, onCancelMfa }) {
  const [mode, setMode] = useState('signin'); // signin, reset ou aide
  const [onglet, setOnglet] = useState(ongletInitial);
  const [identifiant, setIdentifiant] = useState('');
  const [motDePasseEtab, setMotDePasseEtab] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  // « Rester connecté » (30 jours), coché par défaut.
  // Si décoché, on stocke un flag sessionStorage après connexion :
  // useAuth.js le lit au prochain boot et déconnecte silencieusement.
  const [rememberMe, setRememberMe] = useState(true);
  const [souris] = useState(pointeurFin);
  const champMotDePasse = useRef(null);
  const champCode = useRef(null);
  const supabaseState = getSupabaseConfigState();

  if (!supabaseState.ready) {
    return (
      <CadreConnexion etape="configuration">
        <Titre>Il reste quelques réglages à faire avant de commencer.</Titre>
        <p className="cx-texte">
          Les variables <b data-no-translate="">VITE_SUPABASE_URL</b> et <b data-no-translate="">VITE_SUPABASE_ANON_KEY</b> doivent être renseignées dans <b data-no-translate="">.env</b>.
        </p>
        <p className="cx-texte">
          Pour retrouver vos clés Supabase, ouvrez « <b data-no-translate="">Settings</b> », puis « <b data-no-translate="">Data API</b> ».
        </p>
      </CadreConnexion>
    );
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setInfo('');
    setLoading(true);

    try {
      if (mode === 'signin') {
        const result = await onSignIn(email.trim(), password);
        // Si l'utilisateur n'a pas coché "Rester connecté", on marque la session
        // comme éphémère. useAuth.js effacera la session au prochain boot (nouvelle ouverture PWA).
        // Tablette partagée : la case n'est pas proposée, rien n'est marqué.
        if (!tablettePartagee && !rememberMe) {
          try { sessionStorage.setItem('sc_session_only', '1'); } catch (_) {}
        } else if (!tablettePartagee) {
          try { sessionStorage.removeItem('sc_session_only'); } catch (_) {}
        }
        // Compte avec double authentification : l'écran passe au code (prop mfa).
        if (result?.mfaRequired) return;
        // SIGNED_IN (nouvelle connexion manuelle) → toujours dashboard
        // TOKEN_REFRESHED (reconnexion silencieuse) → dernière page visitée (géré par readInitialPage)
        onNavigateToDashboard?.();
        notify('Vous êtes connecté.');
      } else {
        if (!email.trim()) {
          setError('Saisissez votre adresse e-mail.');
          return;
        }
        await onResetPassword(email.trim());
        setInfo("Si ce compte existe, un e-mail vous a été envoyé. Ouvrez le lien sur cet appareil dans l’heure. Il ne sert qu’une fois. Vérifiez aussi vos courriers indésirables.");
      }
    } catch (err) {
      const fallback = mode === 'signin' ? 'Vérifiez votre adresse e-mail et votre mot de passe, puis réessayez.' : 'Nous n’avons pas pu traiter votre demande.';
      setError(authErrorMessage(err, fallback));
      if (mode === 'signin') jouer(champMotDePasse.current, 'secousse');
    } finally {
      setLoading(false);
    }
  }

  async function ouvrirMaison(event) {
    event.preventDefault();
    setError('');
    if (identifiant.includes('@')) {
      setError("Vous pouvez saisir votre adresse e-mail dans l’onglet Personnel.");
      return;
    }
    setLoading(true);
    const r = await ouvrirEtablissement(identifiant, motDePasseEtab);
    setLoading(false);
    if (r.ok) { onEtablissementOuvert?.(); return; }
    const message = messageConnexionPin(r);
    setError(message.valeur ? <><span>{message.texte}</span> <span data-no-translate="">{message.valeur}</span></> : message.texte);
    jouer(champMotDePasse.current, 'secousse');
  }

  async function handleVerify(event) {
    event.preventDefault();
    setError('');
    if (code.length !== 6) {
      setError('Saisissez les 6 chiffres du code.');
      return;
    }
    setLoading(true);
    try {
      await onVerifyMfa(code);
      onNavigateToDashboard?.();
      notify('Vous êtes connecté.');
    } catch (err) {
      setCode('');
      setError(authErrorMessage(err, 'Ce code est incorrect ou a expiré. Saisissez celui qui s’affiche maintenant.'));
      jouer(champCode.current, 'secousse');
    } finally {
      setLoading(false);
    }
  }

  async function handleCancelMfa() {
    setError('');
    setCode('');
    setPassword('');
    try {
      await onCancelMfa();
    } catch (err) {
      setError(authErrorMessage(err, 'Nous n’avons pas pu vous déconnecter. Réessayez dans un instant.'));
    }
  }

  const allerA = (suivant) => { setMode(suivant); setError(''); setInfo(''); };
  const versConnexion = { enBas: true, libelle: 'Retour à la connexion', court: 'Connexion', desactive: loading };

  if (mfa) {
    return (
      <CadreConnexion etape="mfa" retour={{ ...versConnexion, onClick: handleCancelMfa }}>
        <Titre>Double authentification</Titre>
        <p className="cx-texte">Entrez le code à 6 chiffres affiché dans votre application d’authentification.</p>
        <form onSubmit={handleVerify}>
          <div className="cx-code" ref={champCode}>
            <input
              id="mfa-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              aria-label="Code à 6 chiffres"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              autoFocus
              disabled={loading}
            />
            {Array.from({ length: 6 }, (_, i) => (
              <span key={i} aria-hidden="true" data-no-translate="" data-actif={i === Math.min(code.length, 5) ? '' : undefined}>{code[i] || ''}</span>
            ))}
          </div>
          <Erreur>{error}</Erreur>
          <button type="submit" className="cx-action" disabled={loading}>{loading ? 'Vérification…' : 'Valider le code'}</button>
        </form>
      </CadreConnexion>
    );
  }

  if (mode === 'aide') {
    return (
      <CadreConnexion etape="aide" retour={{ ...versConnexion, onClick: () => allerA('signin') }}>
        <AideConnexion
          lignes={[
            { Icone: KeyRound, titre: 'Mot de passe oublié', texte: 'Vous recevrez un lien par e-mail.', onClick: () => allerA('reset') },
            AIDE.compte,
            onRevenirTablette ? AIDE.deconnecter : AIDE.etablissement,
            AIDE.pinOublie,
            AIDE.confidentialite,
          ]}
        />
      </CadreConnexion>
    );
  }

  const champEmail = (
    <Champ
      id="cx-email" libelle="Adresse e-mail" type="email" autoComplete="email" autoCapitalize="none" spellCheck={false}
      value={email} onChange={(event) => setEmail(event.target.value)} autoFocus={souris && !email} required disabled={loading}
    />
  );

  if (mode === 'reset') {
    return (
      <CadreConnexion etape="reset" retour={{ ...versConnexion, onClick: () => allerA('signin') }}>
        <Titre>Mot de passe oublié</Titre>
        <p className="cx-texte">Saisissez votre adresse e-mail. Vous recevrez un lien pour choisir un nouveau mot de passe.</p>
        <form onSubmit={handleSubmit}>
          {info && <div className="cx-note" role="status">{info}</div>}
          {champEmail}
          <Erreur>{error}</Erreur>
          <button type="submit" className="cx-action" disabled={loading}>{loading ? 'Chargement…' : 'Envoyer le lien'}</button>
        </form>
      </CadreConnexion>
    );
  }

  const choisirOnglet = (id) => {
    if (id === onglet) return;
    if (id === 'etablissement' && onRevenirTablette) { onRevenirTablette(); return; }
    setError('');
    setVisible(false);
    setOnglet(id);
  };
  const surFleche = (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const autre = ONGLETS.find((o) => o.id !== onglet).id;
    choisirOnglet(autre);
    document.getElementById(`cx-onglet-${autre}`)?.focus();
  };

  return (
    <CadreConnexion etape="signin" onAide={() => allerA('aide')}>
      {bonCadeau && (
        <div className="cx-note" data-bon-lien="">
          <p><span>Bon cadeau</span> <b data-no-translate="">{bonCadeau}</b></p>
          <p>Présentez ce bon en caisse. L’équipe peut se connecter ici pour l’ouvrir.</p>
        </div>
      )}
      <div className="cx-onglets" role="tablist" aria-label="Type de connexion" data-choix={onglet === 'personnel' ? 1 : 0}>
        {ONGLETS.map(({ id, libelle, Icone }) => (
          <button
            key={id} type="button" role="tab" id={`cx-onglet-${id}`} aria-controls="cx-panneau"
            aria-selected={onglet === id} tabIndex={onglet === id ? 0 : -1} disabled={loading}
            onClick={() => choisirOnglet(id)} onKeyDown={surFleche}
          >
            <Icone size={22} strokeWidth={1.75} aria-hidden="true" />
            <span>{libelle}</span>
          </button>
        ))}
      </div>
      <div className="cx-panneau" role="tabpanel" id="cx-panneau" aria-labelledby={`cx-onglet-${onglet}`}>
        {onglet === 'etablissement' ? (
          <form key="etablissement" onSubmit={ouvrirMaison}>
            <Champ
              id="cx-identifiant" libelle="Identifiant" type="text" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={100}
              value={identifiant} onChange={(event) => setIdentifiant(event.target.value)} autoFocus={souris && !identifiant} required disabled={loading}
            />
            <ChampMotDePasse
              id="cx-mot-de-passe-etablissement" libelle="Mot de passe" visible={visible} onVisible={setVisible} refChamp={champMotDePasse}
              autoComplete="current-password" value={motDePasseEtab} onChange={(event) => setMotDePasseEtab(event.target.value)} required disabled={loading}
            />
            <Erreur>{error}</Erreur>
            <button type="submit" className="cx-action" disabled={loading}>{loading ? 'Chargement…' : 'Se connecter'}</button>
            <p className="cx-mention"><LockKeyhole size={18} strokeWidth={1.75} aria-hidden="true" /><span>Chacun peut ensuite saisir son propre code PIN.</span></p>
          </form>
        ) : (
          <form key="personnel" onSubmit={handleSubmit}>
            {champEmail}
            <ChampMotDePasse
              id="cx-mot-de-passe" libelle="Mot de passe" visible={visible} onVisible={setVisible} refChamp={champMotDePasse}
              autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required disabled={loading}
            />
            <div className="cx-suite">
              {!tablettePartagee && (
                <label className="cx-case">
                  <input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} disabled={loading} />
                  <span>Rester connecté</span>
                </label>
              )}
              <button type="button" className="cx-geste" onClick={() => allerA('reset')} disabled={loading}><span>Mot de passe oublié ?</span></button>
            </div>
            <Erreur>{error}</Erreur>
            <button type="submit" className="cx-action" disabled={loading}>{loading ? 'Chargement…' : 'Se connecter'}</button>
          </form>
        )}
      </div>
    </CadreConnexion>
  );
}
