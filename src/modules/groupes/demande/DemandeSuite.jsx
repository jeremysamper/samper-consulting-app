import { useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { Btn } from '../../../components/ui/index.jsx';
import { BoutonActions, Choix, Fenetre, Options, st } from '../../../components/ui/Fenetres.jsx';
import { lienGmail } from '../facturation/documents.js';
import { lienSms } from '../../caisse/bonsCadeaux/codeBon.js';
import { notify } from '../../../components/toast/index.js';
import { zurichAjouterJours } from '../../../utils/zurichTime.js';
import { estFixe, MOTIFS_PERDUE } from './demande.js';
import { jourSemaine, NOMS_JOURS } from './jours.js';
import { ecrireEmail, ecrireSms } from './messages.js';
import { Champ, Liste, Mots } from './piecesDemande.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// La fin d'un appel : confirmer le groupe, garder la date, fixer un rendez-vous,
// rappeler, ou classer la demande. L'écran propose la suite la plus probable sur
// son bouton plein, les autres sont dans le menu d'à côté.
// ─────────────────────────────────────────────────────────────────────────────

const dateCourte = (iso) => `${iso.slice(8)}.${iso.slice(5, 7)}`;

// « aujourd'hui », « demain », « lundi », ou « 12.01 ».
export function JourProche({ date, aujourdhui }) {
  if (date === aujourdhui) return <span>aujourd&apos;hui</span>;
  if (date === zurichAjouterJours(aujourdhui, 1)) return <span>demain</span>;
  if (date > aujourdhui && date < zurichAjouterJours(aujourdhui, 7)) return <span>{NOMS_JOURS[jourSemaine(date) - 1]}</span>;
  return <span data-no-translate="">{dateCourte(date)}</span>;
}

// Un rappel ou un rendez-vous : « Rappeler lundi 14:00 », « Rendez-vous demain
// 10:00 ».
export function Moment({ mot, date, heure, aujourdhui }) {
  return <span><span>{mot}</span> <JourProche date={date} aujourdhui={aujourdhui} />{heure && <> <span data-no-translate="">{heure}</span></>}</span>;
}

function LibelleSuite({ vigueur, plusieurs, aujourdhui }) {
  if (vigueur.suite === 'confirmee') return <span>Confirmer le groupe</span>;
  if (vigueur.suite === 'option') return <span><span>{plusieurs ? "Garder les dates jusqu'au" : "Garder la date jusqu'au"}</span> <span data-no-translate="">{dateCourte(vigueur.date)}</span></span>;
  return <Moment mot={vigueur.rdv ? 'Rendez-vous' : 'Rappeler'} date={vigueur.date} heure={vigueur.heure} aujourdhui={aujourdhui} />;
}

const DELAIS = [{ id: 3, label: '3 jours' }, { id: 7, label: '1 semaine' }, { id: 14, label: '2 semaines' }, { id: 30, label: '1 mois' }];

function FenetreGarder({ depart, plusieurs, aujourdhui, onValider, onClose }) {
  const [date, setDate] = useState(depart);
  const delai = DELAIS.find((x) => zurichAjouterJours(aujourdhui, x.id) === date)?.id ?? null;
  return (
    <Fenetre
      id="demande-garder" titre={plusieurs ? 'Garder les dates' : 'Garder la date'} onClose={onClose} largeur={440}
      pied={<Btn variant="primary" disabled={!date} onClick={() => onValider({ date })}>{date ? <span><span>Garder jusqu’au</span> <span data-no-translate="">{dateCourte(date)}</span></span> : 'Garder'}</Btn>}
    >
      <Mots libelle="Délai" choix={DELAIS} valeur={delai} vidable={false} onChange={(n) => setDate(zurichAjouterJours(aujourdhui, n))} />
      <Champ nom="Jusqu'au"><input type="date" className="dmg-champ" value={date || ''} min={aujourdhui} onChange={(e) => setDate(e.target.value)} /></Champ>
    </Fenetre>
  );
}

// Rappeler le client, ou le recevoir : un jour et une heure.
function FenetreMoment({ rdv, depart, aujourdhui, onValider, onClose }) {
  const [date, setDate] = useState(depart.date || aujourdhui);
  const [heure, setHeure] = useState(depart.heure || '');
  const lundi = zurichAjouterJours(aujourdhui, 8 - jourSemaine(aujourdhui));
  const jours = [{ id: aujourdhui, label: "Aujourd'hui" }, { id: zurichAjouterJours(aujourdhui, 1), label: 'Demain' }];
  if (!jours.some((x) => x.id === lundi)) jours.push({ id: lundi, label: 'Lundi' });
  return (
    <Fenetre
      id="demande-moment" titre={rdv ? 'Rendez-vous avec le client' : 'Rappeler le client'} onClose={onClose} largeur={440}
      pied={<Btn variant="primary" disabled={!date} onClick={() => onValider({ date, heure, rdv })}>{rdv ? 'Noter le rendez-vous' : 'Noter le rappel'}</Btn>}
    >
      <Mots libelle="Jour" choix={jours} valeur={date} vidable={false} onChange={setDate} />
      <div className="dmg-ligne">
        <Champ nom="Date"><input type="date" className="dmg-champ dmg-champ--date" value={date} min={aujourdhui} onChange={(e) => setDate(e.target.value)} /></Champ>
        <Champ nom="Heure"><input type="time" className="dmg-champ dmg-champ--heure" value={heure} onChange={(e) => setHeure(e.target.value)} /></Champ>
      </div>
    </Fenetre>
  );
}

function FenetreClasser({ onValider, onClose }) {
  const [motif, setMotif] = useState('');
  return (
    <Fenetre
      id="demande-classer" titre="Sans suite" onClose={onClose} largeur={440}
      pied={<Btn variant="primary" onClick={() => onValider({ motif })}>Classer la demande</Btn>}
    >
      <Options nom="Raison" valeur={motif} onChange={setMotif} options={MOTIFS_PERDUE.map((m) => ({ v: m, label: m }))} />
    </Fenetre>
  );
}

// Ouvrir le message dans le geste, avant toute attente : sinon le navigateur le
// bloque.
export function ouvrirEmail(d, contexte) {
  const w = window.open(lienGmail(ecrireEmail(d, contexte)), '_blank');
  if (w) w.opener = null;
  else notify("Le navigateur a bloqué l’ouverture de Gmail : autorisez les fenêtres pour cette page.", 'warning');
}
export const ouvrirSms = (d, contexte) => { window.location.href = lienSms(d.telephone, ecrireSms(d, contexte)); };

export default function DemandeSuite({ d, bilan, vigueur, aujourdhui, vide, enCours, supprimable, onConfirmer, onGarder, onRappeler, onClasser, onSupprimer }) {
  const [fenetre, setFenetre] = useState(null);
  const fermer = () => setFenetre(null);
  const agir = { confirmee: onConfirmer, option: () => onGarder({ date: vigueur.date }), a_rappeler: () => onRappeler({ date: vigueur.date, heure: vigueur.heure, rdv: vigueur.rdv }) };
  const plusieurs = d.dates.length > 1 || Boolean(d.dates[0]?.fin);
  // Ce qui est déjà noté se corrige : la fenêtre s'ouvre dessus.
  const note = (statut, rdv = false) => (d.statut === statut && Boolean(d.rdv) === rdv && d.echeanceDate >= aujourdhui ? { date: d.echeanceDate, heure: d.echeanceHeure } : null);
  const propose = (rdv) => note('a_rappeler', rdv) || (vigueur.suite === 'a_rappeler' && vigueur.rdv === rdv ? vigueur : { date: zurichAjouterJours(aujourdhui, 1) });
  return (
    <div className="barre-bas dmg-barre">
      <div className="dmg-bilan">{bilan}</div>
      {!vide && (
        <BoutonActions
          id="demande-suite" label={<MoreHorizontal size={22} strokeWidth={1.75} aria-hidden="true" />} ariaLabel="Autre suite" className="picto" titre="Suite à donner"
          sections={[{ items: [
            vigueur.suite === 'confirmee' ? null : { titre: 'Confirmer le groupe', detail: 'Ajout au calendrier et aux réservations.', onClick: onConfirmer },
            d.dates.length ? { titre: plusieurs ? 'Garder les dates' : 'Garder la date', detail: "Jusqu’au jour de votre choix.", onClick: () => setFenetre('garder') } : null,
            { titre: note('a_rappeler', true) ? 'Changer le rendez-vous' : 'Fixer un rendez-vous', detail: 'Visite ou dégustation.', onClick: () => setFenetre('rdv') },
            { titre: 'Rappeler le client', detail: "Au jour et à l’heure de votre choix.", onClick: () => setFenetre('rappeler') },
            { titre: 'Sans suite', detail: 'Retire la demande de la liste.', onClick: () => setFenetre('classer') },
          ] }, { items: [supprimable ? { titre: 'Supprimer la demande', danger: true, onClick: onSupprimer } : null] }]}
        />
      )}
      <Btn variant="primary" data-tuto="demande-confirmer" disabled={vide || enCours} onClick={agir[vigueur.suite]}>
        {vide ? 'Confirmer le groupe' : <LibelleSuite vigueur={vigueur} plusieurs={plusieurs} aujourdhui={aujourdhui} />}
      </Btn>
      {fenetre === 'garder' && <FenetreGarder plusieurs={plusieurs} depart={note('option')?.date || (vigueur.suite === 'option' ? vigueur.date : zurichAjouterJours(aujourdhui, 7))} aujourdhui={aujourdhui} onClose={fermer} onValider={(v) => { fermer(); onGarder(v); }} />}
      {(fenetre === 'rappeler' || fenetre === 'rdv') && <FenetreMoment rdv={fenetre === 'rdv'} depart={propose(fenetre === 'rdv')} aujourdhui={aujourdhui} onClose={fermer} onValider={(v) => { fermer(); onRappeler(v); }} />}
      {fenetre === 'classer' && <FenetreClasser onClose={fermer} onValider={(v) => { fermer(); onClasser(v); }} />}
    </div>
  );
}

// Ce qui se fait dans la foulée, quand le client attend sa réponse. `fin` :
// { suite, d, groupe, aRevoir }, ce que le changement d'un groupe laisse à revoir
// (changement.js).
const TITRES_FIN = { confirmee: 'Groupe confirmé', rdv: 'Rendez-vous noté', perdue: 'Demande classée', change: 'Changement enregistré', annulee: 'Le groupe a été annulé.', reportee: 'Groupe reporté' };
const RIEN = { choix: null, devis: [], factures: [], tables: [], relire: false };
export function FenetreEnsuite({ fin, contexte, onDevis, onFiche, onChoix, onRevoirDevis, onFacture, onClose }) {
  const { d, groupe } = fin;
  const { choix, devis, factures, tables, relire } = { ...RIEN, ...fin.aRevoir };
  return (
    <Fenetre
      id="demande-ensuite" largeur={440} onClose={onClose}
      titre={TITRES_FIN[fin.suite] || <span><span>Date gardée jusqu&apos;au</span> <span data-no-translate="">{dateCourte(d.echeanceDate)}</span></span>}
      pied={<Btn variant="primary" onClick={onClose}>Terminé</Btn>}
    >
      <div style={st.section}>
        {d.email && <Choix titre="Envoyer un e-mail" detail={<span data-no-translate="">{d.email}</span>} onClick={() => ouvrirEmail(d, contexte)} />}
        {d.telephone && !estFixe(d.telephone) && <Choix titre="Envoyer un SMS" detail={<span data-no-translate="">{d.telephone}</span>} onClick={() => ouvrirSms(d, contexte)} />}
        {choix && (
          <Choix
            titre="Revoir les plats choisis" onClick={() => onChoix(groupe)}
            detail={choix.assiettes
              ? <><span data-no-translate="">{choix.assiettes}</span> <span>assiettes prévues pour</span> <span data-no-translate="">{choix.convives}</span> <span>convives</span></>
              : choix.plats ? <><span>Hors saison</span> : <Liste de={choix.plats} /></> : 'Cochez les plats que vous souhaitez proposer dans ce menu.'}
          />
        )}
        {devis.map((x) => <Choix key={x.id} titre={x.statut === 'accepte' ? 'Revoir le devis accepté' : 'Mettre à jour le devis'} detail={<span data-no-translate="">{x.numero}</span>} onClick={() => onRevoirDevis(x, groupe)} />)}
        {factures.map((f) => <Choix key={f.id} titre={f.statut === 'prevue' ? 'Vérifier la facture prévue' : 'Vérifier la facture'} detail={f.numero ? <span data-no-translate="">{f.numero}</span> : f.libelle} onClick={() => onFacture(f)} />)}
        {onDevis && fin.suite !== 'perdue' && !devis.length && <Choix titre="Créer un devis" detail="Rempli avec la demande." onClick={onDevis} />}
        {onFiche && <Choix titre="Ouvrir la fiche du groupe" detail="Menu, choix des plats, allergies." onClick={onFiche} />}
      </div>
      {(tables.length > 0 || relire) && (
        <ul className="dmg-rappels">
          {tables.length > 0 && <li><span>{tables.length > 1 ? 'Tables à vérifier dans les réservations' : 'Table à vérifier dans les réservations'}</span> : <span data-no-translate="">{tables.join(', ')}</span></li>}
          {relire && <li>La brigade doit relire la fiche.</li>}
        </ul>
      )}
    </Fenetre>
  );
}
