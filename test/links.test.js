// A copy that stays in step with what it came from: one word on it says so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../lib/records/node.js';

const page = (body) => `<!doctype html><html><body data-marble-id="b">${body}</body></html>`;
const bill = (id, title, amount, by = 'maya') => `<li data-marble-id="${id}" data-marble-key="${id}" data-marble-part="bill { title: words; amount: money; paid-by: ref person }" data-amount="${amount}" data-paid-by="${by}"><span data-marble-id="${id}t" data-marble-field="title">${title}</span><input data-marble-id="${id}a" type="number" data-marble-field="amount"><select data-marble-id="${id}p" data-marble-field="paid-by"></select></li>`;
const person = (id, name) => `<li data-marble-id="${id}" data-marble-key="${id}" data-marble-part="person { name: words }"><b data-marble-id="${id}n" data-marble-field="name">${name}</b></li>`;
const HOME = page(`<section data-marble-id="home" data-marble-part="home { budget: money; tax: number; bills: list of bill; people: list of person; spent: calc(sum(bills.amount)); left: calc(budget - spent); must: budget >= 100 'The budget is at least 100' }" data-budget="3000" data-tax="2">
<input data-marble-id="bud" type="number" data-marble-field="budget"><output data-marble-id="left" data-marble-field="left"></output>
<ul data-marble-id="bills" data-marble-field="bills">${bill('rent', 'Rent', 1800)}${bill('power', 'Power', 90, 'sam')}${bill('water', 'Water', 40)}</ul>
<ul data-marble-id="people" data-marble-field="people">${person('maya', 'Maya')}${person('sam', 'Sam')}</ul></section>`);
const copyTo = (ids, way = 'with') => {
  const m = M.modelOf(HOME), els = [].concat(ids).map((id) => m.root.querySelector(`[data-marble-id="${id}"]`));
  const c = M.copyOut(m, els.length === 1 ? els[0] : els, { from: 'Home', link: way });
  assert.deepEqual(c.check.errors, []);
  return { ...c, source: M.paste(page(''), c.html, { parent: 'b' }, { runtime: false }).source };
};
const step = (copy, home) => { const r = M.inStep(copy, { page: 'Copy', open: (n) => (n === 'Home' ? home : null) }); return { copy: r.source, home: r.pages.Home ?? home, did: r.did }; };
const only = (source) => Object.values(M.records(source))[0].records[0];
const ids = (source, name) => { const m = M.modelOf(source); const l = M.allCollections(m).find((c) => c.name === name && !c.single); return l.records.map((r) => [r.key || r.values.title, r.values.amount]); };
const setHome = (source, id, field, value) => M.change(source, { do: 'set', record: { id }, field, value }).source;
const firstPart = (source) => M.modelOf(source).root.querySelector('[data-marble-link]').getAttribute('data-marble-id');

test('a link reads, and is written back the same', () => {
  for (const t of ['with Home bills#rent', 'from #rent', 'was Home bills#rent', 'was Trip', 'own', "with Ada's bills#rent"]) {
    const { lines, issues } = M.parseLink(t);
    assert.deepEqual(issues, []);
    assert.equal(M.formatLink(lines), t);
  }
  assert.equal(M.parseLink('near Home').issues.length, 1);
  assert.match(M.parseLink('from Home#home.spent').issues[0], /in the declaration/);
});

test('one value says where it is from in the declaration, in the same words', () => {
  const t = 'bill { title: words, own; amount: money, min 0; spent: money, from Home bills#home.total; serves: number, with Tacos#top.serves }';
  const d = M.parseDecl(t);
  assert.deepEqual(d.issues, []);
  assert.equal(M.parseDecl(M.formatDecl(d)).issues.length, 0);
  assert.deepEqual(M.linksOf(d).map((l) => [l.names[0], l.way, l.page, l.id, l.field]), [['title', 'own', null, null, null], ['spent', 'from', 'Home bills', 'home', 'total'], ['serves', 'with', 'Tacos', 'top', null]]);
  assert.match(M.parseDecl('b { x: calc(1 + 1), from Home#a.x }').issues[0], /worked out here/);
});

test('items of one list may be from different places, and are still one kind', () => {
  const li = (id, extra) => `<li data-marble-id="${id}" data-marble-part="bill { title: words; amount: money${extra} }" data-amount="1"><b data-marble-id="${id}t" data-marble-field="title">T</b></li>`;
  const list = (...x) => page(`<section data-marble-id="s" data-marble-part="h { bills: list of bill }"><ul data-marble-id="l" data-marble-field="bills">${x.join('')}</ul></section>`);
  assert.deepEqual(M.check(list(li('p', ''), li('q', ', from Home#rent.amount'), li('r', ', own'))).errors, []);
  assert.equal(M.check(list(li('p', ''), li('q', ', min 5'))).errors[0].code, 'kind-differs');
  // What is new about the kind goes on every one of them, and each keeps its own place.
  const r = M.declare(list(li('p', ''), li('q', ', from Home#rent.amount')), 'bill { title: words; amount: money, min 0 }');
  assert.match(r.source, /amount: money, from Home#rent\.amount, min 0/);
  assert.match(r.source, /"bill \{ title: words; amount: money, min 0 \}"/);
  const p = M.change(list(li('p', ''), li('q', ', from Home#rent.amount')), { do: 'declare', kind: 'bill', line: 'tip: money' });
  assert.match(p.source, /amount: money, from Home#rent\.amount; tip: money/);
  // A new one is only itself.
  const add = M.change(list(li('q', ', from Home#rent.amount')), { do: 'add', collection: 'h/bills', values: { title: 'New', amount: 2 }, container: 'l' });
  assert.equal(add.source.match(/from Home#rent/g).length, 1);
});

test('a copied item follows the original and changes it, both ways', () => {
  const c = copyTo('rent');
  assert.match(c.html, /data-marble-link="with Home#rent"/);
  let s = step(c.source, HOME);
  assert.equal(s.home, HOME, 'nothing to do, nothing done');
  s = step(s.copy, setHome(HOME, 'rent', 'amount', 1900));
  assert.equal(only(s.copy).amount, '1900');
  const here = M.change(s.copy, { do: 'set', record: { id: firstPart(s.copy) }, field: 'amount', value: 1950 }).source;
  s = step(here, s.home);
  assert.equal(M.records(s.home).home.records[0].bills[0].amount, '1950');
});

test('who paid can still be changed in a copy, and arrives as the same person', () => {
  const c = copyTo('rent');
  assert.match(c.html, /paid-by: maya \| sam, or none/);
  const s0 = step(c.source, HOME);
  const here = M.change(s0.copy, { do: 'set', record: { id: firstPart(s0.copy) }, field: 'paid-by', value: 'sam' }).source;
  assert.equal(M.records(step(here, s0.home).home).home.records[0].bills[0]['paid-by'], 'sam');
});

test('what is worked out there is followed here', () => {
  const c = copyTo('left');
  assert.match(c.html, /home \{ budget: money; spent: money, from Home#home\.spent; left: calc\(budget - spent\) \}/);
  const s0 = step(c.source, HOME);
  assert.equal(only(s0.copy).spent, '1930');
  const s = step(s0.copy, setHome(HOME, 'power', 'amount', 190));
  assert.equal(only(s.copy).spent, '2030');
});

test('a whole list stays the same list: added, removed, moved and changed on either side', () => {
  const c = copyTo('bills');
  let s = step(c.source, HOME);
  assert.deepEqual(ids(s.copy, 'bills'), [['rent', '1800'], ['power', '90'], ['water', '40']]);
  let home = M.change(s.home, { do: 'remove', record: { id: 'power' } }).source;
  home = M.change(home, { do: 'add', collection: 'home/bills', values: { title: 'Phone', amount: 30 }, container: 'bills' }).source;
  const m = M.modelOf(s.copy), rent = m.root.querySelector('[data-marble-key="rent"]').getAttribute('data-marble-id');
  const here = M.change(s.copy, { do: 'set', record: { id: rent }, field: 'amount', value: 1700 }).source;
  s = step(here, home);
  assert.deepEqual(ids(s.copy, 'bills').map((x) => x[1]), ['1700', '40', '30']);
  assert.deepEqual(ids(s.home, 'bills'), [['rent', '1700'], ['water', '40'], ['Phone', '30']]);
  const again = step(s.copy, s.home);
  assert.equal(again.copy, s.copy, 'in step, nothing more is written');
});

test('removed on one side and changed on the other, it stays', () => {
  const s0 = step(copyTo('bills').source, HOME);
  const home = setHome(s0.home, 'power', 'amount', 99);
  const id = M.modelOf(s0.copy).root.querySelector('[data-marble-key="power"]').getAttribute('data-marble-id');
  const s = step(M.change(s0.copy, { do: 'remove', record: { id } }).source, home);
  assert.deepEqual(ids(s.copy, 'bills').map((x) => x[0]), ['rent', 'power', 'water']);
  assert.match(s.copy, /&quot;of&quot;:&quot;gone&quot;/);
});

test('changed on both sides: the original holds, and the other is kept to choose', () => {
  const s0 = step(copyTo('rent').source, HOME);
  const here = M.change(s0.copy, { do: 'set', record: { id: firstPart(s0.copy) }, field: 'amount', value: 1500 }).source;
  const s = step(here, setHome(s0.home, 'rent', 'amount', 1650));
  assert.equal(only(s.copy).amount, '1650');
  assert.match(s.copy, /data-marble-both="[^"]*1500/);
  assert.match(s.home, /data-marble-both="[^"]*1500/);
});

test('two edits to different words of one sentence both stand', () => {
  assert.equal(M.mergeWords('The rent is due', 'The full rent is due', 'The rent is due Friday'), 'The full rent is due Friday');
  assert.equal(M.mergeWords('Rent', 'Lease', 'Flat'), null);
});

test('a change the original does not allow stays out of it, and is not lost', () => {
  const s0 = step(copyTo('bud').source, HOME);
  assert.match(s0.copy, /must: budget &gt;= 100|must: budget >= 100/);
  const loose = s0.copy.replace(/; must: [^}]*'/, '');
  const here = M.change(loose, { do: 'set', record: { id: firstPart(loose) }, field: 'budget', value: 50 }).source;
  const s = step(here, s0.home);
  assert.equal(M.records(s.home).home.records[0].budget, '3000');
  assert.equal(only(s.copy).budget, '3000');
  assert.match(s.copy, /The budget is at least 100/);
});

test('followed only, it is not changed here; let go, it is, and nothing more arrives', () => {
  const s0 = step(copyTo('rent', 'from').source, HOME), id = firstPart(s0.copy);
  assert.match(M.change(s0.copy, { do: 'set', record: { id }, field: 'amount', value: 1 }).says, /^This follows Home/);
  const gone = s0.copy.replace('from Home#rent', 'was Home#rent');
  const mine = M.change(gone, { do: 'set', record: { id }, field: 'amount', value: 1 }).source;
  assert.equal(only(step(mine, setHome(HOME, 'rent', 'amount', 5)).copy).amount, '1');
});

test('the original gone or out of reach, the copy goes on with what it has', () => {
  const s0 = step(copyTo('rent').source, HOME);
  const r = M.inStep(s0.copy, { page: 'Copy', open: () => null });
  assert.equal(r.source, s0.copy);
  const s = step(s0.copy, M.change(HOME, { do: 'remove', record: { id: 'rent' } }).source);
  assert.equal(only(s.copy).amount, '1800');
  assert.equal(s.did[0].gone, true);
});

test('several unlike things keep talking to each other', () => {
  const c = copyTo(['bud', 'left', 'rent']);
  assert.match(c.html, /^<div [^>]*data-marble-part="home \{ budget: money; bills: list of bill, own; spent: money, from Home#home\.spent; left: calc\(budget - spent\);/);
  assert.match(c.html, /data-marble-link="with Home#home"/);
});
