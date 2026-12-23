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
//   mergeText(base, ours, theirs) → { text, clean }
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
//     (once, if they inserted the same text), and that is clean;
//   - the same change made on both sides applies once;
//   - anything else is an overlap: `clean` is false and `text` takes ours for
//     the overlapping region (theirs everywhere else), so a caller that cannot
//     fork still gets a deterministic answer.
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

// Hunks turning `a` into `b`: [aStart, aEnd, bStart, bEnd], in order, disjoint.
export function diffText(a, b) {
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

  const hunks = coarse.map(([ts, te, us, ue]) => [sa[ts], sa[te], sb[us], sb[ue]]);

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
    if (as === ae || bs === be) [as, ae, bs, be] = slide(a, b, as, ae, bs, be, lo, hi);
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
// never past the change before it (`lo`) or the one after it (`hi`).
function slide(a, b, as, ae, bs, be, lo, hi) {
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

// Changes of `side` against base, as [start, end, text, side].
function hunks(base, other, side) {
  return diffText(base, other).map(([as, ae, bs, be]) => [as, ae, other.slice(bs, be), side]);
}

export function mergeText(base, ours, theirs) {
  base = String(base ?? '');
  ours = String(ours ?? '');
  theirs = String(theirs ?? '');
  if (ours === theirs) return { text: ours, clean: true };
  if (base === theirs) return { text: ours, clean: true };
  if (base === ours) return { text: theirs, clean: true };

  // By start; insertions before ranges at the same start; theirs first.
  const all = [...hunks(base, theirs, 1), ...hunks(base, ours, 0)].sort(
    (x, y) => x[0] - y[0] || (x[1] - x[0]) - (y[1] - y[0]) || y[3] - x[3],
  );

  const parts = [];
  let pos = 0;
  let clean = true;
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
    parts.push(base.slice(pos, start));
    pos = end;
    i = j;

    const mine = group.filter((h) => h[3] === 0);
    const yours = group.filter((h) => h[3] === 1);
    if (!mine.length || !yours.length) {
      for (const h of group) parts.push(h[2]);
      continue;
    }
    if (group.every((h) => h[0] === start && h[1] === start)) {
      // Insertions at one point: theirs, then ours.
      const t = yours.map((h) => h[2]).join('');
      const o = mine.map((h) => h[2]).join('');
      parts.push(t === o ? t : t + o);
      continue;
    }
    const same =
      mine.length === yours.length &&
      mine.every((h, k) => h[0] === yours[k][0] && h[1] === yours[k][1] && h[2] === yours[k][2]);
    if (same) {
      for (const h of mine) parts.push(h[2]);
      continue;
    }
    // An overlap: ours for this region.
    clean = false;
    let at = start;
    for (const h of mine) {
      parts.push(base.slice(at, h[0]), h[2]);
      at = h[1];
    }
    parts.push(base.slice(at, end));
  }
  parts.push(base.slice(pos));
  return { text: parts.join(''), clean };
}
