// What the third everyday apps asked for: an act that adds, who is here as one
// of the people, one each in a set, times with a range, the latest of some
// dates, replies in replies, an order that turns round, lists in lists as one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../lib/records/node.js';
import { parseHTML } from '../lib/records/dom-lite.js';
import { readModel, plan, calc, display, allRecords, formatWorked, seenIn, cannotPress } from '../lib/records/core.js';
import { given } from '../lib/records/drawing.js';
import { parseDecl, formatDecl, parseDo } from '../lib/records/decl.js';
import { rebaseBoth } from '../server/both.js';

const page = (body) => `<!doctype html><html data-marble-id="h"><head data-marble-id="hd"><title data-marble-id="t">T</title></head><body data-marble-id="b">${body}</body></html>`;
const read = (html, me) => readModel(parseHTML(html), { me });
const rec = (m, id) => allRecords(m).find((r) => r.id === id);
const shown = (m, id, name) => { const r = rec(m, id), f = r.coll.schema.fields.get(name); let v; return f.ast ? (v = calc(m, f.ast, r), formatWorked(v, f, m)) : display(f, r.values[name], m); };
const msgs = (html) => { const c = check(html); return [...c.errors, ...c.warnings].map((e) => e.msg); };

const BID = 'bid { by: ref bidder; amount: money; at: datetime }';
const LOT = 'lot { title: words; live: yes/no; bids: list of bid; next: money, calc(max(bids.amount) + 10); latest: datetime, calc(max(bids.at)); leader: ref bidder, calc(last(bids.by)); mine: calc(leader = me); watchers: refs bidder; watching: calc(has(watchers, me)); do bid: add bids by=me amount=next at=now when live }';
const bid = (id, by, n, at) => `<li data-marble-id="${id}" data-marble-part="${BID}" data-by="${by}" data-amount="${n}" data-at="${at}"></li>`;
const auction = page(`<main data-marble-id="m" data-marble-part="sale { bidders: list of bidder; lots: list of lot; last-bid: datetime, calc(max(lots.bids.at)); top: money, calc(max(lots.bids.amount)) }">
<ul data-marble-id="bs" data-marble-field="bidders"><li data-marble-id="p1" data-marble-key="ada" data-marble-part="bidder { name: words }"><b data-marble-id="p1n" data-marble-field="name">Ada Quill</b></li><li data-marble-id="p2" data-marble-key="ben" data-marble-part="bidder { name: words }"><b data-marble-id="p2n" data-marble-field="name">Ben Ode</b></li><template><li data-marble-part="bidder { name: words }"><b data-marble-field="name"></b></li></template></ul>
<ul data-marble-id="ls" data-marble-field="lots"><li data-marble-id="l1" data-marble-key="l1" data-marble-part="${LOT}" data-live="" data-watchers="ben"><b data-marble-id="l1n" data-marble-field="title">Oars</b><button data-marble-id="w" data-marble-do="toggle watchers=me">Watch</button><ul data-marble-id="bl" data-marble-field="bids">${bid('b1', 'ada', 40, '2026-12-30T10:00')}${bid('b2', 'ben', 50, '2026-12-31T09:12')}<template><li data-marble-part="${BID}"></li></template></ul></li>
<template><li data-marble-part="${LOT}"><b data-marble-field="title"></b><ul data-marble-field="bids"><template><li data-marble-part="${BID}"></li></template></ul></li></template></ul></main>`);

test('an act can add an item, me is one of the people, and the latest date is a date', () => {
  assert.deepEqual(msgs(auction), []);
  const m = read(auction, 'Ben Ode');
  assert.equal(shown(m, 'l1', 'latest'), 'Dec 31, 09:12'.replace('Dec 31', display({ type: 'date' }, '2026-12-31'))); assert.equal(shown(m, 'm', 'top'), '$50'); assert.match(shown(m, 'm', 'last-bid'), /09:12$/);
  assert.equal(calc(m, rec(m, 'l1').coll.schema.fields.get('mine').ast, rec(m, 'l1')), true); assert.equal(calc(read(auction, 'Ada Quill'), 'leader = me', rec(read(auction, 'Ada Quill'), 'l1')), false);
  const p = plan(m, { do: 'act', record: rec(m, 'l1'), act: 'bid' }, { me: 'Ben Ode', now: '2027-01-01T08:00' });
  assert.equal(p.refused, false); assert.equal(p.ops.length, 1); assert.match(p.ops[0].html, /data-by="ben"/); assert.match(p.ops[0].html, /data-amount="60"/); assert.equal(p.ops[0].parentId, 'bl');
  const d = formatDecl(parseDecl(LOT)); assert.match(d, /do bid: add bids by=me amount=next at=now when live/);
  assert.match(msgs(auction.replaceAll('amount=next at=now when', 'amunt=next at=now when')).join(), /gives "amunt"/);
});

test('one each: a press puts me in a set or takes me out, and two at once both stand', () => {
  const press = (who) => { const m = read(auction, who), b = [...m.root.querySelectorAll('[data-marble-do]')][0], g = parseDo(b.getAttribute('data-marble-do')), r = rec(m, 'l1'); return plan(m, { do: 'toggle', record: r, field: 'watchers', value: given(m, b, g.values, r.coll).watchers }).ops; };
  const a = press('Ada Quill'), b = press('Ben Ode');
  assert.equal(a[0].value, 'ben ada'); assert.equal(b[0].value, null); assert.equal(a[0].set, true);
  const m = read(auction, 'Ben Ode'); assert.equal(calc(m, 'watching', rec(m, 'l1')), true);
});

const R = 'reply { body: words; reports: number; replies: list of reply }';
const thread = page(`<main data-marble-id="m" data-marble-part="topic { replies: list of reply; all: calc(count(replies)) }"><ul data-marble-id="u" data-marble-field="replies"><li data-marble-id="r1" data-marble-part="${R}"><p data-marble-id="r1b" data-marble-field="body">One</p><ul data-marble-id="r1u" data-marble-field="replies"><li data-marble-id="r2" data-marble-part="${R}"><p data-marble-id="r2b" data-marble-field="body">Two</p><ul data-marble-id="r2u" data-marble-field="replies"></ul></li></ul></li><template><li data-marble-part="${R}"><p data-marble-field="body"></p><ul data-marble-field="replies"></ul></li></template></ul></main>`);
test('a reply holds replies, as deep as they go, from one template', () => {
  assert.deepEqual(msgs(thread), []);
  const m = read(thread), r2 = rec(m, 'r2');
  const p = plan(m, { do: 'add', collection: r2.sub.replies, values: { body: 'Three' } });
  assert.match(p.ops[0].html, /Three/); assert.match(p.ops[0].html, /data-marble-field="replies"[^>]*><\/ul>/); assert.equal(p.ops[0].parentId, 'r2u');
});

const S = 'seat { at: number; price: money; mine: yes/no; status: free | sold }';
const seat = (id, n, mine) => `<i data-marble-id="${id}" data-marble-part="${S}" data-at="${n}" data-price="${n * 10}" data-status="free"${mine ? ' data-mine=""' : ''}></i>`;
const hall = page(`<main data-marble-id="m" data-marble-part="hall { newest: yes/no, look; rows: list of row; files: list of file, by name down when newest; do buy: rows.seats.status = sold where mine }"><div data-marble-id="rs" data-marble-field="rows"><p data-marble-id="ra" data-marble-part="row { seats: list of seat }"><span data-marble-id="sa" data-marble-field="seats">${seat('a1', 1, true)}${seat('a2', 2)}</span></p><p data-marble-id="rb" data-marble-part="row { seats: list of seat }"><span data-marble-id="sb" data-marble-field="seats">${seat('b1', 3, true)}</span></p></div>
<ol data-marble-id="basket" data-marble-field="rows.seats where mine by price down"><template><li><b data-marble-field="price"></b></li></template></ol>
<ul data-marble-id="fs" data-marble-field="files">${['ash', 'birch'].map((n) => `<li data-marble-id="f-${n}" data-marble-part="file { name: string; up: yes/no }" data-name="${n}"${n === 'birch' ? ' data-up=""' : ''}></li>`).join('')}<template><li data-marble-part="file { name: string; up: yes/no }"></li></template></ul><ul data-marble-id="fv" data-marble-field="files by up down, by name"><template><li><b data-marble-field="name"></b></li></template></ul></main>`);
test('lists in lists are shown and changed as one, and an order can turn round', () => {
  assert.deepEqual(check(hall).errors.map((e) => e.msg), []);
  const m = read(hall), v = m.views.find((x) => x.el.getAttribute('data-marble-id') === 'basket');
  assert.deepEqual(seenIn(m, v).map((r) => r.id), ['b1', 'a1']);
  const p = plan(m, { do: 'act', record: rec(m, 'm'), act: 'buy' }); assert.deepEqual(p.ops.map((o) => [o.id, o.value]), [['a1', 'sold'], ['b1', 'sold']]);
  assert.deepEqual(seenIn(m, m.views.find((x) => x.el.getAttribute('data-marble-id') === 'fv')).map((r) => r.id), ['f-birch', 'f-ash']); // yes is more than no
});

const T = (extra = '') => page(`<main data-marble-id="m" data-marble-part="day { at: time, 08:30 to 17:30, step 5; fired: time; began: datetime, to the second; offset: number; clock: time, calc(now); there: time, calc(clock + offset * 60); age: duration, calc(now - fired); run: duration, calc(now - began); first-at: time, calc(min(visits.start)); visits: list of visit }" data-at="09:00" data-fired="09:30" data-began="2026-12-31T10:00:05" data-offset="-5"${extra}><ul data-marble-id="u" data-marble-field="visits"><li data-marble-id="v1" data-marble-part="visit { start: time }" data-start="11:00"></li><li data-marble-id="v2" data-marble-part="visit { start: time }" data-start="09:15"></li><template><li data-marble-part="visit { start: time }"></li></template></ul></main>`);
test('times of day: now, a range, how long since, the first of them', () => {
  globalThis.__dpNow = '2026-12-31T10:00:35';
  try {
    assert.deepEqual(msgs(T()), []);
    const m = read(T());
    assert.deepEqual(['clock', 'there', 'age', 'run', 'first-at'].map((n) => shown(m, 'm', n)), ['10:00', '05:00', '30:00', '0:30', '09:15']);
    const set = (v) => plan(m, { do: 'set', record: rec(m, 'm'), field: 'at', value: v });
    assert.equal(set('18:00').refused, true); assert.match(set('18:00').says, /08:30 to 17:30/); assert.equal(set('17:00').refused, false);
  } finally { delete globalThis.__dpNow; }
});
