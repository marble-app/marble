// What changed between two texts, in whole words: [[aStart, aEnd, bStart, bEnd]…].
// For drawing only. What two people's edits come to is worked out by the host.
const TOKEN = /[\p{L}\p{N}_’']+|\s+|[^\p{L}\p{N}_\s’']/gu;

export function diffWords(a, b) {
  a = String(a ?? ''); b = String(b ?? '');
  if (a === b) return [];
  const cut = (s) => [...s.matchAll(TOKEN)].map((m) => ({ t: m[0], at: m.index, to: m.index + m[0].length }));
  let A = cut(a), B = cut(b), lo = 0;
  while (lo < A.length && lo < B.length && A[lo].t === B[lo].t) lo += 1;
  let ha = A.length, hb = B.length;
  while (ha > lo && hb > lo && A[ha - 1].t === B[hb - 1].t) { ha -= 1; hb -= 1; }
  const n = ha - lo, m = hb - lo, at = (list, i, s) => (i < list.length ? list[i].at : s.length);
  const out = [];
  const say = (i, j, k, l) => { // tokens i…j of A became k…l of B
    if (i === j && k === l) return;
    out.push([at(A, i, a), j > i ? A[j - 1].to : at(A, i, a), at(B, k, b), l > k ? B[l - 1].to : at(B, k, b)]);
  };
  if (!n || !m || n * m > 1_500_000) say(lo, ha, lo, hb);
  else {
    // The longest run of words the two have in common, in order.
    const w = m + 1, len = new Uint16Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i -= 1) for (let j = m - 1; j >= 0; j -= 1) len[i * w + j] = A[lo + i].t === B[lo + j].t ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
    let i = 0, j = 0, si = 0, sj = 0;
    while (i < n && j < m) {
      if (A[lo + i].t === B[lo + j].t) { say(lo + si, lo + i, lo + sj, lo + j); i += 1; j += 1; si = i; sj = j; } else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) i += 1; else j += 1;
    }
    say(lo + si, ha, lo + sj, hb);
  }
  // Two changes with a word or less between them read as one; and where little
  // is left of the old words, the whole of them changed.
  const near = [];
  for (const h of out) {
    const l = near.at(-1), mid = l ? a.slice(l[1], h[0]) : '';
    if (l && mid.length < 9 && mid.trim().split(/\s+/).length < 2 && !/[.!?\n]/.test(mid)) { l[1] = h[1]; l[3] = h[3]; } else near.push([...h]);
  }
  const kept = a.length - near.reduce((s, h) => s + h[1] - h[0], 0);
  return a.length > 24 && kept / a.length < 0.3 ? [[0, a.length, 0, b.length]] : near;
}

// Both of two answers to one question: what they share once, and where they
// differ the first and then the second.
export function bothWords(a, b) {
  let out = '', at = 0;
  for (const [as, ae, bs, be] of diffWords(a, b)) {
    out += a.slice(at, ae) + (ae > as && be > bs ? ' / ' : '') + b.slice(bs, be);
    at = ae;
  }
  return out + a.slice(at);
}

export const short = (v, n = 40) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s; };
