import React from 'react';
import { supabase } from '../../services/supabase.js';
import { notify } from '../../components/toast/index.js';
import { Btn, Compte, Precisions, Rangee } from '../../components/ui/index.jsx';
import { Fenetre, st as fs } from '../../components/ui/Fenetres.jsx';
import { useReglagesModule } from '../../hooks/useReglagesModule.js';
import { useVentesDemain } from './useVentesDemain.js';
import { zurichAjouterJours, zurichToday } from '../../utils/zurichTime.js';
import { listeDemain } from './serieDemain.js';

// ─────────────────────────────────────────────────────────────────────────────
// « Mise en place de demain » (plan 15, lot 4) : la liste J+1 de Ventes POS
// entre dans le module. On choisit le poste et, s'il y en a, un modèle de
// liste du poste (Réglages > Mise en place) ; l'app propose les lignes du
// modèle plus les plats vendus le même jour de semaine (moyenne des 14 derniers
// jours), ajustés par la prévision des couverts de demain. Les ventes viennent
// de la Caisse native dès qu'elle en porte (jours finis, J-14 à J-1), sinon de
// Ventes POS (useVentesDemain) ; la source est écrite dans base_calcul
// (source_ventes). Une lecture en échec le dit et laisse créer la liste du
// modèle. Chaque ligne garde la quantité proposée (quantite_suggeree) à côté
// de la retenue.
// Écriture : mêmes droits que les listes (consultant, resp_cuisine, cuisinier).
// ─────────────────────────────────────────────────────────────────────────────

export default function PreparerDemain({ etablissement, user, onClose, onCreee }) {
  const etabId = etablissement?.id || null;
  const demain = zurichAjouterJours(zurichToday(), 1);
  const { reglages } = useReglagesModule(etabId, 'mep');
  const postes = reglages?.postes || [];
  const ventes = useVentesDemain(etablissement);
  const [modeles, setModeles] = React.useState([]);
  const [prevision, setPrevision] = React.useState({ prevus: null, reference: null });
  const [poste, setPoste] = React.useState('');
  const [modeleId, setModeleId] = React.useState('');
  const [enCours, setEnCours] = React.useState(false);

  React.useEffect(() => {
    if (!etabId) return undefined;
    let vivant = true;
    (async () => {
      const [m, p] = await Promise.all([
        supabase.from('mep_modeles').select('*').eq('etablissement_id', etabId).order('ordre'),
        supabase.from('previsions_jour').select('date_service, couverts_midi, couverts_soir, couverts_brunch')
          .eq('etablissement_id', etabId).in('date_service', [demain, zurichAjouterJours(demain, -7), zurichAjouterJours(demain, -14)]),
      ]);
      if (!vivant) return;
      if (m.error) console.error('[mep] modèles', m.error); else setModeles((m.data || []).filter((x) => x.actif !== false));
      if (p.error) { console.error('[mep] prévision', p.error); return; }
      const total = (r) => (Number(r.couverts_midi) || 0) + (Number(r.couverts_soir) || 0) + (Number(r.couverts_brunch) || 0);
      const lignes = p.data || [];
      const dem = lignes.find((r) => r.date_service === demain);
      const passes = lignes.filter((r) => r.date_service !== demain).map(total).filter((n) => n > 0);
      setPrevision({
        prevus: dem ? total(dem) : null,
        reference: passes.length ? Math.round(passes.reduce((a, b) => a + b, 0) / passes.length) : null,
      });
    })();
    return () => { vivant = false; };
  }, [etabId, demain]);

  const modelesDuPoste = modeles.filter((m) => !poste || !m.poste || m.poste === poste);
  const modele = modelesDuPoste.find((m) => m.id === modeleId) || null;
  const [y, mo, d] = demain.split('-').map(Number);
  const jourSemaine = new Date(Date.UTC(y, mo - 1, d)).getUTCDay() || 7;
  const proposition = listeDemain({ modele, ventes: ventes.items, prevision, jourSemaine });

  const creer = async () => {
    if (enCours || proposition.lignes.length === 0) return;
    setEnCours(true);
    try {
      const nom = poste ? `Mise en place de demain, ${poste}` : 'Mise en place de demain';
      const { data: liste, error } = await supabase.from('mep_listes').insert({
        etablissement_id: etabId, nom, date_service: demain, created_by: user?.id || null,
        poste: poste || null, modele_id: modele?.id || null, origine: 'prevision',
        base_calcul: { jours_ventes: 14, jour_semaine: proposition.jourSemaine, couverts_prevus: prevision.prevus, couverts_reference: prevision.reference, source_ventes: ventes.source || null },
      }).select().single();
      if (error) throw error;
      const items = proposition.lignes.map((l, i) => ({
        liste_id: liste.id, recette_id: l.recetteId || null, label: l.label, quantite: l.quantite, unite: l.unite || null,
        congelable: l.congelable ?? null, ordre: i, quantite_suggeree: l.quantite, origine: l.origine,
      }));
      const r = await supabase.from('mep_items').insert(items);
      if (r.error) throw r.error;
      notify('La liste de demain est prête.', 'success');
      onCreee?.(liste.id);
    } catch (err) {
      console.error('[mep] liste de demain', err);
      notify(String(err?.code) === '42501' ? 'Votre rôle ne permet pas de créer une liste.' : "Nous n’avons pas pu créer la liste. Réessayez dans un instant.", 'error');
    } finally {
      setEnCours(false);
    }
  };

  return (
    <Fenetre
      id="mep-demain"
      titre="Mise en place de demain"
      onClose={onClose}
      largeur={560}
      pied={(
        <>
          <Btn onClick={onClose}>Annuler</Btn>
          <Btn variant="primary" disabled={enCours || proposition.lignes.length === 0} onClick={creer}>Créer la liste</Btn>
        </>
      )}
    >
      {(postes.length > 0 || modelesDuPoste.length > 0) && (
        <div style={st.choix}>
          {postes.length > 0 && (
            <label>
              <span style={fs.label}>Poste</span>
              <select style={fs.champ} value={poste} onChange={(e) => { setPoste(e.target.value); setModeleId(''); }}>
                <option value="">Tous les postes</option>
                {postes.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </label>
          )}
          {modelesDuPoste.length > 0 && (
            <label>
              <span style={fs.label}>Modèle de liste</span>
              <select style={fs.champ} value={modeleId} onChange={(e) => setModeleId(e.target.value)}>
                <option value="">Sans modèle</option>
                {modelesDuPoste.map((m) => <option key={m.id} value={m.id}>{m.nom}</option>)}
              </select>
            </label>
          )}
        </div>
      )}
      {ventes.error && !ventes.loading && (
        <div className="bandeau-alerte">
          <span>Nous n’avons pas pu récupérer les ventes. Seules les lignes du modèle sont proposées.</span>
          <Btn onClick={ventes.reload}>Réessayer</Btn>
        </div>
      )}
      {proposition.lignes.length === 0 ? (
        <p className="phrase">{ventes.loading ? 'Nous récupérons vos ventes…' : 'Nous n’avons pas de suggestion pour demain. Vous pouvez partir d’un modèle ou créer votre liste à la main.'}</p>
      ) : (
        <section className="fenetre-bandes" style={{ paddingTop: 18 }}>
          <h3 className="groupe-titre" style={{ paddingBottom: 10 }}><Compte titre="Quantités proposées" n={proposition.lignes.length} /></h3>
          <div className="bandes">
            {proposition.lignes.map((l) => (
              <Rangee key={l.cle} brut titre={l.label} droite={<span data-no-translate="">{l.quantite ?? ''}{l.unite ? ` ${l.unite}` : ''}</span>} />
            ))}
          </div>
        </section>
      )}
      {!ventes.error && !ventes.loading && (
        <div data-mep-source={ventes.source || 'aucune'}>
          <Precisions titre="Calcul des quantités">
            {ventes.source === 'caisse' ? (
              <p>
                <span>Des ventes de la Caisse, sur les 14 derniers jours.</span>{' '}
                {ventes.joursComparables >= 2
                  ? <><span>Jours comparables trouvés :</span> <span data-no-translate="">{ventes.joursComparables}</span>.</>
                  : <span>Moyenne calculée sur tous les jours vendus.</span>}
              </p>
            ) : ventes.source === 'pos' ? (
              <p>
                <span>De la caisse Lightspeed, sur les 14 derniers jours.</span>
                {ventes.nonRelies > 0 && <>{' '}<span>Articles de la caisse sans fiche reliée :</span> <span data-no-translate="">{ventes.nonRelies}</span>.</>}
              </p>
            ) : <p>Nous n’avons pas de ventes à comparer. Pour le moment, vous voyez uniquement les lignes du modèle.</p>}
            {proposition.facteur !== 1 && (
              <p><span>Elles suivent la prévision :</span> <span data-no-translate="">{prevision.prevus}</span> <span>couverts attendus, contre</span> <span data-no-translate="">{prevision.reference}</span> <span>d’habitude.</span></p>
            )}
            {ventes.source === 'caisse' && ventes.sansFiche.length > 0 && (
              <p>
                <span>Vendus sans fiche reliée, donc absents de la liste :</span>{' '}
                <span data-no-translate="">{ventes.sansFiche.map((a) => `${a.nom} (${a.qty})`).join(', ')}</span>.
              </p>
            )}
          </Precisions>
        </div>
      )}
    </Fenetre>
  );
}

const st = {
  choix: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 200px), 1fr))', gap: 14 },
};
