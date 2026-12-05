import React from 'react';
import { Fenetre, st as stF } from '../../components/ui/Fenetres.jsx';
import { Btn } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import { jouer } from '../../utils/mouvement.js';
import { STATUT_PROPOSITION, creneau, heuresCH, libelle } from './regles.js';

// ─────────────────────────────────────────────────────────────────────────────
// Remplacer un absent (lot RH-R1) : la fenêtre du chef, ouverte depuis un
// horaire du Planning.
//
// La base calcule les personnes possibles (remplacement_candidats) : même
// groupe, libres, repos de 11 h respecté. Chacune montre ses raisons et ses
// heures de la semaine, sans note globale ; les disponibles d'abord, le moins
// d'heures en tête. Le chef en coche une ou plusieurs et envoie : chacune
// reçoit un message interne. Une demande déjà ouverte se suit ici : qui a
// répondu, Valider quand quelqu'un a accepté, Annuler tant que rien n'est
// validé.
//
// Noms, heures et nombres dans leurs propres nœuds (data-no-translate) : les
// phrases autour restent des entrées du glossaire.
// ─────────────────────────────────────────────────────────────────────────────

// Une raison : un point de couleur et un texte lisible (règle des statuts de
// la direction Galet ; app.css aplatit d'office les pastilles en texte).
function Puce({ item, ton = 'neutre' }) {
  const l = libelle(item);
  if (!l) return null;
  return (
    <span style={{ ...s.puce, ...(ton === 'alerte' ? s.puceAlerte : ton === 'bloque' ? s.puceBloque : null) }}>
      <span aria-hidden="true" style={s.point} />
      <span>{l.texte}</span>
      {l.valeur && <span data-no-translate>{l.valeur}</span>}
    </span>
  );
}

function Heures({ c }) {
  return (
    <span style={s.heures}>
      <span data-no-translate style={s.chiffre}>{heuresCH(c.heures_semaine)}</span> <span>cette semaine</span>
      {c.heures_contrat != null && <>, <span>contrat</span> <span data-no-translate>{heuresCH(c.heures_contrat)}</span></>}
    </span>
  );
}

function LigneCandidat({ c, nom, coche, onCocher, deja }) {
  const contenu = (
    <>
      <span style={s.ligneHaut}>
        <span style={s.nom} data-no-translate>{nom}</span>
        {deja ? <span style={s.etat}>{STATUT_PROPOSITION[deja]}</span> : <Heures c={c} />}
      </span>
      <span style={s.puces}>
        {c.raisons.map((r) => <Puce key={r.code} item={r} />)}
        {c.avertissements.map((a) => <Puce key={a.code} item={a} ton="alerte" />)}
      </span>
    </>
  );
  if (deja) return <div style={s.ligne} data-candidat={c.candidat_id}><span style={s.ligneCorps}>{contenu}</span></div>;
  return (
    <label style={{ ...s.ligne, cursor: 'pointer', ...(coche ? s.ligneCochee : null) }} data-candidat={c.candidat_id}>
      <input type="checkbox" checked={coche} onChange={onCocher} style={s.case} aria-label={nom} data-no-translate />
      <span style={s.ligneCorps}>{contenu}</span>
    </label>
  );
}

export default function FenetreRemplacer({ shiftId, service, nomDe = () => '', onClose, onValide = null }) {
  const [charge, setCharge] = React.useState({ statut: 'chargement', donnees: null, erreur: null });
  const [coches, setCoches] = React.useState(() => new Set());
  const [message, setMessage] = React.useState('');
  const [ecartesOuverts, setEcartesOuverts] = React.useState(false);
  const [occupe, setOccupe] = React.useState(false);
  const piedRef = React.useRef(null);

  const lireCandidats = service.candidats;
  const lire = React.useCallback(async () => {
    const { data, erreur } = await lireCandidats(shiftId);
    if (erreur) setCharge({ statut: 'erreur', donnees: null, erreur });
    else setCharge({ statut: 'pret', donnees: data, erreur: null });
  }, [lireCandidats, shiftId]);
  React.useEffect(() => { lire(); }, [lire]);

  const d = charge.donnees;
  const shift = d?.shift;
  const demande = d?.demande || null;
  const propositions = d?.propositions || [];
  const dejaSollicites = new Map(propositions.map((p) => [p.candidat_id, p.statut]));
  const candidats = d?.candidats || [];
  const disponibles = candidats.filter((c) => c.eligible);
  const ecartes = candidats.filter((c) => !c.eligible);
  const accepte = demande?.statut === 'acceptee';
  const cr = shift ? creneau(shift) : null;

  const basculer = (id) => setCoches((prev) => {
    const suite = new Set(prev);
    if (suite.has(id)) suite.delete(id); else suite.add(id);
    return suite;
  });

  const agir = async (action, succes, apres) => {
    setOccupe(true);
    try {
      const { erreur } = await action();
      if (erreur) {
        notify(erreur, 'error');
        jouer(piedRef.current, 'secousse');
        await lire();
        return;
      }
      notify(succes, 'success');
      if (apres) apres(); else { setCoches(new Set()); setMessage(''); await lire(); }
    } finally {
      setOccupe(false);
    }
  };

  const envoyer = () => agir(
    () => service.proposer(shiftId, [...coches], message.trim()),
    coches.size > 1 ? 'Demande envoyée. Chaque personne reçoit un message.' : 'Demande envoyée. La personne reçoit un message.',
  );
  const valider = () => agir(
    () => service.valider(demande.id),
    'Remplacement validé : le planning est à jour.',
    () => { onValide?.(); onClose(); },
  );
  const annuler = () => agir(
    () => service.annuler(demande.id),
    'Demande annulée. Les personnes sollicitées sont prévenues.',
  );

  const nouveaux = disponibles.filter((c) => !dejaSollicites.has(c.candidat_id));
  const sousTitre = shift && (
    <>
      <span>Absent :</span> <span data-no-translate>{nomDe(shift.absent_id)}</span>, <span>{cr.jour}</span> <span data-no-translate>{cr.date}, {cr.heures}</span>
      {shift.poste && <>, <span data-no-translate>{shift.poste}</span></>}
    </>
  );

  const pied = (
    <div ref={piedRef} style={s.piedLigne}>
      {demande && <Btn onClick={annuler} disabled={occupe}>Annuler la demande</Btn>}
      {accepte ? (
        <Btn variant="primary" onClick={valider} disabled={occupe}>Valider le remplacement</Btn>
      ) : nouveaux.length > 0 && (
        <Btn variant="primary" onClick={envoyer} disabled={occupe || coches.size === 0}>
          {coches.size > 1 ? <><span>Envoyer à</span> <span data-no-translate>{coches.size}</span> <span>personnes</span></> : 'Envoyer'}
        </Btn>
      )}
    </div>
  );

  return (
    <Fenetre id="planning-remplacer" titre="Remplacer un absent" sousTitre={sousTitre} onClose={onClose} largeur={520} pied={charge.statut === 'pret' ? pied : null}>
      {charge.statut === 'chargement' && <p style={s.remarque}>Recherche des personnes disponibles…</p>}
      {charge.statut === 'erreur' && <p style={s.remarque} role="alert">{charge.erreur}</p>}
      {charge.statut === 'pret' && (
        <>
          {demande && (
            <div style={s.suivi} data-remplacement-suivi={demande.statut}>
              {accepte ? (
                <div style={s.suiviTitre}>
                  <span data-no-translate>{nomDe(demande.remplacant_id)}</span> <span>a accepté. Validez pour mettre le planning à jour.</span>
                </div>
              ) : (
                <div style={s.suiviTitre}>
                  <span>Demande envoyée à</span> <span data-no-translate>{propositions.length}</span> <span>{propositions.length > 1 ? 'personnes.' : 'personne.'}</span>
                </div>
              )}
              <div style={s.suiviListe}>
                {propositions.map((p) => (
                  <span key={p.id} style={s.suiviLigne}>
                    <span data-no-translate>{nomDe(p.candidat_id)}</span> <span style={s.etat}>{STATUT_PROPOSITION[p.statut]}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {!accepte && (
            <>
              <div style={stF.section}>
                <div style={stF.sectionTitre}>
                  {nouveaux.length ? (demande ? 'Proposer aussi à' : 'Personnes disponibles') : 'Aucune autre personne disponible'}
                </div>
                {!nouveaux.length && !demande && (
                  <p style={s.remarque}>Personne du même groupe n'est libre sur ce créneau. Les personnes écartées et leur raison sont dessous.</p>
                )}
                <div style={s.liste}>
                  {disponibles.map((c) => (
                    <LigneCandidat
                      key={c.candidat_id}
                      c={c}
                      nom={nomDe(c.candidat_id)}
                      coche={coches.has(c.candidat_id)}
                      onCocher={() => basculer(c.candidat_id)}
                      deja={dejaSollicites.get(c.candidat_id) || null}
                    />
                  ))}
                </div>
              </div>

              {nouveaux.length > 0 && (
                <label style={stF.section}>
                  <span style={stF.label}>Un mot pour l'équipe (facultatif)</span>
                  <textarea
                    value={message}
                    maxLength={300}
                    rows={2}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Par exemple : service du soir, banquet de 40 couverts."
                    style={{ ...stF.champ, resize: 'vertical' }}
                  />
                </label>
              )}

              {ecartes.length > 0 && (
                <div style={stF.section}>
                  <button type="button" style={s.deplier} aria-expanded={ecartesOuverts} onClick={() => setEcartesOuverts((o) => !o)}>
                    <span>{ecartesOuverts ? 'Masquer les personnes écartées' : 'Voir les personnes écartées'}</span> <span data-no-translate>({ecartes.length})</span>
                  </button>
                  {ecartesOuverts && (
                    <div style={s.liste}>
                      {ecartes.map((c) => (
                        <div key={c.candidat_id} style={s.ligne} data-candidat-ecarte={c.candidat_id}>
                          <span style={s.ligneCorps}>
                            <span style={s.nom} data-no-translate>{nomDe(c.candidat_id)}</span>
                            <span style={s.puces}>{c.blocages.map((b) => <Puce key={b.code} item={b} ton="bloque" />)}</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <p style={s.remarque}>Le planning ne change qu'à votre validation. Vous pouvez annuler la demande jusque-là.</p>
            </>
          )}
        </>
      )}
    </Fenetre>
  );
}

const s = {
  remarque: { margin: 0, fontSize: 'var(--t1)', color: 'var(--text2)', lineHeight: 1.5 },
  piedLigne: { display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap', width: '100%' },
  suivi: { background: 'var(--piste)', borderRadius: 'var(--r)', padding: 14, display: 'flex', flexDirection: 'column', gap: 8 },
  suiviTitre: { fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text)', lineHeight: 1.4 },
  suiviListe: { display: 'flex', flexDirection: 'column', gap: 4 },
  suiviLigne: { fontSize: 'var(--t1)', color: 'var(--text)', display: 'flex', gap: 8, justifyContent: 'space-between' },
  liste: { display: 'flex', flexDirection: 'column' },
  // Une ligne de liste : filet doux, hauteur aérée, la case à gauche.
  ligne: {
    display: 'flex', alignItems: 'flex-start', gap: 12, padding: '12px 4px', minHeight: 'var(--ligne-aeree)', boxSizing: 'border-box',
    borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--rule-soft)',
  },
  ligneCochee: { background: 'var(--selection)' },
  case: { width: 20, height: 20, margin: '2px 0 0', flexShrink: 0, accentColor: 'var(--accent)' },
  ligneCorps: { display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0, flex: 1 },
  ligneHaut: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  nom: { fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text)' },
  heures: { fontSize: 'var(--t1)', color: 'var(--text2)' },
  chiffre: { fontFamily: 'var(--font-num)', color: 'var(--text)' },
  etat: { fontSize: 'var(--t1)', color: 'var(--text2)' },
  puces: { display: 'flex', flexWrap: 'wrap', columnGap: 14, rowGap: 4 },
  puce: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 'var(--t1)', lineHeight: 1.4, color: 'var(--text2)' },
  point: { width: 6, height: 6, flexShrink: 0, borderRadius: 'var(--r-full)', background: 'currentColor' },
  puceAlerte: { color: 'var(--warning-text)' },
  puceBloque: { color: 'var(--danger-text)' },
  deplier: {
    alignSelf: 'flex-start', minHeight: 44, padding: '0 2px', background: 'transparent', borderWidth: 0, borderStyle: 'none', borderColor: 'transparent',
    color: 'var(--lien)', fontSize: 'var(--t2)', fontFamily: 'var(--font)', cursor: 'pointer',
  },
};
