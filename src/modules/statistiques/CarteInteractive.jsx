import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, QrCode, ScanEye } from 'lucide-react';
import { Barres, Btn, CarteRepere, Panneau, ligneStyle } from '../../components/ui/index.jsx';
import SegmentedTabs from '../../components/ui/SegmentedTabs.jsx';
import { zurichToday } from '../../utils/zurichTime.js';
import { NOMS_LANGUES } from '../../carte/langues.js';
import { PERIODES_CARTE, PHRASE_INDICATIVE, bornesCarte, pourCent, resumeCarte } from './carteInteractive.js';
import { lireConsultations, lireNomsCarte } from './carteInteractiveLecture.js';

// ─────────────────────────────────────────────────────────────────────────────
// Statistiques, vue « Carte interactive » (lot 4) : ce que les clients
// regardent sur la carte en ligne. Les ouvertures de la carte (part venue du
// QR d'une table), les fiches de plats ouvertes, les plats les plus regardés
// et, quand la maison en a plusieurs, chaque carte et chaque langue. Mêmes
// droits que le module : qui ouvre les Statistiques voit cette vue.
// ─────────────────────────────────────────────────────────────────────────────

const PLATS_MAX = 10;

const sc = {
  page: { display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 },
  reperes: (colonnes) => ({ display: 'grid', gridTemplateColumns: `repeat(${colonnes}, minmax(0, 1fr))`, gap: 16, minWidth: 0 }),
  carte: { padding: '20px 22px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 },
  titre: { fontSize: 'var(--t3)', fontWeight: 'var(--g3)', color: 'var(--text)', margin: 0 },
  texte: { fontSize: 'var(--t2)', color: 'var(--text2)', lineHeight: 1.5, margin: 0 },
  note: { fontSize: 'var(--t1)', color: 'var(--text3)', lineHeight: 1.5, margin: 0 },
  nom: { flex: '1 1 auto', minWidth: 0, fontSize: 'var(--t2)', overflowWrap: 'anywhere' },
  detail: { fontSize: 'var(--t1)', color: 'var(--text3)' },
  chiffre: { fontFamily: 'var(--font-num)', fontWeight: 'var(--g-chiffre)', fontSize: 'var(--t2)', color: 'var(--text)', fontVariantNumeric: 'tabular-nums', flexShrink: 0 },
};

export default function CarteInteractive({ etablissement, etroit = false }) {
  const etabId = etablissement?.id || null;
  const [periode, setPeriode] = useState('30');
  const [etat, setEtat] = useState({ statut: 'lecture' });
  const aujourdhui = zurichToday();
  const bornes = useMemo(() => bornesCarte(periode, aujourdhui), [periode, aujourdhui]);

  const lire = useCallback(async () => {
    if (!etabId) return;
    setEtat({ statut: 'lecture' });
    const r = await lireConsultations(etabId, bornes.debut, bornes.fin);
    if (r.erreur) { setEtat({ statut: 'erreur' }); return; }
    const resume = resumeCarte(r.lignes, bornes);
    const noms = await lireNomsCarte(etabId, resume.cartes.map((c) => c.carteGraphiqueId), resume.plats.slice(0, PLATS_MAX).map((p) => p.platId));
    setEtat({ statut: 'pret', resume, noms });
  }, [etabId, bornes]);
  useEffect(() => { lire(); }, [lire]);

  const choixPeriode = (
    <SegmentedTabs tabs={PERIODES_CARTE.map((p) => ({ id: p.id, label: p.label }))} active={periode} onChange={setPeriode} />
  );

  if (etat.statut === 'lecture') {
    return <div style={sc.page} data-stat-carte="lecture">{choixPeriode}<p style={sc.texte}>Lecture en cours</p></div>;
  }
  if (etat.statut === 'erreur') {
    return (
      <div style={sc.page} data-stat-carte="erreur">
        {choixPeriode}
        <Panneau style={sc.carte}>
          <p style={sc.texte}>Les consultations de la carte n'ont pas pu être lues. Vérifiez la connexion puis réessayez.</p>
          <div><Btn onClick={lire}>Réessayer</Btn></div>
        </Panneau>
      </div>
    );
  }

  const { resume, noms } = etat;
  if (!resume.ouvertures && !resume.fiches) {
    return (
      <div style={sc.page} data-stat-carte="vide">
        {choixPeriode}
        <Panneau style={sc.carte}>
          <p style={sc.texte}>Aucune consultation de la carte en ligne sur cette période.</p>
          <p style={sc.note}>{PHRASE_INDICATIVE}</p>
        </Panneau>
      </div>
    );
  }

  const valeurs = resume.tranches.map((t) => t.ouvertures);
  const max = Math.max(...valeurs);
  const plats = resume.plats.slice(0, PLATS_MAX);
  const nomCarte = (id) => {
    const c = noms.cartes.get(id);
    if (!c) return { nom: 'Carte supprimée', langue: '' };
    return { nom: c.nom, langue: NOMS_LANGUES[c.langue || 'fr'] };
  };

  return (
    <div style={sc.page} data-stat-carte="pret">
      {choixPeriode}
      <div style={sc.reperes(etroit ? 2 : 3)}>
        <CarteRepere
          Icone={ScanEye}
          valeur={resume.ouvertures}
          libelle="Ouvertures de la carte"
          detail={etroit && resume.partTable != null ? <>Depuis une table : <span data-no-translate="">{pourCent(resume.partTable)}</span></> : null}
        />
        <CarteRepere Icone={BookOpen} valeur={resume.fiches} libelle="Fiches de plats ouvertes" />
        {!etroit && (
          <CarteRepere Icone={QrCode} valeur={pourCent(resume.partTable) || '0 %'} libelle="Depuis le QR d'une table" />
        )}
      </div>

      <Panneau style={sc.carte}>
        <h3 style={sc.titre}>Ouvertures de la carte</h3>
        <Barres valeurs={valeurs} libelles={resume.tranches.map((t) => t.libelle)} fort={max > 0 ? valeurs.indexOf(max) : -1} encre="var(--text2)" encreForte="var(--accent)" />
        <p style={sc.texte}>
          Ouvertures sur la période : <span data-no-translate="">{resume.ouvertures}</span>
        </p>
      </Panneau>

      <Panneau style={sc.carte}>
        <h3 style={sc.titre}>Plats les plus regardés</h3>
        {plats.length === 0 ? <p style={sc.texte}>Aucune fiche de plat ouverte sur la période.</p> : (
          <div>
            {plats.map((p, i) => (
              <div key={p.platId} style={ligneStyle({ serree: true, derniere: i === plats.length - 1 })}>
                <span style={sc.nom} data-no-translate="">{noms.plats.get(p.platId) || 'Plat retiré de la carte'}</span>
                <span style={sc.chiffre} data-no-translate="">{p.compte}</span>
              </div>
            ))}
          </div>
        )}
      </Panneau>

      {resume.cartes.length > 1 && (
        <Panneau style={sc.carte}>
          <h3 style={sc.titre}>Par carte</h3>
          <div>
            {resume.cartes.map((c, i) => {
              const n = nomCarte(c.carteGraphiqueId);
              return (
                <div key={c.carteGraphiqueId} style={ligneStyle({ serree: true, derniere: i === resume.cartes.length - 1 })}>
                  <span style={{ ...sc.nom, display: 'flex', flexDirection: 'column' }}>
                    <span data-no-translate="">{n.nom}</span>
                    {n.langue && <span style={sc.detail} data-no-translate="">{n.langue}</span>}
                  </span>
                  <span style={sc.chiffre} data-no-translate="">{c.ouvertures}</span>
                </div>
              );
            })}
          </div>
        </Panneau>
      )}

      <p style={sc.note}>{PHRASE_INDICATIVE}</p>
    </div>
  );
}
