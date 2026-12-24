import React from 'react';
import { Btn, Compte, Precisions, Rangee } from '../../components/ui/index.jsx';
import { Fenetre, st as fst } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import ListeTriable from '../caisse/ListeTriable.jsx';
import { ChoixPilules, ui } from '../compte/sections/reglagesUi.jsx';
import { TYPES_HORAIRE, formatDuree, heuresModele, libelleModele, refusModele } from './planningModeles.js';

// ─────────────────────────────────────────────────────────────────────────────
// Modèles d'horaires de l'établissement (Réglages, Planning) : les choix
// proposés quand on touche une case du planning, dans l'ordre de cette liste.
// Une ligne par modèle ; la toucher ouvre son nom, ses heures, sa pause et, pour
// une coupure, un second créneau. Chaque geste s'enregistre tout de suite : la
// liste entière part d'un bloc (usePlanningModeles.enregistrer), et une liste
// vide ramène les modèles d'origine. Un créneau peut finir après minuit
// (22:00 à 02:00) : refusModele.
// ─────────────────────────────────────────────────────────────────────────────

const MIDI = { typeShift: 'midi', debut: '10:00', fin: '15:00', pause: 0 };
const SOIR = { typeShift: 'soir', debut: '17:00', fin: '23:00', pause: 0 };
const copie = (m) => ({ nom: m.nom, segments: m.segments.map((s) => ({ ...s })) });
const TYPES = Object.entries(TYPES_HORAIRE).map(([id, t]) => ({ id, label: t.label }));

export default function ModelesModal({ modeles, personnalises, onEnregistrer }) {
  const [edition, setEdition] = React.useState(null); // { source (null : neuf), v }
  const [confirmer, setConfirmer] = React.useState(false);
  const [enCours, setEnCours] = React.useState(false);

  const ecrire = async (liste) => {
    if (enCours) return false;
    const refus = liste.map(refusModele).find(Boolean);
    if (refus) { notify(refus, 'warning'); return false; }
    setEnCours(true);
    try {
      const { error } = await onEnregistrer(liste);
      if (error) { notify(error, 'error'); return false; }
      return true;
    } finally {
      setEnCours(false);
    }
  };

  const fermer = () => setEdition(null);
  const regler = (patch) => setEdition((e) => ({ ...e, v: { ...e.v, ...patch } }));
  const reglerCreneau = (j, patch) => setEdition((e) => ({
    ...e, v: { ...e.v, segments: e.v.segments.map((s, n) => (n === j ? { ...s, ...patch } : s)) },
  }));
  // La liste est réécrite à chaque enregistrement, ses identifiants changent :
  // un modèle relu entre-temps se retrouve par son nom.
  const rangDe = (source) => {
    const i = modeles.findIndex((m) => m.id === source.id);
    return i >= 0 ? i : modeles.findIndex((m) => m.nom === source.nom);
  };

  const v = edition?.v;
  const nom = (v?.nom || '').trim();
  const garder = async () => {
    if (!nom) return;
    const neuf = { ...v, nom };
    const i = edition.source ? rangDe(edition.source) : -1;
    if (await ecrire(i < 0 ? [...modeles, neuf] : modeles.map((m, n) => (n === i ? neuf : m)))) fermer();
  };
  const retirer = async () => {
    const i = rangDe(edition.source);
    const reste = modeles.filter((_, n) => n !== i);
    if (!(await ecrire(reste))) return;
    fermer();
    if (!reste.length) notify("Sans modèle à vous, ceux d'origine reviennent.", 'info');
  };

  return (
    <div style={ui.liste} data-section-reglages="planning-modeles">
      <section className="groupe" style={{ paddingTop: 0 }}>
        <div className="groupe-tete">
          <h2 className="groupe-titre"><Compte titre="Choix proposés" n={modeles.length} /></h2>
          <Btn ariaLabel="Ajouter un modèle d'horaire" disabled={enCours} onClick={() => setEdition({ source: null, v: { nom: '', segments: [{ ...MIDI }] } })}>Ajouter</Btn>
        </div>
        <ListeTriable
          items={modeles} cle={(m) => String(m.id)} desactive={modeles.length < 2}
          onOrdonner={(ids) => ecrire(ids.map((id) => modeles.find((m) => String(m.id) === id)).filter(Boolean))}
          rendu={(m) => (
            <Rangee
              titre={m.nom} data-modele-horaire="" onClick={() => setEdition({ source: m, v: copie(m) })}
              detail={<span data-no-translate="">{libelleModele(m)}</span>}
              droite={<span data-no-translate="">{formatDuree(heuresModele(m))}</span>}
            />
          )}
        />
        <Precisions titre="Affichage des modèles">
          <p>Proposés dans cet ordre quand vous touchez une case du planning. Les horaires déjà posés ne changent pas.</p>
          {personnalises ? (confirmer ? (
            <div className="regl-gestes">
              <p className="phrase" data-ton="warning" role="alert">Votre liste sera remplacée par les cinq modèles d&apos;origine.</p>
              <Btn onClick={() => setConfirmer(false)}>Garder ma liste</Btn>
              <Btn variant="danger" disabled={enCours} onClick={async () => { setConfirmer(false); await ecrire([]); }}>Remplacer</Btn>
            </div>
          ) : <div className="regl-gestes"><Btn onClick={() => setConfirmer(true)}>Reprendre les modèles d&apos;origine</Btn></div>)
            : <p>Modèles d&apos;origine. Adaptez-les à vos services.</p>}
        </Precisions>
      </section>

      {edition && (
        <Fenetre
          key={edition.source?.id || 'neuf'} id="modele-horaire" titre={edition.source?.nom || 'Nouveau modèle'} onClose={fermer} largeur={480}
          sousTitre={<><span data-no-translate="">{formatDuree(heuresModele(v))}</span> <span>de travail</span></>}
          pied={(
            <>
              {edition.source && <Btn variant="danger" style={{ marginRight: 'auto' }} disabled={enCours} onClick={retirer}>Supprimer</Btn>}
              <Btn onClick={fermer} disabled={enCours}>Annuler</Btn>
              <Btn variant="primary" disabled={enCours || !nom} onClick={garder}>{edition.source ? 'Enregistrer' : 'Ajouter'}</Btn>
            </>
          )}
        >
          <label style={st.champ}>
            <span style={fst.label}>Nom</span>
            <input
              type="text" value={v.nom} maxLength={60} placeholder="Midi, coupure, ouverture" autoFocus={!edition.source} style={fst.champ}
              onChange={(e) => regler({ nom: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') garder(); }}
            />
          </label>
          {v.segments.map((s, j) => (
            <div key={j} role="group" aria-label={j ? 'Second créneau' : 'Premier créneau'} style={st.creneau}>
              {v.segments.length > 1 && (
                <div className="groupe-tete" style={{ paddingBottom: 0 }}>
                  <h3 className="groupe-titre">{j ? 'Second créneau' : 'Premier créneau'}</h3>
                  <Btn onClick={() => regler({ segments: v.segments.filter((_, n) => n !== j) })}>Retirer</Btn>
                </div>
              )}
              <div style={st.heures}>
                <label style={st.champ}>
                  <span style={fst.label}>Début</span>
                  <input type="time" style={fst.champ} value={s.debut} onChange={(e) => reglerCreneau(j, { debut: e.target.value })} />
                </label>
                <label style={st.champ}>
                  <span style={fst.label}>Fin</span>
                  <input type="time" style={fst.champ} value={s.fin} onChange={(e) => reglerCreneau(j, { fin: e.target.value })} />
                </label>
                <label style={st.champ}>
                  <span style={fst.label}>Pause (min)</span>
                  <input type="number" min="0" step="5" inputMode="numeric" style={fst.champ} value={s.pause} onChange={(e) => reglerCreneau(j, { pause: Number(e.target.value) })} />
                </label>
              </div>
              <ChoixPilules label="Type d'horaire" valeur={s.typeShift} options={TYPES} onChange={(id) => reglerCreneau(j, { typeShift: id })} />
            </div>
          ))}
          {v.segments.length < 2 && (
            <Btn style={{ alignSelf: 'flex-start', marginInline: -8 }} onClick={() => regler({ segments: [...v.segments, { ...SOIR }] })}>Ajouter un second créneau</Btn>
          )}
        </Fenetre>
      )}
    </div>
  );
}

const st = {
  champ: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 },
  creneau: { display: 'flex', flexDirection: 'column', gap: 8, minWidth: 0 },
  heures: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 },
};
