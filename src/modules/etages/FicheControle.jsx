import React from 'react';
import { Camera } from 'lucide-react';
import { BoutonActions, Fenetre, st } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import { dbService } from '../../services/dbService.js';
import { Champ, Puce, Vide, h } from '../hebergement/hotelUi.jsx';
import {
  dateHeureZurich, deposerPhotoControle, derogerControle, gesteControle, lienPhotoControle, nomPersonne, retirerPhotoControle,
  useJournalControle, validerControle,
} from '../hebergement/hotelData.js';
import {
  GESTES_CONTROLE_AVEC_MOTIF, LIBELLES_GESTES_CONTROLE, RESULTATS_POINT, STATUTS_CONTROLE, controleBloquant, decisionsPossibles,
  etatChecklist, gestesControle, manquesAvant, peutRemplir, pointsDepuisSop, pointsParSection, repondrePoint,
} from './controles.js';

// ─────────────────────────────────────────────────────────────────────────────
// Fiche d'un contrôle strict (refonte Hôtel, lot 5, H13) : la checklist point
// par point, la note, l'action corrective, la photo, puis la décision. Chaque
// réponse s'écrit au toucher (la base passe le contrôle « en cours ») ; la
// décision passe par controle_valider, les autres gestes par controle_geste
// et controle_deroger. L'écran ne montre que ce que la base acceptera
// (controles.js) ; elle refuse de même.
// ─────────────────────────────────────────────────────────────────────────────

const libelleStatut = (id) => STATUTS_CONTROLE.find((s) => s.id === id)?.label || id;
const tonStatut = (id) => STATUTS_CONTROLE.find((s) => s.id === id)?.ton || 'neutre';

const ACTIONS_JOURNAL = {
  creation: 'Créé',
  statut: 'Statut changé',
  soumettre: 'Envoyé à la validation',
  conforme: 'Déclaré conforme',
  non_conforme: 'Déclaré non conforme',
  reprise: 'Ménage à reprendre',
  bloquer: 'Mis en attente',
  debloquer: 'Contrôle repris',
  rouvrir: 'Contrôle à refaire',
  annuler: 'Annulé',
  derogation: 'Dérogation de la direction',
};
const MESSAGES = {
  soumettre: 'Votre contrôle a été envoyé pour validation.',
  conforme: 'Contrôle conforme.',
  non_conforme: 'Contrôle non conforme.',
  bloquer: 'Contrôle mis en attente.',
  debloquer: 'Contrôle repris.',
  rouvrir: 'Contrôle à refaire.',
  annuler: 'Le contrôle a été annulé.',
  deroger: "Votre dérogation est enregistrée. Ce contrôle ne bloque plus la chambre.",
};
// Après ces gestes, la fiche se ferme : le contrôle est parti ou terminé.
const FERMER_APRES = ['soumettre', 'conforme', 'non_conforme', 'annuler', 'deroger'];
const TITRES_MOTIF = { bloquer: 'Motif de l\'attente', annuler: 'Motif de l’annulation', deroger: 'Motif de la dérogation' };
const AIDES_MOTIF = {
  bloquer: 'Le motif est écrit au journal du contrôle.',
  annuler: 'Le motif est écrit au journal du contrôle.',
  deroger: "Ce contrôle ne bloque plus la chambre. Vous retrouverez le motif dans le journal.",
};

export default function FicheControle({ controle: c, chambre, etabId, user, gere = false, inspecte = false, onModifier, onApres, onClose }) {
  const userId = user?.id || null;
  const role = user?.role || null;
  const ctx = { userId, role, gere, inspecte };
  const journal = useJournalControle(etabId, c.id);
  const remplir = peutRemplir(c, ctx);
  const decisions = decisionsPossibles(c, ctx);
  const gestes = gestesControle(c, ctx);

  // Réponses : écrites dans l'ordre des touchers, une écriture à la fois,
  // chacune avec la checklist la plus récente. L'écran garde la sienne tant
  // qu'une écriture est en route, puis reprend celle de la base.
  const [points, setPoints] = React.useState(c.points);
  const dernierPoints = React.useRef(c.points);
  const ecritures = React.useRef(Promise.resolve());
  const enRoute = React.useRef(0);
  const controleRef = React.useRef(c);
  controleRef.current = c;
  const statutConnu = React.useRef(c.statut);
  React.useEffect(() => { statutConnu.current = c.statut; }, [c.statut]);
  const pointsServeur = JSON.stringify(c.points);
  React.useEffect(() => {
    if (enRoute.current > 0) return;
    dernierPoints.current = controleRef.current.points;
    setPoints(controleRef.current.points);
  }, [pointsServeur]);

  const [note, setNote] = React.useState(c.commentaire);
  const [actionCorrective, setActionCorrective] = React.useState(c.actionCorrective);
  React.useEffect(() => { setNote(controleRef.current.commentaire); setActionCorrective(controleRef.current.actionCorrective); }, [c.id, c.statut]);
  const [enCours, setEnCours] = React.useState('');
  const [motifPour, setMotifPour] = React.useState(null);
  const [motif, setMotif] = React.useState('');
  const [lien, setLien] = React.useState(null);
  const champPhoto = React.useRef(null);

  React.useEffect(() => {
    let actif = true;
    setLien(null);
    if (c.photoChemin) lienPhotoControle(c.photoChemin).then((u) => { if (actif) setLien(u); });
    return () => { actif = false; };
  }, [c.photoChemin]);

  const ecrire = (valeurs) => {
    enRoute.current += 1;
    const suite = ecritures.current.then(async () => {
      const envoi = typeof valeurs === 'function' ? valeurs() : valeurs;
      const r = await onModifier(c.id, envoi);
      enRoute.current -= 1;
      if (r?.data?.statut) statutConnu.current = r.data.statut;
      if (r?.error) {
        notify(r.error, 'error');
        if (enRoute.current === 0) {
          dernierPoints.current = controleRef.current.points;
          setPoints(controleRef.current.points);
        }
      }
      return r;
    });
    ecritures.current = suite.catch(() => null);
    return suite;
  };

  const repondre = (id, resultat) => {
    if (!remplir || enCours) return;
    const actuel = dernierPoints.current.find((p) => p.id === id)?.resultat || null;
    const suivant = repondrePoint(dernierPoints.current, id, actuel === resultat ? null : resultat);
    dernierPoints.current = suivant;
    setPoints(suivant);
    ecrire(() => ({ points: dernierPoints.current }));
  };

  const enregistrerTexte = (colonne, valeur, actuel) => {
    if (!remplir || String(valeur || '').trim() === String(actuel || '').trim()) return null;
    return ecrire({ [colonne]: String(valeur || '').trim() || null });
  };

  const apres = (r, cle) => {
    if (r?.error) { notify(r.error, 'error'); return false; }
    if (r?.resultat === 'conflit') {
      notify(r.par ? `${nomPersonne(r.par)} a déjà fait cette modification. Vous voyez la dernière version à l’écran.` : "La modification a déjà été faite. Vous voyez la dernière version à l’écran.", 'info');
    } else {
      notify(cle === 'non_conforme' && c.interventionId ? 'Le contrôle a révélé un problème. Une nouvelle intervention est nécessaire dans cette chambre.' : MESSAGES[cle], 'success');
    }
    journal.reload();
    onApres?.();
    return r?.resultat !== 'conflit';
  };

  const decider = async (decision) => {
    const manques = manquesAvant({ ...c, points: dernierPoints.current }, decision, note);
    if (manques.length) { notify(manques[0], 'warning'); return; }
    setEnCours(decision);
    await ecritures.current;
    if (remplir && String(actionCorrective || '').trim() !== String(c.actionCorrective || '').trim()) {
      await ecrire({ action_corrective: String(actionCorrective || '').trim() || null });
    }
    const r = await validerControle({ controle: { id: c.id, statut: statutConnu.current }, decision, commentaire: String(note || '').trim() || null });
    setEnCours('');
    if (apres(r, decision) && FERMER_APRES.includes(decision)) onClose();
  };

  const faireGeste = async (geste, m = null) => {
    if (GESTES_CONTROLE_AVEC_MOTIF.includes(geste) && !m) { setMotifPour(geste); setMotif(''); return; }
    setEnCours(geste);
    await ecritures.current;
    const r = geste === 'deroger'
      ? await derogerControle({ controle: c, motif: m })
      : await gesteControle({ controle: { id: c.id, statut: statutConnu.current }, action: geste, motif: m });
    setEnCours('');
    if (apres(r, geste)) {
      setMotifPour(null);
      if (FERMER_APRES.includes(geste)) onClose();
    }
  };

  const choisirPhoto = async (ev) => {
    const fichier = ev.target.files?.[0];
    ev.target.value = '';
    if (!fichier) return;
    setEnCours('photo');
    await ecritures.current;
    const r = await deposerPhotoControle({ etabId, controle: c, fichier });
    setEnCours('');
    if (r.error) notify(r.error, 'error');
    else { notify('Votre photo a été ajoutée.', 'success'); onApres?.(); }
  };
  const retirerPhoto = async () => {
    setEnCours('photo');
    await ecritures.current;
    const r = await retirerPhotoControle(c);
    setEnCours('');
    if (r.error) notify(r.error, 'error');
    else { notify('Votre photo a été retirée.', 'success'); onApres?.(); }
  };

  const etat = etatChecklist(points);
  const decisionPrincipale = decisions.includes('soumettre') ? 'soumettre' : decisions.includes('conforme') ? 'conforme' : null;
  const manques = decisionPrincipale ? manquesAvant({ ...c, points }, decisionPrincipale, note) : [];
  const bloquant = controleBloquant(c);
  const sections = pointsParSection(points);
  const occupe = Boolean(enCours);

  const pied = motifPour ? (
    <>
      <button type="button" style={{ ...st.secondaire, marginRight: 'auto' }} onClick={() => setMotifPour(null)} disabled={occupe}>Revenir</button>
      <button type="button" style={st.primaire} onClick={() => { const m = motif.trim(); if (!m) { notify('Indiquez le motif pour continuer.', 'warning'); return; } faireGeste(motifPour, m); }} disabled={occupe}>
        {LIBELLES_GESTES_CONTROLE[motifPour]}
      </button>
    </>
  ) : (
    <>
      {gestes.length > 0 && (
        <BoutonActions
          id={`controle-gestes-${c.id}`}
          label="Gérer"
          style={{ ...st.secondaire, marginRight: 'auto' }}
          disabled={occupe}
          titre={<span data-no-translate>{c.titre}</span>}
          sections={[{ titre: 'Contrôle', items: gestes.map((g) => ({ titre: LIBELLES_GESTES_CONTROLE[g], onClick: () => faireGeste(g), danger: g === 'annuler' })) }]}
        />
      )}
      {decisions.includes('non_conforme') && (
        <button type="button" style={st.secondaire} onClick={() => decider('non_conforme')} disabled={occupe} data-decision="non_conforme">Non conforme</button>
      )}
      {decisionPrincipale && (
        <button type="button" style={st.primaire} onClick={() => decider(decisionPrincipale)} disabled={occupe} data-decision={decisionPrincipale}>
          {enCours === decisionPrincipale ? 'Envoi…' : LIBELLES_GESTES_CONTROLE[decisionPrincipale]}
        </button>
      )}
    </>
  );

  return (
    <Fenetre
      id="controle-fiche"
      titre={<span data-no-translate>{c.titre}</span>}
      sousTitre={chambre ? <><span>Chambre</span> <span data-no-translate>{chambre.numero}</span></> : null}
      onClose={onClose}
      largeur={640}
      pied={pied}
    >
      <div style={{ display: 'flex', gap: '4px 16px', flexWrap: 'wrap', alignItems: 'center' }} data-controle={c.id} data-statut={c.statut}>
        <Puce ton={tonStatut(c.statut)}>{libelleStatut(c.statut)}</Puce>
        {bloquant && <Puce ton="warning">Bloque la chambre</Puce>}
        {c.doubleValidation && <Puce ton="info">Double validation</Puce>}
        {c.photoRequise && <Puce>Photo demandée</Puce>}
        {c.derogationAt && <Puce ton="neutre">Dérogation</Puce>}
      </div>

      {motifPour && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={h.sousTitre}>{TITRES_MOTIF[motifPour]}</div>
          <Champ label="Motif">
            <input style={h.saisie} value={motif} maxLength={500} onChange={(ev) => setMotif(ev.target.value)} autoFocus placeholder="En quelques mots" />
          </Champ>
          <div style={h.detail}>{AIDES_MOTIF[motifPour]}</div>
        </div>
      )}

      {!motifPour && (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {c.consignes && <Ligne label="Consignes"><span data-no-translate>{c.consignes}</span></Ligne>}
            {c.assignee && <Ligne label="Confié à"><span data-no-translate>{nomPersonne(c.assignee)}</span></Ligne>}
            {(c.valideur || c.valideurRole) && (
              <Ligne label="Validé par">{c.valideur ? <span data-no-translate>{nomPersonne(c.valideur)}</span> : <span>un rôle désigné</span>}</Ligne>
            )}
            {c.executePar && <Ligne label="Fait par"><span data-no-translate>{nomPersonne(c.executePar)}</span> <span data-no-translate>{dateHeureZurich(c.executeAt)}</span></Ligne>}
            {c.validePar && <Ligne label="Décidé par"><span data-no-translate>{nomPersonne(c.validePar)}</span> <span data-no-translate>{dateHeureZurich(c.valideAt)}</span></Ligne>}
            {c.derogationAt && (
              <Ligne label="Dérogation">
                <span data-no-translate>{nomPersonne(c.derogationPar)}</span> <span data-no-translate>{dateHeureZurich(c.derogationAt)}</span>
                {c.derogationMotif && <>, <span data-no-translate>{c.derogationMotif}</span></>}
              </Ligne>
            )}
            {(c.statut === 'bloque' || c.statut === 'annule') && c.motif && <Ligne label="Motif"><span data-no-translate>{c.motif}</span></Ligne>}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <div style={h.sousTitre}>Checklist</div>
              {etat.total > 0 && (
                <span style={h.detail}>
                  <span data-no-translate>{etat.repondus}</span> <span>sur</span> <span data-no-translate>{etat.total}</span> <span>points vus</span>
                  {etat.nonConformes > 0 && <>, <span data-no-translate>{etat.nonConformes}</span> <span>{etat.nonConformes > 1 ? 'non conformes' : 'non conforme'}</span></>}
                </span>
              )}
            </div>
            {!etat.total && <Vide>Vous n’avez aucun point à cocher pour ce contrôle.</Vide>}
            {sections.map((s, i) => (
              <div key={`${s.titre}-${i}`} style={f.section}>
                {s.titre && <div style={f.sectionTitre}>{s.titre}</div>}
                {s.points.map((p) => {
                  const idLibelle = `controle-point-${c.id}-${p.id}`;
                  return (
                    <div key={p.id} style={f.point} data-point={p.id} data-resultat={p.resultat || ''}>
                      <span style={f.pointTexte}>
                        <span id={idLibelle}>{p.libelle}</span>
                        {p.critique && <Puce ton="danger">Critique</Puce>}
                      </span>
                      <div className="segmented-tabs" role="group" aria-labelledby={idLibelle} style={{ maxWidth: '100%' }}>
                        {RESULTATS_POINT.map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            className={`segmented-tab${p.resultat === r.id ? ' is-active' : ''}`}
                            aria-pressed={p.resultat === r.id}
                            disabled={!remplir || occupe}
                            onClick={() => repondre(p.id, r.id)}
                          >
                            {r.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>

          <div style={h.grille}>
            <Champ label="Note" large>
              <textarea
                data-saisie-libre="" style={{ ...h.saisie, minHeight: 64 }} value={note} maxLength={1000} disabled={!remplir && !decisions.length}
                onChange={(ev) => setNote(ev.target.value)} onBlur={() => enregistrerTexte('commentaire', note, c.commentaire)}
                placeholder="Constat"
              />
            </Champ>
            {(remplir || c.actionCorrective) && (
              <Champ label="Action corrective" large>
                <textarea
                  data-saisie-libre="" style={{ ...h.saisie, minHeight: 48 }} value={actionCorrective} maxLength={1000} disabled={!remplir}
                  onChange={(ev) => setActionCorrective(ev.target.value)} onBlur={() => enregistrerTexte('action_corrective', actionCorrective, c.actionCorrective)}
                  placeholder="Action faite ou à faire"
                />
              </Champ>
            )}
          </div>

          {(c.photoRequise || c.photoChemin || remplir) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={h.sousTitre}>Photo</div>
              {c.photoChemin && (lien
                ? <img src={lien} alt="Photo du contrôle" style={f.photo} />
                : <span style={h.detail}>Nous chargeons la photo…</span>)}
              {!c.photoChemin && <span style={h.detail}>{c.photoRequise ? 'Ce contrôle demande une photo.' : 'Vous n’avez pas ajouté de photo.'}</span>}
              {remplir && (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input ref={champPhoto} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" capture="environment" style={{ display: 'none' }} onChange={choisirPhoto} />
                  <button type="button" style={{ ...st.secondaire, display: 'inline-flex', alignItems: 'center', gap: 8 }} onClick={() => champPhoto.current?.click()} disabled={occupe}>
                    <Camera size={16} strokeWidth={1.75} aria-hidden="true" />
                    <span>{enCours === 'photo' ? 'Envoi…' : c.photoChemin ? 'Changer la photo' : 'Ajouter une photo'}</span>
                  </button>
                  {c.photoChemin && <button type="button" style={st.secondaire} onClick={retirerPhoto} disabled={occupe}>Retirer la photo</button>}
                </div>
              )}
            </div>
          )}

          {manques.length > 0 && (
            <div style={f.manques} role="note">
              <span style={{ fontWeight: 'var(--g2)' }}>{decisionPrincipale === 'soumettre' ? 'À compléter avant l’envoi :' : 'À compléter avant de valider :'}</span>
              {manques.map((m) => <span key={m}>{m}</span>)}
            </div>
          )}
          {c.statut === 'a_valider' && !decisions.length && (
            <div style={h.detail}>{c.doubleValidation && userId && c.executants.includes(userId)
              ? 'À valider par une autre personne.'
              : 'Ce contrôle attend sa validation.'}</div>
          )}

          <div>
            <div style={h.sousTitre}>Historique</div>
            {journal.status === 'loading' && <div style={h.detail}>Chargement…</div>}
            {journal.status !== 'loading' && !journal.rows.length && <div style={h.detail}>Rien pour l’instant.</div>}
            {journal.rows.map((l) => (
              <div key={l.id} style={f.ligneJournal}>
                <span style={{ ...h.detail, fontVariantNumeric: 'tabular-nums' }} data-no-translate>{dateHeureZurich(l.at)}</span>
                <span style={{ fontSize: 'var(--t2)', color: 'var(--text)' }}>
                  <span>{ACTIONS_JOURNAL[l.action] || libelleStatut(l.nouveau)}</span>
                  {l.motif && <>, <span data-no-translate>{l.motif}</span></>}
                </span>
                <span style={h.detail}>{l.par ? <span data-no-translate>{nomPersonne(l.par)}</span> : <span>Système</span>}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </Fenetre>
  );
}

// Contrôle écrit à la main sur une chambre : une procédure en guise de
// checklist, ou des points écrits un par ligne. Il bloque la chambre par
// défaut ; désigner qui valide revient à la direction et au droit Inspecter.
export function NouveauControle({ chambre, etabId, equipe = [], peutDesignerValideur = false, onInserer, onClose }) {
  const [sops, setSops] = React.useState([]);
  React.useEffect(() => {
    let actif = true;
    const db = dbService.getDb();
    if (etabId && db?.listSops) {
      db.listSops(etabId).then((liste) => { if (actif) setSops((liste || []).filter((x) => x.actif !== false && (x.sections || []).length)); })
        .catch((err) => console.error('[etages] procédures', err));
    }
    return () => { actif = false; };
  }, [etabId]);
  const [titre, setTitre] = React.useState('');
  const [sopId, setSopId] = React.useState('');
  const [lignes, setLignes] = React.useState('');
  const [consignes, setConsignes] = React.useState('');
  const [assignee, setAssignee] = React.useState('');
  const [valideur, setValideur] = React.useState('');
  const [bloque, setBloque] = React.useState(true);
  const [doubleValidation, setDoubleValidation] = React.useState(false);
  const [photo, setPhoto] = React.useState(false);
  const [erreur, setErreur] = React.useState('');
  const [enCours, setEnCours] = React.useState(false);
  const sop = sops.find((s) => s.id === sopId) || null;

  const enregistrer = async () => {
    setErreur('');
    const t = titre.trim() || sop?.titre?.trim() || '';
    if (!t) { setErreur('Donnez un titre au contrôle.'); return; }
    const points = sop
      ? pointsDepuisSop(sop)
      : lignes.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 100)
        .map((l, i) => ({ id: `m-${i + 1}`, libelle: l.slice(0, 300), critique: false, section: null, resultat: null, note: null }));
    if (!points.length) { setErreur('Ajoutez au moins un point, ou choisissez une procédure.'); return; }
    setEnCours(true);
    const res = await onInserer({
      chambre_id: chambre.id, sop_id: sop?.id || null, titre: t.slice(0, 200), pole: 'etages', consignes: consignes.trim() || null, points,
      bloque: bloque ? ['chambre_prete'] : [], double_validation: doubleValidation, photo_requise: photo,
      assignee: assignee || null, valideur: peutDesignerValideur ? (valideur || null) : null,
    });
    setEnCours(false);
    if (res?.error) { setErreur(res.error); return; }
    notify(`Retrouvez le nouveau contrôle de la chambre ${chambre.numero}.`, 'success');
    onClose();
  };

  const option = (actif, setActif, titreOption, detail) => (
    <label style={st.option}>
      <input type="checkbox" style={st.radio} checked={actif} onChange={(ev) => setActif(ev.target.checked)} />
      <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <span style={st.optionTitre}>{titreOption}</span>
        <span style={st.optionDetail}>{detail}</span>
      </span>
    </label>
  );

  return (
    <Fenetre
      id="controle-nouveau"
      titre={<><span>Nouveau contrôle, chambre</span> <span data-no-translate>{chambre.numero}</span></>}
      onClose={onClose}
      largeur={560}
      pied={(
        <>
          <button type="button" style={st.secondaire} onClick={onClose}>Annuler</button>
          <button type="button" style={st.primaire} onClick={enregistrer} disabled={enCours}>{enCours ? 'Enregistrement…' : 'Créer le contrôle'}</button>
        </>
      )}
    >
      <div style={h.grille}>
        <Champ label="Titre" large>
          <input style={h.saisie} value={titre} maxLength={200} onChange={(ev) => setTitre(ev.target.value)} placeholder={sop ? sop.titre : 'Climatisation, fuite, chambre VIP…'} autoFocus />
        </Champ>
        <Champ label="Procédure" large>
          <select style={h.saisie} value={sopId} onChange={(ev) => setSopId(ev.target.value)}>
            <option value="">Sans procédure, points écrits ici</option>
            {sops.map((s) => <option key={s.id} value={s.id}>{s.titre}</option>)}
          </select>
        </Champ>
        {!sop && (
          <Champ label="Points à vérifier, un par ligne" large>
            <textarea style={{ ...h.saisie, minHeight: 96 }} value={lignes} onChange={(ev) => setLignes(ev.target.value)} placeholder={'Climatisation\nFenêtre fermée\nOdeur'} />
          </Champ>
        )}
        {sop && <div style={{ ...h.detail, gridColumn: '1 / -1' }}><span data-no-translate>{pointsDepuisSop(sop).length}</span> <span>points repris de la procédure, points critiques compris.</span></div>}
        <Champ label="Consignes" large>
          <input style={h.saisie} value={consignes} maxLength={1000} onChange={(ev) => setConsignes(ev.target.value)} />
        </Champ>
        <Champ label="Confié à">
          <select style={h.saisie} value={assignee} onChange={(ev) => setAssignee(ev.target.value)}>
            <option value="">Personne en particulier</option>
            {equipe.map((p) => <option data-no-translate="" key={p.id} value={p.id}>{p.nom}</option>)}
          </select>
        </Champ>
        {peutDesignerValideur && (
          <Champ label="Validé par">
            <select style={h.saisie} value={valideur} onChange={(ev) => setValideur(ev.target.value)}>
              <option value="">Toute personne autorisée</option>
              {equipe.map((p) => <option data-no-translate="" key={p.id} value={p.id}>{p.nom}</option>)}
            </select>
          </Champ>
        )}
      </div>
      <div style={st.options}>
        {option(bloque, setBloque, 'Bloque la chambre', "Chambre prête seulement si le contrôle est conforme.")}
        {option(doubleValidation, setDoubleValidation, 'Double validation', 'Une personne remplit et envoie, une autre valide.')}
        {option(photo, setPhoto, 'Photo demandée', 'Ajoutez une photo pour valider ce contrôle.')}
      </div>
      {erreur && <div style={h.erreur} role="alert">{erreur}</div>}
    </Fenetre>
  );
}

function Ligne({ label, children }) {
  return (
    <div style={{ display: 'flex', gap: 12, alignItems: 'baseline', flexWrap: 'wrap' }}>
      <span style={{ fontSize: 'var(--t1)', fontWeight: 'var(--g2)', color: 'var(--text2)', flex: '0 0 120px' }}>{label}</span>
      <span style={{ fontSize: 'var(--t2)', color: 'var(--text)', flex: '1 1 160px', minWidth: 0, overflowWrap: 'anywhere' }}>{children}</span>
    </div>
  );
}

const f = {
  section: { display: 'flex', flexDirection: 'column', gap: 0 },
  sectionTitre: { fontSize: 'var(--t1)', fontWeight: 'var(--g3)', color: 'var(--text2)', padding: '4px 0' },
  point: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', padding: '10px 0',
    minHeight: 'var(--ligne-aeree)', boxSizing: 'border-box', borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--rule-soft)',
  },
  pointTexte: { display: 'inline-flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0, flex: '1 1 200px', fontSize: 'var(--t2)', color: 'var(--text)' },
  photo: { display: 'block', maxWidth: '100%', maxHeight: 260, objectFit: 'contain', borderRadius: 'var(--r)', background: 'var(--piste)' },
  manques: {
    display: 'flex', flexDirection: 'column', gap: 4, padding: '10px 12px', borderRadius: 'var(--r)', fontSize: 'var(--t2)', lineHeight: 1.45,
    background: 'var(--warning-bg-soft)', color: 'var(--warning-text)',
  },
  ligneJournal: { display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap', padding: '6px 0', borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--rule-soft)' },
};
