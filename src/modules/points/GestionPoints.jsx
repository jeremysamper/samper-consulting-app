import React from 'react';
import { Check, Coins, Trophy } from 'lucide-react';
import { Btn, CarteRepere, Compte, Etat, GroupeListe, Precisions, Rangee } from '../../components/ui/index.jsx';
import { Fenetre, Options, st } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import { roles as ROLES } from '../moduleConfig.js';
import { useOrdreLectures } from '../../hooks/useOrdreLectures.js';
import {
  AJUSTEMENT_MAX, CATEGORIES_CADEAU, COUT_MAX, COUT_MIN, LIBELLES_CATEGORIES, LIBELLES_STATUTS, dateCourte, formatPoints,
} from './bareme.js';
import { messageErreurPoints, pointsService } from './pointsService.js';
import { rafraichirPointsEtat } from './pointsEtat.js';
import BandeauNonActualise from '../previsions/BandeauNonActualise.jsx';
import { NombrePoints, PodiumCartes, Vitrine } from './Podium.jsx';
import PhotoUploader from '../consultant-tools/PhotoUploader.jsx';
import { usePlanningMasques } from '../../hooks/usePlanningMasques.js';
import { classerEquipe, prochainCadeau } from './classement.js';

// ─────────────────────────────────────────────────────────────────────────────
// Gestion des points (qui gère « points », défaut consultant et patron) :
// l'accueil (cadeaux à remettre dans leur bandeau pétrole, podium, cadeaux déjà
// traités), le catalogue de la boutique, le classement de l'équipe avec
// exclusion et ajustement. Les réglages sont dans OngletReglages.jsx.
// Chaque écran ne propose que ce que la base accepte (RPC points_*).
// ─────────────────────────────────────────────────────────────────────────────

const TRAITEES_VISIBLES = 10;
const nomPersonne = (p) => [p?.prenom, p?.nom].filter(Boolean).join(' ') || 'Personne sans nom';
const libelleRole = (r) => ROLES[r]?.label || r || '';
const PODIUM_VIDE = "Vous n’avez aucun point gagné pour le moment.";

function useDonneesGestion(etabId) {
  const [donnees, setDonnees] = React.useState(null);
  const [echec, setEchec] = React.useState(false);
  const lectures = useOrdreLectures();
  const charger = React.useCallback(async () => {
    if (!etabId) return;
    const lecture = lectures.lancer(etabId);
    try {
      const [soldes, commandes, cadeaux] = await Promise.all([
        pointsService.soldes(etabId),
        pointsService.commandes(etabId),
        pointsService.cadeaux(etabId),
      ]);
      if (!lecture.appliquer()) return;
      setDonnees({ soldes, commandes, cadeaux });
      setEchec(false);
    } catch (err) {
      console.warn('[points] gestion', err);
      if (lecture.signalerEchec()) setEchec(true);
    }
  }, [etabId, lectures]);
  React.useEffect(() => { charger(); }, [charger]);
  return { donnees, echec, charger };
}

// ─── Accueil ────────────────────────────────────────────────────────────────
// L'écran d'arrivée de qui gère les points : les cadeaux à remettre, le podium,
// deux repères, puis les commandes déjà traitées. Rien n'est lu de plus que
// les autres onglets (soldes, commandes, cadeaux).

function OngletAccueil({ etabId, donnees, charger, onOnglet }) {
  const [aRefuser, setARefuser] = React.useState(null);
  const [note, setNote] = React.useState('');
  const [envoi, setEnvoi] = React.useState(false);
  const [toutes, setToutes] = React.useState(false);
  const { masques, status: statutMasques } = usePlanningMasques(etabId);
  const masquesLus = statutMasques === 'ready' || statutMasques === 'absent';
  const { podium } = React.useMemo(() => classerEquipe(donnees.soldes, masques), [donnees.soldes, masques]);
  const participants = (donnees.soldes || []).filter((p) => p.participant && !p.exclu);
  const total = participants.reduce((n, p) => n + (Number(p.solde) || 0), 0);
  const proche = prochainCadeau(donnees.soldes, donnees.cadeaux);

  const personne = (id) => donnees.soldes.find((p) => p.userId === id);
  const cadeau = (id) => donnees.cadeaux.find((c) => c.id === id);
  const aTraiter = donnees.commandes.filter((k) => k.statut === 'demandee');
  const traitees = donnees.commandes.filter((k) => k.statut !== 'demandee').slice(0, 50);

  const traiter = async (k, statut, noteTexte = null) => {
    setEnvoi(true);
    try {
      await pointsService.traiterCommande(k.id, statut, noteTexte);
      notify(statut === 'remise' ? 'Le cadeau a été remis.' : 'Votre commande a été refusée. Vos points vous ont été rendus.', 'success');
      setARefuser(null);
      setNote('');
      charger();
    } catch (err) {
      notify(messageErreurPoints(err), 'error');
    } finally {
      setEnvoi(false);
    }
  };

  const ligneDe = (k, { detail = null, geste = null }) => (
    <Rangee
      key={k.id} brut titre={cadeau(k.cadeauId)?.nom || 'Cadeau retiré'} droite={<NombrePoints n={k.cout} />} geste={geste}
      detail={<>{detail}<span data-no-translate>{[nomPersonne(personne(k.userId)), dateCourte(k.createdAt), k.note].filter(Boolean).join(', ')}</span></>}
    />
  );

  return (
    <>
      <section className={`bandeau${aTraiter.length ? ' ton-nuit' : ''}`} data-points-commandes="">
        <h2 className="groupe-titre">{aTraiter.length ? <Compte titre="Cadeaux à remettre" n={aTraiter.length} /> : 'Cadeaux à remettre'}</h2>
        {!aTraiter.length && <span className="couleur-sous">Vous n’avez aucune commande en attente.</span>}
        <div className={aTraiter.length > 1 ? 'deux-colonnes' : undefined}>
          {aTraiter.map((k) => ligneDe(k, {
            geste: (
              <span className="rangee-gestes">
                <Btn onClick={() => { setARefuser(k); setNote(''); }} disabled={envoi}>Refuser</Btn>
                <Btn variant="success" onClick={() => traiter(k, 'remise')} disabled={envoi}><Check size={18} strokeWidth={2} aria-hidden="true" /> <span>Remettre</span></Btn>
              </span>
            ),
          }))}
        </div>
      </section>

      {masquesLus && (podium.length
        ? <PodiumCartes podium={podium} onOuvrir={() => onOnglet('equipe')} />
        : <GroupeListe titre="Podium"><p>{PODIUM_VIDE}</p></GroupeListe>)}

      <div style={{ '--ton': 'var(--ton-doux)' }} data-points-accueil="">
        <CarteRepere
          Icone={Coins}
          valeur={formatPoints(total)}
          libelle={total > 1 ? "points à dépenser dans l’équipe" : "point à dépenser dans l’équipe"}
          detail={<><span data-no-translate>{participants.length}</span> <span>{participants.length > 1 ? 'personnes gagnent des points' : 'personne gagne des points'}</span></>}
          onClick={() => onOnglet('equipe')}
        />
        {proche ? (
          <CarteRepere
            Icone={Trophy}
            valeur={proche.ecart}
            libelle={proche.ecart > 1 ? 'points avant le prochain cadeau' : 'point avant le prochain cadeau'}
            detail={<span data-no-translate>{proche.cadeau.nom}, {nomPersonne(proche.personne)}</span>}
            onClick={() => onOnglet('boutique')}
          />
        ) : (
          <CarteRepere Icone={Trophy} texte="Vous n’avez pas encore assez de points pour un cadeau." />
        )}
      </div>

      {traitees.length > 0 && (
        <GroupeListe titre={<Compte titre="Cadeaux traités" n={traitees.length} />}>
          {(toutes ? traitees : traitees.slice(0, TRAITEES_VISIBLES)).map((k) => ligneDe(k, { detail: <><span>{LIBELLES_STATUTS[k.statut] || k.statut}</span>, </> }))}
          {!toutes && traitees.length > TRAITEES_VISIBLES && (
            <Rangee titre="Afficher tous les cadeaux traités" droite={traitees.length} onClick={() => setToutes(true)} />
          )}
        </GroupeListe>
      )}

      {aRefuser && (
        <Fenetre
          id="points-refuser"
          // titre-libre : formulation validée par Jérémy, 24.12.2026.
          titre="Voulez-vous refuser la commande ?"
          sousTitre="Les points sont rendus et le cadeau revient en stock."
          onClose={() => setARefuser(null)}
          pied={(
            <>
              <button type="button" style={st.secondaire} onClick={() => setARefuser(null)}>Annuler</button>
              <button type="button" style={st.primaire} disabled={envoi} onClick={() => traiter(aRefuser, 'refusee', note)}>Refuser</button>
            </>
          )}
        >
          <label style={st.label} htmlFor="points-note-refus">Note pour la personne (facultatif)</label>
          <input id="points-note-refus" style={st.champ} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
        </Fenetre>
      )}
    </>
  );
}

// ─── Boutique ───────────────────────────────────────────────────────────────

const CADEAU_VIDE = { nom: '', description: '', cout: '', stock: '', actif: true, categorie: 'commun' };

function OngletBoutique({ etabId, donnees, charger }) {
  const [edition, setEdition] = React.useState(null);
  const [envoi, setEnvoi] = React.useState(false);
  const commandes = (id) => donnees.commandes.some((k) => k.cadeauId === id);

  const enregistrer = async () => {
    const cout = Number(edition.cout);
    const stock = edition.stock === '' || edition.stock == null ? null : Number(edition.stock);
    if (!String(edition.nom || '').trim()) { notify('Donnez un nom au cadeau.', 'warning'); return; }
    if (!Number.isInteger(cout) || cout < COUT_MIN || cout > COUT_MAX) { notify('Le coût va de 100 à 10 000 points.', 'warning'); return; }
    if (stock != null && (!Number.isInteger(stock) || stock < 0)) { notify('Indiquez le stock en nombre entier. Vous pouvez laisser le champ vide si le stock est illimité.', 'warning'); return; }
    setEnvoi(true);
    try {
      await pointsService.enregistrerCadeau(etabId, { ...edition, cout, stock });
      notify('Le cadeau a été enregistré.', 'success');
      setEdition(null);
      charger();
    } catch (err) {
      notify(messageErreurPoints(err), 'error');
    } finally {
      setEnvoi(false);
    }
  };

  const supprimer = async () => {
    if (!edition?.id) return;
    if (commandes(edition.id)) {
      notify('Ce cadeau a déjà été commandé : décochez « Proposé en boutique » pour le retirer.', 'warning');
      return;
    }
    if (!window.confirm('Voulez-vous supprimer ce cadeau de la boutique ?')) return;
    setEnvoi(true);
    try {
      await pointsService.supprimerCadeau(edition.id);
      notify('Le cadeau a été supprimé.', 'success');
      setEdition(null);
      charger();
    } catch (err) {
      notify(err?.code === '23503'
        ? 'Ce cadeau a déjà été commandé : décochez « Proposé en boutique » pour le retirer.'
        : messageErreurPoints(err), 'error');
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <>
      <div className="groupe-tete">
        <h2 className="groupe-titre"><Compte titre="Catalogue" n={donnees.cadeaux.length} /></h2>
        <Btn variant="primary" onClick={() => setEdition({ ...CADEAU_VIDE })} style={{ marginLeft: 'auto' }}>Ajouter un cadeau</Btn>
      </div>
      {donnees.cadeaux.length === 0 ? (
        <p className="phrase">Vous n’avez pas encore de cadeau. Pour créer le premier, touchez « Ajouter un cadeau ».</p>
      ) : (
        <Vitrine
          cadeaux={donnees.cadeaux} data-points-catalogue=""
          onChoisir={(c) => () => setEdition({ ...c, stock: c.stock == null ? '' : String(c.stock), cout: String(c.cout) })}
          detailDe={(c) => (
            <>
              <span className="points-doux">{LIBELLES_CATEGORIES[c.categorie] || LIBELLES_CATEGORIES.commun}</span>
              {!c.actif && <Etat ton="warning">Retiré de la boutique</Etat>}
            </>
          )}
          geste={(c) => (c.stock == null ? <span>Stock illimité</span> : <span><span>En stock :</span>{' '}<span data-no-translate>{c.stock}</span></span>)}
        />
      )}
      <Precisions titre="Cadeaux et salaire">
        <p>Au-delà d’un petit montant, un cadeau peut compter comme salaire. Demandez à votre fiduciaire.</p>
      </Precisions>
      {edition && (
        <Fenetre
          id="points-cadeau"
          titre={edition.id ? 'Modifier le cadeau' : 'Nouveau cadeau'}
          onClose={() => setEdition(null)}
          pied={(
            <>
              {edition.id && <button type="button" style={{ ...st.secondaire, marginRight: 'auto', color: 'var(--danger-text)' }} disabled={envoi} onClick={supprimer}>Supprimer</button>}
              <button type="button" style={st.secondaire} onClick={() => setEdition(null)}>Annuler</button>
              <button type="button" style={st.primaire} disabled={envoi} onClick={enregistrer}>Enregistrer</button>
            </>
          )}
        >
          <span style={st.label}>Photo (facultatif)</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <PhotoUploader
              photoUrl={edition.photoUrl || null}
              size={120}
              onUpload={async (file) => {
                const url = await pointsService.televerserPhotoCadeau(etabId, edition.id, file);
                setEdition((e) => (e ? { ...e, photoUrl: url, photoCredit: null, photoSource: null } : e));
              }}
              onRemove={() => setEdition((e) => (e ? { ...e, photoUrl: null, photoCredit: null, photoSource: null } : e))}
            />
            <span className="points-aide" style={{ flex: '1 1 180px' }}>Photo carrée ou en largeur de préférence.</span>
          </div>
          <label style={st.label} htmlFor="points-cadeau-nom">Nom</label>
          <input id="points-cadeau-nom" style={st.champ} value={edition.nom} maxLength={120} onChange={(e) => setEdition({ ...edition, nom: e.target.value })} />
          <label style={st.label} htmlFor="points-cadeau-desc">Description (facultatif)</label>
          <textarea id="points-cadeau-desc" style={{ ...st.champ, minHeight: 80, resize: 'vertical' }} value={edition.description} maxLength={1000} onChange={(e) => setEdition({ ...edition, description: e.target.value })} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label style={st.label} htmlFor="points-cadeau-cout">Coût en points (100 à 10 000)</label>
              <input id="points-cadeau-cout" style={st.champ} inputMode="numeric" value={edition.cout} onChange={(e) => setEdition({ ...edition, cout: e.target.value.replace(/[^0-9]/g, '') })} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label style={st.label} htmlFor="points-cadeau-stock">Stock (laissez vide si le stock est illimité)</label>
              <input id="points-cadeau-stock" style={st.champ} inputMode="numeric" value={edition.stock} onChange={(e) => setEdition({ ...edition, stock: e.target.value.replace(/[^0-9]/g, '') })} />
            </div>
          </div>
          <span style={st.label}>Rangée de la boutique</span>
          <Options
            nom="points-cadeau-categorie"
            valeur={edition.categorie || 'commun'}
            onChange={(v) => setEdition({ ...edition, categorie: v })}
            options={CATEGORIES_CADEAU.map((cat) => ({
              v: cat,
              label: LIBELLES_CATEGORIES[cat],
              detail: cat === 'commun' ? 'Paraît en cuisine et en salle.' : null,
            }))}
          />
          <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, cursor: 'pointer', fontSize: 'var(--t2)' }}>
            <input type="checkbox" checked={edition.actif !== false} onChange={(e) => setEdition({ ...edition, actif: e.target.checked })} style={{ width: 20, height: 20, accentColor: 'var(--accent)' }} />
            <span>Proposé en boutique</span>
          </label>
        </Fenetre>
      )}
    </>
  );
}

// ─── Équipe ─────────────────────────────────────────────────────────────────

function OngletEquipe({ etabId, user, donnees, charger, exclus }) {
  const [personne, setPersonne] = React.useState(null);
  const [points, setPoints] = React.useState('');
  const [motif, setMotif] = React.useState('');
  const [envoi, setEnvoi] = React.useState(false);
  const liste = donnees.soldes;
  // Personnes masquées du planning de cet établissement : elles ne sont pas
  // classées (affichage seulement, comme dans le Planning).
  const { masques, status: statutMasques } = usePlanningMasques(etabId);
  const masquesLus = statutMasques === 'ready' || statutMasques === 'absent';
  const { podium, liste: suite, hors } = React.useMemo(() => classerEquipe(liste, masques), [liste, masques]);
  const classement = [...podium, ...suite];

  const ouvrir = (p) => { setPersonne(p); setPoints(''); setMotif(''); };

  const ajuster = async () => {
    const n = Number(points);
    if (!Number.isInteger(n) || n === 0 || Math.abs(n) > AJUSTEMENT_MAX) {
      notify(`Un ajustement va de 1 à ${AJUSTEMENT_MAX} points, en plus ou en moins.`, 'warning');
      return;
    }
    if (!motif.trim()) { notify('Indiquez le motif pour continuer.', 'warning'); return; }
    setEnvoi(true);
    try {
      await pointsService.ajuster(etabId, personne.userId, n, motif.trim());
      notify('L’ajustement a été enregistré.', 'success');
      setPersonne(null);
      charger();
    } catch (err) {
      notify(messageErreurPoints(err), 'error');
    } finally {
      setEnvoi(false);
    }
  };

  const basculerExclusion = async () => {
    const dejaExclu = exclus.includes(personne.userId);
    const suivants = dejaExclu ? exclus.filter((id) => id !== personne.userId) : [...exclus, personne.userId];
    setEnvoi(true);
    try {
      await pointsService.regler(etabId, { exclus: suivants });
      await rafraichirPointsEtat(etabId, user.id);
      notify(dejaExclu ? 'La personne gagne de nouveau des points.' : 'La personne ne gagne plus de points.', 'success');
      setPersonne(null);
      charger();
    } catch (err) {
      notify(messageErreurPoints(err), 'error');
    } finally {
      setEnvoi(false);
    }
  };

  // Une ligne de personne : rang (classement seulement), nom, rôle, solde.
  const lignePersonne = (p, { avecRang }) => (
    <Rangee
      key={p.userId} brut titre={nomPersonne(p)} onClick={() => ouvrir(p)}
      avant={avecRang ? <span className="points-rang" data-no-translate>{p.rang ?? ''}</span> : null}
      detail={(
        <>
          <span>{libelleRole(p.role)}</span>
          {p.exclu && <>, <span>exclu des points</span></>}
          {!p.exclu && !p.participant && <>, <span>ne gagne pas de points</span></>}
        </>
      )}
      droite={(
        <>
          <NombrePoints n={p.solde} />
          <span className="rangee-detail"><span data-no-translate>{p.gagneMois > 0 ? `+${p.gagneMois}` : p.gagneMois}</span>{' '}<span>ce mois</span></span>
        </>
      )}
    />
  );

  // Fail-closed : tant que les personnes masquées ne sont pas lues, rien ne
  // s'affiche, pour qu'aucune n'apparaisse un instant.
  let vide = null;
  if (!liste.length) vide = "Personne n’est rattaché à cet établissement en dehors de la direction.";
  else if (!masquesLus) vide = statutMasques === 'error' ? 'Le classement attend la liste des personnes masquées. Il revient dans un instant.' : 'Chargement…';
  if (vide) return <GroupeListe titre="Classement" style={{ paddingTop: 0 }}><p role="status">{vide}</p></GroupeListe>;

  return (
    <>
      <GroupeListe titre={<Compte titre="Classement" n={classement.length} />} style={{ paddingTop: 0 }}>
        {classement.map((p) => lignePersonne(p, { avecRang: true }))}
      </GroupeListe>
      {hors.length > 0 && (
        <GroupeListe titre={<Compte titre="Hors classement" n={hors.length} />}>
          {hors.map((p) => lignePersonne(p, { avecRang: false }))}
        </GroupeListe>
      )}
      <Precisions titre="Vue de l'équipe">
        <p>L’équipe voit aussi le podium et le classement, sans les soldes à zéro.</p>
        <p>Les personnes masquées du planning n’apparaissent pas ici.</p>
      </Precisions>
      {personne && (
        <Fenetre
          id="points-personne"
          titre={nomPersonne(personne)}
          sousTitre={libelleRole(personne.role)}
          onClose={() => setPersonne(null)}
          pied={personne.userId === user.id ? null : (
            <>
              <button type="button" style={st.secondaire} onClick={() => setPersonne(null)}>Fermer</button>
              <button type="button" style={st.primaire} disabled={envoi} onClick={ajuster}>Ajuster</button>
            </>
          )}
        >
          <div style={st.apercu}><span>Solde :</span>{' '}<NombrePoints n={personne.solde} /></div>
          {personne.userId === user.id ? (
            <p style={st.remarque}>Vous ne pouvez jamais ajuster vos propres points.</p>
          ) : (
            <>
              <label style={st.label} htmlFor="points-ajust-n">Points à ajouter (ou à retirer avec un signe moins)</label>
              <input id="points-ajust-n" style={st.champ} inputMode="numeric" value={points} placeholder="Par exemple 10 ou -10" onChange={(e) => setPoints(e.target.value.replace(/[^0-9-]/g, ''))} />
              <label style={st.label} htmlFor="points-ajust-motif">Indiquez un motif. La personne concernée pourra le lire.</label>
              <input id="points-ajust-motif" style={st.champ} value={motif} maxLength={200} onChange={(e) => setMotif(e.target.value)} />
              <p style={st.remarque}>500 points au plus par ajustement. Le solde ne descend pas sous zéro.</p>
              <button type="button" style={{ ...st.secondaire, alignSelf: 'flex-start' }} disabled={envoi} onClick={basculerExclusion}>
                {exclus.includes(personne.userId) ? 'Réintégrer aux points' : 'Exclure des points'}
              </button>
            </>
          )}
        </Fenetre>
      )}
    </>
  );
}

export default function GestionPoints({ onglet, user, etablissement, etat, onOnglet }) {
  const etabId = etablissement?.id;
  const { donnees, echec, charger } = useDonneesGestion(etabId);

  if (!donnees) {
    return (
      <>
        <p className="phrase">{echec ? 'Les points ne sont pas lus pour le moment.' : 'Chargement…'}</p>
        {echec && <div><Btn onClick={charger}>Réessayer</Btn></div>}
      </>
    );
  }
  return (
    <>
      {echec && <BandeauNonActualise onRetry={charger} />}
      {onglet === 'accueil' && <OngletAccueil etabId={etabId} donnees={donnees} charger={charger} onOnglet={onOnglet} />}
      {onglet === 'boutique' && <OngletBoutique etabId={etabId} donnees={donnees} charger={charger} />}
      {onglet === 'equipe' && <OngletEquipe etabId={etabId} user={user} donnees={donnees} charger={charger} exclus={etat.exclus} />}
    </>
  );
}
