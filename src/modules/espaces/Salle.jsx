import React from 'react';
import { Armchair, CalendarCheck, Calculator, ConciergeBell, UsersRound } from 'lucide-react';
import { Btn } from '../../components/ui/index.jsx';
import { usePlanSalle } from '../../hooks/usePlanSalle.js';
import * as caisse from '../../services/caisseService.js';
import { aFaireMaintenant, etatLibre, etatOccupee, etatTicket, reservationsDuService } from '../caisse/accueilCaisse.js';
import { lignePrete } from '../caisse/alertesPretes.js';
import { reperesRetrait } from '../caisse/retrait.js';
import { ajustementsDuService, reservationsPosees, serviceDuMoment, tableesDe, tablesDuService, ticketsSurPlan } from '../caisse/planService.js';
import { useLecture } from '../comptabilite/comptaService.js';
import { metaStatut } from '../previsions/statutsReservation.js';
import { BandeauChiffres, Carte, Compte, Etat, Ligne, Liste, allerA, etatDesLectures, ouvrirSi, useDepli, useMoment } from './pieces.jsx';

// Accueil Salle : le service en cours, réservations et tables ensemble. Les
// états viennent des calculs de la caisse : un plat prêt reste prêt, jamais
// servi tout seul, et confirmer « Servi » reste facultatif. Les gestes
// (commander, transférer, réunir, encaisser) se font dans la caisse et sur le
// plan, qui gardent leurs contrôles et leur file hors ligne.

const ETATS_TABLE = {
  pret: ['succes', 'À servir'], commander: ['alerte', 'À commander'], cuisine: ['info', 'En cuisine'],
  suite: ['alerte', 'À suivre'], servi: ['neutre', 'Servie'], reservee: ['info', 'Réservée'], libre: ['neutre', 'Libre'],
};
const TONS_STATUT = { arrive: 'succes', confirme: 'info', no_show: 'danger', demande: 'alerte' };
const heure = (h) => String(h || '').slice(0, 5);
const sinon = ({ data, error }) => { if (error) throw Object.assign(new Error(typeof error === 'string' ? error : error.message), { code: error.code }); return data; };

// Un nœud par plat : son nom se traduit une fois, quelle que soit la quantité.
const Plats = ({ lignes }) => lignes.map((l, i) => (
  <React.Fragment key={l.id}>{i > 0 && ', '}<span data-no-translate="">{Number(l.quantite)}</span> <span>{l.libelle}</span></React.Fragment>
));

export default function Salle({ etablissement, peut, active, tete }) {
  const etabId = etablissement.id;
  const { jour, minutes, iso } = useMoment();
  const service = serviceDuMoment(minutes);
  const avecCaisse = peut('caisse');
  const avecResas = active('previsions') && (peut('previsions') || avecCaisse);
  const plan = usePlanSalle(etabId);

  const resas = useLecture(`salle-resas|${etabId}|${jour}`, async () => sinon(await caisse.listReservations(etabId, [jour])), { actif: avecResas, tables: ['reservations', 'reservation_tables'] });
  const tickets = useLecture(`salle-tickets|${etabId}`, async () => sinon(await caisse.listTicketsOuverts(etabId)), { actif: avecCaisse, tables: ['caisse_tickets', 'caisse_lignes'] });
  const salle = useLecture(`salle-plan|${etabId}|${jour}`, async () => {
    const [t, a] = await Promise.all([plan.listTables(), plan.listAjustements(jour)]);
    return { tables: sinon(t) || [], ajustements: a.error ? [] : (a.data || []) };
  }, { actif: avecCaisse || avecResas, tables: ['salle_tables', 'salle_tables_service'] });

  const reservations = resas.data || [];
  const ouverts = tickets.data || [];
  const maintenant = Date.parse(iso);
  const rang = reservationsDuService(reservations, { jour, service, tickets: ouverts, maintenantMinutes: minutes });
  const tablees = React.useMemo(() => {
    if (!salle.data) return new Map();
    return tableesDe(tablesDuService(salle.data.tables, ajustementsDuService(salle.data.ajustements, service)).filter((t) => t.actif !== false));
  }, [salle.data, service]);
  const parTable = ticketsSurPlan(ouverts, tablees, reservations);
  const vues = [];
  tablees.forEach(({ principale, membres }) => {
    const ticket = parTable[principale.id] || null;
    const nom = membres.map((m) => m.nom).join(' + ');
    if (ticket) {
      const e = etatTicket(ticket, maintenant);
      vues.push({ table: principale, nom, ticket, e, etat: etatOccupee(e) });
      return;
    }
    const r = reservationsPosees(reservations, { jour, service, tableIds: membres.map((m) => m.id), tickets: ouverts })[0] || null;
    vues.push({ table: principale, nom, resa: r, ...etatLibre(r ? { heure: r.heure_arrivee, statut: r.statut } : null, minutes) });
  });
  vues.sort((a, b) => a.nom.localeCompare(b.nom, undefined, { numeric: true }));

  // Un ticket sans table (à emporter, direct) entre aussi dans ce qui attend.
  const sansTable = ouverts.filter((t) => !t.table_id).map((ticket) => {
    const e = etatTicket(ticket, maintenant);
    return { table: null, nom: '', ticket, e, etat: etatOccupee(e) };
  });
  const occupees = vues.filter((v) => v.ticket);
  const faire = aFaireMaintenant({ tablees: [...occupees, ...sansTable], retards: rang.retard });
  const prets = [...occupees, ...sansTable].reduce((s, v) => s + (v.e.pretsQuantite || 0), 0);
  const ouvrirTicket = (t) => ouvrirSi(avecCaisse, () => allerA('caisse', { ticketId: t.id }));
  const ouvrirResa = (r) => ouvrirSi(peut('previsions'), () => allerA('previsions', { resaId: r.id }));

  const liste = [...rang.retard, ...rang.prevues, ...rang.arrivees, ...rang.noShow];
  const depliResas = useDepli(liste, 8);
  const etatService = etatDesLectures(resas.status, tickets.status, salle.status);
  const reprendre = () => { resas.reload(); tickets.reload(); salle.reload(); };

  return (
    <>
      {tete(
        <>
          <p className="esp-muet">{service === 'midi' ? 'Service de midi' : 'Service du soir'}</p>
          {avecCaisse && (
            <div className="esp-gestes">
              <Btn variant="primary" onClick={() => allerA('caisse')} data-geste="caisse"><Calculator size={20} strokeWidth={1.75} aria-hidden="true" /><span>Ouvrir la caisse</span></Btn>
            </div>
          )}
        </>,
      )}

      <div className="bandeaux">
        {etatService === 'pret' && (avecResas || avecCaisse) && (
          <BandeauChiffres data-accueil="chiffres" chiffres={[
            avecResas && { Icone: UsersRound, valeur: rang.couverts.prevues + rang.couverts.retard, libelle: 'Couverts attendus' },
            avecResas && { Icone: CalendarCheck, valeur: rang.couverts.arrivees, libelle: 'Couverts arrivés' },
            avecCaisse && { Icone: Armchair, valeur: `${occupees.length} / ${vues.length}`, libelle: 'Tables occupées' },
            avecCaisse && { Icone: ConciergeBell, valeur: prets, libelle: 'Plats prêts' },
          ].filter(Boolean)} />
        )}
        <div className="paire">
          {(avecCaisse || avecResas) && (
            <Carte titre="À faire maintenant" compte={faire.length || null} etat={etatService} onReessayer={reprendre} vide={faire.length ? null : 'Vous n’avez rien d’urgent à traiter.'} data-accueil="a-faire">
              <Liste>
                {faire.slice(0, 8).map((x) => (x.type === 'retard' ? (
                  <Ligne key={x.cle} repere={heure(x.resa.heure_arrivee)} titre={<span data-no-translate="">{x.resa.nom}</span>}
                    detail={<Compte n={x.resa.nb_couverts} un="couvert" des="couverts" />} droite={<Etat ton="danger">En retard</Etat>} onClick={ouvrirResa(x.resa)} />
                ) : (
                  <Ligne key={x.cle} titre={<NomTicket ticket={x.ticket} table={x.nom} />}
                    detail={x.etat === 'pret' ? <Plats lignes={x.ticket.lignes.filter(lignePrete)} /> : null}
                    droite={<Etat ton={ETATS_TABLE[x.etat][0]}>{ETATS_TABLE[x.etat][1]}</Etat>} onClick={ouvrirTicket(x.ticket)} />
                )))}
              </Liste>
            </Carte>
          )}
          {avecResas && (
            <Carte titre="Réservations du service" compte={liste.length || null} etat={etatDesLectures(resas.status)} onReessayer={resas.reload}
              vide={liste.length ? null : 'Vous n’avez pas de réservation pour ce service.'} onOuvrir={ouvrirSi(peut('previsions'), () => allerA('previsions'))} libelleOuvrir="Ouvrir les réservations">
              <Liste>
                {depliResas.vues.map((r) => (
                  <Ligne key={r.id} repere={heure(r.heure_arrivee)} titre={<span data-no-translate="">{r.nom}</span>}
                    detail={<Compte n={r.nb_couverts} un="couvert" des="couverts" />}
                    droite={r.retard > 0 ? <Etat ton="danger">En retard</Etat> : <Etat ton={TONS_STATUT[r.statut] || 'neutre'}>{metaStatut(r.statut)?.label || r.statut}</Etat>}
                    onClick={ouvrirResa(r)} />
                ))}
              </Liste>
              {depliResas.bouton}
            </Carte>
          )}
        </div>

        {(avecCaisse || avecResas) && (
          <Carte titre="Tables" etat={etatDesLectures(salle.status, tickets.status, resas.status)} onReessayer={reprendre} data-accueil="tables"
            vide={vues.length ? null : 'Votre plan de salle ne contient encore aucune table.'} onOuvrir={ouvrirSi(avecCaisse, () => allerA('caisse'))} libelleOuvrir="Ouvrir le plan de la caisse">
            <div className="esp-tables">
              {vues.map((v) => {
                const [ton, mot] = ETATS_TABLE[v.etat];
                const geste = v.ticket ? ouvrirTicket(v.ticket) : (v.resa ? ouvrirResa(v.resa) : ouvrirSi(avecCaisse, () => allerA('caisse')));
                return (
                  <button key={v.table.id} type="button" className="esp-table" data-table={v.nom} data-etat={v.etat} disabled={!geste} onClick={geste}>
                    <span className="esp-table-nom" data-no-translate="">{v.nom}</span>
                    <Etat ton={ton}>{mot}</Etat>
                    {v.resa && <span className="esp-ligne-detail" data-no-translate="">{heure(v.resa.heure_arrivee)} {v.resa.nom}</span>}
                  </button>
                );
              })}
            </div>
          </Carte>
        )}
      </div>
    </>
  );
}

function NomTicket({ ticket, table }) {
  if (table) return <><span>Table</span> <span data-no-translate="">{table}</span></>;
  const { nom, aEmporter } = reperesRetrait(ticket);
  if (nom) return <span data-no-translate="">{nom}</span>;
  return <span>{aEmporter ? 'À emporter' : 'Vente directe'}</span>;
}
