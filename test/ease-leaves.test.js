// What easing leaves as it was written: words cut with an ellipsis, tooltips
// nobody sees yet, a line a stylesheet draws, a drawing with a few small marks.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { chromium } from 'playwright';

let browser, RT;
before(async () => { RT = await fs.readFile(new URL('../lib/records/marble-records.js', import.meta.url), 'utf8'); browser = await chromium.launch(); });
after(async () => { await browser?.close(); });
const part = (id, cls, body) => `<section style="width:${id === 'map' ? 600 : 420}px"><div class="${cls}" data-marble-id="${id}" data-marble-part="a { n: number }">${body}</div></section>`;
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;font:16px/1.4 sans-serif}
.mini{display:grid;grid-template-columns:48px 1fr auto;gap:12px} .mini div{min-width:0} .mini b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis} .art{height:48px;background:#aaa}
.chart{display:grid;grid-template-columns:repeat(16,1fr);gap:4px;height:120px} .bar{position:relative;background:#48c} .tip{position:absolute;bottom:100%;left:0;white-space:nowrap;visibility:hidden}
.line{display:flex;gap:8px} .line button{position:relative} .line button::after{content:"";position:absolute;right:-180px;width:15px;height:4px;background:red}
.cards{display:grid;grid-template-columns:repeat(4,1fr);gap:10px} .cards p{margin:0;white-space:nowrap} svg text{font-size:11px}</style></head><body data-marble-id="body">
${part('mini', 'mini', '<div class="art"></div><div><b>A very long song title that goes on and on, and then on some more</b>Artist</div><div><button>Play</button></div>')}
${part('chart', 'chart', Array.from({ length: 16 }, (_, i) => `<div class="bar"><span class="tip">Week ${i + 1}: 1,200 steps walked</span></div>`).join(''))}
${part('line', 'line', '<span>09:00</span><span>A start with a few words</span><button>Open</button>')}
${part('map', '', '<svg viewBox="0 0 800 300" width="100%"><text x="20" y="40">Harbour</text><text x="700" y="280">North gate</text><text x="300" y="100" style="font-size:8px">tiny</text></svg>')}
${part('cards', 'cards', '<p>One thing and another here</p><p>Two things and another one</p><p>Three more words to say</p><p>Four of them at last now</p>')}
</body></html>`;
test('what was meant is left, and what does not fit is told', async () => {
  const page = await browser.newPage({ viewport: { width: 900, height: 1200 } });
  await page.route('http://x.test/', (r) => r.fulfill({ contentType: 'text/html', body: PAGE.replace('</body>', () => `<script>${RT}</script></body>`) })); await page.goto('http://x.test/'); await page.waitForTimeout(500);
  const eased = await page.evaluate(() => marbleRecords.fit.eased().map((x) => [x.el.closest('[data-marble-part]').getAttribute('data-marble-id'), x.why]));
  assert.deepEqual([...new Set(eased.map(([id]) => id))], ['cards']); assert.match(eased.find(([, w]) => w)[1], /^p “.+” did not fit$/);
  await page.close();
});
