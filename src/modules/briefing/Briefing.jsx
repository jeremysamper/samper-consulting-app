import React from 'react';
import { Printer, Volume2 } from 'lucide-react';
import { Btn } from '../../components/ui/index.jsx';
import GestesTete from '../../components/ui/GestesTete.jsx';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { isModuleActiveForEtab } from '../moduleConfig.js';
import { inscrireGeste } from '../../services/tempsGagne.js';
import { zurichNowMinutes, zurichToday } from '../../utils/zurichTime.js';
import { SERVICES_BRIEFING, serviceParDefaut } from './briefingLogique.js';
import { preparerBriefing } from './donneesBriefing.js';

// ─────────────────────────────────────────────────────────────────────────────
// Page « Briefing du service » (lot C3), hors menu, ouverte depuis le widget
// du tableau de bord. Toute l'équipe : chacun ne lit que ce que ses droits
// lisent déjà. « Écouter » lit le briefing à voix haute par la synthèse
// vocale du navigateur (aucun prestataire). Un briefing préparé compte au
// temps gagné une fois par personne, par jour et par service.
// ─────────────────────────────────────────────────────────────────────────────

const cleCompte = (etabId, jour, service, userId) => `sc_briefing_compte_${etabId}_${jour}_${service}_${userId || ''}`;

export default function Briefing({ user, etablissement }) {
  const etabId = etablissement?.id || null;
  const jour = zurichToday();
  const [service, setService] = React.useState(() => serviceParDefaut(zurichNowMinutes()));
  const [etat, setEtat] = React.useState({ statut: 'chargement' });
  const [enLecture, setEnLecture] = React.useState(false);
  const voix = typeof window !== 'undefined' && 'speechSynthesis' in window;

  React.useEffect(() => {
    if (!etabId) return undefined;
    let vivant = true;
    setEtat({ statut: 'chargement' });
    preparerBriefing({
      etabId, jour, service,
      avecReservations: isModuleActiveForEtab(etablissement, 'previsions'),
      avecPlanning: isModuleActiveForEtab(etablissement, 'planning'),
      avecHaccp: isModuleActiveForEtab(etablissement, 'haccp'),
      avecPassations: isModuleActiveForEtab(etablissement, 'passations'),
    }).then((b) => {
      if (!vivant) return;
      setEtat({ statut: 'pret', ...b });
      try {
        const cle = cleCompte(etabId, jour, service, user?.id);
        if (!localStorage.getItem(cle)) { localStorage.setItem(cle, '1'); inscrireGeste(etabId, 'briefing_prepare'); }
      } catch { /* stockage indisponible : le gain n'est pas compté */ }
    }).catch(() => { if (vivant) setEtat({ statut: 'erreur' }); });
    return () => { vivant = false; };
  }, [etabId, jour, service, etablissement, user?.id]);

  React.useEffect(() => () => { if (voix) window.speechSynthesis.cancel(); }, [voix]);

  const ecouter = () => {
    if (!voix || etat.statut !== 'pret') return;
    if (enLecture) { window.speechSynthesis.cancel(); setEnLecture(false); return; }
    const u = new window.SpeechSynthesisUtterance(etat.texte);
    u.lang = 'fr-CH';
    u.onend = () => setEnLecture(false);
    u.onerror = () => setEnLecture(false);
    setEnLecture(true);
    window.speechSynthesis.speak(u);
  };

  return (
    <div style={s.page} data-briefing="">
      {/* La barre du haut porte déjà ce titre : il ne sert que sur le papier. */}
      <h2 className="papier-seul" style={s.titre}>Briefing du service</h2>
      <div style={s.tete} className="no-print">
        <SegmentedTabs tabs={SERVICES_BRIEFING} active={service} onChange={setService} />
        <div style={s.actions}>
          <GestesTete id="briefing-gestes" titre="Briefing du service" gestes={[{ titre: 'Imprimer', Icone: Printer, picto: true, onClick: () => window.print(), disabled: etat.statut !== 'pret' }]} />
          {voix && <Btn variant="primary" onClick={ecouter} disabled={etat.statut !== 'pret'}><Volume2 size={18} strokeWidth={1.75} aria-hidden="true" /><span>{enLecture ? 'Arrêter' : 'Écouter'}</span></Btn>}
        </div>
      </div>

      {etat.statut === 'chargement' && <p style={s.info} aria-live="polite">Nous préparons le briefing…</p>}
      {etat.statut === 'erreur' && <p style={s.info} role="alert">Votre briefing n’est pas disponible pour le moment. Réessayez plus tard.</p>}
      {etat.statut === 'pret' && (
        <div className="bandeaux">
          {etat.sections.map((sec) => (
            <section key={sec.id} className="bandeau">
              <h3 style={s.carteTitre}>{sec.titre}</h3>
              {sec.morceaux.map((ligne, i) => (
                <p key={i} style={s.ligne}>{ligne.map((m, k) => <span key={k} data-no-translate={m.fige ? '' : undefined}>{m.texte}</span>)}</p>
              ))}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

const s = {
  page: { display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 },
  tete: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' },
  titre: { margin: 0, fontFamily: 'var(--font)', fontWeight: 'var(--g2)', fontSize: 'var(--t6)', lineHeight: 1.2, color: 'var(--text)' },
  actions: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginLeft: 'auto' },
  info: { margin: 0, fontSize: 'var(--t2)', color: 'var(--text2)' },
  carteTitre: { margin: 0, fontFamily: 'var(--font)', fontWeight: 'var(--g3)', fontSize: 'var(--t3)', color: 'var(--text)' },
  ligne: { margin: '8px 0 0', maxWidth: '72ch', fontSize: 'var(--t3)', lineHeight: 1.5, color: 'var(--text)' },
};
