import React from 'react';
import { Btn } from '../../components/ui/index.jsx';
import { st as fs } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import { Ligne, ui } from '../compte/sections/reglagesUi.jsx';
import { SEUIL_HAUSSE_DEFAUT } from './analysesAchats.js';
import { enregistrerSeuilHausse, lireSeuilHausse } from './haussesPrixDonnees.js';

// ─────────────────────────────────────────────────────────────────────────────
// Section « Hausses de prix » de la page des réglages (Factures & achats) :
// le seuil d'alerte de l'établissement, en pour cent (compta_reglages,
// seuil_hausse_prix_pct, 5 par défaut, de 1 à 50 comme en base). Écriture :
// droit « Régler les factures », comme la garde du registre et la base.
// Après un enregistrement, le module resté monté relit (signal de changement).
// ─────────────────────────────────────────────────────────────────────────────

const lirePct = (t) => {
  const v = Number(String(t || '').trim().replace(',', '.').replace(/\s*%$/, ''));
  return Number.isFinite(v) ? v : null;
};

export default function SectionHaussesPrix({ user, etablissement, signaler }) {
  const etabId = etablissement?.id || null;
  const [lu, setLu] = React.useState(null); // null = chargement, 'erreur', ou le seuil
  const [saisie, setSaisie] = React.useState('');
  const [enCours, setEnCours] = React.useState(false);

  React.useEffect(() => {
    let vivant = true;
    if (!etabId) return undefined;
    lireSeuilHausse(etabId)
      .then((v) => { if (vivant) { setLu(v); setSaisie(String(v).replace('.', ',')); } })
      .catch((err) => { console.error('[seuil hausses]', err); if (vivant) setLu('erreur'); });
    return () => { vivant = false; };
  }, [etabId]);

  if (!etabId) return null;
  if (lu === null) return <p className="phrase">Chargement…</p>;
  if (lu === 'erreur') return <p className="phrase" data-ton="danger" role="alert">Nous n’avons pas pu récupérer le seuil. Réessayez dans un instant.</p>;

  const pct = lirePct(saisie);
  const valide = pct != null && pct >= 1 && pct <= 50;
  const change = valide && pct !== lu;

  async function enregistrer() {
    if (!change || enCours) return;
    setEnCours(true);
    try {
      await enregistrerSeuilHausse(etabId, pct, user?.id || null);
      setLu(pct);
      notify('Le seuil a été enregistré.', 'success');
      signaler?.();
    } catch (err) {
      console.error('[seuil hausses]', err);
      notify("Nous n’avons pas pu enregistrer le seuil. Réessayez dans un instant.", 'error');
    } finally {
      setEnCours(false);
    }
  }
  return (
    <div style={ui.liste}>
      <Ligne titre="Alerter dès une hausse de" aide={<><span>Comparaison avec le prix précédent chez le même fournisseur. Valeur de départ :</span> <span data-no-translate="">{`${SEUIL_HAUSSE_DEFAUT} %`}</span></>}>
        <span style={st.nombre}>
          <input
            style={{ ...fs.champ, width: 88, textAlign: 'right' }} inputMode="decimal" autoComplete="off" aria-label="Alerter dès une hausse de, en pour cent"
            value={saisie} onChange={(e) => setSaisie(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') enregistrer(); }}
          />
          <span aria-hidden="true">%</span>
        </span>
      </Ligne>
      {!valide && <p className="phrase" data-ton="danger" role="alert">Écrivez un seuil entre 1 et 50 %.</p>}
      <div className="regl-gestes" style={{ paddingTop: 8 }}>
        <Btn variant="primary" onClick={enregistrer} disabled={!change || enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</Btn>
      </div>
    </div>
  );
}

const st = { nombre: { display: 'inline-flex', alignItems: 'center', gap: 8, color: 'var(--text2)' } };
