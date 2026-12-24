import { useMemo, useRef, useState } from 'react';
import { SegmentedTabs } from '../../../components/ui/index.jsx';
import { Options, st } from '../../../components/ui/Fenetres.jsx';
import { notify } from '../../../components/toast/index.js';
import { libelleDuGroupe, libelleGroupe } from '../typesGroupe.js';
import { chf, dateFr } from '../facturation/calculs.js';
import { Champ, sf } from '../facturation/ui.jsx';
import { calculer, contenuALOuverture, memeTotal } from './gestes.js';
import { ecritureGroupeDepuisDevis } from './menuPersonnalise.js';
import { contenuAccepte, contenuPourGroupe, preparerAcceptation, varianteAffichee } from './variantes.js';

// ─────────────────────────────────────────────────────────────────────────────
// Section « Acceptation » de l'écran du devis (lot 5) : elle remplace la
// fenêtre « Accepté » d'avant, ouverte par le même geste. On y choisit la
// variante retenue, l'état final de chaque option, puis on crée ou relie le
// groupe. Une option encore proposée est refusée par défaut, et la section le
// dit avant la validation.
//
// La logique d'avant est gardée telle quelle, lot 3 compris : le groupe
// d'abord (avec menu_personnalise, sans montant), le devis ensuite ; si
// l'écriture du groupe échoue, le devis n'est pas accepté et le message dit
// pourquoi. La projection définitive est celle du moteur, variante retenue
// posée et options tranchées, écrite avec le statut en une écriture.
//
// Un devis déjà accepté n'y montre que le lien au groupe (« Relier à un
// groupe »).
// ─────────────────────────────────────────────────────────────────────────────

const s = {
  bloc: { display: 'flex', flexDirection: 'column', gap: 8 },
  sousTitre: { fontSize: 'var(--t2)', fontWeight: 'var(--g3)', color: 'var(--text)' },
  option: {
    display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, padding: '8px 0',
    borderBottomWidth: 1, borderBottomStyle: 'solid', borderBottomColor: 'var(--rule-soft)',
  },
  optionLib: { flex: '1 1 160px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 },
  optionNom: { fontSize: 'var(--t2)', color: 'var(--text)', overflowWrap: 'anywhere' },
  optionNote: { fontSize: 'var(--t1)', color: 'var(--warning-text)' },
  montant: { ...sf.chiffre, fontSize: 'var(--t2)' },
  pied: { display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 },
  total: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, fontSize: 'var(--t2)', color: 'var(--text2)' },
  chiffre: { fontFamily: 'var(--font-num)', fontWeight: 'var(--g-chiffre)', fontSize: 'var(--t5)', color: 'var(--text)', fontVariantNumeric: 'tabular-nums' },
};

const ETATS_FINAUX = [{ id: 'retenue', label: 'Retenue' }, { id: 'refusee', label: 'Refusée' }];

export default function AcceptationDevis({ devis, ctx, dejaAccepte, contexteTaux, verifier = null, onFermer, onAccepte }) {
  const { facturation } = ctx;
  const peutCreer = ctx.canEditGroupes && devis.dateEvenement && devis.typeGroupe && Number(devis.nbPax) > 0;
  const proches = useMemo(() => ctx.groupes
    .filter((g) => !g.annule)
    .sort((a, b) => {
      const ref = devis.dateEvenement || ctx.aujourdhui;
      const d = (x) => Math.abs(new Date(x.dateEvenement) - new Date(ref));
      return d(a) - d(b);
    })
    .slice(0, 30), [ctx.groupes, ctx.aujourdhui, devis.dateEvenement]);
  const [choix, setChoix] = useState(peutCreer ? 'creer' : (proches.length ? 'relier' : 'sans'));
  const [groupeId, setGroupeId] = useState(proches[0]?.id || '');
  const [enCours, setEnCours] = useState(false);
  const verrou = useRef(false);

  // Variante et options : lues dans le contenu enregistré, jamais dans l'écran.
  const contenu = useMemo(() => (devis?.contenu?.v === 2 ? contenuALOuverture(devis) : null), [devis]);
  const variantes = contenu?.variantes || [];
  const plusieurs = variantes.length > 1;
  const [retenue, setRetenue] = useState(() => (contenu ? varianteAffichee(contenu, contenu.varianteRetenue) : null));
  const calculRetenue = useMemo(() => (contenu && contexteTaux.taux.length
    ? calculer(plusieurs ? { ...contenu, varianteRetenue: retenue } : contenu, contexteTaux)
    : null), [contenu, plusieurs, retenue, contexteTaux]);
  const options = calculRetenue?.options || [];
  // États choisis ici ; une option sans choix garde son état, une « proposée »
  // est refusée (V.contenuAccepte).
  const [etats, setEtats] = useState({});
  const etatDe = (o) => etats[o.ligneId] || (o.etat === 'retenue' ? 'retenue' : 'refusee');
  const resultat = useMemo(() => {
    if (!contenu || !contexteTaux.taux.length) return null;
    return calculer(contenuAccepte(contenu, { varianteRetenue: retenue, etats }), contexteTaux);
  }, [contenu, retenue, etats, contexteTaux]);
  const proposees = options.filter((o) => o.etat === 'proposee' && !etats[o.ligneId]);

  async function valider() {
    if (verrou.current) return;
    if (verifier && !verifier()) return;
    const p = dejaAccepte ? { contenu: null, change: false } : preparerAcceptation(devis, { varianteRetenue: retenue, etats, ...contexteTaux });
    if (p.erreur) { notify(p.erreur, 'warning'); return; }
    verrou.current = true;
    setEnCours(true);
    try {
      // Le groupe lit le contenu définitif ; un menu en option non retenue n'y va pas.
      const definitif = p.contenu ? { ...devis, contenu: p.contenu } : devis;
      const pourGroupe = { ...definitif, contenu: contenuPourGroupe(definitif.contenu) };
      let gid = null;
      if (choix === 'creer') {
        const { champs } = ecritureGroupeDepuisDevis(pourGroupe, { menuDe: ctx.menuDe });
        const r = await ctx.creerGroupe({
          dateEvenement: devis.dateEvenement, heure: devis.heure || '', typeGroupe: devis.typeGroupe,
          menuNumero: devis.menuNumero || null, nom: devis.clientNom,
          contact: [devis.clientContact, devis.clientTelephone || devis.clientEmail].filter(Boolean).join(', '),
          nbPax: Number(devis.nbPax), allergenesIds: [], allergiesNote: '', modifications: '',
          commentaires: `Devis ${devis.numero}`,
        }, champs);
        if (r.error) { notify(`Le groupe n’a pas été créé : ${r.error} Le devis n’est pas accepté.`, 'error'); return; }
        gid = r.data.id;
      } else if (choix === 'relier') {
        gid = groupeId || null;
        const groupe = gid ? ctx.groupes.find((g) => g.id === gid) || null : null;
        const { champs } = ecritureGroupeDepuisDevis(pourGroupe, { menuDe: ctx.menuDe, groupe });
        if (groupe && Object.keys(champs).length) {
          if (!ctx.canEditGroupes || !ctx.appliquerDevisAuGroupe) {
            notify("Votre rôle ne permet pas de modifier les groupes. Le devis n’a donc pas été accepté.", 'error');
            return;
          }
          const r = await ctx.appliquerDevisAuGroupe(gid, champs);
          if (r.error) { notify(`Le groupe n’a pas été modifié : ${r.error} Le devis n’est pas accepté.`, 'error'); return; }
        }
      }
      if (gid) {
        const r = await facturation.relierDevis(devis.id, gid);
        if (r.error) { notify(r.error, 'error'); return; }
      }
      if (!dejaAccepte) {
        const r = await facturation.accepterDevis(devis.id, p.change ? { contenu: p.contenu, lignes: p.lignes } : {});
        if (r.error) { notify(r.error, 'error'); return; }
        if (p.change && !memeTotal(r.data.total, p.total)) {
          notify(`Le total enregistré (CHF ${chf(r.data.total)}) diffère du calcul (CHF ${chf(p.total)}) : le devis est relu.`, 'error');
          facturation.reload();
        }
      }
      notify(choix === 'creer' ? 'Devis accepté, groupe ajouté au calendrier.' : (dejaAccepte ? 'Devis relié au groupe.' : 'Votre devis a été accepté.'), 'success');
      onAccepte?.();
      onFermer();
    } finally {
      verrou.current = false;
      setEnCours(false);
    }
  }

  const choixGroupe = [
    peutCreer ? {
      v: 'creer', label: 'Créer le groupe au calendrier',
      detail: (
        <>
          <span>{libelleGroupe(devis.typeGroupe, devis.menuNumero)}</span>, <span data-no-translate="">{dateFr(devis.dateEvenement)}</span>, <span data-no-translate="">{devis.nbPax}</span> <span>personnes.</span>{' '}
          <span>Envoyé en cuisine et dans Réservations.</span>
        </>
      ),
    } : null,
    proches.length ? { v: 'relier', label: 'Relier à un groupe déjà au calendrier' } : null,
    !dejaAccepte ? { v: 'sans', label: 'Accepter sans groupe pour l’instant', detail: 'Vous pourrez associer le groupe plus tard depuis le devis.' } : null,
  ];

  return (
    <div className="dv-acceptation" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {!dejaAccepte && plusieurs && (
        <div style={s.bloc}>
          <span style={s.sousTitre}>Variante retenue</span>
          <SegmentedTabs
            tabs={variantes.map((v) => ({ id: v.id, label: v.nom || 'Variante sans nom' }))}
            active={retenue} onChange={(id) => { setRetenue(id); setEtats({}); }} size="sm" titre="Variante retenue"
          />
        </div>
      )}

      {!dejaAccepte && options.length > 0 && (
        <div style={s.bloc} data-acceptation-options="">
          <span style={s.sousTitre}>Options</span>
          {proposees.length > 0 && (
            <div style={sf.encart('alerte')}>
              {proposees.length > 1
                ? <>Vous avez <span data-no-translate>{proposees.length}</span> options en attente. Cochez celles à garder. Les autres seront refusées.</>
                : <>Une option attend votre réponse. Sélectionnez-la ici si vous souhaitez la garder. Sinon, elle sera refusée.</>}
            </div>
          )}
          <div>
            {options.map((o) => (
              <div key={o.ligneId} style={s.option} data-option-acceptation={o.ligneId}>
                <span style={s.optionLib}>
                  <span style={s.optionNom}>{o.libelle || 'Option sans désignation'}</span>
                  {o.etat === 'proposee' && !etats[o.ligneId] && <span style={s.optionNote}>Encore proposée : refusée par défaut</span>}
                </span>
                <span style={s.montant} data-no-translate>{chf(o.montant)}</span>
                <SegmentedTabs
                  tabs={ETATS_FINAUX} active={etatDe(o)} size="sm" deroulant={false} titre={o.libelle || 'Option'}
                  onChange={(e) => setEtats((x) => ({ ...x, [o.ligneId]: e }))}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {!dejaAccepte && resultat && !resultat.erreurs.length && (
        <div style={s.total}>
          <span>Total accepté, TTC</span>
          <span style={s.chiffre} data-no-translate>{chf(resultat.total)}</span>
        </div>
      )}

      <div style={s.bloc}>
        <span style={s.sousTitre}>Groupe</span>
        {!peutCreer && ctx.canEditGroupes && (
          <div style={sf.encart('info')}>Pour créer le groupe, complétez le type, la date et le nombre de personnes du devis.</div>
        )}
        <Options nom="accepter" valeur={choix} onChange={setChoix} options={choixGroupe} />
        {choix === 'relier' && (
          <Champ label="Groupe">
            <select style={sf.champ} value={groupeId} onChange={(e) => setGroupeId(e.target.value)}>
              {proches.map((g) => (
                <option data-no-translate="" key={g.id} value={g.id}>{`${dateFr(g.dateEvenement)}, ${libelleDuGroupe(g)}, ${g.nom}, ${g.nbPax} couverts`}</option>
              ))}
            </select>
          </Champ>
        )}
      </div>

      <div style={s.pied}>
        <button type="button" style={st.secondaire} onClick={onFermer} disabled={enCours}>Annuler</button>
        <button type="button" style={st.primaire} onClick={valider} disabled={enCours || (choix === 'relier' && !groupeId)}>
          {dejaAccepte ? 'Relier le devis' : 'Valider l\'acceptation'}
        </button>
      </div>
    </div>
  );
}
