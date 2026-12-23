// Random documents and a seeded generator for the engine's equivalence tests.

export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (n) => Math.floor(next() * n),
    pick: (list) => list[Math.floor(next() * list.length)],
    chance: (p) => next() < p,
  };
}

export function syntheticDoc(r, { sections = 4, unclean = false } = {}) {
  let n = 0;
  const id = () => `s${(n++).toString(36)}`;
  const parts = [];
  for (let s = 0; s < sections; s++) {
    const kind = r.int(9);
    if (kind === 0) {
      parts.push(`  <section data-marble-id="${id()}">
    <h2 data-marble-id="${id()}">Cards &amp; things</h2>
    <article class="card" data-marble-id="${id()}"><h3 data-marble-id="${id()}">One</h3><p data-marble-id="${id()}">Body <b>bold</b> <span data-marble-id="${id()}">tag</span></p></article>
    <article class="card" data-marble-id="${id()}">
      <h3 data-marble-id="${id()}">Two</h3>
      <p>no id here</p>
    </article>
  </section>`);
    } else if (kind === 1) {
      parts.push(`  <table data-marble-id="${id()}">
    <tr data-marble-id="${id()}"><td data-marble-id="${id()}">a</td><td>b</td></tr>
    <tr data-marble-id="${id()}"><td data-marble-id="${id()}">c</td><td data-marble-id="${id()}">d</td></tr>
  </table>
  <table data-marble-id="${id()}"><thead data-marble-id="${id()}"><tr><th>h</th></tr></thead><tbody data-marble-id="${id()}"><tr data-marble-id="${id()}"><td>e</td></tr></tbody></table>`);
    } else if (kind === 2) {
      parts.push(`  <svg viewBox="0 0 10 10" data-marble-id="${id()}"><clipPath id="c"><rect width="5" height="5"/></clipPath><circle data-marble-id="${id()}" r="4"></circle><foreignObject data-marble-id="${id()}"><div data-marble-id="${id()}">fo</div></foreignObject></svg>`);
    } else if (kind === 3) {
      parts.push(`  <ul data-marble-id="${id()}" data-marble-sortable>
    <li data-marble-id="${id()}">first</li>
    <li data-marble-id="${id()}"><span data-marble-id="${id()}">second</span> tail</li>
    <li data-marble-transient><span data-marble-id="${id()}">transient child</span></li>
    <li data-marble-id="">empty id</li>
  </ul>`);
    } else if (kind === 4) {
      parts.push(`  <div data-marble-id="${id()}"><pre data-marble-id="${id()}">
code &lt;here&gt;</pre><textarea data-marble-id="${id()}">a &amp; b</textarea><select data-marble-id="${id()}"><option data-marble-id="${id()}">1</option><option>2</option></select></div>`);
    } else if (kind === 5) {
      parts.push(`  <template data-marble-id="${id()}"><div data-marble-id="${id()}">inside template</div></template>
  <details data-marble-id="${id()}"><summary data-marble-id="${id()}">More</summary><p data-marble-id="${id()}">hidden</p></details>`);
    } else if (kind === 6) {
      parts.push(`  <form data-marble-id="${id()}"><label data-marble-id="${id()}">Name <input name="n" data-marble-id="${id()}"></label><button type="button" data-marble-id="${id()}">Go</button><br><img alt="" src="x.png"></form>`);
    } else if (kind === 7) {
      const dup = `d${s}`;
      parts.push(`  <div data-marble-id="${dup}">dup one</div>
  <div data-marble-id="${id()}"><!-- a comment --><p data-marble-id="${dup}">dup two</p></div>
  <marble-alt data-marble-id="${id()}" data-marble-active="you"><h1 data-marble-id="${id()}" data-marble-alt="you">Yours</h1></marble-alt>`);
    } else {
      parts.push(`  <main data-marble-id="${id()}">
    <p data-marble-id="${id()}">Para with <a href="#" data-marble-id="${id()}">a link</a> and <em data-marble-id="${id()}">em</em>.</p>
    <dl data-marble-id="${id()}"><dt data-marble-id="${id()}">t</dt><dd data-marble-id="${id()}">d</dd></dl>
  </main>`);
    }
  }
  const body = parts.join('\n');
  if (unclean) {
    return `<!doctype html>\n<title>Unclean</title>\n<p data-marble-id="${id()}">no head, no body, <p data-marble-id="${id()}">unclosed\n${body}\n`;
  }
  return `<!doctype html>
<html lang="en" data-marble-id="${id()}">
<head data-marble-id="${id()}">
  <meta charset="utf-8">
  <title data-marble-id="${id()}">Synthetic</title>
  <style data-marble-id="${id()}">.card { color: red; } a > b { margin: 0; }</style>
  <script data-marble-id="${id()}">if (1 < 2) { console.log('</div>'); }</script>
</head>
<body data-marble-id="${id()}">
${body}
  <footer data-marble-id="${id()}">end</footer>
</body>
</html>
`;
}
