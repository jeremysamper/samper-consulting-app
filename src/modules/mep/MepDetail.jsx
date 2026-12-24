import React from 'react';
import { Plus } from 'lucide-react';
import { dbService } from '../../services/dbService.js';
import { notifyLegacy } from '../../legacy/legacyApi.js';
import { pdfUtils } from '../../services/pdf.js';
import { Anneau, Btn, Etat, GroupeListe } from '../../components/ui/index.jsx';
import { formatDateService, formatFaitAt } from './MiseEnPlace.styles.js';
import { messageErreur } from '../../utils/messageErreur.js';
import { BoutonActions, st } from '../../components/ui/Fenetres.jsx';
import EcranTache from '../../components/parcours/EcranTache.jsx';
import { avancementMep } from './serieMep.js';
import { supabase } from '../../services/supabase.js';
import { FenetreDeclaration } from '../pertes/DeclarationRapide.jsx';
import './mep.css';

const N = ({ children }) => <span data-no-translate="">{children}</span>;

// Une liste : ce qui se fait au plus près du service, puis ce qui se produit en
// avance. Toucher une ligne la coche, en temps réel pour toute la brigade.
const MepDetail = ({ listeId, listeMeta, user, etablissement, canEdit, onBack, onAjouter, onModifier, onNommer, onDelete }) => {
  const legacySB = dbService.getBridge();
  const [items, setItems] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [busyId, setBusyId] = React.useState(null);
  // Une liste s'ouvre sur son début, même en sortant d'une longue carte.
  const racine = React.useRef(null);
  React.useLayoutEffect(() => { racine.current?.closest('main')?.scrollTo(0, 0); }, [listeId]);
  // Lignes déjà déclarées jetées (pertes.mep_item_id), et la ligne en cours.
  const [jetes, setJetes] = React.useState(() => new Set());
  const [aJeter, setAJeter] = React.useState(null);

  const reload = React.useCallback(async () => {
    if (!legacySB || !listeId) { setLoading(false); return; }
    try {
      const rows = await legacySB.db.listMepItems(listeId);
      setItems(rows || []);
      const ids = (rows || []).map((r) => r.id);
      if (ids.length) {
        const { data, error } = await supabase.from('pertes').select('mep_item_id').in('mep_item_id', ids);
        if (error) console.error('[MEP pertes reliées]', error);
        else setJetes(new Set((data || []).map((p) => p.mep_item_id)));
      }
    } catch (err) {
      console.error('[MEP listMepItems]', err);
    } finally {
      setLoading(false);
    }
  }, [legacySB, listeId]);

  React.useEffect(() => {
    let mounted = true;
    setLoading(true);
    reload();
    let unsub = null;
    if (legacySB) {
      unsub = legacySB.realtime.subscribeReload(['mep_items', 'pertes'], () => { if (mounted) reload(); });
    }
    return () => { mounted = false; unsub && unsub(); };
  }, [reload, legacySB]);

  // Tri : congelable === true -> grosse production ; false OU null -> urgent.
  const urgent = items.filter(i => i.congelable !== true);
  const grosse = items.filter(i => i.congelable === true);

  const toggleFait = async (item) => {
    if (!canEdit) return;
    setBusyId(item.id);
    // Optimiste : on reflete tout de suite, on recale si erreur.
    setItems(prev => prev.map(i => i.id === item.id ? { ...i, fait: !i.fait } : i));
    try {
      await legacySB.db.setMepItemFait(item.id, !item.fait, user?.id || null);
    } catch (err) {
      setItems(prev => prev.map(i => i.id === item.id ? { ...i, fait: item.fait } : i));
      notifyLegacy(messageErreur(err, 'mise en place', 'Nous n’avons pas pu terminer la mise à jour.'), 'error');
    }
    setBusyId(null);
  };


  const exportPdf = () => {
    const toPdfItem = (i) => ({
      label: i.label || '',
      qtyText: i.quantite != null && i.quantite !== '' ? `${i.quantite}${i.unite ? ' ' + i.unite : ''}` : '',
      aQualifier: i.congelable == null,
      fait: i.fait === true,
    });
    const payload = {
      titre: listeMeta?.nom || 'Mise en place',
      sousTitre: formatDateService(listeMeta?.dateService),
      sections: [
        { titre: 'Urgent, non congelable', hint: 'À faire la veille ou le jour même.', items: urgent.map(toPdfItem) },
        { titre: 'Grosse production, congelable', hint: 'À faire en avance, les jours calmes.', items: grosse.map(toPdfItem) },
      ],
    };
    pdfUtils.exportMepPdf(payload, { etablissement, filename: `Mise_en_place_${(listeMeta?.nom || 'liste').replace(/[^a-z0-9]+/gi, '_')}.pdf` });
  };

  const renderSection = (titre, consigne, list) => {
    // Avancement de la section : calcul partagé avec les Statistiques (D3).
    const { preparations: total, faites } = avancementMep(list);
    return (
      <GroupeListe
        titre={<>{titre}<span className="mep-consigne">{consigne}</span></>}
        outils={<span className="mep-compte"><N>{faites} / {total}</N><Anneau part={total > 0 ? faites / total : 0} taille={36} /></span>}
      >
        {list.map(i => (
          <div key={i.id} className="mep-ligne" data-fait={i.fait ? '' : undefined}>
            <label className="mep-case">
              <input type="checkbox" checked={i.fait} disabled={!canEdit || busyId === i.id} onChange={() => toggleFait(i)} />
              <span className="rangee-corps">
                <span className="mep-nom" id={`mep-nom-${i.id}`}>{i.label}</span>
                {i.fait && i.faitAt && <span className="rangee-detail"><span>fait le</span> <N>{formatFaitAt(i.faitAt)}</N></span>}
                {i.congelable == null && <Etat ton="warning">congelable ou non, à préciser</Etat>}
              </span>
              {i.quantite != null && i.quantite !== '' && <strong className="mep-quantite" data-no-translate="">{i.quantite}{i.unite ? ` ${i.unite}` : ''}</strong>}
            </label>
            {/* Jeter : une perte reliée à la ligne, en deux touches (plan 15, lot 4).
                Retirer une préparation passe par « Modifier » la liste. */}
            {jetes.has(i.id)
              ? <Etat>jeté</Etat>
              : <Btn id={`mep-jeter-${i.id}`} aria-labelledby={`mep-jeter-${i.id} mep-nom-${i.id}`} style={{ color: 'var(--text2)' }} onClick={() => setAJeter(i)}>Jeter</Btn>}
          </div>
        ))}
      </GroupeListe>
    );
  };

  // Écran de tâche : Retour, le nom et la date de la liste, puis le PDF, « Gérer »
  // (modifier, nom et date, supprimer) et l'ajout de préparations.
  const ajouter = canEdit && (
    <Btn variant="primary" onClick={onAjouter}><Plus size={18} strokeWidth={1.75} aria-hidden="true" /><span>Ajouter des préparations</span></Btn>
  );
  const fenetreJete = aJeter && (
    <FenetreDeclaration
      etablissement={etablissement}
      user={user}
      depart={{
        produit: aJeter.label || 'Préparation', quantite: aJeter.quantite ?? '', unite: aJeter.unite || '', valeurUnit: 0,
        recetteId: aJeter.recetteId || null, mepItemId: aJeter.id, source: 'mep', commentaire: 'Depuis la mise en place',
      }}
      onClose={() => setAJeter(null)}
      onDeclaree={reload}
    />
  );

  return (
    <div className="mep-page" ref={racine}>
      {fenetreJete}
      <EcranTache
        titre={listeMeta?.nom || 'Liste'}
        etat={formatDateService(listeMeta?.dateService)}
        onRetour={onBack}
        actions={(
          <>
            {items.length > 0 && <Btn onClick={exportPdf}>Télécharger le PDF</Btn>}
            {canEdit && (
              <BoutonActions
                id="mep-gerer"
                label="Gérer"
                style={st.secondaire}
                titre="Gérer la liste"
                sections={[{ items: [
                  { titre: 'Modifier', detail: 'Les préparations et leurs quantités.', onClick: onModifier },
                  { titre: 'Nom et date', detail: 'Le nom de la liste et son jour de service.', onClick: onNommer },
                  { titre: 'Supprimer', detail: 'La liste et ses cases cochées, sans retour possible.', onClick: onDelete, danger: true },
                ] }]}
              />
            )}
            {items.length > 0 && ajouter}
          </>
        )}
      >
        {loading ? <p className="phrase">Nous chargeons les préparations…</p>
          : items.length === 0 ? (
            <div className="pile-tete">
              <p className="phrase">Cette liste est vide.</p>
              {ajouter}
            </div>
          ) : (
            <div className="mep-deux" data-deux={urgent.length > 0 && grosse.length > 0 ? '' : undefined}>
              {urgent.length > 0 && renderSection('Urgent, non congelable', 'À faire la veille ou le jour même.', urgent)}
              {grosse.length > 0 && renderSection('Grosse production, congelable', 'À faire en avance, les jours calmes.', grosse)}
            </div>
          )}
      </EcranTache>
    </div>
  );
};

export default MepDetail;
