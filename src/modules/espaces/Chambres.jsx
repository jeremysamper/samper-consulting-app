import React from 'react';
import { BedDouble, DoorOpen, LogIn, LogOut } from 'lucide-react';
import { CarteRepere } from '../../components/ui/index.jsx';
import { zurichDateHeure } from '../../utils/zurichTime.js';
import { aTraiter, compteurs, demandesPressantes, dimensionsDesChambres, ordresPressants } from '../hebergement/cockpit.js';
import {
  arriveesDu, couvertsRepas, departsDu, passationsNonLues, personnes, STATUTS_MENAGE,
  useChambres, useControles, useDemandes, useOrdresTravail, usePassationLectures, usePassations, useSejours,
} from '../hebergement/hotelData.js';
import { Carte, Compte, Etat, Ligne, Liste, allerA, etatDesLectures, ouvrirSi, useDepli, useMoment } from './pieces.jsx';

// Accueil Chambres : la journée de l'hôtel. L'occupation et le ménage d'une
// chambre se lisent en deux états séparés (cockpit.js), jamais l'un pour
// l'autre ; une chambre qu'un contrôle retient encore n'est pas dite prête.

const OCCUPATIONS = {
  hors_service: ['danger', 'Hors service'], depart_arrivee: ['alerte', 'Départ et arrivée'], depart: ['alerte', 'Départ'],
  arrivee: ['info', 'Arrivée'], recouche: ['neutre', 'Recouche'], occupee: ['neutre', 'Occupée'], libre: ['succes', 'Libre'],
};
const MENAGES = Object.fromEntries(STATUTS_MENAGE.map((s) => [s.id, [{ warning: 'alerte', info: 'info', success: 'succes', danger: 'danger' }[s.ton], s.label]]));
const REPAS = [{ id: 'petit_dejeuner', label: 'Petit-déjeuner' }, { id: 'dejeuner', label: 'Déjeuner' }, { id: 'diner', label: 'Dîner' }];
const GRAVITES = [['danger', 'Critique'], ['danger', 'Urgent'], ['alerte', 'À surveiller'], ['info', 'Information']];
// « 18:00 » le jour même, « 21.12.2026, 18:00 » un autre jour.
const echeance = (iso, aujourdhui) => {
  const q = zurichDateHeure(iso);
  return q.jour === aujourdhui ? q.heure : `${q.date}, ${q.heure}`;
};

export default function Chambres({ user, etablissement, peut, active, tete }) {
  const etabId = etablissement.id;
  const { jour, iso } = useMoment();
  const avecSejours = peut('hebergement');
  const avecEtages = peut('etages');
  const avecChambres = avecSejours || avecEtages;
  const avecDemandes = peut('demandes');
  const avecTechnique = peut('technique');
  const avecPassations = peut('passations');

  const chambres = useChambres(etabId, { actif: avecChambres || avecDemandes || avecTechnique });
  const sejours = useSejours(etabId, { actif: avecChambres });
  const demandes = useDemandes(etabId, { actif: avecDemandes });
  const ordres = useOrdresTravail(etabId, { actif: active('technique') && (avecTechnique || avecChambres) });
  const controles = useControles(etabId, { actif: avecChambres });
  const passations = usePassations(etabId, { actif: avecPassations });
  const lectures = usePassationLectures(etabId, { actif: avecPassations });

  const contexte = { sejours: sejours.rows, ordres: ordres.rows, demandes: demandes.rows, controles: controles.rows, jour, maintenantIso: iso };
  const dims = dimensionsDesChambres(chambres.rows, contexte);
  const cpt = compteurs({ dims, sejours: sejours.rows, demandes: demandes.rows, jour });
  const parChambre = new Map(dims.map((d) => [d.chambre.id, d]));
  const numero = (id) => chambres.rows.find((c) => c.id === id)?.numero || null;
  const points = avecSejours ? aTraiter({ dims, chambres: chambres.rows, sejours: sejours.rows, demandes: demandes.rows, ordres: ordres.rows, jour, maintenantIso: iso }) : [];
  const aControler = dims.filter((d) => d.controlesBloquants.length);
  const arrivees = arriveesDu(sejours.rows, jour);
  const departs = departsDu(sejours.rows, jour);
  const pressantes = demandesPressantes(demandes.rows, iso);
  const travaux = ordresPressants(ordres.rows);
  const nonLues = passationsNonLues(passations.rows, lectures.rows, user?.id, jour);

  const etatChambres = etatDesLectures(chambres.status, sejours.status, controles.status);
  const relire = () => { chambres.reload?.(); sejours.reload?.(); controles.reload?.(); };
  const ouvrirSejour = (id) => ouvrirSi(avecSejours && id, () => allerA('hebergement', { sejourId: id }));
  const ouvrirChambre = (id) => (avecSejours ? () => allerA('hebergement', { chambreId: id }) : ouvrirSi(avecEtages, () => allerA('etages')));
  const ouvrirPoint = (p) => {
    if (p.demandeId) return ouvrirSi(avecDemandes, () => allerA('demandes', { demandeId: p.demandeId }));
    if (p.type === 'ordre') return ouvrirSi(avecTechnique, () => allerA('technique', { ordreId: p.id.replace('ordre-', '') }));
    return p.sejourId ? ouvrirSejour(p.sejourId) : ouvrirChambre(p.chambreId);
  };
  const depliPoints = useDepli(points, 6);
  const depliDemandes = useDepli(pressantes, 5);
  const depliTravaux = useDepli(travaux, 5);

  const mouvement = (s) => {
    const d = parChambre.get(s.chambreId);
    return { cle: s.id, n: d?.chambre.numero || '-', d };
  };

  return (
    <>
      {tete()}
      <div className="bandeaux">
        {avecChambres && etatChambres === 'pret' && (
          <div className="esp-reperes">
            <CarteRepere Icone={LogIn} valeur={cpt.arrivees} libelle="Arrivées du jour" />
            <CarteRepere Icone={LogOut} valeur={cpt.departs} libelle="Départs du jour" />
            <CarteRepere Icone={BedDouble} valeur={`${cpt.occupees} / ${cpt.total}`} libelle="Chambres occupées" />
            <CarteRepere Icone={DoorOpen} valeur={cpt.pretes} libelle="Chambres prêtes" />
          </div>
        )}
        {avecSejours && (
          <Carte titre="À traiter" compte={points.length || null} etat={etatChambres} onReessayer={relire} vide={points.length ? null : 'Vous n’avez rien à traiter pour le moment.'} ton="nuit" data-accueil="a-traiter">
            <Liste className="deux-colonnes">
              {depliPoints.vues.map((p) => (
                <Ligne key={p.id} repere={p.numero || '-'} titre={p.titre} onClick={ouvrirPoint(p)}
                  detail={<>{p.nom && <span data-no-translate="">{p.nom}. </span>}<span>{p.detail}</span></>} droite={<Etat ton={GRAVITES[p.gravite][0]}>{GRAVITES[p.gravite][1]}</Etat>} />
              ))}
            </Liste>
            {depliPoints.bouton}
          </Carte>
        )}
        <div className="paire">
          {avecChambres && (
            <Carte titre="Arrivées" compte={arrivees.length || null} etat={etatChambres} onReessayer={relire} vide={arrivees.length ? null : 'Vous n’avez pas d’arrivée prévue aujourd’hui.'}
              onOuvrir={ouvrirSi(avecSejours, () => allerA('hebergement'))} libelleOuvrir="Ouvrir les chambres et séjours">
              <Liste>
                {arrivees.map((s) => {
                  const { n, d } = mouvement(s);
                  const pret = s.statut === 'en_maison' ? ['neutre', 'Arrivé'] : d?.prete ? ['succes', 'Prête'] : ['alerte', 'Pas prête'];
                  return (
                    <Ligne key={s.id} repere={n} titre={<span data-no-translate="">{s.nomHote}</span>} detail={<Compte n={personnes(s)} un="personne" des="personnes" />}
                      droite={<Etat ton={pret[0]}>{pret[1]}</Etat>} onClick={ouvrirSejour(s.id)} />
                  );
                })}
              </Liste>
            </Carte>
          )}
          {avecChambres && (
            <Carte titre="Départs" compte={departs.length || null} etat={etatChambres} onReessayer={relire} vide={departs.length ? null : 'Vous n’avez pas de départ prévu aujourd’hui.'}>
              <Liste>
                {departs.map((s) => (
                  <Ligne key={s.id} repere={mouvement(s).n} titre={<span data-no-translate="">{s.nomHote}</span>}
                    droite={s.statut === 'parti' ? <Etat ton="succes">Parti</Etat> : <Etat ton="alerte">En maison</Etat>} onClick={ouvrirSejour(s.id)} />
                ))}
              </Liste>
            </Carte>
          )}
        </div>
        {avecChambres && (
          <Carte titre="Chambres" etat={etatChambres} onReessayer={relire} vide={dims.length ? null : 'Aucune chambre enregistrée. Vous pouvez créer vos chambres dans Hébergement.'} data-accueil="chambres"
            onOuvrir={ouvrirSi(avecEtages, () => allerA('etages'))} libelleOuvrir="Ouvrir les étages">
            <div className="esp-tables">
              {dims.map((d) => (
                <button key={d.chambre.id} type="button" className="esp-table" data-chambre={d.chambre.numero} onClick={ouvrirChambre(d.chambre.id)} disabled={!ouvrirChambre(d.chambre.id)}>
                  <span className="esp-table-nom" data-no-translate="">{d.chambre.numero}</span>
                  <Etat ton={OCCUPATIONS[d.occupation][0]}>{OCCUPATIONS[d.occupation][1]}</Etat>
                  {d.menage && <Etat ton={d.controlesBloquants.length ? 'alerte' : MENAGES[d.menage]?.[0]}>{d.controlesBloquants.length ? 'Contrôle à valider' : MENAGES[d.menage]?.[1]}</Etat>}
                  {d.npd && <span className="esp-ligne-detail">Ne pas déranger</span>}
                </button>
              ))}
            </div>
          </Carte>
        )}
        <div className="paire">
          {avecDemandes && (
            <Carte titre="Retrouvez les demandes de vos hôtes." compte={pressantes.length || null} etat={etatDesLectures(demandes.status)} onReessayer={demandes.reload} vide={pressantes.length ? null : 'Vous n’avez aucune demande en cours.'}
              onOuvrir={() => allerA('demandes')} libelleOuvrir="Ouvrir les demandes">
              <Liste>
                {depliDemandes.vues.map((d) => {
                  const retard = d.echeance && Date.parse(d.echeance) < Date.parse(iso);
                  return (
                    <Ligne key={d.id} repere={numero(d.chambreId) || '-'} titre={d.titre} detail={d.echeance ? <><span>Pour</span> <span data-no-translate="">{echeance(d.echeance, jour)}</span></> : null}
                      droite={retard ? <Etat ton="danger">En retard</Etat> : d.priorite === 'urgente' ? <Etat ton="danger">Urgente</Etat> : null} onClick={() => allerA('demandes', { demandeId: d.id })} />
                  );
                })}
              </Liste>
              {depliDemandes.bouton}
            </Carte>
          )}
          {avecPassations && (
            <Carte titre="Passations à lire" compte={nonLues.length || null} etat={etatDesLectures(passations.status, lectures.status)} onReessayer={() => { passations.reload(); lectures.reload(); }}
              vide={nonLues.length ? null : 'Tout est lu.'} onOuvrir={() => allerA('passations')} libelleOuvrir="Ouvrir les passations">
              <Liste>
                {nonLues.slice(0, 4).map((p) => (
                  <Ligne key={p.id} titre={p.contenu.length > 120 ? `${p.contenu.slice(0, 120).trimEnd()}…` : p.contenu} droite={p.important ? <Etat ton="danger">Important</Etat> : null} onClick={() => allerA('passations')} />
                ))}
              </Liste>
            </Carte>
          )}
          {avecEtages && aControler.length > 0 && etatChambres === 'pret' && (
            <Carte titre="À contrôler avant remise" compte={aControler.length} data-accueil="controles">
              <Liste>
                {aControler.map((d) => (
                  <Ligne key={d.chambre.id} repere={d.chambre.numero} titre="Contrôle à valider"
                    detail={d.arrivee ? <><span>Arrivée :</span> <span data-no-translate="">{d.arrivee.nomHote}</span></> : null}
                    onClick={() => allerA('etages', { controleId: d.controlesBloquants[0].id })} />
                ))}
              </Liste>
            </Carte>
          )}
          {avecTechnique && (
            <Carte titre="Maintenance" compte={travaux.length || null} etat={etatDesLectures(ordres.status)} onReessayer={ordres.reload} vide={travaux.length ? null : 'Vous n’avez aucun ordre de travail en cours.'}
              onOuvrir={() => allerA('technique')} libelleOuvrir="Ouvrir la technique">
              <Liste>
                {depliTravaux.vues.map((o) => (
                  <Ligne key={o.id} repere={numero(o.chambreId) || '-'} titre={o.titre} detail={o.lieu || null}
                    droite={o.priorite === 'urgente' ? <Etat ton="danger">Urgente</Etat> : o.priorite === 'haute' ? <Etat ton="alerte">Haute</Etat> : null} onClick={() => allerA('technique', { ordreId: o.id })} />
                ))}
              </Liste>
              {depliTravaux.bouton}
            </Carte>
          )}
          {avecSejours && active('repas') && (
            <Carte titre="Repas du jour" etat={etatDesLectures(sejours.status)} onReessayer={sejours.reload} onOuvrir={ouvrirSi(peut('repas'), () => allerA('repas'))} libelleOuvrir="Ouvrir les repas">
              <Liste>
                {REPAS.map((r) => (
                  <Ligne key={r.id} titre={r.label} droite={<Compte n={couvertsRepas(sejours.rows, jour, r.id).reduce((n, s) => n + personnes(s), 0)} un="couvert" des="couverts" />} />
                ))}
              </Liste>
            </Carte>
          )}
        </div>
      </div>
    </>
  );
}
