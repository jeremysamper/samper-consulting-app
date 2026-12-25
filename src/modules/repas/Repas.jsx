import React from 'react';
import { BellRing, ChefHat, Croissant, Plus, Printer, X } from 'lucide-react';
import AccueilModule from '../../components/parcours/AccueilModule.jsx';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import OngletsHotel from '../hebergement/OngletsHotel.jsx';
import { ECRAN_ACCUEIL, useEcranModule } from '../../components/parcours/useEcranModule.js';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { Btn } from '../../components/ui/index.jsx';
import { BandeCouleurs, CarteCouleur } from '../../components/ui/Couleurs.jsx';
import { BoutonActions, Fenetre, st } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import { canManageModule } from '../../data/demoData.js';
import { LigneRegler } from '../../components/ui/BoutonRegler.jsx';
import { useReglagesModule } from '../../hooks/useReglagesModule.js';
import { zurichAjouterJours, zurichToday } from '../../utils/zurichTime.js';
import { Champ, Liste, PageHotel, Puce, Vide, enNombre, h } from '../hebergement/hotelUi.jsx';
import {
  PENSIONS, REPAS, STATUTS_ROOM_SERVICE, chf, commandeOuverte, couvertsRepas, dateCourte, heureZurich, isoZurich, libelleDe, nomPersonne, personnes,
  sejoursActifs, tonDe, totalArticles, useChambres, useHotes, useLignesSejour, useOccupants, useReservationsLegeres, useRoomService, useSejourLiens, useSejours,
  useVigilances,
} from '../hebergement/hotelData.js';
import { VigilancesCourtes } from '../../components/vigilance/Vigilance.jsx';
import { allergiesSansAlerte, pourLaCuisineEtLaSalle, vigilancesDuSejour } from '../../components/vigilance/vigilances.js';
import RecapCuisine from './RecapCuisine.jsx';
import { recapCuisine } from './recapCuisine.js';
import { labelAllergene } from '../../utils/allergenes.js';

// ─────────────────────────────────────────────────────────────────────────────
// Repas hôtel (branche Hôtel, lot H7) : les couverts des repas d'après les
// pensions des séjours (petit-déjeuner, déjeuner, dîner, aujourd'hui et
// demain, avec les allergies des fiches hôtes), et le room service (prendre
// une commande, la passer en cuisine, la livrer, la porter sur la note de
// séjour). Un écran par tâche sur le socle des parcours. Refonte Hôtel, lot
// 2a (04.12.2026) : le récapitulatif cuisine (RecapCuisine.jsx), en tête.
//
// Droits : toute l'équipe lit, prend une commande et la fait avancer ;
// corriger les articles ou supprimer demande la case Modifier de Repas hôtel ;
// porter sur la note demande la case Modifier d'Hébergement (lignes de note).
//
// Lot 4 de la refonte : les points de vigilance destinés à la cuisine ou à la
// salle s'affichent sur chaque couvert et sur chaque commande. Le
// récapitulatif cuisine les lit par la fonction cuisine_recap, qui retrouve
// aussi ceux des fiches des autres personnes du séjour.
// ─────────────────────────────────────────────────────────────────────────────

const TITRES = { cuisine: 'Récapitulatif cuisine', couverts: 'Couverts du jour', room_service: 'Room service' };
// Lot 6b : « 15 petits-déjeuners », jamais « 15 petit-déjeuner ».
const MOTS_REPAS = {
  petit_dejeuner: ['petit-déjeuner', 'petits-déjeuners'],
  dejeuner: ['déjeuner', 'déjeuners'],
  diner: ['dîner', 'dîners'],
};
const motRepas = (id, n) => (MOTS_REPAS[id] || ['', ''])[n > 1 ? 1 : 0];
const LIBELLE_FRAIS = 'Frais de service';
// « 07:00 à 10:30 ».
const PlageHoraire = ({ plage }) => (plage ? <><span data-no-translate>{plage.debut}</span> <span>à</span> <span data-no-translate>{plage.fin}</span></> : null);

function useAujourdhui() {
  const [jour, setJour] = React.useState(() => zurichToday());
  React.useEffect(() => {
    const id = setInterval(() => setJour(zurichToday()), 60000);
    return () => clearInterval(id);
  }, []);
  return jour;
}

const articleVide = () => ({ libelle: '', quantite: 1, prix: '' });

function CommandeForm({ commande, sejours, chambres, roomService, aujourdhui, carte = [], frais = 0, vigilancesDe = null, onClose }) {
  const [f, setF] = React.useState(() => (commande
    ? { sejourId: commande.sejourId, articles: commande.articles.map((a) => ({ ...a, prix: String(a.prix) })), heure: commande.souhaiteA ? heureZurich(commande.souhaiteA) : '', note: commande.note }
    : { sejourId: '', articles: [articleVide()], heure: '', note: '' }));
  const [erreur, setErreur] = React.useState('');
  const [enCours, setEnCours] = React.useState(false);
  const actifs = sejoursActifs(sejours).sort((a, b) => a.nomHote.localeCompare(b.nomHote, 'fr'));
  const numero = (s) => chambres.find((c) => c.id === s?.chambreId)?.numero || '';
  const majArticle = (i, k, v) => setF((p) => ({ ...p, articles: p.articles.map((a, j) => (j === i ? { ...a, [k]: v } : a)) }));
  // Lot 6b : un toucher sur un article de la carte (Réglages, Repas hôtel)
  // l'ajoute avec son prix, ou ajoute un de plus s'il est déjà là.
  const ajouterDeLaCarte = (art) => setF((p) => {
    const i = p.articles.findIndex((a) => a.libelle.trim().toLowerCase() === art.libelle.toLowerCase());
    if (i >= 0) return { ...p, articles: p.articles.map((a, j) => (j === i ? { ...a, quantite: (Number(a.quantite) || 1) + 1 } : a)) };
    const remplis = p.articles.filter((a) => a.libelle.trim());
    return { ...p, articles: [...remplis, { libelle: art.libelle, quantite: 1, prix: String(art.prix) }] };
  });
  const avecFrais = !commande && frais > 0;
  const total = totalArticles(f.articles.map((a) => ({ ...a, prix: Number(String(a.prix).replace(',', '.')) || 0 }))) + (avecFrais ? frais : 0);

  const enregistrer = async () => {
    setErreur('');
    const s = sejours.find((x) => x.id === f.sejourId);
    if (!s) { setErreur('Choisissez un séjour.'); return; }
    const articles = f.articles.filter((a) => a.libelle.trim()).map((a) => ({ libelle: a.libelle.trim(), quantite: Math.max(1, Number(a.quantite) || 1), prix: Math.max(0, Number(String(a.prix).replace(',', '.')) || 0) }));
    if (!articles.length) { setErreur('Au moins un article avec un libellé.'); return; }
    if (avecFrais && !articles.some((a) => a.libelle === LIBELLE_FRAIS)) articles.push({ libelle: LIBELLE_FRAIS, quantite: 1, prix: frais });
    setEnCours(true);
    const valeurs = { sejour_id: s.id, chambre_id: s.chambreId || null, articles, souhaite_a: f.heure ? isoZurich(aujourdhui, f.heure) : null, note: f.note.trim() || null };
    const res = commande ? await roomService.modifier(commande.id, valeurs) : await roomService.inserer(valeurs);
    setEnCours(false);
    if (res.error) { setErreur(res.error); return; }
    notify(commande ? 'Votre commande a été modifiée.' : 'Commande prise.', 'success');
    onClose();
  };

  return (
    <Fenetre
      id="commande-form"
      titre={commande ? 'Modifier la commande' : 'Nouvelle commande'}
      onClose={onClose}
      largeur={620}
      pied={(
        <>
          <button type="button" style={st.secondaire} onClick={onClose}>Annuler</button>
          <button type="button" data-tuto="repas-enregistrer" style={st.primaire} onClick={enregistrer} disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</button>
        </>
      )}
    >
      <div style={h.grille}>
        <Champ data-tuto="repas-sejour" label="Séjour" large>
          <select style={h.saisie} value={f.sejourId} onChange={(ev) => setF((p) => ({ ...p, sejourId: ev.target.value }))} autoFocus>
            <option value="">{'Choisir…'}</option>
            {actifs.map((s) => <option data-no-translate="" key={s.id} value={s.id}>{s.nomHote}{numero(s) ? ` (ch. ${numero(s)})` : ''}</option>)}
          </select>
        </Champ>
        <Champ label="Heure souhaitée"><input type="time" style={h.saisie} value={f.heure} onChange={(ev) => setF((p) => ({ ...p, heure: ev.target.value }))} /></Champ>
        <Champ label="Note"><input style={h.saisie} value={f.note} onChange={(ev) => setF((p) => ({ ...p, note: ev.target.value }))} placeholder="Sans oignon, frapper doucement…" /></Champ>
      </div>
      {(() => {
        const choisi = vigilancesDe ? sejours.find((x) => x.id === f.sejourId) : null;
        const liste = choisi ? vigilancesDe(choisi) : [];
        if (!liste.length) return null;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} data-vigilances-commande="">
            <div style={h.sousTitre}>Points de vigilance de la chambre</div>
            <VigilancesCourtes vigilances={liste} max={6} />
          </div>
        );
      })()}
      {carte.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={h.sousTitre}>Carte du room service</div>
          <div className="touches touches--libres repas-carte" role="group" aria-label="Carte du room service" style={{ '--case': '148px' }}>
            {carte.map((art) => {
              const pris = Number(f.articles.find((a) => a.libelle.trim().toLowerCase() === art.libelle.toLowerCase())?.quantite) || 0;
              return (
                <button key={art.libelle} type="button" aria-pressed={pris > 0} onClick={() => ajouterDeLaCarte(art)}>
                  <span data-no-translate>{art.libelle}</span>
                  <span className="repas-carte-prix" data-no-translate>{pris > 1 ? `${pris} x ` : ''}{chf(art.prix)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div>
        <div style={h.sousTitre}>Articles</div>
        {f.articles.map((a, i) => (
          <div key={i} className="repas-article">
            <input style={h.saisie} aria-label="Article" value={a.libelle} onChange={(ev) => majArticle(i, 'libelle', ev.target.value)} placeholder="Club sandwich, bouteille d’eau…" />
            <input type="number" min="1" inputMode="numeric" style={h.saisie} value={a.quantite} onChange={(ev) => majArticle(i, 'quantite', ev.target.value)} aria-label="Quantité" />
            <input type="number" min="0" step="0.05" inputMode="decimal" style={h.saisie} value={a.prix} onChange={(ev) => majArticle(i, 'prix', ev.target.value)} placeholder="CHF" aria-label="Prix" />
            {f.articles.length > 1 && (
              <button type="button" className="picto" aria-label="Retirer l’article" title="Retirer l’article" onClick={() => setF((p) => ({ ...p, articles: p.articles.filter((_, j) => j !== i) }))}>
                <X size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
            )}
          </div>
        ))}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, flexWrap: 'wrap', gap: 8 }}>
          <Btn onClick={() => setF((p) => ({ ...p, articles: [...p.articles, articleVide()] }))}>Ajouter un article</Btn>
          <span style={{ fontSize: 'var(--t2)', color: 'var(--text2)', fontVariantNumeric: 'tabular-nums' }}>
            <span style={{ color: 'var(--text)', fontWeight: 'var(--g3)' }}><span>Total</span> <span data-no-translate>CHF {chf(total)}</span></span>
            {avecFrais && <>, <span>dont frais de service</span> <span data-no-translate>CHF {chf(frais)}</span></>}
          </span>
        </div>
      </div>
      {erreur && <div style={h.erreur} role="alert">{erreur}</div>}
    </Fenetre>
  );
}

export default function Repas({ user, etablissement }) {
  const etabId = etablissement?.id || null;
  const role = user?.role;
  const peutGerer = canManageModule(role, 'repas');
  const peutNoter = canManageModule(role, 'hebergement');
  const aujourdhui = useAujourdhui();

  const sejours = useSejours(etabId);
  const chambres = useChambres(etabId);
  const hotes = useHotes(etabId);
  const roomService = useRoomService(etabId);
  const lignes = useLignesSejour(etabId, { actif: peutNoter });
  // Lot 6b : horaires, room service et carte (Réglages, Repas hôtel).
  const { reglages: reglagesRepas } = useReglagesModule(etabId, 'repas');

  const { ecran, setEcran, retourAccueil } = useEcranModule('repas', { repris: ['cuisine', 'couverts', 'room_service'] });
  // Récapitulatif cuisine : les tables reliées ne sont lues que sur son écran ;
  // les occupants (âges, fiches propres) seulement pour qui gère l'hébergement,
  // seul rôle que la base laisse les lire (sejour_occupants_select).
  const surRecap = ecran === 'cuisine';
  const actionImprimer = React.useRef(null);
  const occupants = useOccupants(etabId, { actif: surRecap && peutNoter });
  const liens = useSejourLiens(etabId, { actif: surRecap });
  const reservations = useReservationsLegeres(etabId, { actif: surRecap });
  const vigilances = useVigilances(etabId);
  const [jour, setJour] = React.useState('aujourdhui');
  const [vue, setVue] = React.useState('ouvertes');
  const [form, setForm] = React.useState(null); // { commande }
  const [erreur, setErreur] = React.useState('');

  const jourChoisi = jour === 'demain' ? zurichAjouterJours(aujourdhui, 1) : aujourdhui;
  const parRepas = Object.fromEntries(REPAS.map((r) => [r.id, couvertsRepas(sejours.rows, jourChoisi, r.id)]));
  const nb = (liste) => liste.reduce((n, s) => n + personnes(s), 0);
  const numero = (s) => chambres.rows.find((c) => c.id === s.chambreId)?.numero || '';
  const hoteDe = (s) => hotes.rows.find((x) => x.id === s.hoteId) || null;
  const sejourDe = (id) => sejours.rows.find((s) => s.id === id) || null;
  const vigilancesDe = (s, j = aujourdhui) => pourLaCuisineEtLaSalle(vigilancesDuSejour(vigilances.rows, s, { occupants: occupants.rows, jour: j }));
  const ouvertes = roomService.rows.filter(commandeOuverte);
  const commandes = roomService.rows.filter((c) => (vue === 'ouvertes' ? commandeOuverte(c) : !commandeOuverte(c) && String(c.createdAt || '').slice(0, 10) >= zurichAjouterJours(aujourdhui, -2)));

  const changer = async (c, valeurs, message) => {
    setErreur('');
    const r = await roomService.modifier(c.id, valeurs);
    if (r.error) setErreur(r.error); else if (message) notify(message, 'success');
    return r;
  };
  // Porter sur la note : une ligne extra par commande livrée, puis la commande est marquée portée.
  const porterSurNote = async (c) => {
    setErreur('');
    const s = sejourDe(c.sejourId);
    if (!s) return;
    const libelle = `Room service, ${c.articles.map((a) => `${a.quantite > 1 ? `${a.quantite} ` : ''}${a.libelle}`).join(', ')}`.slice(0, 200);
    const r = await lignes.inserer({ sejour_id: s.id, jour: String(c.livreeAt || c.createdAt || '').slice(0, 10) || aujourdhui, type: 'extra', libelle, quantite: 1, prix_unitaire: c.total, tva_taux: null });
    if (r.error) { setErreur(r.error); return; }
    await changer(c, { portee_sur_note: true }, 'Commande portée sur la note de séjour.');
  };

  const recapDuSoir = React.useMemo(() => recapCuisine({ sejours: sejours.rows, chambres: chambres.rows, hotes: hotes.rows, vigilances: vigilances.rows, jour: aujourdhui, repas: 'diner' }), [sejours.rows, chambres.rows, hotes.rows, vigilances.rows, aujourdhui]);
  const allergiquesDuSoir = recapDuSoir.lignes.reduce((n, l) => n + l.personnes.length, 0);
  // La rangée de couleur : les couverts des trois repas, les allergies du
  // dîner, la part des hôtes présents qui dînent à l'hôtel.
  const couvertsDuJour = REPAS.map((r) => nb(couvertsRepas(sejours.rows, aujourdhui, r.id)));
  const totalCouverts = couvertsDuJour.reduce((n, x) => n + x, 0);
  const allergiesDuSoir = recapDuSoir.lignes.filter((l) => l.personnes.length);
  const presentsCeSoir = nb(sejours.rows.filter((s) => (s.statut === 'en_maison' || s.statut === 'prevu') && s.arrivee <= aujourdhui && s.depart > aujourdhui));
  const dinentCeSoir = Math.min(presentsCeSoir, recapDuSoir.couverts);
  const tuiles = [
    { id: 'cuisine', libelle: 'Récapitulatif cuisine', Icone: ChefHat, etat: <>{enNombre(recapDuSoir.couverts, 'couvert au dîner', 'couverts au dîner', 'Vous n’avez aucun couvert au dîner.')}{recapDuSoir.couverts > 0 && <>{allergiquesDuSoir ? ', ' : '. '}{enNombre(allergiquesDuSoir, 'personne allergique', 'personnes allergiques', 'Vous n’avez aucune allergie déclarée.')}</>}</>, onClick: () => setEcran('cuisine') },
    { id: 'couverts', libelle: 'Couverts du jour', Icone: Croissant, etat: <>{REPAS.map((r, i) => { const n = nb(couvertsRepas(sejours.rows, aujourdhui, r.id)); return <React.Fragment key={r.id}>{i > 0 && <span>, </span>}<span>{n}</span> <span>{motRepas(r.id, n)}</span></React.Fragment>; })}</>, onClick: () => { setJour('aujourdhui'); setEcran('couverts'); } },
    { id: 'room_service', libelle: 'Room service', Icone: BellRing, etat: <>{enNombre(ouvertes.length, 'commande à préparer', 'commandes à préparer', 'Vous n’avez aucune commande à préparer.')}{reglagesRepas.room_service.heures && <>{ouvertes.length ? ', ' : ' '}<span>{ouvertes.length ? 'ouvert de' : 'Ouvert de'}</span> <PlageHoraire plage={reglagesRepas.room_service.heures} /></>}</>, onClick: () => setEcran('room_service') },
    { id: 'nouvelle', libelle: 'Nouvelle commande', Icone: Plus, onClick: () => setForm({ commande: null }) },
  ];

  const etatLecture = roomService.status === 'absent' ? 'Le room service n’est pas encore activé sur la base de données.'
    : sejours.status === 'error' ? 'Nous n’avons pas pu récupérer les séjours. Nouvel essai en cours…' : null;

  return (
    <section className="repas" style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0, maxWidth: '100%' }}>
      {!etabId && <Vide>Choisissez un établissement pour continuer.</Vide>}
      {etabId && ecran === ECRAN_ACCUEIL && (
        <PageHotel>
          <div className="pile-tete">
            <OngletsHotel page="repas" user={user} etablissement={etablissement} />
            <LigneRegler section="repas" user={user} etablissement={etablissement} className="hotel-regler" />
          </div>
          {etatLecture && <Vide>{etatLecture}</Vide>}
          {sejours.status === 'ready' && (
            <BandeCouleurs data-hotel-couleurs="">
              <CarteCouleur
                ton="soleil" titre="Couverts du jour" valeur={totalCouverts} unite={totalCouverts > 1 ? 'couverts' : 'couvert'}
                vide={totalCouverts ? null : 'Personne ne mange à l’hôtel aujourd’hui.'}
                barres={{ valeurs: couvertsDuJour, libelles: ['Matin', 'Midi', 'Soir'] }}
                onOuvrir={() => { setJour('aujourdhui'); setEcran('couverts'); }} libelleOuvrir="Ouvrir les couverts"
              />
              <CarteCouleur
                titre="Allergies de ce soir" vide={allergiesDuSoir.length ? null : 'Aucune allergie déclarée pour le dîner.'}
                onOuvrir={() => setEcran('cuisine')} libelleOuvrir="Ouvrir le récapitulatif cuisine"
                lignes={allergiesDuSoir.slice(0, 4).map((l) => ({
                  id: l.sejourId, titre: <span data-no-translate>{l.nom}</span>,
                  detail: <span data-no-translate>{[...new Set(l.personnes.flatMap((p) => [...p.ids.map(labelAllergene), ...p.autres]))].join(', ')}</span>,
                  droite: l.numero ? <><span>ch.</span> <span data-no-translate>{l.numero}</span></> : null,
                }))}
              />
              {presentsCeSoir > 0 && (
                <CarteCouleur
                  ton="ciel" titre="Dîner ce soir" valeur={`${dinentCeSoir} / ${presentsCeSoir}`} unite={presentsCeSoir > 1 ? 'hôtes' : 'hôte'}
                  arc={{ total: presentsCeSoir, parts: [
                    { id: 'ici', valeur: dinentCeSoir, mot: 'à l\'hôtel', couleur: 'var(--serie-1)' },
                    { id: 'dehors', valeur: presentsCeSoir - dinentCeSoir, mot: 'sans dîner', couleur: 'var(--arc-libre)' },
                  ] }}
                />
              )}
            </BandeCouleurs>
          )}
          <AccueilModule tuiles={tuiles} />
        </PageHotel>
      )}
      {etabId && ecran !== ECRAN_ACCUEIL && (
        <EcranTache
          titre={TITRES[ecran] || ''}
          onRetour={retourAccueil}
          actions={ecran === 'cuisine' ? (
            <Btn variant="primary" data-tuto="repas-imprimer" onClick={() => actionImprimer.current?.imprimer()} style={{ minHeight: 48, padding: '10px 16px', fontSize: 14 }}>
              <Printer size={18} strokeWidth={1.75} aria-hidden="true" />
              <span>Imprimer</span>
            </Btn>
          ) : ecran === 'room_service' ? (
            <Btn variant="primary" onClick={() => setForm({ commande: null })} style={{ minHeight: 48, padding: '10px 16px', fontSize: 14 }}>
              <Plus size={18} strokeWidth={1.75} aria-hidden="true" />
              <span>Nouvelle commande</span>
            </Btn>
          ) : null}
        />
      )}

      {etabId && ecran === 'cuisine' && (
        <RecapCuisine sejours={sejours} chambres={chambres} hotes={hotes} occupants={occupants} liens={liens} reservations={reservations} vigilances={vigilances} user={user} aujourdhui={aujourdhui} etablissement={etablissement} actionImprimer={actionImprimer} />
      )}

      {etabId && ecran === 'couverts' && (
        <>
          <SegmentedTabs tabs={[{ id: 'aujourdhui', label: 'Aujourd\'hui' }, { id: 'demain', label: 'Demain' }]} active={jour} onChange={setJour} />
          <div className="hotel-page"><div className="bandeau"><div className="hotel-colonnes">
            {REPAS.map((r) => (
              <section key={r.id} style={{ minWidth: 0 }}>
                <h2 className="groupe-titre">{r.label}</h2>
                <div style={{ ...h.detail, marginBottom: 6 }}>{reglagesRepas.horaires[r.id] && <><PlageHoraire plage={reglagesRepas.horaires[r.id]} />, </>}<span>{nb(parRepas[r.id])}</span> <span>{nb(parRepas[r.id]) > 1 ? 'couverts' : 'couvert'}</span>, <span>{parRepas[r.id].length}</span> <span>{parRepas[r.id].length === 1 ? 'séjour' : 'séjours'}</span></div>
                {!parRepas[r.id].length && <div style={h.detail}>Personne pour ce repas.</div>}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  {parRepas[r.id].map((s) => {
                    const ho = hoteDe(s);
                    const vigs = vigilancesDe(s, jourChoisi);
                    const allergies = allergiesSansAlerte(ho?.allergies, vigs.slice(0, 3), s.nomHote);
                    return (
                      <div key={s.id} style={{ display: 'flex', gap: '2px 10px', alignItems: 'baseline', flexWrap: 'wrap', padding: '7px 0' }}>
                        <span style={h.nomHote} data-no-translate>{s.nomHote}</span>
                        <span style={h.detail}>{numero(s) && <><span>ch.</span> <span data-no-translate>{numero(s)}</span>, </>}<span data-no-translate>{personnes(s)}</span> <span>{personnes(s) > 1 ? 'personnes' : 'personne'}</span>, <span>{libelleDe(PENSIONS, s.pension)}</span></span>
                        {allergies && <span style={{ ...h.detail, color: 'var(--danger-text)' }} data-no-translate>{allergies}</span>}
                        {s.allergiesEtat === 'refus' && <span style={h.detail}>Refus de répondre sur les allergies</span>}
                        {vigs.length > 0 && <span style={{ flex: '1 1 100%', minWidth: 0 }}><VigilancesCourtes vigilances={vigs} max={3} /></span>}
                        {s.demandesSpeciales && <span style={h.detail} data-no-translate>{s.demandesSpeciales}</span>}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div></div></div>
        </>
      )}

      {etabId && ecran === 'room_service' && (
        <>
          <SegmentedTabs tabs={[{ id: 'ouvertes', label: 'À préparer' }, { id: 'faites', label: 'Livrées et annulées' }]} active={vue} onChange={setVue} />
          {!commandes.length && <Vide>{vue === 'ouvertes' ? 'Vous n’avez aucune commande à préparer.' : 'Vous n’avez livré ni annulé de commande ces trois derniers jours.'}</Vide>}
          <Liste>
            {commandes.map((c) => {
              const s = sejourDe(c.sejourId);
              // Les contrôles de la ligne, dans l'ordre de l'écran. Dès trois, le premier
              // (l'étape suivante de la commande) reste visible et le reste passe dans « Gérer ».
              const actions = [
                c.statut === 'recue' && { titre: 'En cuisine', onClick: () => changer(c, { statut: 'en_cuisine' }, 'Commande en cuisine.') },
                commandeOuverte(c) && { titre: 'Livrée', onClick: () => changer(c, { statut: 'livree' }, 'Votre commande a été livrée.') },
                commandeOuverte(c) && { titre: 'Annuler', onClick: () => changer(c, { statut: 'annulee' }, 'Votre commande a été annulée.') },
                c.statut === 'livree' && !c.porteeSurNote && peutNoter && c.total > 0 && { titre: 'Porter sur la note', onClick: () => porterSurNote(c) },
                peutGerer && commandeOuverte(c) && { titre: 'Modifier', onClick: () => setForm({ commande: c }) },
                peutGerer && !commandeOuverte(c) && !c.porteeSurNote && { titre: 'Supprimer', danger: true, onClick: async () => { const r = await roomService.supprimer(c.id); if (r.error) setErreur(r.error); else notify('Votre commande a été supprimée.', 'success'); } },
              ].filter(Boolean);
              const visibles = actions.length >= 3 ? actions.slice(0, 1) : actions;
              const auMenu = actions.length >= 3 ? actions.slice(1) : [];
              return (
                <div key={c.id} className="ligne-libre" style={{ ...h.ligne, cursor: 'default', flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                  <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                    <span style={h.nomHote} data-no-translate>{s?.nomHote || ''}</span>
                    {s && numero(s) && <span style={h.detail}><span>Chambre</span> <span data-no-translate>{numero(s)}</span></span>}
                    {c.souhaiteA && <span style={h.detail}><span>pour</span> <span data-no-translate>{heureZurich(c.souhaiteA)}</span></span>}
                    <span style={{ flex: 1 }} />
                    <Puce ton={tonDe(STATUTS_ROOM_SERVICE, c.statut)}>{libelleDe(STATUTS_ROOM_SERVICE, c.statut)}</Puce>
                    {c.porteeSurNote && <Puce ton="neutre">Sur la note</Puce>}
                    <span style={{ fontFamily: 'var(--font-num)', fontSize: 15, color: 'var(--text)' }} data-no-translate>CHF {chf(c.total)}</span>
                  </div>
                  <div style={{ fontSize: 14, color: 'var(--text)' }} data-no-translate>{c.articles.map((a) => `${a.quantite > 1 ? `${a.quantite} x ` : ''}${a.libelle}`).join(', ')}</div>
                  {c.note && <div style={h.detail} data-no-translate>{c.note}</div>}
                  {s && commandeOuverte(c) && <VigilancesCourtes vigilances={vigilancesDe(s)} />}
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <span style={h.detail}><span>Prise par</span> <span data-no-translate>{nomPersonne(c.createdBy)}</span>{c.livreePar && <>, <span>livrée par</span> <span data-no-translate>{nomPersonne(c.livreePar)}</span></>}</span>
                    <span style={{ flex: 1 }} />
                    {visibles.map((a, i) => <Btn key={a.titre} variant={i === 0 && commandeOuverte(c) ? 'success' : 'ghost'} onClick={a.onClick}>{a.titre}</Btn>)}
                    {auMenu.length > 0 && (
                      <BoutonActions id={`repas-gerer-${c.id}`} label="Gérer" style={st.secondaire} titre="Gérer" sections={[{ items: auMenu }]} />
                    )}
                  </div>
                </div>
              );
            })}
          </Liste>
          {erreur && <div style={h.erreur} role="alert">{erreur}</div>}
        </>
      )}

      {form && <CommandeForm commande={form.commande} sejours={sejours.rows} chambres={chambres.rows} roomService={roomService} aujourdhui={aujourdhui} carte={reglagesRepas.carte} frais={reglagesRepas.room_service.frais} vigilancesDe={vigilancesDe} onClose={() => setForm(null)} />}
    </section>
  );
}
