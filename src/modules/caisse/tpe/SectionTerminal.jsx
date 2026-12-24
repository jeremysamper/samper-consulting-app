import React from 'react';
import { Btn, GroupeListe, Rangee } from '../../../components/ui/index.jsx';
import { Choix, Fenetre, st as fst } from '../../../components/ui/Fenetres.jsx';
import { notify } from '../../../components/toast/index.js';
import { zurichDateHeure } from '../../../utils/zurichTime.js';
import * as tpe from '../../../services/caisseTpeService.js';
import { ChoixPilules, Ligne, ui } from '../../compte/sections/reglagesUi.jsx';
import { PLAFONDS, ROLES_TERMINAL, estSimule, plafondDe } from './ecranTpe.js';

// ─────────────────────────────────────────────────────────────────────────────
// Réglages de la caisse, section « Terminal de paiement » (caisse v9).
//
// Relier un terminal : le prestataire, puis un seul formulaire (le nom, le
// numéro de série, la clé en champ masqué, le code de jumelage lu sur le
// terminal). Consultant et patron seulement ; le
// lien et le retrait sont écrits au Journal d'activité.
//
// La clé part une fois vers l'Edge Function caisse-tpe, qui la range dans le
// coffre de la base. Elle n'est gardée ni dans le navigateur ni dans une
// table lisible, et ne revient jamais : l'écran ne montre que ses quatre
// derniers caractères, la date et l'auteur du lien. Le champ est vidé dès la
// réponse.
//
// Cette section dit ce que l'app fait et ne fait pas. Elle ne promet aucune
// conformité : les obligations envers le prestataire restent celles de la
// maison.
// Les noms de terminal et les numéros de série sont des données :
// data-no-translate.
// ─────────────────────────────────────────────────────────────────────────────

const VIDE = { prestataire: null, nom: '', numeroSerie: '', secret: {}, code: '' };

export default function SectionTerminal({ etablissementId, role, config, regler, terminaux, lecture, onChange }) {
  const direction = ROLES_TERMINAL.includes(role);
  const [prestataires, setPrestataires] = React.useState(null);
  const [erreurListe, setErreurListe] = React.useState(null);
  const [etape, setEtape] = React.useState(0); // 0 : fermé ; 1 : le prestataire ; 2 : le terminal, sa clé, son code
  const [saisie, setSaisie] = React.useState(VIDE);
  const [enCours, setEnCours] = React.useState(false);
  const [aRetirer, setARetirer] = React.useState(null);
  const plafond = plafondDe(config);
  const relies = (terminaux || []).filter((t) => t.actif);
  const retires = (terminaux || []).filter((t) => !t.actif);

  const ouvrir = async () => {
    setEtape(1);
    setSaisie(VIDE);
    setErreurListe(null);
    const { data, error } = await tpe.listPrestataires();
    if (error) { setErreurListe(error); return; }
    setPrestataires(data.prestataires || []);
  };
  const fermer = () => { setEtape(0); setSaisie(VIDE); };
  const choisi = (prestataires || []).find((p) => p.id === saisie.prestataire) || null;
  const champsRemplis = choisi && saisie.nom.trim() && saisie.numeroSerie.trim()
    && (choisi.champs || []).every((c) => String(saisie.secret[c.cle] || '').trim().length > 0);

  async function relier() {
    if (enCours || !choisi) return;
    setEnCours(true);
    try {
      const { error } = await tpe.relierTerminal({
        etablissementId, prestataire: choisi.id, nom: saisie.nom.trim(), numeroSerie: saisie.numeroSerie.trim(),
        secret: saisie.secret, code: saisie.code.trim().toUpperCase(),
      });
      if (error) { notify(error, 'error'); return; }
      // La clé ne reste pas dans l'écran.
      fermer();
      notify('Le terminal a été relié.', 'success');
      await onChange?.();
    } finally {
      setEnCours(false);
    }
  }

  async function retirer(terminal) {
    if (enCours) return;
    setEnCours(true);
    try {
      const { error } = await tpe.retirerTerminal(terminal.id);
      if (error) { notify(error, 'error'); return; }
      setARetirer(null);
      notify('Le terminal a été retiré.', 'success');
      await onChange?.();
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div data-reglages-terminal="">
      <div className="pile-tete">
        <p className="phrase" style={{ flex: '1 1 320px' }}>
          <span>Touchez « Carte » pour envoyer le montant au terminal. Le paiement s’enregistre automatiquement.</span>{' '}
          <span>Jouanet ne reçoit aucune donnée de carte. Le prestataire vous verse l’argent directement.</span>
        </p>
        {direction && <Btn variant="primary" onClick={ouvrir}>Relier un terminal</Btn>}
      </div>

      {lecture === 'echec' && <p className="phrase" data-ton="danger">Nous n’avons pas pu récupérer les terminaux. Fermez les Réglages et rouvrez-les.</p>}
      <GroupeListe titre="Terminaux reliés">
        {lecture !== 'echec' && !relies.length && <p>Vous n’avez pas relié de terminal. Vous pouvez continuer à enregistrer manuellement les paiements par carte.</p>}
        {relies.map((t) => {
          const quand = t.relie_at ? zurichDateHeure(t.relie_at) : null;
          return (
            <Rangee
              key={t.id} brut titre={t.nom} data-terminal={t.prestataire}
              detail={(
                <>
                  <span>{estSimule(t) ? 'Terminal simulé' : 'Terminal de paiement'}</span>, <span>n° de série</span> <span data-no-translate>{t.numero_serie}</span>
                  {t.cle_fin && <>. <span>Votre clé est enregistrée. Elle se termine par</span> <span data-no-translate>{t.cle_fin}</span>.</>}
                  {quand && <>{t.cle_fin ? ' ' : ', '}<span>Relié le</span> <span data-no-translate>{quand.date}</span></>}
                  {t.relie_par_nom && <> <span>par</span> <span data-no-translate>{t.relie_par_nom}</span></>}
                  <br />
                  {estSimule(t)
                    ? <span>Vous êtes en mode test. Aucun argent réel ne sera échangé.</span>
                    : (t.premier_paiement_reel_at
                      ? <span>Ce terminal a déjà encaissé un paiement réel accepté.</span>
                      : <span>Faites un premier paiement de 1 franc avant le service.</span>)}
                </>
              )}
              geste={!direction ? null : aRetirer === t.id ? (
                <span className="rangee-gestes">
                  <Btn onClick={() => setARetirer(null)}>Garder</Btn>
                  <Btn variant="danger" disabled={enCours} onClick={() => retirer(t)}>Retirer ce terminal</Btn>
                </span>
              ) : <Btn onClick={() => setARetirer(t.id)}>Retirer</Btn>}
            />
          );
        })}
      </GroupeListe>
      {retires.length > 0 && (
        <p className="phrase">
          <span>Terminaux retirés ·</span>{' '}
          {retires.map((t, i) => <span key={t.id}>{i ? ', ' : ''}<span data-no-translate>{t.nom}</span></span>)}
          <span>. Les paiements restent en caisse. Pour un remboursement, contactez le prestataire.</span>
        </p>
      )}
      {!direction && <p className="phrase">Seuls le consultant et le patron de l’établissement peuvent relier ou retirer un terminal.</p>}

      <div style={{ ...ui.liste, paddingTop: 10 }}>
        <Ligne
          colonne titre="Plafond d’un paiement sur le terminal, en CHF"
          aide="Au-dessus de ce montant, pourboire compris, le paiement est bloqué."
        >
          <ChoixPilules
            label="Plafond d’un paiement sur le terminal, en CHF" valeur={plafond}
            options={PLAFONDS.map((n) => ({ id: n, label: <span data-no-translate="">{n}</span> }))}
            onChange={(n) => regler({ tpe_plafond: n === 5000 ? null : n })}
          />
        </Ligne>
      </div>

      {direction && etape === 1 && (
        <Fenetre key="prestataire" id="caisse-terminal" titre="Relier un terminal" sousTitre="Prestataire de paiement" onClose={fermer}>
          <div style={fst.section} data-terminal-etape={etape}>
            {erreurListe && <p className="phrase" data-ton="danger">{erreurListe}</p>}
            {!prestataires && !erreurListe && <p className="phrase">Chargement…</p>}
            {(prestataires || []).map((p) => (
              <Choix key={p.id} titre={p.nom} detail={p.description} onClick={() => { setSaisie({ ...VIDE, prestataire: p.id }); setEtape(2); }} />
            ))}
            {prestataires && (
              <p className="phrase">
                En mode test, vous pouvez seulement utiliser le terminal simulé.
              </p>
            )}
          </div>
        </Fenetre>
      )}
      {direction && etape > 1 && choisi && (
        <Fenetre
          key="terminal" id="caisse-terminal-cle" titre="Relier un terminal" sousTitre={choisi.nom} onClose={fermer}
          pied={(
            <>
              <Btn style={{ marginRight: 'auto' }} onClick={() => setEtape(1)}>Changer de prestataire</Btn>
              <Btn variant="primary" disabled={enCours || !champsRemplis || !saisie.code.trim()} onClick={relier}>{enCours ? 'Liaison…' : 'Relier ce terminal'}</Btn>
            </>
          )}
        >
          <label style={fst.section} data-terminal-etape={etape}>
            <span style={fst.label}>Nom du terminal, tel que l’équipe le verra</span>
            <input type="text" value={saisie.nom} maxLength={40} onChange={(e) => setSaisie({ ...saisie, nom: e.target.value })} placeholder="Terminal du bar" style={fst.champ} />
          </label>
          <label style={fst.section}>
            <span style={fst.label}>Numéro de série, lu sous le terminal</span>
            <input type="text" value={saisie.numeroSerie} maxLength={40} onChange={(e) => setSaisie({ ...saisie, numeroSerie: e.target.value })} placeholder="N86W000000" autoCapitalize="characters" autoComplete="off" spellCheck={false} style={fst.champ} />
          </label>
          {(choisi.champs || []).map((c) => (
            <label key={c.cle} style={fst.section}>
              <span style={fst.label}>{c.libelle}</span>
              <input
                value={saisie.secret[c.cle] || ''}
                onChange={(e) => setSaisie({ ...saisie, secret: { ...saisie.secret, [c.cle]: e.target.value } })}
                type="password" autoComplete="new-password" spellCheck={false} placeholder="Saisie masquée" style={fst.champ}
              />
              <span style={fst.remarque}>
                {c.aide && <>{c.aide}{' '}</>}
                <span>La clé est chiffrée sur le serveur. Seuls ses quatre derniers caractères restent visibles.</span>
              </span>
            </label>
          ))}
          <label style={fst.section}>
            <span style={fst.label}>{choisi.code?.libelle || 'Code de jumelage'}</span>
            <input type="text" value={saisie.code} maxLength={12} onChange={(e) => setSaisie({ ...saisie, code: e.target.value })} placeholder="Code lu sur le terminal" autoCapitalize="characters" autoComplete="off" spellCheck={false} style={fst.champ} />
            <span style={fst.remarque}>
              {choisi.code?.aide && <>{choisi.code.aide}{' '}</>}
              <span>Code à usage unique, affiché sur le terminal.</span>
            </span>
          </label>
        </Fenetre>
      )}
    </div>
  );
}
