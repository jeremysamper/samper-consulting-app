import { useEffect, useRef, useState } from 'react';
import { Btn, SegmentedTabs } from '../../../components/ui/index.jsx';
import { st } from '../../../components/ui/Fenetres.jsx';
import { notify } from '../../../components/toast/index.js';
import { dbService } from '../../../services/dbService.js';
import { estQrIban, formaterIban, ibanValide, nettoyerIban } from '../../../services/qrFacture.js';
import { enregistrerReglagesFacturation, lireReglagesFacturation } from '../../../hooks/useFacturationGroupes.js';
import Interrupteur from '../../roles/Interrupteur.jsx';
import { ChoixPilules, Ligne, ui } from '../../compte/sections/reglagesUi.jsx';
import { CLES_MAILS, MAILS_DEFAUT, VARIABLES_MAIL } from './documents.js';
import { Champ, sf } from './ui.jsx';
import CatalogueReglages from '../devis/CatalogueReglages.jsx';
import './facturation.css';

// ─────────────────────────────────────────────────────────────────────────────
// Section « Groupes : devis et factures » de la page des réglages, en cinq
// parties.
//   Coordonnées et paiement (facturation_reglages) : raison sociale, adresse
//   structurée de la QR-facture, IBAN, TVA, délais, acompte, textes imprimés.
//   Écrits par le consultant et le patron seuls (RLS) ; les autres les lisent.
//   Rien ne part avant « Enregistrer », dans la barre qui apparaît au premier
//   changement et reste en vue d'une partie à l'autre.
//   Prestations, catégories, modèles : le catalogue des devis (lot 4b), écrit
//   par qui a le droit factures_groupes (RLS des trois tables).
//   E-mails : les messages types des brouillons Gmail, propres à chaque
//   personne (user_settings), variables {{...}}, enregistrés au fil de l'eau.
// ─────────────────────────────────────────────────────────────────────────────

const ROLES_IDENTITE = ['consultant', 'patron'];
const PARTIES = [
  { id: 'identite', label: 'Coordonnées et paiement' },
  { id: 'prestations', label: 'Prestations' },
  { id: 'categories', label: 'Catégories' },
  { id: 'modeles', label: 'Modèles' },
  { id: 'messages', label: 'E-mails' },
];
const DU_CATALOGUE = new Set(['prestations', 'categories', 'modeles']);

function messageIban(valeur) {
  const iban = nettoyerIban(valeur);
  if (!iban) return '';
  if (!ibanValide(iban)) return 'Vérifiez votre IBAN. Le compte doit être domicilié en Suisse ou au Liechtenstein.';
  return estQrIban(iban) ? "Utilisez l’IBAN ordinaire du compte. Ce QR-IBAN exige une référence QR que Jouanet ne gère pas." : '';
}

export default function SectionFacturationGroupes({ user, etablissement }) {
  const etabId = etablissement?.id || null;
  const peutEcrire = ROLES_IDENTITE.includes(user?.role);
  const [partie, setPartie] = useState('identite');
  const [etat, setEtat] = useState({ status: 'loading', valeurs: null });
  const [form, setForm] = useState(null);
  const [enCours, setEnCours] = useState(false);

  useEffect(() => {
    if (!etabId) return undefined;
    let monte = true;
    lireReglagesFacturation(etabId).then((r) => {
      if (!monte) return;
      if (r.error) { setEtat({ status: 'error', valeurs: null, message: r.error }); return; }
      setEtat({ status: 'ready', valeurs: r.data });
      setForm(r.data);
    });
    return () => { monte = false; };
  }, [etabId]);

  if (!etabId) return null;
  const modifie = etat.status === 'ready' && JSON.stringify(form) !== JSON.stringify(etat.valeurs);

  async function enregistrer() {
    const refus = messageIban(form.iban);
    if (refus) { setPartie('identite'); notify(refus, 'warning'); return; }
    setEnCours(true);
    const r = await enregistrerReglagesFacturation(etabId, form);
    setEnCours(false);
    if (r.error) { notify(r.error, 'error'); return; }
    setEtat({ status: 'ready', valeurs: r.data });
    setForm(r.data);
    notify('L’identité de facturation a été enregistrée.', 'success');
  }

  return (
    <div style={{ ...ui.liste, maxWidth: 820 }} data-section-reglages="groupes_facturation">
      <SegmentedTabs tabs={PARTIES} active={partie} onChange={setPartie} titre="Devis et factures des groupes" />
      {partie === 'identite' && etat.status === 'loading' && <p className="phrase">Chargement…</p>}
      {partie === 'identite' && etat.status === 'error' && <p className="phrase" data-ton="danger" role="alert">{etat.message || "Nous n’avons pas pu récupérer les réglages."}</p>}
      {partie === 'identite' && etat.status === 'ready' && (
        <Identite form={form} peutEcrire={peutEcrire} set={(cle, v) => setForm((p) => ({ ...p, [cle]: v }))} />
      )}
      {DU_CATALOGUE.has(partie) && <CatalogueReglages etablissement={etablissement} partie={partie} />}
      {partie === 'messages' && <MessagesTypes />}

      {modifie && (
        <div className="barre-bas" data-facturation-enregistrer="">
          <span role="status">Changements pas encore enregistrés</span>
          <Btn onClick={() => setForm(etat.valeurs)} disabled={enCours}>Annuler</Btn>
          <Btn variant="primary" onClick={enregistrer} disabled={enCours}>Enregistrer</Btn>
        </div>
      )}
    </div>
  );
}

function Identite({ form, set, peutEcrire }) {
  const refusIban = messageIban(form.iban);
  const texte = (cle, props) => (
    <input style={st.champ} value={form[cle] ?? ''} disabled={!peutEcrire} onChange={(e) => set(cle, e.target.value)} {...props} />
  );
  const nombre = (cle, libelle, unite, entier = true) => (
    <span className="fac-nombre">
      <input
        style={sf.nombre} inputMode={entier ? 'numeric' : 'decimal'} aria-label={libelle} value={form[cle] ?? ''} disabled={!peutEcrire}
        onChange={(e) => set(cle, entier ? e.target.value.replace(/\D/g, '') : e.target.value)}
      />
      <span>{unite}</span>
    </span>
  );
  const large = (n) => ({ gridColumn: `span ${n}` });
  return (
    <>
      {!peutEcrire && <p className="phrase">Le consultant et le patron sont les seuls à pouvoir modifier ce réglage.</p>}
      <section className="groupe">
        <div className="groupe-tete"><h2 className="groupe-titre">Émetteur des devis et factures</h2></div>
        <div className="fac-adresse">
          <Champ label="Raison sociale ou nom de l'établissement">{texte('raisonSociale')}</Champ>
          <Champ label="Rue" style={large(4)}>{texte('rue')}</Champ>
          <Champ label="Numéro" style={large(2)}>{texte('numero')}</Champ>
          <Champ label="NPA" style={large(2)}>{texte('npa', { inputMode: 'numeric' })}</Champ>
          <Champ label="Localité" style={large(4)}>{texte('localite')}</Champ>
          <Champ label="Pays" style={large(2)}>
            {texte('pays', { maxLength: 2, placeholder: 'CH', title: 'Code à deux lettres', onChange: (e) => set('pays', e.target.value.toUpperCase()) })}
          </Champ>
          <Champ label="Téléphone" style={large(4)}>{texte('telephone', { type: 'tel' })}</Champ>
          <Champ label="E-mail">{texte('email', { type: 'email' })}</Champ>
        </div>
      </section>

      <section className="groupe">
        <div className="groupe-tete"><h2 className="groupe-titre">Paiement et TVA</h2></div>
        <Ligne colonne titre="IBAN du compte qui reçoit les paiements" aide="Vous retrouverez cette information sur la QR-facture.">
          <input
            style={{ ...st.champ, maxWidth: 360, borderColor: refusIban ? 'var(--danger-bd)' : 'var(--champ-bord)' }} data-no-translate=""
            aria-label="IBAN du compte qui reçoit les paiements" aria-invalid={Boolean(refusIban)}
            value={form.iban ?? ''} disabled={!peutEcrire} onChange={(e) => set('iban', e.target.value)}
            onBlur={(e) => { if (ibanValide(nettoyerIban(e.target.value))) set('iban', formaterIban(e.target.value)); }}
          />
          {refusIban && <p className="phrase" data-ton="danger" role="alert">{refusIban}</p>}
        </Ligne>
        <Ligne titre="Délai de paiement">{nombre('delaiPaiementJours', 'Délai de paiement, en jours', 'jours')}</Ligne>
        <Ligne titre="Validité d'un devis">{nombre('validiteDevisJours', "Validité d’un devis, en jours", 'jours')}</Ligne>
        <Ligne titre="Acompte proposé" aide="Vous retrouverez cet élément sur chaque nouveau devis et pourrez le modifier.">{nombre('acomptePct', 'Acompte proposé, en %', '%', false)}</Ligne>
        <Ligne titre="Assujetti à la TVA" aide="Vous pourrez alors consulter la TVA incluse pour chaque taux.">
          <Interrupteur checked={Boolean(form.assujettiTva)} disabled={!peutEcrire} label="Assujetti à la TVA" onChange={() => set('assujettiTva', !form.assujettiTva)} />
        </Ligne>
        {form.assujettiTva && (
          <Ligne titre="Numéro TVA">
            {texte('numeroTva', { 'data-no-translate': '', 'aria-label': 'Numéro TVA', placeholder: 'CHE-123.456.789 TVA', style: { ...st.champ, width: 220, maxWidth: '100%' } })}
          </Ligne>
        )}
      </section>

      <section className="groupe" style={{ display: 'grid', gap: 18 }}>
        <h2 className="groupe-titre">Textes imprimés</h2>
        <Champ label="Conditions générales, reprises sur chaque devis">
          <textarea
            style={sf.zone} rows={4} value={form.conditions ?? ''} disabled={!peutEcrire} onChange={(e) => set('conditions', e.target.value)}
            placeholder="Exemple · 30 % à la confirmation. Effectif final 7 jours avant. Annulation gratuite jusqu’à 30 jours avant."
          />
        </Champ>
        <Champ label="Mention au bas des factures">
          <textarea style={sf.zone} rows={2} value={form.mentionFacture ?? ''} disabled={!peutEcrire} onChange={(e) => set('mentionFacture', e.target.value)} />
        </Champ>
      </section>
    </>
  );
}

const MESSAGES = [
  { id: 'devis', label: "Envoi d'un devis" },
  { id: 'facture', label: "Envoi d'une facture" },
  { id: 'relance', label: "Relance d'une facture" },
];

// Messages types des brouillons Gmail, enregistrés à chaque changement
// (comme le message type des factures du consultant). Un seul à l'écran.
function MessagesTypes() {
  const db = dbService.getDb();
  const lire = (type) => {
    const v = db?.getUserSettingSync?.(CLES_MAILS[type], null);
    return { ...MAILS_DEFAUT[type], ...(v && typeof v === 'object' ? v : {}) };
  };
  const [mails, setMails] = useState(() => ({ devis: lire('devis'), facture: lire('facture'), relance: lire('relance') }));
  const [type, setType] = useState('devis');
  const [confirmer, setConfirmer] = useState(false);
  const sujet = useRef(null);
  const corps = useRef(null);
  const dernier = useRef('corps');

  const regler = (champ, valeur) => {
    const suivant = { ...mails[type], [champ]: valeur };
    setMails((p) => ({ ...p, [type]: suivant }));
    Promise.resolve(db?.setUserSetting?.(CLES_MAILS[type], suivant)).catch((err) => {
      console.warn('[Groupes] message type', err);
      notify("Nous n’avons pas pu enregistrer le message type.", 'error');
    });
  };
  const remettre = () => {
    setConfirmer(false);
    setMails((p) => ({ ...p, [type]: { ...MAILS_DEFAUT[type] } }));
    Promise.resolve(db?.setUserSetting?.(CLES_MAILS[type], null)).catch(() => {});
  };
  // Le mot se pose au curseur du dernier champ touché, objet ou message.
  const inserer = (variable) => {
    const champ = dernier.current;
    const el = champ === 'sujet' ? sujet.current : corps.current;
    const texte = mails[type][champ];
    const de = el?.selectionStart ?? texte.length;
    const a = el?.selectionEnd ?? de;
    const mot = `{{${variable}}}`;
    regler(champ, texte.slice(0, de) + mot + texte.slice(a));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange?.(de + mot.length, de + mot.length); });
  };
  const origine = mails[type].sujet === MAILS_DEFAUT[type].sujet && mails[type].corps === MAILS_DEFAUT[type].corps;

  return (
    <div style={{ display: 'grid', gap: 16, paddingTop: 14 }}>
      <ChoixPilules label="Message" valeur={type} options={MESSAGES} onChange={(id) => { setType(id); setConfirmer(false); dernier.current = 'corps'; }} />
      <Champ label="Objet">
        <input ref={sujet} style={sf.champ} value={mails[type].sujet} onFocus={() => { dernier.current = 'sujet'; }} onChange={(e) => regler('sujet', e.target.value)} />
      </Champ>
      <Champ label="Message">
        <textarea
          ref={corps} style={{ ...sf.zone, minHeight: 280 }} rows={13} value={mails[type].corps}
          onFocus={() => { dernier.current = 'corps'; }} onChange={(e) => regler('corps', e.target.value)}
        />
      </Champ>
      <div>
        <p className="phrase" style={{ paddingTop: 0 }}>Mots remplis automatiquement à l’envoi. Touchez-en un pour l’ajouter au texte.</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 6px', marginLeft: -8 }} data-no-translate="">
          {VARIABLES_MAIL.map((v) => <Btn key={v} style={{ marginInline: 0 }} onClick={() => inserer(v)}>{`{{${v}}}`}</Btn>)}
        </div>
      </div>
      <div className="regl-gestes">
        {confirmer ? (
          <>
            <p className="phrase" data-ton="warning" role="alert">Votre texte sera remplacé par le texte d’origine.</p>
            <Btn onClick={() => setConfirmer(false)}>Garder mon texte</Btn>
            <Btn variant="danger" onClick={remettre}>Remplacer</Btn>
          </>
        ) : (
          <>
            <p className="phrase">Jouanet enregistre chacune de vos modifications au fur et à mesure.</p>
            {!origine && <Btn onClick={() => setConfirmer(true)}>Reprendre le texte d&apos;origine</Btn>}
          </>
        )}
      </div>
    </div>
  );
}
