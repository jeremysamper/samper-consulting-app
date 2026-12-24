import React from 'react';
import { BedDouble, CalendarCheck, Printer, Users, UsersRound } from 'lucide-react';
import { Btn, SegmentedTabs } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import { canManageModule } from '../../data/demoData.js';
import { mapGroupeFromDB } from '../../hooks/useGroupes.js';
import { dbService } from '../../services/dbService.js';
import { ouvrirGroupe } from '../../services/navigationService.js';
import { supabase } from '../../services/supabase.js';
import { labelAllergene } from '../../utils/allergenes.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { zurichAjouterJours } from '../../utils/zurichTime.js';
import { lireToutesLesPages, useLecture } from '../comptabilite/comptaService.js';
import { useCuisineRecap } from '../hebergement/hotelData.js';
import { construireBons } from '../kds/bons.js';
import { serviceParDefaut } from '../previsions/statutsReservation.js';
import { entreesDepuisRpc, recapCuisine } from '../repas/recapCuisine.js';
import { couvertsDuService, feuilleImprimee, miseEnPlaceParPoste } from './accueils.js';
import { BandeauChiffres, Carte, Compte, Etat, Ligne, Liste, Nombre, allerA, etatDesLectures, ouvrirSi, useMoment } from './pieces.jsx';

// Accueil Cuisine : la feuille d'un service. Les couverts comptent chaque
// personne une fois (accueils.js) ; la mise en place se coche et se corrige
// ici, dans les mêmes lignes que le module Mise en place.

const REPAS = { midi: 'dejeuner', soir: 'diner' };
// Sans le droit Groupes, seulement de quoi compter les couverts ; avec lui, ce
// que la cuisine lit en plus. Le contact du client n'est jamais demandé ici.
const COLONNES_COMPTE = 'id, date_evenement, heure, nb_pax, annule';
const COLONNES_GROUPE = `${COLONNES_COMPTE}, nom, allergenes_ids, allergies_note`;
const SERVICES = [{ id: 'midi', label: 'Midi' }, { id: 'soir', label: 'Soir' }];
const JOURS = [{ id: 'aujourdhui', label: "Aujourd'hui" }, { id: 'demain', label: 'Demain' }];
// Les allergies sont celles des hôtes attendus au service choisi : le titre le
// dit en entier.
const ALLERGIES = {
  aujourdhui: { midi: 'Allergies de ce midi', soir: 'Allergies de ce soir' },
  demain: { midi: 'Allergies de demain midi', soir: 'Allergies de demain soir' },
};
const ECHEANCES = {
  retard: ['danger', 'En retard'], aujourdhui: ['alerte', "Pour aujourd’hui"], demain: ['info', 'Pour demain'],
};
const dateLongue = (iso) => new Intl.DateTimeFormat('fr-CH', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));

export default function Cuisine({ user, etablissement, peut, active, tete }) {
  const etabId = etablissement.id;
  const { jour: aujourdhui } = useMoment();
  const [quand, setQuand] = React.useState('aujourdhui');
  const [service, setService] = React.useState(() => serviceParDefaut(aujourdhui));
  const demain = zurichAjouterJours(aujourdhui, 1);
  const jour = quand === 'demain' ? demain : aujourdhui;

  // ── Couverts : seulement des nombres, aucun nom de client en cuisine ──
  const avecResas = active('previsions');
  const avecGroupes = active('groupes');
  const voitGroupes = peut('groupes');
  const avecPensions = active('hebergement');
  const resas = useLecture(`accueil-couverts|${etabId}|${jour}`, () => lireToutesLesPages((de, a) => supabase.from('reservations')
    .select('id, date_service, service, nb_couverts, statut, groupe_evenement_id')
    .eq('etablissement_id', etabId).eq('date_service', jour).order('id').range(de, a)), { actif: avecResas || avecGroupes, tables: ['reservations'] });
  const groupes = useLecture(`accueil-groupes|${etabId}|${jour}|${voitGroupes}`, async () => (await lireToutesLesPages((de, a) => supabase.from('groupe_evenements')
    .select(voitGroupes ? COLONNES_GROUPE : COLONNES_COMPTE).eq('etablissement_id', etabId).eq('date_evenement', jour).order('id').range(de, a))).map(mapGroupeFromDB), { actif: avecGroupes, tables: ['groupe_evenements'] });
  const recap = useCuisineRecap(etabId, jour, { actif: avecPensions });
  const liensGroupes = useLecture(`accueil-liens|${etabId}`, () => lireToutesLesPages((de, a) => supabase.from('sejour_liens')
    .select('id, sejour_id, type, cible_id').eq('etablissement_id', etabId).eq('type', 'groupe').order('id').range(de, a)), { actif: avecPensions && avecGroupes, tables: ['sejour_liens'] });

  const entrees = React.useMemo(() => (recap.donnees ? entreesDepuisRpc(recap.donnees) : null), [recap.donnees]);
  const couverts = React.useMemo(() => couvertsDuService({
    jour, service, reservations: resas.data || [], groupes: avecGroupes && groupes.data ? groupes.data : null,
    sejours: entrees?.sejours || [], liens: [...(entrees?.liens || []), ...(liensGroupes.data || [])],
  }), [jour, service, resas.data, groupes.data, avecGroupes, entrees, liensGroupes.data]);
  const etatCouverts = etatDesLectures(resas.status, groupes.status, recap.status === 'refus' ? 'ready' : recap.status);
  const pensionsLues = avecPensions && recap.status === 'ready' && !!entrees;
  const allergies = React.useMemo(() => (entrees ? recapCuisine({ ...entrees, jour, repas: REPAS[service] }).allergenes : []), [entrees, jour, service]);

  // ── Mise en place ──
  const avecMep = peut('mep');
  const peutEcrire = canManageModule(user?.role, 'mep');
  const db = dbService.getDb();
  const mep = useLecture(`accueil-mep|${etabId}|${aujourdhui}`, async () => {
    const lignes = await lireToutesLesPages((de, a) => supabase.from('mep_listes').select('*, mep_items(*)')
      .eq('etablissement_id', etabId).gte('date_service', zurichAjouterJours(aujourdhui, -7)).lte('date_service', demain).order('id').range(de, a));
    return lignes.map((l) => ({
      ...db.mapMepListeFromDB(l), poste: l.poste || '',
      items: (l.mep_items || []).map((i) => ({ ...db.mapMepItemFromDB(i) })).sort((a, b) => (a.ordre || 0) - (b.ordre || 0)),
    }));
  }, { actif: avecMep, tables: ['mep_listes', 'mep_items'] });
  // Ce que la personne vient de changer, montré tout de suite. La relecture le
  // remplace ; un refus de la base le retire et la ligne reprend sa valeur.
  const [gestes, setGestes] = React.useState({});
  const enRoute = React.useRef(new Set());
  React.useEffect(() => {
    setGestes((g) => Object.fromEntries(Object.entries(g).filter(([id]) => enRoute.current.has(id))));
  }, [mep.data]);
  const ecrire = async (item, champs, geste) => {
    if (enRoute.current.has(item.id)) return;
    enRoute.current.add(item.id);
    setGestes((g) => ({ ...g, [item.id]: champs }));
    try {
      await geste();
      enRoute.current.delete(item.id);
      await mep.reload();
    } catch (err) {
      enRoute.current.delete(item.id);
      setGestes(({ [item.id]: _, ...reste }) => reste);
      notify(messageErreur(err, 'mise en place', 'Nous n’avons pas pu terminer la mise à jour.'), 'error');
    }
  };
  const postes = React.useMemo(() => miseEnPlaceParPoste(
    (mep.data || []).map((l) => ({ ...l, items: l.items.map((i) => (gestes[i.id] ? { ...i, ...gestes[i.id] } : i)) })),
    { jour, aujourdhui },
  ), [mep.data, gestes, jour, aujourdhui]);
  const reste = postes.reduce((s, p) => s + p.reste, 0);

  // ── Passe ──
  const avecPasse = peut('kds');
  const passe = useLecture(`accueil-passe|${etabId}`, () => db.listKdsOrders(etabId, { strict: true }), { actif: avecPasse, tables: ['kds_orders', 'kds_order_items'] });
  const bons = React.useMemo(() => construireBons(passe.data || [], new Map()).filter((b) => b.etat !== 'termine'), [passe.data]);

  const [impression, setImpression] = React.useState(false);
  const imprimer = async () => {
    setImpression(true);
    try {
      const { pdfUtils } = await import('../../services/pdf.js');
      await pdfUtils.exportMepPdf(feuilleImprimee({
        libelleJour: dateLongue(jour), libelleService: service, couverts: etatCouverts === 'pret' ? couverts : null, postes,
      }), { etablissement, autoPrint: true, filename: `Feuille_de_service_${jour}_${service}.pdf` });
    } catch { /* pdfUtils a déjà dit l'échec. */ } finally { setImpression(false); }
  };

  const compteEnLecture = etatCouverts === 'lecture';
  const chiffres = [
    { Icone: UsersRound, valeur: couverts.total, libelle: 'Nombre de couverts', 'data-couverts-total': '' },
    avecPensions && (pensionsLues || compteEnLecture) && { Icone: BedDouble, valeur: couverts.pensions, libelle: 'En pension' },
    avecResas && { Icone: CalendarCheck, valeur: couverts.individuels, libelle: 'Sur réservation' },
    avecGroupes && { Icone: Users, valeur: couverts.groupes, libelle: 'En groupe' },
  ].filter(Boolean);

  const cartePasse = avecPasse && (
    <Carte titre="Au passe" className="esp-bons" compte={bons.length || null} etat={etatDesLectures(passe.status)} onReessayer={passe.reload}
      vide={bons.length ? null : 'Vous n’avez aucun bon en cours.'} onOuvrir={() => allerA('kds')} libelleOuvrir="Ouvrir le passe">
      <Liste>
        {bons.slice(0, 8).map((b) => (
          <Ligne key={b.cle} titre={<><span>Table</span> <span data-no-translate="">{b.tableNo || '-'}</span></>}
            detail={b.nbTenus > 0 ? <><Nombre>{b.nbTenus}</Nombre> <span>à suivre</span></> : null}
            droite={b.nbAFaire > 0 ? <Etat ton="alerte"><Nombre>{b.nbAFaire}</Nombre> <span>à faire</span></Etat> : <Etat ton="succes">Prêt</Etat>}
            onClick={() => allerA('kds')} />
        ))}
      </Liste>
    </Carte>
  );
  return (
    <>
      {tete(
        <>
          <div className="esp-choix">
            <SegmentedTabs tabs={JOURS} active={quand} onChange={setQuand} deroulant={false} intitule="Jour" />
            <SegmentedTabs tabs={SERVICES} active={service} onChange={setService} deroulant={false} intitule="Service" />
          </div>
          {avecMep && (
            <div className="esp-gestes">
              <Btn variant="primary" onClick={imprimer} disabled={impression || mep.status === 'loading'} ariaLabel="Imprimer la feuille">
                <Printer size={18} strokeWidth={1.75} aria-hidden="true" /><span>Imprimer la feuille</span>
              </Btn>
            </div>
          )}
        </>,
      )}

      <div className="bandeaux">
        {(avecResas || avecGroupes || avecPensions) && (etatCouverts === 'erreur' ? (
          <Carte titre="Nombre de couverts" etat="erreur" echec="Nous n’avons pas pu récupérer le nombre de couverts." data-accueil="couverts"
            onReessayer={() => { resas.reload(); groupes.reload(); recap.reload?.(); }} />
        ) : (
          <BandeauChiffres aria-label="Nombre de couverts" data-accueil="couverts" chiffres={chiffres} enLecture={compteEnLecture}
            note={avecPensions && !pensionsLues && !compteEnLecture ? 'Les hôtes en pension ne sont pas inclus dans ce total.' : null} />
        ))}
        {(voitGroupes || allergies.length > 0) && (
          <div className="paire">
            {voitGroupes && (
              <Carte titre="Groupes attendus" compte={couverts.nbGroupes || null} etat={etatDesLectures(groupes.status)} onReessayer={groupes.reload}
                vide={couverts.listeGroupes.length ? null : 'Vous n’attendez aucun groupe pour ce service.'} onOuvrir={() => allerA('groupes')} libelleOuvrir="Ouvrir les groupes">
                <Liste>
                  {couverts.listeGroupes.map((g) => (
                    <Ligne key={g.id} repere={g.heure || '-'} titre={<span data-no-translate="">{g.nom}</span>}
                      detail={g.allergenesIds.length || g.allergiesNote ? (
                        <><span>Allergies :</span> {g.allergenesIds.map(labelAllergene).join(', ')}{g.allergenesIds.length && g.allergiesNote ? '. ' : ''}{g.allergiesNote}</>
                      ) : null}
                      droite={<Compte n={g.nbPax} un="couvert" des="couverts" />}
                      onClick={() => ouvrirGroupe(g.id, g.dateEvenement)} />
                  ))}
                </Liste>
              </Carte>
            )}
            {allergies.length > 0 && (
              <Carte titre={ALLERGIES[quand][service]} compte={allergies.length} onOuvrir={ouvrirSi(peut('repas'), () => allerA('repas'))} libelleOuvrir="Ouvrir les repas de l’hôtel" data-accueil="allergies">
                <Liste>
                  {allergies.map((a) => (
                    <Ligne key={a.id} titre={a.label} detail={a.lignes.some((l) => l.numero) ? <><span>Chambres :</span> <span data-no-translate="">{a.lignes.map((l) => l.numero).filter(Boolean).join(', ')}</span></> : null}
                      droite={a.critique ? <Etat ton="danger">Critique</Etat> : <Nombre>{a.personnes}</Nombre>} />
                  ))}
                </Liste>
              </Carte>
            )}
          </div>
        )}
        {avecMep && (
          <Carte titre="Mise en place" etat={etatDesLectures(mep.status)} onReessayer={mep.reload} data-accueil="mise-en-place"
            vide={postes.length ? null : 'Vous n’avez pas encore de liste de mise en place pour ce jour.'} onOuvrir={() => allerA('mep')} libelleOuvrir="Ouvrir la mise en place">
            <p className="esp-muet" data-mep-reste="" style={{ marginBottom: 12 }}>
              {reste > 0 ? <><span>Il vous reste à faire</span> <Nombre>{reste}</Nombre></> : 'Tout est prêt.'}
            </p>
            <div className="esp-postes">
              {postes.map((p) => (
                <section key={p.poste || 'tous'} className="esp-poste" data-poste={p.poste}>
                  <div className="esp-poste-tete">
                    <h4 className="esp-poste-nom">{p.poste ? <span data-no-translate="">{p.poste}</span> : 'Toute la cuisine'}</h4>
                    <span className="esp-muet" data-no-translate="">{p.faites} / {p.total}</span>
                  </div>
                  {p.listes.map((l) => {
                    const e = ECHEANCES[l.echeance];
                    return (
                      <div key={l.id}>
                        <button type="button" className="esp-liste-nom" onClick={() => allerA('mep', { listeId: l.id })}>
                          <span>{l.nom}</span>{e && <Etat ton={e[0]}>{e[1]}</Etat>}
                        </button>
                        {!l.items.length && <p className="esp-muet">Votre liste ne contient encore aucune préparation.</p>}
                        <Liste>
                          {l.items.map((i) => (
                            <LignePreparation key={i.id} item={i} modifiable={peutEcrire}
                              onCocher={() => ecrire(i, { fait: !i.fait }, () => db.setMepItemFait(i.id, !i.fait, user?.id || null))}
                              onQuantite={(quantite) => ecrire(i, { quantite }, () => db.upsertMepItem({ ...i, quantite }))} />
                          ))}
                        </Liste>
                      </div>
                    );
                  })}
                </section>
              ))}
            </div>
          </Carte>
        )}
        {cartePasse}
      </div>
    </>
  );
}

function LignePreparation({ item, modifiable, onCocher, onQuantite }) {
  const [saisie, setSaisie] = React.useState(null);
  const id = React.useId();
  const valider = () => {
    const texte = String(saisie ?? '').trim().replace(',', '.');
    setSaisie(null);
    if (saisie == null) return;
    const n = texte === '' ? null : Number(texte);
    if (n != null && (!Number.isFinite(n) || n < 0)) { notify('Vérifiez la quantité saisie.', 'warning'); return; }
    if (n !== (item.quantite ?? null)) onQuantite(n);
  };
  return (
    <li className="esp-preparation" data-fait={item.fait ? 'oui' : 'non'}>
      <label className="esp-preparation-case">
        <input type="checkbox" checked={item.fait === true} disabled={!modifiable} onChange={onCocher} />
        <span id={id}>{item.label}</span>
      </label>
      {modifiable ? (
        <input className="esp-quantite" data-saisie-libre="" type="text" inputMode="decimal" aria-labelledby={id} data-no-translate="" value={saisie ?? (item.quantite ?? '')}
          onChange={(e) => setSaisie(e.target.value)} onBlur={valider} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setSaisie(null); }} />
      ) : <Nombre>{item.quantite ?? ''}</Nombre>}
      <span className="esp-unite">{item.unite || ''}</span>
    </li>
  );
}
