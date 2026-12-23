// What two writers' record edits come to, so a host forks only where a person
// has to choose. A host that knows nothing of records forks every write to an
// element another writer has touched; records say which of those are clashes:
//
//   set the same scalar field        the value that reached the host last
//   move the same record             the move that reached the host last
//   add records                      both, each its own element
//   change one list field            the two lists merged as sets, when the host knows the base
//   type in the same words field     a clash: the host's text merge or a fork
//   remove a record another changed  a clash: a fork, to keep it or let it go
//
// `safeIds(source, ops)` names the ids in a batch whose ops are settled by the
// first four rows, so a host can leave them out of its clash test.

import { parseHTML } from './dom-lite.js';
import { readModel, allRecords, TYPES, attrFor } from './core.js';

export function safeIds(source, ops) {
  const safe = new Set();
  let model;
  try { model = readModel(parseHTML(source)); } catch { return safe; }
  if (!model.list.length) return safe;
  const recById = new Map();
  for (const r of allRecords(model)) if (r.id) recById.set(r.id, r);
  const containerIds = new Map();
  const visit = (coll) => { for (const c of coll.containers) { const id = c.getAttribute('data-marble-id'); if (id) containerIds.set(id, coll); } for (const r of coll.records) for (const s of Object.values(r.sub)) visit(s); };
  for (const c of model.list) visit(c);
  const unsafe = new Set();
  for (const op of ops) {
    if (op.type === 'setAttr') {
      const r = recById.get(op.id);
      const f = r && [...r.coll.schema.fields.values()].find((x) => attrFor(r.coll, x.name) === op.name);
      if (f && TYPES[f.type] === 'scalar') safe.add(op.id); else unsafe.add(op.id);
    } else if (op.type === 'move') {
      const r = recById.get(op.id);
      const into = containerIds.get(op.parentId);
      if (r && into && into.name === r.coll.name) { safe.add(op.id); safe.add(op.parentId); } else unsafe.add(op.id);
    } else if (op.type === 'insert') {
      if (containerIds.has(op.parentId)) safe.add(op.parentId); else unsafe.add(op.parentId);
    } else if (op.id) unsafe.add(op.id);
  }
  for (const id of unsafe) safe.delete(id);
  return safe;
}

// Two writers changed one list field from the same base: keep both additions
// and both removals, in the base's order, then each side's new values.
export function mergeList(base, ours, theirs) {
  const split = (s) => String(s ?? '').split(/\s+/).filter(Boolean);
  const b = split(base), o = split(ours), t = split(theirs);
  const removed = new Set([...b.filter((x) => !o.includes(x)), ...b.filter((x) => !t.includes(x))]);
  const out = [];
  for (const x of [...b, ...o, ...t]) if (!removed.has(x) && !out.includes(x)) out.push(x);
  return out.length ? out.join(' ') : null;
}
