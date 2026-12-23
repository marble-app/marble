// The diagrams in docs/HOW-IT-WORKS.md, made from the drawings in docs/diagrams/.
//
// What is added on the way: the fonts, a description for whoever cannot see the
// drawing, and a white sheet behind it, because a page can be white or near black and
// a line drawn in #111 on nothing is invisible on half of them.
//
//   node scripts/figures.js            write docs/figures/*.svg
//   node scripts/figures.js --check    fail if one is out of date

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs', 'figures');

// The paper, and the neutral greys the rest of the documentation is drawn in.
// The documents these come from are set on cream.
const PAPER = '#ffffff';
const GREYS = { '#fafaf7': PAPER, '#f3f1ea': '#f4f4f6', '#eceae1': '#e6e6ea', '#e6e2d8': '#e2e2e5', '#ddd9cf': '#dcdce0' };

// Geist, carried inside each drawing. An SVG shown as a picture may load nothing,
// so one that only names a font is drawn in whatever the reader's machine has.
// The files in docs/fonts/ are cut down to Latin, its punctuation and the arrows.
const FONT = (file) => fs.readFileSync(path.join(ROOT, 'docs/fonts', file)).toString('base64');
export const FACES = () => [['Geist', 'geist.woff2'], ['Geist Mono', 'geist-mono.woff2']]
  .map(([family, file]) => `@font-face { font-family: "${family}"; font-weight: 100 900; src: url(data:font/woff2;base64,${FONT(file)}) format("woff2"); }`)
  .join('\n');

// What that page uses, and where each one comes from. Deliberately short: these
// are the diagrams that explain the mechanism, and a page that carries the
// whole plate is a page nobody finishes.
const FIGURES = [
  {
    out: 'leaving-the-app.svg',
    from: 'docs/diagrams/leaving-the-app.svg',
    alt: 'Two rows. In the first, changing a generated interface means describing the change in words, an agent rewriting the file, and a reload. In the second, the interface and the file are one thing and the change is direct.',
  },
  {
    out: 'one-drag.svg',
    from: 'docs/diagrams/one-drag.svg',
    alt: 'A single drag followed from the pointer, through the carrier and the host, to a byte-range splice in the file and a one-element git diff.',
  },
  {
    out: 'anatomy.svg',
    from: 'docs/diagrams/anatomy.svg',
    alt: 'The layers of a .mrbl file drawn as an exploded stack: one style block, named content, alternatives, behaviour scripts, and the file itself underneath.',
  },
];

function clean(svg, alt) {
  let out = svg
    .replace(/font-family="[^"]*mono[^"]*"/gi, 'font-family="Geist Mono, ui-monospace, Menlo, monospace"')
    .replace(/font-family="Inter[^"]*"/g, 'font-family="Geist, -apple-system, system-ui, sans-serif"')
    .replace(/#[0-9a-f]{6}\b/gi, (c) => GREYS[c.toLowerCase()] ?? c)
    // Addressability belongs to a document being edited, not to a picture.
    .replace(/\s+data-marble-[\w-]+(="[^"]*")?/g, '')
    // Re-title for the destination, and guarantee there is one.
    .replace(/\s+aria-label="[^"]*"/g, '')
    .replace(/<svg\b/, `<svg role="img" aria-label="${alt.replace(/"/g, '&quot;')}"`)
    .replace(/\s+role="img"(?=[\s\S]*?role="img")/, '');

  // A background, unless the drawing already paints its own. Inserted as the
  // first child so everything else lands on top of it.
  const [, , w, h] = out.match(/viewBox="([^"]*)"/)[1].split(' ');
  const paintsOwn = new RegExp(`<rect width="${w}" height="${h}"[^>]*fill="#f`).test(out);
  const paper = paintsOwn ? '' : `\n  <rect width="100%" height="100%" fill="${PAPER}"/>`;
  out = out.replace(/>/, `>\n  <style>${FACES()}\ntext { text-rendering: geometricPrecision; }</style>${paper}`);

  // Trim the document's indentation so the file does not arrive pre-nested.
  const lines = out.split('\n');
  const indent = Math.min(
    ...lines.slice(1).filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length),
  );
  return `${lines.map((l, i) => (i ? l.slice(indent) : l)).join('\n').trimEnd()}\n`;
}

export function build() {
  return FIGURES.map((spec) => {
    const source = fs.readFileSync(path.join(ROOT, spec.from), 'utf8');
    return { out: spec.out, svg: clean(source.trim(), spec.alt) };
  });
}

export function main(argv = []) {
  const check = argv.includes('--check');
  const built = build();
  const stale = [];

  for (const { out, svg } of built) {
    const file = path.join(OUT, out);
    const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
    if (existing === svg) continue;

    if (check) {
      stale.push(`docs/figures/${out} ${existing === null ? 'is missing' : 'is out of date'}`);
      continue;
    }
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(file, svg);
    console.log(`  docs/figures/${out}  ${svg.length} bytes`);
  }

  if (check) {
    if (!stale.length) {
      console.log('[marble] figures match the drawings they came from');
      return 0;
    }
    for (const line of stale) console.error(`[marble] ${line}`);
    console.error('[marble] run: node scripts/figures.js');
    return 1;
  }
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
