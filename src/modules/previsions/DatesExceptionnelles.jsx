import React, { useState } from 'react';
import { Btn, Etat, Rangee } from '../../components/ui/index.jsx';
import { Fenetre, st as fst } from '../../components/ui/Fenetres.jsx';
import { useLangueAffichee } from '../../components/ui/PetitMot.jsx';
import { notify } from '../../components/toast/index.js';
import { dateEnClair, periodeEnClair } from '../../i18n/enClair.js';
import { addDays, isoDate, parseLocalDate } from '../../utils/dateHelpers.js';
import { ouvrirCompte } from '../../services/navigationService.js';
import { maisonFermee } from '../../utils/reglagesMaison.js';
import { ouvertureLe, plafondHabituel, servicesOuvertsLe } from '../../../supabase/functions/spa-mailer/joursEnLigne.js';
import { ChoixPilules } from '../compte/sections/reglagesUi.jsx';
import {
  datesExceptionnelles, dejaFerme, fermerDate, heuresPourOuvrir, ouvrirDate, retirerFermeture, retirerOuverture,
} from './datesExceptionnelles.js';
import { modifierDates } from './reservationEnLigne.js';

// ─────────────────────────────────────────────────────────────────────────────
// Réglages > Réservation en ligne : les dates qui sortent de la semaine type.
// On ouvre ou on ferme une date, toute la journée ou pour un seul service.
//
// Chaque geste s'enregistre tout de suite, sans passer par la barre
// « Enregistrer » de l'écran : une date affichée ici est une date en vigueur.
// `ligne` : les réglages enregistrés, au format de la base. Les fermetures de
// la maison figurent dans la liste ; les toucher ouvre leur écran.
// ─────────────────────────────────────────────────────────────────────────────

const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;
const JOURNEE = ['midi', 'soir'];
const nombre = (n) => <span data-no-translate="">{n}</span>;
// La date est le titre de sa ligne : « Lundi 28 décembre 2026 ».
const enTitre = (texte) => texte.charAt(0).toUpperCase() + texte.slice(1);

export default function DatesExceptionnelles({ etabId, ligne, services, avecBrunch, fermeturesMaison, aujourdhui, existe, onEcrit }) {
  const langue = useLangueAffichee();
  const [fenetre, setFenetre] = useState(null); // { sens, entree? }
  const [enCours, setEnCours] = useState(false);
  const parLaMaison = (d) => maisonFermee(fermeturesMaison, d);
  const dates = datesExceptionnelles(ligne, aujourdhui, parLaMaison);
  const periodes = (fermeturesMaison?.periodes || []).filter((p) => p.au >= aujourdhui);
  const lignes = [
    ...periodes.map((p) => ({ cle: `maison-${p.du}-${p.au}`, date: p.du, periode: p })),
    ...dates.map((x) => ({ cle: `${x.sens}-${x.date}-${(x.services || ['jour']).join('-')}`, date: x.date, entree: x })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const ouvrable = 'ouvertures_exceptionnelles' in ligne;
  const libelle = (sid) => services.find(([x]) => x === sid)?.[1] || sid;

  // Rend true quand la date est enregistrée : la fenêtre se ferme alors.
  async function ecrire(changement, message) {
    if (enCours) return false;
    setEnCours(true);
    try {
      const { error, parametres } = await modifierDates(etabId, changement);
      if (error) { notify(error, 'error'); return false; }
      onEcrit(parametres);
      notify(message, 'success');
      return true;
    } finally {
      setEnCours(false);
    }
  }

  const retirer = ({ sens, date, services: liste }) => (sens === 'ouvert'
    ? ecrire((p) => retirerOuverture(p, date, liste), 'Ouverture retirée.')
    : ecrire((p) => retirerFermeture(p, date, liste?.[0] || null), 'Fermeture retirée.'));

  // Le brunch se propose quand la maison en sert un, ou que la date en porte un.
  const proposes = services.filter(([sid]) => sid !== 'brunch' || avecBrunch || fenetre?.entree?.services.includes('brunch'));
  const commun = {
    ligne, services: proposes, aujourdhui, parLaMaison, langue, enCours, onEcrire: ecrire, onClose: () => setFenetre(null),
  };

  return (
    <section className="groupe" aria-label="Ouvertures et fermetures exceptionnelles" data-resa-dates="">
      <div className="groupe-tete">
        <h2 className="groupe-titre">Ouvertures et fermetures exceptionnelles</h2>
        {existe && (
          <div className="regl-gestes">
            {ouvrable && <Btn onClick={() => setFenetre({ sens: 'ouvert' })}>Ouvrir une date</Btn>}
            <Btn onClick={() => setFenetre({ sens: 'ferme' })}>Fermer une date</Btn>
          </div>
        )}
      </div>
      <p className="phrase" style={{ paddingTop: 0 }}>
        {existe ? (
          <>
            <span>Pour une journée, un midi ou un soir. Pour des vacances :</span>{' '}
            <button type="button" className="lien-geste resl-renvoi" onClick={() => ouvrirCompte('horaires_fermetures')}>Horaires et fermetures</button>
          </>
        ) : "Enregistrez d'abord les heures et les couverts."}
      </p>
      {lignes.length > 0 && (
        <div className="bandes">
          {lignes.map(({ cle, periode, entree }) => (periode ? (
            <Rangee
              key={cle} brut titre={enTitre(periode.du === periode.au ? dateEnClair(periode.du, langue) : periodeEnClair(periode.du, periode.au, langue))}
              detail={(
                <span className="resl-date">
                  <Etat ton="danger">Fermé</Etat>
                  {periode.motif ? <span data-no-translate="">{periode.motif}</span> : <span>Toute la journée</span>}
                </span>
              )}
              onClick={() => ouvrirCompte('horaires_fermetures')}
            />
          ) : (
            <Rangee
              key={cle} brut titre={enTitre(dateEnClair(entree.date, langue))}
              detail={<Detail entree={entree} ligne={ligne} libelle={libelle} />}
              onClick={entree.sens === 'ouvert' ? () => setFenetre({ sens: 'ouvert', entree }) : null}
              geste={<Btn onClick={() => retirer(entree)} disabled={enCours}>Retirer</Btn>}
            />
          )))}
        </div>
      )}
      {fenetre?.sens === 'ferme' && <FenetreFermer {...commun} />}
      {fenetre?.sens === 'ouvert' && <FenetreOuvrir key={fenetre.entree?.date || 'neuve'} entree={fenetre.entree} {...commun} />}
    </section>
  );
}

function Detail({ entree, ligne, libelle }) {
  if (entree.sens === 'ferme') {
    return (
      <span className="resl-date">
        <Etat ton="danger">Fermé</Etat>
        <span>{entree.services ? libelle(entree.services[0]) : 'Toute la journée'}</span>
      </span>
    );
  }
  return (
    <span className="resl-date">
      <Etat ton="success">Ouvert</Etat>
      {entree.services.map((sid) => {
        const { de, a, couverts } = ouvertureLe(ligne.ouvertures_exceptionnelles, entree.date, sid);
        return (
          <span key={sid} className="resl-date-service">
            <span>{libelle(sid)}</span> {nombre(de)} à {nombre(a)}
            {couverts != null && <>, {nombre(couverts)} <span>{couverts > 1 ? 'couverts' : 'couvert'}</span></>}
          </span>
        );
      })}
    </span>
  );
}

// La date, puis le moment : la journée entière, ou un seul service.
function DateEtMoment({ date, onDate, moment, onMoment, services, aujourdhui }) {
  return (
    <>
      <label style={{ ...fst.section, maxWidth: 220 }}>
        <span style={fst.label}>Date</span>
        <input type="date" min={aujourdhui} value={date} onChange={(e) => onDate(e.target.value)} style={fst.champ} />
      </label>
      <div style={fst.section}>
        <span style={fst.label}>Moment</span>
        <ChoixPilules
          label="Moment" valeur={moment} onChange={onMoment}
          options={[{ id: 'jour', label: 'Toute la journée' }, ...services.map(([sid, nom]) => ({ id: sid, label: nom }))]}
        />
      </div>
    </>
  );
}

function FenetreFermer({ ligne, services, aujourdhui, enCours, onEcrire, onClose }) {
  const [date, setDate] = useState('');
  const [moment, setMoment] = useState('jour');
  const service = moment === 'jour' ? null : moment;
  const valide = Boolean(date) && date >= aujourdhui;
  const deja = valide && dejaFerme(ligne, date, service);
  async function enregistrer() {
    if (await onEcrire((p) => fermerDate(p, date, service), 'Fermeture enregistrée.')) onClose();
  }
  return (
    <Fenetre
      id="resa-fermeture" titre="Fermeture exceptionnelle" largeur={520} onClose={onClose}
      pied={(
        <>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" disabled={!valide || deja || enCours} onClick={enregistrer}>Enregistrer</Btn>
        </>
      )}
    >
      <DateEtMoment date={date} onDate={setDate} moment={moment} onMoment={setMoment} services={services} aujourdhui={aujourdhui} />
      {deja && <p className="phrase" role="status" style={{ padding: 0 }}>Déjà fermé en ligne à cette date.</p>}
      <p style={fst.remarque}>Les réservations déjà prises restent valables.</p>
    </Fenetre>
  );
}

function FenetreOuvrir({ entree, ligne, services, aujourdhui, parLaMaison, langue, enCours, onEcrire, onClose }) {
  const [date, setDate] = useState(entree?.date || '');
  const [moment, setMoment] = useState(() => (!entree || entree.services.length > 1 ? 'jour' : entree.services[0]));
  // Ce que l'utilisateur a saisi ; le reste suit les heures habituelles.
  const [saisies, setSaisies] = useState(() => Object.fromEntries((entree?.services || []).map((sid) => {
    const { de, a, couverts } = ouvertureLe(ligne.ouvertures_exceptionnelles, entree.date, sid);
    return [sid, { de, a, couverts: couverts == null ? '' : String(couverts) }];
  })));
  const choisis = services.filter(([sid]) => (moment === 'jour' ? JOURNEE.includes(sid) : sid === moment));
  const valeurs = (sid, defaut) => ({ couverts: '', ...heuresPourOuvrir(ligne, date, sid, defaut), ...saisies[sid] });
  const saisir = (sid, champ, v) => setSaisies((x) => ({ ...x, [sid]: { ...x[sid], [champ]: v } }));

  const plages = choisis.map(([sid, , defaut]) => [sid, valeurs(sid, defaut)]);
  const incoherent = plages.some(([, v]) => HEURE.test(v.de) && HEURE.test(v.a) && v.de > v.a);
  const complet = plages.every(([, v]) => HEURE.test(v.de) && HEURE.test(v.a)
    && (v.couverts === '' || (Number.isInteger(Number(v.couverts)) && Number(v.couverts) >= 1 && Number(v.couverts) <= 2000)));
  const valide = Boolean(date) && date >= aujourdhui;
  const dejaOuvert = valide && !entree && servicesOuvertsLe(ligne, date).some((x) => choisis.some(([sid]) => sid === x.service));
  const dernierJour = isoDate(addDays(parseLocalDate(aujourdhui), Number(ligne.horizon_jours) || 60));

  async function enregistrer() {
    const ouvertures = Object.fromEntries(plages.map(([sid, v]) => [sid, {
      de: v.de, a: v.a, couverts: v.couverts === '' ? null : Number(v.couverts),
    }]));
    const ancienne = entree ? { date: entree.date, services: entree.services } : null;
    if (await onEcrire((p) => ouvrirDate(p, date, ouvertures, ancienne), 'Ouverture enregistrée.')) onClose();
  }

  return (
    <Fenetre
      id="resa-ouverture" titre="Ouverture exceptionnelle" largeur={520} onClose={onClose}
      pied={(
        <>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" disabled={!valide || !complet || incoherent || enCours} onClick={enregistrer}>Enregistrer</Btn>
        </>
      )}
    >
      <DateEtMoment date={date} onDate={setDate} moment={moment} onMoment={setMoment} services={services} aujourdhui={aujourdhui} />
      {choisis.map(([sid, nom, defaut]) => {
        const v = valeurs(sid, defaut);
        return (
          <div key={sid} role="group" aria-label={nom} style={fst.section}>
            {choisis.length > 1 && <b className="resl-service">{nom}</b>}
            <div className="resl-champs">
              <label style={fst.section}>
                <span style={fst.label}>Première arrivée</span>
                <input type="time" step="60" value={v.de} onChange={(e) => saisir(sid, 'de', e.target.value)} style={fst.champ} />
              </label>
              <label style={fst.section}>
                <span style={fst.label}>Dernière arrivée</span>
                <input type="time" step="60" value={v.a} onChange={(e) => saisir(sid, 'a', e.target.value)} style={fst.champ} />
              </label>
              <label style={fst.section}>
                <span style={fst.label}>Couverts au plus</span>
                <input
                  type="number" min="1" max="2000" inputMode="numeric" value={v.couverts}
                  placeholder={String((date ? plafondHabituel(ligne, date, sid) : ligne.capacite_service) || '')}
                  onChange={(e) => saisir(sid, 'couverts', e.target.value)} style={fst.champ}
                />
              </label>
            </div>
          </div>
        );
      })}
      {incoherent && <p className="phrase" data-ton="danger" role="alert" style={{ padding: 0 }}>La dernière arrivée est avant la première.</p>}
      {valide && parLaMaison(date) && <p style={fst.remarque}>Votre maison est fermée ce jour-là. Les clients pourront quand même réserver.</p>}
      {dejaOuvert && <p style={fst.remarque}>Déjà ouvert à cette date. Ces heures remplacent les heures habituelles.</p>}
      {valide && date > dernierJour && (
        <p style={fst.remarque}>
          <span>Les clients pourront réserver à partir de cette date :</span>{' '}
          <span data-no-translate="">{dateEnClair(isoDate(addDays(parseLocalDate(date), -(Number(ligne.horizon_jours) || 60))), langue)}</span>
        </p>
      )}
    </Fenetre>
  );
}
