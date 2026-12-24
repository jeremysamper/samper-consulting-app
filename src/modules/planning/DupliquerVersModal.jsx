import React from 'react';
import { Fenetre } from './planningUi.jsx';
import { pls } from './Planning.styles.js';
import { Btn, Compte, encadreStyle } from '../../components/ui/index.jsx';
import { fen } from '../../components/ui/fenetreStyles.js';
import { planCopieVers, resumeDuplication } from './planningDuplication.js';
import { Resume } from './DupliquerModal.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// « Dupliquer vers… » (mode sélection) : les horaires cochés recopiés chez
// chaque personne et chaque jour choisis. Le plan vient de planCopieVers : un
// horaire qui chevauche la copie est remplacé, SAUF s'il est déjà pointé (la
// copie sur ce créneau est sautée), un jour d'absence est sauté, une case
// d'origine ne reçoit jamais sa propre copie. Le résumé avant validation dit
// ce qui sera créé, remplacé, gardé et sauté.
//
// Cibles tactiles de 44 px : chaque jour et chaque personne est un label entier
// (la case de 20 px dedans), les boutons « Tout sélectionner » aussi.
//
// Pendant l'écriture, « Annuler » devient « Fermer » et reste actif ; une
// écriture finie après fermeture affiche son issue sans piloter la fenêtre.
// ─────────────────────────────────────────────────────────────────────────────

export default function DupliquerVersModal({ sources, jours, employees, existants, estAbsent, etablissementId, onAppliquer, onFait, onClose }) {
  const ouvertRef = React.useRef(true);
  React.useEffect(() => { ouvertRef.current = true; return () => { ouvertRef.current = false; }; }, []);
  const [dates, setDates] = React.useState(() => new Set()); // l'utilisateur choisit les jours cibles
  const [userIds, setUserIds] = React.useState(() => new Set(sources.map(s => s.userId))); // employés d'origine pré-cochés
  const [enCours, setEnCours] = React.useState(false);

  const srcUserIds = new Set(sources.map(s => s.userId));
  const srcDates = new Set(sources.map(s => s.date));
  const plan = React.useMemo(
    () => planCopieVers({ sources, userIds, dates, existants, estAbsent, etablissementId }),
    [sources, userIds, dates, existants, estAbsent, etablissementId],
  );
  const n = plan.aCreer.length;

  const basculer = (setter, valeur) => setter(prev => {
    const next = new Set(prev);
    if (next.has(valeur)) next.delete(valeur); else next.add(valeur);
    return next;
  });
  const toutesDates = jours.length > 0 && jours.every(d => dates.has(d.date));
  const tousEmployes = employees.length > 0 && employees.every(e => userIds.has(e.id));

  const valider = async () => {
    if (!n || enCours) return;
    setEnCours(true);
    try {
      await onAppliquer({ aCreer: plan.aCreer, aSupprimer: plan.aSupprimer });
      if (ouvertRef.current) onFait();
    } catch {
      // Message déjà affiché ; la fenêtre reste ouverte pour réessayer.
    } finally {
      if (ouvertRef.current) setEnCours(false);
    }
  };

  return (
    <Fenetre id="planning-dupliquer" titre="Dupliquer vers…" onClose={onClose} largeur={720}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <p style={{ margin: 0, fontSize: 'var(--t2)', color: 'var(--text)', lineHeight: 1.5 }}>
          <strong data-no-translate="">{sources.length}</strong> <span>{sources.length > 1 ? 'horaires sélectionnés.' : 'horaire sélectionné.'}</span>{' '}
          <span>Une copie par personne et par jour cochés.</span>
        </p>

        {/* Sélection JOURS */}
        <div>
          <div style={pls.tete}>
            <h3 style={{ ...fen.rubrique, margin: 0 }}><Compte titre="Jours" n={dates.size} /></h3>
            <Btn onClick={() => setDates(toutesDates ? new Set() : new Set(jours.map(d => d.date)))}>{toutesDates ? 'Tout désélectionner' : 'Tout sélectionner'}</Btn>
          </div>
          <div className="cases">
            {jours.map(d => (
              <label key={d.date}>
                <input type="checkbox" checked={dates.has(d.date)} onChange={() => basculer(setDates, d.date)} />
                <span>{d.label}{srcDates.has(d.date) && <span style={{ color: 'var(--text2)' }}> (origine)</span>}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Sélection EMPLOYÉS */}
        <div>
          <div style={pls.tete}>
            <h3 style={{ ...fen.rubrique, margin: 0 }}><Compte titre="Personnes" n={userIds.size} /></h3>
            <Btn onClick={() => setUserIds(tousEmployes ? new Set() : new Set(employees.map(e => e.id)))}>{tousEmployes ? 'Tout désélectionner' : 'Tout sélectionner'}</Btn>
          </div>
          <div className="cases" style={{ maxHeight: 220, overflowY: 'auto' }}>
            {employees.map(emp => (
              <label key={emp.id}>
                <input type="checkbox" checked={userIds.has(emp.id)} onChange={() => basculer(setUserIds, emp.id)} />
                <span><span data-no-translate="">{emp.prenom} {emp.nom}</span>{srcUserIds.has(emp.id) && <span style={{ color: 'var(--text2)' }}> (origine)</span>}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Avertissement */}
        <div style={encadreStyle('alerte')}>
          Un horaire qui chevauche la copie est remplacé, sauf s’il est déjà pointé. Les autres restent.
        </div>

        {/* Footer : ce qui sera créé, remplacé, gardé et sauté */}
        <div style={pls.pied}>
          <span style={pls.apercu} aria-live="polite">
            {n > 0
              ? <Resume parts={resumeDuplication(plan, { copies: ['horaire sera créé', 'horaires seront créés'] })} />
              : plan.pointesGardes > 0 || plan.joursAbsence > 0
                ? <>Aucun horaire à créer : <Resume parts={resumeDuplication(plan).slice(1)} /></>
                : 'Vous n’avez aucun horaire à créer.'}
          </span>
          <Btn onClick={onClose}>{enCours ? 'Fermer' : 'Annuler'}</Btn>
          <Btn variant="primary" onClick={valider} disabled={n === 0 || enCours}>
            {enCours ? 'Création…' : <span>Dupliquer (<span>{n}</span>)</span>}
          </Btn>
        </div>
      </div>
    </Fenetre>
  );
}
