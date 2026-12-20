import React from 'react';
import { Btn, Panneau, ligneStyle } from '../../../components/ui/index.jsx';
import { Fenetre, st as fst } from '../../../components/ui/Fenetres.jsx';
import { notify } from '../../../components/toast/index.js';
import { zurichToday } from '../../../utils/zurichTime.js';
import { translateTexts } from '../../../services/translationService.js';
import { couverture, LANGUES_TRADUITES, NOMS_LANGUES_CARTE, phraseCouverture, suggestionsATraduire, textesATraduire } from '../../../carteDigitale/langues.js';
import { lotsATraduire } from '../carteGraphique/versionsCarte.js';
import { ecrireTraductions, lireTraductions } from '../carteGraphique/carteGraphiqueService.js';
import { messageErreur } from './carteDigitaleService.js';

// ─────────────────────────────────────────────────────────────────────────────
// Carte digitale, lot 3 (D-7) : le panneau « Langues » de l'éditeur.
// Couverture anglaise et allemande des textes de la version et des
// suggestions du jour et à venir, « Traduire ce qui manque » (traducteur de
// l'app par lots de 40, comme la carte interactive) et correction à la main.
// Les traductions vivent dans carte_traductions : une version en ligne se
// traduit sans republier. Réservé à qui gère les cartes.
// ─────────────────────────────────────────────────────────────────────────────

const sl = {
  carte: { padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 },
  titre: { margin: 0, fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)' },
  note: { margin: 0, fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.5 },
  ligne: { ...ligneStyle(), display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', minWidth: 0 },
  langue: { flex: '1 1 200px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 },
  nom: { fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text)' },
  etat: { fontSize: 'var(--t2)', color: 'var(--text2)' },
  point: (complete) => ({ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', marginRight: 6, background: complete ? 'var(--success-strong)' : 'var(--text3)' }),
  actions: { display: 'flex', gap: 8, flexWrap: 'wrap' },
  source: { fontSize: 'var(--t2)', color: 'var(--text)', overflowWrap: 'anywhere' },
  liste: { display: 'flex', flexDirection: 'column', gap: 14, maxHeight: '60vh', overflowY: 'auto', paddingRight: 4 },
  erreur: { fontSize: 'var(--t2)', color: 'var(--danger-text)' },
};

const ECHEC_TRADUCTION = 'La traduction a échoué. Réessayez.';

export default function PanneauLangues({ etabId, version, suggestions }) {
  const jour = zurichToday();
  const textes = React.useMemo(
    () => textesATraduire(version, suggestionsATraduire(suggestions, jour)),
    [version, suggestions, jour],
  );
  const cleTextes = textes.join('\u0000');
  const [paires, setPaires] = React.useState(null);
  // Traductions de la machine écrites avec l'ancienne consigne : refaites avec
  // les manquantes (traductionPerimee), jamais une correction à la main.
  const [perimees, setPerimees] = React.useState({});
  const [erreur, setErreur] = React.useState(false);
  const [enCours, setEnCours] = React.useState(null);
  const [correction, setCorrection] = React.useState(null);

  const lire = React.useCallback(async () => {
    if (!etabId || !textes.length) { setPaires({ en: new Map(), de: new Map() }); return; }
    const lus = await Promise.all(LANGUES_TRADUITES.map((l) => lireTraductions(etabId, l, textes)));
    if (lus.some((r) => r.erreur)) { setErreur(true); return; }
    setErreur(false);
    setPaires(Object.fromEntries(LANGUES_TRADUITES.map((l, i) => [l, lus[i].paires])));
    setPerimees(Object.fromEntries(LANGUES_TRADUITES.map((l, i) => [l, lus[i].perimees || new Set()])));
    // cleTextes résume textes : la lecture ne repart que si les textes changent.
  }, [etabId, cleTextes]);
  React.useEffect(() => { lire(); }, [lire]);

  async function traduireManquants(langue) {
    if (enCours || !paires) return;
    const aRefaire = perimees[langue] || new Set();
    const manquants = [...couverture(textes, paires[langue]).manquants, ...textes.filter((t) => aRefaire.has(t))];
    if (!manquants.length) { notify('Tous les textes sont déjà traduits.', 'info'); return; }
    setEnCours(langue);
    try {
      const resultats = new Map();
      for (const lot of lotsATraduire(manquants)) {
        const sortie = await translateTexts(lot, langue, { contexte: 'carte' });
        lot.forEach((src, i) => { if (sortie[i]) resultats.set(src, sortie[i]); });
      }
      const nouvelles = manquants.filter((s) => resultats.has(s)).map((s) => [s, resultats.get(s)]);
      const { error } = await ecrireTraductions(etabId, langue, nouvelles, { machine: true });
      if (error) { notify(messageErreur(error, 'Les traductions n\'ont pas été enregistrées. Réessayez.'), 'error'); return; }
      notify(nouvelles.length < manquants.length
        ? 'Une partie des textes reste à traduire : corrigez-la à la main ou réessayez.'
        : 'Les textes sont traduits. Relisez-les avant de les montrer aux clients.', nouvelles.length < manquants.length ? 'warning' : 'success');
      await lire();
    } catch {
      notify(ECHEC_TRADUCTION, 'error');
    } finally {
      setEnCours(null);
    }
  }

  return (
    <Panneau style={sl.carte} data-cd-langues="">
      <h3 style={sl.titre}>Langues</h3>
      <p style={sl.note}>
        La page de la carte s'affiche aussi en anglais et en allemand quand tous ses textes sont traduits. Une version en ligne se traduit sans être republiée.
      </p>
      {erreur && (
        <div style={sl.actions}>
          <span style={sl.erreur}>Les traductions n'ont pas pu être lues.</span>
          <Btn onClick={lire}>Réessayer</Btn>
        </div>
      )}
      {!erreur && !paires && <p style={sl.note}>Lecture en cours</p>}
      {!erreur && paires && (
        <div>
          {LANGUES_TRADUITES.map((langue) => {
            const c = couverture(textes, paires[langue]);
            return (
              <div key={langue} style={sl.ligne} data-cd-langue={langue}>
                <div style={sl.langue}>
                  <span style={sl.nom} data-no-translate="">{NOMS_LANGUES_CARTE[langue]}</span>
                  <span style={sl.etat}><span aria-hidden="true" style={sl.point(c.complete)} />{phraseCouverture(c)}</span>
                </div>
                <div style={sl.actions}>
                  {(c.manquants.length > 0 || (perimees[langue]?.size || 0) > 0) && (
                    <Btn onClick={() => traduireManquants(langue)} disabled={Boolean(enCours)}>
                      {enCours === langue ? 'Traduction en cours…' : 'Traduire ce qui manque'}
                    </Btn>
                  )}
                  {c.total > 0 && <Btn onClick={() => setCorrection(langue)}>Corriger</Btn>}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {correction && paires && (
        <FenetreCorrection etabId={etabId} langue={correction} textes={textes} paires={paires[correction]}
          onFait={lire} onClose={() => setCorrection(null)} />
      )}
    </Panneau>
  );
}

// Correction à la main : chaque texte et sa traduction, manquants d'abord.
// Seules les traductions changées s'écrivent. La fermeture n'est jamais
// bloquée pendant l'écriture.
function FenetreCorrection({ etabId, langue, textes, paires, onFait, onClose }) {
  const ordre = React.useMemo(() => {
    const manquants = textes.filter((t) => !paires.get(t));
    return [...manquants, ...textes.filter((t) => paires.get(t))];
  }, [textes, paires]);
  const [saisies, setSaisies] = React.useState(() => Object.fromEntries(textes.map((t) => [t, paires.get(t) || ''])));
  const [enCours, setEnCours] = React.useState(false);
  const [erreur, setErreur] = React.useState('');
  const ouvert = React.useRef(true);
  React.useEffect(() => () => { ouvert.current = false; }, []);
  const fermer = React.useCallback(() => { ouvert.current = false; onClose(); }, [onClose]);

  const changees = ordre
    .map((t) => [t, String(saisies[t] || '').trim()])
    .filter(([t, v]) => v && v !== (paires.get(t) || ''));

  async function enregistrer(e) {
    e?.preventDefault();
    if (!changees.length) { fermer(); return; }
    setEnCours(true);
    setErreur('');
    const { error } = await ecrireTraductions(etabId, langue, changees);
    setEnCours(false);
    if (error) {
      const m = messageErreur(error, 'Les traductions n\'ont pas été enregistrées. Réessayez.');
      if (ouvert.current) setErreur(m); else notify(m, 'error');
      return;
    }
    notify(changees.length > 1 ? `${changees.length} traductions enregistrées.` : 'Traduction enregistrée.', 'success');
    onFait();
    if (ouvert.current) fermer();
  }

  return (
    <Fenetre id="carte-digitale-traductions" titre="Corriger les traductions" sousTitre={NOMS_LANGUES_CARTE[langue]} largeur={620} onClose={fermer}
      pied={(
        <>
          <button type="button" style={fst.secondaire} onClick={fermer}>{enCours ? 'Fermer' : 'Annuler'}</button>
          <button type="submit" form="carte-digitale-traductions-form" style={{ ...fst.primaire, opacity: enCours ? 0.65 : 1 }} disabled={enCours}>
            {enCours ? 'Enregistrement…' : 'Enregistrer'}
          </button>
        </>
      )}>
      <form id="carte-digitale-traductions-form" onSubmit={enregistrer} style={sl.liste}>
        {ordre.map((t) => (
          <label key={t} style={fst.section}>
            <span style={sl.source} data-no-translate="" lang="fr">{t}</span>
            <input value={saisies[t]} lang={langue} maxLength={600}
              onChange={(e) => { const v = e.target.value; setSaisies((p) => ({ ...p, [t]: v })); }}
              style={fst.champ} autoComplete="off" />
          </label>
        ))}
        {erreur && <div style={sl.erreur} role="alert">{erreur}</div>}
      </form>
    </Fenetre>
  );
}
