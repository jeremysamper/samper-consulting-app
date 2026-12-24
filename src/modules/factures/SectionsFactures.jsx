import React from 'react';
import { notify } from '../../components/toast/index.js';
import { confirmLegacy } from '../../legacy/legacyApi.js';
import { dbService } from '../../services/dbService.js';
import { useReglageModifie } from '../../services/reglagesSignal.js';
import { Btn } from '../../components/ui/index.jsx';
import { fen, st } from '../../components/ui/Fenetres.jsx';
import { LigneInterrupteur } from '../roles/Interrupteur.jsx';
import './factures.css';
import {
  CLES_EMAIL, DEFAULT_EMAIL_SUBJECT, DEFAULT_EMAIL_TEMPLATE, DEFAULT_FACTURE_TEXTS, EMAIL_VARS, FACTURE_TEXT_FIELDS,
  SIGNAL_NOTIFICATION, choisirClientTextes, factureTextsKey, lireReglagesEmail, mergeFactureTexts, useClientTextes,
} from './reglagesFactures.js';

// ─────────────────────────────────────────────────────────────────────────────
// Les deux sections « Factures » de la page des réglages, réservées au
// consultant comme l'écran Factures (même garde, registreReglages.js).
//
//   SectionFacturesTextes : les textes du document, client par client. C'était
//     la fenêtre « Textes de la facture » de Factures.jsx : mêmes champs, même
//     enregistrement explicite, même clé user_settings.
//   SectionFacturesEmail  : l'e-mail d'envoi. C'était la fenêtre « Message
//     type » (objet, copie, message, enregistrés à chaque changement), avec
//     l'activation, dont la case reste aussi dans le formulaire de la facture.
//
// `revenir` n'existe que si la section est ouverte depuis une facture : le
// bouton qui fermait la fenêtre ramène alors à cette facture, restée ouverte.
// ─────────────────────────────────────────────────────────────────────────────

const egaux = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function SectionFacturesTextes({ user, etablissement, signaler, revenir }) {
  const db = dbService.getDb();
  const clientId = useClientTextes(etablissement?.id);
  const [clients, setClients] = React.useState([]);
  const modifieRef = React.useRef(() => false);

  React.useEffect(() => {
    let monte = true;
    Promise.resolve(db?.listEtablissements?.())
      .then((rows) => { if (monte) setClients(rows || []); })
      .catch((err) => console.error('[Factures etabs]', err));
    return () => { monte = false; };
  }, [db]);

  if (user?.role !== 'consultant' || !clientId) return null;

  const liste = clients.length ? clients : (etablissement ? [etablissement] : []);
  const client = liste.find((c) => c.id === clientId) || null;
  // Un brouillon appartient à son client : en changer l'abandonne, on le dit.
  const changerClient = (id) => {
    if (id === clientId) return;
    if (modifieRef.current() && !confirmLegacy('Voulez-vous abandonner les changements non enregistrés ?')) return;
    choisirClientTextes(id);
  };

  return (
    <div style={s.racine} data-factures-textes="">
      <div>
        <h3 id="fac-textes-client" style={fen.rubrique}>Client</h3>
        <div className="mots" role="group" aria-labelledby="fac-textes-client" data-no-translate="">
          {liste.map((c) => (
            <button key={c.id} type="button" aria-pressed={c.id === clientId} onClick={() => changerClient(c.id)}>
              <span aria-hidden="true" data-couleur-maison="" className="fac-point" style={{ background: c.couleur || 'var(--accent)' }} />
              {c.nom}
            </button>
          ))}
        </div>
        <p className="phrase">Chaque client peut avoir ses propres textes sur la facture.</p>
      </div>
      <EditeurTextes
        key={clientId}
        clientId={clientId}
        client={client}
        modifieRef={modifieRef}
        signaler={signaler}
        revenir={revenir}
      />
    </div>
  );
}

// Enregistrement explicite (pas à chaque frappe comme le message type) : les
// textes visent un client précis, une écriture involontaire sur le mauvais
// client serait invisible jusqu'à la facture suivante.
function EditeurTextes({ clientId, client, modifieRef, signaler, revenir }) {
  const db = dbService.getDb();
  const lire = () => mergeFactureTexts(db?.getUserSettingSync?.(factureTextsKey(clientId)));
  const [brouillon, setBrouillon] = React.useState(lire);
  const [occupe, setOccupe] = React.useState(false);
  modifieRef.current = () => !egaux(mergeFactureTexts(brouillon), lire());

  // Cache user_settings pas encore hydraté : lecture en base, comme Factures.
  React.useEffect(() => {
    if (db?.isUserSettingsCacheReady?.()) return undefined;
    let monte = true;
    Promise.resolve(db?.getUserSetting?.(factureTextsKey(clientId)))
      .then((raw) => { if (monte) setBrouillon(mergeFactureTexts(raw)); })
      .catch((err) => console.warn('[Factures] lecture des textes de facture', err));
    return () => { monte = false; };
  }, [db, clientId]);

  // Section quittée sans enregistrer : le brouillon est abandonné, comme à la
  // fermeture de la fenêtre d'origine (la page signale chaque sortie).
  useReglageModifie('factures_textes', () => {
    if (db?.isUserSettingsCacheReady?.()) setBrouillon(lire());
  });

  // Bloc client dérivé de la fiche de l'établissement : affiché en indication
  // pour montrer ce qui sera utilisé tant que le champ reste vide.
  const blocClientAuto = [client?.nom, client?.adresse].filter(Boolean).join('\n');

  const enregistrer = async () => {
    const propre = mergeFactureTexts(brouillon);
    setOccupe(true);
    try {
      if (db?.setUserSetting) await db.setUserSetting(factureTextsKey(clientId), propre);
      notify('Textes de facture enregistrés pour cet établissement.', 'success');
      signaler?.();
      revenir?.();
    } catch (err) {
      console.error('[Factures] enregistrement des textes', err);
      notify(`Nous n’avons pas pu enregistrer vos modifications : ${err.message}.`, 'error');
    } finally {
      setOccupe(false);
    }
  };
  const annuler = () => {
    setBrouillon(lire());
    revenir?.();
  };

  return (
    <>
      <div style={s.corps} data-factures-champs="">
        {FACTURE_TEXT_FIELDS.map((f, i) => (
          <div key={f.key}>
            {/* Intertitre au premier champ d'un groupe : la liste compte
                dix-huit champs, elle a besoin d'un repère. */}
            {f.groupe && f.groupe !== FACTURE_TEXT_FIELDS[i - 1]?.groupe && (
              <h3 style={{ ...fen.rubrique, margin: '14px 0 12px' }}>{f.groupe}</h3>
            )}
            {f.type === 'bool' ? (
              <LigneInterrupteur
                checked={!!brouillon[f.key]}
                onChange={() => setBrouillon(prev => ({ ...prev, [f.key]: !prev[f.key] }))}
                label={f.label}
                detail={f.hint}
              >{f.label}</LigneInterrupteur>
            ) : (
              <>
                <label style={s.label} htmlFor={`fac-texte-${f.key}`}>{f.label}</label>
                {f.rows > 0 ? (
                  <textarea
                    id={`fac-texte-${f.key}`}
                    value={brouillon[f.key] ?? ''}
                    onChange={e => setBrouillon(prev => ({ ...prev, [f.key]: e.target.value }))}
                    rows={f.rows}
                    placeholder={f.key === 'client' ? blocClientAuto : undefined}
                    style={{ ...st.champ, resize: 'vertical', lineHeight: 1.55 }}
                  />
                ) : (
                  <input
                    id={`fac-texte-${f.key}`}
                    type="text"
                    value={brouillon[f.key] ?? ''}
                    onChange={e => setBrouillon(prev => ({ ...prev, [f.key]: e.target.value }))}
                    style={st.champ}
                  />
                )}
              </>
            )}
            {f.hint && f.type !== 'bool' && <p className="phrase" style={{ paddingBlock: '6px 0' }}>{f.hint}</p>}
          </div>
        ))}
      </div>

      {/* Pied gardé en vue, comme celui de la fenêtre : « Enregistrer » ne
          coûte pas un défilement après la retouche d'un champ du milieu. */}
      <div className="barre-bas" data-factures-pied="">
        <Btn
          variant="danger"
          style={{ flex: '0 0 auto', marginRight: 'auto' }}
          onClick={() => {
            if (confirmLegacy('Voulez-vous restaurer les textes par défaut pour cet établissement ?')) {
              setBrouillon({ ...DEFAULT_FACTURE_TEXTS });
            }
          }}
        >
          Réinitialiser
        </Btn>
        <Btn onClick={annuler}>Annuler</Btn>
        <Btn variant="primary" onClick={enregistrer} disabled={occupe}>{occupe ? 'Enregistrement…' : 'Enregistrer'}</Btn>
      </div>
    </>
  );
}

export function SectionFacturesEmail({ user, revenir }) {
  const db = dbService.getDb();
  const [reglages, setReglages] = React.useState(() => lireReglagesEmail(db));
  const messageRef = React.useRef(null);

  // La case « Notification client » vit aussi dans le formulaire de la
  // facture : cette section, restée montée derrière, relit quand elle y change.
  useReglageModifie(SIGNAL_NOTIFICATION, () => {
    if (db?.isUserSettingsCacheReady?.()) setReglages(lireReglagesEmail(db));
  });

  if (user?.role !== 'consultant') return null;

  // Chaque changement est écrit tout de suite, comme dans la fenêtre d'origine.
  const regler = (champ, valeur) => {
    setReglages((prev) => ({ ...prev, [champ]: valeur }));
    const ecrite = champ === 'enabled' ? !!valeur : String(valeur || '');
    Promise.resolve(db?.setUserSetting?.(CLES_EMAIL[champ], ecrite)).catch((err) => {
      console.warn('[Factures] enregistrement de ' + CLES_EMAIL[champ], err);
    });
  };

  // Insertion d'une variable à l'endroit du curseur dans le message type.
  const insererVariable = (nom) => {
    const jeton = `{{${nom}}}`;
    const el = messageRef.current;
    if (!el) { regler('template', `${reglages.template}${jeton}`); return; }
    const debut = el.selectionStart ?? el.value.length;
    const fin = el.selectionEnd ?? debut;
    regler('template', `${el.value.slice(0, debut)}${jeton}${el.value.slice(fin)}`);
    // Le curseur est repositionné après le rendu, sinon React le renvoie en fin de champ.
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(debut + jeton.length, debut + jeton.length);
    }, 0);
  };

  return (
    <div style={{ ...s.racine, maxWidth: 620 }} data-factures-email="">
      <LigneInterrupteur
        checked={reglages.enabled}
        onChange={() => regler('enabled', !reglages.enabled)}
        label="Message au client"
        detail={reglages.enabled
          ? "Après l’envoi dans Documents, vous pourrez relire le message déjà rempli."
          : "Aucun message ne vous sera proposé après l’envoi dans Documents."}
      >Message au client</LigneInterrupteur>

      <div style={s.corps} data-factures-champs="">
        <div>
          <label style={s.label} htmlFor="fac-type-objet">Objet</label>
          <input
            id="fac-type-objet"
            type="text"
            value={reglages.subject}
            onChange={e => regler('subject', e.target.value)}
            style={st.champ}
          />
        </div>

        <div>
          <label style={s.label} htmlFor="fac-type-copie">Copie par défaut</label>
          <input
            id="fac-type-copie"
            type="email"
            value={reglages.cc}
            onChange={e => regler('cc', e.target.value)}
            placeholder="Facultatif"
            style={st.champ}
          />
        </div>

        <div>
          <label style={s.label} htmlFor="fac-type-texte">Message</label>
          <textarea
            id="fac-type-texte"
            ref={messageRef}
            value={reglages.template}
            onChange={e => regler('template', e.target.value)}
            rows={14}
            style={{ ...st.champ, resize: 'vertical', lineHeight: 1.5, minHeight: 280 }}
          />
        </div>

        <div>
          <p className="phrase" style={{ paddingTop: 0 }}>Remplis automatiquement à l’envoi. Touchez un mot pour l’ajouter.</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 6px', marginLeft: -8 }} data-no-translate="">
            {EMAIL_VARS.map(v => <Btn key={v} style={{ marginInline: 0 }} onClick={() => insererVariable(v)}>{`{{${v}}}`}</Btn>)}
          </div>
        </div>
      </div>

      {/* Rien à enregistrer ici : chaque changement l'est déjà. Le bouton ramène
          à la facture restée ouverte. */}
      <div className="barre-bas" data-factures-pied="">
        <Btn
          variant="danger"
          style={{ flex: '0 0 auto', marginRight: 'auto' }}
          onClick={() => {
            if (confirmLegacy('Voulez-vous restaurer l’objet et le message par défaut ?')) {
              regler('template', DEFAULT_EMAIL_TEMPLATE);
              regler('subject', DEFAULT_EMAIL_SUBJECT);
            }
          }}
        >
          Réinitialiser
        </Btn>
        {revenir
          ? <Btn onClick={() => revenir()}>Revenir à la facture</Btn>
          : <span style={{ color: 'var(--text2)', fontSize: 'var(--t2)' }}>Jouanet enregistre chacune de vos modifications au fur et à mesure.</span>}
      </div>
    </div>
  );
}
const s = {
  racine: { display: 'flex', flexDirection: 'column', gap: 16, width: '100%', maxWidth: 640, minWidth: 0, boxSizing: 'border-box' },
  corps: { display: 'flex', flexDirection: 'column', gap: 14 },
  label: { ...st.label, display: 'block', marginBottom: 6 },
};
