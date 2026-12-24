import { useId, useState } from 'react';
import { Btn, Etat } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import { appelerMailer } from '../spa/spaData.js';
import { st } from '../spa/spaUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// SMS de réservation, envoyés avec la carte SIM du restaurant (réglages du
// module Réservations, direction).
//
// Un téléphone Android reste au restaurant avec la SIM et l'appli libre
// « SMS Gateway for Android ». Le restaurant recopie ici l'identifiant et le
// mot de passe affichés par l'appli ; spa-mailer les essaie (sms_connexion)
// avant de les garder, chiffrés. Ensuite, chaque confirmation de réservation
// part aussi par SMS quand le client a laissé un portable. L'état vient de la
// réponse « etat » de spa-mailer, lue par BoiteEnvoiReservations.
// ─────────────────────────────────────────────────────────────────────────────

function dateCourte(ts) {
  if (!ts) return '';
  return new Intl.DateTimeFormat('fr-CH', { timeZone: 'Europe/Zurich', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(ts));
}

export default function PasserelleSms({ etablissementId, sms, onRecharger, consultant }) {
  const [form, setForm] = useState(null); // { identifiant, motDePasse } ; null = fermé
  const [essai, setEssai] = useState(null); // numéro saisi pour le SMS d'essai ; null = fermé
  const [enCours, setEnCours] = useState(null); // 'connexion' | 'essai' | 'deconnexion'
  const id = useId();

  async function relier(e) {
    e.preventDefault();
    if (!form || enCours) return;
    if (!form.identifiant.trim() || !form.motDePasse.trim()) {
      notify("Recopiez l'identifiant et le mot de passe affichés dans l'appli du téléphone.", 'warning');
      return;
    }
    setEnCours('connexion');
    try {
      const { data, error } = await appelerMailer('sms_connexion', {
        etablissementId, identifiant: form.identifiant.trim(), motDePasse: form.motDePasse.trim(),
      });
      if (error || !data?.ok) { notify(error || "Le téléphone n'a pas pu être relié. Réessayez.", 'error'); return; }
      setForm(null);
      notify(`Téléphone relié (${data.appareil}). Envoyez-vous un SMS d'essai pour vérifier.`, 'success');
      onRecharger();
    } finally {
      setEnCours(null);
    }
  }

  async function envoyerEssai(e) {
    e.preventDefault();
    if (enCours || !essai?.trim()) return;
    setEnCours('essai');
    try {
      const { data, error } = await appelerMailer('sms_test', { etablissementId, numero: essai.trim() });
      if (error || !data?.ok) { notify(error || "Le SMS d'essai n'a pas pu partir.", 'error'); onRecharger(); return; }
      setEssai(null);
      notify(`SMS d'essai envoyé au ${essai.trim()}. Il arrive dans la minute si le téléphone du restaurant est allumé.`, 'success');
      onRecharger();
    } finally {
      setEnCours(null);
    }
  }

  async function delier() {
    if (enCours) return;
    if (!window.confirm('Délier le téléphone du restaurant ?\n\nLes confirmations de réservation ne partiront plus par SMS.')) return;
    setEnCours('deconnexion');
    try {
      const { error } = await appelerMailer('sms_deconnexion', { etablissementId });
      if (error) { notify(error, 'error'); return; }
      notify('Téléphone délié : plus aucun SMS ne part.', 'success');
      setForm(null);
      setEssai(null);
      onRecharger();
    } finally {
      setEnCours(null);
    }
  }

  const formulaire = form && (
    <form onSubmit={relier} style={{ paddingTop: 14 }}>
      <ol className="spa-etapes">
        <li>Mettez la carte SIM du restaurant dans un téléphone Android, branché et laissé sur place.</li>
        <li>Sur ce téléphone, ouvrez <span data-no-translate>sms-gate.app</span> et installez l'appli « <span data-no-translate>SMS Gateway for Android</span> » (acceptez l'installation si le téléphone la demande).</li>
        <li>Dans l'appli, activez « <span data-no-translate>Cloud server</span> », puis touchez « <span data-no-translate>Offline</span> » : il passe à « <span data-no-translate>Online</span> » et affiche un identifiant et un mot de passe.</li>
        <li>Recopiez-les ici, puis « Relier le téléphone ».</li>
      </ol>
      <div style={{ ...st.grille2, marginTop: 12 }}>
        <div>
          <label style={st.label} htmlFor={`${id}-identifiant`}>Identifiant (dans l'appli)</label>
          <input
            id={`${id}-identifiant`}
            type="text"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={form.identifiant}
            onChange={(e) => setForm((p) => ({ ...p, identifiant: e.target.value }))}
            style={st.champ}
          />
        </div>
        <div>
          <label style={st.label} htmlFor={`${id}-mdp`}>Mot de passe (dans l'appli)</label>
          <input
            id={`${id}-mdp`}
            type="password"
            autoComplete="new-password"
            value={form.motDePasse}
            onChange={(e) => setForm((p) => ({ ...p, motDePasse: e.target.value }))}
            style={st.champ}
          />
        </div>
      </div>
      <p className="spa-note" style={{ marginTop: 8 }}>
        Dans les réglages Android, retirez l&apos;appli de l&apos;économie de batterie. Sinon, les SMS partent en retard.
      </p>
      <div className="spa-liaison-gestes" style={{ paddingTop: 12 }}>
        <Btn variant="primary" type="submit" disabled={Boolean(enCours)}>{enCours === 'connexion' ? 'Vérification…' : 'Relier le téléphone'}</Btn>
        <Btn onClick={() => setForm(null)}>Annuler</Btn>
      </div>
    </form>
  );

  // ── Aucun téléphone relié ──
  if (!sms) {
    return (
      <div className="spa-liaison">
        <div className="spa-liaison-texte">
          <h3 className="groupe-titre">SMS aux clients</h3>
          <p className="spa-note">
            Les SMS partent du numéro du restaurant, depuis un téléphone Android laissé sur place. Le client est prévenu quand sa réservation est enregistrée, modifiée, acceptée ou refusée.
          </p>
          {formulaire}
        </div>
        {!formulaire && (
          <div className="spa-liaison-gestes">
            <Btn onClick={() => setForm({ identifiant: '', motDePasse: '' })}>Relier le téléphone du restaurant</Btn>
          </div>
        )}
      </div>
    );
  }

  // ── Téléphone en erreur (identifiants changés, appli réinstallée) ──
  if (sms.statut === 'erreur') {
    return (
      <div className="spa-liaison">
        <div className="spa-liaison-texte">
          <Etat ton="danger">Le téléphone n'accepte plus les SMS</Etat>
          <p className="spa-note">
            Identifiant ou mot de passe modifié. Recopiez ceux affichés dans l&apos;appli pour reprendre les envois.
            {consultant && sms.derniereErreur && <span style={{ display: 'block', marginTop: 4 }}>Détail&nbsp;: {sms.derniereErreur}</span>}
          </p>
          {formulaire}
        </div>
        {!formulaire && (
          <div className="spa-liaison-gestes">
            <Btn onClick={delier} disabled={Boolean(enCours)}>Délier</Btn>
            <Btn variant="primary" onClick={() => setForm({ identifiant: '', motDePasse: '' })} disabled={Boolean(enCours)}>Recopier les identifiants</Btn>
          </div>
        )}
      </div>
    );
  }

  // ── Téléphone relié ──
  return (
    <div className="spa-liaison">
      <div className="spa-liaison-texte">
        <Etat ton="success">Les SMS partent du téléphone du restaurant</Etat>
        <b data-no-translate>{sms.appareil || 'Téléphone Android'}</b>
        <p className="spa-note">
          Relié le {dateCourte(sms.connecteAt)}.{sms.dernierEnvoiAt ? ` Dernier SMS le ${dateCourte(sms.dernierEnvoiAt)}.` : ''} Gardez-le allumé, branché et connecté.
          {consultant && sms.derniereErreur && <span style={{ display: 'block', marginTop: 4 }}>Dernier problème&nbsp;: {sms.derniereErreur}</span>}
        </p>
        {essai !== null && (
          <form onSubmit={envoyerEssai} style={{ display: 'flex', gap: '8px 16px', flexWrap: 'wrap', alignItems: 'flex-end', paddingTop: 8 }}>
            <div style={{ flex: '1 1 200px', minWidth: 0, maxWidth: 320 }}>
              <label style={st.label} htmlFor={`${id}-essai`}>Numéro de portable</label>
              <input
                id={`${id}-essai`}
                type="tel"
                autoComplete="off"
                value={essai}
                onChange={(e) => setEssai(e.target.value)}
                placeholder="079 123 45 67"
                style={st.champ}
              />
            </div>
            <Btn variant="primary" type="submit" disabled={Boolean(enCours) || !essai.trim()}>{enCours === 'essai' ? 'Envoi…' : 'Envoyer'}</Btn>
            <Btn onClick={() => setEssai(null)}>Annuler</Btn>
          </form>
        )}
      </div>
      {essai === null && (
        <div className="spa-liaison-gestes">
          <Btn onClick={() => setEssai('')} disabled={Boolean(enCours)}>Envoyer un SMS d'essai</Btn>
          <Btn variant="danger" onClick={delier} disabled={Boolean(enCours)}>{enCours === 'deconnexion' ? 'Un instant…' : 'Délier'}</Btn>
        </div>
      )}
    </div>
  );
}
