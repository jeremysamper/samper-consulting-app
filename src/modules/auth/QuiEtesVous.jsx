import { useCallback, useEffect, useRef, useState } from 'react';
import SamperMark from '../../components/brand/SamperMark.jsx';
import { notify } from '../../components/toast/index.js';
import { Btn, Encadre } from '../../components/ui/index.jsx';
import { entrerAvecPin, horsLigne, inscrireAvecCode, listerPersonnes, ouvertureEnCours } from '../../services/postePartage.js';
import { lireSessionPin, purgerSessionAppareil } from '../../services/sessionAppareil.js';
import { zurichDateHeure } from '../../utils/zurichTime.js';
import { authStyles as as } from './authStyles.js';
import { messageConnexionPin } from './messagesPin.js';
import PaveChiffres from './PaveChiffres.jsx';

// Écran « Qui êtes-vous ? » d'une tablette partagée (mode PIN) : la liste des
// prénoms des comptes affichés sur ce poste, puis le code à 4 chiffres, validé
// au quatrième. Première fois : le code d'invitation, puis le code deux fois.
// App.jsx le montre à la place de la connexion quand l'appareil porte un jeton
// de poste et qu'aucune session n'est ouverte.

const TROIS_JOURS_MS = 3 * 24 * 3600 * 1000;

function nomAffiche(p) {
  return [p?.prenom, p?.initiale ? `${String(p.initiale).replace(/\.$/, '')}.` : ''].filter(Boolean).join(' ');
}

function normaliserCode(valeur) {
  return String(valeur || '').toUpperCase().replace(/[\s-]/g, '').slice(0, 8);
}

export default function QuiEtesVous({ poste, onMotDePasse }) {
  const [etape, setEtape] = useState('liste');
  const [personnes, setPersonnes] = useState([]);
  const [chargement, setChargement] = useState(true);
  const [sansReseau, setSansReseau] = useState(false);
  const [message, setMessage] = useState(null);
  const [bloquant, setBloquant] = useState(null);
  const [personne, setPersonne] = useState(null);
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
      setBloquant(messageConnexionPin(r));
      return;
    }
    setMessage(messageConnexionPin(r));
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
    window.addEventListener('online', enLigne);
    window.addEventListener('offline', horsReseau);
    return () => {
      monte.current = false;
      window.removeEventListener('online', enLigne);
      window.removeEventListener('offline', horsReseau);
    };
  }, [charger]);

  const allerA = (suivante, msg = null) => {
    setMessage(msg);
    setEtape(suivante);
  };

  const choisir = (p) => {
    setPersonne(p);
    allerA('pin');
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
      setBloquant(msg);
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
      allerA('choix', { texte: 'Les deux codes ne sont pas les mêmes. Choisissez votre code de nouveau.' });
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

  const titres = {
    liste: { titre: 'Qui êtes-vous ?', aide: null },
    pin: { titre: null, aide: 'Saisissez votre code à 4 chiffres.' },
    code: { titre: "Code d'invitation", aide: 'Saisissez le code reçu de votre responsable.' },
    choix: { titre: 'Votre code à 4 chiffres', aide: 'Choisissez un code facile à retenir pour vous et difficile à deviner.' },
    confirmation: { titre: 'Votre code à 4 chiffres', aide: 'Saisissez-le une deuxième fois.' },
  }[etape];

  const lienMotDePasse = (
    <button type="button" className="pin-lien" style={s.lien} onClick={onMotDePasse}>
      Se connecter avec un mot de passe
    </button>
  );
  const lienRetour = (
    <button type="button" className="pin-lien" style={s.lien} onClick={() => { setPremierPin(''); allerA('liste'); }} disabled={ouverture}>
      Retour à la liste
    </button>
  );

  let corps;
  if (etape === 'liste') {
    if (sansReseau) {
      corps = (
        <Encadre ton="alerte" role="status">
          Pas de réseau. L&apos;entrée par code demande une connexion. La liste revient dès que le réseau revient.
        </Encadre>
      );
    } else if (bloquant) {
      corps = (
        <div style={s.colonne}>
          <Encadre ton="alerte" role="status">{bloquant.texte}</Encadre>
          <Btn variant="primary" onClick={onMotDePasse} style={s.plein}>Se connecter avec un mot de passe</Btn>
        </div>
      );
    } else if (chargement) {
      corps = <div style={s.discret} role="status">Chargement…</div>;
    } else if (!personnes.length) {
      corps = (
        <div style={s.colonne}>
          <div style={s.texte}>Aucun compte n&apos;est affiché sur cette tablette.</div>
          <div style={s.discret}>Entrez avec votre code d&apos;invitation ou avec votre mot de passe.</div>
        </div>
      );
    } else {
      corps = (
        <div style={s.grille}>
          {personnes.map((p) => (
            <button key={p.id} type="button" className="pin-personne" style={s.personne} onClick={() => choisir(p)}>
              <span data-no-translate="">{nomAffiche(p)}</span>
            </button>
          ))}
        </div>
      );
    }
  } else if (etape === 'code') {
    const complet = code.length === 8;
    corps = (
      <form
        style={s.colonne}
        onSubmit={(e) => { e.preventDefault(); if (complet) allerA('choix'); }}
      >
        <label style={s.label} htmlFor="pin-code-invitation">Code d&apos;invitation</label>
        <input
          id="pin-code-invitation"
          value={code}
          onChange={(e) => setCode(normaliserCode(e.target.value))}
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          inputMode="text"
          maxLength={11}
          autoFocus
          style={s.champCode}
          data-no-translate=""
        />
        <Btn type="submit" variant="primary" disabled={!complet} style={s.plein}>Continuer</Btn>
      </form>
    );
  } else {
    const surComplet = etape === 'pin'
      ? entrer
      : etape === 'choix'
        ? async (pin) => { setPremierPin(pin); allerA('confirmation'); return true; }
        : confirmerNouveau;
    corps = (
      <div style={s.colonne}>
        <PaveChiffres key={etape} onComplet={surComplet} occupe={ouverture} etiquette={titres.aide} />
        {ouverture && <div style={{ ...s.discret, textAlign: 'center' }} role="status">Ouverture de votre session…</div>}
      </div>
    );
  }

  return (
    <div style={as.screen}>
      <div style={s.carte} data-cadre="">
        <div style={s.marque}>
          <SamperMark size={40} radius={10} title={null} />
          <div style={{ minWidth: 0 }}>
            <div style={s.marqueNom} data-no-translate="">Jouanet</div>
            {poste?.nom && <div style={s.marqueSous} data-no-translate="">{poste.nom}</div>}
          </div>
        </div>

        <div key={etape} className="mvt-naissance" style={s.colonne}>
          <div>
            {etape === 'pin'
              ? <h1 style={s.titre} data-no-translate="">{nomAffiche(personne)}</h1>
              : <h1 style={s.titre}>{titres.titre}</h1>}
            {titres.aide && <div style={s.aide}>{titres.aide}</div>}
          </div>

          {message && (
            <Encadre ton="erreur" role="alert">
              <span>{message.texte}</span>
              {message.valeur && <> <span data-no-translate="" style={s.valeur}>{message.valeur}</span></>}
            </Encadre>
          )}

          {corps}
        </div>

        {etape !== 'liste' ? (
          <div style={s.pied}>{lienRetour}</div>
        ) : !bloquant && (
          <div style={s.pied}>
            {!sansReseau && (
              <button type="button" className="pin-lien" style={s.lien} onClick={() => { setCode(''); allerA('code'); }}>
                J&apos;ai un code d&apos;invitation
              </button>
            )}
            {lienMotDePasse}
          </div>
        )}

        {rappel && etape === 'liste' && (
          <div style={s.rappel}>
            <span>À reverrouiller avant le</span> <span data-no-translate="">{rappel}</span>
          </div>
        )}
      </div>
    </div>
  );
}

const s = {
  carte: {
    background: 'var(--surface)',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: 'var(--rule-soft)',
    borderRadius: 'var(--r-xl)',
    boxShadow: 'var(--sh-lg)',
    padding: '28px 28px 22px',
    width: 600,
    maxWidth: '100%',
    boxSizing: 'border-box',
    display: 'flex',
    flexDirection: 'column',
    gap: 22,
    fontFamily: 'var(--font)',
    color: 'var(--text)',
  },
  marque: { display: 'flex', alignItems: 'center', gap: 12 },
  marqueNom: { fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text)' },
  marqueSous: { fontSize: 'var(--t1)', color: 'var(--text2)', marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  titre: { margin: 0, fontSize: 'var(--t5)', fontWeight: 'var(--g2)', color: 'var(--text)', lineHeight: 1.25 },
  aide: { marginTop: 6, fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.5 },
  colonne: { display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 },
  grille: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(132px, 1fr))', gap: 12 },
  personne: {
    minHeight: 64,
    padding: '12px 14px',
    borderRadius: 'var(--r-lg)',
    borderWidth: 0,
    borderStyle: 'solid',
    borderColor: 'transparent',
    background: 'var(--piste)',
    color: 'var(--text)',
    fontFamily: 'var(--font)',
    fontSize: 'var(--t3)',
    fontWeight: 'var(--g2)',
    textAlign: 'center',
    cursor: 'pointer',
    overflowWrap: 'anywhere',
    transition: 'background var(--mvt-1) var(--courbe), scale var(--mvt-1) var(--courbe-ressort)',
  },
  texte: { fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.5 },
  discret: { fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.5 },
  label: { fontSize: 'var(--t1)', fontWeight: 'var(--g2)', color: 'var(--text2)' },
  champCode: {
    width: '100%',
    minHeight: 52,
    padding: '10px 14px',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: 'var(--champ-bord)',
    borderRadius: 'var(--r)',
    background: 'var(--surface)',
    color: 'var(--text)',
    fontFamily: 'var(--font-num)',
    fontSize: 'var(--t5)',
    letterSpacing: '0.18em',
    textAlign: 'center',
    boxSizing: 'border-box',
  },
  plein: { width: '100%', minHeight: 44, fontSize: 'var(--t2)' },
  valeur: { fontFamily: 'var(--font-num)' },
  pied: { display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '4px 18px', borderTopWidth: 1, borderTopStyle: 'solid', borderTopColor: 'var(--rule-soft)', paddingTop: 12 },
  lien: { minHeight: 44, padding: '0 6px', background: 'transparent', borderWidth: 0, borderStyle: 'solid', borderColor: 'transparent', color: 'var(--lien)', fontFamily: 'var(--font)', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', cursor: 'pointer' },
  rappel: { fontSize: 'var(--t1)', color: 'var(--text2)', textAlign: 'center', marginTop: -10 },
};
