// Rapporteur de bilan des parcours Playwright (lot P0-A.1, ticket 05).
//
// Affiche à part les parcours réussis, échoués, ignorés et « todo » (fixme
// préfixé « P0-B : »). Un parcours ignoré n'est jamais une réussite : il fait
// échouer la commande, comme un échec.
//
// SAMPER_BATTERIE_TRACE (posé par devenv/scripts/batterie.mjs) : trace des
// parcours par fichier, phase « pwa » sous e2e/pwa/, « e2e » sinon
// (devenv/tests/trace-rapporteur.mjs).
import { cheminRelatif, tracer } from '../devenv/tests/trace-rapporteur.mjs';

export default class BilanRapporteur {
  constructor() {
    this.resultats = new Map();
  }

  onTestEnd(test, resultat) {
    this.resultats.set(test.id, { titre: test.title, statut: resultat.status, fixme: test.annotations.some((a) => a.type === 'fixme'), fichier: cheminRelatif(test.location?.file) });
  }

  onEnd() {
    const tous = [...this.resultats.values()];
    const reussis = tous.filter((r) => r.statut === 'passed').length;
    const echoues = tous.filter((r) => ['failed', 'timedOut', 'interrupted'].includes(r.statut)).length;
    const todo = tous.filter((r) => r.statut === 'skipped' && r.fixme && r.titre.startsWith('P0-B : '));
    const ignores = tous.filter((r) => r.statut === 'skipped' && !todo.includes(r));
    const lignes = [
      '',
      'Bilan (P0-A.1) :',
      `  réussis  ${reussis}`,
      `  échoués  ${echoues}`,
      `  ignorés  ${ignores.length}${ignores.length ? ' : ' + ignores.map((r) => r.titre).join(' | ') : ''}`,
      `  todo     ${todo.length}`,
    ];
    if (ignores.length) lignes.push('  ÉCHEC : un parcours ignoré ne compte pas comme réussi.');
    console.log(lignes.join('\n'));
    tracer(tous.map((r) => ({
      phase: r.fichier.startsWith('e2e/pwa/') ? 'pwa' : 'e2e',
      fichier: r.fichier,
      nom: r.titre,
      statut: r.statut === 'passed' ? 'reussi' : r.statut === 'skipped' ? (todo.includes(r) ? 'todo' : 'ignore') : 'echoue',
    })));
    return ignores.length ? { status: 'failed' } : undefined;
  }

  printsToStdio() {
    return true;
  }
}
