import React from 'react';
import { CarteRepere, Compte, GroupeListe, NavPeriode, Rangee } from '../../components/ui/index.jsx';
import { BoutonActions, st } from '../../components/ui/Fenetres.jsx';
import { zurichToday } from '../../utils/zurichTime.js';
import { DuAu, Vide } from './hotelUi.jsx';
import {
  PIECES_IDENTITE, REGLAGES_DEFAUT, chf, dateCourte, finDuMois, libelleDe, premierDuMois, registreDuMois, statsMois, telechargerTexte, versCsv,
} from './hotelData.js';
import { MOTIF_NON_RENSEIGNE, classeTaxe, decompteTaxe, nuitsDansPeriode } from './serieHotel.js';
import { lectureTronquee } from './registreReprise.js';

// ─────────────────────────────────────────────────────────────────────────────
// Registre et statistiques d'un mois (lot H4), direction : les chiffres
// (nuitées, arrivées, taux d'occupation, durée moyenne, prix moyen, taxes du
// mois), le registre des nuitées par personne (LHR, RS 935.1) et la
// répartition HESTA par pays de domicile, exportables en CSV. Tout se calcule
// à l'écran à partir des séjours, des occupants et des lignes de note.
// Lot 13 du panel : le décompte de la taxe de séjour du mois (nuitées par
// classe, exonérés par motif, taxe due, écart avec les notes), en carte et en
// PDF d'une page, et la classe, le motif et les nuitées dans le CSV. Le
// décompte ne s'affiche que sur trois lectures abouties (etat 'pret'). Les
// trois fichiers sont dans « Exporter », au bout de la barre du mois.
// ─────────────────────────────────────────────────────────────────────────────

const pct = (x) => `${Math.round(x * 100)} %`;
const un = (x) => String(Math.round(x * 10) / 10).replace('.', ',');
const CLASSES_CSV = { adulte: 'Adulte', enfant: 'Enfant', exonere_age: 'Enfant exonéré', exonere_motif: 'Exonéré' };
const PHRASE_ECART = 'Les taxes des notes sont datées du jour d\'arrivée. Un séjour à cheval sur deux mois, une personne ajoutée après coup ou un taux modifié créent un écart.';
const MESSAGES_ETAT = {
  chargement: 'Chargement du registre…',
  erreur: 'Le registre n\'a pas pu être lu. Le décompte ne s\'affiche pas.',
  reserve: 'Le décompte demande le droit Modifier d\'Hébergement.',
};
const moisEnLettres = (mois) => {
  const [y, m] = mois.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString('fr-CH', { month: 'long', year: 'numeric', timeZone: 'UTC' });
};

const moisDecale = (mois, n) => {
  const [y, m] = mois.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 15)).toISOString().slice(0, 7);
};
const majuscule = (t) => t.charAt(0).toUpperCase() + t.slice(1);

export default function RegistreMois({ sejours, chambres, occupants, lignes, reglages, etat = 'pret', etablissement }) {
  const [mois, setMois] = React.useState(() => zurichToday().slice(0, 7));
  const [erreurPdf, setErreurPdf] = React.useState('');
  const stats = statsMois({ sejours, chambres, occupants, lignes, mois });
  const registre = registreDuMois({ sejours, occupants, chambres, mois });
  const regl = reglages || REGLAGES_DEFAUT;
  const debut = premierDuMois(mois);
  const fin = finDuMois(mois);
  const decompte = decompteTaxe({ sejours, occupants, lignes, reglages: regl, debut, fin });
  const pret = etat === 'pret';
  const avecNuitees = decompte.nuitees.total > 0;
  const tronque = lectureTronquee(occupants.length, 20000) || lectureTronquee(lignes.length, 50000);
  const sejourDe = (id) => sejours.find((s) => s.id === id);

  const exporterRegistre = () => {
    const csv = versCsv(
      ['Arrivée', 'Départ', 'Nom', 'Prénom', 'Date de naissance', 'Nationalité', 'Adresse', 'Localité', 'Pays', 'Pièce', 'Numéro', 'Chambre', 'Séjour', 'Exonéré', 'Motif d\'exonération', 'Classe de taxe', 'Nuitées du mois'],
      registre.map((o) => {
        const s = sejourDe(o.sejourId);
        return [dateCourte(o.arrivee), dateCourte(o.depart), o.nom, o.prenom, dateCourte(o.dateNaissance), o.nationalite, o.domicileAdresse, o.domicileLocalite, o.domicilePays, libelleDe(PIECES_IDENTITE, o.pieceType), o.pieceNumero, o.chambre, o.nomSejour, o.exonereTaxe ? 'oui' : '',
          o.exonereTaxe ? (o.exonereMotif.trim() || MOTIF_NON_RENSEIGNE) : '',
          CLASSES_CSV[classeTaxe(o, s?.arrivee || o.arrivee, regl)],
          nuitsDansPeriode(o.arrivee || s?.arrivee, o.depart || s?.depart, debut, fin)];
      }),
    );
    telechargerTexte(`registre-nuitees-${mois}.csv`, csv);
  };
  const exporterHesta = () => {
    const csv = versCsv(
      ['Mois', 'Numéro HESTA', 'Pays de domicile', 'Arrivées', 'Nuitées', 'Chambres disponibles', 'Nuitées chambres', 'Lits (personnes incluses)'],
      stats.parPays.map((p) => [mois, reglages?.numeroHesta || '', p.pays, p.arrivees, p.nuitees, stats.chambresActives, stats.nuiteesChambres, '']),
    );
    telechargerTexte(`hesta-${mois}.csv`, csv);
  };
  const exporterDecompte = async () => {
    setErreurPdf('');
    try {
      const { pdfUtils } = await import('../../services/pdf.js');
      await pdfUtils.exportDecompteTaxeSejourPdf({
        commune: regl.commune || '', mois: moisEnLettres(mois), numeroHesta: regl.numeroHesta || '',
        decompte, phraseEcart: PHRASE_ECART,
      }, { etablissement, filename: `decompte-taxe-sejour-${mois}.pdf` });
    } catch (e) {
      setErreurPdf(e?.message || 'Impression impossible.');
    }
  };

  const Chiffre = ({ libelle, valeur, detail }) => (
    <CarteRepere valeur={valeur} libelle={libelle} detail={detail} />
  );

  return (
    <section className="pile hotel-registre">
      <NavPeriode
        className="pile-tete"
        titre={<span data-no-translate>{majuscule(moisEnLettres(mois))}</span>} precedent="Mois précédent" suivant="Mois suivant"
        onPrecedent={() => setMois((m) => moisDecale(m, -1))} onSuivant={() => setMois((m) => moisDecale(m, 1))}
        onAujourdhui={mois !== zurichToday().slice(0, 7) ? () => setMois(zurichToday().slice(0, 7)) : undefined} aujourdhui="Ce mois"
      >
        <BoutonActions
          id="registre-exporter" label="Exporter" titre="Exporter" style={{ ...st.secondaire, marginLeft: 'auto' }}
          sections={[{ items: [
            { titre: 'Registre des nuitées', detail: 'Un fichier CSV, une ligne par personne.', onClick: exporterRegistre, disabled: !registre.length },
            { titre: 'Statistique HESTA', detail: 'Un fichier CSV, une ligne par pays de domicile.', onClick: exporterHesta, disabled: !stats.parPays.length },
            { titre: 'Décompte de la taxe de séjour', detail: 'Un PDF d\'une page, pour la commune.', onClick: exporterDecompte, disabled: !pret || !avecNuitees },
          ] }]}
        />
      </NavPeriode>
      {erreurPdf && <p className="phrase" data-ton="danger" role="alert">{erreurPdf}</p>}

      <div className="hotel-chiffres">
        <Chiffre libelle="Nuitées chambres" valeur={stats.nuiteesChambres} />
        <Chiffre libelle="Nuitées personnes" valeur={stats.nuiteesPersonnes} />
        <Chiffre libelle="Arrivées" valeur={stats.arrivees} detail={<><span>{stats.arriveesPersonnes}</span> <span>personnes</span></>} />
        <Chiffre libelle="Taux d'occupation" valeur={pct(stats.tauxOccupation)} detail={<><span>{stats.chambresActives}</span> <span>chambres actives</span></>} />
        <Chiffre libelle="Durée moyenne" valeur={un(stats.dureeMoyenne)} detail={<span>nuits par séjour</span>} />
        <Chiffre libelle="Prix moyen par nuitée" valeur={`CHF ${chf(stats.prixMoyen)}`} detail={<><span>hébergement</span> <span data-no-translate>CHF {chf(stats.caNuitees)}</span></>} />
        <Chiffre libelle="Taxe de séjour du mois" valeur={`CHF ${chf(stats.taxes.sejour)}`} />
        <Chiffre libelle="Taxe d'hébergement du mois" valeur={`CHF ${chf(stats.taxes.hebergement)}`} />
      </div>

      <GroupeListe titre="Décompte de la taxe de séjour" outils={regl.commune ? <span className="couleur-sous"><span>Commune de</span> <span data-no-translate>{regl.commune}</span></span> : null}>
        {pret && avecNuitees ? lignesDecompte(decompte) : null}
      </GroupeListe>
      {!pret && <Vide>{MESSAGES_ETAT[etat] || MESSAGES_ETAT.chargement}</Vide>}
      {pret && !avecNuitees && <Vide>Aucune nuitée ce mois.</Vide>}
      {pret && avecNuitees && <NotesDecompte d={decompte} />}
      {pret && tronque && <p className="phrase" data-ton="danger">Le registre est trop long pour être lu en entier. Vérifiez les chiffres.</p>}

      {stats.parPays.length > 0 && (
        <GroupeListe titre="Nuitées par pays de domicile (HESTA)">
          {stats.parPays.map((p) => (
            <Rangee
              key={p.pays} titre={<span data-no-translate={p.pays === 'Non renseigné' ? undefined : ''}>{p.pays}</span>}
              detail={<><span data-no-translate>{p.arrivees}</span> <span>{p.arrivees > 1 ? 'arrivées' : 'arrivée'}</span></>} droite={nuiteesDe(p.nuitees)}
            />
          ))}
        </GroupeListe>
      )}

      <GroupeListe titre={<Compte titre="Registre des nuitées" n={registre.length} />}>
        {registre.map((o) => (
          <Rangee
            key={o.id} brut titre={`${o.nom} ${o.prenom}`.trim()}
            detail={<span data-no-translate>{[o.dateNaissance ? dateCourte(o.dateNaissance) : '', o.nationalite, o.domicileLocalite, o.domicilePays !== o.nationalite ? o.domicilePays : '', o.pieceType ? `${libelleDe(PIECES_IDENTITE, o.pieceType)} ${o.pieceNumero}`.trim() : ''].filter(Boolean).join(', ')}</span>}
            droite={(
              <>
                <span className="hotel-registre-dates"><DuAu du={o.arrivee} au={o.depart} /></span>
                {o.chambre && <span className="rangee-detail"><span>Chambre</span> <span data-no-translate>{o.chambre}</span></span>}
              </>
            )}
          />
        ))}
      </GroupeListe>
      {!registre.length && <Vide>Aucune inscription ce mois-ci. Ajoutez les personnes depuis la fiche d&apos;un séjour.</Vide>}
      {!sejours.length && <Vide>Aucun séjour enregistré pour l'instant.</Vide>}
    </section>
  );
}
// Le décompte, ligne par ligne : ce qui est compté, à quel taux, ce qui est dû.
// Chaque nombre a son propre noeud non traduit.
const nuiteesDe = (n) => <><span data-no-translate>{n}</span> <span>{n > 1 ? 'nuitées' : 'nuitée'}</span></>;
const montantDe = (x) => <span data-no-translate>{`CHF ${chf(x)}`}</span>;
const auTaux = (n, taux) => <>{nuiteesDe(n)} <span>à</span> {montantDe(taux)}</>;
const surLesNotes = (note, ecart) => <><span>sur les notes</span> {montantDe(note)}, <span>écart</span> {montantDe(ecart)}</>;
function lignesDecompte(d) {
  return [
    <Rangee key="adultes" titre="Adultes" detail={auTaux(d.nuitees.adultes, d.taux.adulte)} droite={montantDe(d.du.adultes)} />,
    <Rangee key="enfants" titre="Enfant au tarif réduit" detail={auTaux(d.nuitees.enfants, d.taux.enfant)} droite={montantDe(d.du.enfants)} />,
    <Rangee key="age" titre="Enfant exonéré par l'âge" droite={nuiteesDe(d.nuitees.exonereAge)} />,
    <Rangee
      key="motif" titre="Exonéré par motif" droite={nuiteesDe(d.nuitees.exonereMotif)}
      detail={d.motifs.length ? d.motifs.map((m, i) => (
        <React.Fragment key={m.motif}>{i > 0 && ', '}<span data-no-translate={m.motif === MOTIF_NON_RENSEIGNE ? undefined : ''}>{m.motif}</span> <span data-no-translate>{m.nuitees}</span></React.Fragment>
      )) : null}
    />,
    <Rangee key="total" titre="Nuitées personnes" droite={nuiteesDe(d.nuitees.total)} />,
    <Rangee key="sejour" titre="Taxe de séjour due" detail={surLesNotes(d.notes.sejour, d.ecart.sejour)} droite={<span className="hotel-registre-du">{montantDe(d.du.sejour)}</span>} />,
    <Rangee
      key="hebergement" titre="Taxe d'hébergement due" droite={<span className="hotel-registre-du">{montantDe(d.du.hebergement)}</span>}
      detail={<>{auTaux(d.nuitees.assujetties, d.taux.hebergement)}, {surLesNotes(d.notes.hebergement, d.ecart.hebergement)}</>}
    />,
  ];
}
function NotesDecompte({ d }) {
  const ecartNonNul = d.ecart.sejour !== 0 || d.ecart.hebergement !== 0;
  const nbSans = d.sansInscrit.sejours;
  return (
    <>
      {ecartNonNul && <p className="phrase">{PHRASE_ECART}</p>}
      {nbSans > 0 && (
        <p className="phrase">
          <span data-no-translate>{nbSans}</span> <span>{nbSans > 1 ? 'séjours n\'ont aucune personne inscrite au registre.' : 'séjour n\'a aucune personne inscrite au registre.'}</span>
          {' '}<span>{nbSans > 1 ? 'Leurs nuitées sont comptées d\'après le nombre de personnes du séjour.' : 'Ses nuitées sont comptées d\'après le nombre de personnes du séjour.'}</span>
        </p>
      )}
    </>
  );
}
