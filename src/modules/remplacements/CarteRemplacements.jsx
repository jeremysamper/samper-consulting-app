import React from 'react';
import { Btn, Panneau } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import { creneau, suiviDemande } from './regles.js';

// ─────────────────────────────────────────────────────────────────────────────
// Remplacer un absent (lot RH-R1) : la carte « Remplacements » de l'accueil du
// Planning, au-dessus des tuiles.
//
// Pour l'employé sollicité : « Pouvez-vous remplacer … ? », Refuser ou
// Accepter (le premier qui accepte l'emporte, en base), puis « Vous avez
// accepté » tant que le chef n'a pas validé.
// Pour qui gère le planning : chaque demande ouverte, qui a répondu, Valider
// quand quelqu'un a accepté, Annuler tant que rien n'est validé.
//
// Rien n'est rendu sans demande à montrer. Noms, dates et heures dans leurs
// propres nœuds : les phrases autour restent des entrées du glossaire.
// ─────────────────────────────────────────────────────────────────────────────

function Creneau({ d }) {
  const c = creneau({ date: d.jour, debut: d.debut, fin: d.fin });
  return (
    <div style={s.detail}>
      <span>{c.jour.charAt(0).toUpperCase() + c.jour.slice(1)}</span> <span data-no-translate>{c.date}, {c.heures}</span>
      {d.poste && <>, <span data-no-translate>{d.poste}</span></>}
    </div>
  );
}

function Boutons({ children }) {
  return <div style={s.boutons}>{children}</div>;
}

export default function CarteRemplacements({ service, userId, chef = false, nomDe = () => '', onValide = null, onOuvrir = null, style = null }) {
  const [occupe, setOccupe] = React.useState(null);
  if (!service || service.statut !== 'pret') return null;
  const demandeParId = new Map(service.demandes.map((d) => [d.id, d]));

  // Ce que la personne connectée doit faire ou attendre.
  const aRepondre = service.propositions.filter((p) => p.candidat_id === userId && p.statut === 'envoyee'
    && demandeParId.get(p.demande_id)?.statut === 'ouverte');
  const enAttente = service.propositions.filter((p) => p.candidat_id === userId && p.statut === 'acceptee'
    && demandeParId.get(p.demande_id)?.statut === 'acceptee');
  // Ce que le chef suit (les demandes de la maison).
  const suivies = chef ? service.demandes : [];
  const total = aRepondre.length + enAttente.length + suivies.length;
  if (!total) return null;

  const agir = async (cle, action, succes, apres) => {
    setOccupe(cle);
    try {
      const { erreur } = await action();
      notify(erreur || succes, erreur ? 'error' : 'success');
      if (!erreur && apres) apres();
    } finally {
      setOccupe(null);
    }
  };

  return (
    // Card ne transmet ni classe ni attribut : l'enveloppe les porte.
    <section data-remplacements="" className="no-print" style={style}>
      <Panneau style={s.carte}>
        <div style={s.entete}>
          <div style={s.titreCarte}>Remplacements</div>
          <span style={s.compte} data-no-translate>{total}</span>
        </div>
        <div className="pl-traiter-liste">
          {aRepondre.map((p) => {
            const d = demandeParId.get(p.demande_id);
            return (
              <div key={p.id} style={s.item} data-remplacement-proposition={p.id}>
                <div style={s.titre}>
                  <span>Pouvez-vous remplacer</span> <span data-no-translate>{nomDe(d.absent_id)}</span>{' ?'}
                </div>
                <Creneau d={d} />
                {d.message && <div style={s.note} data-no-translate>{d.message}</div>}
                <Boutons>
                  <Btn disabled={occupe === p.id} onClick={() => agir(p.id, () => service.repondre(p.id, false), 'Réponse envoyée. Merci.')} style={s.bouton}>Refuser</Btn>
                  <Btn variant="success" disabled={occupe === p.id} onClick={() => agir(p.id, () => service.repondre(p.id, true), 'Merci. Votre responsable va valider le remplacement.')} style={s.bouton}>Accepter</Btn>
                </Boutons>
              </div>
            );
          })}

          {enAttente.map((p) => {
            const d = demandeParId.get(p.demande_id);
            return (
              <div key={p.id} style={s.item} data-remplacement-accepte={p.id}>
                <div style={s.titre}>
                  <span>Vous avez accepté de remplacer</span> <span data-no-translate>{nomDe(d.absent_id)}</span>.
                </div>
                <Creneau d={d} />
                <div style={s.detail}>Votre responsable doit encore valider. Le planning change à ce moment-là.</div>
              </div>
            );
          })}

          {suivies.map((d) => {
            const suivi = suiviDemande(d, service.propositions);
            return (
              <div key={d.id} style={s.item} data-remplacement-demande={d.statut}>
                <div style={s.titre}>
                  <span>Remplacement de</span> <span data-no-translate>{nomDe(d.absent_id)}</span>
                </div>
                <Creneau d={d} />
                <div style={s.detail}>
                  {suivi.cle === 'acceptee' && <><span data-no-translate>{nomDe(suivi.remplacant)}</span> <span>a accepté.</span></>}
                  {suivi.cle === 'tous_refusent' && <span>Tout le monde a refusé. Proposez à d'autres personnes.</span>}
                  {suivi.cle === 'attente' && (
                    <>
                      <span>En attente de réponse :</span> <span data-no-translate>{suivi.attente}</span>
                      {suivi.refus > 0 && <>, <span>refus :</span> <span data-no-translate>{suivi.refus}</span></>}
                    </>
                  )}
                </div>
                <Boutons>
                  <Btn disabled={occupe === d.id} onClick={() => agir(d.id, () => service.annuler(d.id), 'Demande annulée. Les personnes sollicitées sont prévenues.')} style={s.bouton}>Annuler</Btn>
                  {suivi.cle === 'acceptee' ? (
                    <Btn variant="success" disabled={occupe === d.id} onClick={() => agir(d.id, () => service.valider(d.id), 'Remplacement validé : le planning est à jour.', onValide)} style={s.bouton}>Valider</Btn>
                  ) : (onOuvrir && d.shift_id) ? (
                    <Btn disabled={occupe === d.id} onClick={() => onOuvrir(d.shift_id)} style={s.bouton}>Proposer à d'autres</Btn>
                  ) : null}
                </Boutons>
              </div>
            );
          })}
        </div>
      </Panneau>
    </section>
  );
}

const s = {
  carte: { display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 },
  entete: { display: 'flex', alignItems: 'center', gap: 10 },
  titreCarte: { fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)' },
  compte: {
    minWidth: 28, height: 28, padding: '0 8px', borderRadius: 'var(--r-full)', background: 'var(--piste)', color: 'var(--text)',
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 'var(--t1)', fontWeight: 'var(--g3)', fontFamily: 'var(--font-num)',
  },
  // Tuile intérieure : une demande, ses boutons dessous.
  item: { background: 'var(--piste)', borderRadius: 'var(--r)', padding: 14, display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 },
  titre: { fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text)', lineHeight: 1.4 },
  detail: { fontSize: 'var(--t1)', color: 'var(--text2)', lineHeight: 1.5 },
  note: { fontSize: 'var(--t1)', color: 'var(--text)', lineHeight: 1.5, whiteSpace: 'pre-wrap' },
  boutons: { display: 'flex', gap: 8, marginTop: 6 },
  bouton: { flex: '1 1 0', minHeight: 40, fontSize: 'var(--t2)' },
};
