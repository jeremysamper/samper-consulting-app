import React from 'react';
import { Btn, Etat, Precisions, Rangee } from '../../components/ui/index.jsx';
import { Fenetre, st as fst } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import { ui } from '../compte/sections/reglagesUi.jsx';
import { contratDuJour } from './soldesHeures.js';

// ─────────────────────────────────────────────────────────────────────────────
// Contrats (Réglages, Planning) : une ligne par personne de l'établissement,
// avec son taux, ses heures par semaine, ses vacances, son début et sa fin ; la
// toucher ouvre le contrat. Ils donnent les heures dues du solde du mois.
// Réservé à qui gère le Planning (la base refuse les autres). Chacun voit son
// propre solde dans Mes horaires.
// ─────────────────────────────────────────────────────────────────────────────

const dateCH = (iso) => (iso ? iso.split('-').reverse().join('.') : '');
const nombre = (v) => String(v).replace('.', ',');

// Contrat affiché pour une personne : celui du jour, sinon le plus récent.
function contratDe(contrats, userId, aujourdhui) {
  const siens = contrats.filter((c) => c.profileId === userId);
  return contratDuJour(siens, aujourdhui) || siens.sort((a, b) => b.debut.localeCompare(a.debut))[0] || null;
}

export default function ContratsModal({ personnes, contrats, status, enregistrer, aujourdhui, heuresDefaut }) {
  const [edition, setEdition] = React.useState(null); // { personne, contrat (null : neuf), form }
  const [enCours, setEnCours] = React.useState(false);

  const tries = React.useMemo(
    () => [...personnes].sort((a, b) => `${a.prenom} ${a.nom}`.localeCompare(`${b.prenom} ${b.nom}`, 'fr')),
    [personnes],
  );

  const neuf = (userId) => ({ profileId: userId, taux: 100, heuresSemaine: heuresDefaut, vacancesJours: 25, debut: `${aujourdhui.slice(0, 7)}-01`, fin: null, note: '' });
  const ouvrir = (personne, contrat) => setEdition({ personne, contrat, form: contrat ? { ...contrat } : neuf(personne.id) });
  const fermer = () => setEdition(null);
  const set = (k, v) => setEdition((e) => ({ ...e, form: { ...e.form, [k]: v } }));

  const f = edition?.form;
  const termine = (c) => Boolean(c?.fin && c.fin < aujourdhui);
  const valide = f && Number(f.taux) > 0 && Number(f.taux) <= 100
    && Number(f.heuresSemaine) > 0 && Number(f.heuresSemaine) <= 60
    && Number(f.vacancesJours) >= 0 && f.debut && (!f.fin || f.fin >= f.debut);

  async function garder(e) {
    e?.preventDefault();
    if (!valide || enCours) return;
    setEnCours(true);
    try {
      const { error } = await enregistrer(f);
      if (error) { notify(error, 'error'); return; }
      notify('Le contrat a été enregistré.', 'success');
      fermer();
    } finally {
      setEnCours(false);
    }
  }

  if (status === 'loading') return <p className="phrase">Chargement…</p>;
  return (
    <div style={ui.liste} data-section-reglages="planning-contrats">
      {status === 'error' && <p className="phrase" data-ton="danger" role="alert">Les contrats ne sont pas disponibles pour l’instant. Nouvel essai en cours.</p>}
      {!tries.length && <p className="phrase">Vous n’avez aucun équipier dans cet établissement.</p>}
      <div className="bandes">
        {tries.map((p) => {
          const c = contratDe(contrats, p.id, aujourdhui);
          return (
            <Rangee
              key={p.id} titre={`${p.prenom} ${p.nom}`} brut data-contrat={p.id} onClick={() => ouvrir(p, c)}
              detail={c ? (
                <>
                  <span data-no-translate="">{nombre(c.taux)} %</span>, <span data-no-translate="">{nombre(c.heuresSemaine)}</span> <span>h par semaine</span>, <span data-no-translate="">{nombre(c.vacancesJours)}</span> <span>jours de vacances</span>
                </>
              ) : null}
              droite={!c ? <Etat ton="warning">Pas de contrat</Etat>
                : termine(c) ? <Etat ton="warning"><span>Terminé le</span> <span data-no-translate="">{dateCH(c.fin)}</span></Etat>
                  : <span className="rangee-detail"><span>{c.fin ? "Jusqu'au" : 'Depuis le'}</span> <span data-no-translate="">{dateCH(c.fin || c.debut)}</span></span>}
            />
          );
        })}
      </div>
      <Precisions titre="Calcul des heures dues">
        <p>Le calcul part du taux et des heures hebdomadaires. Il déduit congés, vacances, formations et jours fériés. Les absences restent comptées.</p>
      </Precisions>

      {edition && (
        <Fenetre
          key={edition.contrat?.id || `neuf-${edition.personne.id}`} id="contrat-equipe" titre={`${edition.personne.prenom} ${edition.personne.nom}`} brut
          sousTitre={edition.contrat ? 'Contrat' : 'Nouveau contrat'} onClose={fermer} largeur={480}
          pied={(
            <>
              {termine(edition.contrat) && <Btn style={{ marginRight: 'auto' }} disabled={enCours} onClick={() => ouvrir(edition.personne, null)}>Nouveau contrat</Btn>}
              <Btn onClick={fermer} disabled={enCours}>Annuler</Btn>
              <Btn variant="primary" type="submit" form="contrat-equipe-form" disabled={!valide || enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</Btn>
            </>
          )}
        >
          {/* noValidate : le pas de 5 du taux refuserait 100 % au navigateur ; `valide` tranche. */}
          <form id="contrat-equipe-form" noValidate onSubmit={garder} style={st.form}>
            <div style={st.deux}>
              <Champ label="Taux (%)" type="number" min="1" max="100" step="5" value={f.taux} onChange={(v) => set('taux', v)} />
              <Champ label="Heures par semaine" type="number" min="1" max="60" step="0.5" value={f.heuresSemaine} onChange={(v) => set('heuresSemaine', v)} />
              <Champ label="Vacances (jours par an)" type="number" min="0" step="1" value={f.vacancesJours} onChange={(v) => set('vacancesJours', v)} />
            </div>
            <div style={st.deux}>
              <Champ label="Début" type="date" value={f.debut || ''} onChange={(v) => set('debut', v)} />
              <Champ label="Fin (si connue)" type="date" value={f.fin || ''} onChange={(v) => set('fin', v || null)} />
            </div>
            <Champ label="Note (visible par la personne)" value={f.note || ''} onChange={(v) => set('note', v)} />
            {!valide && <p className="phrase" data-ton="danger" role="alert">Taux entre 1 et 100, heures par semaine entre 1 et 60, fin après le début.</p>}
          </form>
        </Fenetre>
      )}
    </div>
  );
}

function Champ({ label, onChange, ...props }) {
  return (
    <label style={st.champ}>
      <span style={fst.label}>{label}</span>
      <input style={fst.champ} onChange={(e) => onChange(e.target.value)} {...props} />
    </label>
  );
}

const st = {
  form: { display: 'flex', flexDirection: 'column', gap: 16 },
  champ: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
  // Plancher de 150 px : un champ date natif iOS ne se rétrécit pas.
  deux: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: 12 },
};
