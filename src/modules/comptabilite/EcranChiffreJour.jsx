import React from 'react';
import { supabase } from '../../services/supabase.js';
import { clotureDuJour } from '../../services/caisseService.js';
import { notify } from '../../components/toast/index.js';
import { Btn, NavPeriode } from '../../components/ui/index.jsx';
import EtatAbsent from './EtatAbsent.jsx';
import { MAPPERS, enregistrerChiffreJour, useLecture } from './comptaService.js';
import { TAUX_VENTES, derniersJours } from './ventesCompta.js';
import { ajouterJours } from './periodesCompta.js';
import { mouvementReduit } from '../../utils/mouvement.js';
import { dateLongue } from '../inventaire/facturesLogic.js';
import { Chf, chf, chfEntier, dateCH, jourCourt, lireMontant } from './comptaUi.jsx';

// ─────────────────────────────────────────────────────────────────────────────
// Chiffre du jour : le chiffre d'affaires d'un jour, TVA comprise, par taux,
// comme sur le ticket de caisse du soir. Une saisie remplace la caisse pour ce
// jour. Le jour choisi est relu en base à chaque changement (un jour hors de
// la fenêtre lue par l'accueil n'est jamais pris pour vide : enregistrer
// effacerait alors un taux déjà saisi). Le jour se change par ses flèches, par
// le calendrier, ou en touchant l'un des 14 derniers jours, dessous.
// ─────────────────────────────────────────────────────────────────────────────

const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

// La clôture de la caisse native pour ce jour (caisse v8), dite sous le
// formulaire : soit le chiffre affiché vient d'elle, soit une saisie a pris sa
// place. Sans clôture lisible (jour non clôturé, rôle qui ne lit pas les
// clôtures), rien n'est dit.
function MentionCloture({ cloture, lignes }) {
  if (!cloture) return null;
  const deLaCaisse = lignes.length > 0 && lignes.every(l => l.source === 'caisse');
  return (
    <p data-mention-cloture={deLaCaisse ? 'caisse' : 'saisie'}>
      {deLaCaisse ? (
        <><span>Ce chiffre vient de la clôture de caisse n°</span> <span>{cloture.numero}</span><span>. Une saisie ici le remplace pour ce jour.</span></>
      ) : lignes.length > 0 ? (
        <><span>La clôture de caisse n°</span> <span>{cloture.numero}</span> <span>a enregistré</span> <Chf v={cloture.netTtc} /> <span>ce jour-là. La saisie ci-dessus garde la main.</span></>
      ) : (
        <><span>La clôture n°</span> <span>{cloture.numero}</span> <span>indique</span> <Chf v={cloture.netTtc} /> <span>ce jour-là. Pour corriger ce montant, faites une clôture complémentaire.</span></>
      )}
    </p>
  );
}

function Formulaire({ etabId, jour, lignes, taux, peutEcrire, posTtc, cloture, onEnregistre }) {
  const [valeurs, setValeurs] = React.useState(() => Object.fromEntries(taux.map((t) => {
    const l = lignes.find(x => x.taux === t.taux);
    return [t.cle, l ? String(l.montantTtc) : ''];
  })));
  const [enCours, setEnCours] = React.useState(false);
  const lus = Object.fromEntries(taux.map(t => [t.cle, lireMontant(valeurs[t.cle])]));
  const valide = Object.values(lus).every(v => v === null || Number.isFinite(v));
  const total = Object.values(lus).reduce((s, v) => s + (Number.isFinite(v) ? v : 0), 0);
  const saisi = Object.values(lus).some(v => v !== null);

  async function enregistrer() {
    if (!valide || enCours || !peutEcrire) return;
    setEnCours(true);
    try {
      const { error } = await enregistrerChiffreJour(etabId, jour, lus);
      if (error) { notify(error, 'error'); return; }
      notify(`Le chiffre du ${dateCH(jour)} a été enregistré.`, 'success');
      onEnregistre?.();
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="bandeau compta-saisie" data-formulaire-jour={jour}>
      <div className="compta-saisie-champs">
        {taux.map(t => (
          <label key={t.cle} className="compta-champ-taux" htmlFor={`compta-jour-${t.cle}`}>
            <span>{t.label}</span>
            <span>
              <input
                id={`compta-jour-${t.cle}`}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={valeurs[t.cle]}
                readOnly={!peutEcrire}
                aria-invalid={Number.isNaN(lus[t.cle])}
                onChange={e => setValeurs(v => ({ ...v, [t.cle]: e.target.value }))}
              />
              <span>CHF</span>
            </span>
          </label>
        ))}
        {!valide && <p className="phrase" data-ton="danger">Un montant en francs, avec au plus deux décimales.</p>}
      </div>
      <div className="compta-saisie-total">
        <div>
          <h2 className="couleur-titre">Total du jour</h2>
          <p className="couleur-chiffre" style={{ paddingTop: 10 }}><span className="couleur-valeur" data-no-translate="">{chf(total)}</span><span className="couleur-unite">CHF</span></p>
        </div>
        {posTtc != null && (
          <p>
            <span>La caisse a enregistré</span> <Chf v={posTtc} /> <span>ce jour-là. Une saisie ici la remplace pour ce jour.</span>
          </p>
        )}
        <MentionCloture cloture={cloture} lignes={lignes} />
        {peutEcrire ? (
          <Btn variant="primary" onClick={enregistrer} disabled={!valide || enCours || (!saisi && !lignes.length)}>
            {enCours ? 'Enregistrement…' : 'Enregistrer'}
          </Btn>
        ) : (
          <p>Pour saisir ce montant, demandez le droit « Régler les factures ».</p>
        )}
      </div>
    </div>
  );
}

export default function EcranChiffreJour({
  etabId, aujourdhui, jourInitial, peutEcrire, hebergement, absente, parJourTout, joursOuverts, horairesPrets, onEnregistre, notesCouvrent = false,
}) {
  const [jour, setJour] = React.useState(jourInitial && jourInitial <= aujourdhui ? jourInitial : aujourdhui);
  const tete = React.useRef(null);
  const jourValide = /^\d{4}-\d{2}-\d{2}$/.test(String(jour || '')) && jour <= aujourdhui;

  const lireJour = React.useCallback(async () => {
    const { data, error } = await supabase.from('ventes_jour').select('*').eq('etablissement_id', etabId).eq('jour', jour);
    if (error) throw error;
    return (data || []).map(MAPPERS.ventes_jour);
  }, [etabId, jour]);
  const duJour = useLecture(`compta-jour|${etabId}|${jour}`, lireJour, { actif: !absente && !!etabId && jourValide, tables: ['ventes_jour'] });
  // Clôture de la caisse native de ce jour : un plus, jamais un blocage (une
  // lecture refusée ou en échec rend null, la saisie reste possible).
  const lireCloture = React.useCallback(async () => (await clotureDuJour(etabId, jour)).data, [etabId, jour]);
  const cloture = useLecture(`compta-cloture|${etabId}|${jour}`, lireCloture, { actif: !absente && !!etabId && jourValide });

  const taux = TAUX_VENTES.filter(t => t.taux !== 3.8 || hebergement || (duJour.data || []).some(l => l.taux === 3.8));
  const posTtc = parJourTout.find(j => j.jour === jour)?.posTtc ?? null;

  const quatorze = derniersJours(aujourdhui, 14);
  const ouvertsConnus = horairesPrets && quatorze.some(j => joursOuverts.has(j));
  // La saisie est au-dessus des jours : au téléphone, elle revient à l'écran.
  const choisir = (j) => {
    setJour(j);
    tete.current?.scrollIntoView({ block: 'nearest', behavior: mouvementReduit() ? 'auto' : 'smooth' });
  };

  if (absente) return <EtatAbsent />;

  return (
    <div className="pile">
      <div className="pile-tete no-print" ref={tete}>
        <NavPeriode
          titre={<><span>{JOURS[new Date(`${jour}T12:00:00Z`).getUTCDay()]}</span> <span>{dateLongue(jour, { sansAnnee: jour.slice(0, 4) === aujourdhui.slice(0, 4) })}</span></>}
          precedent="Jour précédent" suivant="Jour suivant"
          onPrecedent={() => setJour(ajouterJours(jour, -1))} onSuivant={() => setJour(ajouterJours(jour, 1))} peutSuivant={jour < aujourdhui}
          date={jour} onDate={(d) => setJour(d > aujourdhui ? aujourdhui : d)}
          onAujourdhui={jour === aujourdhui ? null : () => setJour(aujourdhui)}
        />
      </div>

      {!jourValide ? (
        <p className="phrase">Choisissez un jour passé ou aujourd’hui.</p>
      ) : duJour.status === 'loading' ? (
        <p className="phrase">Chargement…</p>
      ) : duJour.status === 'error' ? (
        <p className="phrase" data-ton="danger">Nous n’avons pas pu lire ces informations pour l’instant. Nouvel essai en cours.</p>
      ) : (
        <Formulaire
          key={jour}
          etabId={etabId}
          jour={jour}
          lignes={duJour.data || []}
          taux={taux}
          peutEcrire={peutEcrire}
          posTtc={posTtc}
          cloture={cloture.status === 'ready' ? cloture.data : null}
          onEnregistre={() => { duJour.reload(); onEnregistre?.(); }}
        />
      )}

      <section className="groupe" data-quatorze="">
        <div className="groupe-tete"><h2 className="groupe-titre">14 derniers jours</h2></div>
        <div className="compta-jours">
          {quatorze.map((j, i) => {
            const v = parJourTout.find(x => x.jour === j);
            // Hôtel sans saisie ni caisse : les notes de séjour font le jour.
            const connu = v?.source || (notesCouvrent && v?.avecNotes);
            const ferme = ouvertsConnus && !joursOuverts.has(j);
            return (
              <button key={j} type="button" data-jour={j} aria-pressed={j === jour} style={{ '--rang': i }} onClick={() => choisir(j)}>
                <b>{j === aujourdhui ? 'Aujourd\'hui' : jourCourt(j)}</b>
                {connu ? (
                  <>
                    <span data-chiffre="" data-no-translate="">{chfEntier(v.ttc)}</span>
                    <span>{v.source === 'manuel' ? 'saisi' : v.source ? 'caisse' : 'notes de séjour'}</span>
                  </>
                ) : j === aujourdhui ? <span>pas encore saisi</span>
                  : ferme ? <span>fermé</span>
                    : <span style={{ color: 'var(--warning-text)' }}>à saisir</span>}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
