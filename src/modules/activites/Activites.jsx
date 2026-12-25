import React from 'react';
import { CalendarDays, Plus, ScanLine, Trash2, X } from 'lucide-react';
import AccueilModule from '../../components/parcours/AccueilModule.jsx';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import OngletsHotel from '../hebergement/OngletsHotel.jsx';
import { ECRAN_ACCUEIL, useEcranModule } from '../../components/parcours/useEcranModule.js';
import { Btn, Compte, GroupeListe, NavPeriode, Rangee } from '../../components/ui/index.jsx';
import ChampRecherche from '../../components/ui/ChampRecherche.jsx';
import { BandeCouleurs, CarteCouleur } from '../../components/ui/Couleurs.jsx';
import { Fenetre, st } from '../../components/ui/Fenetres.jsx';
import SearchToggle from '../../components/ui/SearchToggle.jsx';
import { useIsMobile } from '../../hooks/useIsMobile.js';
import { notify } from '../../components/toast/index.js';
import { canManageModule } from '../../data/demoData.js';
import { formatDateLongue } from '../../utils/dateHelpers.js';
import { jourAbrege, zurichAjouterJours, zurichToday } from '../../utils/zurichTime.js';
import { Case, Champ, DuAu, Liste, PageHotel, Puce, Vide, enNombre, h } from '../hebergement/hotelUi.jsx';
import {
  CATEGORIES_DROIT, STATUTS_INSCRIPTION, activitesDuJour, chf, dateCourte, droitsRestants, equipeDe, heureZurich, inscriptionsActives,
  isoZurich, jourZurich, libelleDe, nomPersonne, placesPrises, placesRestantes, sejoursActifs, tonDe, trouverSejour,
  useActivites, useChambres, useConsommations, useForfaitDroits, useForfaits, useInscriptions, useSejours,
} from '../hebergement/hotelData.js';
import { estDirectionHotel } from '../hebergement/gardesHotel.js';
import InscriptionsSejour from './InscriptionsSejour.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Activités (branche Hôtel, lot H5) : le programme (une activité, ses places,
// ses inscrits, la présence), le pointage des consommations d'un séjour sur
// ses droits all inclusive (bracelet ou nom), et, pour la direction, les
// forfaits et leurs droits. Un écran par tâche sur le socle des parcours.
//
// Droits : toute l'équipe lit, inscrit et pointe (RLS idem) ; créer ou
// modifier une activité, supprimer une inscription ou une consommation
// demandent la case Modifier d'Activités ; les forfaits sont à la direction.
// ─────────────────────────────────────────────────────────────────────────────

const TITRES = { programme: 'Programme', pointage: 'Séjour et consommations', forfaits: 'Forfaits' };

function useAujourdhui() {
  const [jour, setJour] = React.useState(() => zurichToday());
  React.useEffect(() => {
    const id = setInterval(() => setJour(zurichToday()), 60000);
    return () => clearInterval(id);
  }, []);
  return jour;
}

const activiteVide = (jour) => ({ titre: '', description: '', lieu: '', jour, debut: '10:00', fin: '11:00', places: '', prix: '', inclusForfait: true, responsable: '', annulee: false, repetition: 'aucune' });

// Lot 6b : une activité qui revient se crée une fois pour la semaine ou le mois.
const REPETITIONS = [
  { id: 'aucune', label: 'Une seule fois', jours: [0] },
  { id: 'jour', label: 'Chaque jour pendant une semaine', jours: [0, 1, 2, 3, 4, 5, 6] },
  { id: 'semaine', label: 'Chaque semaine pendant un mois', jours: [0, 7, 14, 21] },
];

function ActiviteForm({ activite, equipe, activites, aujourdhui, onClose }) {
  const [f, setF] = React.useState(() => (activite
    ? { ...activite, jour: jourZurich(activite.debut), debut: heureZurich(activite.debut), fin: heureZurich(activite.fin), places: activite.places == null ? '' : String(activite.places), prix: activite.prix ? String(activite.prix) : '', responsable: activite.responsable || '' }
    : activiteVide(aujourdhui)));
  const [erreur, setErreur] = React.useState('');
  const [enCours, setEnCours] = React.useState(false);
  const champ = (k) => (ev) => setF((p) => ({ ...p, [k]: ev.target.value }));
  const enregistrer = async () => {
    setErreur('');
    if (!f.titre.trim()) { setErreur('Indiquez le titre pour continuer.'); return; }
    if (!f.jour || !f.debut || !f.fin || f.fin <= f.debut) { setErreur('La fin doit suivre le début.'); return; }
    setEnCours(true);
    const valeurs = {
      titre: f.titre.trim(), description: f.description.trim() || null, lieu: f.lieu.trim() || null,
      debut: isoZurich(f.jour, f.debut), fin: isoZurich(f.jour, f.fin),
      places: String(f.places).trim() === '' ? null : Math.max(1, parseInt(f.places, 10) || 1),
      prix: Number(String(f.prix).replace(',', '.')) || 0, inclus_forfait: !!f.inclusForfait, responsable: f.responsable || null, annulee: !!f.annulee,
    };
    let res;
    const decalages = activite ? [0] : (REPETITIONS.find((r) => r.id === f.repetition) || REPETITIONS[0]).jours;
    if (activite) res = await activites.modifier(activite.id, valeurs);
    else {
      for (const d of decalages) {
        const jour = zurichAjouterJours(f.jour, d);
        res = await activites.inserer({ ...valeurs, debut: isoZurich(jour, f.debut), fin: isoZurich(jour, f.fin) });
        if (res.error) break;
      }
    }
    setEnCours(false);
    if (res.error) { setErreur(res.error); return; }
    notify(activite ? 'L’activité a été modifiée.' : decalages.length > 1 ? `${decalages.length} activités créées.` : 'L’activité a été créée.', 'success');
    onClose();
  };
  return (
    <Fenetre
      id="activite-form"
      titre={activite ? 'Modifier l\'activité' : 'Nouvelle activité'}
      onClose={onClose}
      largeur={600}
      pied={(
        <>
          <button type="button" style={st.secondaire} onClick={onClose}>Annuler</button>
          <button type="button" data-tuto="activite-enregistrer" style={st.primaire} onClick={enregistrer} disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</button>
        </>
      )}
    >
      <div style={h.grille}>
        <Champ data-tuto="activite-titre" label="Titre" large><input style={h.saisie} value={f.titre} onChange={champ('titre')} placeholder="Yoga au lever du soleil, dégustation, randonnée…" autoFocus /></Champ>
        <Champ label="Jour"><input type="date" style={h.saisie} value={f.jour} onChange={champ('jour')} /></Champ>
        <Champ label="Lieu"><input style={h.saisie} value={f.lieu} onChange={champ('lieu')} placeholder="Terrasse, spa, départ réception…" /></Champ>
        <Champ label="Début"><input type="time" style={h.saisie} value={f.debut} onChange={champ('debut')} /></Champ>
        <Champ label="Fin"><input type="time" style={h.saisie} value={f.fin} onChange={champ('fin')} /></Champ>
        <Champ data-tuto="activite-places" label="Nombre de places (laissez vide si vous ne fixez pas de limite)"><input type="number" min="1" inputMode="numeric" style={h.saisie} value={f.places} onChange={champ('places')} /></Champ>
        <Champ label="Prix par personne (CHF, 0 = inclus)"><input type="number" min="0" step="0.05" inputMode="decimal" style={h.saisie} value={f.prix} onChange={champ('prix')} /></Champ>
        {!activite && (
          <Champ label="Répéter">
            <select style={h.saisie} value={f.repetition} onChange={champ('repetition')}>
              {REPETITIONS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </select>
          </Champ>
        )}
        <Champ label="Responsable">
          <select style={h.saisie} value={f.responsable} onChange={champ('responsable')}>
            <option value="">{'Personne'}</option>
            {equipe.map((u) => <option data-no-translate="" key={u.id} value={u.id}>{u.nom}</option>)}
          </select>
        </Champ>
        <Champ label="Description" large><textarea style={{ ...h.saisie, minHeight: 56 }} value={f.description} onChange={champ('description')} /></Champ>
      </div>
      <Case checked={!!f.inclusForfait} onChange={(ev) => setF((p) => ({ ...p, inclusForfait: ev.target.checked }))}>Incluse dans les forfaits</Case>
      {activite && (
        <Case checked={!!f.annulee} onChange={(ev) => setF((p) => ({ ...p, annulee: ev.target.checked }))}>L’activité a été annulée.</Case>
      )}
      {erreur && <div style={h.erreur} role="alert">{erreur}</div>}
    </Fenetre>
  );
}

function ActiviteFiche({ activite: a, sejours, inscriptions, chambres, peutGerer, onModifier, onClose }) {
  const mesInscriptions = inscriptions.rows.filter((i) => i.activiteId === a.id);
  const restantes = placesRestantes(a, inscriptions.rows);
  const [sejourId, setSejourId] = React.useState('');
  const [nb, setNb] = React.useState(1);
  const [erreur, setErreur] = React.useState('');
  const [enCours, setEnCours] = React.useState(false);
  const nomSejour = (id) => sejours.find((s) => s.id === id)?.nomHote || '';
  const numero = (id) => { const s = sejours.find((x) => x.id === id); return chambres.find((c) => c.id === s?.chambreId)?.numero || ''; };
  const dejaInscrits = new Set(mesInscriptions.filter((i) => i.statut !== 'annule').map((i) => i.sejourId));
  const candidats = sejoursActifs(sejours).filter((s) => !dejaInscrits.has(s.id)).sort((x, y) => x.nomHote.localeCompare(y.nomHote, 'fr'));

  const lancer = async (travail, message) => {
    setErreur('');
    setEnCours(true);
    const r = await travail();
    setEnCours(false);
    if (r?.error) setErreur(r.error); else if (message) notify(message, 'success');
  };
  const inscrire = () => lancer(async () => {
    if (!sejourId) return { error: 'Choisissez un séjour.' };
    const existante = mesInscriptions.find((i) => i.sejourId === sejourId);
    const r = existante
      ? await inscriptions.modifier(existante.id, { nb_personnes: nb, statut: 'inscrit' })
      : await inscriptions.inserer({ activite_id: a.id, sejour_id: sejourId, nb_personnes: nb });
    if (!r.error) { setSejourId(''); setNb(1); }
    return r;
  }, 'Séjour inscrit.');

  return (
    <Fenetre
      id="activite-fiche"
      titre={<span data-no-translate>{a.titre}</span>}
      sousTitre={<><span data-no-translate>{dateCourte(jourZurich(a.debut))}</span>, <span>de</span> <span data-no-translate>{heureZurich(a.debut)}</span> <span>à</span> <span data-no-translate>{heureZurich(a.fin)}</span>{a.lieu && <>, <span data-no-translate>{a.lieu}</span></>}{a.annulee && <> <Puce ton="danger">Annulée</Puce></>}</>}
      onClose={onClose}
      largeur={620}
      pied={peutGerer ? <button type="button" style={st.primaire} onClick={() => onModifier(a)}>Modifier</button> : null}
    >
      <div style={{ display: 'flex', gap: '4px 16px', flexWrap: 'wrap', alignItems: 'center' }}>
        <Puce ton={a.prix ? 'neutre' : 'success'}>{a.prix ? <><span data-no-translate>CHF {chf(a.prix)}</span> <span>par personne</span></> : 'Incluse'}</Puce>
        {a.places != null
          ? <Puce ton={restantes === 0 ? 'danger' : 'info'}><span data-no-translate>{placesPrises(a, inscriptions.rows)} / {a.places}</span> <span>places</span></Puce>
          : <Puce ton="info"><span data-no-translate>{placesPrises(a, inscriptions.rows)}</span> <span>inscrits, sans limite</span></Puce>}
        {a.responsable && <span style={h.detail}><span>Responsable :</span> <span data-no-translate>{nomPersonne(a.responsable)}</span></span>}
      </div>
      {a.description && <div style={{ fontSize: 14, color: 'var(--text)', lineHeight: 1.45 }} data-no-translate>{a.description}</div>}

      {!mesInscriptions.length && <p className="phrase">Personne n’est encore inscrit.</p>}
      {mesInscriptions.length > 0 && (
        <GroupeListe className="fenetre-bandes" titre="Inscrits">
          {mesInscriptions.map((i) => (
            <Rangee
              key={i.id} brut titre={nomSejour(i.sejourId)} data-inscription={i.id}
              detail={<>{numero(i.sejourId) && <><span>chambre</span> <span data-no-translate>{numero(i.sejourId)}</span>, </>}<span data-no-translate>{i.nbPersonnes}</span> <span>{i.nbPersonnes > 1 ? 'personnes' : 'personne'}</span></>}
              droite={i.statut === 'inscrit' ? null : <Puce ton={tonDe(STATUTS_INSCRIPTION, i.statut)}>{libelleDe(STATUTS_INSCRIPTION, i.statut)}</Puce>}
              geste={(
                <>
                  {i.statut === 'inscrit' && <Btn variant="success" onClick={() => lancer(() => inscriptions.modifier(i.id, { statut: 'present' }), 'Votre présence a été notée.')} disabled={enCours}>Présent</Btn>}
                  {i.statut !== 'annule' && (
                    <button type="button" className="picto" aria-label="Annuler l’inscription" title="Annuler l’inscription" disabled={enCours} onClick={() => lancer(() => inscriptions.modifier(i.id, { statut: 'annule' }), 'Votre inscription a été annulée.')}>
                      <X size={18} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  )}
                  {i.statut === 'annule' && peutGerer && (
                    <button type="button" className="picto picto--danger" aria-label="Supprimer l’inscription" title="Supprimer l’inscription" disabled={enCours} onClick={() => lancer(() => inscriptions.supprimer(i.id), 'Votre inscription a été supprimée.')}>
                      <Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  )}
                </>
              )}
            />
          ))}
        </GroupeListe>
      )}

      {!a.annulee && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 200px', minWidth: 0 }}>
            <Champ label="Inscrire un séjour">
              <select style={h.saisie} value={sejourId} onChange={(ev) => setSejourId(ev.target.value)}>
                <option value="">{'Choisir…'}</option>
                {candidats.map((s) => <option data-no-translate="" key={s.id} value={s.id}>{s.nomHote}{s.identifiant ? ` (${s.identifiant})` : ''}</option>)}
              </select>
            </Champ>
          </div>
          <div style={{ flex: '0 0 90px' }}>
            <Champ label="Personnes"><input type="number" min="1" max="50" inputMode="numeric" style={h.saisie} value={nb} onChange={(ev) => setNb(Math.max(1, parseInt(ev.target.value, 10) || 1))} /></Champ>
          </div>
          <button type="button" style={st.secondaire} onClick={inscrire} disabled={enCours || restantes === 0}>Inscrire</button>
        </div>
      )}
      {erreur && <div style={h.erreur} role="alert">{erreur}</div>}
    </Fenetre>
  );
}

function Pointage({ sejours, chambres, forfaits, droits, consommations, activites, inscriptions, aujourdhui, peutGerer }) {
  const [texte, setTexte] = React.useState('');
  const [sejourId, setSejourId] = React.useState(null);
  const [libre, setLibre] = React.useState('');
  const [erreur, setErreur] = React.useState('');
  const [enCours, setEnCours] = React.useState(false);
  const resultats = trouverSejour(sejours, texte);
  const sejour = sejourId ? sejours.find((s) => s.id === sejourId) || null : resultats.length === 1 ? resultats[0] : null;
  const forfait = sejour ? forfaits.find((f) => f.id === sejour.forfaitId) || null : null;
  const etats = sejour ? droitsRestants(droits, consommations.rows, sejour, aujourdhui) : [];
  const miennes = sejour ? consommations.rows.filter((c) => c.sejourId === sejour.id && c.jour === aujourdhui) : [];
  const mesActivites = sejour ? inscriptions.rows.filter((i) => i.sejourId === sejour.id && i.statut !== 'annule').map((i) => ({ i, a: activites.find((a) => a.id === i.activiteId) })).filter((x) => x.a && jourZurich(x.a.debut) >= aujourdhui).sort((x, y) => x.a.debut.localeCompare(y.a.debut)) : [];
  const numero = (s) => chambres.find((c) => c.id === s.chambreId)?.numero || '';

  const pointer = async (etat, libelle) => {
    setErreur('');
    setEnCours(true);
    const r = await consommations.inserer({ sejour_id: sejour.id, droit_id: etat ? etat.droit.id : null, libelle: etat ? etat.droit.libelle : libelle, quantite: 1, jour: aujourdhui });
    setEnCours(false);
    if (r.error) { setErreur(r.error); return; }
    notify('Consommation pointée.', 'success');
    setLibre('');
  };

  // Sans rien écrire, les séjours en maison sont là : toucher le nom suffit.
  const proposes = texte ? resultats : sejours.filter((s) => s.statut === 'en_maison').sort((x, y) => x.nomHote.localeCompare(y.nomHote, 'fr'));

  return (
    <div className="pile" data-pointage-activites="">
      <div className="pile-tete">
        <ChampRecherche
          value={texte} onChange={(v) => { setTexte(v); setSejourId(null); }} placeholder="Numéro de bracelet ou nom de l’hôte" autoFocus
          style={{ flex: '1 1 260px', maxWidth: 440 }}
        />
      </div>
      {!sejour && !proposes.length && <Vide>{texte ? 'Nous n’avons trouvé aucun séjour en cours qui corresponde à votre recherche.' : 'Aucun séjour en cours. Vous pouvez rechercher un hôte par son bracelet ou par son nom.'}</Vide>}
      {!sejour && proposes.length > 0 && (
        <GroupeListe titre={<Compte titre={texte ? 'Séjours trouvés' : 'En maison'} n={proposes.length} />}>
          {proposes.slice(0, 60).map((s) => (
            <Rangee
              key={s.id} brut titre={s.nomHote} data-pointage-sejour={s.id} onClick={() => setSejourId(s.id)}
              detail={<>{numero(s) ? <><span>chambre</span> <span data-no-translate>{numero(s)}</span></> : <span>sans chambre</span>}{s.identifiant && <>, <span>bracelet</span> <span data-no-translate>{s.identifiant}</span></>}</>}
              droite={<span data-no-translate>{forfaits.find((x) => x.id === s.forfaitId)?.nom || ''}</span>}
            />
          ))}
        </GroupeListe>
      )}
      {sejour && (
        <>
          <section className="bandeau hotel-bloc">
            <div className="hotel-bloc-tete" style={{ flexWrap: 'nowrap' }}>
              <div style={{ minWidth: 0 }}>
                <h2 className="groupe-titre" data-no-translate>{sejour.nomHote}</h2>
                <div style={h.detail}>
                  {numero(sejour) && <><span>chambre</span> <span data-no-translate>{numero(sejour)}</span>, </>}<DuAu du={sejour.arrivee} au={sejour.depart} />
                  {sejour.identifiant && <>, <span>bracelet</span> <span data-no-translate>{sejour.identifiant}</span></>}
                  , {forfait ? <><span>forfait</span> <span data-no-translate>{forfait.nom}</span></> : <span>sans forfait</span>}
                </div>
              </div>
              <button type="button" className="picto" aria-label="Changer de séjour" title="Changer de séjour" style={{ alignSelf: 'flex-start', margin: '-8px -10px 0 auto' }} onClick={() => { setTexte(''); setSejourId(null); }}>
                <X size={20} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 220px', minWidth: 0, maxWidth: 520 }}>
                <Champ label="Autre consommation"><input style={h.saisie} value={libre} onChange={(ev) => setLibre(ev.target.value)} placeholder="Serviette de piscine, location de vélo…" /></Champ>
              </div>
              <button type="button" style={st.secondaire} onClick={() => libre.trim() && pointer(null, libre.trim())} disabled={enCours || !libre.trim()}>Pointer</button>
            </div>
            {erreur && <p className="phrase" data-ton="danger" role="alert">{erreur}</p>}
          </section>
          {forfait && !etats.length && <Vide>Ce forfait n’a pas encore de droits.</Vide>}
          {forfait && etats.length > 0 && (
            <GroupeListe titre="Droits du forfait">
              {etats.map((e) => (
                <Rangee
                  key={e.droit.id} brut titre={e.droit.libelle} data-droit={e.droit.id}
                  detail={(
                    <>
                      <span>{libelleDe(CATEGORIES_DROIT, e.droit.categorie)}</span>
                      {e.droit.quantiteParSejour != null && <>, <span data-no-translate>{e.surSejour} / {e.droit.quantiteParSejour}</span> <span>sur le séjour</span></>}
                      {e.droit.quantiteParJour != null && <>, <span data-no-translate>{e.surJour} / {e.droit.quantiteParJour}</span> <span>aujourd’hui</span></>}
                      {e.droit.quantiteParSejour == null && e.droit.quantiteParJour == null && <>, <span>sans limite</span>{e.surJour ? <>, <span data-no-translate>{e.surJour}</span> <span>aujourd’hui</span></> : null}</>}
                    </>
                  )}
                  droite={e.epuise ? <Puce ton="danger">Épuisé</Puce> : null}
                  geste={e.epuise ? null : <Btn variant="success" onClick={() => pointer(e)} disabled={enCours}>Pointer</Btn>}
                />
              ))}
            </GroupeListe>
          )}
          <InscriptionsSejour sejour={sejour} activites={activites} inscriptions={inscriptions} aujourdhui={aujourdhui} fenetre={false} />
          {mesActivites.length > 0 && (
            <GroupeListe titre="Itinéraire">
              {mesActivites.map(({ i, a }) => (
                <Rangee
                  key={i.id} brut titre={a.titre}
                  detail={<><span data-no-translate>{dateCourte(jourZurich(a.debut))} {heureZurich(a.debut)}</span>{a.lieu && <>, <span data-no-translate>{a.lieu}</span></>}</>}
                  droite={<><span data-no-translate>{i.nbPersonnes}</span> <span>{i.nbPersonnes > 1 ? 'personnes' : 'personne'}</span></>}
                />
              ))}
            </GroupeListe>
          )}
          {!miennes.length && <Vide>Aucune activité n’a été pointée aujourd’hui.</Vide>}
          {miennes.length > 0 && (
            <GroupeListe titre={<Compte titre="Pointé aujourd'hui" n={miennes.length} />}>
              {miennes.map((c) => (
                <Rangee
                  key={c.id} brut titre={`${c.libelle}${c.quantite !== 1 ? ` x ${c.quantite}` : ''}`} data-consommation={c.id}
                  detail={<span data-no-translate>{[heureZurich(c.at), nomPersonne(c.par)].filter(Boolean).join(', ')}</span>}
                  geste={peutGerer ? (
                    <button type="button" className="picto picto--danger" aria-label="Retirer ce pointage" title="Retirer ce pointage" onClick={async () => { const r = await consommations.supprimer(c.id); if (r.error) setErreur(r.error); else notify('La consommation a été retirée.', 'success'); }}>
                      <Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  ) : null}
                />
              ))}
            </GroupeListe>
          )}
        </>
      )}
    </div>
  );
}

export default function Activites({ user, etablissement }) {
  const etabId = etablissement?.id || null;
  const role = user?.role;
  const peutGerer = canManageModule(role, 'activites');
  const direction = estDirectionHotel(role);
  const aujourdhui = useAujourdhui();

  const activites = useActivites(etabId);
  const inscriptions = useInscriptions(etabId);
  const consommations = useConsommations(etabId);
  const forfaits = useForfaits(etabId);
  const droits = useForfaitDroits(etabId);
  const sejours = useSejours(etabId);
  const chambres = useChambres(etabId);
  const equipe = React.useMemo(() => equipeDe(etabId), [etabId]);

  // Les forfaits se règlent dans la page des réglages (section
  // 'activites_forfaits') : la tuile y mène.
  const ecransRepris = ['programme', 'pointage'];
  const { ecran, setEcran, retourAccueil } = useEcranModule('activites', { repris: ecransRepris });
  const [jour, setJour] = React.useState(aujourdhui);
  const [form, setForm] = React.useState(null); // { activite }
  const [ficheId, setFicheId] = React.useState(null);
  const [recherche, setRecherche] = React.useState('');

  const duJour = activitesDuJour(activites.rows, aujourdhui).filter((a) => !a.annulee);
  const aVenir = activites.rows.filter((a) => !a.annulee && jourZurich(a.debut) > jour && jourZurich(a.debut) <= zurichAjouterJours(jour, 7));
  const choisies = activitesDuJour(activites.rows, jour).filter((a) => !recherche || a.titre.toLowerCase().includes(recherche.toLowerCase()) || (a.lieu || '').toLowerCase().includes(recherche.toLowerCase()));
  const fiche = ficheId ? activites.rows.find((a) => a.id === ficheId) || null : null;
  const inscritsDuJour = duJour.reduce((n, a) => n + placesPrises(a, inscriptions.rows), 0);
  const pointagesDuJour = consommations.rows.filter((c) => c.jour === aujourdhui).length;
  // La rangée de couleur : les inscrits des sept jours, le programme du jour,
  // les places prises de ce jour (les activités sans limite n'y comptent pas).
  const semaine = Array.from({ length: 7 }, (_, i) => zurichAjouterJours(aujourdhui, i));
  const inscritsParJour = semaine.map((d) => activitesDuJour(activites.rows, d).filter((a) => !a.annulee).reduce((n, a) => n + placesPrises(a, inscriptions.rows), 0));
  const inscritsSemaine = inscritsParJour.reduce((n, x) => n + x, 0);
  const limitees = duJour.filter((a) => a.places != null);
  const placesDuJour = limitees.reduce((n, a) => n + a.places, 0);
  const prisesDuJour = Math.min(placesDuJour, limitees.reduce((n, a) => n + placesPrises(a, inscriptions.rows), 0));

  // Au téléphone, la loupe se tient dans la tête : le jour garde sa ligne.
  const telephone = useIsMobile();
  const loupe = <SearchToggle value={recherche} onChange={setRecherche} placeholder="Titre, lieu…" />;

  const tuiles = [
    { id: 'programme', libelle: 'Programme', Icone: CalendarDays, etat: <>{enNombre(duJour.length, 'activité aujourd\'hui', 'activités aujourd\'hui', 'Vous n’avez aucune activité aujourd’hui.')}{duJour.length > 0 && <>{inscritsDuJour ? ', ' : '. '}{enNombre(inscritsDuJour, 'inscrit', 'inscrits', 'Vous n’avez aucun inscrit.')}</>}</>, onClick: () => { setJour(aujourdhui); setEcran('programme'); } },
    { id: 'nouvelle', libelle: 'Nouvelle activité', Icone: Plus, visible: peutGerer, onClick: () => setForm({ activite: null }) },
    { id: 'pointage', libelle: 'Pointer une consommation', Icone: ScanLine, etat: enNombre(pointagesDuJour, 'pointage aujourd\'hui', 'pointages aujourd\'hui', 'Vous n’avez aucun pointage aujourd’hui.'), onClick: () => setEcran('pointage') },
  ];

  const ligneActivite = (a, quand = null) => {
    const restantes = placesRestantes(a, inscriptions.rows);
    return (
      <button key={a.id} type="button" className="hotel-ligne" style={h.ligne} onClick={() => setFicheId(a.id)} data-activite={a.id}>
        <span style={h.ligneGauche}>
          <span style={h.nomHote} data-no-translate>{a.titre}</span>
          <span style={h.detail}>{quand && <><span data-no-translate>{quand}</span>, </>}<span>de</span> <span data-no-translate>{heureZurich(a.debut)}</span> <span>à</span> <span data-no-translate>{heureZurich(a.fin)}</span>{a.lieu && <>, <span data-no-translate>{a.lieu}</span></>}{a.responsable && <>, <span data-no-translate>{nomPersonne(a.responsable)}</span></>}</span>
        </span>
        <span style={h.ligneDroite}>
          {a.annulee && <Puce ton="danger">Annulée</Puce>}
          {!a.annulee && (a.places != null
            ? <Puce ton={restantes === 0 ? 'danger' : 'info'}><span data-no-translate>{placesPrises(a, inscriptions.rows)} / {a.places}</span></Puce>
            : <Puce ton="info"><span data-no-translate>{placesPrises(a, inscriptions.rows)}</span> <span>inscrits</span></Puce>)}
          {a.prix > 0 && <span style={h.detail} data-no-translate>CHF {chf(a.prix)}</span>}
        </span>
      </button>
    );
  };

  const etatLecture = activites.status === 'absent' ? 'Les activités ne sont pas encore activées sur la base de données.'
    : activites.status === 'error' ? 'Nous n’avons pas pu récupérer les activités. Nouvel essai en cours…' : null;

  return (
    <section className="activites" style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0, maxWidth: '100%' }}>
      {!etabId && <Vide>Choisissez un établissement pour continuer.</Vide>}
      {etabId && ecran === ECRAN_ACCUEIL && (
        <PageHotel>
          <div className="pile-tete"><OngletsHotel page="activites" user={user} etablissement={etablissement} /></div>
          {activites.status === 'ready' && (
            <BandeCouleurs data-hotel-couleurs="">
              <CarteCouleur
                ton="soleil" titre="Inscrits" sous="Sept prochains jours" valeur={inscritsSemaine} unite={inscritsSemaine > 1 ? 'inscrits' : 'inscrit'}
                vide={inscritsSemaine ? null : 'Vous n’avez aucun inscrit dans les sept prochains jours.'}
                barres={{ valeurs: inscritsParJour, libelles: semaine.map((d) => jourAbrege(d, aujourdhui)), fort: 0 }}
                onOuvrir={() => setEcran('programme')} libelleOuvrir="Ouvrir le programme"
              />
              <CarteCouleur
                titre="Aujourd'hui" vide={duJour.length ? null : 'Vous n’avez aucune activité aujourd’hui.'} onOuvrir={() => setEcran('programme')} libelleOuvrir="Ouvrir le programme"
                lignes={duJour.slice(0, 4).map((a) => ({
                  id: a.id, titre: <span data-no-translate>{a.titre}</span>,
                  detail: <span data-no-translate>{heureZurich(a.debut)}{a.lieu ? `, ${a.lieu}` : ''}</span>,
                  droite: <span data-no-translate>{placesPrises(a, inscriptions.rows)}{a.places != null ? ` / ${a.places}` : ''}</span>,
                }))}
              />
              {placesDuJour > 0 && (
                <CarteCouleur
                  ton="ciel" titre="Places du jour" valeur={`${prisesDuJour} / ${placesDuJour}`} unite={prisesDuJour > 1 ? 'places prises' : 'place prise'}
                  arc={{ total: placesDuJour, parts: [
                    { id: 'prises', valeur: prisesDuJour, mot: prisesDuJour > 1 ? 'prises' : 'prise', couleur: 'var(--serie-1)' },
                    { id: 'libres', valeur: placesDuJour - prisesDuJour, mot: placesDuJour - prisesDuJour > 1 ? 'libres' : 'libre', couleur: 'var(--arc-libre)' },
                  ] }}
                />
              )}
            </BandeCouleurs>
          )}
          {etatLecture && <Vide>{etatLecture}</Vide>}
          <AccueilModule tuiles={tuiles} />
        </PageHotel>
      )}
      {etabId && ecran !== ECRAN_ACCUEIL && (
        <EcranTache
          titre={TITRES[ecran] || ''}
          onRetour={retourAccueil}
          actions={ecran === 'programme' && (telephone || peutGerer) ? (
            <>
              {telephone && loupe}
              {peutGerer && (
                <Btn variant="primary" onClick={() => setForm({ activite: null })} style={{ minHeight: 48, padding: '10px 16px', fontSize: 14 }}>
                  <Plus size={18} strokeWidth={1.75} aria-hidden="true" />
                  <span>Nouvelle activité</span>
                </Btn>
              )}
            </>
          ) : null}
        />
      )}

      {etabId && ecran === 'programme' && (
        <>
          <NavPeriode
            titre={<span data-no-translate>{formatDateLongue(jour)}</span>}
            precedent="Jour précédent" suivant="Jour suivant"
            onPrecedent={() => setJour((d) => zurichAjouterJours(d, -1))} onSuivant={() => setJour((d) => zurichAjouterJours(d, 1))}
            date={jour} onDate={(d) => d && setJour(d)} libelleDate="Choisir un jour"
            onAujourdhui={jour !== aujourdhui ? () => setJour(aujourdhui) : undefined}
          >
            {!telephone && loupe}
          </NavPeriode>
          {choisies.length ? <Liste>{choisies.map((a) => ligneActivite(a))}</Liste> : <Vide>Vous n’avez pas d’activité prévue à cette date.</Vide>}
          {aVenir.length > 0 && (
            <>
              <div style={h.sousTitre}>Sept prochains jours</div>
              <Liste>{aVenir.slice(0, 50).map((a) => ligneActivite(a, dateCourte(jourZurich(a.debut))))}</Liste>
            </>
          )}
        </>
      )}
      {etabId && ecran === 'pointage' && (
        <Pointage sejours={sejours.rows} chambres={chambres.rows} forfaits={forfaits.rows} droits={droits.rows} consommations={consommations} activites={activites.rows} inscriptions={inscriptions} aujourdhui={aujourdhui} peutGerer={peutGerer} />
      )}

      {form && <ActiviteForm activite={form.activite} equipe={equipe} activites={activites} aujourdhui={aujourdhui} onClose={() => setForm(null)} />}
      {fiche && !form && (
        <ActiviteFiche activite={fiche} sejours={sejours.rows} inscriptions={inscriptions} chambres={chambres.rows} peutGerer={peutGerer} onModifier={(a) => setForm({ activite: a })} onClose={() => setFicheId(null)} />
      )}
    </section>
  );
}

export { inscriptionsActives };
