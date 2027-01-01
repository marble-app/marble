// What the fifth round of everyday apps asked for, where it takes a browser to tell.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { startHost } from './helpers/host.js';
import { person, close, el, saved } from './helpers/tabs.js';

let host, RT, n = 0;
before(async () => { RT = await fs.readFile(fileURLToPath(new URL('../lib/records/marble-records.js', import.meta.url)), 'utf8'); host = await startHost(); });
after(async () => { await close(); await host.end(); });
const make = async (body, css = '') => { const name = `h${n++}`; await host.make(name, `<!doctype html>\n<html data-marble-id="h"><head data-marble-id="hd"><title data-marble-id="t">${name}</title><style data-marble-id="css">body{font:15px/1.5 system-ui;margin:10px}ul,ol{margin:0;padding:0;list-style:none}${css}</style></head><body data-marble-id="b">${body}<script data-marble-id="rt">${RT}</script></body></html>`); return name; };
const body = async (name) => { const s = await host.read(name); return s.slice(s.indexOf('<body'), s.indexOf('<script data-marble-id="rt"')); };
const text = (page, id) => page.evaluate((i) => document.querySelector(`[data-marble-id="${i}"]`).innerText.replace(/\s+/g, ' ').trim(), id);
const drawn = (page) => page.evaluate(() => new Promise((r) => setTimeout(r, 150)));

const SHORT = `<main data-marble-id="m" data-marble-part="home { bills: list of bill; total: calc(sum(bills.amount)) }"><p data-marble-id="s"><output data-marble-field="total"></output></p>
<ul data-marble-id="l" data-marble-field="bills"><li data-marble-id="a" data-marble-part="bill" data-amount="20">Rent</li><li data-marble-id="c" data-marble-part="bill" data-amount="5" data-title="Water"></li>
<template data-marble-id="tp"><li class="bill" data-marble-part="bill { title: words; amount: number }"><b data-marble-field="title"></b> <input type="number" data-marble-field="amount"> <button data-marble-do="remove">x</button></li></template></ul></main>`;

test('items written short are written out, the same by two who open the page at once', async () => {
  const name = await make(SHORT), ada = await person(host, 'Ada'), ben = await person(host, 'Ben');
  const [a, b] = await Promise.all([ada.tab(name), ben.tab(name)]);
  await Promise.all([saved(a), saved(b)]); await drawn(a); await drawn(b);
  for (const p of [a, b]) { assert.match(await text(p, 'l'), /Rent x Water x/); assert.equal(await text(p, 's'), '25'); }
  const file = await body(name), ids = [...file.matchAll(/data-marble-id="([^"]+)"/g)].map((m) => m[1]);
  assert.match(file, /<li class="bill" data-marble-id="a"[^>]*><b [^>]*data-marble-field="title"[^>]*>Rent<\/b>/);
  assert.equal(ids.length, new Set(ids).size); assert.ok(!/data-marble-both/.test(file)); assert.ok(!/data-title/.test(file));
  // What is in it can be changed like anything else.
  await a.locator(`${el('a')} input`).fill('30'); await a.locator(`${el('a')} input`).press('Enter'); await saved(a); await drawn(b);
  assert.equal(await text(b, 's'), '35');
  assert.deepEqual([...ada.errors, ...ben.errors], []); await ada.close(); await ben.close();
});

const TIMER = `<main data-marble-id="m" data-marble-part="timer { on: yes/no; left: duration, runs down while on; rounds: number; log: list of done; on left = 0: finish; do finish: rounds = rounds + 1, on = no, left = 0:05, add log what='One' at=now }" data-left="0:02" data-rounds="0">
<p data-marble-id="r"><output data-marble-field="rounds"></output> done</p><button data-marble-id="go" data-marble-do="set on=yes">Go</button>
<ul data-marble-id="l" data-marble-field="log"><template data-marble-id="lt"><li data-marble-part="done { what: words; at: datetime }"><b data-marble-field="what"></b></li></template></ul></main>`;

test('a timer that runs out does what it says once, with two people watching', async () => {
  const name = await make(TIMER), ada = await person(host, 'Ada'), ben = await person(host, 'Ben');
  const a = await ada.tab(name), b = await ben.tab(name);
  await a.locator(el('go')).click(); await saved(a);
  await a.waitForTimeout(3600); await Promise.all([saved(a), saved(b)]); await drawn(a); await drawn(b);
  for (const p of [a, b]) { assert.equal(await text(p, 'r'), '1 done'); assert.equal(await text(p, 'l'), 'One'); }
  const file = await body(name);
  assert.match(file, /data-rounds="1"/); assert.match(file, /data-left="0:05"/); assert.ok(!/data-left-since|data-marble-both/.test(file));
  assert.equal(file.match(/data-marble-part="done/g).length, 2, 'the template and one item');
  assert.deepEqual([...ada.errors, ...ben.errors], []); await ada.close(); await ben.close();
});

test('a button in a row for a day knows the day and who the row is for', async () => {
  const name = await make(`<main data-marble-id="m" data-marble-part="rota { people: list of person; shifts: list of shift; from: date }" data-from="2027-01-04">
<div data-marble-id="ps" data-marble-field="people"><section data-marble-id="p1" data-marble-key="ann" data-marble-part="person { name: words }"><b data-marble-id="n1" data-marble-field="name">Ann</b>
<div data-marble-id="e" data-marble-field="each day in from to from + 2"><template data-marble-id="et"><div><button data-marble-do="add shifts on=day who=key">+</button></div></template></div></section></div>
<ul data-marble-id="s" data-marble-field="shifts"><template data-marble-id="st"><li data-marble-part="shift { on: date; who: ref person }"><i data-marble-field="on"></i> <i data-marble-field="who"></i></li></template></ul></main>`);
  const ada = await person(host, 'Ada'), a = await ada.tab(name);
  await a.locator(`${el('e')} button`).nth(1).click(); await saved(a); await drawn(a);
  assert.equal(await text(a, 's'), 'Jan 5 Ann');
  assert.match(await body(name), /data-who="ann"/);
  assert.deepEqual([...ada.errors], []); await ada.close();
});
