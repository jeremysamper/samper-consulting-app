import React from 'react';
import { notify } from '../../../components/toast/index.js';
import { Btn, Etat, GroupeListe, Precisions, Rangee } from '../../../components/ui/index.jsx';
import { Fenetre, st as fst } from '../../../components/ui/Fenetres.jsx';
import { getDemoData } from '../../../data/demoData.js';
import Interrupteur from '../../roles/Interrupteur.jsx';
import { Ligne } from '../../compte/sections/reglagesUi.jsx';
import { equipeDuPlanning } from '../gardesPlanning.js';
import {
  borneDeCetAppareil, codesDeLEquipe, declarerBorne, listerBornes, oublierBorne, reinitialiserCode, retenirBorne, revenirALaBorne, revoquerBorne,
} from './borneService.js';

// ─────────────────────────────────────────────────────────────────────────────
// Réglages, Planning, Pointage : la borne (lot L6, 22.11.2026). Direction
// seule (consultant, patron), comme la RLS de bornes_pointage et les gardes
// des fonctions borne_declarer, borne_revoquer, pointage_codes_equipe et
// pointage_code_reinitialiser.
//   - pointer seulement à la borne (reglages_maison.pointage.borne_seulement) ;
//   - les bornes : déclarer cet appareil, ouvrir la borne, révoquer ;
//   - les codes personnels : qui en a un, réinitialiser.
// Révoquer et réinitialiser se confirment sur la ligne même.
// ─────────────────────────────────────────────────────────────────────────────

const jour = (iso) => (iso ? new Intl.DateTimeFormat('fr-CH', { timeZone: 'Europe/Zurich', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(iso)) : '');
const jourHeure = (iso) => (iso ? new Intl.DateTimeFormat('fr-CH', { timeZone: 'Europe/Zurich', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '');
const nomDe = (u) => [u?.prenom, u?.nom].filter(Boolean).join(' ') || u?.email || '';

// Un geste qui se confirme sur sa ligne : le bouton, puis son verbe et « Annuler ».
function GesteConfirme({ libelle, confirmer, ouvert, onOuvrir, onAnnuler, onConfirmer }) {
  if (!ouvert) return <Btn onClick={onOuvrir}>{libelle}</Btn>;
  return (
    <span className="rangee-gestes">
      <Btn onClick={onAnnuler}>Annuler</Btn>
      <Btn variant="danger" onClick={onConfirmer}>{confirmer}</Btn>
    </span>
  );
}

export default function ReglagesBornes({ etablissement, pointage, enregistrer }) {
  const etabId = etablissement?.id || null;
  const [bornes, setBornes] = React.useState(null);
  const [codes, setCodes] = React.useState(null);
  const [nom, setNom] = React.useState(null); // null : fenêtre fermée
  const [envoi, setEnvoi] = React.useState(false);
  const [aRevoquer, setARevoquer] = React.useState(null);
  const [aReinitialiser, setAReinitialiser] = React.useState(null);
  const [ici, setIci] = React.useState(() => borneDeCetAppareil());

  const charger = React.useCallback(async () => {
    if (!etabId) return;
    try {
      const [b, c] = await Promise.all([listerBornes(etabId), codesDeLEquipe(etabId)]);
      setBornes(b);
      setCodes(new Map(c.map((x) => [x.user_id, x.maj_le])));
    } catch (err) {
      console.error('[bornes] lecture', err);
      setBornes([]);
      setCodes(new Map());
    }
  }, [etabId]);

  React.useEffect(() => { charger(); }, [charger]);

  const actives = (bornes || []).filter((b) => !b.revoquee_le);
  const iciDansCetEtab = ici && ici.etablissementId === etabId && actives.some((b) => b.id === ici.id);
  const equipe = React.useMemo(() => equipeDuPlanning(getDemoData().utilisateurs, etabId).equipeEtab
    .slice().sort((a, b) => nomDe(a).localeCompare(nomDe(b))), [etabId]);

  const choisirBorneSeulement = (oui) => {
    if (oui && !actives.length) { notify("Déclarez d’abord une borne : sans elle, personne ne pourrait pointer.", 'warning'); return; }
    enregistrer({ ...pointage, borneSeulement: oui });
  };

  const declarer = async (e) => {
    e?.preventDefault();
    const n = (nom || '').trim();
    if (!n || envoi) return;
    setEnvoi(true);
    try {
      const b = await declarerBorne(etabId, n);
      retenirBorne({ ...b, etablissementNom: etablissement?.nom || '' });
      setIci(borneDeCetAppareil());
      setNom(null);
      notify('Cet appareil est déclaré comme borne.', 'success');
      await charger();
    } catch (err) {
      notify(err?.message || 'Nous n’avons pas pu terminer la déclaration. Réessayez dans un instant.', 'error');
    } finally {
      setEnvoi(false);
    }
  };

  const revoquer = async (b) => {
    try {
      await revoquerBorne(b.id);
      if (ici?.id === b.id) { oublierBorne(); setIci(null); }
      notify('La borne a été révoquée.', 'success');
      setARevoquer(null);
      await charger();
    } catch (err) {
      notify(err?.message || 'Nous n’avons pas pu terminer la révocation. Réessayez dans un instant.', 'error');
    }
  };

  const reinitialiser = async (u) => {
    try {
      await reinitialiserCode(u.id, etabId);
      notify('Code réinitialisé. La personne en choisira un nouveau dans son compte.', 'success');
      setAReinitialiser(null);
      await charger();
    } catch (err) {
      notify(err?.message || 'Nous n’avons pas pu terminer la réinitialisation. Réessayez dans un instant.', 'error');
    }
  };

  // La borne s'ouvre sans session : elle ferme celle de la direction à son
  // ouverture (Borne.jsx), quand l'app n'est plus montée.
  const ouvrirLaBorne = () => {
    revenirALaBorne();
    window.location.reload();
  };

  return (
    <>
      <GroupeListe
        titre="Bornes de pointage" data-bornes=""
        outils={!iciDansCetEtab && <Btn onClick={() => setNom('')}>Déclarer cet appareil</Btn>}
      >
        {bornes === null && <p>Chargement…</p>}
        {bornes && !bornes.length && <p>Aucune borne n’a été déclarée.</p>}
        {(bornes || []).map((b) => {
          const celuiCi = ici?.id === b.id && !b.revoquee_le;
          return (
            <Rangee
              key={b.id} titre={b.nom} brut data-borne={b.id}
              detail={b.revoquee_le ? <><span>Révoquée le</span> <span data-no-translate="">{jour(b.revoquee_le)}</span></> : (
                <>
                  <span>Déclarée le</span> <span data-no-translate="">{jour(b.creee_le)}</span>
                  {b.dernier_usage_le && <>, <span>dernier pointage</span> <span data-no-translate="">{jourHeure(b.dernier_usage_le)}</span></>}
                </>
              )}
              droite={b.codesFaux24h && !b.revoquee_le
                ? <Etat ton="danger"><span data-no-translate="">{b.codesFaux24h}</span> <span>codes faux sur 24 h</span></Etat>
                : celuiCi ? <Etat ton="success">Cet appareil</Etat> : null}
              geste={b.revoquee_le ? null : (
                <GesteConfirme
                  libelle="Révoquer" confirmer="Révoquer la borne" ouvert={aRevoquer === b.id}
                  onOuvrir={() => setARevoquer(b.id)} onAnnuler={() => setARevoquer(null)} onConfirmer={() => revoquer(b)}
                />
              )}
            />
          );
        })}
      </GroupeListe>
      {iciDansCetEtab && (
        <div className="regl-gestes" style={{ paddingTop: 12 }}>
          <p className="phrase">Ouvrir la borne ferme votre session sur cet appareil.</p>
          <Btn variant="primary" onClick={ouvrirLaBorne}>Ouvrir la borne</Btn>
        </div>
      )}
      <Ligne titre="Pointer seulement à la borne" aide="Le pointage depuis son propre compte est coupé.">
        <Interrupteur checked={Boolean(pointage.borneSeulement)} onChange={() => choisirBorneSeulement(!pointage.borneSeulement)} label="Pointer seulement à la borne" />
      </Ligne>

      <GroupeListe titre="Codes personnels" data-codes="">
        {codes === null && <p>Chargement…</p>}
        {codes && !equipe.length && <p>Personne dans l’équipe de cet établissement.</p>}
        {codes && equipe.map((u) => {
          const maj = codes.get(u.id);
          return (
            <Rangee
              key={u.id} titre={nomDe(u)} brut
              detail={maj ? <><span>Code choisi le</span> <span data-no-translate="">{jour(maj)}</span></> : 'Vous n’avez pas encore de code.'}
              geste={maj ? (
                <GesteConfirme
                  libelle="Réinitialiser" confirmer="Réinitialiser le code" ouvert={aReinitialiser === u.id}
                  onOuvrir={() => setAReinitialiser(u.id)} onAnnuler={() => setAReinitialiser(null)} onConfirmer={() => reinitialiser(u)}
                />
              ) : null}
            />
          );
        })}
      </GroupeListe>
      <Precisions titre="Borne et codes">
        <p>Tablette posée à l’entrée du personnel. Ouvrez cette page sur la tablette, puis déclarez-la.</p>
        <p>Choisissez votre code dans Réglages › Mon compte. Après réinitialisation, choisissez-en un nouveau.</p>
      </Precisions>

      {nom !== null && (
        <Fenetre
          id="borne-declarer" titre="Déclarer cet appareil" sousTitre="Utilisation comme borne de pointage." onClose={() => setNom(null)} largeur={440}
          pied={(
            <>
              <Btn onClick={() => setNom(null)}>Annuler</Btn>
              <Btn variant="primary" type="submit" form="borne-declarer-form" disabled={envoi || !nom.trim()}>Déclarer</Btn>
            </>
          )}
        >
          <form id="borne-declarer-form" onSubmit={declarer}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={fst.label}>Nom de la borne</span>
              <input type="text" value={nom} onChange={(e) => setNom(e.target.value)} placeholder="Entrée du personnel" maxLength={60} autoFocus style={fst.champ} />
            </label>
          </form>
        </Fenetre>
      )}
    </>
  );
}
