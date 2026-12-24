import { useEffect, useId, useRef, useState } from 'react';
import { AlertCircle, KeyRound, RefreshCw } from 'lucide-react';
import { Btn, Etat } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import { appelerMailer } from './spaData.js';
import { Encart, st } from './spaUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Boîte d'envoi du spa (onglet E-mails, direction).
//
// Le spa connecte sa boîte Gmail ou Outlook d'un clic : confirmations de
// rendez-vous, bons d'anniversaire et actualités partent ensuite de sa propre
// adresse, et les réponses des clients y arrivent. La connexion se fait dans
// une fenêtre Google ou Microsoft (OAuth, spa-mailer boite_debut) ; la page de
// retour /api/spa-oauth prévient cet onglet (BroadcastChannel, ou
// window.opener) et l'état est relu au retour du focus dans tous les cas.
// Fenêtre bloquée : la connexion se fait dans cet onglet, puis retour à l'app.
// Une adresse Infomaniak (ou d'un autre hébergeur) se relie par adresse et mot
// de passe (spa-mailer boite_smtp) : un e-mail d'essai part vers cette adresse
// et rien n'est enregistré s'il échoue.
// ─────────────────────────────────────────────────────────────────────────────

const FOURNISSEURS = {
  google: { nom: 'Gmail', detail: 'Adresse Gmail ou Google', editeur: 'Google' },
  microsoft: { nom: 'Outlook', detail: 'Adresse Outlook, Hotmail ou Microsoft', editeur: 'Microsoft' },
};
const HOTE_INFOMANIAK = 'mail.infomaniak.com';

// Nom affiché d'une boîte connectée : Gmail, Outlook, Infomaniak, ou le
// serveur d'envoi d'un autre hébergeur.
function nomBoite(b) {
  if (b?.fournisseur !== 'smtp') return FOURNISSEURS[b?.fournisseur]?.nom || '';
  return !b.hote || b.hote === HOTE_INFOMANIAK ? 'Infomaniak' : b.hote;
}
// Textes selon l'endroit où la boîte est réglée. La boîte est celle de
// l'établissement (une par établissement) : connectée depuis le Spa ou depuis
// les Réservations, elle sert aux deux.
const TEXTES = {
  spa: {
    lieu: 'du spa',
    usages: 'Confirmations, bons cadeaux et nouvelles envoyés depuis votre adresse.',
    tous: 'tous les spas',
  },
  restaurant: {
    lieu: 'du restaurant',
    usages: 'Confirmations de réservation envoyées depuis votre adresse.',
    tous: 'tous les établissements',
  },
};

const DELAI_TENTATIVE = 15 * 60 * 1000; // durée de validité d'une connexion en cours (state côté serveur)

function dateCourte(ts) {
  if (!ts) return '';
  return new Intl.DateTimeFormat('fr-CH', { timeZone: 'Europe/Zurich', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(ts));
}

export default function BoiteEnvoi({ etablissementId, etat, erreurService, onRecharger, consultant, contexte = 'spa' }) {
  const txt = TEXTES[contexte] || TEXTES.spa;
  const [enCours, setEnCours] = useState(null); // 'google' | 'microsoft' | 'smtp' | 'deconnexion'
  const [changer, setChanger] = useState(false);
  // Formulaire Infomaniak : null = fermé.
  const [smtp, setSmtp] = useState(null); // { adresse, motDePasse, autre, hote }
  const idChamp = useId();
  const tentative = useRef(null); // { debut, traitee }
  const fenetre = useRef(null);
  const recharger = useRef(onRecharger);
  recharger.current = onRecharger;

  useEffect(() => {
    const surRetour = (info) => {
      if (!info || info.source !== 'spa-oauth') return;
      recharger.current();
      const t = tentative.current;
      if (!t || t.traitee || Date.now() - t.debut > DELAI_TENTATIVE) return;
      t.traitee = true;
      setEnCours(null);
      if (info.ok) setChanger(false);
      notify(info.message || (info.ok ? 'Boîte connectée.' : 'La connexion n’a pas abouti.'), info.ok ? 'success' : 'error');
    };
    let canal = null;
    try {
      canal = new BroadcastChannel('spa-oauth');
      canal.onmessage = (e) => surRetour(e.data);
    } catch { /* navigateur ancien : relecture au retour du focus */ }
    const surMessage = (e) => { if (e.origin === window.location.origin) surRetour(e.data); };
    const surFocus = () => {
      const t = tentative.current;
      if (!t || t.traitee) return;
      recharger.current();
      // Fenêtre fermée sans aboutir (ou lien coupé par la page de connexion) :
      // on rend la main, le message de retour éventuel affichera le résultat.
      if (!fenetre.current || fenetre.current.closed) setEnCours(null);
    };
    const surVisibilite = () => { if (document.visibilityState === 'visible') surFocus(); };
    window.addEventListener('message', surMessage);
    window.addEventListener('focus', surFocus);
    document.addEventListener('visibilitychange', surVisibilite);
    return () => {
      if (canal) canal.close();
      window.removeEventListener('message', surMessage);
      window.removeEventListener('focus', surFocus);
      document.removeEventListener('visibilitychange', surVisibilite);
    };
  }, []);

  async function connecter(f) {
    if (enCours) return;
    setEnCours(f);
    // Fenêtre ouverte tout de suite, dans le geste du clic : ouverte après
    // l'appel au serveur, le navigateur la bloquerait.
    let w = null;
    try { w = window.open('', 'spa-oauth', 'popup,width=520,height=700'); } catch { w = null; }
    if (w) {
      try {
        w.document.title = 'Connexion';
        w.document.body.style.cssText = 'margin:0;height:100vh;display:flex;align-items:center;justify-content:center;font:15px system-ui,sans-serif;color:#4a5963;background:#e8ebee;';
        w.document.body.textContent = 'Ouverture de la connexion…';
      } catch { /* fenêtre déjà sur une autre page */ }
    }
    const { data, error } = await appelerMailer('boite_debut', { etablissementId, fournisseur: f });
    if (error || !data?.url) {
      try { w?.close(); } catch { /* déjà fermée */ }
      setEnCours(null);
      notify(error || 'La connexion n’a pas pu démarrer. Réessayez dans un instant.', 'error');
      return;
    }
    tentative.current = { debut: Date.now(), traitee: false };
    if (w && !w.closed) {
      fenetre.current = w;
      w.location.href = data.url;
      try { w.focus(); } catch { /* sans importance */ }
      return;
    }
    try { sessionStorage.setItem('spa-oauth-meme-onglet', '1'); } catch { /* stockage indisponible */ }
    window.location.assign(data.url);
  }

  function ouvrirSmtp(b = null) {
    const hote = b?.fournisseur === 'smtp' && b.hote && b.hote !== HOTE_INFOMANIAK ? b.hote : '';
    setSmtp({ adresse: b?.fournisseur === 'smtp' ? b.adresse : '', motDePasse: '', autre: Boolean(hote), hote });
  }

  async function relierSmtp(e) {
    e.preventDefault();
    if (!smtp || enCours) return;
    if (!smtp.adresse.trim() || !smtp.motDePasse) { notify("Saisissez l’adresse e-mail et son mot de passe.", 'warning'); return; }
    setEnCours('smtp');
    try {
      const { data, error } = await appelerMailer('boite_smtp', {
        etablissementId,
        adresse: smtp.adresse.trim(),
        motDePasse: smtp.motDePasse,
        hote: smtp.autre ? smtp.hote.trim() : '',
      });
      if (error || !data?.ok) {
        setSmtp((p) => (p ? { ...p, motDePasse: '' } : p));
        notify(error || "Nous n’avons pas pu relier l’adresse. Réessayez dans un instant.", 'error');
        return;
      }
      setSmtp(null);
      setChanger(false);
      notify(`Votre adresse est connectée. Nous venons d’envoyer un e-mail d’essai à ${data.adresse}.`, 'success');
      onRecharger();
    } finally {
      setEnCours(null);
    }
  }

  async function deconnecter() {
    const b = etat?.boite;
    if (!b || enCours) return;
    if (!window.confirm(`Voulez-vous déconnecter ${b.adresse} ?\n\nLes e-mails ${txt.lieu} ne partiront plus de cette adresse.`)) return;
    setEnCours('deconnexion');
    try {
      const { error } = await appelerMailer('boite_deconnexion', { etablissementId });
      if (error) { notify(error, 'error'); return; }
      notify('Boîte déconnectée.', 'success');
      setChanger(false);
      onRecharger();
    } finally {
      setEnCours(null);
    }
  }

  if (erreurService) {
    return (
      <div style={{ marginBottom: 14 }}><Encart icone={AlertCircle} ton="alerte">{erreurService}</Encart></div>
    );
  }
  if (!etat) {
    return <p className="spa-note" aria-live="polite">Nous vérifions votre adresse e-mail…</p>;
  }

  const b = etat.boite;
  const connexions = etat.connexions || {};

  // ── Boîte connectée ──
  if (b && b.statut === 'actif' && !changer && !smtp) {
    return (
      <div className="spa-liaison">
        <div className="spa-liaison-texte">
          <Etat ton="success">Vos e-mails partent de cette adresse</Etat>
          <b data-no-translate>{b.adresse}</b>
          <p className="spa-note">
            <span data-no-translate>{nomBoite(b)}</span><span>, reliée le </span><span data-no-translate>{dateCourte(b.connecteAt)}</span><span>. Quand un client répond, sa réponse arrive ici.</span>
          </p>
        </div>
        <div className="spa-liaison-gestes">
          <Btn onClick={() => setChanger(true)} disabled={Boolean(enCours)}>Changer d'adresse</Btn>
          <Btn variant="danger" onClick={deconnecter} disabled={Boolean(enCours)}>{enCours === 'deconnexion' ? 'Déconnexion…' : 'Déconnecter'}</Btn>
        </div>
      </div>
    );
  }

  // ── Boîte en erreur (accès retiré, mot de passe changé…) ──
  if (b && b.statut === 'erreur' && !changer && !smtp) {
    const parMotDePasse = b.fournisseur === 'smtp';
    return (
      <div className="spa-liaison">
        <div className="spa-liaison-texte">
          <Etat ton="danger">Votre adresse e-mail n’est plus connectée</Etat>
          <b data-no-translate>{b.adresse}</b>
          <p className="spa-note">
            {parMotDePasse
              ? (etat.resend
                ? 'Ressaisissez votre mot de passe. En attendant, vos e-mails partent à votre nom depuis une adresse de secours.'
                : 'Mot de passe refusé. Les envois sont suspendus. Ressaisissez votre mot de passe pour les reprendre.')
              : (etat.resend
                ? 'Cliquez sur « Reconnecter » et confirmez. Entre-temps, une adresse de secours envoie vos e-mails à votre nom.'
                : 'Cliquez sur « Reconnecter », puis acceptez à nouveau. En attendant, aucun e-mail ne part.')}
            {consultant && b.derniereErreur && <span style={{ display: 'block', marginTop: 4 }}>Détail&nbsp;: {b.derniereErreur}</span>}
          </p>
        </div>
        <div className="spa-liaison-gestes">
          <Btn onClick={deconnecter} disabled={Boolean(enCours)}>Déconnecter</Btn>
          {parMotDePasse ? (
            <Btn variant="primary" onClick={() => ouvrirSmtp(b)} disabled={Boolean(enCours)}>
              <KeyRound size={17} strokeWidth={1.75} aria-hidden="true" /> <span>Saisir le mot de passe</span>
            </Btn>
          ) : (
            <Btn variant="primary" onClick={() => connecter(b.fournisseur)} disabled={Boolean(enCours) || !connexions[b.fournisseur]}>
              <RefreshCw size={17} strokeWidth={1.75} aria-hidden="true" /> {enCours === b.fournisseur ? <span>Connexion…</span> : <span>Reconnecter <span data-no-translate>{nomBoite(b)}</span></span>}
            </Btn>
          )}
        </div>
      </div>
    );
  }

  // ── Aucune boîte (ou changement de boîte) ──
  const aucuneConnexion = !connexions.google && !connexions.microsoft;
  // Annoncé par spa-mailer v11 et suivantes : une version plus ancienne ne
  // sait pas relier une boîte Infomaniak, le bouton reste alors caché.
  const smtpDispo = Boolean(connexions.smtp);
  return (
    <div className="spa-liaison">
      <div className="spa-liaison-texte">
        <h3 className="groupe-titre">{changer ? 'Connecter une autre adresse' : `Adresse e-mail ${txt.lieu}`}</h3>
        <p className="spa-note">{txt.usages} Vos clients vous répondent directement.</p>
        {smtpDispo ? (
          <ol className="spa-etapes">
            <li>Cliquez sur le nom de votre messagerie : Gmail, Outlook ou Infomaniak.</li>
            <li>Connectez-vous avec l’adresse e-mail {txt.lieu} (pour Infomaniak : l’adresse et son mot de passe).</li>
          </ol>
        ) : (
          <ol className="spa-etapes">
            <li>Cliquez sur « Connecter Gmail » ou « Connecter Outlook ».</li>
            <li>Connectez-vous avec l’adresse e-mail {txt.lieu}.</li>
            <li>Acceptez les droits demandés.</li>
          </ol>
        )}
        {/* Une messagerie dont l'accès n'est pas encore créé n'est pas
            proposée : un bouton grisé qui annonce « bientôt » n'aide personne. */}
        <div className="spa-liaison-gestes" style={{ paddingTop: 8 }}>
          {Object.entries(FOURNISSEURS).filter(([id]) => connexions[id]).map(([id, f]) => (
            <Btn key={id} variant={id === 'google' ? 'primary' : 'ghost'} onClick={() => connecter(id)} disabled={Boolean(enCours)} title={f.detail} style={{ marginInline: 0 }}>
              {enCours === id ? 'Connexion…' : <span>Connecter <span data-no-translate>{f.nom}</span></span>}
            </Btn>
          ))}
          {smtpDispo && (
            <Btn
              variant={connexions.google ? 'ghost' : 'primary'}
              onClick={() => (smtp ? setSmtp(null) : ouvrirSmtp())}
              disabled={Boolean(enCours)}
              title="Adresse hébergée chez Infomaniak, ou chez un autre hébergeur"
              aria-expanded={Boolean(smtp)}
              style={{ marginInline: 0 }}
            >
              <span>Connecter <span data-no-translate>Infomaniak</span></span>
            </Btn>
          )}
          {(changer || smtp) && <Btn onClick={() => { setChanger(false); setSmtp(null); }} style={{ marginInline: 0 }}>Annuler</Btn>}
        </div>
        {smtp && (
          <form onSubmit={relierSmtp} style={{ paddingTop: 14 }}>
            <div style={st.grille2}>
              <div>
                <label style={st.label} htmlFor={`${idChamp}-adresse`}>Adresse e-mail</label>
                <input
                  id={`${idChamp}-adresse`}
                  type="email"
                  autoComplete="off"
                  value={smtp.adresse}
                  onChange={(e) => setSmtp((p) => ({ ...p, adresse: e.target.value }))}
                  placeholder="reservation@votre-restaurant.ch"
                  style={st.champ}
                />
              </div>
              <div>
                <label style={st.label} htmlFor={`${idChamp}-mdp`}>Mot de passe de l'adresse</label>
                <input
                  id={`${idChamp}-mdp`}
                  type="password"
                  autoComplete="new-password"
                  value={smtp.motDePasse}
                  onChange={(e) => setSmtp((p) => ({ ...p, motDePasse: e.target.value }))}
                  style={st.champ}
                />
              </div>
            </div>
            {smtp.autre ? (
              <div style={{ marginTop: 12 }}>
                <label style={st.label} htmlFor={`${idChamp}-hote`}>Serveur d’envoi de l’hébergeur</label>
                <input
                  id={`${idChamp}-hote`}
                  type="text"
                  autoComplete="off"
                  value={smtp.hote}
                  onChange={(e) => setSmtp((p) => ({ ...p, hote: e.target.value }))}
                  placeholder="asmtp.mail.hostpoint.ch"
                  style={st.champ}
                />
                <div style={st.aide}>Connexion SSL, port 465.</div>
              </div>
            ) : (
              <Btn onClick={() => setSmtp((p) => ({ ...p, autre: true }))} style={{ marginLeft: -8, marginRight: 0, marginTop: 6, whiteSpace: 'normal', textAlign: 'left' }}>
                Autre hébergeur (Hostpoint, Bluewin)
              </Btn>
            )}
            <p className="spa-note" style={{ marginTop: 8 }}>
              Entrez le mot de passe de votre messagerie. En cas de refus, créez un mot de passe d’application chez Infomaniak. Un e-mail test vérifie la connexion.
            </p>
            <div style={{ marginTop: 12 }}>
              <Btn variant="primary" type="submit" disabled={Boolean(enCours)}>{enCours === 'smtp' ? 'Vérification…' : 'Relier l\'adresse'}</Btn>
            </div>
          </form>
        )}
        <p className="spa-note" style={{ marginTop: 10 }}>
          Outlook convient aussi aux adresses Hotmail et Microsoft.{' '}
          {!b && (etat.resend
            ? 'En attendant, les e-mails partent d’une adresse de secours, à votre nom.'
            : 'Sans adresse connectée, aucun e-mail ne part.')}
        </p>
        {consultant && (aucuneConnexion || !connexions.google || !connexions.microsoft) && (
          <div style={{ marginTop: 12 }}>
            <Encart>
              {smtpDispo ? 'Créez les accès' : 'Pour activer cette option, créez les accès'}{' '}
              {Object.entries(FOURNISSEURS).filter(([id]) => !connexions[id]).map(([, f]) => f.editeur).join(' et ')}
              {' '}une seule fois pour {txt.tous}.{smtpDispo ? ' En attendant, vous pouvez utiliser Infomaniak.' : ''}
            </Encart>
          </div>
        )}
        {!consultant && aucuneConnexion && !smtpDispo && (
          <div style={{ marginTop: 12 }}>
            <Encart>Vous ne pouvez pas encore connecter d’adresse. Votre consultant peut activer cette option.</Encart>
          </div>
        )}
      </div>
    </div>
  );
}
