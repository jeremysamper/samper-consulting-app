import { useState } from 'react';
import { ChevronDown, ChevronRight, GripVertical } from 'lucide-react';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { Btn } from '../../components/ui/index.jsx';
import { readText, writeText, UI_STORAGE_KEYS } from '../../utils/storage.js';
import { metaStatut } from './statutsReservation.js';
import { enRetard, hhmm, minutesDe } from '../salle/planTemps.js';
import { allergiesDe } from './PlanTable.jsx';
import { grouperParQuart, estTerminee } from './listeParHeure.js';

// ────────────────────────────────────────────────────────────────────────────
// La colonne des réservations du service, à côté du plan de salle.
//
// Deux ordres, au choix de l'hôte et gardés sur l'appareil (22.11.2026) :
//   - par heure (d'origine) : un groupe par quart d'heure d'arrivée, avec ses
//     couverts et une barre qui montre le rythme des arrivées ; le quart
//     d'heure en cours est marqué. En tête, ce qui reste à confirmer et à
//     placer, en compte ;
//   - par état : ce qui reste à confirmer, ce qui reste à placer, qui est
//     attendu (et qui est en retard), qui est à table.
// Dans les deux, les partis et les no-shows sont repliés en bas. Chaque groupe
// est un bandeau, un ton sur deux (planSalle.css).
//
// Toucher une ligne la choisit : sa table s'allume sur le plan. Une
// réservation sans table se place alors au toucher d'une table (les tables
// qui conviennent sont en pointillés). Chaque ligne porte un seul bouton :
// la table proposée pour celles à placer, « Arrivé » pour les attendues,
// « Parti » pour celles à table. La poignée garde le glisser sur le plan, à
// la souris et sur tablette.
// ────────────────────────────────────────────────────────────────────────────

const N = ({ children, ...reste }) => <span data-no-translate="" {...reste}>{children}</span>;
const couverts = (liste) => liste.reduce((s, r) => s + (Number(r.nb_couverts) || 0), 0);
const duree = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`);
const Couverts = ({ n }) => <><N>{n}</N> <span>{n > 1 ? 'couverts' : 'couvert'}</span></>;

// quart : l'heure écrite en tête du groupe ; la ligne ne la répète pas.
function Ligne({
  resa, tables, minute, canEdit, glisser, choisie, enCours, proposition, quart = null,
  onChoisir, onPointerDownResa, onPlacer, onStatut, onTraiter,
}) {
  const statut = resa.statut || 'confirme';
  const retard = enRetard(resa, minute);
  const placee = tables.length > 0;
  const termine = statut === 'parti' || statut === 'no_show';
  const allergies = allergiesDe(resa);
  const tags = (Array.isArray(resa.reservation_tags) ? resa.reservation_tags : [])
    .filter((t) => t.type_tag !== 'allergene' && t.valeur).map((t) => String(t.valeur).replace(/_/g, ' '));
  const heure = minutesDe(resa.heure_arrivee) ?? 0;
  const agir = (geste) => (e) => { e.stopPropagation(); geste(); };

  let action = null;
  if (canEdit && statut === 'demande' && onTraiter) action = <Btn variant="success" onClick={agir(() => onTraiter(resa, 'confirmation'))}>Confirmer</Btn>;
  else if (canEdit && !placee && !termine && proposition) action = <Btn title="Placer à la table proposée" onClick={agir(() => onPlacer(resa))}><span><span>Placer en</span> <N>{proposition}</N></span></Btn>;
  else if (canEdit && statut === 'confirme' && onStatut) action = <Btn variant="success" onClick={agir(() => onStatut(resa, 'arrive'))}>Arrivé</Btn>;
  else if (canEdit && statut === 'arrive' && onStatut) action = <Btn onClick={agir(() => onStatut(resa, 'parti'))}>Parti</Btn>;

  return (
    <div className="plan-ligne" data-plan-ligne={resa.id} data-choisie={choisie ? '' : undefined} data-etat={statut} style={enCours ? { opacity: 0.4 } : undefined}>
      {canEdit && glisser && !termine && (
        <span
          className="plan-ligne-poignee" data-plan-poignee={resa.id} aria-hidden="true"
          onPointerDown={(e) => onPointerDownResa(e, resa)}
          title={placee ? 'Glisser sur une autre table pour agrandir la tablée' : 'Glisser sur une table'}
        >
          <GripVertical size={16} strokeWidth={2} />
        </span>
      )}
      <button type="button" className="plan-ligne-corps" onClick={() => onChoisir(resa)} aria-pressed={choisie}>
        <span className="plan-ligne-titre">
          {heure !== quart && <N className="plan-ligne-heure" data-retard={retard ? '' : undefined}>{hhmm(heure)}</N>}
          <N className="plan-ligne-nom">{resa.nom}</N>
          <span className="plan-ligne-nb"><N>{resa.nb_couverts}</N> <span>couv.</span></span>
        </span>
        <span className="plan-ligne-details">
          {placee && <strong><span>Table</span> <N>{tables.join(' + ')}</N></strong>}
          {!placee && <span>{termine ? metaStatut(statut).label : 'À placer'}</span>}
          {retard > 0 && <strong data-ton="warning"><span>retard</span> <N>{duree(retard)}</N></strong>}
          {allergies.length > 0 && <strong data-ton="danger">{allergies.join(', ')}</strong>}
          {resa.passeport_gourmand && <strong data-ton="success">Passeport gourmand</strong>}
          {resa.est_groupe && <span>groupe</span>}
          {tags.length > 0 && <span>{tags.join(', ')}</span>}
        </span>
        {resa.notes_libres && <N className="plan-ligne-note">{resa.notes_libres}</N>}
      </button>
      {action}
    </div>
  );
}

function Section({ titre, liste, ton, children }) {
  return (
    <section className="plan-groupe">
      <h3 className="plan-groupe-tete" data-ton={ton}>
        <span>{titre}</span>
        <N className="plan-groupe-n">{liste.length}</N>
        <span className="plan-groupe-couverts"><Couverts n={couverts(liste)} /></span>
      </h3>
      {children}
    </section>
  );
}

const ORDRES = [{ id: 'heure', label: 'Par heure' }, { id: 'etat', label: 'Par état' }];
const lireOrdre = () => (readText(UI_STORAGE_KEYS.resaListeOrdre, 'heure') === 'etat' ? 'etat' : 'heure');

export default function PlanListe({
  resas, tablesParResa, minute, canEdit, glisser = true, choisieId = null, dragResaId = null, retraitPossible = false,
  propositions = new Map(), onChoisir, onPointerDownResa, onPlacer, onStatut, onTraiter,
}) {
  const [voirTermines, setVoirTermines] = useState(false);
  const [ordre, setOrdre] = useState(lireOrdre);
  const changerOrdre = (id) => { setOrdre(id); writeText(UI_STORAGE_KEYS.resaListeOrdre, id); };
  const placee = (r) => (tablesParResa.get(r.id) || []).length > 0;
  const demandes = resas.filter((r) => r.statut === 'demande');
  const aPlacer = resas.filter((r) => !estTerminee(r) && r.statut !== 'demande' && !placee(r));
  const attendus = resas.filter((r) => (r.statut || 'confirme') === 'confirme' && placee(r));
  const aTable = resas.filter((r) => r.statut === 'arrive' && placee(r));
  const termines = resas.filter(estTerminee);

  const ligne = (r, quart = null) => (
    <Ligne
      key={r.id}
      resa={r}
      quart={quart}
      tables={tablesParResa.get(r.id) || []}
      minute={minute}
      canEdit={canEdit}
      glisser={glisser}
      choisie={choisieId === r.id}
      enCours={dragResaId === r.id}
      proposition={propositions.get(r.id) || null}
      onChoisir={onChoisir}
      onPointerDownResa={onPointerDownResa}
      onPlacer={onPlacer}
      onStatut={onStatut}
      onTraiter={onTraiter}
    />
  );
  const lignes = (liste) => liste.map((r) => ligne(r));

  return (
    <>
      {retraitPossible && <p className="plan-retrait">Lâchez ici pour retirer du plan</p>}
      {resas.length === 0 && <p className="phrase plan-liste-vide">Aucune réservation sur ce service.</p>}
      {resas.length > 0 && (
        <div className="plan-liste-tete">
          <SegmentedTabs size="sm" tabs={ORDRES} active={ordre} onChange={changerOrdre} deroulant={false} />
          {ordre === 'heure' && (demandes.length > 0 || aPlacer.length > 0) && (
            <span className="plan-liste-reste">
              {demandes.length > 0 && <strong data-ton="warning"><N>{demandes.length}</N> <span>à confirmer</span></strong>}
              {aPlacer.length > 0 && <strong><N>{aPlacer.length}</N> <span>à placer</span></strong>}
            </span>
          )}
        </div>
      )}
      {ordre === 'heure' && grouperParQuart(resas, minute).map((g) => (
        <section key={g.debut ?? 'sans'} className="plan-groupe" data-plan-quart={g.debut ?? 'sans'}>
          {/* L'heure, la barre du rythme (part du quart d'heure le plus chargé
              du service), les couverts. */}
          <h3 className="plan-groupe-tete" data-encours={g.encours ? '' : undefined}>
            {g.debut == null ? <span>Sans heure</span> : <N className="plan-groupe-heure">{hhmm(g.debut)}</N>}
            <span className="plan-rythme" aria-hidden="true"><span style={{ width: `${Math.max(4, Math.round(g.part * 100))}%` }} /></span>
            <span className="plan-groupe-couverts"><Couverts n={g.couverts} /></span>
          </h3>
          {g.resas.map((r) => ligne(r, g.debut))}
        </section>
      ))}
      {ordre === 'etat' && demandes.length > 0 && <Section titre="À confirmer" liste={demandes} ton="warning">{lignes(demandes)}</Section>}
      {ordre === 'etat' && aPlacer.length > 0 && <Section titre="À placer" liste={aPlacer}>{lignes(aPlacer)}</Section>}
      {ordre === 'etat' && attendus.length > 0 && <Section titre="Attendus" liste={attendus}>{lignes(attendus)}</Section>}
      {ordre === 'etat' && aTable.length > 0 && <Section titre="À table" liste={aTable}>{lignes(aTable)}</Section>}
      {termines.length > 0 && (
        <section className="plan-groupe">
          <button type="button" className="plan-termines" onClick={() => setVoirTermines((v) => !v)} aria-expanded={voirTermines}>
            {voirTermines ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
            <span>Partis et no-shows</span>
            <N className="plan-groupe-n">{termines.length}</N>
          </button>
          {voirTermines && lignes(termines)}
        </section>
      )}
    </>
  );
}
