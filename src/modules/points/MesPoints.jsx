import React from 'react';
import { ListChecks, ShoppingBag, TrendingUp } from 'lucide-react';
import { Anneau, Btn, CarteRepere, GroupeListe, Rangee, SegmentedTabs } from '../../components/ui/index.jsx';
import { Fenetre, st } from '../../components/ui/Fenetres.jsx';
import { notify } from '../../components/toast/index.js';
import { useOrdreLectures } from '../../hooks/useOrdreLectures.js';
import {
  EXPLICATIONS_ACTIONS, FILTRES_BOUTIQUE, LIBELLES_STATUTS, PLAFONDS_TOTAUX, actionsDeLEtablissement, baremeEffectif, chiffresDuMois,
  dateCourte, filtreParDefaut, filtrerCadeaux, formatPoints, libelleAction, prochainCadeau, raisonCommandeImpossible,
} from './bareme.js';
import { isModuleActiveForEtab, peutOuvrirPage } from '../moduleConfig.js';
import { messageErreurPoints, pointsService } from './pointsService.js';
import { ecouterMouvements } from './usePointsRetour.js';
import BandeauNonActualise from '../previsions/BandeauNonActualise.jsx';
import { NombrePoints, PodiumCartes, Vitrine } from './Podium.jsx';
import { classerEquipe } from './classement.js';

// ─────────────────────────────────────────────────────────────────────────────
// Écran de l'employé : son solde et le prochain cadeau à portée (bandeau
// pétrole), trois repères du mois, la boutique, ses commandes, le podium et le
// classement, ce qui rapporte des points (barème et plafonds) et son
// historique. Un cadeau à portée se commande en touchant sa case.
// Podium et classement de l'équipe depuis le 17.11.2026 (Jérémy lève D14) :
// RPC points_classement, qui retire déjà les masqués et les soldes à zéro.
// ─────────────────────────────────────────────────────────────────────────────

const HISTORIQUE_VISIBLE = 8;

function RaisonEteinte({ raison }) {
  if (raison.cle === 'stock') return <span>Plus en stock</span>;
  if (raison.cle === 'retire') return <span>Retiré de la boutique</span>;
  return (
    <span>
      <span>Il vous manque</span>{' '}<NombrePoints n={raison.manque} />
    </span>
  );
}

export default function MesPoints({ user, etablissement, permissions = null, bareme, plafonds = PLAFONDS_TOTAUX }) {
  const etabId = etablissement?.id;
  const userId = user?.id;
  const [donnees, setDonnees] = React.useState(null);
  const [echec, setEchec] = React.useState(false);
  const [aCommander, setACommander] = React.useState(null);
  const [credits, setCredits] = React.useState(false);
  const [toutHistorique, setToutHistorique] = React.useState(false);
  // Rangée de la boutique choisie d'office selon le rôle (P2, F11).
  const [filtre, setFiltre] = React.useState(() => filtreParDefaut(user?.role));
  const [envoi, setEnvoi] = React.useState(false);
  const lectures = useOrdreLectures();

  const charger = React.useCallback(async () => {
    if (!etabId || !userId) return;
    const lecture = lectures.lancer(`${userId}|${etabId}`);
    try {
      const [solde, mouvements, cadeaux, commandes, classement] = await Promise.all([
        pointsService.solde(etabId),
        pointsService.mesMouvements(etabId, userId),
        pointsService.cadeaux(etabId),
        pointsService.commandes(etabId, { userId }),
        // Lecture à part : un classement non lu ne bloque pas le solde (null = non lu).
        pointsService.classement(etabId).catch((err) => { console.warn('[points] classement', err); return null; }),
      ]);
      if (!lecture.appliquer()) return;
      setDonnees({ solde, mouvements, cadeaux, commandes, classement });
      setEchec(false);
    } catch (err) {
      console.warn('[points] lecture', err);
      if (lecture.signalerEchec()) setEchec(true);
    }
  }, [etabId, userId, lectures]);

  React.useEffect(() => { charger(); }, [charger]);

  // Un mouvement reçu par l'abonnement de la coque (crédit, remboursement) :
  // relire le solde, l'historique et les commandes.
  React.useEffect(() => ecouterMouvements(() => charger()), [charger]);

  const commander = async () => {
    if (!aCommander || envoi) return;
    setEnvoi(true);
    try {
      await pointsService.commander(aCommander.id);
      notify('Commande envoyée : la direction vous remettra le cadeau.', 'success');
      setACommander(null);
      charger();
    } catch (err) {
      notify(messageErreurPoints(err, "La commande n’a pas abouti."), 'error');
    } finally {
      setEnvoi(false);
    }
  };

  const annuler = async (commande) => {
    try {
      await pointsService.annulerCommande(commande.id);
      notify('Commande annulée : vos points sont rendus.', 'success');
      charger();
    } catch (err) {
      notify(messageErreurPoints(err, "L’annulation n’a pas abouti."), 'error');
    }
  };

  if (!donnees) {
    return (
      <>
        <p className="phrase">{echec ? 'Nous n’avons pas pu récupérer les points.' : 'Chargement…'}</p>
        {echec && <div><Btn onClick={charger}>Réessayer</Btn></div>}
      </>
    );
  }

  const { solde, mouvements, cadeaux, commandes, classement } = donnees;
  const rangs = classement ? classerEquipe(classement, []) : null;
  const maPlace = rangs ? [...rangs.podium, ...rangs.liste].find((p) => p.moi) : null;
  const proposes = cadeaux.filter((c) => c.actif);
  const visibles = filtrerCadeaux(proposes, filtre);
  const prochain = prochainCadeau(visibles, solde);
  const mois = chiffresDuMois(mouvements);
  const enCours = commandes.filter((c) => c.statut === 'demandee');
  const nomCadeau = (id) => cadeaux.find((c) => c.id === id)?.nom || 'Cadeau retiré';
  const regles = baremeEffectif(bareme);
  // Gestes que la personne peut faire ici : module allumé pour l'établissement
  // et écran qu'elle ouvre (droits de son rôle et les siens).
  const gestes = actionsDeLEtablissement(etablissement, isModuleActiveForEtab,
    permissions ? (module) => peutOuvrirPage(module, user, permissions) : null)
    .filter((a) => regles[a].points > 0 && regles[a].plafond > 0);
  const passes = toutHistorique ? mouvements : mouvements.slice(0, HISTORIQUE_VISIBLE);

  return (
    <>
      {echec && <BandeauNonActualise onRetry={charger} />}

      <section className="bandeau ton-nuit points-solde" data-carte="solde">
        <div>
          <h2 className="groupe-titre">Mon solde</h2>
          <p className="couleur-chiffre">
            <span className="couleur-valeur" data-no-translate>{formatPoints(solde)}</span>
            <span className="couleur-unite">{Math.abs(solde) > 1 ? 'points' : 'point'}</span>
          </p>
        </div>
        <div className="points-prochain">
          {prochain ? (
            <>
              <Anneau part={prochain.part} couleur="var(--carte-nuit-succes)" piste="var(--carte-nuit-piste)" taille={56} />
              <div>
                <span>Prochain cadeau</span>
                <b data-no-translate>{prochain.cadeau.nom}</b>
                <span><span>Encore</span>{' '}<NombrePoints n={prochain.manque} /></span>
              </div>
            </>
          ) : (
            <div>{proposes.length ? 'Tous les cadeaux de la boutique sont à votre portée.' : "La boutique n’a pas encore de cadeau."}</div>
          )}
        </div>
      </section>
      <div>
        <CarteRepere Icone={TrendingUp} valeur={formatPoints(mois.gagnes)} libelle="points gagnés ce mois" />
        <CarteRepere Icone={ListChecks} valeur={formatPoints(mois.gestes)} libelle="gestes comptés ce mois" className="points-repere-3" />
        <CarteRepere Icone={ShoppingBag} valeur={formatPoints(enCours.length)} libelle={enCours.length > 1 ? 'commandes en cours' : 'commande en cours'} />
      </div>

      <section className="groupe" aria-labelledby="points-boutique-titre">
        <div className="groupe-tete">
          <h2 id="points-boutique-titre" className="groupe-titre">Boutique</h2>
          {proposes.length > 0 && <SegmentedTabs tabs={FILTRES_BOUTIQUE} active={filtre} onChange={setFiltre} size="sm" />}
        </div>
        {!visibles.length ? (
          <p className="phrase">{proposes.length ? 'Vous n’avez aucun cadeau dans cette rangée.' : "La direction n’a pas encore ajouté de cadeau à la boutique."}</p>
        ) : (
          <Vitrine
            cadeaux={visibles} data-points-filtre={filtre}
            onChoisir={(c) => (raisonCommandeImpossible(c, solde) ? null : () => setACommander(c))}
            detailDe={(c) => (
              <>
                {c.description && <span className="points-doux">{c.description}</span>}
                {c.stock != null && c.stock > 0 && <span className="points-doux"><span>En stock :</span>{' '}<span data-no-translate>{c.stock}</span></span>}
              </>
            )}
            geste={(c) => {
              const raison = raisonCommandeImpossible(c, solde);
              return raison ? <RaisonEteinte raison={raison} /> : <span className="points-geste">Commander</span>;
            }}
          />
        )}
        {proposes.some((c) => c.photoUrl && c.photoCredit) && (
          <button type="button" className="points-credits" onClick={() => setCredits(true)}>Crédits des photos</button>
        )}
      </section>

      {commandes.length > 0 && (
        <GroupeListe titre="Mes commandes">
          {commandes.slice(0, 20).map((k) => (
            <Rangee
              key={k.id} brut titre={nomCadeau(k.cadeauId)}
              detail={<><span>{LIBELLES_STATUTS[k.statut] || k.statut}</span>, <span data-no-translate>{[dateCourte(k.createdAt), k.note].filter(Boolean).join(', ')}</span></>}
              droite={<NombrePoints n={k.cout} />}
              geste={k.statut === 'demandee' ? <Btn onClick={() => annuler(k)}>Annuler</Btn> : null}
            />
          ))}
        </GroupeListe>
      )}

      {rangs && <PodiumCartes podium={rangs.podium} />}
      <GroupeListe
        titre="Classement"
        outils={maPlace?.rang ? <span className="points-doux"><span>Votre place :</span> <b data-no-translate style={{ color: 'var(--text)' }}>{maPlace.rang}</b></span> : null}
      >
        {!rangs && <p role="status">Nous ne pouvons pas afficher le classement pour le moment.</p>}
        {rangs && !classement.length && <p>Vous n’avez aucun point gagné pour le moment.</p>}
        {rangs && classement.length > 0 && !maPlace?.rang && <p>Vous entrez au classement avec vos premiers points.</p>}
        {rangs && classement.length > 0 && maPlace?.rang && !rangs.liste.length && <p>Tout le monde est sur le podium.</p>}
        {rangs && rangs.liste.map((p) => (
          <Rangee
            key={p.userId} brut avant={<span className="points-rang" data-no-translate>{p.rang ?? ''}</span>}
            titre={[p.prenom, p.nom].filter(Boolean).join(' ')} detail={p.moi ? 'Vous' : null} droite={<NombrePoints n={p.solde} />}
          />
        ))}
      </GroupeListe>

      <div className="paire" style={{ marginTop: 24 }}>
        <section className="bandeau" data-tuto="points-gagner">
          <h2 className="groupe-titre">Gagner des points</h2>
          <p className="phrase">
            <span>Au plus</span>{' '}<span data-no-translate>{formatPoints(plafonds.jour)}</span>{' '}<span>points par jour et</span>{' '}
            <span data-no-translate>{formatPoints(plafonds.mois)}</span>{' '}<span>par mois.</span>{' '}
            <span>Les points ne comptent que les jours où vous êtes au planning.</span>
          </p>
          {gestes.map((a) => (
            <Rangee
              key={a} titre={libelleAction(a)} detail={EXPLICATIONS_ACTIONS[a]}
              droite={(
                <>
                  <NombrePoints n={regles[a].points} signe />
                  <span className="rangee-detail"><span>jusqu'à</span>{' '}<span data-no-translate>{regles[a].plafond}</span>{' '}<span>par jour</span></span>
                </>
              )}
            />
          ))}
        </section>
        <section className="bandeau">
          <h2 className="groupe-titre">Historique</h2>
          {!mouvements.length && <p className="phrase">Vous n’avez aucun mouvement.</p>}
          {passes.map((m) => (
            <Rangee
              key={m.id} titre={m.libelle || libelleAction(m.action)}
              detail={<span data-no-translate>{dateCourte(m.createdAt)}</span>} droite={<NombrePoints n={m.points} signe />}
            />
          ))}
          {mouvements.length > passes.length && <Btn onClick={() => setToutHistorique(true)}>Afficher tout l'historique</Btn>}
        </section>
      </div>

      {credits && (
        <Fenetre id="points-credits" titre="Crédits des photos" onClose={() => setCredits(false)}>
          <p style={st.remarque}>Photos des produits, d’après les originaux ci-dessous, chacune sous sa licence.</p>
          {proposes.filter((c) => c.photoUrl && c.photoCredit).map((c) => (
            <Rangee
              key={c.id} brut titre={c.nom} detail={<span data-no-translate>{c.photoCredit}</span>}
              droite={c.photoSource ? <a href={c.photoSource} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--lien)' }}>Voir l'original</a> : null}
            />
          ))}
        </Fenetre>
      )}
      {aCommander && (
        <Fenetre
          id="points-commander"
          // titre-libre : formulation validée par Jérémy, 24.12.2026.
          titre="Voulez-vous commander ce cadeau ?"
          onClose={() => setACommander(null)}
          pied={(
            <>
              <button type="button" style={st.secondaire} onClick={() => setACommander(null)}>Annuler</button>
              <button type="button" style={st.primaire} onClick={commander} disabled={envoi}>{envoi ? 'Envoi…' : 'Commander'}</button>
            </>
          )}
        >
          <div style={st.apercu}>
            <div style={{ fontWeight: 'var(--g3)' }} data-no-translate>{aCommander.nom}</div>
            <div><NombrePoints n={aCommander.cout} /> <span>seront retirés de votre solde.</span></div>
          </div>
          <p style={st.remarque}>La direction vous remet le cadeau. Avant la remise, vous pouvez annuler et récupérer vos points.</p>
        </Fenetre>
      )}
    </>
  );
}
