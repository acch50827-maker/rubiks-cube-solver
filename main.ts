// Rubik's Cube solver — Kociemba two-phase, written from scratch.
//
// One program answers 10 scrambled 3x3x3 cubes (facelet strings in
// $MAKEFUN_INPUT_DIR/<id>/cube.txt) with short move strings in
// $MAKEFUN_OUTPUT_DIR/<id>/solution.txt, half-turn metric, at most 60 s
// wall for the whole set. Deterministic: the search is budgeted by a
// fixed number of search nodes, never by the clock (no Date, no random).
//
// Method (my own implementation of the classic two-phase idea):
//   Phase 1: reach the subgroup <U, D, R2, L2, F2, B2> — all corners and
//   edges oriented and the four middle-slice edges inside the slice.
//   Phase 2: solve inside that subgroup. Both phases are IDA* searches
//   guided by pruning tables that this program builds itself at runtime
//   by breadth-first search from the solved state.
// Every move table and pruning table below is GENERATED here at runtime
// from the cube's move definitions; nothing is copied from any solver.
//
// Cube model: cubie form (corner/edge permutation + orientation). The
// six face turns are the kit's shared move definitions (the same model
// the generator and the checker use), and the facelet layout is
// Kociemba's order U, R, F, D, L, B.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';

// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges UR, UF, UL, UB,
// DR, DF, DL, DB, FR, FL, BL, BR — numbered in that order.
const URF = 0; const UFL = 1; const ULB = 2; const UBR = 3;
const DFR = 4; const DLF = 5; const DBL = 6; const DRB = 7;
const UR = 0; const UF = 1; const UL = 2; const UB = 3;
const DR = 4; const DF = 5; const DL = 6; const DB = 7;
const FR = 8; const FL = 9; const BL = 10; const BR = 11;

// The six face turns as cubie permutations and orientation changes:
// cp/to: corner at position `to` comes from `cp[to]`; co[to] is added.
// A clockwise quarter turn of the face, seen looking at that face.
const BASIC: { cp: number[]; co: number[]; ep: number[]; eo: number[] }[] = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Facelet indices: face f (0..5), position 1..9, row by row as the face
// is seen from outside, U up for the side faces.
const fIdx = (face: string, n: number): number => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET: number[][] = [
  [fIdx('U', 9), fIdx('R', 1), fIdx('F', 3)], [fIdx('U', 7), fIdx('F', 1), fIdx('L', 3)],
  [fIdx('U', 1), fIdx('L', 1), fIdx('B', 3)], [fIdx('U', 3), fIdx('B', 1), fIdx('R', 3)],
  [fIdx('D', 3), fIdx('F', 9), fIdx('R', 7)], [fIdx('D', 1), fIdx('L', 9), fIdx('F', 7)],
  [fIdx('D', 7), fIdx('B', 9), fIdx('L', 7)], [fIdx('D', 9), fIdx('R', 9), fIdx('B', 7)],
];
const EDGE_FACELET: number[][] = [
  [fIdx('U', 6), fIdx('R', 2)], [fIdx('U', 8), fIdx('F', 2)], [fIdx('U', 4), fIdx('L', 2)], [fIdx('U', 2), fIdx('B', 2)],
  [fIdx('D', 6), fIdx('R', 8)], [fIdx('D', 2), fIdx('F', 8)], [fIdx('D', 4), fIdx('L', 8)], [fIdx('D', 8), fIdx('B', 8)],
  [fIdx('F', 6), fIdx('R', 4)], [fIdx('F', 4), fIdx('L', 6)], [fIdx('B', 6), fIdx('L', 4)], [fIdx('B', 4), fIdx('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

interface Cubie { cp: number[]; co: number[]; ep: number[]; eo: number[] }

function solvedCube(): Cubie {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}

function cloneCube(c: Cubie): Cubie {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}

// Apply one basic face turn (face 0..5) to a cubie state, in place.
function turnFace(c: Cubie, face: number): void {
  const m = BASIC[face];
  const ncp = new Array(8); const nco = new Array(8);
  for (let to = 0; to < 8; to++) {
    const from = m.cp[to];
    ncp[to] = c.cp[from];
    nco[to] = (c.co[from] + m.co[to]) % 3;
  }
  const nep = new Array(12); const neo = new Array(12);
  for (let to = 0; to < 12; to++) {
    const from = m.ep[to];
    nep[to] = c.ep[from];
    neo[to] = (c.eo[from] + m.eo[to]) % 2;
  }
  c.cp = ncp; c.co = nco; c.ep = nep; c.eo = neo;
}

// Apply move number m (face * 3 + power: 0 quarter, 1 half, 2 counter-quarter).
function applyMove(c: Cubie, m: number): void {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) turnFace(c, face);
}

function applyMoves(c: Cubie, moves: number[]): void {
  for (const m of moves) applyMove(c, m);
}

function isSolved(c: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// Parse a 54-letter facelet string (Kociemba order) into cubie form.
// Corner orientation is read off the U/D facelet of each corner; edge
// orientation off whether its two facelets appear in colour order.
function fromFacelets(s: string): Cubie | null {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCube();
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

const moveName = (m: number): string => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---------- coordinates ----------
// Phase 1: twist (corner orientation, 3^7 = 2187), flip (edge
// orientation, 2^11 = 2048), slice (which 4 of 12 slots hold the middle
// edges FR/FL/BL/BR and in which order, C(12,4)*4! = 11880).
// Phase 2 (inside the subgroup): corner permutation (8! = 40320),
// permutation of the 8 U/D-layer edges (40320), permutation of the 4
// middle edges (4! = 24). A coordinate of 0 always means solved, except
// the slice, whose solved value is GOAL_SLICE (see below).

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
// Binomial table C[n][k] for n <= 12.
const CNK: number[][] = [];
for (let n = 0; n <= 12; n++) {
  CNK.push([]);
  for (let k = 0; k <= 12; k++) CNK[n][k] = k === 0 || k === n ? 1 : k > n ? 0 : CNK[n - 1][k - 1] + CNK[n - 1][k];
}

// Lehmer rank of a permutation of 0..n-1.
function permRank(a: number[]): number {
  let r = 0;
  for (let i = 0; i < a.length; i++) {
    let smaller = 0;
    for (let j = i + 1; j < a.length; j++) if (a[j] < a[i]) smaller++;
    r += smaller * FACT[a.length - 1 - i];
  }
  return r;
}

// Inverse of permRank: the permutation of 0..n-1 with the given rank.
function permUnrank(rank: number, n: number): number[] {
  const pool = [0, 1, 2, 3, 4, 5, 6, 7].slice(0, n);
  const out: number[] = [];
  let r = rank;
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = (r / f) | 0;
    r -= q * f;
    out.push(pool.splice(q, 1)[0]);
  }
  return out;
}

// Corner orientation as a base-3 number over the first seven corners.
function twistOf(co: number[]): number {
  let t = 0;
  for (let i = 6; i >= 0; i--) t = t * 3 + co[i];
  return t;
}
function twistDecode(t: number): number[] {
  const co = new Array(8).fill(0);
  let sum = 0;
  for (let i = 0; i < 7; i++) { co[i] = t % 3; sum += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}

// Edge orientation as bits over the first eleven edges.
function flipOf(eo: number[]): number {
  let f = 0;
  for (let i = 10; i >= 0; i--) f = f * 2 + eo[i];
  return f;
}
function flipDecode(f: number): number[] {
  const eo = new Array(12).fill(0);
  let sum = 0;
  for (let i = 0; i < 11; i++) { eo[i] = f % 2; sum += eo[i]; f = (f / 2) | 0; }
  eo[11] = sum % 2;
  return eo;
}

// Slice coordinate: colex rank of the 4 slots holding middle edges,
// times 24, plus the Lehmer rank of those edges in slot order.
function sliceOf(ep: number[]): number {
  const pos: number[] = [];
  const ord: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) { pos.push(i); ord.push(ep[i] - 8); }
  let rank = 0;
  for (let k = 0; k < 4; k++) rank += CNK[pos[k]][k + 1];
  return rank * 24 + permRank(ord);
}
function sliceDecode(s: number): number[] {
  const rank = (s / 24) | 0;
  const perm = permUnrank(s % 24, 4);
  const pos: number[] = [];
  let r = rank;
  for (let k = 4; k >= 1; k--) {
    let n = k - 1;
    while (CNK[n + 1][k] <= r) n++;
    pos.push(n);
    r -= CNK[n][k];
  }
  pos.reverse();
  const ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  const ud = [0, 1, 2, 3, 4, 5, 6, 7];
  let u = 0;
  for (let i = 0; i < 12; i++) {
    if (pos.includes(i)) ep[i] = perm[pos.indexOf(i)] + 8;
    else ep[i] = ud[u++];
  }
  return ep;
}
// Solved slice: middle edges in slots 8,9,10,11 in order.
const GOAL_SLICE = sliceOf([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);

function cpOf(cp: number[]): number { return permRank(cp); }
function epUDOf(ep: number[]): number { return permRank(ep.slice(0, 8)); }
function epEOf(ep: number[]): number { return permRank(ep.slice(8, 12).map((x) => x - 8)); }

// ---------- move tables (generated at runtime) ----------
// twistMove[t*18+m], flipMove[f*18+m], sliceMove[s*18+m]: coordinate
// after applying move m (0..17) to the state named by the coordinate.
// cpMove, epUDMove, epEMove: same for phase-2 moves (10 of them).

const P2MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16]; // U U2 U' D D2 D' R2 L2 F2 B2

function buildTwistMove(): Uint16Array {
  const tab = new Uint16Array(2187 * 18);
  for (let t = 0; t < 2187; t++) {
    const co = twistDecode(t);
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0;
      const times = (m % 3) + 1;
      let cur = co;
      for (let k = 0; k < times; k++) {
        const b = BASIC[face];
        const nc = new Array(8);
        for (let to = 0; to < 8; to++) nc[to] = (cur[b.cp[to]] + b.co[to]) % 3;
        cur = nc;
      }
      tab[t * 18 + m] = twistOf(cur);
    }
  }
  return tab;
}

function buildFlipMove(): Uint16Array {
  const tab = new Uint16Array(2048 * 18);
  for (let f = 0; f < 2048; f++) {
    const eo = flipDecode(f);
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0;
      const times = (m % 3) + 1;
      let cur = eo;
      for (let k = 0; k < times; k++) {
        const b = BASIC[face];
        const ne = new Array(12);
        for (let to = 0; to < 12; to++) ne[to] = (cur[b.ep[to]] + b.eo[to]) % 2;
        cur = ne;
      }
      tab[f * 18 + m] = flipOf(cur);
    }
  }
  return tab;
}

function buildSliceMove(): Uint16Array {
  const tab = new Uint16Array(11880 * 18);
  for (let s = 0; s < 11880; s++) {
    const ep = sliceDecode(s);
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0;
      const times = (m % 3) + 1;
      let cur = ep;
      for (let k = 0; k < times; k++) {
        const b = BASIC[face];
        const ne = new Array(12);
        for (let to = 0; to < 12; to++) ne[to] = cur[b.ep[to]];
        cur = ne;
      }
      tab[s * 18 + m] = sliceOf(cur);
    }
  }
  return tab;
}

function buildCpMove(): Uint16Array {
  const tab = new Uint16Array(40320 * 10);
  for (let c = 0; c < 40320; c++) {
    const cp = permUnrank(c, 8);
    for (let j = 0; j < 10; j++) {
      const m = P2MOVES[j];
      const face = (m / 3) | 0;
      const times = (m % 3) + 1;
      let cur = cp;
      for (let k = 0; k < times; k++) {
        const b = BASIC[face];
        const nc = new Array(8);
        for (let to = 0; to < 8; to++) nc[to] = cur[b.cp[to]];
        cur = nc;
      }
      tab[c * 10 + j] = permRank(cur);
    }
  }
  return tab;
}

function buildEpUDMove(): Uint16Array {
  const tab = new Uint16Array(40320 * 10);
  for (let e = 0; e < 40320; e++) {
    const ep = permUnrank(e, 8).concat([8, 9, 10, 11]);
    for (let j = 0; j < 10; j++) {
      const m = P2MOVES[j];
      const face = (m / 3) | 0;
      const times = (m % 3) + 1;
      let cur = ep;
      for (let k = 0; k < times; k++) {
        const b = BASIC[face];
        const ne = new Array(12);
        for (let to = 0; to < 12; to++) ne[to] = cur[b.ep[to]];
        cur = ne;
      }
      tab[e * 10 + j] = permRank(cur.slice(0, 8));
    }
  }
  return tab;
}

function buildEpEMove(): Uint8Array {
  const tab = new Uint8Array(24 * 10);
  for (let e = 0; e < 24; e++) {
    const ep = [0, 1, 2, 3, 4, 5, 6, 7].concat(permUnrank(e, 4).map((x) => x + 8));
    for (let j = 0; j < 10; j++) {
      const m = P2MOVES[j];
      const face = (m / 3) | 0;
      const times = (m % 3) + 1;
      let cur = ep;
      for (let k = 0; k < times; k++) {
        const b = BASIC[face];
        const ne = new Array(12);
        for (let to = 0; to < 12; to++) ne[to] = cur[b.ep[to]];
        cur = ne;
      }
      tab[e * 10 + j] = permRank(cur.slice(8, 12).map((x) => x - 8));
    }
  }
  return tab;
}

// ---------- pruning tables (breadth-first search from solved) ----------
function bfsPrune(size: number, goal: number, moveCount: number, moveTab: Uint16Array | Uint8Array): Int8Array {
  const dist = new Int8Array(size).fill(-1);
  const queue = new Int32Array(size);
  let head = 0; let tail = 0;
  dist[goal] = 0;
  queue[tail++] = goal;
  while (head < tail) {
    const s = queue[head++];
    const d = dist[s];
    for (let m = 0; m < moveCount; m++) {
      const ns = moveTab[s * moveCount + m];
      if (dist[ns] < 0) { dist[ns] = d + 1; queue[tail++] = ns; }
    }
  }
  return dist;
}

// Combined phase-2 tables: corner permutation x middle-edge permutation
// and U/D-edge permutation x middle-edge permutation (40320 * 24 =
// 967,680 states each). The single-coordinate distances underestimate
// badly on their own (a random subgroup state sits ~8 from solved in
// corners but ~10-12 when corners and middle edges must be solved
// together), so the pair distances prune far more. Built by BFS over
// the pair using the single-coordinate move tables.
function bfsPrunePair(sizeA: number, sizeB: number, moveCount: number, moveA: Uint16Array | Uint8Array, moveB: Uint16Array | Uint8Array): Int8Array {
  const size = sizeA * sizeB;
  const dist = new Int8Array(size).fill(-1);
  const queue = new Int32Array(size);
  let head = 0; let tail = 0;
  dist[0] = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const s = queue[head++];
    const d = dist[s];
    const a = (s / sizeB) | 0;
    const b = s % sizeB;
    const ab = a * moveCount;
    const bb = b * moveCount;
    for (let m = 0; m < moveCount; m++) {
      const ns = moveA[ab + m] * sizeB + moveB[bb + m];
      if (dist[ns] < 0) { dist[ns] = d + 1; queue[tail++] = ns; }
    }
  }
  return dist;
}
// Combined phase-1 table: edge orientation x corner orientation
// (2048 * 2187 = 4,478,976 states). The single-coordinate distances
// underestimate badly on their own (a random cube sits ~5 from the
// subgroup in each), so their max prunes far too little; the pair's
// distance is much closer to the true phase-1 distance. Built by BFS
// over the pair using the two single-coordinate move tables.
function bfsPruneFT(): Int8Array {
  const size = 2048 * 2187;
  const dist = new Int8Array(size).fill(-1);
  const queue = new Int32Array(size);
  let head = 0; let tail = 0;
  dist[0] = 0;
  queue[tail++] = 0;
  while (head < tail) {
    const s = queue[head++];
    const d = dist[s];
    const fl = (s / 2187) | 0;
    const tw = s % 2187;
    const fb = fl * 18;
    const tb = tw * 18;
    for (let m = 0; m < 18; m++) {
      const ns = FL_M[fb + m] * 2187 + TW_M[tb + m];
      if (dist[ns] < 0) { dist[ns] = d + 1; queue[tail++] = ns; }
    }
  }
  return dist;
}

// ---------- search ----------
// All tables are built once, up front, in buildTables().
let TW_M!: Uint16Array; let FL_M!: Uint16Array; let SL_M!: Uint16Array;
let CP_M!: Uint16Array; let EU_M!: Uint16Array; let EE_M!: Uint8Array;
let SL_P!: Int8Array;
let FT_P!: Int8Array; // combined flip x twist, phase 1
let CPE_P!: Int8Array; // combined corner perm x middle-edge perm, phase 2
let EUE_P!: Int8Array; // combined U/D-edge perm x middle-edge perm, phase 2

function buildTables(): void {
  TW_M = buildTwistMove();
  FL_M = buildFlipMove();
  SL_M = buildSliceMove();
  CP_M = buildCpMove();
  EU_M = buildEpUDMove();
  EE_M = buildEpEMove();
  SL_P = bfsPrune(11880, GOAL_SLICE, 18, SL_M);
  FT_P = bfsPruneFT();
  CPE_P = bfsPrunePair(40320, 24, 10, CP_M, EE_M);
  EUE_P = bfsPrunePair(40320, 24, 10, EU_M, EE_M);
}

// Faces opposite each other: U(0)-D(3), R(1)-L(4), F(2)-B(5).
function opposite(a: number, b: number): boolean {
  return a >= 0 && ((a + 3) % 6) === b;
}

// Deterministic node budget: the search stops expanding once this many
// nodes have been visited in the current cube. No clock is ever read.
let nodes = 0;
let NODE_BUDGET = 30000000;

// Phase-2 search: from (cp, eu, ee) find a sequence of at most maxDepth
// phase-2 moves reaching solved. path holds the moves found so far.
let p2Path: number[] = [];

function dfs2(cp: number, eu: number, ee: number, depth: number, maxDepth: number, lastFace: number): boolean {
  if (nodes++ > NODE_BUDGET) return false;
  if (depth === maxDepth) return cp === 0 && eu === 0 && ee === 0;
  const h = Math.max(CPE_P[cp * 24 + ee], EUE_P[eu * 24 + ee]);
  if (depth + h > maxDepth) return false;
  for (let j = 0; j < 10; j++) {
    const m = P2MOVES[j];
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace >= 0 && opposite(face, lastFace) && face < lastFace) continue;
    p2Path.push(m);
    if (dfs2(CP_M[cp * 10 + j], EU_M[eu * 10 + j], EE_M[ee * 10 + j], depth + 1, maxDepth, face)) return true;
    p2Path.pop();
    if (nodes > NODE_BUDGET) return false;
  }
  return false;
}

// Phase-2 driver: iterative deepening from the heuristic lower bound.
function phase2(cp: number, eu: number, ee: number, cap: number): number[] | null {
  if (cap < 0) return null;
  const lb = Math.max(CPE_P[cp * 24 + ee], EUE_P[eu * 24 + ee]);
  for (let d = lb; d <= cap; d++) {
    p2Path = [];
    if (dfs2(cp, eu, ee, 0, d, -1)) return p2Path.slice();
    if (nodes > NODE_BUDGET) return null;
  }
  return null;
}

// Phase-1 search: enumerate solutions of exactly maxDepth moves reaching
// the subgroup. onSolution receives each phase-1 path; returning true
// stops the enumeration.
let p1Path: number[] = [];

function dfs1(tw: number, fl: number, sl: number, depth: number, maxDepth: number, lastFace: number, onSolution: (p: number[]) => boolean): boolean {
  if (nodes++ > NODE_BUDGET) return true; // stop everything
  if (depth === maxDepth) {
    if (tw === 0 && fl === 0 && sl === GOAL_SLICE) return onSolution(p1Path.slice());
    return false;
  }
  const h = Math.max(FT_P[fl * 2187 + tw], SL_P[sl]);
  if (depth + h > maxDepth) return false;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace >= 0 && opposite(face, lastFace) && face < lastFace) continue;
    p1Path.push(m);
    if (dfs1(TW_M[tw * 18 + m], FL_M[fl * 18 + m], SL_M[sl * 18 + m], depth + 1, maxDepth, face, onSolution)) return true;
    p1Path.pop();
    if (nodes > NODE_BUDGET) return true;
  }
  return false;
}

// Solve one cube. Returns the move list, or null when the node budget
// runs out before any solution is found.
//
// Strategy: enumerate phase-1 solutions by increasing depth (a shorter
// phase-1 prefix leaves more room for a short phase-2 completion), and
// complete each in phase 2 with a cap that tightens as better totals are
// found. Depths at or above the best total found so far cannot improve
// it, so the loop stops there. The combined flip/twist and pair pruning
// tables keep both searches affordable. (Ranking the phase-1 states by
// their phase-2 lower bound was tried and discarded: the bound predicts
// the true completion length too weakly, and collecting enough states
// to rank cost more nodes than it saved.)
function solveCube(start: Cubie): number[] | null {
  const tw0 = twistOf(start.co);
  const fl0 = flipOf(start.eo);
  const sl0 = sliceOf(start.ep);
  let best: number[] | null = null;
  let bestLen = 31; // longer than any two-phase solution (12 + 18)
  for (let d1 = 0; d1 <= 12 && d1 < bestLen; d1++) {
    if (nodes > NODE_BUDGET) break;
    let tried = 0;
    p1Path = [];
    dfs1(tw0, fl0, sl0, 0, d1, -1, (p1) => {
      tried++;
      if (tried > 300) return true; // enough phase-1 states at this depth
      if (nodes > NODE_BUDGET) return true;
      // Phase-2 coordinates of the state after the phase-1 moves.
      const mid = cloneCube(start);
      applyMoves(mid, p1);
      const cp = cpOf(mid.cp);
      const eu = epUDOf(mid.ep);
      const ee = epEOf(mid.ep);
      const cap = Math.min(18, bestLen - 1 - d1);
      const sol2 = phase2(cp, eu, ee, cap);
      if (sol2 !== null) {
        best = p1.concat(sol2);
        bestLen = best.length;
      }
      return nodes > NODE_BUDGET;
    });
  }
  return best;
}

// ---------- main ----------
function main(): void {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  buildTables();
  const ids = readdirSync(I).sort();
  for (const id of ids) {
    nodes = 0;
    let moves: number[] | null = null;
    try {
      const text = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
      const cube = fromFacelets(text);
      if (cube !== null) {
        moves = solveCube(cube);
        // Verify by replaying: a solution that does not solve scores 0.
        if (moves !== null) {
          const check = cloneCube(cube);
          applyMoves(check, moves);
          if (!isSolved(check)) moves = null;
        }
      }
    } catch {
      moves = null;
    }
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), moves === null ? '\n' : moves.map(moveName).join(' ') + '\n');
  }
}

main();
