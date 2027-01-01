#!/usr/bin/env node
// Bundles lib/records (expr, decl, core … runtime) into one script a document carries:
// lib/records/marble-records.js. Each module keeps its own scope; nothing is
// renamed, so a stack trace reads like the source.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../lib/records');
const ORDER = ['decl', 'expr', 'as', 'source', 'core', 'place', 'fill', 'link', 'parts', 'look', 'tools', 'select', 'ease', 'fit', 'box', 'type', 'reflow', 'shape', 'words', 'drawing', 'preview', 'diff', 'marks', 'together', 'panels', 'links', 'files', 'carry', 'runtime'];
const PAGE = new Set(['fill', 'select', 'ease', 'fit', 'box', 'type', 'reflow', 'shape', 'words', 'drawing', 'preview', 'diff', 'marks', 'together', 'panels', 'links', 'files', 'carry', 'runtime']); // only a page that runs the runtime needs these

const HANDS = new Map();
function transform(name, src) {
  const exported = [];
  src = src.replace(/^import\s*\{([^}]+)\}\s*from\s*'\.\/(\w+)\.js';?\s*$/gm, (_, names, mod) => {
    const parts = names.split(',').map((x) => x.trim()).filter(Boolean).map((x) => { const [a, b] = x.split(/\s+as\s+/); if (HANDS.has(mod) && !HANDS.get(mod).has(a)) throw new Error(`${name}.js asks ${mod}.js for ${a}, which it does not export on a line of its own`); return b ? `${a}: ${b}` : a; });
    return `const { ${parts.join(', ')} } = __m_${mod};`;
  });
  src = src.replace(/^export\s+(async\s+)?function\s+(\w+)/gm, (_, a, n) => { exported.push(n); return `${a || ''}function ${n}`; });
  src = src.replace(/^export\s+(const|let|class)\s+(\w+)/gm, (_, k, n) => { exported.push(n); return `${k} ${n}`; });
  src = src.replace(/^export\s*\{([^}]+)\};?\s*$/gm, (_, names) => { for (const x of names.split(',').map((y) => y.trim()).filter(Boolean)) { const [a, b] = x.split(/\s+as\s+/); exported.push(b ? `${b}: ${a}` : a); } return ''; });
  // Every name a module asks another for has to be one that it hands out: a page
  // would read `undefined` and say nothing.
  HANDS.set(name, new Set(exported.map((x) => x.split(':')[0])));
  return `const __m_${name} = (() => {\n${src}\nreturn { ${exported.join(', ')} };\n})();`;
}

const pkg = JSON.parse(fs.readFileSync(path.join(DIR, '../../package.json'), 'utf8'));
// Whole-line comments go (the source keeps them), and anything that would end
// an inline <script> early is escaped, so the bundle can sit inside a document.
const strip = (src) => src.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
const bundle = (names) => names.map((n) => transform(n, strip(fs.readFileSync(path.join(DIR, `${n}.js`), 'utf8'))))
  .join('\n\n')
  .replace(/<\/(script)/gi, '<\\/$1')
  .replace(/<!--/g, '<\\!--');
const out = `// Marble records runtime ${'2'} (marble ${pkg.version}). Built by scripts/build-records.js from lib/records; edit those.\n(() => {\nif (window.marbleRecords) return;\n${bundle(ORDER)}\n__m_runtime.start(window);\n})();\n`;
// A page gets this put into it by whatever makes the page, often with a plain
// `html.replace(mark, runtime)`, where these mean something else, and always in
// a <script>, which the last two would end.
const unsafe = out.match(/.{0,40}(?:\$[&`'$]|<\/script|<!--).{0,20}/i);
if (unsafe) throw new Error(`the bundle cannot be put into a page as it is: ${unsafe[0]}`);
fs.writeFileSync(path.join(DIR, 'marble-records.js'), out);
console.log(`lib/records/marble-records.js: ${out.length} bytes`);

// The same copy and paste for a host's own tools, without the runtime: it
// wires nothing and starts nothing, and gives window.marbleParts
// ({ copy, paste, inspect, … } from tools.js). A host loads it when someone
// copies or pastes; a paste that needs the runtime brings it into the file.
const tools = `// Marble parts tools (marble ${pkg.version}). Built by scripts/build-records.js from lib/records; edit those.\n(() => {\nif (window.marbleParts) return;\n${bundle(ORDER.filter((n) => !PAGE.has(n)))}\nwindow.marbleParts = __m_tools.partsTools(window);\n})();\n`;
fs.writeFileSync(path.join(DIR, 'marble-parts.js'), tools);
console.log(`lib/records/marble-parts.js: ${tools.length} bytes`);

// Fitting alone, for a page that shows a part and runs nothing else.
const ease = `// Marble easing (marble ${pkg.version}). Built by scripts/build-records.js from lib/records; edit those.\n(() => {\nif (window.marbleRecords || window.marbleEase) return;\n${bundle(['ease'])}\nwindow.marbleEase = __m_ease.easer(window);\n})();\n`;
fs.writeFileSync(path.join(DIR, 'marble-ease.js'), ease);
console.log(`lib/records/marble-ease.js: ${ease.length} bytes`);

// The people layer alone, for a host to put into pages that carry no runtime.
const PEOPLE = ['decl', 'expr', 'as', 'source', 'core', 'place', 'shape', 'words', 'drawing', 'preview', 'diff', 'marks', 'together', 'panels', 'people'];
const people = `// Marble people layer (marble ${pkg.version}). Built by scripts/build-records.js from lib/records; edit those.\n(() => {\nif (window.marblePeople || window.marbleRecords?.people) return;\n${bundle(PEOPLE)}\n__m_people.people(window);\n})();\n`;
fs.writeFileSync(path.join(DIR, 'marble-people.js'), people);
console.log(`lib/records/marble-people.js: ${people.length} bytes`);

// The primer is also the skill's page on the language, so an agent that has the
// skill has the whole of it (test/package.test.js holds the two together).
fs.writeFileSync(path.join(DIR, '../../skills/build-in-marble/language.md'), fs.readFileSync(path.join(DIR, 'PRIMER.md'), 'utf8'));
