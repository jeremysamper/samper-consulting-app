import { useCallback, useEffect, useRef, useState } from 'react';
import { CircleHelp, KeyRound, LockKeyhole, UserRound } from 'lucide-react';
import { notify } from '../../components/toast/index.js';
import { entrerAvecPin, horsLigne, inscrireAvecCode, listerPersonnes, ouvertureEnCours } from '../../services/postePartage.js';
import { lireSessionPin, purgerSessionAppareil } from '../../services/sessionAppareil.js';
import { zurichDateHeure } from '../../utils/zurichTime.js';
import CadreConnexion, { AIDE, AideConnexion, Champ, Erreur, surTelephone, Titre } from './CadreConnexion.jsx';
import { messageConnexionPin } from './messagesPin.js';
import PaveChiffres from './PaveChiffres.jsx';

// Profils d'un appareil ouvert avec l'identifiant de l'établissement (en base, un
// poste) : tous les comptes de l'établissement, patrons compris, sauf ceux que
// la direction a masqués, puis le code à 4 chiffres, validé au quatrième. Un
// compte sans code s'affiche aussi : le toucher mène au code d'invitation, puis
// au code choisi deux fois. La dernière liste reçue s'affiche tout de suite et
// reste à l'écran quand le réseau manque. App.jsx montre cet écran à la place de
// la connexion quand l'appareil porte un jeton de poste et qu'aucune session
// n'est ouverte.
// Le poste ne connaît que le prénom et l'initiale, jamais le métier. Le nom de
// l'établissement vient de l'ouverture de l'appareil.
// onConnexion(onglet) : la page de connexion, sur l'onglet nommé.

const TROIS_JOURS_MS = 3 * 24 * 3600 * 1000;

function nomAffiche(p) {
  return [p?.prenom, p?.initiale ? `${String(p.initiale).replace(/\.$/, '')}.` : ''].filter(Boolean).join(' ');
}

function initiales(p) {
  return `${String(p?.prenom || '').trim().charAt(0)}${String(p?.initiale || '').charAt(0)}`.toUpperCase() || '?';
}

function normaliserCode(valeur) {
  return String(valeur || '').toUpperCase().replace(/[\s-]/g, '').slice(0, 8);
}

export default function QuiEtesVous({ poste, onConnexion }) {
  const [etape, setEtape] = useState('liste');
  const [personnes, setPersonnes] = useState(() => (Array.isArray(poste?.personnes) ? poste.personnes : []));
  const [chargement, setChargement] = useState(true);
  const [enEchec, setEnEchec] = useState(false);
  const [sansReseau, setSansReseau] = useState(false);
  const [message, setMessage] = useState(null);
  const [bloquant, setBloquant] = useState(null);
  const [personne, setPersonne] = useState(null);
  const [telephone] = useState(surTelephone);
  const [code, setCode] = useState('');
  const [premierPin, setPremierPin] = useState('');
  const [ouverture, setOuverture] = useState(false);
  const monte = useRef(true);
  const purge = useRef(false);

  const charger = useCallback(async () => {
    if (purge.current) return;
    if (horsLigne()) {
      setSansReseau(true);
      setChargement(false);
      return;
    }
    setSansReseau(false);
    setChargement(true);
    const r = await listerPersonnes();
    if (!monte.current) return;
    setChargement(false);
    setEnEchec(false);
    if (r.ok) {
      setPersonnes(r.personnes);
      setBloquant(null);
      return;
    }
    // Poste inconnu ou révoqué : le jeton est retiré, App passe à la connexion.
    if (r.erreur === 'POSTE_INCONNU' || r.erreur === 'POSTE_REVOQUE') {
      notify(messageConnexionPin(r).texte, 'info');
      return;
    }
    if (r.erreur === 'POSTE_ECHU' || r.erreur === 'PIN_ETEINT') {
      setBloquant({ ...messageConnexionPin(r), echu: r.erreur === 'POSTE_ECHU' });
      return;
    }
    setEnEchec(true);
  }, []);

  useEffect(() => {
    monte.current = true;
    // Restes d'une session fermée par le serveur (4 h, poste révoqué) : purge
    // comme à une déconnexion, puis page neuve.
    if (lireSessionPin() && !ouvertureEnCours()) {
      purge.current = true;
      purgerSessionAppareil().finally(() => window.location.reload());
      return () => { monte.current = false; };
    }
    charger();
    const enLigne = () => charger();
    const horsReseau = () => setSansReseau(true);
    // Un écran resté ouvert, ou réveillé le matin, relit la liste.
    const auReveil = () => { if (document.visibilityState === 'visible') charger(); };
    window.addEventListener('online', enLigne);
    window.addEventListener('offline', horsReseau);
    document.addEventListener('visibilitychange', auReveil);
    return () => {
      monte.current = false;
      window.removeEventListener('online', enLigne);
      window.removeEventListener('offline', horsReseau);
      document.removeEventListener('visibilitychange', auReveil);
    };
  }, [charger]);

  const allerA = (suivante, msg = null) => {
    setMessage(msg);
    setEtape(suivante);
  };

  // Sans code encore : la personne passe par son code d'invitation.
  const choisir = (p, teinte) => {
    setPersonne({ ...p, teinte });
    setCode('');
    allerA(p.a_un_pin === false ? 'code' : 'pin');
  };

  // Réponse commune d'une entrée refusée : rend false (le pavé se secoue)
  // quand on reste sur le pavé, true quand l'écran change.
  const refus = (r) => {
    const msg = messageConnexionPin(r);
    if (r.erreur === 'POSTE_INCONNU' || r.erreur === 'POSTE_REVOQUE') {
      notify(msg.texte, 'info');
      return true;
    }
    if (r.erreur === 'POSTE_ECHU' || r.erreur === 'PIN_ETEINT') {
      setBloquant({ ...msg, echu: r.erreur === 'POSTE_ECHU' });
      allerA('liste');
      return true;
    }
    setMessage(msg);
    return false;
  };

  const entrer = async (pin) => {
    setMessage(null);
    setOuverture(true);
    const r = await entrerAvecPin(personne.id, pin);
    if (!monte.current) return true;
    if (r.ok) return true;
    setOuverture(false);
    if (r.sans_code) {
      // Code effacé par la direction depuis l'affichage de la liste.
      setPersonne({ ...personne, a_un_pin: false });
      setCode('');
      allerA('code');
      charger();
      return true;
    }
    if (r.erreur === 'PERSONNE_REFUSEE') {
      allerA('liste', messageConnexionPin(r));
      charger();
      return true;
    }
    return refus(r);
  };

  const confirmerNouveau = async (pin) => {
    if (pin !== premierPin) {
      setPremierPin('');
      allerA('choix', { texte: 'Les codes ne correspondent pas. Choisissez à nouveau votre code.' });
      return true;
    }
    setMessage(null);
    setOuverture(true);
    const r = await inscrireAvecCode(code, pin);
    if (!monte.current) return true;
    if (r.ok) return true;
    setOuverture(false);
    if (r.erreur === 'CODE_INVALIDE' || r.erreur === 'CODE_ECHU') {
      allerA('code', messageConnexionPin(r));
      return true;
    }
    if (r.erreur === 'PIN_REFUSE') {
      setPremierPin('');
      allerA('choix', messageConnexionPin(r));
      return true;
    }
    if (r.erreur === 'PERSONNE_REFUSEE') {
      allerA('liste', messageConnexionPin(r));
      return true;
    }
    return refus(r);
  };

  const fin = poste?.expireLe ? Date.parse(poste.expireLe) : NaN;
  const rappel = Number.isFinite(fin) && fin - Date.now() <= TROIS_JOURS_MS && fin > Date.now()
    ? zurichDateHeure(poste.expireLe).date
    : null;

  const revenir = { libelle: 'Retour aux profils', court: 'Profils', desactive: ouverture, onClick: () => { setPremierPin(''); allerA('liste'); } };
  const saisirCode = () => { setPersonne(null); setCode(''); allerA('code'); };
  const versPersonnel = () => onConnexion('personnel');
  const compte = (
    <button type="button" className="cx-geste" onClick={versPersonnel}>
      <UserRound size={19} strokeWidth={1.75} aria-hidden="true" />
      <span>Utiliser mon compte personnel</span>
    </button>
  );
  const texteMessage = message && (
    <>
      <span>{message.texte}</span>
      {message.valeur && <> <span data-no-translate="">{message.valeur}</span></>}
    </>
  );

  if (etape === 'aide') {
    return (
      <CadreConnexion etape="aide" retour={{ ...revenir, enBas: true }}>
        <AideConnexion
          lignes={[
            { Icone: KeyRound, titre: "Code d'invitation", texte: 'Saisissez-le, puis choisissez votre code à 4 chiffres.', onClick: saisirCode },
            { Icone: UserRound, titre: 'Nous n’avons pas retrouvé ce profil.', texte: "Tous les comptes de l’établissement s’affichent, sauf ceux que la direction a masqués. Demandez à votre responsable d’afficher le vôtre." },
            AIDE.pinOublie,
            AIDE.deconnecter,
            AIDE.confidentialite,
          ]}
        />
      </CadreConnexion>
    );
  }

  if (etape === 'code') {
    const complet = code.length === 8;
    const premier = personne?.a_un_pin === false;
    return (
      <CadreConnexion etape="code" retour={revenir}>
        {premier ? <Titre data-no-translate="">{nomAffiche(personne)}</Titre> : <Titre>Code d&apos;invitation</Titre>}
        <p className="cx-texte">{premier
          ? 'Vous n’avez pas encore de code PIN. Saisissez l’invitation reçue de votre responsable, puis choisissez votre code.'
          : 'Saisissez le code reçu de votre responsable.'}</p>
        <form onSubmit={(e) => { e.preventDefault(); if (complet) allerA('choix'); }}>
          <Champ
            id="pin-code-invitation" libelle="Code à 8 caractères" className="cx-code-libre"
            value={code} onChange={(e) => setCode(normaliserCode(e.target.value))}
            autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
            inputMode="text" maxLength={11} autoFocus data-no-translate=""
          />
          <Erreur>{texteMessage}</Erreur>
          <button type="submit" className="cx-action" disabled={!complet}>Continuer</button>
        </form>
        {premier && (
          <div className="cx-profils-bas">
            <p className="cx-texte">Sans invitation, connectez-vous avec votre compte personnel, puis choisissez votre code PIN dans Réglages › Mon compte.</p>
            {compte}
          </div>
        )}
      </CadreConnexion>
    );
  }

  if (etape !== 'liste') {
    const aide = {
      pin: telephone ? 'Entrez votre code PIN.' : 'Saisissez votre code PIN à 4 chiffres.',
      choix: 'Choisissez un code facile à retenir pour vous et difficile à deviner.',
      confirmation: 'Saisissez-le une deuxième fois.',
    }[etape];
    const surComplet = etape === 'pin'
      ? entrer
      : etape === 'choix'
        ? async (pin) => { setPremierPin(pin); allerA('confirmation'); return true; }
        : confirmerNouveau;
    return (
      <CadreConnexion etape={etape} retour={etape === 'pin' ? { ...revenir, libelle: 'Changer de profil' } : revenir}>
        <div className="cx-pin">
          {etape === 'pin' && <span className="cx-avatar" data-teinte={personne?.teinte} data-no-translate="" aria-hidden="true">{initiales(personne)}</span>}
          {etape === 'pin'
            ? <Titre data-no-translate="">{nomAffiche(personne)}</Titre>
            : <Titre>Code à 4 chiffres</Titre>}
          {message
            ? <p className="cx-pin-aide" data-ton="erreur" role="alert">{texteMessage}</p>
            : <p className="cx-pin-aide">{aide}</p>}
          <PaveChiffres key={etape} onComplet={surComplet} occupe={ouverture} etiquette={aide} />
          <div className="cx-pin-suite">
            {ouverture && <span role="status">Ouverture de votre session…</span>}
            {!ouverture && etape === 'pin' && (
              <button type="button" className="cx-geste" onClick={() => allerA('aide')}><span>Code PIN oublié ?</span></button>
            )}
          </div>
        </div>
      </CadreConnexion>
    );
  }

  const maison = String(poste?.etablissementNom || '').trim();
  let corps;
  if (bloquant) {
    corps = (
      <>
        <div className="cx-note" role="status">{bloquant.texte}</div>
        {bloquant.echu
          ? <button type="button" className="cx-action" onClick={() => onConnexion('etablissement')}>Se connecter</button>
          : <button type="button" className="cx-action" onClick={versPersonnel}>Utiliser mon compte personnel</button>}
      </>
    );
  } else if (!personnes.length && sansReseau) {
    corps = <div className="cx-note" role="status">Vous êtes hors ligne. La liste réapparaîtra dès que la connexion reviendra.</div>;
  } else if (!personnes.length && chargement) {
    corps = <p className="cx-texte" role="status">Chargement…</p>;
  } else if (!personnes.length && enEchec) {
    corps = (
      <>
        <div className="cx-note" role="status">Le serveur ne répond pas pour le moment. Vérifiez votre connexion avant de réessayer.</div>
        <button type="button" className="cx-action" onClick={charger}>Réessayer</button>
      </>
    );
  } else if (!personnes.length) {
    corps = (
      <>
        <p className="cx-texte">Aucun compte affiché. Utilisez votre code d’invitation ou connectez-vous à votre compte personnel.</p>
        <button type="button" className="cx-action" onClick={saisirCode}>Code d&apos;invitation</button>
      </>
    );
  } else {
    corps = (
      <div className="cx-profils" data-nombre={personnes.length === 1 ? '1' : personnes.length > 8 ? 'beaucoup' : undefined}>
        {personnes.map((p, i) => (
          <button key={p.id} type="button" className="cx-profil" onClick={() => choisir(p, (i % 6) + 1)}>
            <span className="cx-avatar" data-teinte={(i % 6) + 1} data-no-translate="" aria-hidden="true">{initiales(p)}</span>
            <span className="cx-profil-nom">
              <span data-no-translate="">{nomAffiche(p)}</span>
              {p.a_un_pin === false && <span className="cx-profil-etat">Code à choisir</span>}
            </span>
            {p.a_un_pin === false
              ? <KeyRound size={19} strokeWidth={1.75} aria-hidden="true" />
              : <LockKeyhole size={19} strokeWidth={1.75} aria-hidden="true" />}
          </button>
        ))}
      </div>
    );
  }

  return (
    <CadreConnexion
      etape="liste" large={personnes.length > 0 && !bloquant}
      onAide={telephone ? () => allerA('aide') : null}
      pied={rappel && <span><span>Reconnectez-vous avant le</span> <span data-no-translate="">{rappel}</span></span>}
    >
      {maison ? <Titre data-no-translate="">{maison}</Titre> : <Titre>Choisissez votre profil</Titre>}
      <Erreur>{texteMessage}</Erreur>
      {personnes.length > 0 && !bloquant && (sansReseau || enEchec) && (
        <div className="cx-note" role="status">{sansReseau
          ? 'Vous êtes hors ligne. Pour vous connecter avec votre code, vous avez besoin d’une connexion Internet.'
          : 'Le serveur ne répond pas pour le moment. Vérifiez votre connexion avant de réessayer.'}</div>
      )}
      {corps}
      {(!bloquant || bloquant.echu) && (
        <div className="cx-profils-bas">
          {compte}
          {!telephone && !bloquant && (
            <button type="button" className="cx-geste cx-geste--doux" onClick={() => allerA('aide')}>
              <CircleHelp size={19} strokeWidth={1.75} aria-hidden="true" />
              <span>Profil introuvable ?</span>
            </button>
          )}
        </div>
      )}
    </CadreConnexion>
  );
}
