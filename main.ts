// Nonogram solver entry for "Build the best nonogram solver, 2 December 2026".
//
// Strategy (my own orchestration; the line solver, prober and DFS primitives come
// from the kit's shipped solver library, nonogram.mjs, Apache-2.0, Thomas Rosenau):
//   1. Line-solve every puzzle to a fixed point.
//   2. On small/medium puzzles (at most 2,500 cells) probe every unknown cell both
//      ways: a value that contradicts is ruled out, and the cells both trials agree
//      on are set. Probing is what cracks the 40-50 tier, where line solving stalls
//      but a single trial still contradicts often enough to cascade.
//   3. Depth-first search over single cells (the line with the fewest unknowns
//      first, filled before empty), with line solving at every node.
// Every decision is driven by counted work (line solves), never by the wall
// clock, so two executions write the same bytes. A puzzle that exhausts its
// budget is answered with its partial grid (unknown cells empty): a valid answer
// in the stated format, worth 0, but the entry still passes (every instance
// answered). Work is budgeted by puzzle size and shared across the set, so one
// hard puzzle cannot eat the whole 60-second wall.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { EMPTY, FILLED, UNKNOWN, lineSolve, probe, search } from './nonogram.mjs';

// The whole set's work budget, counted in line solves. On the practice set the
// six solvable puzzles cost about 86k; the rest is spread over the hard ones.
const GLOBAL_BUDGET = 300000;
// Probing only pays on puzzles this size or smaller: on the 60-70 tier a trial
// almost never contradicts, so probing there is spent work for nothing.
const PROBE_MAX_CELLS = 2500;

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function readPuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = lines.slice(1, 1 + height).map(clue);
  const cols = lines.slice(1 + height, 1 + height + width).map(clue);
  return { width, height, rows, cols };
}

function gridText(puzzle, grid) {
  const out = [];
  for (let y = 0; y < puzzle.height; y++) {
    let row = '';
    for (let x = 0; x < puzzle.width; x++) row += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

// A puzzle's work budget by size: the small tier solves in a few hundred line
// solves, the 40-50 tier needs room for probing plus search, and the 60-70 tier
// gets a bounded share because depth-first search cannot crack it.
function budgetFor(width, height) {
  const cells = width * height;
  if (cells <= 900) return 5000;
  if (cells <= 2500) return 90000;
  return 25000;
}

function solvePuzzle(puzzle, budget) {
  const grid = new Int8Array(puzzle.width * puzzle.height);
  let work = 0;
  const first = lineSolve(puzzle, grid, budget);
  work += first.work;
  if (first.status === 'solved') return { grid, work, solved: true };
  if (first.status === 'contradiction') return { grid, work, solved: false };
  if (puzzle.width * puzzle.height <= PROBE_MAX_CELLS && work < budget) {
    const probed = probe(puzzle, grid, budget - work);
    work += probed.work;
    if (probed.status === 'solved') return { grid, work, solved: true };
    if (probed.status === 'contradiction') return { grid, work, solved: false };
  }
  if (work < budget) {
    const found = search(puzzle, { limit: 1, budget: budget - work, probing: false, start: grid });
    work += found.work;
    if (found.solutions.length > 0) return { grid: found.solutions[0], work, solved: true };
  }
  return { grid, work, solved: false };
}

let spent = 0;
let solvedCount = 0;
for (const id of readdirSync(I).sort()) {
  const puzzle = readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const left = GLOBAL_BUDGET - spent;
  const budget = Math.max(Math.min(budgetFor(puzzle.width, puzzle.height), left), 500);
  const { grid, work, solved } = solvePuzzle(puzzle, budget);
  spent += work;
  if (solved) solvedCount++;
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
}
