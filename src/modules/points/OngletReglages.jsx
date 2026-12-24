import React from 'react';
import { Btn } from '../../components/ui/index.jsx';
import { st } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import { roles as ROLES, isModuleActiveForEtab } from '../moduleConfig.js';
import { Ligne, ui } from '../compte/sections/reglagesUi.jsx';
import Interrupteur from '../roles/Interrupteur.jsx';
import {
  BAREME_DEFAUT, PLAFOND_JOUR_TOTAL_MAX, PLAFOND_MAX, PLAFOND_MOIS_TOTAL_MAX, POINTS_MAX, ROLES_PARTICIPANTS,
  actionsDeLEtablissement, baremeEffectif, erreurBareme, formatPoints, libelleAction,
} from './bareme.js';
import { messageErreurPoints, pointsService } from './pointsService.js';
import { rafraichirPointsEtat } from './pointsEtat.js';

const libelleRole = (r) => ROLES[r]?.label || r || '';

// Monté par la page des réglages (Réglages > Points, plan 15, lot 2) : il a
// quitté les onglets du module.
export default function OngletReglages({ etabId, user, etat, etablissement }) {
  const [actif, setActif] = React.useState(etat.actif);
  const [roles, setRoles] = React.useState(etat.rolesParticipants || ROLES_PARTICIPANTS);
  const [bareme, setBareme] = React.useState(() => baremeEffectif(etat.bareme));
  const [plafondJour, setPlafondJour] = React.useState(String(etat.plafondJour));
  const [plafondMois, setPlafondMois] = React.useState(String(etat.plafondMois));
  const [envoi, setEnvoi] = React.useState(false);

  React.useEffect(() => { setActif(etat.actif); }, [etat.actif]);

  const basculer = async () => {
    const suivant = !actif;
    if (suivant && !window.confirm("Activer les points ici ? Seules les actions à venir rapporteront des points.")) return;
    setEnvoi(true);
    try {
      await pointsService.regler(etabId, { actif: suivant });
      await rafraichirPointsEtat(etabId, user.id);
      setActif(suivant);
      notify(suivant ? 'Les points sont activés dans votre établissement.' : 'Vous avez désactivé les points. Vos clients conservent leur solde et ne gagnent plus de nouveaux points.', 'success');
    } catch (err) {
      notify(messageErreurPoints(err), 'error');
    } finally {
      setEnvoi(false);
    }
  };

  const enregistrer = async () => {
    const erreur = erreurBareme(bareme);
    if (erreur) { notify(erreur, 'warning'); return; }
    const jour = Number(plafondJour);
    const mois = Number(plafondMois);
    if (!Number.isInteger(jour) || jour < 0 || jour > PLAFOND_JOUR_TOTAL_MAX || !Number.isInteger(mois) || mois < 0 || mois > PLAFOND_MOIS_TOTAL_MAX) {
      notify('Plafonds : 0 à 200 points par jour, 0 à 2 000 par mois.', 'warning');
      return;
    }
    setEnvoi(true);
    try {
      await pointsService.regler(etabId, { roles, bareme });
      await pointsService.reglerPlafonds(etabId, jour, mois);
      await rafraichirPointsEtat(etabId, user.id);
      notify('Vos réglages ont été enregistrés.', 'success');
    } catch (err) {
      notify(messageErreurPoints(err), 'error');
    } finally {
      setEnvoi(false);
    }
  };

  const changerBareme = (action, champ, valeur) => {
    const n = valeur === '' ? '' : Number(valeur.replace(/[^0-9]/g, ''));
    setBareme((b) => ({ ...b, [action]: { ...b[action], [champ]: n === '' ? 0 : n } }));
  };
  // Cases cochées et nombres changés, pas encore enregistrés.
  const releve = (liste, b, jour, mois) => JSON.stringify([[...liste].sort(), b, String(jour), String(mois)]);
  const change = releve(roles, bareme, plafondJour, plafondMois)
    !== releve(etat.rolesParticipants || ROLES_PARTICIPANTS, baremeEffectif(etat.bareme), etat.plafondJour, etat.plafondMois);
  const parAn = Math.min(Number(plafondMois) || 0, (Number(plafondJour) || 0) * 31) * 12;
  return (
    <div style={ui.liste}>
      <Ligne
        titre="Points de l'équipe"
        aide="Si vous désactivez les points, l’équipe ne verra plus le module. Les soldes et les commandes restent enregistrés."
      >
        <Interrupteur checked={actif} disabled={envoi} onChange={basculer} label="Allumer les points" />
      </Ligne>

      <Ligne colonne titre="Participants" aide="La direction ne gagne pas de points. Pour retirer une personne, ouvrez l’onglet Équipe du module.">
        <div className="cases">
          {ROLES_PARTICIPANTS.map((r) => (
            <label key={r}>
              <input
                type="checkbox"
                checked={roles.includes(r)}
                onChange={(e) => setRoles((liste) => (e.target.checked ? [...liste, r] : liste.filter((x) => x !== r)))}
              />
              <span>{libelleRole(r)}</span>
            </label>
          ))}
        </div>
      </Ligne>

      <Ligne colonne titre="Points par geste" aide="De 0 à 100 points par geste. À droite, le nombre maximal par jour et par personne.">
        <div className="points-bareme">
          <span style={st.label}>Geste</span>
          <span style={st.label}>Points</span>
          <span style={st.label}>Fois par jour</span>
          {actionsDeLEtablissement(etablissement, isModuleActiveForEtab).map((a) => (
            <React.Fragment key={a}>
              <span style={{ fontSize: 'var(--t2)', minWidth: 0, overflowWrap: 'anywhere' }}>{libelleAction(a)}</span>
              <input type="text" aria-label={`${libelleAction(a)}, points`} style={champNombre} inputMode="numeric" value={String(bareme[a]?.points ?? BAREME_DEFAUT[a].points)} max={POINTS_MAX} onChange={(e) => changerBareme(a, 'points', e.target.value)} />
              <input type="text" aria-label={`${libelleAction(a)}, fois par jour`} style={champNombre} inputMode="numeric" value={String(bareme[a]?.plafond ?? BAREME_DEFAUT[a].plafond)} max={PLAFOND_MAX} onChange={(e) => changerBareme(a, 'plafond', e.target.value)} />
            </React.Fragment>
          ))}
        </div>
      </Ligne>

      <Ligne colonne titre="Plafond par personne" aide="Tous gestes confondus. Au-delà, aucun point.">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px 28px' }}>
          <label style={{ ...st.section, width: 150 }}>
            <span style={st.label}>Par jour (0 à 200)</span>
            <input type="text" style={champNombre} inputMode="numeric" value={plafondJour} onChange={(e) => setPlafondJour(e.target.value.replace(/[^0-9]/g, ''))} />
          </label>
          <label style={{ ...st.section, width: 150 }}>
            <span style={st.label}>Par mois (0 à 2 000)</span>
            <input type="text" style={champNombre} inputMode="numeric" value={plafondMois} onChange={(e) => setPlafondMois(e.target.value.replace(/[^0-9]/g, ''))} />
          </label>
        </div>
        <p className="phrase">
          <span>Au plus par personne et par an :</span>{' '}
          <span data-no-translate>{formatPoints(parAn)}</span>{' '}<span>points</span>
        </p>
      </Ligne>

      <div className="regl-gestes" style={{ paddingTop: 14 }} data-brouillon={change ? '' : undefined}>
        <Btn variant="primary" onClick={enregistrer} disabled={envoi}>{envoi ? 'Enregistrement…' : 'Enregistrer'}</Btn>
        <Btn onClick={() => setBareme({ ...BAREME_DEFAUT })}>Reprendre le barème de départ</Btn>
      </div>
    </div>
  );
}

const champNombre = { ...st.champ, textAlign: 'right', fontVariantNumeric: 'tabular-nums' };
