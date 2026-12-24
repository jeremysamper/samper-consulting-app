import { useCallback, useEffect, useRef, useState } from 'react';
import { Btn } from '../../components/ui/index.jsx';
import { st as fst } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import { authService, profileService } from '../../services/supabase.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { zurichDateHeure } from '../../utils/zurichTime.js';
import { Ligne, ui } from '../compte/sections/reglagesUi.jsx';
import { authErrorMessage } from './authMessages.js';

// ─────────────────────────────────────────────────────────────────────────────
// « Mon compte » : ouvert d'un clic sur son nom, en bas de la barre latérale.
// Depuis le 12.11.2026, une section de la page des réglages
// (compte/sections/SectionMonCompte.jsx) : le même contenu, sans fenêtre ni
// voile. Le clic sur son nom ouvre la page sur cette section.
//
//   - prénom, nom : modifiables (le trigger profiles_verrou_champs_sensibles
//     n'autorise que ces colonnes-là à leur propriétaire) ;
//   - téléphone : table profile_contacts, visible par soi, le patron d'un
//     établissement commun et le consultant, pas par les collègues ;
//   - e-mail : lecture seule, seul le consultant le change (verrou en base) ;
//   - mot de passe (modale existante), rangement du menu (consultant) et
//     déconnexion, qui n'est plus dans le header ;
//   - double authentification (consultant) : un code TOTP en plus du mot de
//     passe à chaque nouvelle session. Réservée au consultant : sur un compte
//     partagé par une brigade, un téléphone de plus fermerait la porte à tous.
//
// children : les autres réglages de la personne (codes, fond d'écran), rangés
// par la section entre le menu et la déconnexion.
// ─────────────────────────────────────────────────────────────────────────────

// Souple exprès : +41 79 123 45 67, 079 123 45 67, (022) 310-45-60…
const PHONE_PATTERN = /^\+?[\d\s().-]+$/;

function initialsOf(prenom, nom) {
  return `${(prenom || '').trim().charAt(0)}${(nom || '').trim().charAt(0)}`.toUpperCase();
}

function cleanPhone(value) {
  return value.trim().replace(/\s+/g, ' ');
}

// Clé TOTP lisible à recopier : groupes de quatre caractères.
function groupSecret(secret) {
  return (secret || '').replace(/(.{4})(?=.)/g, '$1 ');
}

// Retrait d'un appareil : un code de n'importe quel appareil inscrit suffit,
// celui qu'on retire peut être le téléphone perdu.
async function verifyWithAnyFactor(factors, firstId, code) {
  const ids = [firstId, ...factors.map((f) => f.id).filter((id) => id !== firstId)];
  let lastError = null;
  for (const id of ids) {
    try {
      await authService.verifyTotp(id, code);
      return;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError;
}

function DoubleAuthSection({ disabled }) {
  const [state, setState] = useState('loading'); // loading | ready | error
  const [factors, setFactors] = useState([]);
  // null, { kind: 'enroll', id, qrCode, secret } ou { kind: 'remove', factorId }
  const [step, setStep] = useState(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const aliveRef = useRef(true);

  const load = useCallback(async () => {
    try {
      const { verified } = await authService.listTotpFactors();
      if (!aliveRef.current) return;
      setFactors(verified);
      setState('ready');
    } catch (err) {
      console.warn('[Mon compte] lecture de la double authentification impossible', err);
      if (aliveRef.current) setState('error');
    }
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    load();
    return () => { aliveRef.current = false; };
  }, [load]);

  async function startEnroll() {
    setError('');
    setBusy(true);
    try {
      const next = await authService.enrollTotp();
      if (!aliveRef.current) return;
      setCode('');
      setStep({ kind: 'enroll', ...next });
    } catch (err) {
      if (aliveRef.current) setError(authErrorMessage(err, 'Nous n’avons pas pu terminer l’activation pour le moment.'));
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  }

  function startRemove(factorId) {
    setError('');
    setCode('');
    setStep({ kind: 'remove', factorId });
  }

  function cancelStep() {
    // Inscription abandonnée : le facteur jamais vérifié part tout de suite.
    if (step?.kind === 'enroll') {
      authService.unenrollFactor(step.id).catch((err) => console.warn('[Mon compte] facteur non vérifié laissé en place', err));
    }
    setStep(null);
    setCode('');
    setError('');
  }

  async function submitCode(event) {
    event.preventDefault();
    setError('');
    if (code.length !== 6) {
      setError('Saisissez les 6 chiffres du code.');
      return;
    }
    setBusy(true);
    try {
      if (step.kind === 'enroll') {
        await authService.verifyTotp(step.id, code);
        notify('La double authentification a été activée.', 'success');
      } else {
        await verifyWithAnyFactor(factors, step.factorId, code);
        await authService.unenrollFactor(step.factorId);
        notify('L’appareil a été retiré.', 'success');
      }
      if (!aliveRef.current) return;
      setStep(null);
      setCode('');
      await load();
    } catch (err) {
      if (!aliveRef.current) return;
      setCode('');
      setError(authErrorMessage(err, 'Ce code est incorrect ou a expiré. Saisissez celui qui s’affiche maintenant.'));
    } finally {
      if (aliveRef.current) setBusy(false);
    }
  }

  const locked = disabled || busy;

  return (
    <Ligne
      colonne ancre="double-authentification" titre="Double authentification"
      aide={state === 'ready' && !step && !factors.length
        ? 'À chaque connexion, entrez votre mot de passe, puis le code affiché sur votre téléphone.'
        : null}
    >
      {error && <p className="phrase" data-ton="danger" role="alert">{error}</p>}
      {state === 'loading' && <div style={s.texte}>Chargement…</div>}
      {state === 'error' && <div style={s.texte}>La double authentification n’est pas disponible pour le moment.</div>}

      {state === 'ready' && !step && (
        <>
          <div style={s.texte}>{factors.length ? 'Activée' : 'Désactivée'}</div>
          {factors.map((factor) => (
            <div key={factor.id} style={s.appareil}>
              <span style={{ flex: '1 1 200px', minWidth: 0 }}>
                <span>Application d'authentification</span>
                <span style={s.aide}><span>ajoutée le</span> <span data-no-translate="">{zurichDateHeure(factor.created_at).date}</span></span>
              </span>
              <Btn variant="danger" onClick={() => startRemove(factor.id)} disabled={locked}>Retirer</Btn>
            </div>
          ))}
          <div style={s.gestes}>
            <Btn onClick={startEnroll} disabled={locked}>
              {busy ? 'Préparation…' : factors.length === 0 ? 'Activer la double authentification' : 'Ajouter un autre appareil'}
            </Btn>
          </div>
        </>
      )}

      {step?.kind === 'enroll' && (
        <>
          <div style={s.texte}>
            Scannez ce code avec votre application d’authentification. Exemples · Google Authenticator, Microsoft Authenticator ou 1Password.
          </div>
          <div style={s.qrWrap}>
            <img src={step.qrCode} alt="Code QR à scanner" width={176} height={176} style={{ display: 'block' }} />
          </div>
          <div style={s.texte}>Ou saisissez cette clé dans l’application.</div>
          <div style={s.secret} data-no-translate="">{groupSecret(step.secret)}</div>
          <div style={s.texte}>Puis saisissez le code à 6 chiffres qu’elle affiche.</div>
        </>
      )}

      {step?.kind === 'remove' && (
        <div style={s.texte}>
          Pour confirmer le retrait, saisissez le code affiché par l’un de vos appareils.
        </div>
      )}

      {step && (
        <form onSubmit={submitCode} style={s.formulaireCode}>
          <label style={{ ...fst.section, width: 190 }}>
            <span style={fst.label}>Code</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              style={{ ...fst.champ, ...s.codeInput }}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="123456"
              autoFocus
              disabled={locked}
            />
          </label>
          <div style={s.gestes}>
            <Btn type="submit" variant={step.kind === 'remove' ? 'danger' : 'primary'} disabled={locked}>
              {busy ? 'Vérification…' : step.kind === 'remove' ? 'Retirer' : 'Activer'}
            </Btn>
            <Btn onClick={cancelStep} disabled={busy}>Annuler</Btn>
          </div>
        </form>
      )}
    </Ligne>
  );
}

// sessionPin : session ouverte par code sur une tablette partagée. Mot de
// passe, e-mail, double authentification et code PIN se changent alors depuis
// le compte personnel de la personne : une phrase le dit à leur place.
export default function AccountModal({ user, onSaved, onChangePassword, onOrganize, onLogout, sessionPin = false, children = null }) {
  const [prenom, setPrenom] = useState(user.prenom || '');
  const [nom, setNom] = useState(user.nom || '');
  const [tel, setTel] = useState('');
  const [savedTel, setSavedTel] = useState('');
  const [telState, setTelState] = useState('loading'); // loading | ready | error
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    profileService.getOwnContact(user.id)
      .then((contact) => {
        if (!alive) return;
        setTel(contact.tel);
        setSavedTel(contact.tel);
        setTelState('ready');
      })
      .catch((err) => {
        console.warn('[Mon compte] lecture du téléphone impossible', err);
        if (alive) setTelState('error');
      });
    return () => { alive = false; };
  }, [user.id]);

  const nextPrenom = prenom.trim();
  const nextNom = nom.trim();
  const nextTel = cleanPhone(tel);
  const nameChanged = nextPrenom !== (user.prenom || '') || nextNom !== (user.nom || '');
  const telChanged = telState === 'ready' && nextTel !== savedTel;
  const dirty = nameChanged || telChanged;

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    if (!dirty) return;
    if (!nextPrenom) {
      setError('Le prénom ne peut pas être vide.');
      return;
    }
    if (nextTel && (!PHONE_PATTERN.test(nextTel) || nextTel.replace(/\D/g, '').length < 6 || nextTel.length > 32)) {
      setError('Pour votre numéro de téléphone, utilisez uniquement des chiffres, des espaces et le signe +.');
      return;
    }

    setSaving(true);
    try {
      if (nameChanged) {
        // Initiales recalculées seulement si elles suivaient l'ancien nom : un
        // avatar posé à la main par le consultant n'est pas écrasé.
        const avatar = !user.avatar || user.avatar === initialsOf(user.prenom, user.nom)
          ? initialsOf(nextPrenom, nextNom)
          : user.avatar;
        const updated = await profileService.updateOwnIdentity(user.id, { prenom: nextPrenom, nom: nextNom, avatar });
        onSaved?.(updated);
      }
      if (telChanged) {
        await profileService.saveOwnContact(user.id, nextTel);
        setSavedTel(nextTel);
        setTel(nextTel);
      }
      notify('Votre compte a été mis à jour.', 'success');
    } catch (err) {
      setError(`Vos modifications n’ont pas été enregistrées. ${messageErreur(err, 'mon compte')}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div role="region" aria-label="Mon compte" data-mon-compte="" style={ui.liste}>
      <form onSubmit={handleSubmit} style={s.formulaire}>
        <div style={s.champs}>
          <label style={fst.section}>
            <span style={fst.label}>Prénom</span>
            <input type="text" autoComplete="given-name" style={fst.champ} value={prenom} onChange={(e) => setPrenom(e.target.value)} disabled={saving} />
          </label>
          <label style={fst.section}>
            <span style={fst.label}>Nom</span>
            <input type="text" autoComplete="family-name" style={fst.champ} value={nom} onChange={(e) => setNom(e.target.value)} disabled={saving} />
          </label>
          <label style={fst.section}>
            <span style={fst.label}>Téléphone</span>
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              style={fst.champ}
              value={tel}
              onChange={(e) => setTel(e.target.value)}
              placeholder={telState === 'loading' ? 'Chargement…' : '+41 79 123 45 67'}
              disabled={saving || telState !== 'ready'}
            />
            <span style={fst.remarque}>
              {telState === 'error'
                ? 'Le téléphone n’est pas disponible pour le moment.'
                : 'Visible par vous, votre patron et le consultant.'}
            </span>
          </label>
        </div>
        {error && <p className="phrase" data-ton="danger" role="alert">{error}</p>}
        <div>
          <Btn type="submit" variant="primary" disabled={!dirty || saving}>{saving ? 'Enregistrement…' : 'Enregistrer'}</Btn>
        </div>
      </form>

      {sessionPin ? (
        <div style={{ ...s.texte, paddingBlock: 12 }} data-session-pin="">Pour modifier ces réglages, ouvrez votre compte personnel avec votre mot de passe.</div>
      ) : (
        <>
          <Ligne colonne titre="E-mail de connexion" aide="Modifiable par le consultant.">
            <span style={s.texte} data-no-translate="">{user.email || ''}</span>
          </Ligne>
          <Ligne titre="Mot de passe">
            <Btn onClick={onChangePassword} disabled={saving}>Changer mon mot de passe</Btn>
          </Ligne>
        </>
      )}
      {user.role === 'consultant' && !sessionPin && <DoubleAuthSection disabled={saving} />}
      {children}
      {onOrganize && (
        <Ligne titre="Mon menu" aide="L’ordre des modules dans vos espaces, pour vous seul.">
          <Btn onClick={onOrganize} disabled={saving}>Organiser le menu</Btn>
        </Ligne>
      )}
      <Ligne titre="Session" aide="Jouanet va se fermer. Gardez votre mot de passe à portée de main pour vous reconnecter.">
        <Btn variant="danger" onClick={onLogout} disabled={saving}>Se déconnecter</Btn>
      </Ligne>
    </div>
  );
}

const s = {
  formulaire: { display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0, paddingBottom: 14 },
  champs: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 210px), 1fr))', gap: '16px 20px' },
  texte: { fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.5, overflowWrap: 'anywhere' },
  aide: { display: 'block', color: 'var(--text2)' },
  gestes: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 18px' },
  appareil: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 16px', minHeight: 48, fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.4 },
  formulaireCode: { display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 10 },
  // Fond clair imposé, thème sombre compris : un lecteur de code QR veut du sombre sur clair.
  qrWrap: { width: 'fit-content', margin: '10px 0', padding: 10, borderRadius: 'var(--r)', background: '#ffffff' },
  secret: {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 'var(--t2)', color: 'var(--text)',
    background: 'var(--zone-demi)', borderRadius: 'var(--r)', padding: '10px 12px', margin: '6px 0 10px', wordBreak: 'break-all', userSelect: 'all',
  },
  codeInput: { fontFamily: 'var(--font-num)', fontSize: 'var(--t4)', letterSpacing: 6, textAlign: 'center' },
};
