// Produit les exemples PDF des documents du Fonds d'avenir à partir d'un fichier de données FICTIVES.
// Usage : node outils/avenir/exemples.mjs outils/avenir/exemples-donnees.json <dossier de sortie>
// (exemples-donnees.json : données FICTIVES, dates cohérentes, noms inventés ; produites depuis une base d'essai puis anonymisées)
// Le même code de mise en page que l'application (components/avenir/documents.ts) est transpilé à la volée (sans service
// externe), puis Chrome sans écran imprime chaque page en PDF (« Imprimer ou enregistrer en PDF » de l'application).
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, resolve, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const racine = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(join(racine, 'package.json'));
const ts = require('typescript');
const [, , fichier, sortie] = process.argv;
if (!fichier || !sortie) { console.error('Usage : node outils/avenir/exemples.mjs <donnees.json> <sortie>'); process.exit(2); }

const tmp = mkdtempSync(join(tmpdir(), 'avenir-docs-'));
const transpiler = (src, dest, remplacer = []) => {
  let code = ts.transpileModule(readFileSync(join(racine, src), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
  for (const [a, b] of remplacer) code = code.split(a).join(b);
  writeFileSync(join(tmp, dest), code);
};
transpiler('components/bo/engagement/outils.ts', 'outils.mjs');
transpiler('components/avenir/documents.ts', 'documents.mjs', [["'../bo/engagement/outils'", "'./outils.mjs'"]]);
const { htmlAvenir } = await import(pathToFileURL(join(tmp, 'documents.mjs')).href);

const publicDir = join(racine, 'public');
const chrome = process.env.CHROME || '/usr/bin/google-chrome';
mkdirSync(sortie, { recursive: true });
const docs = JSON.parse(readFileSync(fichier, 'utf8'));
for (const { nom, nature, donnees, titre } of docs) {
  // polices et monogramme de la maison, lus depuis public/
  const html = htmlAvenir(nature, donnees, titre)
    .replaceAll('url("/polices/', `url("file://${publicDir}/polices/`)
    .replaceAll('src="/img/', `src="file://${publicDir}/img/`);
  const h = join(tmp, `${nom}.html`);
  writeFileSync(h, html);
  writeFileSync(join(sortie, `${nom}.html`), html);
  execFileSync(chrome, ['--headless=new', '--no-sandbox', '--disable-gpu', '--no-pdf-header-footer', '--allow-file-access-from-files',
    `--print-to-pdf=${join(sortie, `${nom}.pdf`)}`, pathToFileURL(h).href], { stdio: 'ignore' });
  console.log(`${nom}.pdf`);
}
