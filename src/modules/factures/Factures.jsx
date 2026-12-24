import React from 'react';
import { getDemoData } from '../../data/demoData.js';
import { alertLegacy, confirmLegacy, getBrowserWindow, notifyLegacy } from '../../legacy/legacyApi.js';
import { readText, removeStorageKeys } from '../../utils/storage.js';
import { pdfUtils } from '../../services/pdf.js';
import { dbService } from '../../services/dbService.js';
import { ouvrirCompte } from '../../services/navigationService.js';
import { envoyerDocument, lireEtatEnvoi } from '../../services/envoiDocumentsService.js';
import { signalerReglage, useReglageModifie } from '../../services/reglagesSignal.js';
import { DEFAULT_EMAIL_SUBJECT, DEFAULT_FACTURE_TEXTS, SIGNAL_NOTIFICATION, choisirClientTextes, factureTextsKey, lireReglagesEmail, mergeFactureTexts, delaiPaiement, derniereFactureKey, lireDerniereFacture } from './reglagesFactures.js';
import { BRAND, WEB_TYPE } from '../../design/brandTokens.js';
import { Btn, Etat, GroupeListe, Rangee, encadreStyle, encadreTitreStyle } from '../../components/ui/index.jsx';
import { fen, st } from '../../components/ui/Fenetres.jsx';
import Interrupteur from '../roles/Interrupteur.jsx';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { usePageActive } from '../../components/parcours/pageActive.js';
import './factures.css';
import {
  construireQrFacture, formaterIban, formaterReference, matriceQr,
  montantLisible, parserAdresse, payloadSpc, validerQrFacture,
} from '../../services/qrFacture.js';

// ═══════════════════════════════════════════════════════════════
// MODULE FACTURES - Génération + envoi auto vers Documents
// ═══════════════════════════════════════════════════════════════
//
// Depuis le 12.11.2026, les réglages vivent dans la page des réglages
// (SectionsFactures.jsx) : les textes du document, client par client, et
// l'e-mail d'envoi (objet, copie, message type). Les boutons de cet écran
// ouvrent leur section ; le retour ramène à la facture restée ouverte. Les
// constantes et les lectures partagées sont dans reglagesFactures.js.

const renderEmailTemplate = (tpl, vars) => {
  let out = tpl || '';
  Object.entries(vars).forEach(([k, v]) => {
    out = out.replace(new RegExp(`\\{\\{\\s*${k}\\s*\\}\\}`, 'g'), v ?? '');
  });
  // Une variable vide (référence absente, par ex.) laisse souvent une ligne
  // orpheline du type "Référence :" ; on compacte les blancs qui en résultent.
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
};

// Un champ multiligne (la prestation est un textarea) ne doit pas casser la
// mise en forme du mail : on l'aplatit en une seule ligne.
const flattenValue = (v) => String(v ?? '').replace(/\s*\n\s*/g, ' ').trim();

const isCustomFactureTexts = (texts) =>
  Object.keys(DEFAULT_FACTURE_TEXTS).some(k => (texts?.[k] ?? '') !== DEFAULT_FACTURE_TEXTS[k]);

// Le bloc paiement est saisi en texte libre, une ligne par entrée au format
// « Libellé : valeur ». On le rend en tableau deux colonnes pour conserver la
// mise en page d'origine ; une ligne sans « : » occupe toute la largeur.
const splitLabelledLines = (text) => String(text || '')
  .split('\n')
  .map(l => l.trim())
  .filter(Boolean)
  .map(line => {
    const i = line.indexOf(':');
    if (i === -1) return { label: '', value: line };
    return { label: line.slice(0, i).trim(), value: line.slice(i + 1).trim() };
  });

// « Erde, le 15 Août 2026 ». Sans ville renseignée on garde juste la date.
const buildFaitALe = (ville, dateStr) => {
  const d = formatDateFr(dateStr);
  return ville ? `${ville}, le ${d}` : `le ${d}`;
};

// ─── Ouverture d'un brouillon Gmail prérempli ───
// view=cm : fenêtre de rédaction. fs=1&tf=1 : plein écran, pas la petite popup
// d'angle. Pas de /u/0/ : Gmail utilise le compte déjà connecté dans le navigateur.
const buildGmailUrl = ({ to, cc, subject, body }) => {
  const params = new URLSearchParams();
  if (to) params.set('to', to);
  if (cc) params.set('cc', cc);
  if (subject) params.set('su', subject);
  if (body) params.set('body', body);
  return `https://mail.google.com/mail/?view=cm&fs=1&tf=1&${params.toString()}`;
};

const buildMailtoUrl = ({ to, cc, subject, body }) => {
  const q = [];
  if (cc) q.push(`cc=${encodeURIComponent(cc)}`);
  if (subject) q.push(`subject=${encodeURIComponent(subject)}`);
  if (body) q.push(`body=${encodeURIComponent(body)}`);
  return `mailto:${encodeURIComponent(to || '')}${q.length ? `?${q.join('&')}` : ''}`;
};

// Téléchargement local d'un Blob déjà en mémoire (le PDF qui vient d'être uploadé) :
// évite un aller-retour par le module Documents pour joindre la facture au mail.
const downloadBlob = (win, blob, fileName) => {
  const doc = win?.document;
  if (!doc || !win.URL?.createObjectURL) return false;
  const url = win.URL.createObjectURL(blob);
  const a = doc.createElement('a');
  a.href = url;
  a.download = fileName;
  doc.body.appendChild(a);
  a.click();
  doc.body.removeChild(a);
  setTimeout(() => { try { win.URL.revokeObjectURL(url); } catch (e) {} }, 4000);
  return true;
};

const Factures = ({ user, etablissement }) => {
  const etabId = etablissement?.id || 'etab-1';
  const browserWindow = getBrowserWindow();
  const legacySB = dbService.getBridge();
  const demoData = getDemoData();
  const todayStr = new Date().toISOString().slice(0, 10);

  const isConsultant = user.role === 'consultant';
  const [form, setForm] = React.useState({
    numero: isConsultant ? generateFactureNumber() : '', // Placeholder synchrone non persistant
    dateFacturation: todayStr,
    dateEcheance: addDaysToDate(todayStr, 11),
    destinataire: '',
    prestation: DEFAULT_FACTURE_TEXTS.prestationDefaut,
    referenceContratDevis: '',
    montant: '',
    devise: 'CHF',
    htOuTtc: 'HT',
    faitALe: buildFaitALe(DEFAULT_FACTURE_TEXTS.ville, todayStr),
  });

  // Pour éviter qu'au mount on incrémente le compteur DB plusieurs fois en cas de StrictMode/remount,
  // on track si on l'a déjà fait pour cette session.
  const numeroLoadedRef = React.useRef(false);

  // ─── Charger le vrai numéro de facture depuis la DB (compteur centralisé multi-device) ───
  // Au mount, on remplace le numéro placeholder par celui qui vient de getNextFactureNumber.
  // Cette fonction est atomique côté Supabase : pas de risque de doublon entre 2 onglets/devices.
  React.useEffect(() => {
    if (!isConsultant) return;
    if (numeroLoadedRef.current) return; // n'incrémente qu'une seule fois par session/établissement
    if (!legacySB || !legacySB.db.getNextFactureNumber) return;
    numeroLoadedRef.current = true;
    (async () => {
      try {
        const numero = await legacySB.db.getNextFactureNumber(etabId, todayStr);
        setForm(prev => ({ ...prev, numero }));
      } catch (err) {
        console.warn('[Factures] getNextFactureNumber failed', err);
        // On garde le placeholder synchrone déjà en place
      }
    })();
  }, [etabId]);

  // Liste de tous les établissements pour permettre la sélection rapide du destinataire
  const [etabsAll, setEtabsAll] = React.useState([]);
  const [selectedEtabId, setSelectedEtabId] = React.useState(etabId);

  React.useEffect(() => {
    if (!isConsultant) return;
    if (!legacySB) {
      setEtabsAll(demoData.etablissements || []);
      return;
    }
    let mounted = true;
    (async () => {
      try {
        const rows = await legacySB.db.listEtablissements();
        if (!mounted) return;
        setEtabsAll((rows || []).map(r => ({
          id: r.id, nom: r.nom, type: r.type, adresse: r.adresse, tel: r.tel,
          email: r.email, couleur: r.couleur,
        })));
      } catch (err) { console.error('[Factures etabs]', err); }
    })();
    return () => { mounted = false; };
  }, []);

  // ─── Textes du document, propres à l'établissement facturé ───
  // Lecture synchrone quand le cache user_settings est hydraté (cas normal après
  // login) ; sinon repli sur la lecture async qui interroge la DB.
  const readFactureTextsSync = (id) => mergeFactureTexts(legacySB?.db?.getUserSettingSync?.(factureTextsKey(id)));
  const [factureTexts, setFactureTexts] = React.useState(() => readFactureTextsSync(etabId));

  React.useEffect(() => {
    if (!isConsultant || !selectedEtabId) return undefined;
    // Changement de client = on repart de sa prestation type ; le champ reste
    // librement modifiable pour la facture en cours.
    const apply = (texts) => {
      setFactureTexts(texts);
      // Lot 6b : l'échéance suit le délai de paiement du client.
      setForm(prev => ({ ...prev, prestation: texts.prestationDefaut, dateEcheance: addDaysToDate(prev.dateFacturation, delaiPaiement(texts)) }));
    };
    if (legacySB?.db?.isUserSettingsCacheReady?.()) {
      apply(readFactureTextsSync(selectedEtabId));
      return undefined;
    }
    let mounted = true;
    (async () => {
      try {
        const raw = await legacySB?.db?.getUserSetting?.(factureTextsKey(selectedEtabId));
        if (mounted) apply(mergeFactureTexts(raw));
      } catch (err) {
        console.warn('[Factures] lecture des textes de facture', err);
        if (mounted) apply({ ...DEFAULT_FACTURE_TEXTS });
      }
    })();
    return () => { mounted = false; };
  }, [selectedEtabId]);

  // Les textes se règlent dans la page des réglages (section
  // 'factures_textes'), ouverte sur le client de la facture en cours. Le geste
  // retour ramène à cette facture, restée ouverte.
  const openTextsEditor = () => {
    choisirClientTextes(selectedEtabId || etabId);
    ouvrirCompte('factures_textes', { parDessus: true });
  };

  // À l'enregistrement dans la section et au retour, la facture relit les
  // textes de son client. Même règle qu'avant : la prestation en cours suit le
  // nouveau texte type seulement si elle n'a pas été retouchée pour cette
  // facture-là. Rien ne bouge si rien n'a été enregistré.
  useReglageModifie('factures_textes', () => {
    if (!isConsultant || !selectedEtabId || !legacySB?.db?.isUserSettingsCacheReady?.()) return;
    const clean = readFactureTextsSync(selectedEtabId);
    if (JSON.stringify(clean) === JSON.stringify(factureTexts)) return;
    const previousDefault = factureTexts.prestationDefaut;
    setFactureTexts(clean);
    setForm(prev => (prev.prestation === previousDefault
      ? { ...prev, prestation: clean.prestationDefaut }
      : prev));
  });

  // Bloc destinataire dérivé de la fiche établissement, utilisé tant qu'aucun
  // bloc client n'est enregistré. Personne de contact, raison sociale ou
  // adresse de facturation se saisissent dans les textes du document.
  const buildDestinataireFromEtab = (etab) => {
    if (!etab) return '';
    const lines = [];
    if (etab.nom) lines.push(etab.nom);
    if (etab.adresse) lines.push(etab.adresse);
    return lines.join('\n');
  };

  // Quand on change l'établissement sélectionné, pré-remplir le destinataire :
  // le bloc client enregistré pour ce client prime, sinon on le reconstruit
  // depuis sa fiche.
  React.useEffect(() => {
    const sel = etabsAll.find(e => e.id === selectedEtabId);
    if (!sel && !factureTexts.client) return;
    setForm(prev => ({ ...prev, destinataire: factureTexts.client || buildDestinataireFromEtab(sel) }));
  }, [selectedEtabId, etabsAll, factureTexts.client]);

  const [savedToDocs, setSavedToDocs] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [recentFactures, setRecentFactures] = React.useState([]);
  // ─── Email automatique ───
  // Settings stockés en DB (user_settings) avec cache mémoire hydraté au login.
  // → Lecture synchrone via getUserSettingSync : pas de loader, pas de useEffect async.
  // → Écriture : setUserSetting met à jour le cache + DB en arrière-plan.
  // → Migration douce : si rien en cache et qu'il y a une valeur localStorage legacy,
  //    on la pousse en DB une seule fois puis on nettoie le localStorage.
  const [showEmailModal, setShowEmailModal] = React.useState(false);
  const [emailDraft, setEmailDraft] = React.useState(null); // { to, cc, subject, body, fileName, blob, etabNom }
  // Le PDF ne peut pas être joint par URL : on trace si l'utilisateur l'a déjà
  // téléchargé pour afficher l'étape suivante plutôt qu'un simple avertissement.
  const [attachmentSaved, setAttachmentSaved] = React.useState(false);
  // Envoi direct par Brevo (Edge Function envoi-documents) : null tant que
  // l'état n'est pas lu, { configure } ensuite. Sans clé Brevo côté serveur,
  // le brouillon Gmail reste l'action principale.
  const [envoiBrevo, setEnvoiBrevo] = React.useState(null);
  const [envoiEnCours, setEnvoiEnCours] = React.useState(false);
  React.useEffect(() => {
    if (!isConsultant) return undefined;
    let actif = true;
    lireEtatEnvoi().then((etat) => { if (actif) setEnvoiBrevo(etat); });
    return () => { actif = false; };
  }, [isConsultant]);

  // Lecture initiale synchrone depuis le cache (déjà hydraté par App au login),
  // avec le repli localStorage d'avant la migration : lireReglagesEmail, la
  // même lecture que la section des réglages.
  const [emailEnabled, setEmailEnabled] = React.useState(() => lireReglagesEmail(legacySB?.db).enabled);
  const [emailTemplate, setEmailTemplate] = React.useState(() => lireReglagesEmail(legacySB?.db).template);
  // Objet du mail : template au même titre que le corps (mêmes variables).
  const [emailSubjectTpl, setEmailSubjectTpl] = React.useState(() => lireReglagesEmail(legacySB?.db).subject);
  // Copie systématique (comptable, archive perso...) préremplie dans chaque brouillon.
  const [emailCcDefault, setEmailCcDefault] = React.useState(() => lireReglagesEmail(legacySB?.db).cc);

  // Migration douce : si on a lu depuis localStorage (legacy), pousser en DB une seule fois
  React.useEffect(() => {
    if (!isConsultant) return;
    if (!legacySB?.db?.setUserSetting) return;
    // Si la valeur est dans le cache, rien à migrer
    const cachedEnabled = legacySB.db.getUserSettingSync?.('email_facture_enabled');
    const cachedTemplate = legacySB.db.getUserSettingSync?.('email_facture_template');
    (async () => {
      try {
        if (cachedEnabled == null) {
          const local = (() => { try { return readText('sc_email_facture_enabled', null); } catch { return null; } })();
          if (local != null) {
            await legacySB.db.setUserSetting('email_facture_enabled', local !== 'false');
            try { removeStorageKeys(['sc_email_facture_enabled']); } catch(e) {}
          }
        }
        if (cachedTemplate == null) {
          const local = (() => { try { return readText('sc_email_facture_template', null); } catch { return null; } })();
          if (local) {
            await legacySB.db.setUserSetting('email_facture_template', local);
            try { removeStorageKeys(['sc_email_facture_template']); } catch(e) {}
          }
        }
      } catch(e) { console.warn('[Factures] migration legacy localStorage failed', e); }
    })();
  }, []);

  // Sync vers DB sur changement (le cache est mis à jour côté supabase.js automatiquement)
  React.useEffect(() => {
    if (!isConsultant) return;
    if (!legacySB?.db?.setUserSetting) return;
    legacySB.db.setUserSetting('email_facture_enabled', !!emailEnabled).catch(err => {
      console.warn('[Factures] save email_facture_enabled failed', err);
    });
    // La case reste dans ce formulaire : la section des réglages, si elle est
    // restée montée derrière, relit la même valeur.
    signalerReglage(SIGNAL_NOTIFICATION);
  }, [emailEnabled]);
  React.useEffect(() => {
    if (!isConsultant) return;
    if (!legacySB?.db?.setUserSetting) return;
    legacySB.db.setUserSetting('email_facture_template', String(emailTemplate || '')).catch(err => {
      console.warn('[Factures] save email_facture_template failed', err);
    });
  }, [emailTemplate]);
  React.useEffect(() => {
    if (!isConsultant) return;
    if (!legacySB?.db?.setUserSetting) return;
    legacySB.db.setUserSetting('email_facture_subject', String(emailSubjectTpl || '')).catch(err => {
      console.warn('[Factures] save email_facture_subject failed', err);
    });
  }, [emailSubjectTpl]);
  React.useEffect(() => {
    if (!isConsultant) return;
    if (!legacySB?.db?.setUserSetting) return;
    legacySB.db.setUserSetting('email_facture_cc', String(emailCcDefault || '')).catch(err => {
      console.warn('[Factures] save email_facture_cc failed', err);
    });
  }, [emailCcDefault]);

  // L'objet, la copie et le message type se règlent dans la page des réglages
  // (section 'factures_email'), avec l'activation ; la case de ce formulaire
  // reste, c'est le même réglage. Au retour, la facture relit les quatre
  // valeurs : le prochain brouillon part du message type à jour.
  const openTemplateEditor = () => ouvrirCompte('factures_email', { parDessus: true });
  useReglageModifie('factures_email', () => {
    if (!isConsultant || !legacySB?.db?.isUserSettingsCacheReady?.()) return;
    const reglages = lireReglagesEmail(legacySB.db);
    setEmailEnabled(reglages.enabled);
    setEmailTemplate(reglages.template);
    setEmailSubjectTpl(reglages.subject);
    setEmailCcDefault(reglages.cc);
  });

  // Fermeture de la modale avec la touche Échap (UX standard)
  const pageActive = usePageActive();
  React.useEffect(() => {
    if (!pageActive || !showEmailModal) return;
    const onKey = (e) => {
      if (e.key === 'Escape') setShowEmailModal(false);
    };
    browserWindow?.addEventListener('keydown', onKey);
    return () => browserWindow?.removeEventListener('keydown', onKey);
  }, [showEmailModal, pageActive]);

  // Charger les factures récentes (depuis le dossier Factures dans Documents)
  React.useEffect(() => {
    if (!isConsultant) return;
    if (!legacySB) return;
    let mounted = true;
    (async () => {
      try {
        const docs = await legacySB.db.listDocuments(etabId);
        const factureFolder = docs.find(d => d.type === 'folder' && d.nom === 'Factures' && !d.parentId);
        if (!factureFolder) return;
        // Récupérer toutes les factures (descendants type 'file')
        const collectFiles = (parentId) => {
          const direct = docs.filter(d => d.parentId === parentId);
          let files = direct.filter(d => d.type === 'file');
          for (const folder of direct.filter(d => d.type === 'folder')) {
            files = files.concat(collectFiles(folder.id));
          }
          return files;
        };
        const allFactures = collectFiles(factureFolder.id).sort((a, b) =>
          new Date(b.createdAt) - new Date(a.createdAt)
        );
        if (mounted) setRecentFactures(allFactures.slice(0, 5));
      } catch (err) { console.error('[Factures recents]', err); }
    })();
  }, [etabId]);

  const updateForm = (key, value) => setForm(prev => ({ ...prev, [key]: value }));

  // Recalculer le "Fait à Erde le..." quand la date de facturation ou la ville
  // d'émission enregistrée pour ce client change
  React.useEffect(() => {
    setForm(prev => ({ ...prev, faitALe: buildFaitALe(factureTexts.ville, prev.dateFacturation) }));
  }, [form.dateFacturation, factureTexts.ville]);

  // ═══ QR-facture suisse ═══
  // Reconstruite à chaque frappe : le QR montré dans l'aperçu est exactement
  // celui qui part dans le PDF, pas une approximation qui divergerait un jour.
  // Le débiteur est analysé depuis le bloc client saisi en texte libre ; quand
  // l'analyse échoue, la norme prévoit un champ « Payable par » vide à remplir
  // à la main, ce qui vaut mieux qu'une adresse devinée.
  const debiteurQr = React.useMemo(() => parserAdresse(form.destinataire), [form.destinataire]);

  const donneesQr = React.useMemo(() => {
    if (!factureTexts.qrActive) return null;
    const prestation = flattenValue(form.prestation).slice(0, 100);
    return construireQrFacture({
      iban: factureTexts.qrIban,
      creancier: {
        nom: factureTexts.qrCreancierNom,
        rue: factureTexts.qrCreancierRue,
        numero: factureTexts.qrCreancierNumero,
        npa: factureTexts.qrCreancierNpa,
        localite: factureTexts.qrCreancierLocalite,
        pays: factureTexts.qrCreancierPays,
      },
      debiteur: debiteurQr,
      montant: parseFloat(form.montant),
      devise: form.devise,
      numeroFacture: form.numero,
      message: prestation ? `Facture ${form.numero} - ${prestation}` : `Facture ${form.numero}`,
    });
  }, [factureTexts, debiteurQr, form.montant, form.devise, form.numero, form.prestation]);

  const erreursQr = React.useMemo(() => (donneesQr ? validerQrFacture(donneesQr) : []), [donneesQr]);
  const qrPret = !!donneesQr && erreursQr.length === 0;

  // ═══ Brouillon de notification client ═══
  // Objet et corps viennent des templates persistés ; les variables sont
  // résolues sur la facture qui vient d'être envoyée.
  const buildEmailDraft = (fileName, blob, documentId = null) => {
    const targetEtab = etabsAll.find(e => e.id === selectedEtabId) || etablissement;
    const vars = {
      numero: form.numero,
      date: formatDateFr(form.dateFacturation),
      echeance: formatDateFr(form.dateEcheance),
      montant: form.montant ? `${form.montant} ${form.devise} ${form.htOuTtc}` : '',
      etablissement: targetEtab?.nom || '',
      prestation: flattenValue(form.prestation),
      reference: flattenValue(form.referenceContratDevis),
    };
    return {
      to: targetEtab?.email || '',
      cc: emailCcDefault || '',
      subject: renderEmailTemplate(emailSubjectTpl || DEFAULT_EMAIL_SUBJECT, vars),
      body: renderEmailTemplate(emailTemplate, vars),
      fileName,
      blob: blob || null,
      documentId,
      etabNom: targetEtab?.nom || '',
    };
  };

  // Lot 6b : la dernière facture émise pour le client choisi, reprise en un
  // toucher (user_settings, clé facture_derniere:<client>).
  const derniere = lireDerniereFacture(legacySB?.db?.getUserSettingSync?.(derniereFactureKey(selectedEtabId || etabId)));
  const retenirDerniereFacture = () => {
    const valeur = {
      numero: form.numero, date: form.dateFacturation, prestation: form.prestation, montant: String(form.montant),
      devise: form.devise, htOuTtc: form.htOuTtc, referenceContratDevis: form.referenceContratDevis,
    };
    legacySB?.db?.setUserSetting?.(derniereFactureKey(selectedEtabId || etabId), valeur)
      ?.catch?.((err) => console.warn('[Factures] dernière facture', err));
  };
  const reprendreDerniere = () => {
    if (!derniere) return;
    setForm(prev => ({
      ...prev, prestation: derniere.prestation || prev.prestation, montant: derniere.montant, devise: derniere.devise,
      htOuTtc: derniere.htOuTtc, referenceContratDevis: derniere.referenceContratDevis,
    }));
  };

  // ═══ Envoi direct par Brevo ═══
  // La fonction relit le PDF dans Documents par son identifiant : rien d'autre
  // que le texte du message ne part du navigateur. La fenêtre reste fermable
  // pendant l'envoi.
  const envoyerParBrevo = async () => {
    if (!emailDraft?.documentId || envoiEnCours) return;
    if (!String(emailDraft.to || '').trim()) {
      notifyLegacy('Indiquez le destinataire avant d’envoyer.', 'warning');
      return;
    }
    setEnvoiEnCours(true);
    const { error } = await envoyerDocument({
      documentId: emailDraft.documentId,
      a: emailDraft.to,
      cc: emailDraft.cc,
      objet: emailDraft.subject,
      message: emailDraft.body,
    });
    setEnvoiEnCours(false);
    if (error) {
      notifyLegacy(error, 'error');
      return;
    }
    notifyLegacy(`Facture envoyée à ${emailDraft.to}.`, 'success');
    setShowEmailModal(false);
  };
  const envoiDirect = Boolean(envoiBrevo?.configure && emailDraft?.documentId);

  // ═══ Génération du PDF ═══
  const generatePDF = async (sendToDocs) => {
    if (!form.montant || isNaN(parseFloat(form.montant))) {
      alertLegacy('Saisissez le montant en chiffres.');
      return;
    }

    // Une QR-facture mal formée ne se voit qu'au moment où le client essaie de
    // payer. On l'annonce donc avant d'émettre, et on laisse sortir la facture
    // sans QR : bloquer une facturation pour un NPA manquant serait pire.
    if (donneesQr && !qrPret) {
      const suite = confirmLegacy(
        `Création de la QR-facture impossible.\n\n- ${erreursQr.join('\n- ')}\n\nÉmettre la facture sans récépissé de paiement ?`
      );
      if (!suite) return;
    }
    const qrFacture = qrPret ? donneesQr : null;

    setBusy(true);
    try {
      const fileName = `${form.dateFacturation}_${form.numero}_${(etablissement?.nom || 'client').replace(/\s+/g, '')}_${form.montant}${form.devise}.pdf`;

      if (sendToDocs) {
        // Mode "Envoyer au module Documents"
        // On récupère le Blob généré pour le proposer en pièce jointe sans
        // repasser par un téléchargement depuis Documents.
        const { blob, doc } = await sendFactureToDocuments(fileName, qrFacture);
        retenirDerniereFacture();
        setSavedToDocs(true);
        setTimeout(() => setSavedToDocs(false), 4000);

        // ─── Préparer le brouillon email si activé ───
        if (emailEnabled) {
          setEmailDraft(buildEmailDraft(fileName, blob, doc?.id || null));
          setAttachmentSaved(false);
          setShowEmailModal(true);
        }
      } else {
        // Mode "Télécharger directement"
        if (!pdfUtils?.exportElementToPdf) throw new Error('L’export PDF n’est pas disponible pour le moment.');
        await pdfUtils.exportElementToPdf('facture-print', fileName, {
          etablissement,
          title: `Facture ${form.numero}`,
          orientation: 'portrait',
          noBrandHeader: true,
          noHeader: true,
          fitOnePage: true,
          qrFacture,
        });
      }
    } catch (err) {
      console.error('[Factures]', err);
      notifyLegacy(`Nous n’avons pas pu créer votre facture. ${err.message}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  // ═══ Envoyer dans Documents ═══
  // On utilise l'établissement sélectionné (le destinataire de la facture), pas
  // forcément l'établissement actif dans le bandeau supérieur.
  const sendFactureToDocuments = async (fileName, qrFacture = null) => {
    if (!legacySB) throw new Error('Supabase non configuré');
    const targetEtabId = selectedEtabId || etabId;

    // 1. Générer le PDF en mémoire (Blob)
    if (!pdfUtils?.elementToBlobPDF) throw new Error('L’export PDF n’est pas disponible pour le moment.');
    const blob = await pdfUtils.elementToBlobPDF('facture-print', {
      etablissement,
      title: `Facture ${form.numero}`,
      orientation: 'portrait',
      noBrandHeader: true,
      noHeader: true,
      fitOnePage: true,
      qrFacture,
    });

    // 2. S'assurer que la hiérarchie de dossiers existe : Factures > YYYY > MM - Mois
    const date = new Date(form.dateFacturation + 'T12:00:00');
    const year = String(date.getFullYear());
    const monthNum = String(date.getMonth() + 1).padStart(2, '0');
    const monthName = date.toLocaleDateString('fr-CH', { month: 'long' });
    const monthNameCap = monthName.charAt(0).toUpperCase() + monthName.slice(1);
    const monthFolder = `${monthNum} - ${monthNameCap}`;

    // Lecture stricte : une lecture ratée rendait [], et l'on recréait alors un
    // second dossier « Factures » à la racine. Mieux vaut échouer et réessayer.
    const allDocs = await legacySB.db.listDocuments(targetEtabId, { strict: true });

    // Cherche ou crée le dossier "Factures" à la racine
    let factureFolder = allDocs.find(d => d.type === 'folder' && d.nom === 'Factures' && !d.parentId);
    if (!factureFolder) {
      factureFolder = await legacySB.db.createFolder({
        etablissementId: targetEtabId, parentId: null, nom: 'Factures', userId: user.id,
      });
    }

    // Cherche ou crée le dossier de l'année
    let yearFolder = allDocs.find(d => d.type === 'folder' && d.nom === year && d.parentId === factureFolder.id);
    if (!yearFolder) {
      yearFolder = await legacySB.db.createFolder({
        etablissementId: targetEtabId, parentId: factureFolder.id, nom: year, userId: user.id,
      });
    }

    // Cherche ou crée le dossier du mois
    let monthFolderObj = allDocs.find(d => d.type === 'folder' && d.nom === monthFolder && d.parentId === yearFolder.id);
    if (!monthFolderObj) {
      monthFolderObj = await legacySB.db.createFolder({
        etablissementId: targetEtabId, parentId: yearFolder.id, nom: monthFolder, userId: user.id,
      });
    }

    // 3. Upload du fichier dans le dossier mensuel
    const file = new File([blob], fileName, { type: 'application/pdf' });
    const doc = await legacySB.db.uploadFile({
      etablissementId: targetEtabId,
      parentId: monthFolderObj.id,
      file,
      userId: user.id,
    });

    // 4. Refresh liste récentes pour l'établissement de destination
    const docs = await legacySB.db.listDocuments(targetEtabId);
    const fact = docs.find(d => d.type === 'folder' && d.nom === 'Factures' && !d.parentId);
    if (fact) {
      const collectFiles = (parentId) => {
        const direct = docs.filter(d => d.parentId === parentId);
        let files = direct.filter(d => d.type === 'file');
        for (const folder of direct.filter(d => d.type === 'folder')) {
          files = files.concat(collectFiles(folder.id));
        }
        return files;
      };
      const allFactures = collectFiles(fact.id).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      setRecentFactures(allFactures.slice(0, 5));
    }

    return { blob, doc };
  };

  // ═══ Réinitialiser le formulaire (pour faire une nouvelle facture) ═══
  // On commence par un placeholder synchrone puis
  // on remplace par le vrai numéro DB dès qu'il revient - comme au mount.
  const newFacture = async () => {
    // Étape 1 : reset immédiat avec placeholder local non persistant (UX réactif)
    setForm({
      numero: generateFactureNumber(),
      dateFacturation: todayStr,
      dateEcheance: addDaysToDate(todayStr, delaiPaiement(factureTexts)),
      destinataire: form.destinataire,
      prestation: factureTexts.prestationDefaut,
      referenceContratDevis: '',
      montant: '',
      devise: 'CHF',
      htOuTtc: 'HT',
      faitALe: buildFaitALe(factureTexts.ville, todayStr),
    });
    setSavedToDocs(false);
    // Étape 2 : remplacer par le numéro DB (atomique multi-device)
    if (legacySB && legacySB.db.getNextFactureNumber) {
      try {
        const numero = await legacySB.db.getNextFactureNumber(etabId, todayStr);
        setForm(prev => ({ ...prev, numero }));
      } catch (err) {
        console.warn('[newFacture] getNextFactureNumber failed', err);
      }
    }
  };

  const selectedEtabNom = etabsAll.find(e => e.id === selectedEtabId)?.nom
    || (selectedEtabId === etabId ? etablissement?.nom : '')
    || 'cet établissement';
  const textsCustomized = isCustomFactureTexts(factureTexts);
  const isMobile = useIsMobile();

  if (!isConsultant) {
    return (
      <div style={{ padding: 40, textAlign: 'center' }}>
        <div style={{ fontSize: 'var(--t3)', fontWeight: 'var(--g3)', marginTop: 10 }}>Accès consultant uniquement</div>
        <div style={{ fontSize: 'var(--t2)', color: 'var(--text2)', marginTop: 6 }}>Seul le consultant a accès au module Factures.</div>
      </div>
    );
  }

  const champ = (cle, libelle, props = {}) => (
    <div>
      <label style={st.label} htmlFor={`fac-${cle}`}>{libelle}</label>
      <input id={`fac-${cle}`} type="text" style={st.champ} value={form[cle]} onChange={e => updateForm(cle, e.target.value)} {...props} />
    </div>
  );
  const gestes = (
    <>
      <Btn onClick={() => generatePDF(false)} disabled={busy}>Télécharger le PDF</Btn>
      <Btn variant="primary" onClick={() => generatePDF(true)} disabled={busy}>{busy ? 'Génération…' : 'Envoyer dans Documents'}</Btn>
    </>
  );

  return (
    <div className="factures-page">
      <div className="pile">
        <div className="pile-tete no-print">
          <Btn style={{ marginLeft: -8 }} onClick={newFacture}>Nouvelle facture</Btn>
          {!isMobile && <div className="module-actions">{gestes}</div>}
        </div>
        {savedToDocs && (
          <p role="status" style={{ ...encadreStyle('succes'), margin: '0 0 18px' }}>
            Facture enregistrée dans Documents, dossier Factures, {new Date(form.dateFacturation + 'T12:00:00').getFullYear()}, {String(new Date(form.dateFacturation + 'T12:00:00').getMonth() + 1).padStart(2, '0')} - {capitalize(new Date(form.dateFacturation + 'T12:00:00').toLocaleDateString('fr-CH', { month: 'long' }))}.
          </p>
        )}

        <div className="fac-corps">
          {/* ═══ Formulaire de saisie ═══ */}
          <div className="fac-form bandeaux">
            <section className="bandeau">
              <h2 className="groupe-titre">Facture</h2>
              <div className="fac-champs">
                {champ('numero', 'Numéro')}
                {champ('referenceContratDevis', 'Contrat ou devis', { placeholder: 'Facultatif' })}
                {champ('dateFacturation', 'Date de facturation', { type: 'date' })}
                {champ('dateEcheance', "Date d'échéance", { type: 'date' })}
              </div>
            </section>

            <section className="bandeau">
              <h2 className="groupe-titre">Client</h2>
              <div className="mots" role="group" aria-label="Établissement client" data-no-translate="">
                {etabsAll.map(et => (
                  <button key={et.id} type="button" aria-pressed={selectedEtabId === et.id} onClick={() => setSelectedEtabId(et.id)}>
                    <span aria-hidden="true" data-couleur-maison="" className="fac-point" style={{ background: et.couleur || 'var(--accent)' }} />
                    {et.nom}
                  </button>
                ))}
              </div>
              <div className="fac-champs">
                <div className="fac-large">
                  <label style={st.label} htmlFor="fac-destinataire">Nom et adresse sur la facture</label>
                  <textarea
                    id="fac-destinataire"
                    style={{ ...st.champ, resize: 'vertical', minHeight: 96, lineHeight: 1.5 }}
                    value={form.destinataire}
                    onChange={e => updateForm('destinataire', e.target.value)}
                    rows={4}
                  />
                </div>
              </div>
            </section>

            <section className="bandeau">
              <h2 className="groupe-titre">Prestation</h2>
              {derniere && !form.montant && (
                <Btn style={{ alignSelf: 'flex-start', marginLeft: -8, whiteSpace: 'normal', textAlign: 'left' }} onClick={reprendreDerniere}>
                  <span>Reprendre la dernière facture <span data-no-translate="">({derniere.numero ? `${derniere.numero}, ` : ''}{derniere.devise} {derniere.montant})</span></span>
                </Btn>
              )}
              <div className="fac-champs">
                <div className="fac-large">
                  <label style={st.label} htmlFor="fac-prestation">Description</label>
                  <textarea
                    id="fac-prestation"
                    style={{ ...st.champ, resize: 'vertical', minHeight: 72, lineHeight: 1.5 }}
                    value={form.prestation}
                    onChange={e => updateForm('prestation', e.target.value)}
                    rows={3}
                    placeholder="Mission de consulting culinaire"
                  />
                </div>
                {champ('montant', 'Montant', { type: 'number', step: '0.01', placeholder: '2900.00' })}
                <div className="fac-paire">
                  <div>
                    <label style={st.label} htmlFor="fac-devise">Devise</label>
                    <select id="fac-devise" style={st.champ} value={form.devise} onChange={e => updateForm('devise', e.target.value)}>
                      <option value="CHF">CHF</option>
                      <option value="EUR">EUR</option>
                    </select>
                  </div>
                  <div>
                    <label style={st.label} htmlFor="fac-taxe">HT ou TTC</label>
                    <select id="fac-taxe" style={st.champ} value={form.htOuTtc} onChange={e => updateForm('htOuTtc', e.target.value)}>
                      <option value="HT">HT</option>
                      <option value="TTC">TTC</option>
                    </select>
                  </div>
                </div>
                <div className="fac-large">{champ('faitALe', 'Lieu et date')}</div>
              </div>
            </section>

            <section className="bandeau">
              <h2 className="groupe-titre">Avec la facture</h2>
              <Rangee
                titre="Textes du document"
                detail={<><span>Émetteur, paiement, TVA et signature, enregistrés pour</span> <span data-no-translate="">{selectedEtabNom}</span>.{textsCustomized && <> <Etat>Personnalisés</Etat></>}</>}
                geste={<Btn onClick={openTextsEditor}>Modifier</Btn>}
              />
              <Rangee
                titre="QR-facture"
                detail={!donneesQr
                  ? "Le PDF sort sans section de paiement. Le client saisit l’IBAN à la main."
                  : 'Le récépissé et la section de paiement sont ajoutés au bas de la page.'}
                droite={!donneesQr ? <Etat>Désactivée</Etat> : <Etat ton={qrPret ? 'success' : 'warning'}>{qrPret ? 'Conforme' : 'À compléter'}</Etat>}
              />
              {donneesQr && (
                <>
                  <dl className="fac-qr">
                    <dt>Compte</dt>
                    <dd data-no-translate={donneesQr.iban ? '' : undefined}>{formaterIban(donneesQr.iban) || 'non renseigné'}</dd>
                    <dt>Référence</dt>
                    <dd data-no-translate={donneesQr.reference ? '' : undefined}>{donneesQr.reference ? formaterReference(donneesQr.reference) : 'Aucune'}</dd>
                    <dt>Payable par</dt>
                    <dd data-no-translate={debiteurQr ? '' : undefined}>{debiteurQr ? `${debiteurQr.nom}, ${debiteurQr.npa} ${debiteurQr.localite}` : 'Champ laissé vide, à remplir à la main'}</dd>
                  </dl>
                  {!debiteurQr && (
                    <p style={{ ...encadreStyle('alerte'), margin: '0 0 10px' }}>
                      Adresse du client incomplète. Écrivez-la sur trois lignes : nom, rue et numéro, NPA et localité.
                    </p>
                  )}
                  {erreursQr.length > 0 && (
                    <div style={{ ...encadreStyle('erreur'), margin: '0 0 10px' }}>
                      <span style={encadreTitreStyle('erreur')}>Le QR ne peut pas être généré.</span>
                      <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                        {erreursQr.map((e, i) => <li key={i}>{e}</li>)}
                      </ul>
                    </div>
                  )}
                </>
              )}
              <Rangee
                titre="Message au client"
                detail={!emailEnabled
                  ? "Aucun message ne vous sera proposé après l’envoi dans Documents."
                  : envoiBrevo?.configure
                    ? "Après l’envoi dans Documents, un message prérempli vous attend avec la facture jointe."
                    : "Après l’envoi dans Documents, vous retrouverez un brouillon déjà rempli dans Gmail."}
                geste={<Interrupteur checked={emailEnabled} onChange={() => setEmailEnabled(!emailEnabled)} label="Message au client" />}
              />
              <div className="fac-suite">
                <Btn onClick={openTemplateEditor}>Modifier le message type</Btn>
                {emailDraft && <Btn onClick={() => setShowEmailModal(true)} title={`Brouillon de la facture ${emailDraft.fileName}`}>Rouvrir le dernier brouillon</Btn>}
              </div>
            </section>
          </div>

          {/* ═══ Aperçu ═══ */}
          <div className="fac-apercu">
            <h2 className="groupe-titre">Aperçu</h2>
            <FactureRender form={form} etablissement={etablissement} textes={factureTexts} />

            {qrPret && (
              <div className="fac-scan">
                <QrApercu payload={payloadSpc(donneesQr)} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ ...fen.rubrique, marginBottom: 4 }}>
                    {donneesQr.montant != null ? `${donneesQr.devise} ${montantLisible(donneesQr.montant)}` : 'Montant laissé libre'}
                  </div>
                  <p className="phrase" style={{ paddingBlock: 0 }}>
                    Scannez ce code avec votre application bancaire pour vérifier la facture avant l’envoi.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {recentFactures.length > 0 && (
          <GroupeListe titre="Dernières factures envoyées">
            {recentFactures.map(f => (
              <Rangee key={f.id} brut titre={f.nom} droite={new Date(f.createdAt).toLocaleDateString('fr-CH', { day: '2-digit', month: 'short' })} />
            ))}
          </GroupeListe>
        )}
        {isMobile && <div className="barre-bas no-print">{gestes}</div>}
      </div>

      {/* Le message au client, après l'envoi dans Documents. Le voile ne ferme
          pas la fenêtre (trop fragile pour une zone de saisie) : la croix,
          ou Échap. */}
      {showEmailModal && emailDraft && (
        <div className="modal-full-overlay" style={fac.overlay}>
          <div className="modal-full" style={{ ...fen.cadre, width: 640 }} role="dialog" aria-modal="true" aria-labelledby="fac-message-titre">
            <div style={fen.entete}>
              <div style={{ minWidth: 0 }}>
                <div id="fac-message-titre" style={fen.titre}>Message au client</div>
                <div style={fen.sousTitre}><span>Facture</span> <span data-no-translate="">{form.numero}</span>{emailDraft.etabNom && <span data-no-translate="">, {emailDraft.etabNom}</span>}</div>
              </div>
              <button type="button" className="ui-fermer" aria-label="Fermer" style={fen.fermer} onClick={() => setShowEmailModal(false)}>×</button>
            </div>

            <div style={{ ...fen.corps, display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="fac-champs">
                <div>
                  <label style={st.label} htmlFor="fac-mail-a">Destinataire</label>
                  <input
                    id="fac-mail-a"
                    type="email"
                    value={emailDraft.to}
                    onChange={e => setEmailDraft({ ...emailDraft, to: e.target.value })}
                    placeholder="nom@exemple.ch"
                    style={st.champ}
                  />
                </div>
                <div>
                  <label style={st.label} htmlFor="fac-mail-cc">Copie</label>
                  <input
                    id="fac-mail-cc"
                    type="email"
                    value={emailDraft.cc || ''}
                    onChange={e => setEmailDraft({ ...emailDraft, cc: e.target.value })}
                    placeholder="Facultatif"
                    style={st.champ}
                  />
                </div>
                {!emailDraft.to && (
                  <p className="fac-large" style={{ ...encadreStyle('alerte'), margin: 0 }}>
                    Il manque l’adresse e-mail. Vous pouvez la saisir ci-dessus ou dans la fiche de l’établissement.
                  </p>
                )}
                <div className="fac-large">
                  <label style={st.label} htmlFor="fac-mail-objet">Objet</label>
                  <input
                    id="fac-mail-objet"
                    type="text"
                    value={emailDraft.subject}
                    onChange={e => setEmailDraft({ ...emailDraft, subject: e.target.value })}
                    style={st.champ}
                  />
                </div>
                <div className="fac-large">
                  <label style={st.label} htmlFor="fac-mail-texte">Message</label>
                  <textarea
                    id="fac-mail-texte"
                    value={emailDraft.body}
                    onChange={e => setEmailDraft({ ...emailDraft, body: e.target.value })}
                    rows={12}
                    style={{ ...st.champ, resize: 'vertical', lineHeight: 1.55, minHeight: 240 }}
                  />
                  <Btn style={{ justifySelf: 'start', marginLeft: -8 }} onClick={openTemplateEditor} title="Modifier le message type utilisé pour toutes les factures">Modifier le message type</Btn>
                </div>
              </div>

              {/* Envoi par Brevo : le PDF part en pièce jointe depuis Documents.
                  Sinon, Gmail ne permet pas de joindre un fichier par une
                  adresse : le PDF se récupère ici. */}
              <div style={encadreStyle(!envoiDirect && attachmentSaved ? 'succes' : 'info')}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0 16px' }}>
                  <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                    <div style={{ fontWeight: 'var(--g3)' }}>Pièce jointe</div>
                    <div data-no-translate="" style={{ overflowWrap: 'anywhere' }}>{emailDraft.fileName}</div>
                  </div>
                  {!envoiDirect && (
                    <Btn
                      disabled={!emailDraft.blob}
                      onClick={() => {
                        if (!emailDraft.blob) return;
                        const ok = downloadBlob(browserWindow, emailDraft.blob, emailDraft.fileName);
                        if (ok) {
                          setAttachmentSaved(true);
                          notifyLegacy('PDF téléchargé, glissez-le dans la fenêtre Gmail.', 'success');
                        } else {
                          notifyLegacy('Nous n’avons pas pu télécharger le fichier. Récupérez le PDF dans Documents.', 'error');
                        }
                      }}
                    >
                      {attachmentSaved ? 'Téléchargé' : 'Récupérer le PDF'}
                    </Btn>
                  )}
                </div>
                <div style={{ marginTop: 6, lineHeight: 1.5 }}>
                  {envoiDirect
                    ? <><span>La facture part jointe au message, depuis l’adresse</span> <span data-no-translate="">{envoiBrevo.expediteur || 'Brevo'}</span>.</>
                    : attachmentSaved
                      ? "PDF téléchargé. Glissez-le dans la fenêtre Gmail."
                      : 'Facture classée dans Documents. Téléchargez-la ici pour la joindre.'}
                </div>
              </div>
            </div>

            <div style={fen.pied}>
              {envoiDirect ? (
                <>
                  <Btn
                    title="Ouvrir le message en brouillon Gmail plutôt que de l’envoyer d’ici"
                    onClick={() => {
                      const win = browserWindow?.open(buildGmailUrl(emailDraft), '_blank', 'noopener,noreferrer');
                      if (!win) notifyLegacy('Gmail a été bloqué par le navigateur. Autorisez les fenêtres pop-up pour ce site.', 'warning');
                    }}
                  >
                    Brouillon Gmail
                  </Btn>
                  <Btn variant="primary" onClick={envoyerParBrevo} disabled={envoiEnCours} aria-busy={envoiEnCours}>
                    {envoiEnCours ? 'Envoi en cours…' : 'Envoyer'}
                  </Btn>
                </>
              ) : (
                <>
                  {/* Copier dans le presse-papiers (secours si Gmail n'est pas le client utilisé) */}
                  <Btn
                    title="Copier l’objet et le message"
                    onClick={() => {
                      const txt = `Objet : ${emailDraft.subject}\n\n${emailDraft.body}`;
                      const clipboard = browserWindow?.navigator?.clipboard;
                      if (clipboard?.writeText) {
                        clipboard.writeText(txt)
                          .then(() => notifyLegacy('Message copié dans le presse-papiers.', 'success'))
                          .catch(() => notifyLegacy('La copie automatique n’a pas fonctionné. Vous pouvez sélectionner le texte et le copier vous-même.', 'error'));
                      } else {
                        notifyLegacy('Presse-papiers non disponible. Sélectionnez le texte manuellement.', 'warning');
                      }
                    }}
                  >
                    Copier
                  </Btn>

                  {/* Repli pour une autre messagerie que Gmail */}
                  <Btn
                    title="Ouvrir dans la messagerie de cet ordinateur"
                    onClick={() => {
                      const url = buildMailtoUrl(emailDraft);
                      if (url.length > 2000 && !confirmLegacy('Le message est long : certaines messageries vont le couper. Voulez-vous continuer quand même ?')) return;
                      if (browserWindow) browserWindow.location.href = url;
                    }}
                  >
                    Autre messagerie
                  </Btn>

                  {/* Brouillon Gmail prérempli, dans un nouvel onglet */}
                  <Btn
                    variant="primary"
                    onClick={() => {
                      if (!emailDraft.to && !confirmLegacy('Vous n’avez pas indiqué d’adresse e-mail. Voulez-vous ouvrir Gmail et la saisir dans le brouillon ?')) return;
                      const url = buildGmailUrl(emailDraft);
                      const win = browserWindow?.open(url, '_blank', 'noopener,noreferrer');
                      if (!win) {
                        notifyLegacy('Gmail a été bloqué par le navigateur. Autorisez les fenêtres pop-up pour ce site.', 'warning');
                        return;
                      }
                      setTimeout(() => setShowEmailModal(false), 400);
                    }}
                  >
                    Ouvrir le brouillon Gmail
                  </Btn>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// Aperçu du Swiss QR Code
// ───────────────────────────────────────────────────────────────
// Même encodeur et même charge utile que le PDF : ce qui s'affiche ici est
// scannable au téléphone, et vérifier une facture avant de l'envoyer ne
// demande plus de la générer d'abord. Fond blanc en dur et non var(--surface) :
// un QR code sur fond sombre ne se lit pas, thème ou pas.
// ═══════════════════════════════════════════════════════════════
const QrApercu = ({ payload, taille = 148 }) => {
  const canvasRef = React.useRef(null);

  React.useEffect(() => {
    let annule = false;
    (async () => {
      let matrice;
      try {
        matrice = await matriceQr(payload);
      } catch (err) {
        console.warn('[Factures] aperçu QR', err);
        return;
      }
      const canvas = canvasRef.current;
      if (annule || !canvas) return;

      const ratio = getBrowserWindow()?.devicePixelRatio || 1;
      canvas.width = taille * ratio;
      canvas.height = taille * ratio;
      const ctx = canvas.getContext('2d');
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, taille, taille);

      // +0.5 px sur chaque module : à cette taille d'écran le pas tombe entre
      // deux pixels, et sans ce recouvrement le code se strie de blanc.
      const pas = taille / matrice.taille;
      ctx.fillStyle = '#000000';
      for (let ligne = 0; ligne < matrice.taille; ligne += 1) {
        for (let colonne = 0; colonne < matrice.taille; colonne += 1) {
          if (matrice.estNoir(ligne, colonne)) {
            ctx.fillRect(colonne * pas, ligne * pas, pas + 0.5, pas + 0.5);
          }
        }
      }

      // Croix suisse : 7 mm sur les 46 mm du code, mêmes proportions que le PDF.
      const croix = (taille * 7) / 46;
      const centre = taille / 2;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(centre - croix / 2, centre - croix / 2, croix, croix);
      ctx.fillStyle = '#000000';
      ctx.fillRect(centre - croix * 0.45, centre - croix * 0.45, croix * 0.9, croix * 0.9);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(centre - croix * 0.0843, centre - croix * 0.2814, croix * 0.1686, croix * 0.5629);
      ctx.fillRect(centre - croix * 0.2814, centre - croix * 0.0843, croix * 0.5629, croix * 0.1686);
    })();
    return () => { annule = true; };
  }, [payload, taille]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: taille, height: taille, flexShrink: 0, background: '#ffffff', borderRadius: 4 }}
    />
  );
};

// ═══════════════════════════════════════════════════════════════
// Rendu de la facture (utilisé pour aperçu + export PDF)
// ═══════════════════════════════════════════════════════════════
const FactureRender = ({ form, etablissement, textes }) => {
  const t = mergeFactureTexts(textes);
  const montantNum = parseFloat(form.montant || 0);
  const montantFormat = isNaN(montantNum) ? '-' : montantNum.toLocaleString('fr-CH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div id="facture-print" style={fr.page}>
      <div style={fr.titleBar}>
        {t.titre} <span data-no-translate="">N° {form.numero}</span>
      </div>

      <div style={fr.twoColTop}>
        <div style={fr.partyBox}>
          <div style={fr.partyLabel}>Émetteur :</div>
          <div style={{ ...fr.partyText, whiteSpace: 'pre-line' }} data-no-translate="">{t.emetteur}</div>
        </div>
        <div style={fr.partyBox}>
          <div style={fr.partyLabel}>Client :</div>
          <div style={{ ...fr.partyText, whiteSpace: 'pre-line' }} data-no-translate="">{form.destinataire}</div>
        </div>
      </div>

      <table style={fr.detailTable}>
        <tbody>
          <tr><td style={fr.detailLabel}>Date de facturation :</td><td style={fr.detailVal}>{formatDateFr(form.dateFacturation)}</td></tr>
          <tr><td style={fr.detailLabel}>Prestation :</td><td style={fr.detailVal}>{form.prestation}</td></tr>
          {form.referenceContratDevis && (
            <tr><td style={fr.detailLabel}>Référence contrat / devis :</td><td style={fr.detailVal} data-no-translate="">{form.referenceContratDevis}</td></tr>
          )}
          <tr style={fr.totalRow}>
            <td style={{ ...fr.detailLabel, ...fr.totalLabel }}>Montant total :</td>
            <td style={{ ...fr.detailVal, ...fr.totalVal }}>
              {form.devise} {montantFormat} {form.htOuTtc}
            </td>
          </tr>
          <tr><td style={fr.detailLabel}>Échéance paiement :</td><td style={fr.detailVal}>{formatDateFr(form.dateEcheance)}</td></tr>
          {t.adresseEmission && (
            <tr><td style={fr.detailLabel}>Adresse d’émission :</td><td style={fr.detailVal} data-no-translate="">{t.adresseEmission}</td></tr>
          )}
        </tbody>
      </table>

      {t.paiement.trim() && (
        <div style={fr.section}>
          {t.paiementTitre && <div style={fr.sectionTitle}>{t.paiementTitre}</div>}
          <table style={fr.bankTable}>
            <tbody>
              {splitLabelledLines(t.paiement).map((l, i) => (
                <tr key={i}>
                  {l.label ? (
                    <>
                      <td style={fr.bankLabel}>{l.label} :</td>
                      <td style={fr.bankVal} data-no-translate="">{l.value}</td>
                    </>
                  ) : (
                    <td style={fr.bankVal} colSpan={2} data-no-translate="">{l.value}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {t.mentionTva.trim() && (
        <div style={{ ...fr.tva, whiteSpace: 'pre-line' }}>{t.mentionTva}</div>
      )}

      <div style={fr.signature}>
        <div style={fr.signatureLine} data-no-translate="">Fait à {form.faitALe}</div>
        <div style={{ ...fr.signatureSig, whiteSpace: 'pre-line' }} data-no-translate="">{t.signature}</div>
      </div>
    </div>
  );
};

// ═══════════════════════════════════════════════════════════════
// Helpers
// ═══════════════════════════════════════════════════════════════
function generateFactureNumber() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  // Aperçu local non persistant : le vrai numéro séquentiel vient de Supabase quand disponible.
  return `FAC-${y}${m}${dd}-${hh}${mm}${ss}`;
}

function formatDateFr(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr + 'T12:00:00');
  if (isNaN(d.getTime())) return dateStr;
  const months = ['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

function addDaysToDate(dateStr, days) {
  const d = new Date(dateStr + 'T12:00:00');
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function capitalize(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

// ═══════════════════════════════════════════════════════════════
// Styles
// ═══════════════════════════════════════════════════════════════
const fac = {
  overlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: 12 },
};

// ─── Styles facture imprimable (FR = facture render) ──────────────────────
// Document client : c'est la sortie la plus exposée de l'app, elle applique la
// DA à la lettre. Trois niveaux typographiques, aucun gras, aucune couleur
// hors marque, et les montants en Lora - un montant se lit comme une valeur,
// pas comme une cellule de tableur.
const fr = {
  page: {
    background: BRAND.color.white, padding: '30px 36px',
    ...WEB_TYPE.data, color: BRAND.color.ink,
    maxWidth: 720, margin: '0 auto', fontSize: 11,
  },
  titleBar: {
    textAlign: 'center', fontSize: 20, padding: '4px 0 12px',
    borderBottom: `1.6pt solid ${BRAND.color.primary}`, marginBottom: 18,
    letterSpacing: '0.02em', color: BRAND.color.primary, ...WEB_TYPE.voice,
  },
  twoColTop: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 18 },
  partyBox: {
    padding: '10px 12px', background: BRAND.color.white,
    border: `0.5pt solid ${BRAND.color.rule}`,
    borderLeft: `2.2pt solid ${BRAND.color.accent}`,
  },
  partyLabel: { fontSize: 9, color: BRAND.color.primary, marginBottom: 5, ...WEB_TYPE.label },
  partyText: { fontSize: 11, lineHeight: 1.5, ...WEB_TYPE.data },
  detailTable: {
    width: '100%', borderCollapse: 'collapse', marginBottom: 18, fontSize: 11,
    border: `0.5pt solid ${BRAND.color.rule}`, ...WEB_TYPE.data,
  },
  detailLabel: {
    padding: '7px 12px', borderBottom: `0.5pt solid ${BRAND.color.ruleLight}`,
    width: '38%', verticalAlign: 'top', fontSize: 9,
    color: BRAND.color.stone, ...WEB_TYPE.label,
  },
  detailVal: { padding: '7px 12px', borderBottom: `0.5pt solid ${BRAND.color.ruleLight}`, ...WEB_TYPE.data },
  totalRow: { background: BRAND.color.tint, borderTop: `1pt solid ${BRAND.color.primary}` },
  totalLabel: { fontSize: 9, color: BRAND.color.primary },
  totalVal: { fontSize: 14, color: BRAND.color.primary, ...WEB_TYPE.voice },
  section: { marginBottom: 16 },
  sectionTitle: {
    fontSize: 9, color: BRAND.color.primary, marginBottom: 7, paddingBottom: 5,
    borderBottom: `0.5pt solid ${BRAND.color.rule}`, ...WEB_TYPE.label,
  },
  bankTable: { width: '100%', borderCollapse: 'collapse', fontSize: 11, ...WEB_TYPE.data },
  bankLabel: { padding: '4px 12px', width: '38%', fontSize: 9, color: BRAND.color.stone, ...WEB_TYPE.label },
  bankVal: { padding: '4px 12px', fontSize: 11, ...WEB_TYPE.data },
  tva: {
    fontSize: 10, color: BRAND.color.stone, textAlign: 'center', padding: '10px 0',
    borderTop: `0.5pt solid ${BRAND.color.ruleLight}`, borderBottom: `0.5pt solid ${BRAND.color.ruleLight}`,
    marginBottom: 14, ...WEB_TYPE.voiceItalic,
  },
  signature: { marginTop: 14, fontSize: 11, ...WEB_TYPE.data },
  signatureLine: { marginBottom: 18 },
  signatureSig: { fontSize: 11, lineHeight: 1.5, ...WEB_TYPE.data },
};

export default Factures;
