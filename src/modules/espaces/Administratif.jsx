import React from 'react';
import { canManageModule } from '../../data/demoData.js';
import { useAbsences } from '../../hooks/useAbsences.js';
import { useFacturationGroupes } from '../../hooks/useFacturationGroupes.js';
import { useGroupes } from '../../hooks/useGroupes.js';
import * as caisse from '../../services/caisseService.js';
import { dbService } from '../../services/dbService.js';
import { ouvrirGroupe } from '../../services/navigationService.js';
import { supabase } from '../../services/supabase.js';
import { peutValider } from '../../utils/reglagesModules.js';
import { Barres } from '../../components/ui/index.jsx';
import { useReglagesModule } from '../../hooks/useReglagesModule.js';
import { jourAbrege, zurichAjouterJours } from '../../utils/zurichTime.js';
import { peutHabillerCaisse } from '../caisse/gardesCaisse.js';
import { lireToutesLesPages, useLecture, useTableCompta } from '../comptabilite/comptaService.js';
import { peutReglerFactures } from '../comptabilite/gardesCompta.js';
import { lireCaisse } from '../comptabilite/useCompta.js';
import { ventesParJour } from '../comptabilite/ventesCompta.js';
import { prochainesEcheances, reperesAchats } from '../factures-achats/accueilAchats.js';
import { chfLong, reperesFacturation } from '../groupes/facturation/calculs.js';
import { useAchatsDocuments } from '../inventaire/useAchatsDocuments.js';
import { useNotesFrais } from '../notesFrais/notesFraisService.js';
import { STATUT_A_TRAITER } from '../notesFrais/regles.js';
import { peutEcrirePlanning } from '../planning/gardesPlanning.js';
import { horairesAVerifier, periodeAVerifier } from '../planning/pointageRegles.js';
import { devisARevoir, ventesComparees } from './accueils.js';
import { Carte, Chiffre, Compte, Etat, Ligne, Liste, Nombre, allerA, etatDesLectures, useMoment } from './pieces.jsx';

// Accueil Administratif : ce qui attend une décision, puis l'argent. Chaque
// chiffre dit ce qu'il compte : encaissé n'est jamais mêlé à ce qui reste dû,
// et les ventes se comparent jour contre même jour de semaine.

const dateCourte = (iso) => (iso ? new Intl.DateTimeFormat('fr-CH', { day: '2-digit', month: '2-digit', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`)) : '');
const dateLongue = (iso) => {
  const d = new Intl.DateTimeFormat('fr-CH', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
  return d.charAt(0).toUpperCase() + d.slice(1);
};
const lireOuLever = ({ data, error }) => { if (error) throw new Error(typeof error === 'string' ? error : error.message); return data; };

export default function Administratif({ user, etablissement, peut, active, tete }) {
  const etabId = etablissement.id;
  const role = user?.role;
  const { jour } = useMoment();

  // ── Ce qui se valide ──
  const gerePlanning = peut('planning') && peutEcrirePlanning(role);
  const gereNotes = peut('notes_frais') && canManageModule(role, 'notes_frais');
  const { reglages: reglagesPertes } = useReglagesModule(etabId, 'pertes');
  const validePertes = peut('pertes') && peutValider(reglagesPertes.valideurs, role, canManageModule(role, 'pertes'));
  const absences = useAbsences(gerePlanning ? etabId : null);
  const notes = useNotesFrais(gereNotes ? etabId : null);
  const periode = periodeAVerifier(jour);
  const db = dbService.getDb();
  const horaires = useLecture(`admin-horaires|${etabId}|${jour}`, async () => (await db.listShifts(etabId, { strict: true, depuis: periode.depuis, avant: zurichAjouterJours(jour, 1) }))
    .map((r) => db.mapShiftFromDB(r)), { actif: gerePlanning, tables: ['shifts'] });
  const pertes = useLecture(`admin-pertes|${etabId}`, () => lireToutesLesPages((de, a) => supabase.from('pertes').select('id').eq('etablissement_id', etabId).eq('valide', false).order('id').range(de, a)),
    { actif: validePertes, tables: ['pertes'] });
  const conges = absences.demandes.length;
  const aVerifier = horairesAVerifier(horaires.data || [], periode.depuis, periode.jusqua).length;
  const notesATraiter = notes.notes.filter((n) => n.statut === STATUT_A_TRAITER).length;
  const validations = [
    gerePlanning && { id: 'conges', n: conges, titre: 'Demandes de congé', ouvrir: () => allerA('planning', 'planning') },
    gerePlanning && { id: 'horaires', n: aVerifier, titre: 'Horaires à vérifier', ouvrir: () => allerA('planning', 'planning') },
    gereNotes && { id: 'notes', n: notesATraiter, titre: 'Notes de frais à traiter', ouvrir: () => allerA('notes_frais') },
    validePertes && { id: 'pertes', n: (pertes.data || []).length, titre: 'Pertes à valider', ouvrir: () => allerA('pertes') },
  ].filter(Boolean);
  const enAttente = validations.filter((v) => v.n > 0);
  const etatValidations = etatDesLectures(absences.status, notes.statut, horaires.status, pertes.status);

  const duJour = (horaires.data || []).filter((s) => s.date === jour && s.userId);
  const equipe = new Set(duJour.map((s) => s.userId)).size;
  const pointes = new Set(duJour.filter((s) => s.pointageDebut).map((s) => s.userId)).size;

  // Qui ne gère pas le planning voit ses propres horaires des sept jours.
  const avecMesHoraires = peut('planning') && !gerePlanning && !!user?.id;
  const miens = useLecture(`admin-miens|${etabId}|${user?.id}|${jour}`, () => lireToutesLesPages((de, a) => supabase.from('shifts').select('id, date, debut, fin, poste')
    .eq('etablissement_id', etabId).eq('user_id', user.id).gte('date', jour).lte('date', zurichAjouterJours(jour, 6)).order('date').order('debut').order('id').range(de, a)), { actif: avecMesHoraires, tables: ['shifts'] });

  // ── Groupes : devis à revoir, encaissé, reste dû ──
  const factureGroupes = peut('groupes') && canManageModule(role, 'factures_groupes');
  const groupes = useGroupes(factureGroupes ? etabId : null);
  const facturation = useFacturationGroupes(etabId, { actif: factureGroupes });
  const aRevoir = factureGroupes ? devisARevoir({ devis: facturation.devis, groupes: groupes.groupes, aujourdhui: jour }) : [];
  const reperes = reperesFacturation(facturation, jour);
  const etatFacturation = etatDesLectures(facturation.status, groupes.status);

  // ── Dépenses ──
  const voitAchats = peut('achats') && peutReglerFactures(role);
  const achats = useAchatsDocuments(etabId, { actif: voitAchats });
  const etatAchats = achats.docs == null && achats.loadError ? 'erreur' : achats.docs == null ? 'lecture' : 'pret';
  const depenses = reperesAchats(achats.tousLesDocs, jour);
  const echeances = prochainesEcheances(achats.tousLesDocs, jour, 4).lignes;

  // ── Journal de caisse ──
  const voitCaisse = peut('caisse') && peutHabillerCaisse(role);
  const journal = useLecture(`admin-caisse|${etabId}|${jour}`, async () => {
    const [journee, clotures] = await Promise.all([caisse.journee(etabId), caisse.listClotures(etabId, 3)]);
    return { journee: lireOuLever(journee), clotures: lireOuLever(clotures) || [] };
  }, { actif: voitCaisse, tables: ['caisse_tickets', 'caisse_clotures'] });
  const aCloturer = journal.data?.journee?.a_cloturer || [];

  // ── Ventes : mêmes sources que la Comptabilité ──
  const voitVentes = peut('comptabilite');
  const debut = zurichAjouterJours(jour, -14);
  const hier = zurichAjouterJours(jour, -1);
  const manuel = useTableCompta('ventes_jour', etabId, { debut, fin: hier, colonneDate: 'jour', actif: voitVentes, ordre: ['jour', 'taux'] });
  const pos = useLecture(`admin-pos|${etabId}|${debut}`, () => lireCaisse(etabId, debut, hier), { actif: voitVentes, tables: ['pos_sales'] });
  const sejours = useLecture(`admin-notes|${etabId}|${debut}`, () => lireToutesLesPages((de, a) => supabase.from('sejour_lignes').select('jour, type, montant, tva_taux, origine')
    .eq('etablissement_id', etabId).gte('jour', debut).lte('jour', hier).order('jour').order('id').range(de, a)), { actif: voitVentes && active('hebergement'), tables: ['sejour_lignes'] });
  const etatVentes = etatDesLectures(manuel.status, pos.status, sejours.status);
  const ventes = ventesComparees(ventesParJour({
    manuel: manuel.lignes, pos: pos.data?.lignes || [],
    notes: (sejours.data || []).map((l) => ({ jour: l.jour, type: l.type, montant: l.montant, tvaTaux: l.tva_taux, origine: l.origine })), debut, fin: hier,
  }), jour);

  return (
    <>
      {tete()}
      <div className="bandeaux">
        <div className="paire">
          {validations.length > 0 && (
            <Carte titre="À valider" etat={etatValidations} onReessayer={() => { absences.reload(); notes.relire(); horaires.reload(); pertes.reload(); }}
              vide={enAttente.length ? null : 'Vous n’avez rien à valider pour le moment.'} ton="nuit" data-accueil="validations">
              <Liste>
                {enAttente.map((v) => <Ligne key={v.id} titre={v.titre} droite={<Nombre>{v.n}</Nombre>} onClick={v.ouvrir} />)}
              </Liste>
            </Carte>
          )}
          {gerePlanning && (
            <Carte titre="Équipe du jour" etat={etatDesLectures(horaires.status)} onReessayer={horaires.reload} vide={equipe ? null : 'Personne n’est prévu aujourd’hui.'}
              onOuvrir={() => allerA('planning', 'planning')} libelleOuvrir="Ouvrir le planning">
              <Liste>
                <Ligne titre="Personnes prévues" droite={<Nombre>{equipe}</Nombre>} />
                <Ligne titre="Arrivées pointées" droite={<Nombre>{pointes}</Nombre>} />
              </Liste>
            </Carte>
          )}
          {avecMesHoraires && (
            <Carte titre="Mes prochains horaires" etat={etatDesLectures(miens.status)} onReessayer={miens.reload} vide={miens.data?.length ? null : 'Vous n’avez pas de service prévu dans les sept prochains jours.'}
              onOuvrir={() => allerA('planning', 'horaires')} libelleOuvrir="Ouvrir mes horaires" data-accueil="mes-horaires">
              <Liste>
                {[...new Set((miens.data || []).map((s) => s.date))].map((date) => (
                  <Ligne key={date} titre={dateLongue(date)} droite={<Nombre>{miens.data.filter((s) => s.date === date).map((s) => `${String(s.debut || '').slice(0, 5)} à ${String(s.fin || '').slice(0, 5)}`).join(', ')}</Nombre>} />
                ))}
              </Liste>
            </Carte>
          )}
          {voitVentes && (
            <Carte titre="Ventes des 7 derniers jours" ton="soleil" etat={etatVentes} echec="Nous n’avons pas pu récupérer vos ventes." data-accueil="ventes"
              onReessayer={() => { manuel.reload(); pos.reload(); sejours.reload(); }}
              vide={ventes.total == null ? 'Vous n’avez enregistré aucune vente sur cette période.' : null}>
              <div className="esp-chiffres"><Chiffre total valeur={chfLong(ventes.total)} /></div>
              <p className="esp-muet">
                {ventes.ecart == null ? 'Vous n’avez pas encore de semaine de référence pour comparer vos chiffres.' : (
                  <><span data-no-translate="">{ventes.ecart > 0 ? '+' : ''}{ventes.ecart} %</span>{' '}<span>sur la semaine d’avant, jours comparés :</span>{' '}<span data-no-translate="">{ventes.comparables}</span></>
                )}
              </p>
              <div style={{ marginTop: 16 }}>
                <Barres valeurs={ventes.lignes.map((l) => Math.round(l.ttc || 0))} textes={ventes.lignes.map((l) => (l.ttc == null ? '-' : Math.round(l.ttc)))} libelles={ventes.lignes.map((l) => jourAbrege(l.jour))} encre="var(--carte-soleil-trait)" texte="var(--carte-soleil-texte)" />
              </div>
            </Carte>
          )}
          {factureGroupes && (
            <Carte titre="Encaissements des groupes" etat={etatDesLectures(facturation.status)} onReessayer={facturation.reload} data-accueil="encaissements">
              <Liste>
                <Ligne titre="Encaissé ce mois" droite={<Nombre>{chfLong(reperes.encaisseMois)}</Nombre>} />
                <Ligne titre="Reste à encaisser" detail={<Compte n={reperes.nbAEncaisser} un="facture" des="factures" />} droite={<Nombre>{chfLong(reperes.aEncaisser)}</Nombre>} />
                <Ligne titre="Dont impayé en retard" detail={<Compte n={reperes.nbEnRetard} un="facture" des="factures" />}
                  droite={reperes.nbEnRetard ? <Etat ton="danger"><Nombre>{chfLong(reperes.enRetard)}</Nombre></Etat> : <Nombre>{chfLong(0)}</Nombre>} />
              </Liste>
            </Carte>
          )}
          {voitAchats && !achats.tableAbsente && (
            <Carte titre="Factures à régler" compte={depenses.aRegler.n || null} etat={etatAchats} onReessayer={achats.reload} vide={depenses.aRegler.n ? null : 'Vous n’avez aucune facture à régler.'}
              onOuvrir={() => allerA('achats')} libelleOuvrir="Ouvrir les factures et achats" data-accueil="depenses">
              <p className="esp-muet"><span>Total à régler :</span> <Nombre>{chfLong(depenses.aRegler.montant)}</Nombre></p>
              <Liste>
                {echeances.map((f) => (
                  <Ligne key={f.id} repere={dateCourte(f.dateEcheance) || '-'} titre={<span data-no-translate="">{f.fournisseur || f.numero || '-'}</span>}
                    detail={f.montant == null ? 'Montant à compléter' : <span data-no-translate="">{chfLong(f.montant)}</span>} droite={f.enRetard ? <Etat ton="danger">En retard</Etat> : null} onClick={() => allerA('achats')} />
                ))}
              </Liste>
            </Carte>
          )}
          {factureGroupes && (
            <Carte titre="Devis à revoir" compte={aRevoir.length || null} etat={etatFacturation} onReessayer={() => { facturation.reload(); groupes.reload(); }} data-accueil="devis"
              vide={aRevoir.length ? null : 'Les devis suivent l’effectif de leur groupe.'} onOuvrir={() => allerA('groupes')} libelleOuvrir="Ouvrir les groupes">
              <Liste>
                {aRevoir.map(({ devis, groupe, prevus, actuels }) => (
                  <Ligne key={devis.id} repere={dateCourte(groupe.dateEvenement)} titre={<span data-no-translate="">{groupe.nom}</span>}
                    detail={<><span>Devis pour</span> <Nombre>{prevus}</Nombre><span>, groupe à</span> <Nombre>{actuels}</Nombre></>}
                    droite={<Etat ton="alerte">À revoir</Etat>} onClick={() => ouvrirGroupe(groupe.id, groupe.dateEvenement)} />
                ))}
              </Liste>
            </Carte>
          )}
          {voitCaisse && (
            <Carte titre="Journal de caisse" etat={etatDesLectures(journal.status)} onReessayer={journal.reload} onOuvrir={() => allerA('caisse')} libelleOuvrir="Ouvrir la caisse" data-accueil="journal-caisse">
              <Liste>
                <Ligne titre="Tickets encaissés aujourd'hui" droite={<Nombre>{journal.data?.journee?.tickets_du_jour ?? 0}</Nombre>} />
                <Ligne titre="Tickets ouverts" droite={<Nombre>{journal.data?.journee?.ouverts ?? 0}</Nombre>} />
                {aCloturer.map((j) => <Ligne key={j.jour} repere={dateCourte(j.jour)} titre="Caisse à clôturer" droite={<Etat ton="alerte"><Compte n={j.tickets} un="ticket" des="tickets" /></Etat>} onClick={() => allerA('caisse')} />)}
                {(journal.data?.clotures || []).map((c) => (
                  <Ligne key={c.id} repere={dateCourte(c.jour_exploitation)} titre={<><span>Clôture</span> <span data-no-translate="">{c.numero}</span></>}
                    droite={Number(c.ecart) ? <Etat ton="alerte"><span>Écart</span> <Nombre>{chfLong(c.ecart)}</Nombre></Etat> : <Etat ton="succes">Sans écart</Etat>} />
                ))}
              </Liste>
            </Carte>
          )}
        </div>
      </div>
    </>
  );
}
