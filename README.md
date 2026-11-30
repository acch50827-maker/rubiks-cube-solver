# Rubik's Cube Solver

[![make.fun](https://make.fun/api/competitions/rubiks-cube-solver-01-run-20261129/badge/acch50827-maker/rubiks-cube-solver/rank.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261129) [![make.fun](https://make.fun/api/competitions/rubiks-cube-solver-01-run-20261129/badge/acch50827-maker/rubiks-cube-solver/reward.svg)](https://make.fun/c/rubiks-cube-solver-01-run-20261129)

A from-scratch two-phase (Kociemba) solver for the 3×3×3 Rubik's Cube,
written for the make.fun bounty
[Build the best Rubik's Cube solver, 29 November 2026](https://make.fun/c/rubiks-cube-solver-01-run-20261129).

## How it works

- **Own cubie model** — corner/edge permutation and orientation, with
  face-turn tables generated at runtime (never copied from anywhere).
- **Phase 1** — IDA* search into the subgroup `<U, D, R2, L2, F2, B2>`,
  guided by a combined edge-orientation × corner-orientation pruning
  table (2048 × 2187 states, BFS-built at startup) plus the E-slice
  table.
- **Phase 2** — IDA* inside the subgroup, guided by two combined
  pruning tables (corner permutation × middle-edge permutation and
  U/D-edge permutation × middle-edge permutation, 40320 × 24 states
  each).
- **Search strategy** — phase-1 solutions are enumerated by increasing
  depth; each is completed in phase 2 with a cap that tightens as
  better totals are found, up to 300 phase-1 states per depth and a
  30,000,000-node budget per cube.
- **Verification** — every solution is replayed on the cube model
  before it is written; a solution that does not solve the cube is
  never emitted.
- **Deterministic** — the node budget, not the wall clock, limits the
  search, so two runs write byte-identical output.

## Usage

```
node main.ts
```

Reads `$MAKEFUN_INPUT_DIR/<id>/cube.txt` (default `/input`) — one
54-letter Kociemba facelet string per cube — and writes
`$MAKEFUN_OUTPUT_DIR/<id>/solution.txt` (default `/output`) with one
move string per cube, e.g. `U R' F2 ...`.

Node 22, standard library only, no network, no dependencies.

## Practice-set results

Measured with the kit's own scorer (`grade-local`, process driver),
10 cubes, two executions:

| Cube | Moves | Par | Points |
|------|------:|----:|-------:|
| i001 | 16 | 14 | 812.5 |
| i002 | 23 | 15 | 540.3 |
| i003 | 22 | 14 | 524.0 |
| i004 | 21 | 14 | 555.6 |
| i005 | 22 | 16 | 623.1 |
| i006 | 22 | 14 | 524.0 |
| i007 | 22 | 14 | 524.0 |
| i008 | 21 | 15 | 608.2 |
| i009 | 22 | 16 | 623.1 |
| i010 | 21 | 15 | 608.2 |

**Mean score 594.3 / 1000, average solution length 21.2 moves.**
Both executions finished in ~10.5 s of the 60 s wall budget and the
second run reproduced the first byte for byte.

## License

MIT — see [LICENSE](LICENSE).
