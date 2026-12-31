// What a line of the language says, and what it no longer needs saying.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../lib/records/node.js';
import { parse } from '../lib/records/expr.js';

const page = (body) => `<!doctype html><html><body data-marble-id="b">${body}</body></html>`;
const paper = (id, title) => `<li data-marble-id="${id}" data-marble-key="${id}" data-marble-part="paper { title: words; read: yes/no }"><b data-marble-id="${id}t" data-marble-field="title">${title}</b></li>`;
const LIB = (where = 'papers where title contains find', view = 'list') => page(`<section data-marble-id="lib" data-marble-part="library { view: list | notes, look; find: string, look; papers: list of paper }" data-view="${view}" data-find="web">
  <div data-marble-id="shelf" data-marble-when="view = list"><input data-marble-id="f" data-marble-field="find"><ul data-marble-id="u" data-marble-field="${where}">${paper('w', 'Webstrates')}${paper('v', 'Varv')}</ul></div>
  <div data-marble-id="notes" data-marble-when="view = notes"><p data-marble-id="np">Notes</p></div>
  <p data-marble-id="none" data-marble-when="count(papers where title contains find) = 0">Nothing has that in its title</p></section>`);
const unseen = (source, id) => { const m = M.modelOf(source); return !M.shownNow(m, m.whens.find((w) => w.el.getAttribute('data-marble-id') === id)); };

test('a space only parts words: how many there are, and line breaks, change nothing', () => {
  const same = (a, b) => assert.deepEqual(parse(a), parse(b));
  same('title contains find', '  title\n   contains\tfind ');
  same('title contains find', 'contains(title, find)');
  same('status = done', 'status=done');
  same('not done and title contains find or late', '((not done) and (title contains find)) or late');
});

test('contains finds one text in another, whatever the capitals', () => {
  assert.deepEqual(M.check(LIB()).errors, []);
  const m = M.modelOf(LIB()), lib = M.allCollections(m).find((c) => c.single).records[0];
  assert.equal(M.calc(m, 'count(papers where title contains find)', lib), 1);
  assert.equal(M.calc(m, "count(papers where title contains 'VAR')", lib), 1);
  assert.equal(M.calc(m, "count(papers where title contains '')", lib), 2);
});

test('two words with nothing between them are pointed out', () => {
  const w = M.check(LIB('papers where title read')).warnings.find((x) => x.code === 'nothing-between');
  assert.match(w.msg, /nothing between "title" and "read"/);
  assert.equal(M.check(LIB('papers where title contains find and !read')).warnings.filter((x) => x.code === 'nothing-between').length, 0);
});

test('a panel is there while what it says holds', () => {
  assert.deepEqual(['shelf', 'notes', 'none'].map((x) => unseen(LIB(), x)), [false, true, true]);
  assert.deepEqual(['shelf', 'notes'].map((x) => unseen(LIB(undefined, 'notes'), x)), [true, false]);
  assert.equal(unseen(LIB().replace('data-find="web"', 'data-find="zzz"'), 'none'), false);
  assert.equal(M.check(LIB().replace('view = notes', 'viewed')).errors[0].code, 'names-nothing');
  assert.equal(M.check(LIB().replace('view = notes', 'view = (')).errors[0].code, 'when');
});

test('a panel taken out is shown; one inside a copy brings what it waits for', () => {
  const alone = M.copy(LIB(), 'notes', { from: 'Lib' });
  assert.doesNotMatch(alone.html, /data-marble-when/);
  assert.deepEqual(alone.check.errors, []);
  const src = LIB().replace('<p data-marble-id="np">Notes</p>', '').replace('<div data-marble-id="shelf"', '<div data-marble-id="both"><p data-marble-id="hint" data-marble-when="view = list">Type to search</p><p data-marble-id="other" data-marble-when="view = notes">Write here</p></div><div data-marble-id="shelf"');
  const c = M.copy(src, 'both', { from: 'Lib' });
  assert.match(c.html, /data-view="list"/);
  assert.equal(c.html.match(/data-marble-when/g).length, 2);
  assert.deepEqual(c.check.errors, []);
});

test('what a page writes for itself is one attribute, and each half keeps the other', () => {
  const el = M.modelOf(page(`<p data-marble-id="p" data-marble-part="x { a: number }" data-marble-seen='{"a":"1","sum(r.f)":4,"as of":"2026-12-31T09:20"}'></p>`)).root.querySelector('p');
  assert.deepEqual([M.agreedOn(el), M.answersOn(el), M.askedAt(el)], [{ a: '1' }, { 'sum(r.f)': 4 }, '2026-12-31T09:20']);
  assert.equal(M.withAgreed(el, { a: '2' }), '{"a":"2","sum(r.f)":4,"as of":"2026-12-31T09:20"}');
  assert.equal(M.withAnswers(el, { 'sum(r.f)': 5 }, 'now'), '{"a":"1","sum(r.f)":5,"as of":"now"}');
});

test('fitting: words say tight or fill, and what 0.5 wrote still reads', () => {
  const fit = (f) => M.check(page(`<p data-marble-id="p" data-marble-fit="${f}">Words</p>`)).errors.map((e) => e.code);
  for (const f of ['tight', 'fill', 'full compact line', 'each', 'each full compact']) assert.deepEqual(fit(f), [], f);
  assert.deepEqual(fit('box'), ['fit']);
  assert.deepEqual(fit('line full'), ['fit']);
});

test('a list that asks about the page leaves out what does not answer; one that sorts items by their own value does not', () => {
  const out = (s) => [...M.leftOut(M.modelOf(s))].map((e) => e.getAttribute('data-marble-id'));
  assert.deepEqual(out(LIB()), ['v']);
  assert.deepEqual(out(LIB().replace('data-find="web"', 'data-find=""')), []);
  assert.deepEqual(M.check(LIB()).warnings.filter((w) => w.code === 'misplaced'), []);
  const task = (id, s) => `<li data-marble-id="${id}" data-marble-part="task { status: todo | done }" data-status="${s}">${id}</li>`;
  const board = page(`<section data-marble-id="s" data-marble-part="board { tasks: list of task; done: number }"><ul data-marble-id="a" data-marble-field="tasks where status = done">${task('t', 'todo')}${task('d', 'done')}</ul></section>`);
  assert.deepEqual(out(board), [], 'the word "done" is the task\'s own, whatever the board calls its values');
  assert.equal(M.check(board).warnings.filter((w) => w.code === 'misplaced').length, 1);
});
