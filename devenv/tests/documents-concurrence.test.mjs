// PV-17 (plan B1-QA, QA-L-c) : remplacement et suppression simultanés d'un
// même fichier suivi du bucket `documents`, par deux comptes habilités (patron
// et consultant), sur le vrai Storage local. Douze essais ; l'issue de chaque
// essai est relue dans la base et le stockage. Attendu : jamais d'erreur
// serveur, un état final cohérent (fichier absent, ou présent avec le contenu
// remplacé), jamais l'ancien contenu après un remplacement réussi ni un objet
// sans ligne laissé par le remplacement. La répartition des issues est
// rapportée (diagnostic), sans état imposé.
//
// Base locale seulement. Fichiers et lignes d'essai marqués, retirés à la fin.
import { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { connecter, testComportement as test } from './outils.mjs';
import { atelierDocuments, PDF, AUTRE, TYPE } from './atelier-documents.mjs';

const at = atelierDocuments('essai-pv17');
const c = {};
const ESSAIS = 12;

before(async () => {
  for (const cle of ['consultant', 'patron_alpha']) c[cle] = await connecter(cle);
});
after(() => at.nettoyer());

test('PV-17 : remplacement (patron) et suppression (consultant) lancés ensemble, douze fois : aucune erreur serveur, état final cohérent, répartition des issues relevée', async (t) => {
  const issues = {};
  for (let i = 0; i < ESSAIS; i += 1) {
    const { chemin } = await at.fichierSuivi();
    const [rempl, suppr] = await Promise.all([
      c.patron_alpha.storage.from('documents').update(chemin, AUTRE, TYPE),
      c.consultant.storage.from('documents').remove([chemin]),
    ]);
    for (const e of [rempl.error, suppr.error].filter(Boolean)) {
      assert.ok(!(Number(e.status || e.statusCode) >= 500), `aucune erreur serveur (essai ${i + 1}) : ${JSON.stringify(e)}`);
    }
    const remplace = rempl.error === null;
    const supprime = (suppr.data || []).length === 1;
    const present = at.existe(chemin);
    const corps = present ? await at.contenu(chemin) : null;
    if (present) assert.deepEqual(corps, remplace ? AUTRE : PDF, `essai ${i + 1} : contenu cohérent avec l'issue du remplacement`);
    if (supprime && present) assert.ok(remplace, `essai ${i + 1} : un fichier encore là après une suppression rendue ne peut venir que du remplacement`);
    if (!present) assert.ok(supprime || !remplace, `essai ${i + 1} : fichier absent sans suppression rendue`);
    const cle = `${remplace ? 'remplace' : 'remplacement_refuse'}+${supprime ? 'supprime' : 'suppression_vide'}=>${present ? 'present' : 'absent'}`;
    issues[cle] = (issues[cle] || 0) + 1;
  }
  t.diagnostic(`PV-17 ${JSON.stringify(issues)}`);
  console.log(`PV-17 ${JSON.stringify(issues)}`);
  assert.equal(Object.values(issues).reduce((a, b) => a + b, 0), ESSAIS);
});
