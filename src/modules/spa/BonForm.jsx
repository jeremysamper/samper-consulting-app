import { useState } from 'react';
import { Send } from 'lucide-react';
import { Btn } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import { zurichToday } from '../../utils/zurichTime.js';
import BonCarte from './BonCarte.jsx';
import { Champ, Encart, Modale, decalerJour, nomClient, st } from './spaUi.jsx';
import { appelerMailer } from './spaData.js';

// Offrir un bon cadeau à un client, tout de suite, par e-mail. Le bon se
// dessine pendant la saisie ; le code définitif est généré par le serveur
// (spa-mailer) et le bon apparaît ensuite sur la fiche.
export default function BonForm({ client, etablissementId, valeurDefaut, validiteDefaut = 60, onClose, onEnvoye }) {
  const [form, setForm] = useState({ valeur: valeurDefaut || '', validiteJours: validiteDefaut, message: '' });
  const [enCours, setEnCours] = useState(false);
  const set = (cle, valeur) => setForm((p) => ({ ...p, [cle]: valeur }));
  const aujourdhui = zurichToday();

  async function envoyer() {
    if (!form.valeur.trim()) { notify('Indiquez ce que le bon offre.', 'error'); return; }
    setEnCours(true);
    try {
      const { data, error } = await appelerMailer('bon', {
        etablissementId, clientId: client.id,
        valeur: form.valeur.trim(), validiteJours: Number(form.validiteJours) || 60, message: form.message.trim(),
      });
      if (error) { notify(error, 'error'); return; }
      notify(`Bon ${data?.code || ''} envoyé à ${client.email}.`, 'success');
      onEnvoye?.();
      onClose();
    } finally {
      setEnCours(false);
    }
  }

  const apercu = {
    code: 'XXXX-XXXX', motif: 'cadeau', valeur: form.valeur || 'Valeur du bon',
    message: form.message, valableJusqu: decalerJour(aujourdhui, Math.max(1, Number(form.validiteJours) || 60)),
  };

  return (
    <Modale
      titre="Offrir un bon cadeau"
      sousTitre={<><span data-no-translate>{nomClient(client)}</span><span>, </span>{client.email ? <span data-no-translate>{client.email}</span> : <span>pas d'adresse e-mail</span>}</>}
      onClose={onClose}
      largeur={520}
      pied={(
        <>
          <Btn onClick={onClose}>Fermer</Btn>
          <Btn variant="primary" onClick={envoyer} disabled={enCours || !client.email}>
            <Send size={17} strokeWidth={1.75} aria-hidden="true" /> <span>{enCours ? 'Envoi…' : 'Envoyer le bon'}</span>
          </Btn>
        </>
      )}
    >
      {!client.email && <Encart ton="alerte">Ajoutez d'abord l'adresse e-mail du client sur sa fiche.</Encart>}
      <div className="spa-apercu"><BonCarte bon={apercu} aujourdhui={aujourdhui} /></div>
      <Champ label="Le bon offre" htmlFor="bon-valeur">
        <input id="bon-valeur" style={st.champ} value={form.valeur} onChange={(e) => set('valeur', e.target.value)} placeholder="Ex. un massage de 30 minutes" />
      </Champ>
      <Champ label="Valable (jours)" htmlFor="bon-validite">
        <input id="bon-validite" type="number" min={1} max={730} inputMode="numeric" style={{ ...st.champ, maxWidth: 160 }} value={form.validiteJours} onChange={(e) => set('validiteJours', e.target.value)} />
      </Champ>
      <Champ label="Petit mot (facultatif)" htmlFor="bon-message">
        <textarea id="bon-message" style={{ ...st.zone, minHeight: 64 }} value={form.message} onChange={(e) => set('message', e.target.value)} placeholder="Merci pour votre fidélité…" />
      </Champ>
    </Modale>
  );
}
