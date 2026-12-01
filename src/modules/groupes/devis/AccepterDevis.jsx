import { useMemo, useState } from 'react';
import { Fenetre, Options, st } from '../../../components/ui/Fenetres.jsx';
import { notify } from '../../../components/toast/index.js';
import { libelleGroupe } from '../typesGroupe.js';
import { dateFr } from '../facturation/calculs.js';
import { Champ, sf } from '../facturation/ui.jsx';

// Fenêtre « Accepté » d'un devis, reprise telle quelle de l'ancien éditeur
// (lot 2 : l'éditeur devient un écran plein, ce geste ne change pas). Elle
// crée le groupe au calendrier, le relie à un groupe existant, ou accepte le
// devis seul pour l'instant.
export default function AccepterDevis({ devis, ctx, dejaAccepte, onClose }) {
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

  async function valider() {
    setEnCours(true);
    try {
      let gid = null;
      if (choix === 'creer') {
        const r = await ctx.creerGroupe({
          dateEvenement: devis.dateEvenement, heure: devis.heure || '', typeGroupe: devis.typeGroupe,
          menuNumero: devis.menuNumero || null, nom: devis.clientNom,
          contact: [devis.clientContact, devis.clientTelephone || devis.clientEmail].filter(Boolean).join(', '),
          nbPax: Number(devis.nbPax), allergenesIds: [], allergiesNote: '', modifications: '',
          commentaires: `Devis ${devis.numero}`,
        });
        if (r.error) { notify(r.error, 'error'); return; }
        gid = r.data.id;
      } else if (choix === 'relier') {
        gid = groupeId || null;
      }
      if (gid) {
        const r = await facturation.relierDevis(devis.id, gid);
        if (r.error) { notify(r.error, 'error'); return; }
      }
      if (!dejaAccepte) {
        const r = await facturation.changerStatutDevis(devis.id, 'accepte');
        if (r.error) { notify(r.error, 'error'); return; }
      }
      notify(choix === 'creer' ? 'Devis accepté, groupe ajouté au calendrier.' : 'Devis accepté.', 'success');
      onClose();
    } finally { setEnCours(false); }
  }

  const options = [
    peutCreer ? {
      v: 'creer', label: 'Créer le groupe au calendrier',
      detail: `${libelleGroupe(devis.typeGroupe, devis.menuNumero)}, ${dateFr(devis.dateEvenement)}, ${devis.nbPax} personnes. Il arrive en cuisine (à lire) et dans Réservations.`,
    } : null,
    proches.length ? { v: 'relier', label: 'Relier à un groupe déjà au calendrier' } : null,
    !dejaAccepte ? { v: 'sans', label: 'Accepter sans groupe pour l\'instant', detail: 'Le groupe se relie plus tard, depuis le devis.' } : null,
  ];

  return (
    <Fenetre
      id="groupes-devis-accepter" titre={dejaAccepte ? 'Relier le devis à un groupe' : 'Devis accepté'}
      sousTitre={devis.clientNom} onClose={onClose}
      pied={<button type="button" style={st.primaire} onClick={valider} disabled={enCours || (choix === 'relier' && !groupeId)}>Valider</button>}
    >
      {!peutCreer && ctx.canEditGroupes && (
        <div style={sf.encart('info')}>Pour créer le groupe, le devis doit porter le type, la date et le nombre de personnes.</div>
      )}
      <Options nom="accepter" valeur={choix} onChange={setChoix} options={options} />
      {choix === 'relier' && (
        <Champ label="Groupe">
          <select data-no-translate style={sf.champ} value={groupeId} onChange={(e) => setGroupeId(e.target.value)}>
            {proches.map((g) => (
              <option key={g.id} value={g.id}>{`${dateFr(g.dateEvenement)}, ${libelleGroupe(g.typeGroupe, g.menuNumero)}, ${g.nom}, ${g.nbPax} pax`}</option>
            ))}
          </select>
        </Champ>
      )}
    </Fenetre>
  );
}
