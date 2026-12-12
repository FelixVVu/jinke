import { cp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
const base = process.env.VITE_BASE || '/jinke/';
await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
await mkdir('dist/web/src', { recursive: true });
await mkdir('dist/data', { recursive: true });
let html = await readFile('index.html', 'utf8');
html = html.replaceAll('%BASE%', base);
await writeFile('dist/index.html', html);
await cp('runtime-config.js', 'dist/runtime-config.js');
await cp('web/src', 'dist/web/src', { recursive: true });
await cp('web/public/data', 'dist/data', { recursive: true });
// The separate Pages mirror never serves the restricted review directory.
// Also omit the reviewed provider IDs and POI bindings embedded in its modules.
if (process.env.GITHUB_WORKFLOW === 'Deploy web to GitHub Pages') {
  const dir = 'dist/web/src/company-access/';
  const aliases = await readFile(dir + 'aliases.js', 'utf8');
  const normalize = aliases.split('\n').find(line => line.startsWith('export const normalizeSearch='));
  if (!normalize) throw Error('Missing search normalizer');
  await writeFile(dir + 'aliases.js', normalize + '\nexport const reviewedAliases=[],aliasTerms=()=>[];\n');
  await writeFile(dir + 'priority-evidence.js', 'export const priorityEvidence=[],priorityEvidenceFor=()=>undefined;\n');
  await writeFile(dir + 'identity-audit.js', 'export const identityAudit=()=>({}),relationshipSearchTerms=()=>[],auditGroup=()=>null;\n');
}
console.log(`Built static site to dist with base ${base}`);
