// Character-level three-way merge for the words of one element.
//
// Two people typing in the same paragraph is the common conflict, and almost
// always it is not a conflict at all: one fixed a word near the start, the other
// added a sentence at the end. A merge that works per character keeps both, and
// only a genuine overlap — both changed the same characters, differently — is
// left for a person to settle.
//
// This file has no imports and touches nothing outside itself, so the page's
// carrier can inline it as it is (runtime/marble.js merges remote words into
// local unsent typing with the same function the host settles them with).
//
//   mergeText(base, ours, theirs, run, theirRun) → { text, clean, run, theirRun }
//   diffText(a, b) → [[aStart, aEnd, bStart, bEnd], …]
//
// `ours` and `theirs` are each diffed against `base`. A diff of characters alone
// lines up whatever letters it can ("one" → "zero one" keeps the "o" of "zero"),
// two sides that made the same change then disagree about where it was, and
// two sides that rewrote one word interleave their letters. So the diff is over
// words, runs of spaces, and single other characters (each CJK character is a
// word of its own), with Myers' O(ND) diff in linear space; a run of words that
// changed is one change, trimmed character by character to where its text
// really differs from the base (so one side's suffix and the other's prefix on
// the same word still merge); and a pure insertion or deletion is slid to the
// best word boundary its context allows. No surrogate pair is ever split.
//
// The two sides' changes are then laid side by side in base coordinates:
//   - changes to disjoint ranges both apply;
//   - an insertion at the end of the other's change is disjoint; one at its
//     start overlaps it (which comes first is not knowable); changes that only
//     touch overlap when they touch inside a word;
//   - two insertions at the same point both apply, theirs first, then ours
//     (once, if they inserted the same text and neither is being typed), and
//     that is clean;
//   - the same change made on both sides applies once;
//   - anything else is an overlap: `clean` is false and `text` takes ours for
//     the overlapping region (theirs everywhere else), so a caller that cannot
//     fork still gets a deterministic answer.
// `run` is [start, end] in `ours`: the unbroken typing its writer is in the
// middle of, which ends at the caret. It says two things a diff cannot see:
// where among equal letters something was typed, and that an insertion goes on
// with what was typed there before. What goes on comes first, so nobody's word
// is parted by somebody else's. `theirRun` is the same for the other side, and
// the ones that come back are where each is in the merged text.
//
// The diff is bounded: past a fixed amount of work (counted, not timed, so the
// answer is the same on every machine) the unmatched middle of a range is one
// replacement, which can only make a merge less clean, never wrong.

const WORK = 10_000_000;


const isLow = (c) => c >= 0xdc00 && c <= 0xdfff;
const isSpace = (c) => c === 32 || c === 9 || c === 10 || c === 13 || c === 12;
const isWord = (c) =>
  (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || (c > 127 && c !== 160);
// Scripts written without spaces: each character is a word.
const isIdeo = (c) =>
  (c >= 0x2e80 && c <= 0x9fff) || (c >= 0xac00 && c <= 0xd7af) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff00 && c <= 0xffef);

// ------------------------------------------------------------ Myers

// Hunks [aLo, aHi, bLo, bHi] turning sequence A into B (arrays of numbers).
function diffSeq(A, aLo, aHi, B, bLo, bHi, out, ctx) {
  while (aLo < aHi && bLo < bHi && A[aLo] === B[bLo]) {
    aLo++;
    bLo++;
  }
  while (aLo < aHi && bLo < bHi && A[aHi - 1] === B[bHi - 1]) {
    aHi--;
    bHi--;
  }
  if (aLo === aHi && bLo === bHi) return;
  if (aLo === aHi || bLo === bHi) {
    out.push([aLo, aHi, bLo, bHi]);
    return;
  }
  const mid = ctx.work > WORK ? null : bisect(A, aLo, aHi, B, bLo, bHi, ctx);
  if (!mid) {
    out.push([aLo, aHi, bLo, bHi]);
    return;
  }
  const [x, y] = mid;
  diffSeq(A, aLo, aLo + x, B, bLo, bLo + y, out, ctx);
  diffSeq(A, aLo + x, aHi, B, bLo + y, bHi, out, ctx);
}

// Myers' middle snake: a point (x, y) on an optimal path through the middle,
// or null when the ranges share nothing worth finding (or the work ran out).
function bisect(A, aLo, aHi, B, bLo, bHi, ctx) {
  const n = aHi - aLo;
  const m = bHi - bLo;
  const maxD = Math.ceil((n + m) / 2);
  const off = maxD;
  const len = 2 * maxD + 2;
  const v1 = new Int32Array(len).fill(-1);
  const v2 = new Int32Array(len).fill(-1);
  v1[off + 1] = 0;
  v2[off + 1] = 0;
  const delta = n - m;
  const front = delta % 2 !== 0;
  let k1start = 0;
  let k1end = 0;
  let k2start = 0;
  let k2end = 0;
  for (let d = 0; d < maxD; d++) {
    ctx.work += 2 * d + 2;
    if (ctx.work > WORK) return null;
    for (let k1 = -d + k1start; k1 <= d - k1end; k1 += 2) {
      const i = off + k1;
      let x1 = k1 === -d || (k1 !== d && v1[i - 1] < v1[i + 1]) ? v1[i + 1] : v1[i - 1] + 1;
      let y1 = x1 - k1;
      while (x1 < n && y1 < m && A[aLo + x1] === B[bLo + y1]) {
        x1++;
        y1++;
      }
      v1[i] = x1;
      if (x1 > n) k1end += 2;
      else if (y1 > m) k1start += 2;
      else if (front) {
        const j = off + delta - k1;
        if (j >= 0 && j < len && v2[j] !== -1 && x1 >= n - v2[j]) return [x1, y1];
      }
    }
    for (let k2 = -d + k2start; k2 <= d - k2end; k2 += 2) {
      const j = off + k2;
      let x2 = k2 === -d || (k2 !== d && v2[j - 1] < v2[j + 1]) ? v2[j + 1] : v2[j - 1] + 1;
      let y2 = x2 - k2;
      while (x2 < n && y2 < m && A[aHi - 1 - x2] === B[bHi - 1 - y2]) {
        x2++;
        y2++;
      }
      v2[j] = x2;
      if (x2 > n) k2end += 2;
      else if (y2 > m) k2start += 2;
      else if (!front) {
        const i = off + delta - k2;
        if (i >= 0 && i < len && v1[i] !== -1) {
          const x1 = v1[i];
          const y1 = x1 - (i - off);
          if (x1 >= n - x2) return [x1, y1];
        }
      }
    }
  }
  return null;
}

// ------------------------------------------------------------ the diff

// Words, runs of spaces, and single other characters, as [start offsets…].
function tokenStarts(s) {
  const starts = [];
  let i = 0;
  while (i < s.length) {
    starts.push(i);
    const c = s.charCodeAt(i);
    if (isIdeo(c)) i++;
    else if (isWord(c)) while (i < s.length && isWord(s.charCodeAt(i)) && !isIdeo(s.charCodeAt(i))) i++;
    else if (isSpace(c)) while (i < s.length && isSpace(s.charCodeAt(i))) i++;
    else i += isLow(s.charCodeAt(i + 1)) ? 2 : 1;
  }
  starts.push(s.length);
  return starts;
}

// Where a[as, ae) is in b[bs, be) with the edge of a word on the same side in
// both, counted from bs; or -1. Letters alone are found anywhere.
function whole(a, as, ae, b, bs, be) {
  const was = a.slice(as, ae);
  const now = b.slice(bs, be);
  const edge = (s, at) => at <= 0 || at >= s.length || isWord(s.charCodeAt(at - 1)) !== isWord(s.charCodeAt(at));
  const [starts, ends] = [edge(a, as), edge(a, ae)];
  for (let at = now.indexOf(was); at >= 0; at = now.indexOf(was, at + 1)) {
    if ((starts && edge(b, bs + at)) || (ends && edge(b, bs + at + was.length))) return at;
  }
  return -1;
}

// Hunks turning `a` into `b`: [aStart, aEnd, bStart, bEnd], in order, disjoint.
// `caret`, when known, is where in `b` the last thing typed ends. `kept` is
// given the stretches of `a` found again in the middle of a change; without it
// (null) a change is not looked into.
export function diffText(a, b, caret = -1, kept = []) {
  a = String(a);
  b = String(b);
  const ctx = { work: 0 };

  // Words first.
  const sa = tokenStarts(a);
  const sb = tokenStarts(b);
  const ids = new Map();
  const idsOf = (s, starts) => {
    const out = new Array(starts.length - 1);
    for (let i = 0; i + 1 < starts.length; i++) {
      const t = s.slice(starts[i], starts[i + 1]);
      let id = ids.get(t);
      if (id === undefined) ids.set(t, (id = ids.size));
      out[i] = id;
    }
    return out;
  };
  const ta = idsOf(a, sa);
  const tb = idsOf(b, sb);
  const coarse = [];
  diffSeq(ta, 0, ta.length, tb, 0, tb.length, coarse, ctx);

  // A word that is still whole inside what replaced it ("Rent" → "to Rents") was
  // added to on either side, and so was not replaced.
  const hunks = [];
  for (const [ts, te, us, ue] of coarse) {
    let [as, ae, bs, be] = [sa[ts], sa[te], sb[us], sb[ue]];
    while (as < ae && bs < be && a.charCodeAt(as) === b.charCodeAt(bs)) {
      as++;
      bs++;
    }
    while (ae > as && be > bs && a.charCodeAt(ae - 1) === b.charCodeAt(be - 1)) {
      ae--;
      be--;
    }
    const was = a.slice(as, ae);
    const now = b.slice(bs, be);
    const at = kept && was.length > 1 && now.length > was.length ? whole(a, as, ae, b, bs, be) : -1;
    const cut = kept && now.length > 1 && was.length > now.length ? whole(b, bs, be, a, as, ae) : -1;
    if (at >= 0) kept.push([as, ae]);
    if (cut >= 0) kept.push([as + cut, as + cut + now.length]);
    if (at >= 0) hunks.push([as, as, bs, bs + at], [ae, ae, bs + at + was.length, be]);
    else if (cut >= 0) hunks.push([as, as + cut, bs, bs], [as + cut + now.length, ae, be, be]);
    else hunks.push([as, ae, bs, be]);
  }

  // Each change trimmed to where it differs, slid to its best place, whole pairs.
  const out = [];
  for (let k = 0; k < hunks.length; k++) {
    let [as, ae, bs, be] = hunks[k];
    while (as < ae && bs < be && a.charCodeAt(as) === b.charCodeAt(bs)) {
      as++;
      bs++;
    }
    while (ae > as && be > bs && a.charCodeAt(ae - 1) === b.charCodeAt(be - 1)) {
      ae--;
      be--;
    }
    if (as === ae && bs === be) continue;
    const lo = out.length ? out[out.length - 1][1] : 0;
    const hi = k + 1 < hunks.length ? hunks[k + 1][0] : a.length;
    if (as === ae || bs === be) [as, ae, bs, be] = slide(a, b, as, ae, bs, be, lo, hi, caret);
    while (as > lo && bs > 0 && (isLow(a.charCodeAt(as)) || isLow(b.charCodeAt(bs))) && a.charCodeAt(as - 1) === b.charCodeAt(bs - 1)) {
      as--;
      bs--;
    }
    while (ae < a.length && be < b.length && (isLow(a.charCodeAt(ae)) || isLow(b.charCodeAt(be))) && a.charCodeAt(ae) === b.charCodeAt(be)) {
      ae++;
      be++;
    }
    const last = out[out.length - 1];
    if (last && last[1] >= as) {
      last[1] = Math.max(last[1], ae);
      last[3] = Math.max(last[3], be);
    } else out.push([as, ae, bs, be]);
  }
  return out;
}

// How good a place the boundary between characters x and y is for an edge of
// a change: the ends of the text, a line break, a space, a word edge, anywhere.
function edgeScore(x, y) {
  if (Number.isNaN(x) || Number.isNaN(y)) return 6;
  if (x === 10 || y === 10) return 5;
  if (isSpace(x) || isSpace(y)) return 4;
  if (isWord(x) !== isWord(y)) return 3;
  return 0;
}

// A pure insertion (as === ae) or deletion (bs === be) can sit anywhere its
// text repeats around it; put it where its edges score best, leftmost on a tie,
// never past the change before it (`lo`) or the one after it (`hi`). Where the
// caret is known, an insertion that can end there was typed there.
function slide(a, b, as, ae, bs, be, lo, hi, caret) {
  const ins = as === ae;
  const left = () => (ins ? a.charCodeAt(as - 1) === b.charCodeAt(be - 1) : a.charCodeAt(as - 1) === a.charCodeAt(ae - 1));
  const right = () => (ins ? a.charCodeAt(as) === b.charCodeAt(bs) : a.charCodeAt(as) === a.charCodeAt(ae));
  while (as > lo && bs > 0 && left()) {
    as--;
    ae--;
    bs--;
    be--;
  }
  let best = [as, ae, bs, be];
  let bestScore = -1;
  for (;;) {
    const split = isLow(a.charCodeAt(as)) || (ins ? isLow(b.charCodeAt(bs)) || isLow(b.charCodeAt(be)) : isLow(a.charCodeAt(ae)));
    const score = split
      ? -1
      : ins
        ? edgeScore(a.charCodeAt(as - 1), b.charCodeAt(bs)) + edgeScore(b.charCodeAt(be - 1), a.charCodeAt(as))
        : edgeScore(a.charCodeAt(as - 1), a.charCodeAt(as)) + edgeScore(a.charCodeAt(ae - 1), a.charCodeAt(ae));
    if (ins && be === caret && !split) return [as, ae, bs, be];
    if (score > bestScore) {
      bestScore = score;
      best = [as, ae, bs, be];
    }
    if (!(ae < hi && right())) break;
    as++;
    ae++;
    bs++;
    be++;
  }
  return best;
}

// ------------------------------------------------------------ the merge

// Where somebody was typing says exactly what they did: one stretch, ending at
// the caret. Null when more than that differs.
function stretch(base, other, run) {
  const caret = run[1];
  const k = base.length - (other.length - caret);
  if (k < 0 || caret > other.length || base.slice(k) !== other.slice(caret)) return null;
  let s = 0;
  while (s < k && s < caret && base.charCodeAt(s) === other.charCodeAt(s)) s++;
  if (s < run[0] && s !== k && s !== caret) return null;
  return s === k && s === caret ? [] : [[s, k, s, caret]];
}

// Changes of `side` against base, as [start, end, text, side, where in `other`].
function hunks(base, other, side, run, kept) {
  return ((run && stretch(base, other, run)) ?? diffText(base, other, run ? run[1] : -1, kept)).map(([as, ae, bs, be]) => [as, ae, other.slice(bs, be), side, bs]);
}

export function mergeText(base, ours, theirs, run = null, theirRun = null) {
  base = String(base ?? '');
  ours = String(ours ?? '');
  theirs = String(theirs ?? '');
  // Two people who begin with the same letters have each typed them.
  if (ours === theirs && !run) return { text: ours, clean: true, ...(run && { run }) };
  if (base === theirs) return { text: ours, clean: true, ...(run && { run }) };
  if (base === ours && !run) return { text: theirs, clean: true, ...(theirRun && { theirRun }) };

  // What one side added on both sides of stands only while the other left it
  // whole: a word they changed the inside of was written over after all.
  const [keptT, keptO] = [[], []];
  let hisHunks = hunks(base, theirs, 1, theirRun, keptT);
  let myHunks = hunks(base, ours, 0, run, keptO);
  const into = (list, kept) => kept.some(([s, e]) => list.some((h) => h[0] < e && h[1] > s));
  if (into(myHunks, keptT)) hisHunks = hunks(base, theirs, 1, theirRun, null);
  if (into(hisHunks, keptO)) myHunks = hunks(base, ours, 0, run, null);

  // By start; insertions before ranges at the same start; theirs first.
  const all = [...hisHunks, ...myHunks].sort(
    (x, y) => x[0] - y[0] || (x[1] - x[0]) - (y[1] - y[0]) || y[3] - x[3],
  );

  const parts = [];
  let out = 0;
  let pos = 0;
  let clean = true;
  // Where each stretch of either side came to: [from, to, where, whether typed].
  const came = [[], []];
  const ahead = [0, 0]; // how much longer each is than the base, up to here
  const put = (s) => {
    parts.push(s);
    out += s.length;
  };
  const still = (from, to) => {
    for (const k of [0, 1]) came[k].push([from + ahead[k], to + ahead[k], out, false]);
    put(base.slice(from, to));
  };
  const place = (h) => {
    came[h[3]].push([h[4], h[4] + h[2].length, out, true]);
    ahead[h[3]] = h[4] + h[2].length - h[1];
    put(h[2]);
  };
  for (let i = 0; i < all.length; ) {
    const start = all[i][0];
    let end = all[i][1];
    let j = i + 1;
    // Overlapping; or anything starting where a group of insertions sits; or
    // touching inside a word (which would splice two edits into one word).
    const midWord = (at) => at > 0 && at < base.length && isWord(base.charCodeAt(at - 1)) && isWord(base.charCodeAt(at));
    while (
      j < all.length &&
      (all[j][0] < end || (end === start && all[j][0] === start) || (all[j][0] === end && midWord(end) && !(end === start && all[j][1] === end)))
    ) {
      end = Math.max(end, all[j][1]);
      j++;
    }
    const group = all.slice(i, j);
    still(pos, start);
    pos = end;
    i = j;

    const mine = group.filter((h) => h[3] === 0);
    const yours = group.filter((h) => h[3] === 1);
    if (!mine.length || !yours.length) {
      for (const h of group) place(h);
      continue;
    }
    if (group.every((h) => h[0] === start && h[1] === start)) {
      // Insertions at one point: theirs, then ours, unless ours goes on with
      // what is already there.
      const t = yours.map((h) => h[2]).join('');
      const first = run && run[0] < mine[0][4];
      const once = !run && !theirRun && t === mine.map((h) => h[2]).join('');
      if (!first && !once) yours.forEach(place);
      mine.forEach(place);
      if (first) yours.forEach(place);
      continue;
    }
    // Typing that has just been written over ("a" taken back for "b", the space a
    // browser puts behind a word turning into the next letter), and something put
    // in where that typing began: what was put in stands before it.
    const [over, added] = group[0][3] === 0 ? [yours, mine] : [mine, yours];
    const typed = over === mine ? run : theirRun;
    if (typed && over.length === 1 && over[0][0] === start && over[0][4] >= typed[0] && added.every((h) => h[0] === start && h[1] === start)) {
      added.forEach(place);
      place(over[0]);
      continue;
    }
    const same =
      mine.length === yours.length &&
      mine.every((h, k) => h[0] === yours[k][0] && h[1] === yours[k][1] && h[2] === yours[k][2]);
    if (same) {
      mine.forEach(place);
      ahead[1] = ahead[0];
      continue;
    }
    // An overlap: ours for this region.
    clean = false;
    let at = start;
    for (const h of mine) {
      still(at, h[0]);
      place(h);
      at = h[1];
    }
    still(at, end);
    ahead[1] = yours.at(-1)[4] + yours.at(-1)[2].length - yours.at(-1)[1];
  }
  still(pos, base.length);
  const where = (k, r) => [spot(came[k], r[0], 0), spot(came[k], r[1], 1)];
  return { text: parts.join(''), clean, ...(run && { run: where(0, run) }), ...(theirRun && { theirRun: where(1, theirRun) }) };
}

// Where a place in one side is now. The two ends of a run hold on to what is in
// it: what came in beside it stays outside.
function spot(came, at, end) {
  const here = came.filter(([from, to]) => from <= at && at <= to);
  const c = here.find((x) => x[3] && x[end] === at) ?? (end ? here.find((x) => x[0] < at) : here.findLast((x) => x[1] > at)) ?? here[0];
  return c ? c[2] + at - c[0] : at;
}

// One side's changes, in order and each on the last, met by several of the
// other's: `chain` is [{ before, after, run }] on what `text` was made on, and
// comes back as the same changes on `text`, with `text` as all of them leave it.
export function mergeOver(chain, text, run = null) {
  const next = [];
  let clean = true;
  for (const w of chain) {
    const m = mergeText(w.before, text, w.after, run, w.run ?? null);
    clean &&= m.clean;
    next.push({ before: text, after: m.text, run: m.theirRun ?? null });
    ({ text, run = null } = m);
  }
  return { text, clean, chain: next, ...(run && { run }) };
}
