import { useRef, useState } from 'react';
import { Btn } from '../../../components/ui/index.jsx';
import { useApparenceCompte } from '../../../components/apparence/ContexteApparence.jsx';
import { preparerFond } from '../../../components/apparence/fond.mjs';
import { ChoixPilules, Ligne, ui } from './reglagesUi.jsx';

const MODES = [
  { id: 'depoli', label: 'Dépoli' },
  { id: 'contraste', label: 'Contraste' },
  { id: 'opaque', label: 'Opaque' },
];

export default function FondPersonnel() {
  const contexte = useApparenceCompte();
  const input = useRef(null);
  const operation = useRef(false);
  const [enCours, setEnCours] = useState(false);
  const [message, setMessage] = useState('');
  if (!contexte) return null;
  const { choix, statut, sauver, reessayer } = contexte;

  async function modifier(produire) {
    if (operation.current || statut !== 'pret') return;
    operation.current = true;
    setEnCours(true);
    setMessage('');
    try {
      const prochain = await produire();
      const ok = await sauver(prochain);
      setMessage(ok ? 'Apparence enregistrée.' : 'Impossible d’enregistrer l’apparence. Réessayez.');
    } catch {
      setMessage('Image illisible ou trop volumineuse. Choisissez une image de 20 Mo maximum.');
    } finally {
      operation.current = false;
      setEnCours(false);
    }
  }

  return (
    <Ligne colonne derniere ancre="fond-personnel" titre="Fond d’écran personnel" aide="Ce fond et ce mode sont enregistrés dans votre compte Jouanet et suivent vos appareils. Opaque masque l’image sans l’effacer. L’option Contraste rend le fond plus discret.">
      {statut === 'chargement' && <span role="status">Chargement de votre apparence…</span>}
      {statut === 'erreur' && <div><span>Votre apparence est temporairement indisponible. </span><Btn variant="ghost" style={ui.btn44} onClick={reessayer}>Réessayer</Btn></div>}
      {statut === 'pret' && (
        <>
          <ChoixPilules label="Rendu du fond" valeur={choix.mode} options={MODES} onChange={(mode) => modifier(() => ({ ...choix, mode }))} />
          {choix.image && <img src={choix.image} alt="Aperçu de votre fond d’écran" style={{ width: 176, maxWidth: '100%', height: 84, objectFit: 'cover', borderRadius: 'var(--r)' }} />}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <Btn variant="ghost" style={ui.btn44} disabled={enCours} onClick={() => input.current?.click()}>Choisir une image</Btn>
            {choix.image && <Btn variant="ghost" style={ui.btn44} disabled={enCours} onClick={() => modifier(() => ({ ...choix, image: null }))}>Retirer le fond</Btn>}
          </div>
          <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/bmp" hidden
            onChange={(event) => {
              const fichier = event.currentTarget.files?.[0];
              event.currentTarget.value = '';
              if (fichier) void modifier(async () => ({ ...choix, image: await preparerFond(fichier) }));
            }} />
          <span role="status">{enCours ? 'Enregistrement…' : message}</span>
        </>
      )}
    </Ligne>
  );
}
