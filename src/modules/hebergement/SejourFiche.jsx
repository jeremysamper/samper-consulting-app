import React from 'react';
import { Btn } from '../../components/ui/index.jsx';
import { Fenetre, st } from '../../components/ui/Fenetres.jsx';
import { Champ, DuAu, Puce, h } from './hotelUi.jsx';
import { chambreProposee } from './checkin.js';
import InscriptionsSejour from '../activites/InscriptionsSejour.jsx';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { BlocVigilances } from '../../components/vigilance/Vigilance.jsx';
import { ETATS_ALLERGIES, estAlimentaire, libelleEtatAllergies } from '../../components/vigilance/vigilances.js';
import {
  PENSIONS, STATUTS_SEJOUR, chf, dateCourte, libelleDe, personnes, sejourEnConflit, tonDe, trierChambres,
} from './hotelData.js';

// ─────────────────────────────────────────────────────────────────────────────
// Fiche d'un séjour : ce qu'il faut savoir d'un coup d'œil, puis les gestes du
// jour (affecter une chambre, check-in, check-out, no-show, annuler, modifier).
// Les gestes ne s'affichent qu'avec le droit « Modifier » d'Hébergement ; la
// base les refuse de même (RLS sejours_update). Le check-out remet la chambre
// « à faire » : c'est le module qui le fait (onCheckOut), et le journal des
// étages le note par déclencheur.
//
// Lot 4 de la refonte : les points de vigilance du séjour et l'étape
// « allergies demandées ». Le check-in attend une réponse (aucune allergie,
// allergies déclarées ou refus de répondre) ; une allergie déclarée s'écrit
// en vigilance, que la cuisine et la salle lisent.
// ─────────────────────────────────────────────────────────────────────────────

export default function SejourFiche({ sejour, chambres, sejours, hotes = [], tarifs = [], forfaits = [], restaurant = null, note = null, activites = null, onNote, onOccupants, onLierHote, onCreerHote, aujourdhui, peutGerer, onModifier, onAffecter, onStatut, onCheckOut, onClose, onOuvrirSejour = null, vigilances = null, onAllergies = null }) {
  const s = sejour;
  // Lot 6b : un séjour prévu sans chambre se voit proposer une chambre libre
  // (catégorie du tarif, prête d'abord) : le check-in l'affecte en un toucher.
  const proposee = React.useMemo(
    () => (s.statut === 'prevu' && !s.chambreId ? chambreProposee(chambres, sejours, s, tarifs.find((t) => t.id === s.tarifId) || null) : null),
    [chambres, sejours, s, tarifs],
  );
  const [chambreId, setChambreId] = React.useState(s.chambreId || proposee?.id || '');
  const [erreur, setErreur] = React.useState('');
  const [enCours, setEnCours] = React.useState('');
  React.useEffect(() => { setChambreId(s.chambreId || proposee?.id || ''); }, [s.chambreId, proposee?.id]);

  const chambre = chambres.find((c) => c.id === s.chambreId) || null;
  const chambreChoisie = chambres.find((c) => c.id === chambreId) || null;
  const chambresTriees = trierChambres(chambres.filter((c) => c.actif || c.id === s.chambreId));
  const libre = (c) => !sejourEnConflit(sejours, { ...s, chambreId: c.id });
  const occupe = s.statut === 'prevu' || s.statut === 'en_maison';

  const lancer = async (nom, action) => {
    setErreur('');
    setEnCours(nom);
    const res = await action();
    setEnCours('');
    if (res?.error) setErreur(res.error);
    else if (res?.fermer) onClose();
  };

  const affecter = () => lancer('affecter', async () => {
    const cible = chambreId || null;
    if (cible) {
      const conflit = sejourEnConflit(sejours, { ...s, chambreId: cible });
      if (conflit) return { error: `Chambre déjà prise du ${dateCourte(conflit.arrivee)} au ${dateCourte(conflit.depart)} (${conflit.nomHote}).` };
    }
    return onAffecter(s, cible);
  });

  // Le check-in affecte d'abord la chambre choisie (ou proposée) si elle
  // n'est pas encore celle du séjour, puis passe le séjour en maison.
  const checkIn = () => lancer('check_in', async () => {
    const cible = chambreId || s.chambreId || null;
    if (!cible) return { error: 'Choisissez une chambre avant le check-in.' };
    if (s.allergiesEtat === null) return { error: 'Avant l’arrivée, demandez les allergies et les régimes. Notez la réponse, y compris un refus de répondre.' };
    if (cible !== s.chambreId) {
      const conflit = sejourEnConflit(sejours, { ...s, chambreId: cible });
      if (conflit) return { error: `Chambre déjà prise du ${dateCourte(conflit.arrivee)} au ${dateCourte(conflit.depart)} (${conflit.nomHote}).` };
      const res = await onAffecter(s, cible);
      if (res?.error) return res;
    }
    return onStatut(s, 'en_maison');
  });

  // Allergies déclarées sans vigilance alimentaire : la fenêtre s'ouvre pour
  // l'écrire tout de suite.
  const choisirAllergies = (etat) => lancer('allergies', async () => {
    if (etat === s.allergiesEtat) return null;
    const res = await onAllergies(s, etat);
    if (!res?.error && etat === 'declarees' && vigilances?.onAjouter && !vigilances.liste.some(estAlimentaire)) vigilances.onAjouter('allergie_alimentaire');
    return res;
  });

  const ligne = (label, valeur, brut = false) => (
    <div key={label} style={f.ligne}>
      <span style={f.label}>{label}</span>
      <span style={f.valeur} data-no-translate={brut ? '' : undefined}>{valeur}</span>
    </div>
  );

  return (
    <Fenetre
      id="sejour-fiche"
      titre={<span data-no-translate>{s.nomHote}</span>}
      sousTitre={<DuAu du={s.arrivee} au={s.depart} />}
      onClose={onClose}
      largeur={560}
      pied={peutGerer ? (
        <>
          {occupe && (
            <Btn variant="danger" style={{ marginRight: 'auto' }} onClick={() => lancer('annuler', () => onStatut(s, 'annule').then((r) => ({ ...r, fermer: !r?.error })))} disabled={!!enCours}>
              Annuler le séjour
            </Btn>
          )}
          <button type="button" style={st.secondaire} onClick={() => onModifier(s)} disabled={!!enCours}>Modifier</button>
          {s.statut === 'prevu' && (
            <button type="button" style={st.secondaire} onClick={() => lancer('no_show', () => onStatut(s, 'no_show').then((r) => ({ ...r, fermer: !r?.error })))} disabled={!!enCours}>
              No-show
            </button>
          )}
          {s.statut === 'prevu' && (
            <button type="button" style={st.primaire} onClick={checkIn} disabled={!!enCours}>
              {chambreChoisie && chambreChoisie.id !== s.chambreId
                ? <><span>Check-in en chambre</span> <span data-no-translate>{chambreChoisie.numero}</span></>
                : <span>Check-in</span>}
            </button>
          )}
          {s.statut === 'en_maison' && (
            <button type="button" style={st.primaire} onClick={() => lancer('check_out', () => onCheckOut(s).then((r) => ({ ...r, fermer: !r?.error })))} disabled={!!enCours}>
              Check-out
            </button>
          )}
        </>
      ) : null}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <Puce ton={tonDe(STATUTS_SEJOUR, s.statut)}>{libelleDe(STATUTS_SEJOUR, s.statut)}</Puce>
        {s.statut === 'prevu' && s.arrivee === aujourdhui && <span style={h.detail}>Arrive aujourd'hui</span>}
        {s.statut === 'en_maison' && s.depart === aujourdhui && <span style={h.detail}>Part aujourd'hui</span>}
      </div>

      {occupe && s.allergiesEtat !== undefined && (
        <div style={f.bloc} data-allergies-etat={s.allergiesEtat || 'non_demande'}>
          <div style={h.sousTitre}>Allergies et régimes</div>
          {peutGerer && onAllergies
            ? <SegmentedTabs tabs={ETATS_ALLERGIES} active={s.allergiesEtat || ''} onChange={choisirAllergies} size="sm" retourLigne titre="Allergies et régimes demandés au client" />
            : <span style={f.valeur}>{libelleEtatAllergies(s.allergiesEtat)}</span>}
          {!s.allergiesEtat && <span style={{ ...h.detail, color: 'var(--warning-text)', fontWeight: 'var(--g2)' }}>Vous n’avez pas encore posé la question. Pensez à obtenir la réponse avant le check-in.</span>}
          {s.allergiesEtat === 'refus' && <span style={h.detail}>Le client n’a pas souhaité répondre. La cuisine en est informée.</span>}
        </div>
      )}
      {vigilances && (vigilances.liste.length > 0 || (peutGerer && occupe)) && (
        <BlocVigilances
          vigilances={vigilances.liste} lectures={vigilances.lectures}
          onAjouter={peutGerer && occupe && vigilances.onAjouter ? () => vigilances.onAjouter(s.allergiesEtat === 'declarees' ? 'allergie_alimentaire' : 'information') : null}
          onLever={peutGerer && vigilances.onLever ? vigilances.onLever : null}
          vide="Vous n’avez aucun point de vigilance sur ce séjour."
        />
      )}

      <div style={f.bloc}>
        {/* Lot H3 : la fiche hôte du séjour (VIP, langue, préférences en un coup d'œil). */}
        {(() => {
          const ho = hotes.find((x) => x.id === s.hoteId) || null;
          if (ho) {
            return ligne('Fiche hôte', <>
              {ho.vip && <><Puce ton="warning">VIP</Puce> </>}
              <span data-no-translate>{`${ho.prenom} ${ho.nom}`.trim()}</span>
              {ho.preferences && <> <span style={h.detail} data-no-translate>{ho.preferences}</span></>}
              {ho.allergies && <> <span style={{ ...h.detail, color: 'var(--danger-text)' }} data-no-translate>{ho.allergies}</span></>}
              {peutGerer && onLierHote && <> <Btn small style={{ marginInline: -8 }} onClick={() => onLierHote(s, null)}>Détacher</Btn></>}
            </>);
          }
          if (!peutGerer) return ligne('Fiche hôte', 'Aucune');
          const candidats = hotes.filter((x) => !x.archive).sort((a, b) => `${a.nom} ${a.prenom}`.localeCompare(`${b.nom} ${b.prenom}`, 'fr')).slice(0, 500);
          return ligne('Fiche hôte', <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <select style={{ ...h.saisie, width: 'auto', minHeight: 36, padding: '6px 8px' }} value="" onChange={(ev) => ev.target.value && onLierHote?.(s, ev.target.value)}>
              <option value="">Relier à une fiche…</option>
              {candidats.map((x) => <option data-no-translate="" key={x.id} value={x.id}>{`${x.prenom} ${x.nom}`.trim()}{x.email ? ` (${x.email})` : ''}</option>)}
            </select>
            <Btn small onClick={() => onCreerHote?.(s)}>Créer la fiche</Btn>
          </span>, false);
        })()}
        {ligne('Chambre', chambre
          ? chambre.numero
          : proposee
            ? <><span>Vous n’avez pas encore attribué de chambre. Nous vous proposons</span> <span data-no-translate>{proposee.numero}{proposee.categorie ? ` (${proposee.categorie})` : ''}</span>.</>
            : 'Vous n’avez pas encore attribué de chambre.', !!chambre)}
        {ligne('Personnes', <><span>{s.nbAdultes}</span> <span>{s.nbAdultes > 1 ? 'adultes' : 'adulte'}</span>{s.nbEnfants ? <>, <span>{s.nbEnfants}</span> <span>{s.nbEnfants > 1 ? 'enfants' : 'enfant'}</span></> : null}</>)}
        {ligne('Pension', libelleDe(PENSIONS, s.pension))}
        {(s.tarifId || s.prixNuit != null) && (() => {
          const t = tarifs.find((x) => x.id === s.tarifId) || null;
          const prix = s.prixNuit != null ? s.prixNuit : t ? t.prixNuit : null;
          return ligne('Tarif', <>{t && <><span data-no-translate>{t.nom}</span>, </>}{prix != null && <><span data-no-translate>CHF {chf(prix)}</span> <span>par nuit</span>{s.prixNuit != null && t ? <> <span>(prix convenu)</span></> : null}</>}</>, false);
        })()}
        {s.forfaitId && ligne('Forfait', forfaits.find((x) => x.id === s.forfaitId)?.nom || '', true)}
        {s.identifiant && ligne('Bracelet ou carte', s.identifiant, true)}
        {s.origine && ligne('Origine', s.origine, true)}
        {s.demandesSpeciales && ligne('Demandes spéciales', s.demandesSpeciales, true)}
        {s.notes && ligne('Notes', s.notes, true)}
      </div>

      {/* Lot H7 : réservations de table et groupes reliés au séjour. */}
      {restaurant && (
        <div style={f.bloc}>
          <div style={h.sousTitre}>Restaurant</div>
          {!restaurant.liens.length && <div style={h.detail}>Aucune réservation ni groupe relié.</div>}
          {restaurant.liens.map((l) => (
            <div key={l.id} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontSize: 14, color: 'var(--text)' }}><span>{l.type === 'groupe' ? 'Groupe' : 'Table'}</span> <span data-no-translate>{l.libelle}</span></span>
              {peutGerer && <Btn small onClick={() => restaurant.onDetacher(l)}>Détacher</Btn>}
            </div>
          ))}
          {peutGerer && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <select style={{ ...h.saisie, width: 'auto', minHeight: 36, padding: '6px 8px' }} value="" onChange={(ev) => ev.target.value && restaurant.onLier('reservation', ev.target.value)}>
                <option value="">{'Relier une réservation de table…'}</option>
                {restaurant.reservations.map((r) => <option data-no-translate="" key={r.id} value={r.id}>{r.libelle}</option>)}
              </select>
              <select style={{ ...h.saisie, width: 'auto', minHeight: 36, padding: '6px 8px' }} value="" onChange={(ev) => ev.target.value && restaurant.onLier('groupe', ev.target.value)}>
                <option value="">{'Relier un groupe…'}</option>
                {restaurant.groupes.map((g) => <option data-no-translate="" key={g.id} value={g.id}>{g.libelle}</option>)}
              </select>
            </div>
          )}
          {/* Lot 14 du panel : les autres séjours du même groupe, ouverts d'un toucher. */}
          {restaurant.freres?.length > 0 && (
            <>
              <div style={h.sousTitre}>Autres séjours du groupe</div>
              <div style={f.freres} data-freres="">
                {restaurant.freres.map(({ sejour: x, numero }, i) => (
                  <button
                    key={x.id} type="button" className="hotel-ligne" data-frere={x.id}
                    style={{ ...f.frere, ...(i === restaurant.freres.length - 1 ? { borderBottomWidth: 0 } : null) }}
                    onClick={() => onOuvrirSejour?.(x)}
                  >
                    <span style={f.frereChambre}>
                      {numero != null ? <><span>Chambre</span> <span data-no-translate>{numero}</span></> : <span>Sans chambre</span>}
                    </span>
                    <span style={f.frereNom} data-no-translate>{x.nomHote}</span>
                    <Puce ton={tonDe(STATUTS_SEJOUR, x.statut)}>{libelleDe(STATUTS_SEJOUR, x.statut)}</Puce>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* Lot 6b : inscrire le séjour à une activité, en un toucher. */}
      {activites && occupe && <InscriptionsSejour sejour={s} activites={activites.liste} inscriptions={activites.inscriptions} aujourdhui={aujourdhui} />}

      {/* Lot H4 : note de séjour et registre des personnes hébergées (lecture avec le droit Modifier). */}
      {peutGerer && (onNote || onOccupants) && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {onNote && (
            <button type="button" style={st.secondaire} onClick={() => onNote(s)} disabled={!!enCours}>
              <span>Note de séjour</span>{note && <> <span data-no-translate>({note.nbLignes ? `CHF ${chf(note.solde)}` : '0'})</span></>}
            </button>
          )}
          {onOccupants && (
            <button type="button" style={st.secondaire} onClick={() => onOccupants(s)} disabled={!!enCours}>
              <span>Personnes hébergées</span>{note && <> <span data-no-translate>({note.nbOccupants})</span></>}
            </button>
          )}
        </div>
      )}

      {peutGerer && occupe && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 200px', minWidth: 0 }}>
            <Champ label={chambre ? 'Changer de chambre' : 'Affecter une chambre'}>
              <select style={h.saisie} value={chambreId} onChange={(e) => setChambreId(e.target.value)}>
                <option value="">Aucune chambre</option>
                {chambresTriees.map((c) => (
                  <option key={c.id} value={c.id} disabled={!libre(c) && c.id !== s.chambreId}>
                    {c.numero}{c.categorie ? ` (${c.categorie})` : ''}{libre(c) || c.id === s.chambreId ? '' : ' : prise'}
                  </option>
                ))}
              </select>
            </Champ>
          </div>
          <button type="button" style={st.secondaire} onClick={affecter} disabled={!!enCours || (chambreId || null) === (s.chambreId || null)}>
            {enCours === 'affecter' ? 'Enregistrement…' : 'Enregistrer la chambre'}
          </button>
        </div>
      )}

      {erreur && <div style={h.erreur} role="alert">{erreur}</div>}
      <div style={h.detail}>
        <span>{personnes(s)}</span> <span>{personnes(s) > 1 ? 'personnes au total.' : 'personne au total.'}</span>
      </div>
    </Fenetre>
  );
}

const f = {
  bloc: { display: 'flex', flexDirection: 'column', gap: 6 },
  ligne: { display: 'flex', gap: 12, alignItems: 'baseline', flexWrap: 'wrap' },
  label: { fontSize: 12, fontWeight: 500, color: 'var(--text2)', flex: '0 0 140px' },
  valeur: { fontSize: 14, color: 'var(--text)', flex: '1 1 160px', minWidth: 0, overflowWrap: 'anywhere' },
  freres: { display: 'flex', flexDirection: 'column', minWidth: 0 },
  frere: {
    display: 'flex', alignItems: 'center', gap: 10, width: '100%', minHeight: 44, padding: '8px 0', boxSizing: 'border-box',
    background: 'transparent', color: 'var(--text)', textAlign: 'left', cursor: 'pointer', fontFamily: 'var(--font)', borderRadius: 0,
    borderWidth: 0, borderStyle: 'solid', borderColor: 'var(--rule-soft)', borderBottomWidth: 1,
  },
  frereChambre: { flex: '0 0 auto', fontSize: 'var(--t2)', fontWeight: 'var(--g2)', color: 'var(--text)' },
  frereNom: { flex: '1 1 auto', minWidth: 0, fontSize: 'var(--t2)', color: 'var(--text2)', overflowWrap: 'anywhere' },
};
