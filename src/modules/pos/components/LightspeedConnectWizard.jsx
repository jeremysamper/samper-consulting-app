// ================================================================
// LightspeedConnectWizard - Assistant de connexion Lightspeed
//
// Fenêtre pas à pas ouverte depuis Réglages, rubrique Connexions (BlocLightspeed
// de SectionConnexions). Le module Ventes POS est retiré depuis le 16.12.2026 :
// ce dossier ne garde que la liaison Lightspeed, lue par le KDS et les Réglages.
// Trois étapes + écran de confirmation :
//   1. Autoriser   : popup OAuth Lightspeed (résultat via postMessage)
//   2. Restaurant  : choix de la location si le compte en a plusieurs
//                    (sautée automatiquement en mono-location)
//   3. Historique  : premier import des ventes (pos-backfill, 14 jours)
//
// Modes d'entrée :
//   connect   : première connexion
//   reconnect : token révoqué / erreur, refaire l'autorisation
//   location  : statut needs_location, re-autorisation éclair pour
//               récupérer la liste des restaurants puis étape 2
//
// Le wizard possède son propre listener postMessage pendant qu'il est
// monté ; la rubrique Connexions n'écoute pas le popup et recharge le statut
// à la fermeture (onClose({ imported })).
// ================================================================
import { useState, useEffect } from 'react';
import { Btn } from '../../../components/ui/index.jsx';
import { Fenetre, fen } from '../../../components/ui/Fenetres.jsx';
import { messageErreur } from '../../../utils/messageErreur.js';
import {
  callPosEdge, POS_OAUTH_FN, POS_BACKFILL_FN, OAUTH_ERRORS,
} from '../lib/posApi.js';

const HISTORY_DAYS = 14;

// Rang de chaque étape, dit sous le titre (« étape 2 sur 3 »).
const RANG = { authorize: 1, location: 2, import: 3 };

const MODE_COPY = {
  connect: {
    title: 'Connecter Lightspeed',
    intro: "Trois étapes, environ deux minutes. Rien ne change dans votre caisse.",
    cta:   'Ouvrir Lightspeed',
  },
  reconnect: {
    title: 'Reconnecter Lightspeed',
    intro: "Autorisation expirée. Les ventes déjà importées sont gardées.",
    cta:   'Rouvrir Lightspeed',
  },
  location: {
    title: 'Choix du restaurant',
    intro: "Compte avec plusieurs restaurants. Une fenêtre s'ouvre pour lire leur liste, puis vous choisissez le vôtre.",
    cta:   'Lire la liste des restaurants',
  },
};

function IconLS({ size = 26 }) {
  // Logo Lightspeed (marque tierce) - orange conservé volontairement.
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" style={{ flexShrink: 0 }} aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="#FF6B35" />
      <path d="M10 22L16 10L22 22H18L16 17L14 22H10Z" fill="white" />
    </svg>
  );
}

const s = {
  titre: { display: 'inline-flex', alignItems: 'center', gap: 12 },
  etapes: { margin: 0, paddingLeft: 20, display: 'grid', gap: 12, fontSize: 'var(--t2)', lineHeight: 1.5, color: 'var(--text)' },
  aide: { display: 'block', color: 'var(--text2)' },
  phrase: { paddingBlock: 0 },
};

export default function LightspeedConnectWizard({ etablissement, provider, mode = 'connect', onClose }) {
  const etablissementId = etablissement?.id;
  const etabNom = etablissement?.nom || 'cet établissement';
  const copy = MODE_COPY[mode] || MODE_COPY.connect;

  const [step, setStep]           = useState('authorize');
  const [waiting, setWaiting]     = useState(false); // popup ouvert, en attente du postMessage
  const [authError, setAuthError] = useState(null);

  const [connectionId, setConnectionId] = useState(null);
  const [locationName, setLocationName] = useState(null);
  const [locations, setLocations]       = useState([]);
  const [selectedLoc, setSelectedLoc]   = useState(null);
  const [savingLoc, setSavingLoc]       = useState(false);
  const [locError, setLocError]         = useState(null);

  const [importing, setImporting]       = useState(false);
  const [importError, setImportError]   = useState(null);
  const [importResult, setImportResult] = useState(null); // { salesTotal, daysProcessed }

  // ── Résultat du popup OAuth (postMessage) ──
  useEffect(() => {
    const handler = (event) => {
      const d = event.data ?? {};
      if (d.type === 'pos_oauth_success') {
        // Mono-location : la location est déjà sélectionnée côté serveur.
        setWaiting(false);
        setAuthError(null);
        setConnectionId(d.connectionId || null);
        setLocationName(d.locationName || null);
        setStep('import');
      } else if (d.type === 'pos_oauth_needs_location') {
        setWaiting(false);
        setAuthError(null);
        setConnectionId(d.connectionId || null);
        setLocations(Array.isArray(d.locations) ? d.locations : []);
        setStep('location');
      } else if (d.type === 'pos_oauth_error') {
        setWaiting(false);
        const msg = (d.error_code && OAUTH_ERRORS[d.error_code])
          ? OAUTH_ERRORS[d.error_code]
          : (d.error || 'Connexion échouée. Réessayez.');
        setAuthError(msg);
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);

  async function openOAuth() {
    setAuthError(null);
    setWaiting(true);
    try {
      const { url } = await callPosEdge(POS_OAUTH_FN, 'get_auth_url', {
        etablissementId, providerId: provider.id,
      });
      const popup = window.open(url, 'lightspeed_oauth', 'width=600,height=720,left=200,top=80');
      if (!popup) {
        setWaiting(false);
        setAuthError('Le navigateur a bloqué la fenêtre. Autorisez les fenêtres de ce site, puis réessayez.');
      }
    } catch (err) {
      setWaiting(false);
      setAuthError(`Impossible de lancer la connexion. ${messageErreur(err, 'caisse')}`);
    }
  }

  async function confirmLocation() {
    if (!selectedLoc || !connectionId) return;
    setSavingLoc(true);
    setLocError(null);
    try {
      await callPosEdge(POS_OAUTH_FN, 'set_location', {
        etablissementId,
        providerId: provider.id,
        connectionId,
        businessId: selectedLoc.businessId,
        locationId: selectedLoc.locationId,
      });
      setLocationName(selectedLoc.locationName);
      setStep('import');
    } catch (err) {
      setLocError(messageErreur(err, 'caisse'));
    } finally {
      setSavingLoc(false);
    }
  }

  async function runImport() {
    if (!connectionId) return;
    setImporting(true);
    setImportError(null);
    try {
      const res = await callPosEdge(POS_BACKFILL_FN, null, { connectionId, days: HISTORY_DAYS });
      if ((res.daysProcessed ?? 0) === 0 && (res.daysErrored ?? 0) > 0) {
        setImportError(res.errors?.[0]?.error || 'Erreur inconnue pendant l\'import.');
      } else {
        setImportResult({ salesTotal: res.salesTotal ?? 0, daysProcessed: res.daysProcessed ?? 0 });
        setStep('done');
      }
    } catch (err) {
      setImportError(messageErreur(err, 'caisse'));
    } finally {
      setImporting(false);
    }
  }

  function close() {
    onClose?.({ imported: !!importResult });
  }

  const ecrans = {
    // ── Étape 1 : autoriser l'accès ──
    authorize: {
      titre: copy.title,
      corps: (
        <>
          <p className="phrase" style={s.phrase}>{copy.intro}</p>
          <ol style={s.etapes}>
            <li>Une fenêtre Lightspeed s&apos;ouvre. <span style={s.aide}>Si rien ne s&apos;ouvre, autorisez les fenêtres de ce site, puis réessayez.</span></li>
            <li>Connectez-vous avec vos identifiants Lightspeed. <span style={s.aide}>Ce sont ceux de votre caisse, pas ceux de l&apos;app.</span></li>
            <li>Acceptez les droits demandés. <span style={s.aide}>L&apos;app lit les ventes et les commandes en cours. La fenêtre se ferme toute seule.</span></li>
          </ol>
          {waiting && <p className="phrase" role="status" style={s.phrase}>Terminez dans la fenêtre Lightspeed. Si vous l&apos;avez fermée, rouvrez-la.</p>}
          {authError && <p className="phrase" data-ton="danger" role="alert" style={s.phrase}>{authError}</p>}
        </>
      ),
      pied: (
        <>
          <Btn onClick={close}>Plus tard</Btn>
          {waiting
            ? <Btn variant="primary" onClick={openOAuth}>Rouvrir la fenêtre</Btn>
            : <Btn variant="primary" onClick={openOAuth}>{authError ? 'Réessayer' : copy.cta}</Btn>}
        </>
      ),
    },
    // ── Étape 2 : choix du restaurant (multi-location) ──
    location: {
      titre: 'Choix du restaurant',
      corps: (
        <>
          <p className="phrase" style={s.phrase}>
            <span>Choisissez le restaurant Lightspeed à relier à</span>{' '}
            <span data-no-translate>{etabNom}</span>.
          </p>
          <div className="cases cases--une" role="radiogroup" aria-label="Restaurant">
            {locations.map((loc) => (
              <label key={loc.locationId}>
                <input
                  type="radio"
                  name="ls_location"
                  value={loc.locationId}
                  checked={selectedLoc?.locationId === loc.locationId}
                  onChange={() => setSelectedLoc(loc)}
                />
                <span data-no-translate>
                  <strong>{loc.locationName}</strong>
                  <span className="cases-aide">{loc.businessName ? `${loc.businessName}, ` : ''}{loc.locationId}</span>
                </span>
              </label>
            ))}
          </div>
          {locError && <p className="phrase" data-ton="danger" role="alert" style={s.phrase}>{locError}</p>}
        </>
      ),
      pied: (
        <Btn variant="primary" onClick={confirmLocation} disabled={!selectedLoc || savingLoc}>
          {savingLoc ? 'Enregistrement…' : 'Choisir ce restaurant'}
        </Btn>
      ),
    },
    // ── Étape 3 : import de l'historique ──
    import: {
      titre: 'Importer les ventes',
      corps: (
        <>
          {locationName && <p className="phrase" style={s.phrase}><span>Votre caisse est reliée :</span> <span data-no-translate>{locationName}</span>.</p>}
          <p className="phrase" style={s.phrase}>
            Importez les ventes des <span data-no-translate>{HISTORY_DAYS}</span> derniers jours, pour la mise en place et la comptabilité.
          </p>
          <p className="phrase" style={s.phrase}>Ensuite, tout se met à jour seul chaque nuit.</p>
          {importing && <p className="phrase" role="status" style={s.phrase}>L&apos;import est en cours. Il peut prendre une minute.</p>}
          {importError && <p className="phrase" data-ton="danger" role="alert" style={s.phrase}>L&apos;import n&apos;est pas passé. {importError}</p>}
        </>
      ),
      pied: (
        <>
          <Btn onClick={() => setStep('done')} disabled={importing}>Plus tard</Btn>
          <Btn variant="primary" onClick={runImport} disabled={importing}>
            {importing ? 'Import en cours…' : importError ? "Réessayer l'import" : 'Importer les ventes'}
          </Btn>
        </>
      ),
    },
    // ── Confirmation ──
    done: {
      titre: 'Lightspeed relié',
      corps: (
        <p className="phrase" style={s.phrase}>
          {importResult
            ? <><span>Ventes importées :</span> <span data-no-translate>{importResult.salesTotal}</span>. <span>Jours lus :</span> <span data-no-translate>{importResult.daysProcessed}</span>.</>
            : <>Import possible plus tard : Réglages, Connexions, « Synchroniser ».</>}
        </p>
      ),
      pied: <Btn variant="primary" onClick={close}>Terminer</Btn>,
    },
  };
  const ecran = ecrans[step];
  return (
    <Fenetre
      id="lightspeed"
      titre={<span style={s.titre}><IconLS /><span>{ecran.titre}</span></span>}
      sousTitre={(
        <>
          <span data-no-translate>{etabNom}</span>
          {RANG[step] && <>, <span>étape</span> <span data-no-translate>{RANG[step]}</span> <span>sur</span> <span data-no-translate>3</span></>}
        </>
      )}
      onClose={close}
      largeur={500}
      pied={ecran.pied}
    >
      <div style={fen.colonne}>{ecran.corps}</div>
    </Fenetre>
  );
}
