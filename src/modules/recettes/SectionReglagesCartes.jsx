import React from 'react';
import { Btn, Rangee } from '../../components/ui/index.jsx';
import { notify } from '../../components/toast/index.js';
import { useCartes } from '../../hooks/useCartes.js';
import { Ligne, ui } from '../compte/sections/reglagesUi.jsx';
import { EtatModule, st as stm } from '../compte/sections/reglagesModulesUi.jsx';
import ListeTriable from '../caisse/ListeTriable.jsx';
import { LigneInterrupteur } from '../roles/Interrupteur.jsx';
import { useCarteAccueil } from './carteAccueil.js';

// ─────────────────────────────────────────────────────────────────────────────
// Section « Cartes & Recettes » de la page des réglages (plan 15, lot 2) :
//   - ordre des cartes (cartes.ordre), au glisser ;
//   - carte d'accueil : la carte qui s'ouvre à l'arrivée dans le module,
//     préférence de la personne (user_settings, carteAccueil.js) ;
//   - cartes cachées (cartes.masquee) : le consultant seul, comme avant ;
//   - archives : restaurer une carte archivée.
// Le module garde ce qui touche une carte en particulier (créer, modifier,
// archiver, cacher depuis sa fenêtre). Garde : le droit « Modifier » des
// Cartes & Recettes, celle du menu « Gérer » du module.
// ─────────────────────────────────────────────────────────────────────────────

const nomCarte = (c) => String(c?.nom ?? '').trim() || '?';

export default function SectionReglagesCartes({ user, etablissement }) {
  const etabId = etablissement?.id || null;
  const consultant = user?.role === 'consultant';
  const { cartes, archivedCartes, status, archiveCarte, masquerCarte, reorderCartes } = useCartes(etabId, { role: user?.role });
  const { carteId: accueilId, choisir } = useCarteAccueil(etabId);
  const [enCours, setEnCours] = React.useState(false);
  // Un ordre refusé : la liste repart de ce qui est enregistré.
  const [reprises, setReprises] = React.useState(0);
  if (!etabId) return null;
  if (status === 'loading') return <EtatModule status="loading" />;
  if (status === 'error') return <EtatModule status="error" />;

  const ordonner = async (ids) => {
    setEnCours(true);
    const ok = await reorderCartes(ids);
    setEnCours(false);
    if (ok === false) setReprises((n) => n + 1);
  };
  const choisirAccueil = async (id) => {
    try {
      await choisir(id);
      notify(id ? "Votre carte d’accueil a été enregistrée." : "Votre carte d’accueil a été retirée.", 'success');
    } catch (e) {
      console.error('[carte d\'accueil]', e);
      notify("Nous n’avons pas pu enregistrer la carte d’accueil.", 'error');
    }
  };
  const agir = async (fn) => {
    if (enCours) return;
    setEnCours(true);
    await fn();
    setEnCours(false);
  };

  return (
    <div style={ui.liste} data-section-reglages="cartes">
      <Ligne colonne titre="Ordre des cartes" aide="Ordre commun à toute l’équipe.">
        {cartes.length === 0 && <p style={stm.vide}>Vous n’avez pas encore de carte. Vous pouvez en créer une dans Gérer.</p>}
        <ListeTriable
          key={reprises}
          items={cartes}
          cle={(c) => c.id}
          desactive={enCours || cartes.length < 2}
          onOrdonner={ordonner}
          rendu={(c) => <Rangee titre={nomCarte(c)} droite={c.masquee === true ? <span style={{ color: 'var(--text2)' }}>cachée</span> : null} data-carte-ordre="" />}
        />
      </Ligne>
      <Ligne titre="Carte d’accueil" aide="Carte affichée en premier. Réglage personnel.">
        <select
          value={cartes.some((c) => c.id === accueilId) ? accueilId : ''}
          aria-label="Carte d’accueil"
          onChange={(e) => choisirAccueil(e.target.value || null)}
          style={{ ...stm.champ, flex: '0 1 280px', width: 280 }}
        >
          <option value="">Première carte</option>
          {cartes.map((c) => <option key={c.id} value={c.id}>{nomCarte(c)}</option>)}
        </select>
      </Ligne>
      {consultant && cartes.length > 0 && (
        <Ligne colonne titre="Cartes cachées" aide="Vous seul voyez une carte cachée. Rien n’est supprimé.">
          {cartes.map((c) => (
            <LigneInterrupteur key={c.id} checked={c.masquee === true} disabled={enCours} onChange={() => agir(() => masquerCarte(c.id, c.masquee !== true))} label="Cacher cette carte">
              {nomCarte(c)}
            </LigneInterrupteur>
          ))}
        </Ligne>
      )}
      <Ligne colonne titre="Cartes archivées" aide="Retirées de la liste. Leurs plats et leurs fiches sont gardés.">
        {archivedCartes.length === 0 && <p style={stm.vide}>Vous n’avez aucune carte archivée.</p>}
        <div>
          {archivedCartes.map((c) => (
            <Rangee key={c.id} titre={nomCarte(c)} data-carte-archive="" geste={<Btn disabled={enCours} onClick={() => agir(() => archiveCarte(c.id, false))}>Restaurer</Btn>} />
          ))}
        </div>
      </Ligne>
    </div>
  );
}
