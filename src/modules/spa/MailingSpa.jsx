import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Mail, Send } from 'lucide-react';
import { Btn, Etat, GroupeListe, SegmentedTabs } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import { zurichToday } from '../../utils/zurichTime.js';
import { useReglageModifie } from '../../services/reglagesSignal.js';
import { appelerMailer, useSpaParametres, useSpaTable } from './spaData.js';
import {
  Champ, Encart, EtatVide, TitreSection, dateLongue, decalerJour, jourMois, nomClient, prochainAnniversaire, st,
} from './spaUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// E-mails du spa (direction : consultant et patron).
//
// Depuis le 12.11.2026, les réglages vivent dans la page des réglages, section
// « Spa : e-mails » (SectionSpaEmails.jsx) : la boîte d'envoi (BoiteEnvoi) et
// les bons d'anniversaire (Anniversaires, exporté d'ici). Cet onglet garde le
// travail, les actualités et l'historique, et un raccourci vers la section.
//
//   Anniversaires : un bon cadeau part tout seul le jour de l'anniversaire de
//                   chaque client qui a accepté les e-mails (cron quotidien,
//                   Edge Function spa-mailer). Un seul par client et par an.
//   Actualités    : un message rédigé ici, envoyé à tous les clients
//                   consentants, chacun avec son lien de désinscription.
//   Historique    : ce qui est parti, ce qui a échoué.
//
// À droite, l'aperçu de l'e-mail tel que le client le recevra, mis à jour à
// chaque frappe. {prenom} et {nom} se remplacent par ceux de chaque client.
// ─────────────────────────────────────────────────────────────────────────────

const SOUS_ONGLETS = [
  { id: 'actualites', label: 'Actualités' },
  { id: 'historique', label: 'Historique' },
];

// Textes par défaut : les mêmes que ceux du serveur (spa-mailer).
const SUJET_DEFAUT = 'Joyeux anniversaire {prenom} : un cadeau vous attend';
const MESSAGE_DEFAUT = "Bonjour {prenom},\n\nToute l'équipe vous souhaite un très joyeux anniversaire.\n\nPour l'occasion, nous avons le plaisir de vous offrir le bon ci-dessous. Il suffit de le présenter (ou de nous donner son code) lors de votre réservation.\n\nAu plaisir de vous accueillir très bientôt.";

const mapCampagne = (r) => ({
  id: r.id, sujet: r.sujet, nbDestinataires: r.nb_destinataires, nbEnvoyes: r.nb_envoyes,
  nbEchecs: r.nb_echecs, createdAt: r.created_at,
});
const mapEnvoi = (r) => ({
  id: r.id, clientId: r.client_id, type: r.type, email: r.email, statut: r.statut,
  erreur: r.erreur, createdAt: r.created_at,
});

const TYPES_ENVOI = { anniversaire: 'Anniversaire', news: 'Actualité', bon: 'Bon cadeau', test: 'Essai' };

function dateHeure(ts) {
  if (!ts) return '';
  return new Intl.DateTimeFormat('fr-CH', {
    timeZone: 'Europe/Zurich', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(ts));
}

// Même préfixe que les codes générés par le serveur (trois lettres du nom).
const prefixeCode = (nom) => (nom || 'SPA').normalize('NFD').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'SPA';

const personnaliser = (t) => String(t || '').replace(/\{prenom\}/gi, 'Camille').replace(/\{nom\}/gi, 'Exemple');

// État de la boîte d'envoi (réponse « etat » de spa-mailer), pour l'onglet
// E-mails et pour la section des réglages. Relu après une connexion ou une
// déconnexion de la boîte, et au signal de changement de la section.
export function useEtatEnvoi(etablissementId) {
  const [etat, setEtat] = useState(null); // null = inconnu
  const [erreurService, setErreurService] = useState(null);
  const demande = useRef(0);

  const chargerEtat = useCallback(() => {
    const n = ++demande.current;
    appelerMailer('etat', { etablissementId }).then(({ data, error }) => {
      if (n !== demande.current) return;
      setErreurService(error || null);
      if (!error) setEtat(data);
    });
  }, [etablissementId]);

  useEffect(() => {
    setEtat(null);
    chargerEtat();
    return () => { demande.current += 1; };
  }, [chargerEtat]);
  useReglageModifie('spa_boite', chargerEtat);

  const configure = etat ? Boolean(etat.configure) : (erreurService ? false : null);
  const adresseEnvoi = etat?.boite?.statut === 'actif' ? etat.boite.adresse : null;
  return { etat, erreurService, chargerEtat, configure, adresseEnvoi };
}

export default function MailingSpa({ etablissement, clients }) {
  const etablissementId = etablissement?.id;
  const [onglet, setOnglet] = useState('actualites');
  const { parametres, status } = useSpaParametres(etablissementId);
  const { configure, adresseEnvoi } = useEtatEnvoi(etablissementId);
  const actifs = clients.filter((c) => !c.archive);
  const destinataires = actifs.filter((c) => c.consentementMarketing && c.email);

  return (
    <div>
      {/* Boîte d'envoi et bons d'anniversaire : dans la page des réglages.
          Ici, l'adresse d'envoi seule. */}
      <div className="pile-tete" style={{ paddingBottom: 10 }}>
        <SegmentedTabs tabs={SOUS_ONGLETS} active={onglet} onChange={setOnglet} size="sm" titre="E-mails" />
        {adresseEnvoi && (
          <span className="spa-note" data-spa-raccourci-emails="">
            <span>Les e-mails partent de</span> <b data-no-translate style={{ color: 'var(--text)', overflowWrap: 'anywhere' }}>{adresseEnvoi}</b>
          </span>
        )}
      </div>

      {status === 'absent' && <Encart ton="alerte">Cette partie n'est pas encore activée.</Encart>}
      {status !== 'absent' && onglet === 'actualites' && (
        <Actualites
          etablissement={etablissement}
          parametres={parametres}
          nbDestinataires={destinataires.length}
          nbClients={actifs.length}
          envoiPossible={configure === true}
          adresseEnvoi={adresseEnvoi}
        />
      )}
      {onglet === 'historique' && <Historique etablissementId={etablissementId} clients={clients} />}
    </div>
  );
}

// ── Anniversaires ─────────────────────────────────────────────────────────
export function Anniversaires({ etablissement, parametres, enregistrer, clients, aujourdhui, envoiPossible, adresseEnvoi }) {
  const [form, setForm] = useState(parametres);
  const [enCours, setEnCours] = useState(false);
  const [essai, setEssai] = useState(false);
  useEffect(() => { setForm(parametres); }, [parametres]);
  const set = (cle, valeur) => setForm((p) => ({ ...p, [cle]: valeur }));
  const modifie = JSON.stringify(form) !== JSON.stringify(parametres);

  const prochains = useMemo(
    () => clients
      .filter((c) => c.dateNaissance)
      .map((c) => ({ c, anniv: prochainAnniversaire(c.dateNaissance, aujourdhui) }))
      .filter(({ anniv }) => anniv && anniv.jours <= 30)
      .sort((a, b) => a.anniv.jours - b.anniv.jours),
    [clients, aujourdhui]
  );
  const sansDate = clients.filter((c) => !c.dateNaissance).length;

  async function sauver() {
    if (form.emailReponse && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.emailReponse.trim())) {
      notify("L'adresse de réponse n'est pas valide.", 'error'); return;
    }
    setEnCours(true);
    try {
      const { error } = await enregistrer(form);
      if (error) { notify(error, 'error'); return; }
      notify(form.anniversaireActif ? 'Réglages enregistrés : les bons d\'anniversaire partiront automatiquement.' : 'Réglages enregistrés.', 'success');
    } finally {
      setEnCours(false);
    }
  }

  async function envoyerEssai() {
    setEssai(true);
    try {
      const { data, error } = await appelerMailer('test', {
        etablissementId: etablissement?.id, type: 'anniversaire',
        params: {
          bon_valeur: form.bonValeur, bon_validite_jours: Number(form.bonValiditeJours) || 60,
          anniversaire_sujet: form.anniversaireSujet || null, anniversaire_message: form.anniversaireMessage || null,
          nom_expediteur: form.nomExpediteur || null, email_reponse: form.emailReponse || null, signature: form.signature || null,
        },
      });
      if (error) { notify(error, 'error'); return; }
      notify(`Essai envoyé à ${data?.email}.`, 'success');
    } finally {
      setEssai(false);
    }
  }

  return (
    <div className="spa-deux">
      <div className="spa-colonne-champs">
        <label style={st.caseLabel}>
          <input type="checkbox" checked={form.anniversaireActif} onChange={(e) => set('anniversaireActif', e.target.checked)} style={st.case} />
          <span>
            <b>Bon cadeau automatique le jour de l'anniversaire</b>
            <span style={{ display: 'block', color: 'var(--text2)', marginTop: 2 }}>
              Envoyé le matin aux clients qui acceptent les e-mails. Un bon par client et par an.
            </span>
          </span>
        </label>

        <div className="spa-colonne-champs">
          <div style={st.grille2}>
            <Champ label="Le bon offre" htmlFor="anniv-valeur">
              <input id="anniv-valeur" style={st.champ} value={form.bonValeur} onChange={(e) => set('bonValeur', e.target.value)} />
            </Champ>
            <Champ label="Valable (jours)" htmlFor="anniv-validite">
              <input id="anniv-validite" type="number" min={1} max={730} inputMode="numeric" style={st.champ} value={form.bonValiditeJours} onChange={(e) => set('bonValiditeJours', e.target.value)} />
            </Champ>
          </div>
          <Champ label="Objet" htmlFor="anniv-sujet">
            <input id="anniv-sujet" style={st.champ} value={form.anniversaireSujet} placeholder={SUJET_DEFAUT} onChange={(e) => set('anniversaireSujet', e.target.value)} />
          </Champ>
          <Champ label="Message" htmlFor="anniv-message" aide="{prenom} affiche le prénom du client. Laissez vide pour garder le message proposé.">
            <textarea id="anniv-message" style={{ ...st.zone, minHeight: 150 }} value={form.anniversaireMessage} placeholder={MESSAGE_DEFAUT} onChange={(e) => set('anniversaireMessage', e.target.value)} />
          </Champ>
          <div style={st.grille2}>
            <Champ label="Nom de l'expéditeur" htmlFor="anniv-exp">
              <input id="anniv-exp" style={st.champ} value={form.nomExpediteur} placeholder={etablissement?.nom || ''} onChange={(e) => set('nomExpediteur', e.target.value)} />
            </Champ>
            <Champ label="Adresse de réponse" htmlFor="anniv-reply" aide="Facultatif : l'adresse où arrivent les réponses des clients.">
              <input id="anniv-reply" type="email" style={st.champ} value={form.emailReponse} onChange={(e) => set('emailReponse', e.target.value)} />
            </Champ>
          </div>
          <Champ label="Signature" htmlFor="anniv-signature" aide="Ajoutée à la fin de tous les e-mails du spa.">
            <textarea id="anniv-signature" style={{ ...st.zone, minHeight: 60 }} value={form.signature} placeholder={`L'équipe ${etablissement?.nom || ''}`} onChange={(e) => set('signature', e.target.value)} />
          </Champ>
          <div className="spa-gestes-fin">
            <Btn onClick={envoyerEssai} disabled={!envoiPossible || essai}>
              <Mail size={17} strokeWidth={1.75} aria-hidden="true" /> <span>{essai ? 'Envoi…' : 'Recevoir un essai'}</span>
            </Btn>
            <Btn variant="primary" onClick={sauver} disabled={enCours || !modifie}>Enregistrer</Btn>
          </div>
        </div>

        <section>
          <TitreSection>Dans les 30 prochains jours</TitreSection>
          {!prochains.length && <p className="spa-note">Aucun anniversaire.</p>}
          {prochains.map(({ c, anniv }) => (
            <div key={c.id} className="spa-ligne spa-ligne--sans-repere" style={{ minHeight: 48 }}>
              <span className="spa-ligne-corps">
                <span className="spa-ligne-nom"><span data-no-translate>{nomClient(c)}</span></span>
                <span className="spa-ligne-detail">
                  {anniv.jours === 0 ? <span>Aujourd'hui</span> : (
                    <><span data-no-translate>{jourMois(anniv.date)}</span><span>, dans </span><span data-no-translate>{anniv.jours}</span> <span>{anniv.jours > 1 ? 'jours' : 'jour'}</span></>
                  )}
                </span>
              </span>
              <span className="spa-ligne-fin">
                {c.consentementMarketing && c.email
                  ? <Etat ton="success">Recevra le bon</Etat>
                  : <Etat>{c.email ? "N'accepte pas les e-mails" : "Pas d'adresse e-mail"}</Etat>}
              </span>
            </div>
          ))}
          {sansDate > 0 && (
            <p className="spa-note" style={{ marginTop: 8 }}>
              <span data-no-translate>{sansDate}</span> <span>{sansDate > 1 ? "clients sans date de naissance. À compléter sur leur fiche." : "client sans date de naissance. À compléter sur sa fiche."}</span>
            </p>
          )}
        </section>
      </div>

      <ApercuEmail
        etablissement={etablissement}
        parametres={form}
        sujet={form.anniversaireSujet || SUJET_DEFAUT}
        message={form.anniversaireMessage || MESSAGE_DEFAUT}
        bon={{ valeur: form.bonValeur, validite: Number(form.bonValiditeJours) || 60 }}
        adresseEnvoi={adresseEnvoi}
      />
    </div>
  );
}

// ── Actualités ────────────────────────────────────────────────────────────
function Actualites({ etablissement, parametres, nbDestinataires, nbClients, envoiPossible, adresseEnvoi }) {
  const [sujet, setSujet] = useState('');
  const [message, setMessage] = useState('');
  const [enCours, setEnCours] = useState(null); // 'essai' | 'envoi'

  async function essai() {
    if (!sujet.trim() || !message.trim()) { notify('Écrivez l\'objet et le message.', 'error'); return; }
    setEnCours('essai');
    try {
      const { data, error } = await appelerMailer('test', { etablissementId: etablissement?.id, type: 'news', sujet, message });
      if (error) { notify(error, 'error'); return; }
      notify(`Essai envoyé à ${data?.email}. Vérifiez-le avant l'envoi à tous.`, 'success');
    } finally {
      setEnCours(null);
    }
  }

  async function envoyer() {
    if (!sujet.trim() || !message.trim()) { notify('Écrivez l\'objet et le message.', 'error'); return; }
    if (!window.confirm(`Envoyer « ${sujet.trim()} » à ${nbDestinataires} client${nbDestinataires > 1 ? 's' : ''} ?\n\nUn e-mail envoyé ne peut pas être rappelé.`)) return;
    setEnCours('envoi');
    try {
      const { data, error } = await appelerMailer('campagne', { etablissementId: etablissement?.id, sujet: sujet.trim(), message: message.trim() });
      if (error) { notify(error, 'error'); return; }
      notify(
        data?.echecs
          ? `${data.envoyes} e-mail${data.envoyes > 1 ? 's' : ''} envoyé${data.envoyes > 1 ? 's' : ''}, ${data.echecs} en échec (voir l'historique).`
          : `${data?.envoyes || 0} e-mail${data?.envoyes > 1 ? 's' : ''} envoyé${data?.envoyes > 1 ? 's' : ''}.`,
        data?.echecs ? 'warning' : 'success'
      );
      setSujet('');
      setMessage('');
    } finally {
      setEnCours(null);
    }
  }

  return (
    <div className="bandeaux">
      {/* Qui recevra le message. */}
      <section className="bandeau">
        <p style={{ margin: 0, fontSize: 'var(--t3)', lineHeight: 1.35 }}>
          <b data-no-translate>{nbDestinataires}</b> <span>{nbDestinataires > 1 ? 'clients acceptent les e-mails' : 'client accepte les e-mails'}</span><span>, sur </span><span data-no-translate>{nbClients}</span>
        </p>
        <div className="spa-jauge" aria-hidden="true"><span style={{ width: `${nbClients ? Math.round((nbDestinataires / nbClients) * 100) : 0}%` }} /></div>
        <p className="spa-note" style={{ marginTop: 6 }}>Pour ajouter un client, cochez « Le client accepte de recevoir nos e-mails » sur sa fiche, avec son accord.</p>
      </section>
      <section className="bandeau">
      <div className="spa-deux">
      <div className="spa-colonne-champs">
        <Champ label="Objet" htmlFor="news-sujet">
          <input id="news-sujet" style={st.champ} value={sujet} onChange={(e) => setSujet(e.target.value)} placeholder="Ex. Nouveau rituel d'automne, {prenom}" />
        </Champ>
        <Champ label="Message" htmlFor="news-message" aide="Sautez une ligne entre deux paragraphes. {prenom} affiche le prénom du client. Le lien de désinscription est ajouté automatiquement.">
          <textarea id="news-message" style={{ ...st.zone, minHeight: 240 }} value={message} onChange={(e) => setMessage(e.target.value)} placeholder={'Bonjour {prenom},\n\n…'} />
        </Champ>
        <div className="spa-gestes-fin">
          <Btn onClick={essai} disabled={!envoiPossible || Boolean(enCours)}>
            <Mail size={17} strokeWidth={1.75} aria-hidden="true" /> <span>{enCours === 'essai' ? 'Envoi…' : 'Recevoir un essai'}</span>
          </Btn>
          <Btn variant="primary" onClick={envoyer} disabled={!envoiPossible || Boolean(enCours) || !nbDestinataires}>
            <Send size={17} strokeWidth={1.75} aria-hidden="true" />
            {enCours === 'envoi' ? <span>Envoi en cours…</span> : (
              <span><span>Envoyer à</span> <span data-no-translate>{nbDestinataires}</span> <span>{nbDestinataires > 1 ? 'clients' : 'client'}</span></span>
            )}
          </Btn>
        </div>
      </div>
      <ApercuEmail
        etablissement={etablissement}
        parametres={parametres}
        sujet={sujet || 'Objet de votre message'}
        message={message || 'Bonjour {prenom},\n\nVotre message apparaît ici, paragraphe par paragraphe.'}
        adresseEnvoi={adresseEnvoi}
      />
      </div>
      </section>
    </div>
  );
}

// ── Aperçu de l'e-mail ────────────────────────────────────────────────────
// Reproduit le gabarit du serveur (spa-mailer) : ses couleurs sont celles de
// l'e-mail reçu, pas celles du thème de l'app, et restent donc fixes (comme un
// document imprimé).
function ApercuEmail({ etablissement, parametres, sujet, message, bon = null, adresseEnvoi = null }) {
  const nom = etablissement?.nom || 'Spa';
  const expediteur = (parametres?.nomExpediteur || '').trim() || nom;
  const signature = (parametres?.signature || '').trim() || `L'équipe ${nom}`;
  const paragraphes = personnaliser(message).split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const validite = bon ? dateLongue(decalerJour(zurichToday(), bon.validite)) : null;

  return (
    <aside aria-label="Aperçu de l'e-mail" style={{ minWidth: 0 }}>
      <TitreSection>Aperçu</TitreSection>
      <div style={e.cadre}>
        <div style={e.enveloppe}>
          <div style={{ fontSize: 12, color: '#6f6a62', overflowWrap: 'anywhere' }}>
            De <strong style={{ color: '#2b2b2b' }} data-no-translate>{expediteur}</strong>
            {adresseEnvoi && <span data-no-translate>{` <${adresseEnvoi}>`}</span>}
          </div>
          <div style={{ fontSize: 14, fontWeight: 600, color: '#2b2b2b', marginTop: 2 }} data-no-translate>{personnaliser(sujet)}</div>
        </div>
        <div style={e.fond}>
          <div style={e.carte}>
            <div style={e.marque} data-no-translate>{nom}</div>
            <div style={e.trait} />
            <div style={{ padding: '18px 24px 6px' }} data-no-translate>
              {paragraphes.map((p, i) => <p key={i} style={e.p}>{p}</p>)}
              {bon && (
                <div style={e.bon}>
                  <div style={e.bonSur}>Bon cadeau</div>
                  <div style={e.bonValeur}>{bon.valeur || 'Valeur du bon'}</div>
                  <div style={e.bonCode}>{prefixeCode(nom)}-XXXX-XXXX</div>
                  <div style={{ fontSize: 11, color: '#8a8a8a', marginTop: 10 }}>Valable jusqu'au {validite}</div>
                </div>
              )}
              <p style={{ ...e.p, whiteSpace: 'pre-line' }}>{signature}</p>
            </div>
            <div style={e.pied}>
              Vous recevez cet e-mail car vous avez accepté de recevoir nos nouvelles. <u>Se désinscrire</u>
            </div>
          </div>
        </div>
      </div>
      <div style={{ ...st.aide, marginTop: 8 }}>Exemple avec le prénom « Camille ».</div>
    </aside>
  );
}

// ── Historique ────────────────────────────────────────────────────────────
function Historique({ etablissementId, clients }) {
  const campagnes = useSpaTable('spa_campagnes', etablissementId, { map: mapCampagne, order: [['created_at', false]], limit: 100 });
  const envois = useSpaTable('spa_envois', etablissementId, { map: mapEnvoi, order: [['created_at', false]], limit: 200 });
  const parId = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);

  if (campagnes.status === 'ready' && envois.status === 'ready' && !campagnes.rows.length && !envois.rows.length) {
    return <EtatVide titre="Aucun envoi" texte="Anniversaires, actualités, bons et essais." />;
  }

  return (
    <div>
      <GroupeListe titre="Actualités envoyées">
        {campagnes.status === 'ready' && !campagnes.rows.length && <p>Aucune pour l'instant.</p>}
        {campagnes.rows.map((c) => (
          <div key={c.id} className="spa-ligne spa-ligne--sans-repere">
            <span className="spa-ligne-corps">
              <span className="spa-ligne-nom"><span>{c.sujet}</span></span>
              <span className="spa-ligne-detail" data-no-translate>{dateHeure(c.createdAt)}</span>
            </span>
            <span className="spa-ligne-fin">
              <Etat ton={c.nbEchecs ? 'danger' : 'success'}>
                <span data-no-translate>{c.nbEnvoyes}</span><span> sur </span><span data-no-translate>{c.nbDestinataires}</span> <span>{c.nbEnvoyes > 1 ? 'envoyés' : 'envoyé'}</span>
              </Etat>
            </span>
          </div>
        ))}
      </GroupeListe>
      <GroupeListe titre="Derniers e-mails">
        {envois.status === 'ready' && !envois.rows.length && <p>Aucun e-mail envoyé.</p>}
        {envois.rows.map((en) => {
          const c = en.clientId ? parId.get(en.clientId) : null;
          const echec = en.statut === 'echec';
          return (
            <div key={en.id} className="spa-ligne spa-ligne--sans-repere">
              <span className="spa-ligne-corps">
                <span className="spa-ligne-nom"><span data-no-translate>{c ? nomClient(c) : en.email}</span></span>
                <span className="spa-ligne-detail">
                  <span>{TYPES_ENVOI[en.type] || en.type}</span><span>, </span><span data-no-translate>{dateHeure(en.createdAt)}</span>
                  {echec && en.erreur && <span data-no-translate>{`, ${en.erreur}`}</span>}
                </span>
              </span>
              <span className="spa-ligne-fin">
                <Etat ton={echec ? 'danger' : en.statut === 'en_cours' ? 'info' : 'success'}>{echec ? 'Échec' : en.statut === 'en_cours' ? 'En cours' : 'Envoyé'}</Etat>
              </span>
            </div>
          );
        })}
      </GroupeListe>
    </div>
  );
}

// Couleurs de l'e-mail réel (gabarit spa-mailer), volontairement fixes.
const e = {
  cadre: { borderRadius: 'var(--r)', overflow: 'hidden' },
  enveloppe: { padding: '12px 16px', background: '#ffffff', borderBottom: '1px solid #ece6dc' },
  fond: { background: '#f3efe9', padding: '20px 14px' },
  carte: { background: '#ffffff', borderRadius: 14, overflow: 'hidden', maxWidth: 480, margin: '0 auto' },
  marque: { padding: '24px 24px 0', textAlign: 'center', fontFamily: 'Georgia, "Times New Roman", serif', fontSize: 21, letterSpacing: 1, color: '#2b2b2b' },
  trait: { width: 40, height: 1, background: '#d9cbb6', margin: '14px auto 0' },
  p: { margin: '0 0 14px', fontFamily: 'Helvetica, Arial, sans-serif', fontSize: 14, lineHeight: 1.6, color: '#2b2b2b' },
  bon: {
    margin: '4px 0 20px', padding: '20px 16px', textAlign: 'center', borderRadius: 12,
    border: '1px solid #d9cbb6', background: '#fbf7f1',
  },
  bonSur: { fontFamily: 'Helvetica, Arial, sans-serif', fontSize: 10, letterSpacing: 3, textTransform: 'uppercase', color: '#9a8466', marginBottom: 8 },
  bonValeur: { fontFamily: 'Georgia, "Times New Roman", serif', fontSize: 19, lineHeight: 1.35, color: '#2b2b2b', marginBottom: 12 },
  bonCode: {
    display: 'inline-block', padding: '8px 14px', border: '1px dashed #9a8466', borderRadius: 8,
    fontFamily: '"Courier New", monospace', fontSize: 15, letterSpacing: 2, color: '#2b2b2b',
  },
  pied: {
    padding: '16px 24px 22px', textAlign: 'center', borderTop: '1px solid #f0ebe3',
    fontFamily: 'Helvetica, Arial, sans-serif', fontSize: 11, lineHeight: 1.6, color: '#8a8a8a',
  },
};
