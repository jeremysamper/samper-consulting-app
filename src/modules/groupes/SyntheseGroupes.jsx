import { useId, useMemo, useState } from 'react';
import { CalendarRange, ChevronDown, ListChecks, Utensils } from 'lucide-react';
import { CarteRepere, Compte, GroupeListe, NavPeriode, Precisions, Rangee, SegmentedTabs } from '../../components/ui/index.jsx';
import { BandeauGestes } from '../../components/ui/Couleurs.jsx';
import { st as stF } from '../../components/ui/Fenetres.jsx';
import { libelleDerniereLecture } from '../../services/offline/lecturesHorsLigne.js';
import { formatJourSemaine } from '../../utils/dateHelpers.js';
import { libellePeriodeCaisse, periodeDe, periodeLibre, periodeVoisine } from '../caisse/rapports/periodesCaisse.js';
import { dateCh } from '../previsions/rapport/periodesRapport.js';
import {
  TYPES_PERIODE, calculerSynthese, datePlausible, formatNombre, motMesure, periodeAvecDate, periodeDuType,
} from './calculSynthese.js';
import './groupes.css';

// ─────────────────────────────────────────────────────────────────────────────
// Onglet « Synthèse » du module Groupes : sur la période choisie,
// chaque plat des groupes réservés et son total, rubrique par rubrique.
//
// Rien n'est lu en plus : les groupes et les menus déjà chargés par
// Groupes.jsx, additionnés par calculerSynthese (calculSynthese.js), qui
// passe par la même production que la fiche de chaque groupe. Lecture seule,
// aucun prix : tout rôle qui ouvre le module voit l'onglet.
//
// La barre de période reprend celle des rapports de la caisse : le type
// (semaine, mois, dates choisies), puis les flèches, la période et le retour à
// aujourd'hui.
// `etat` vient de Groupes.jsx : 'pret', 'chargement' ou 'indisponible' (le
// bandeau du module dit alors pourquoi). Tant que la lecture ne couvre pas
// toute la période, aucun total n'est montré.
//
// Un bandeau par rubrique. Une ligne de plat se déplie par son toucher (le
// détail par groupe) ; une ligne de groupe ouvre sa fiche. Nombres, dates et noms de groupe dans leurs
// propres nœuds (data-no-translate) : les mots autour restent des entrées du
// glossaire. Crochets du banc : data-groupes-synthese, data-synthese-*.
// ─────────────────────────────────────────────────────────────────────────────

const N = ({ children }) => <span data-no-translate="">{children}</span>;
const majuscule = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
const pluriel = (n, un, plusieurs) => (n > 1 ? plusieurs : un);

// « Décembre 2026 », « Du 14 au 20 décembre 2026 » : le mot « semaine » est
// déjà dit par la pilule choisie, le libellé tient entre les deux flèches.
const libelleDe = (p) => majuscule(libellePeriodeCaisse(p.type === 'semaine' ? periodeLibre(p.debut, p.fin) : p));

const Jour = ({ date }) => (
  <><span>{formatJourSemaine(date)}</span> <N>{dateCh(date)}</N></>
);

// Champ date : il garde ce qui est tapé tant que la date n'est pas plausible
// (l'année se tape chiffre après chiffre), et ne rend qu'une date plausible.
function ChampDate({ label, valeur, onValeur }) {
  const [brouillon, setBrouillon] = useState(null);
  return (
    <input
      type="date" data-saisie-libre="" aria-label={label} style={{ ...stF.champ, minHeight: 44, minWidth: 0 }}
      value={brouillon ?? valeur}
      onChange={(e) => {
        const v = e.target.value;
        if (datePlausible(v)) { setBrouillon(null); onValeur(v); } else setBrouillon(v);
      }}
      onBlur={() => setBrouillon(null)}
    />
  );
}

function BarrePeriode({ periode, onPeriode, aujourdhui }) {
  const libre = periode.type === 'libre';
  const contientAujourdhui = periode.debut <= aujourdhui && periode.fin >= aujourdhui;
  return (
    <div className="pile-tete" data-synthese-periode={periode.type} data-debut={periode.debut} data-fin={periode.fin}>
      <SegmentedTabs
        tabs={TYPES_PERIODE} active={periode.type} titre="Période"
        onChange={(type) => onPeriode(periodeDuType(type, periode, aujourdhui))}
      />
      <NavPeriode
        titre={libre ? null : <span data-no-translate="" aria-live="polite" data-synthese-libelle="">{libelleDe(periode)}</span>}
        onPrecedent={() => onPeriode(periodeVoisine(periode, -1))}
        onSuivant={() => onPeriode(periodeVoisine(periode, 1))}
        onAujourdhui={libre || contientAujourdhui ? null : () => onPeriode(periodeDe(periode.type, aujourdhui))}
      >
        {libre && (
          <span className="grp-dates">
            <ChampDate label="Premier jour" valeur={periode.debut} onValeur={(v) => onPeriode(periodeAvecDate(periode, 'debut', v))} />
            <ChampDate label="Dernier jour" valeur={periode.fin} onValeur={(v) => onPeriode(periodeAvecDate(periode, 'fin', v))} />
          </span>
        )}
      </NavPeriode>
    </div>
  );
}

// « environ 34 couverts », « 156 pièces », « 5,5 douzaines », « 3 couverts,
// végétariens » : le nombre en chiffres de l'app, les mots autour en petit.
function Mesure({ sorte, nombre, unite, estimation = false, vege = false }) {
  const mot = motMesure(sorte, nombre, unite);
  return (
    <span className="grp-mesure" data-synthese-mesure={sorte}>
      {estimation && <span>environ</span>}
      <b data-no-translate="" data-synthese-nombre="">{formatNombre(nombre)}</b>
      {(mot || vege) && <span>{mot && <span>{mot}{vege ? ', ' : ''}</span>}{vege && <span>végétariens</span>}</span>}
    </span>
  );
}

function LignePlat({ plat, onOuvrir }) {
  const [ouvert, setOuvert] = useState(false);
  const idDetail = useId();
  return (
    <div className="grp-plat" data-synthese-plat={plat.cle}>
      <button type="button" className="rangee" aria-expanded={ouvert} aria-controls={ouvert ? idDetail : undefined} onClick={() => setOuvert((v) => !v)}>
        <span className="rangee-corps">
          <span className="rangee-titre">{plat.libelle}</span>
          <span className="rangee-detail">
            {plat.precision.map((saison) => <span key={saison}>{saison},{' '}</span>)}
            <N>{formatNombre(plat.nbGroupes)}</N> <span>{pluriel(plat.nbGroupes, 'groupe', 'groupes')}</span>
          </span>
        </span>
        <span className="rangee-droite"><Mesure sorte={plat.mesure} nombre={plat.nombre} unite={plat.unite} estimation={plat.estimation} /></span>
        <ChevronDown size={20} strokeWidth={1.75} aria-hidden="true" />
      </button>
      {ouvert && (
        <div id={idDetail} className="grp-detail mvt-naissance">
          {plat.details.map((d) => (
            <Rangee
              key={d.cle} onClick={() => onOuvrir(d.groupeId)} data-synthese-detail={d.groupeId}
              titre={<><Jour date={d.date} /> <N>{d.nom}</N></>}
              detail={(d.menuServi || d.libelle !== plat.libelle) && (
                <>
                  {d.menuServi && <N>{d.menuServi}</N>}
                  {d.menuServi && d.libelle !== plat.libelle && ', '}
                  {d.libelle !== plat.libelle && <span>{d.libelle}</span>}
                </>
              )}
              droite={<Mesure sorte={d.sorte} nombre={d.nombre} unite={d.unite} estimation={d.estimation} vege={d.vege} />}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// Ce qui manque à un groupe, dans les mots de sa fiche.
function Raison({ groupe }) {
  switch (groupe.raison) {
    case 'menu_a_definir': return 'Menu à définir';
    case 'menu_a_composer': return 'Menu à composer';
    case 'choix_a_cocher': return 'Choix du client à cocher';
    case 'aucun_plat': return 'Vous n’avez aucun plat servi à cette date.';
    default:
      return (
        <>
          <span>Il vous reste à choisir</span>{' '}
          {groupe.manque.map((m, i) => (
            <span key={`${i}:${m.rubrique}`}>
              {i ? ', ' : ''}<span>{m.rubrique}</span>{m.vege && <>, <span>version végétarienne</span></>}
            </span>
          ))}
        </>
      );
  }
}

const AVEC_CHOIX = new Set(['choix_a_cocher', 'choix_a_finir']);

const ACompleter = ({ groupes, onOuvrir }) => (
  <BandeauGestes
    titre="À compléter" data-synthese-a-completer=""
    lignes={groupes.map((g) => ({
      id: g.id, brut: true, titre: <N>{g.nom}</N>, attrs: { 'data-synthese-groupe': g.raison },
      onClick: () => onOuvrir(g.id, AVEC_CHOIX.has(g.raison) ? 'choix' : 'fiche'),
      detail: (
        <>
          <span style={{ display: 'block' }}><Jour date={g.date} />, <N>{formatNombre(g.nbPax)}</N> <span>{pluriel(g.nbPax, 'couvert', 'couverts')}</span></span>
          <span style={{ display: 'block' }}><Raison groupe={g} /></span>
        </>
      ),
    }))}
  />
);

const Annules = ({ n }) => (n ? (
  <p data-synthese-annules="">
    <N>{formatNombre(n)}</N> <span>{pluriel(n, "groupe annulé, non compté.", 'groupes annulés, non comptés.')}</span>
  </p>
) : null);

function Contenu({ synthese, onOuvrir }) {
  const { compte, rubriques, aCompleter } = synthese;
  if (!compte.groupes) {
    return (
      <section className="bandeau">
        <p className="phrase" data-synthese-vide="">Vous n’avez aucun groupe réservé sur cette période.</p>
        <Annules n={compte.annules} />
      </section>
    );
  }
  return (
    <>
      <div data-synthese-reperes="">
        <CarteRepere
          data-repere="groupes" Icone={CalendarRange} valeur={formatNombre(compte.groupes)}
          libelle={pluriel(compte.groupes, 'groupe réservé', 'groupes réservés')}
          detail={<><N>{formatNombre(compte.couverts)}</N> <span>{pluriel(compte.couverts, 'couvert', 'couverts')}</span></>}
        />
        {compte.plats ? (
          <CarteRepere
            data-repere="plats" Icone={Utensils} valeur={formatNombre(compte.plats)}
            libelle={pluriel(compte.plats, 'plat', 'plats différents')}
          />
        ) : (
          <CarteRepere data-repere="plats" Icone={Utensils} texte="Aucun plat n’a été compté." />
        )}
        {compte.aCompleter ? (
          <CarteRepere
            data-repere="a-completer" Icone={ListChecks} valeur={formatNombre(compte.aCompleter)}
            libelle={pluriel(compte.aCompleter, 'groupe à compléter', 'groupes à compléter')}
            detail="Non comptés dans les totaux"
          />
        ) : (
          <CarteRepere data-repere="a-completer" Icone={ListChecks} texte="Tous les plats sont choisis" />
        )}
      </div>

      {aCompleter.length > 0 && <ACompleter groupes={aCompleter} onOuvrir={onOuvrir} />}

      {rubriques.map((r) => (
        <GroupeListe key={r.id} titre={<Compte titre={r.label} n={r.plats.length} />} data-synthese-rubrique={r.id}>
          {r.plats.map((p) => <LignePlat key={p.cle} plat={p} onOuvrir={onOuvrir} />)}
        </GroupeListe>
      ))}

      {(compte.estimes > 0 || compte.enfants > 0 || compte.annules > 0) && (
        <Precisions>
          <div className="grp-notes">
            {compte.estimes > 0 && <p>« Environ » : certains groupes attendent leurs quantités par plat.</p>}
            {compte.enfants > 0 && (
              <p data-synthese-enfants="">
                <N>{formatNombre(compte.enfants)}</N>{' '}
                <span>
                  {pluriel(
                    compte.enfants,
                    "enfant avec son propre menu, non compté dans les plats.",
                    'enfants avec leur propre menu, non comptés dans les plats.',
                  )}
                </span>
              </p>
            )}
            <Annules n={compte.annules} />
          </div>
        </Precisions>
      )}
    </>
  );
}

export default function SyntheseGroupes({
  groupes, menus, menuDe, periode, onPeriode, aujourdhui, etat, horsLigne = false, derniereLecture = null, onOuvrir,
}) {
  const synthese = useMemo(
    () => (etat === 'pret' ? calculerSynthese({ groupes, menus, menuDe, debut: periode.debut, fin: periode.fin }) : null),
    [etat, groupes, menus, menuDe, periode.debut, periode.fin],
  );
  const lu = horsLigne ? libelleDerniereLecture(derniereLecture) : null;

  return (
    <div className="grp-page" data-groupes-synthese={etat}>
      <div className="pile">
        <BarrePeriode periode={periode} onPeriode={onPeriode} aujourdhui={aujourdhui} />
        {lu && (
          <p className="phrase" data-synthese-hors-ligne="">
            {lu.texte}{lu.valeur && <> <N>{lu.valeur}</N>.</>}
          </p>
        )}
        {etat === 'chargement' && <p className="phrase">Lecture en cours</p>}
        {etat === 'indisponible' && <p className="phrase" data-ton="danger" data-synthese-indisponible="">Nous n’avons pas pu récupérer cette période.</p>}
        {synthese && <Contenu synthese={synthese} onOuvrir={onOuvrir} />}
      </div>
    </div>
  );
}
