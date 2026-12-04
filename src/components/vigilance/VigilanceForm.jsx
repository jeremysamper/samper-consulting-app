import React from 'react';
import { Fenetre, st } from '../ui/Fenetres.jsx';
import SegmentedTabs from '../ui/SegmentedTabs.jsx';
import { ALLERGENES, labelAllergene } from '../../utils/allergenes.js';
import { NATURES, NIVEAUX, SERVICES, natureDe, niveauDe, servicesParDefaut, titreCourt, valeursVigilance } from './vigilances.js';

// ─────────────────────────────────────────────────────────────────────────────
// Nouvelle vigilance (refonte Hôtel, lot 4, planche 5) et levée d'une
// vigilance. La base pose l'auteur, l'heure et le statut ; elle refuse une
// cible d'un autre établissement et une levée sans motif (vigilances_garde).
// Créer et lever : réception et direction (droit Modifier d'Hébergement,
// policies vigilances_insert et vigilances_update).
//
// La cible se déduit des choix : la personne choisie (occupant saisi), la
// fiche du client quand il a donné son accord pour ses prochains séjours,
// sinon le séjour, sinon la chambre.
// ─────────────────────────────────────────────────────────────────────────────

const AVEC_ALLERGENES = new Set(['allergie_alimentaire', 'intolerance']);
const AUTRE = '__autre';

const f = {
  grille: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 12 },
  champ: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
  pastilles: { display: 'flex', flexWrap: 'wrap', gap: 6 },
  pastille: {
    minHeight: 40, padding: '6px 12px', fontSize: 'var(--t2)', fontFamily: 'var(--font)', cursor: 'pointer', borderRadius: 'var(--r-full)',
    background: 'var(--surface)', color: 'var(--text)', borderWidth: 1, borderStyle: 'solid', borderColor: 'var(--champ-bord)',
  },
  pastilleChoisie: { background: 'var(--accent)', color: 'var(--on-accent)', borderColor: 'var(--accent)' },
  coche: { display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, cursor: 'pointer', fontSize: 'var(--t2)', color: 'var(--text)' },
  case: { width: 18, height: 18, accentColor: 'var(--accent)', flex: '0 0 auto' },
};

function Champ({ label, children, large = false }) {
  return (
    <label style={{ ...f.champ, ...(large ? { gridColumn: '1 / -1' } : null) }}>
      <span style={st.label}>{label}</span>
      {children}
    </label>
  );
}

//   contexte : { sejour, chambre, hote, personnes, sousTitre (un nœud, les noms en data-no-translate) }
//   natureInitiale : nature proposée à l'ouverture (allergie alimentaire au check-in)
//   onEnregistrer(valeurs) : Promise<{ error }>
export default function VigilanceForm({ contexte, natureInitiale = 'allergie_alimentaire', onEnregistrer, onClose }) {
  const nature0 = natureDe(natureInitiale);
  const [v, setV] = React.useState(() => ({
    niveau: nature0.niveau,
    nature: nature0.id,
    personneCle: contexte.personnes?.length === 1 ? contexte.personnes[0].cle : '',
    personneTexte: '',
    allergenes: [],
    libelle: '',
    consignes: '',
    detail: '',
    services: servicesParDefaut(nature0.id),
    ficheHote: false,
    fin: '',
  }));
  const [libelleAuto, setLibelleAuto] = React.useState(true);
  const [erreur, setErreur] = React.useState('');
  const [enCours, setEnCours] = React.useState(false);
  const maj = (k, val) => setV((p) => ({ ...p, [k]: val }));
  const personnes = contexte.personnes || [];
  const choisie = personnes.find((p) => p.cle === v.personneCle) || null;
  const ficheDisponible = choisie ? !!choisie.hoteId : (!v.personneTexte && !!contexte.hote);

  const changerNature = (id) => {
    const n = natureDe(id);
    setV((p) => ({ ...p, nature: n.id, niveau: n.niveau, services: servicesParDefaut(n.id), allergenes: AVEC_ALLERGENES.has(n.id) ? p.allergenes : [] }));
  };
  const basculerAllergene = (id) => setV((p) => {
    const allergenes = p.allergenes.includes(id) ? p.allergenes.filter((x) => x !== id) : [...p.allergenes, id];
    return { ...p, allergenes, libelle: libelleAuto ? allergenes.map(labelAllergene).join(', ') : p.libelle };
  });
  const basculerService = (id) => setV((p) => ({ ...p, services: p.services.includes(id) ? p.services.filter((x) => x !== id) : [...p.services, id] }));

  const enregistrer = async () => {
    setErreur('');
    const r = valeursVigilance({ ...v, personneCle: v.personneCle === AUTRE ? '' : v.personneCle, ficheHote: v.ficheHote && ficheDisponible }, contexte);
    if (r.erreur) { setErreur(r.erreur); return; }
    setEnCours(true);
    const res = await onEnregistrer(r.valeurs);
    setEnCours(false);
    if (res?.error) { setErreur(res.error); return; }
    onClose();
  };

  return (
    <Fenetre
      id="vigilance-form"
      titre="Nouvelle vigilance"
      sousTitre={contexte.sousTitre || null}
      onClose={onClose}
      largeur={620}
      pied={(
        <>
          <button type="button" style={st.secondaire} onClick={onClose}>Annuler</button>
          <button type="button" style={st.primaire} onClick={enregistrer} disabled={enCours}>{enCours ? 'Enregistrement…' : 'Enregistrer'}</button>
        </>
      )}
    >
      <div style={f.champ}>
        <span style={st.label}>Niveau</span>
        <SegmentedTabs tabs={NIVEAUX.map((n) => ({ id: n.id, label: n.court }))} active={v.niveau} onChange={(id) => maj('niveau', id)} size="sm" titre="Niveau de la vigilance" />
        <span style={st.remarque}>{niveauDe(v.niveau).aide}</span>
      </div>
      <div style={f.grille}>
        <Champ label="Nature">
          <select style={st.champ} value={v.nature} onChange={(e) => changerNature(e.target.value)}>
            {NATURES.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
          </select>
        </Champ>
        <Champ label="Personne concernée">
          <select style={st.champ} value={v.personneCle} onChange={(e) => maj('personneCle', e.target.value)} data-no-translate>
            <option value="">{personnes.length > 1 ? 'Choisir…' : 'Toute la chambre'}</option>
            {personnes.map((p) => <option key={p.cle} value={p.cle}>{p.nom}</option>)}
            <option value={AUTRE}>Une autre personne…</option>
          </select>
        </Champ>
        {v.personneCle === AUTRE && (
          <Champ label="Nom de la personne" large>
            <input style={st.champ} value={v.personneTexte} onChange={(e) => maj('personneTexte', e.target.value)} maxLength={120} placeholder="Prénom, nom, âge d'un enfant" />
          </Champ>
        )}
      </div>

      {AVEC_ALLERGENES.has(v.nature) && (
        <div style={f.champ}>
          <span style={st.label}>Allergènes (liste des fiches)</span>
          <div style={f.pastilles} role="group" aria-label="Allergènes">
            {ALLERGENES.map((a) => {
              const choisi = v.allergenes.includes(a.id);
              return (
                <button key={a.id} type="button" aria-pressed={choisi} style={{ ...f.pastille, ...(choisi ? f.pastilleChoisie : null) }} onClick={() => basculerAllergene(a.id)}>
                  {a.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div style={f.grille}>
        <Champ label="Titre court" large>
          <input style={st.champ} value={v.libelle} maxLength={200} onChange={(e) => { setLibelleAuto(false); maj('libelle', e.target.value); }} placeholder="Arachides, sans porc, lit bébé…" />
        </Champ>
        <Champ label="Consignes pour les services" large>
          <input style={st.champ} value={v.consignes} maxLength={1000} onChange={(e) => maj('consignes', e.target.value)} placeholder="Aucune trace. Plats préparés à part." />
        </Champ>
        <Champ label="Détail (réception et direction seulement)" large>
          <input style={st.champ} value={v.detail} maxLength={2000} onChange={(e) => maj('detail', e.target.value)} placeholder="Gravité dite par le client, réaction connue" />
        </Champ>
      </div>

      <div style={f.champ}>
        <span style={st.label}>Services prévenus</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 16 }}>
          {SERVICES.map((sv) => (
            <label key={sv.id} style={f.coche}>
              <input type="checkbox" style={f.case} checked={v.services.includes(sv.id)} onChange={() => basculerService(sv.id)} />
              <span>{sv.label}</span>
            </label>
          ))}
        </div>
        <span style={st.remarque}>La réception et la direction lisent toujours toutes les vigilances.</span>
      </div>

      <div style={f.grille}>
        <Champ label="Jusqu'au (facultatif)">
          <input type="date" style={st.champ} value={v.fin} onChange={(e) => maj('fin', e.target.value)} />
        </Champ>
      </div>
      {ficheDisponible && (
        <label style={f.coche}>
          <input type="checkbox" style={f.case} checked={v.ficheHote} onChange={(e) => maj('ficheHote', e.target.checked)} />
          <span>Garder sur la fiche du client pour ses prochains séjours (le client est d'accord)</span>
        </label>
      )}
      {!v.ficheHote && <span style={st.remarque}>Sans l'accord du client, la vigilance s'arrête à la fin du séjour.</span>}

      {erreur && <div style={{ fontSize: 'var(--t2)', color: 'var(--danger-text)' }} role="alert">{erreur}</div>}
    </Fenetre>
  );
}

// Lever une vigilance : un motif, signé par la base. Une vigilance levée reste
// dans l'historique ; elle ne se modifie plus.
export function LeverVigilance({ vigilance, onLever, onClose }) {
  const [motif, setMotif] = React.useState('');
  const [erreur, setErreur] = React.useState('');
  const [enCours, setEnCours] = React.useState(false);
  const lever = async () => {
    const m = motif.trim();
    if (!m) { setErreur('Le motif est demandé pour lever une vigilance.'); return; }
    setEnCours(true);
    const res = await onLever(m.slice(0, 500));
    setEnCours(false);
    if (res?.error) { setErreur(res.error); return; }
    onClose();
  };
  return (
    <Fenetre
      id="vigilance-lever"
      titre="Lever la vigilance"
      sousTitre={<span data-no-translate>{titreCourt(vigilance)}</span>}
      onClose={onClose}
      pied={(
        <>
          <button type="button" style={st.secondaire} onClick={onClose}>Annuler</button>
          <button type="button" style={st.primaire} onClick={lever} disabled={enCours}>{enCours ? 'Enregistrement…' : 'Lever'}</button>
        </>
      )}
    >
      <label style={f.champ}>
        <span style={st.label}>Motif</span>
        <textarea style={{ ...st.champ, minHeight: 88, resize: 'vertical' }} value={motif} maxLength={500} onChange={(e) => setMotif(e.target.value)} placeholder="Erreur de saisie, confirmé avec le client" autoFocus />
      </label>
      <span style={st.remarque}>Une vigilance levée reste dans l'historique de la fiche. Un contrôle validé ne lève jamais une allergie.</span>
      {erreur && <div style={{ fontSize: 'var(--t2)', color: 'var(--danger-text)' }} role="alert">{erreur}</div>}
    </Fenetre>
  );
}
