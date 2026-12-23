// mergeText: the character-level three-way merge the host settles concurrent
// setText with, and the page copies verbatim for local typing.

import test from 'node:test';
import assert from 'node:assert/strict';

import { diffText, mergeText } from '../server/merge-text.js';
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
