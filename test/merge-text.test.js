// mergeText: the character-level three-way merge the host settles concurrent
// setText with, and the page copies verbatim for local typing.

import test from 'node:test';
import assert from 'node:assert/strict';

import { openDocument } from '../server/engine.js';
import { rebaseBoth } from '../server/both.js';
import { missedIn, ownIn } from '../server/ledger.js';
import { textOfElement } from '../server/sync.js';
import { diffText, mergeOver, mergeText } from '../server/merge-text.js';
import { rng } from './helpers/engine-docs.js';

const clean = (base, ours, theirs, text) => assert.deepEqual(mergeText(base, ours, theirs), { text, clean: true });
const overlap = (base, ours, theirs) => assert.equal(mergeText(base, ours, theirs).clean, false);

test('one side changed: that side', () => {
  clean('abc', 'abc', 'abXc', 'abXc');
  clean('abc', 'aYbc', 'abc', 'aYbc');
  clean('abc', 'same', 'same', 'same');
  clean('', 'typed', '', 'typed');
});

test('disjoint edits both apply', () => {
  clean('Hello world', 'Hello brave world', 'Hello world!', 'Hello brave world!');
  clean('the cat sat', 'the dog sat', 'the cat sat down', 'the dog sat down');
  clean('the cat sat', 'the cats sat', 'the cat sits', 'the cats sits');
  clean('go to the shop', 'go to the big shop', 'go to the shop now', 'go to the big shop now');
});

test('a prefix by one side and a suffix by the other', () => {
  clean('hello', 'Oh, hello', 'hello there', 'Oh, hello there');
  clean('hello', 'hello there', 'Oh, hello', 'Oh, hello there');
  clean('one two', 'one, two', 'one two!', 'one, two!');
});

test('a kept letter inside a rewritten word does not double the word', () => {
  // Myers keeps the "o" of "zero"; folded and trimmed, both sides insert "zero ".
  clean('one', 'zero one!', 'zero one', 'zero one!');
  clean('one', 'zero one', 'zero one!', 'zero one!');
  clean('one two', 'one two three', 'one two three', 'one two three');
  clean('one', 'zero one', 'zero one', 'zero one');
  clean('cat', 'a cat', 'a cat sat', 'a cat sat');
});

test('the same word inserted at the same place by both is inserted once', () => {
  clean('a b', 'a big b', 'a big b.', 'a big b.');
  clean('x y', 'x new y', 'x new y', 'x new y');
});

test('one word rewritten by both sides is an overlap, not an interleave of letters', () => {
  overlap(' Q3x00040Z 00045Z', ' Q3x0 Q0x00048Z 0040Z 00045Z', ' Q3 Q1x00083Z 0Z 00045Z');
  clean('colour', 'color', 'colours?', 'colors?');
  // Edits that only touch inside a word overlap.
  overlap('Q2 Q0x00082Z 84Z', 'Q2 Q0x00082 Q3x00070Z Z 84Z', 'Q2 Q0x000 Q1x00084Z 84Z');
  overlap('abcdef', 'abcXdef', 'abYYef');
  // Opposite ends of one word still merge.
  clean('cat', 'cats', 'Cat', 'Cats');
  clean('walk', 'walked', 'sidewalk', 'sidewalked');
});

test('text without spaces merges per character', () => {
  clean('我们今天去公园', '我们明天去公园', '我们今天去公园玩', '我们明天去公园玩');
  overlap('我们今天去公园', '我们明天去公园', '我们昨天去公园');
});

test('insertions at one point: theirs first, then ours, and clean', () => {
  clean('ab', 'aOb', 'aTb', 'aTOb');
  clean('', 'ours', 'theirs', 'theirsours');
  clean('x', 'yx', 'xz', 'yxz');
});

test('overlapping changes are not clean, and the text takes ours there', () => {
  overlap('abc', 'aXc', 'aYc');
  assert.deepEqual(mergeText('abc', 'aXc', 'aYc'), { text: 'aXc', clean: false });
  overlap('the cat sat', 'the dog sat', 'the cow sat');
  overlap('the cat sat', 'the sat', 'the cot sat');
  // An insertion at the start of what the other side replaced overlaps it.
  overlap('one', 'zero one', 'two');
  // At its end it does not.
  clean('one', 'one!', 'two', 'two!');
});

test('surrogate pairs are never split', () => {
  const r = mergeText('a😀b', 'a😁b', 'a😀b!');
  assert.deepEqual(r, { text: 'a😁b!', clean: true });
  for (const [, , bs, be] of diffText('x😀y', 'x😁y')) assert.ok(be - bs >= 2);
});

test('diffText reconstructs its target; merging against an unchanged side is that side', () => {
  const r = rng(77);
  const alphabet = ['a', 'b', ' ', 'c', '😀', '.', '\n'];
  const text = () => Array.from({ length: r.int(16) }, () => r.pick(alphabet)).join('');
  for (let t = 0; t < 20_000; t++) {
    const a = text();
    const b = text();
    let out = '';
    let pos = 0;
    for (const [as, ae, bs, be] of diffText(a, b)) {
      assert.ok(as >= pos, 'hunks in order');
      out += a.slice(pos, as) + b.slice(bs, be);
      pos = ae;
    }
    out += a.slice(pos);
    assert.equal(out, b);
    assert.deepEqual(mergeText(a, b, a), { text: b, clean: true });
    assert.deepEqual(mergeText(a, a, b), { text: b, clean: true });
    // Deterministic and symmetric in cleanliness.
    const c = text();
    assert.deepEqual(mergeText(a, b, c), mergeText(a, b, c));
    assert.equal(mergeText(a, b, c).clean, mergeText(a, c, b).clean);
  }
});

test('100 KB texts merge without blowing up', () => {
  const r = rng(5);
  const big = Array.from({ length: 100_000 }, () => r.pick(['a', 'b', 'c', ' '])).join('');
  const ours = `${big.slice(0, 20_000)}OURS${big.slice(20_000)}`;
  const theirs = `${big.slice(0, 80_000)}${big.slice(80_010)}`;
  let t = Date.now();
  assert.deepEqual(mergeText(big, ours, theirs), { text: `${big.slice(0, 20_000)}OURS${big.slice(20_000, 80_000)}${big.slice(80_010)}`, clean: true });
  assert.ok(Date.now() - t < 1000);
  // Unrelated texts: bounded work, a coarse (unclean) answer, quickly.
  const other = () => Array.from({ length: 100_000 }, () => r.pick(['a', 'b', 'c', ' '])).join('');
  t = Date.now();
  const res = mergeText(big, other(), other());
  assert.equal(res.clean, false);
  assert.ok(Date.now() - t < 3000, `took ${Date.now() - t} ms`);
});

test('the file stands alone (the page inlines it)', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../server/merge-text.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /^\s*import\s/m);
  assert.doesNotMatch(src, /\brequire\(/);
});

test('where somebody was typing says what a diff has to guess', () => {
  const m = (base, ours, theirs, run, theirRun) => { const { text, clean, run: at } = mergeText(base, ours, theirs, run, theirRun); assert.equal(clean, true); return [text, at]; };
  // The first letters of two words begun at one place: theirs, then ours.
  assert.deepEqual(m('milk', 'smilk', 'smilk', [0, 1], [0, 1]), ['ssmilk', [1, 2]]);
  // Going on with a word that somebody has put theirs behind.
  assert.deepEqual(m('oat milk', 'oats milk', 'oat eggs milk', [0, 4]), ['oats eggs milk', [0, 4]]);
  assert.deepEqual(m('a milk', 'aa milk', 'aab milk', [0, 2], [1, 3]), ['aaab milk', [0, 2]]);
  // Taken back with the delete key, and written over.
  assert.deepEqual(m('aaa bbb', 'aa bbb', 'aaa bbb!', [2, 2]), ['aa bbb!', [2, 2]]);
  assert.deepEqual(m('one two', 'one 2', 'so one two', [4, 5]), ['so one 2', [7, 8]]);
  // A first letter taken back for another, and the space behind a word becoming
  // the next letter, where somebody else has begun to write in front of it.
  assert.deepEqual(m('it.a', 'it.b', 'it. Theya', [3, 4], [3, 8]), ['it. Theyb', [8, 9]]);
  assert.deepEqual(m('it.\u00a0', 'it. Le', 'it. T\u00a0', [3, 6], [3, 5]), ['it. T Le', [5, 8]]);
  assert.deepEqual(m('it.a', 'it. Theya', 'it.b', [3, 8], [3, 4]), ['it. Theyb', [3, 8]]);
  // Nothing of ours in it: only the caret moves.
  assert.deepEqual(m('milk', 'milk', 'oat milk', [4, 4]), ['oat milk', [8, 8]]);
});

// People typing whole words into one line, a letter at a time, each hearing the
// others late and in the host's order: the page's half as runtime/marble.js does
// it, and the host's own. Every word comes out whole and every copy the same.
test('300 lines written by three or four people at once: every word whole, every copy the same', () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const r = rng(seed), n = 3 + (seed % 2), said = [];
    const file = openDocument('<!doctype html><html data-marble-id="h"><body data-marble-id="b"><p data-marble-id="p">milk and eggs</p></body></html>');
    const log = { v: 0, entries: [] }, now = () => textOfElement(file, 'p');
    // `ops` are not sent yet, one for each run of typing; `out` are, a batch each.
    const people = Array.from({ length: n }, (_, k) => ({ k, client: `c${k}`, doc: now(), text: now(), run: null, ops: [], out: [], v: 0, word: '', caret: 0 }));
    const op = (p) => ({ type: 'setText', id: 'p', text: p.text, run: [...p.run] });
    const keep = (p) => { if (!p.dirty) return; p.dirty = false; const last = p.ops.at(-1); if (last?.run[0] === p.run[0] && p.goesOn) p.ops.pop(); p.ops.push(op(p)); p.goesOn = true; };
    const send = (p) => { keep(p); if (p.ops.length) p.out.push({ ops: p.ops.splice(0), base: p.v, v: 0 }); p.goesOn = false; };
    const land = (p) => {
      const b = p.out[0]; if (!b || b.v) return; // the one before has been answered, and heard
      for (const o of b.ops) { Object.assign(o, o.came && { text: o.came.text, run: o.came.run }); delete o.came; o.on = p.v; }
      const mine = (e) => e.client === p.client;
      const next = rebaseBoth(file, b.ops, { client: p.client, by: 'person', batch: `${p.k}-${log.v}`, concurrent: missedIn(log, b.base, (e) => !mine(e)), own: ownIn(log, b.base, mine) });
      log.entries.push(JSON.parse(JSON.stringify({ v: log.v += 1, client: p.client, ops: next.ops, record: next.record, own: next.own })));
      b.v = log.v; assert.equal(next.sides.length, 0, `seed ${seed}: ${JSON.stringify(next.sides)}`);
    };
    const hear = (p) => {
      const e = log.entries[p.v]; if (!e) return;
      p.v += 1;
      const w = e.ops.at(-1);
      if (e.client === p.client) { const b = p.out.shift(), o = b.ops.at(-1); assert.equal((o.came ?? o).text, w.text, `seed ${seed}: the page had worked out what the host would say`); p.doc = w.text; return; }
      keep(p);
      for (const x of e.ops) {
        let chain = [{ before: p.doc, after: x.text, run: x.run }];
        const over = (t, run) => { const m = mergeOver(chain, t, run); assert.ok(m.clean, `seed ${seed}`); chain = m.chain; return m; };
        for (const o of p.out.flatMap((b) => b.ops)) o.came = over((o.came ?? o).text, (o.came ?? o).run);
        for (const o of p.ops) Object.assign(o, (({ text, run }) => ({ text, run }))(over(o.text, o.run)));
        const m = over(p.text, p.run ?? [p.caret, p.caret]);
        p.text = m.text; p.caret = m.run[1]; if (p.run) p.run = m.run; p.doc = x.text;
      }
    };
    const type = (p) => {
      if (!p.word) {
        if (said.length >= 8) return;
        keep(p); p.goesOn = false;
        p.caret = r.pick([0, ...[...p.text.matchAll(/ /g)].map((x) => x.index + 1)]); p.run = null;
        p.word = `${r.pick(['the', 'tea', 'to'])}${'wxyz'[p.k]}${said.length} `; said.push(p.word.trim());
      }
      const c = p.word[0]; p.word = p.word.slice(1);
      p.text = p.text.slice(0, p.caret) + c + p.text.slice(p.caret);
      p.run = [p.run ? p.run[0] : p.caret, p.caret + 1]; p.caret += 1; p.dirty = true;
    };
    for (let i = 0; i < 300; i += 1) r.pick([type, type, send, land, hear, hear])(people[Math.floor(r.next() * n)]);
    for (const p of people) { while (p.word) type(p); send(p); }
    while (people.some((p) => p.out.length)) for (const p of people) { land(p); while (p.v < log.v) hear(p); }
    for (const p of people) { while (p.v < log.v) hear(p); assert.equal(p.text, now(), `seed ${seed}`); }
    for (const w of said) assert.ok(now().split(' ').includes(w), `seed ${seed}: "${w}" in "${now()}"`);
  }
});

// The same in a line with bold in it. There nobody's letters come in while they
// are in the line: the page keeps what others did until they leave, says which
// versions it has not shown, and goes on sending its own. The host has to put
// every key of everybody's in one line all the same.
test('300 lines with bold in them, written by two to four people at once: every word whole, the bold where it was', () => {
  const inner = (d) => { const n = d.node('p'); return d.read(n.te, n.es); };
  const plain = (h) => h.replace(/<[^>]*>/g, '');
  for (let seed = 1; seed <= 300; seed += 1) {
    const r = rng(seed), n = 2 + (seed % 3), said = [];
    const file = openDocument('<!doctype html><html data-marble-id="h"><body data-marble-id="b"><p data-marble-id="p">milk <b>and rice</b> with eggs</p></body></html>');
    const log = { v: 0, entries: [] };
    const people = Array.from({ length: n }, (_, k) => ({ k, client: `c${k}`, html: inner(file), run: null, ops: [], out: null, v: 0, from: 0, word: '', caret: 0, words: 0 }));
    // Letters to a place in the markup: before whatever tags stand there.
    const place = (html, at) => { let i = 0; for (let k = 0; k < at; i += 1) { if (html[i] === '<') i = html.indexOf('>', i); else k += 1; } return i; };
    // A space at the end is kept from closing up until a letter follows it, and
    // now and then a wrong letter is typed first, sent perhaps, and written over.
    const put = (p, c, over) => { const i = place(p.html, p.caret); p.html = p.html.slice(0, i - over) + c + p.html.slice(i); p.caret += 1 - over; p.run = [Math.min(p.run[0], p.caret), p.caret]; p.dirty = true; };
    const type = (p, c) => {
      const end = p.caret === plain(p.html).length, hard = p.html[place(p.html, p.caret) - 1] === '\u00a0' && p.html.endsWith('\u00a0');
      if (c === ' ' && end) return put(p, '\u00a0', 0);
      if (hard && end) { put(p, ' ', 1); }
      if (r.int(5) === 0) { put(p, '~', 0); if (r.int(2)) keep(p); return put(p, c, 1); }
      return put(p, c, 0);
    };
    const keep = (p) => { if (p.dirty) p.ops.push({ type: 'setInner', id: 'p', html: p.html, run: [...p.run] }); p.dirty = false; };
    const send = (p) => {
      keep(p);
      if (p.out || !p.ops.length) return;
      const unseen = {};
      for (const e of log.entries.slice(p.from, p.v)) if (e.client !== p.client) unseen[e.v] = e.ops.map((_, i) => i);
      p.out = { ops: p.ops.splice(0), base: p.v, unseen, v: 0 };
    };
    const land = (p) => {
      const b = p.out; if (!b || b.v) return;
      const mine = (e) => e.client === p.client, whose = (e) => !mine(e);
      const next = rebaseBoth(file, b.ops, { client: p.client, by: 'person', batch: `${p.k}-${log.v}`, concurrent: missedIn(log, b.base, whose, b.unseen), own: ownIn(log, b.base, mine, b.unseen) });
      assert.equal(next.sides.length, 0, `seed ${seed}: ${JSON.stringify(next.sides)}`);
      if (!next.ops.length) { p.out = null; return; }
      log.entries.push(JSON.parse(JSON.stringify({ v: log.v += 1, client: p.client, ops: next.ops, record: next.record, own: next.own })));
      b.v = log.v;
    };
    const hear = (p) => { if (p.v < log.v) p.v += 1; if (p.out?.v && p.out.v <= p.v) p.out = null; };
    // In the line, with what the host had then; and out of it, once all is sent.
    const enter = (p) => {
      if (p.dirty || p.out || p.ops.length || p.v !== log.v) return;
      p.html = inner(file).replaceAll('&nbsp;', '\u00a0'); p.from = p.v;
      const text = plain(p.html), spots = [...text.matchAll(/(?<= )(?=\S)|$/g)].map((m) => m.index);
      p.caret = r.pick(spots); p.run = [p.caret, p.caret];
      const w = `${'abcd'[p.k]}${String.fromCharCode(97 + r.int(26))}${'xyzw'[p.words % 4].repeat(1 + r.int(5))}`;
      said.push(w); p.words += 1; p.word = p.caret === text.length ? ` ${w}` : `${w} `;
    };
    for (let step = 0; step < 260; step += 1) {
      const p = r.pick(people), what = r.int(10);
      if (what < 4) { if (p.word) { type(p, p.word[0]); p.word = p.word.slice(1); if (r.int(3) === 0) keep(p); } else if (p.words < 3) enter(p); }
      else if (what < 6) send(p); else if (what < 8) land(p); else hear(p);
    }
    for (let i = 0; i < 400 && people.some((p) => p.word || p.dirty || p.ops.length || p.out || p.v < log.v); i += 1) for (const p of people) { while (p.word) { type(p, p.word[0]); p.word = p.word.slice(1); } send(p); land(p); hear(p); }
    const html = inner(file).replaceAll('&nbsp;', '\u00a0'), text = plain(html);
    assert.deepEqual(text.split(/\s+/).filter(Boolean).sort(), [...said, 'milk', 'and', 'rice', 'with', 'eggs'].sort(), `seed ${seed}: ${html}`);
    assert.match(html, /<b>[^<]*and[^<]*rice[^<]*<\/b>/, `seed ${seed}: ${html}`);
  }
});
