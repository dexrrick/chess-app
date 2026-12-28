/**
 * drills.js — the Practice mode mini-games.
 *
 * Two drills, both kid-first, and both auto-scale across three levels
 * (1 = easy, 2 = hard, 3 = expert) chosen from recent performance:
 *
 *   free-piece  — 64+ curated realistic opening/middlegame/endgame positions
 *                 (including pinned-defender traps, defended decoys, and
 *                 choose-the-bigger-prize puzzles) PLUS a live procedural
 *                 free-piece generator so puzzles never repeat or feel stale.
 *
 *   mate-one    — "checkmate in one move": 15 parameterized mating families
 *                 spanning corners, flanks, files, and ranks, PLUS a curated
 *                 bank of realistic full-board game checkmates (Scholar's,
 *                 Fool's, Caro-Kann smothered, Legal's, Opera, back-rank, etc.).
 *                 Every candidate is re-verified live with chess.js.
 *
 * Everything here takes a `Chess` constructor as an argument so the module has
 * no static dependency on chess.js and stays unit-testable in Node.
 */

import { PIECE_NAMES, PIECE_VALUES } from './pieces.js';

export const DRILL_IDS = ['free-piece', 'mate-one'];

export const DRILL_LABELS = {
  'free-piece': 'Find the free piece',
  'mate-one': 'Checkmate in one'
};

export const FREE_PIECE_MOTIFS = [
  'pawn-capture',
  'knight-capture',
  'bishop-long-range',
  'rook-file',
  'rook-rank',
  'queen-diagonal',
  'queen-line',
  'multiple-captures',
  'best-value-target',
  'decoy-capture',
  'pinned-defender',
  'hidden-attacker',
  'high-value-target',
  'clean-capture'
];

/** A resilient session-local (and cross-session baseId-aware) diversity scheduler. */
export class PuzzleScheduler {
  constructor(recent = [], usedBases = []) {
    this.recent = recent.slice(-8);
    this.used = new Set();
    this.usedBases = new Set(usedBases);
    this.motifCounts = new Map();
  }

  allows(puzzle, options = {}) {
    if (!puzzle || this.used.has(puzzle.id)) return false;
    const last = this.recent[this.recent.length - 1];
    const {
      relaxSide = false,
      relaxMotif = false,
      relaxFrequency = false,
      relaxBase = false,
      relaxPiece = false,
      relaxLanding = false
    } = options;

    if (!relaxBase && puzzle.baseId && this.usedBases.has(puzzle.baseId)) return false;
    if (!relaxMotif && last && last.motif === puzzle.motif) return false;
    if (!relaxFrequency && this.recent.filter((p) => p.motif === puzzle.motif).length >= 2) return false;
    if (!relaxSide && last && last.sideToMove === puzzle.sideToMove) return false;
    if (!relaxPiece && last && puzzle.solutionPiece && last.solutionPiece === puzzle.solutionPiece) return false;
    if (!relaxLanding && last && puzzle.target?.to && last.targetSquare === puzzle.target.to) return false;
    return true;
  }

  record(puzzle) {
    this.used.add(puzzle.id);
    if (puzzle.baseId) this.usedBases.add(puzzle.baseId);
    if (puzzle.motif) {
      this.motifCounts.set(puzzle.motif, (this.motifCounts.get(puzzle.motif) || 0) + 1);
    }
    this.recent.push({
      id: puzzle.id,
      baseId: puzzle.baseId || null,
      motif: puzzle.motif,
      sideToMove: puzzle.sideToMove,
      solutionPiece: puzzle.solutionPiece,
      attackerPiece: puzzle.attackerPiece,
      targetPiece: puzzle.targetPiece,
      targetSquare: puzzle.target?.to
    });
    this.recent = this.recent.slice(-8);
  }

  chooseMotif(motifs, rng = Math.random) {
    const lastMotif = this.recent[this.recent.length - 1]?.motif;
    const eligible = motifs.filter((m) => m !== lastMotif);
    const pool = eligible.length ? eligible : motifs;
    const minCount = Math.min(...pool.map((m) => this.motifCounts.get(m) || 0));
    const tied = pool.filter((m) => (this.motifCounts.get(m) || 0) === minCount);
    return tied[Math.floor(rng() * tied.length)];
  }
}

/** Take the other side. */
const other = (c) => (c === 'w' ? 'b' : 'w');
const FILES = 'abcdefgh';
const sqName = (f, r) => FILES[f] + (r + 1);
const pick = (arr, rng = Math.random) => arr[Math.floor(rng() * arr.length)];

/** Rotate the board 180 degrees and exchange colours. */
export function invertPuzzleFen(fen) {
  const [placement, turn, , , half = '0', full = '1'] = fen.split(' ');
  const rows = placement.split('/').reverse().map((row) => {
    const expanded = row.replace(/[1-8]/g, (n) => ' '.repeat(Number(n))).split('').reverse()
      .map((p) => p === ' ' ? p : (p === p.toUpperCase() ? p.toLowerCase() : p.toUpperCase())).join('');
    return expanded.replace(/ {1,8}/g, (spaces) => String(spaces.length));
  });
  return `${rows.join('/')} ${other(turn)} - - ${half} ${full}`;
}

export function mirrorPuzzleFen(fen) {
  const [placement, turn, , , half = '0', full = '1'] = fen.split(' ');
  const rows = placement.split('/').map((row) => {
    const expanded = row.replace(/[1-8]/g, (n) => ' '.repeat(Number(n))).split('').reverse().join('');
    return expanded.replace(/ {1,8}/g, (spaces) => String(spaces.length));
  });
  return `${rows.join('/')} ${turn} - - ${half} ${full}`;
}

function mirrorBoardH(board) {
  const out = {};
  for (const [sq, p] of Object.entries(board)) {
    const f = 7 - FILES.indexOf(sq[0]);
    const r = parseInt(sq[1], 10) - 1;
    out[sqName(f, r)] = p;
  }
  return out;
}

/** Auto-scaling level picker: streak 3 -> level 2, streak 7 -> level 3. */
export function levelForStreak(streak) {
  if (streak >= 7) return 3;
  if (streak >= 3) return 2;
  return 1;
}

function flippedTurnFen(fen) {
  const [pieces, turn, , , half, full] = fen.split(' ');
  return [pieces, other(turn), '-', '-', half, full].join(' ');
}

/** Is `sq` defended by the side NOT to move? */
export function isSquareDefended(Chess, fen, sq) {
  try {
    const flipped = new Chess(flippedTurnFen(fen));
    return flipped.moves({ verbose: true }).some((m) => m.to === sq);
  } catch {
    return false;
  }
}

/** A capture is only a clean win when the landing piece cannot be recaptured immediately. */
export function hasImmediateRecapture(Chess, chess, move) {
  try {
    const after = new Chess(chess.fen());
    const played = after.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
    return !!played && after.moves({ verbose: true }).some((reply) => reply.captured && reply.to === played.to);
  } catch {
    return true;
  }
}

/** All captures the side to move can make right now with no immediate legal recapture. */
export function findHangingCaptures(Chess, chess) {
  const picks = [];
  for (const m of chess.moves({ verbose: true })) {
    if (!m.captured) continue;
    const value = PIECE_VALUES[m.captured] || 0;
    picks.push({ from: m.from, to: m.to, san: m.san, captured: m.captured, value });
  }
  return picks
    .filter((p) => !hasImmediateRecapture(Chess, chess, p))
    .sort((a, b) => b.value - a.value || a.san.localeCompare(b.san));
}

function boardPhase(chess) {
  let total = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (sq) total += PIECE_VALUES[sq.type] || 0;
    }
  }
  if (total > 40) return 'opening';
  if (total > 20) return 'middlegame';
  return 'endgame';
}

/* ---- Direct pseudo-attack helper for detecting pinned defenders ---- */
const KNIGHT_D = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
const KING_D = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const BISHOP_R = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ROOK_R = [[-1, 0], [1, 0], [0, -1], [0, 1]];

function findPinnedDefenderForCapture(Chess, chess, move) {
  try {
    const enemy = other(chess.turn());
    const board = chess.board();
    const tf = FILES.indexOf(move.to[0]);
    const tr = parseInt(move.to[1], 10) - 1;
    const pieceAt = (f, r) => (f < 0 || f > 7 || r < 0 || r > 7 ? null : board[7 - r][f]);

    const pseudoDefenders = [];
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = pieceAt(f, r);
        if (!p || p.color !== enemy) continue;
        if (sqName(f, r) === move.from) continue; // captured attacker doesn't exist
        const df = tf - f;
        const dr = tr - r;
        let attacks = false;
        if (p.type === 'p') {
          const dir = enemy === 'w' ? 1 : -1;
          attacks = dr === dir && Math.abs(df) === 1;
        } else if (p.type === 'n') {
          attacks = KNIGHT_D.some(([x, y]) => x === df && y === dr);
        } else if (p.type === 'k') {
          attacks = KING_D.some(([x, y]) => x === df && y === dr);
        } else {
          const rays = p.type === 'b' ? BISHOP_R : p.type === 'r' ? ROOK_R : [...BISHOP_R, ...ROOK_R];
          for (const [rx, ry] of rays) {
            let nf = f + rx, nr = r + ry;
            while (nf >= 0 && nf <= 7 && nr >= 0 && nr <= 7) {
              if (nf === tf && nr === tr) { attacks = true; break; }
              if (pieceAt(nf, nr)) break;
              nf += rx; nr += ry;
            }
            if (attacks) break;
          }
        }
        if (attacks) pseudoDefenders.push({ piece: p.type, square: sqName(f, r) });
      }
    }

    if (pseudoDefenders.length === 0) return null;
    // We already know there is NO legal recapture after move; verify that at
    // least one pseudo-defender was NOT the enemy king walking into check.
    const pinned = pseudoDefenders.find((d) => d.piece !== 'k');
    return pinned || null;
  } catch {
    return null;
  }
}

/** Non-spoiler captions varied by motif and level. */
function describeFreePiece(captured, to, color, { motif = 'clean-capture', needBest = false, decoyCount = 0, phase = 'middlegame' } = {}) {
  let caption;
  if (motif === 'pinned-defender') {
    caption = 'A defender might be pinned to the king — look closely!';
  } else if (motif === 'best-value-target' || (needBest && motif === 'multiple-captures')) {
    caption = 'More than one piece is loose — find and grab the bigger prize!';
  } else if (motif === 'decoy-capture' || decoyCount >= 2) {
    caption = 'Watch out for defended traps — only one capture is truly free!';
  } else if (motif === 'bishop-long-range' || motif === 'rook-file' || motif === 'rook-rank' || motif === 'queen-diagonal' || motif === 'queen-line') {
    caption = 'Check the long diagonals and open files for an unguarded piece!';
  } else if (motif === 'knight-capture') {
    caption = 'Check every jump and attack — one enemy piece has no defenders!';
  } else if (motif === 'high-value-target') {
    caption = 'A big piece was left unprotected — can you win it cleanly?';
  } else if (phase === 'opening') {
    caption = 'Someone slipped in the opening — spot the unguarded piece!';
  } else if (phase === 'endgame') {
    caption = 'Endgame alert: one piece is hanging with no friend to guard it.';
  } else {
    caption = 'One enemy piece has no defenders — scan the board and win it!';
  }

  return {
    goal: 'Grab the piece that is all alone!',
    caption,
    hint: `Their ${PIECE_NAMES[captured]} on ${to} is wide open — play ${captured === 'k' ? 'the move' : 'the capture'} that wins it.`
  };
}

/** Classify the tactical/visual signature of a free piece puzzle. */
export function detectFreePieceMotif(Chess, chess, best, picks = [], difficulty = 1, pinnedDefender = null, precomputedDecoys = null) {
  if (!best) return 'clean-capture';
  if (pinnedDefender) return 'pinned-defender';
  const attacker = chess.get(best.from);
  if (!attacker) return 'clean-capture';
  const targetType = best.captured;
  const targetVal = best.value || PIECE_VALUES[targetType] || 0;

  const fromF = best.from.charCodeAt(0) - 97, fromR = parseInt(best.from[1], 10);
  const toF = best.to.charCodeAt(0) - 97, toR = parseInt(best.to[1], 10);
  const df = Math.abs(fromF - toF), dr = Math.abs(fromR - toR);
  const dist = Math.max(df, dr);

  const defendedDecoys = Array.isArray(precomputedDecoys)
    ? precomputedDecoys
    : chess.moves({ verbose: true }).filter((m) => m.captured && hasImmediateRecapture(Chess, chess, m));

  if (picks.length >= 2) {
    if (picks[0].value > picks[1].value) return 'best-value-target';
    return 'multiple-captures';
  }

  if (targetVal >= 5 && (attacker.type === 'p' || attacker.type === 'n' || attacker.type === 'b')) {
    return 'high-value-target';
  }

  if (defendedDecoys.length >= 2 && difficulty >= 2) {
    return 'decoy-capture';
  }

  if (dist >= 4 && (attacker.type === 'b' || attacker.type === 'r' || attacker.type === 'q')) {
    if (attacker.type === 'b') return 'bishop-long-range';
    if (attacker.type === 'r') return df === 0 ? 'rook-file' : 'rook-rank';
    if (attacker.type === 'q') return df === dr ? 'queen-diagonal' : 'queen-line';
    return 'hidden-attacker';
  }

  if (attacker.type === 'p') return 'pawn-capture';
  if (attacker.type === 'n') return 'knight-capture';
  if (attacker.type === 'b') return 'bishop-long-range';
  if (attacker.type === 'r') return df === 0 ? 'rook-file' : 'rook-rank';
  if (attacker.type === 'q') return df === dr ? 'queen-diagonal' : 'queen-line';

  if (targetVal >= 5) return 'high-value-target';
  return 'clean-capture';
}

function makeFreePieceExplanation(attackerType, targetType, targetSq, attackerSq, san, opponentColor, defendedDecoys = [], pinnedDefender = null, altBest = null) {
  const aName = PIECE_NAMES[attackerType] || 'piece';
  const tName = PIECE_NAMES[targetType] || 'piece';
  const opp = opponentColor === 'w' ? 'White' : 'Black';
  let text;
  if (pinnedDefender) {
    text = `With ${san}, your ${aName} takes the ${tName} on ${targetSq}! It looked guarded by their ${PIECE_NAMES[pinnedDefender.piece]} on ${pinnedDefender.square}, but that defender is pinned to the king and cannot recapture.`;
  } else {
    text = `The ${aName} on ${attackerSq} safely captures the ${tName} on ${targetSq} with ${san}. ${opp} has no defenders to take it back, winning a free ${tName}!`;
  }
  if (altBest && altBest.value < (PIECE_VALUES[targetType] || 0)) {
    text += ` That also beats taking the smaller ${PIECE_NAMES[altBest.captured]} on ${altBest.to}.`;
  } else if (defendedDecoys.length > 0) {
    const decoy = defendedDecoys[0];
    const dName = PIECE_NAMES[decoy.captured] || 'piece';
    text += ` Taking the ${dName} on ${decoy.to} looked tempting, but it was defended and would have been recaptured.`;
  }
  return text;
}

function makeFreePieceHints(targetSq, attackerSq, targetType, attackerType, pinnedDefender = null) {
  const tName = PIECE_NAMES[targetType] || 'piece';
  const aName = PIECE_NAMES[attackerType] || 'piece';
  const fileChar = targetSq[0];
  const rankNum = parseInt(targetSq[1], 10);
  const side = (fileChar <= 'd') ? 'queenside (a–d files)' : 'kingside (e–h files)';
  const area = (rankNum >= 5) ? 'on the upper half of the board' : 'on the lower half of the board';

  return [
    pinnedDefender
      ? 'Check whether any enemy defender is actually pinned to their king!'
      : 'Look at every enemy piece you can capture and ask: "Can they take back?"',
    `Focus carefully on the ${side}, especially ${area}.`,
    `Your ${aName} can safely win an enemy ${tName}!`,
    `Use your ${aName} on ${attackerSq} to capture the ${tName} on ${targetSq}!`
  ];
}

/** Free-piece difficulty knobs. */
const FREE_LEVELS = {
  1: { value: 3, needBest: false },
  2: { value: 4, needBest: true },
  3: { value: 4, needBest: true }
};

/** 64+ verified, varied Free Piece FENs spanning openings, pinned defenders,
 *  middlegames, decoys, multiple captures, and clean endgames. */
const CURATED_FREE_ENTRIES = [
  // --- Realistic Openings (1..9, difficulty 1) ---
  { fen: 'r1b1kbnr/pppp1ppp/2n5/4p3/2B1P2q/5N2/PPPP1PPP/RNBQK2R w KQkq - 2 4', d: 1 },
  { fen: 'r1bqkb1r/pppp1ppp/2n5/4p3/2B1n3/2N5/PPPP1PPP/R1BQK1NR w KQkq - 0 4', d: 1 },
  { fen: 'r1b1kbnr/pppp1ppp/2n5/4p3/4P3/5N1q/PPPP1PPP/RNBQKB1R w KQkq - 2 4', d: 1 },
  { fen: 'r1bqk1nr/pppp1ppp/2n5/4p3/2bPP3/5N2/PPP2PPP/RNBQKB1R w KQkq - 1 4', d: 1 },
  { fen: 'rn1qkbnr/ppp1pppp/8/3p4/3P1b2/2N2N2/PPP1PPPP/R1BQKB1R w KQkq - 2 4', d: 1 },
  { fen: 'r1bqkb1r/ppp2ppp/4p3/3pn3/3PP3/2N5/PPP2PPP/R1BQKBNR w KQkq - 1 4', d: 1 },
  { fen: 'rn1qkbnr/pp2pppp/2p5/3p4/3P1b2/4P3/PPP2PPP/RNBQKBNR w KQkq - 1 4', d: 1 },
  { fen: 'r1bqk1nr/pppp1ppp/2n5/4p3/2B1P3/2N2N2/PPPPbPPP/R1BQK2R w KQkq - 2 5', d: 1 },
  { fen: 'r1bqk1nr/pppp1ppp/2n5/4p3/4P3/3b1N2/PPPPBPPP/RNBQK2R w KQkq - 1 4', d: 1 },

  // --- Original verified middlegames (10..33) ---
  { fen: 'rBbqkb1r/1p1ppp2/6p1/pNp2n1p/3P3P/1P6/P1P1PPP1/R2QKBNR b KQkq - 0 7', d: 1 },
  { fen: 'r2qkb1r/pbppp2p/Qp3ppn/8/5P2/2P5/PP1PP1PP/RNB1KBNR w KQkq - 1 7', d: 1 },
  { fen: 'rnq1kbnr/1pp1pp1p/3P2p1/p7/4P3/6P1/PPbP1P1P/RNBQK1NR w KQkq - 1 8', d: 1 },
  { fen: 'rnbqkbnr/1p6/3pNpp1/p1p4p/P5P1/1P5N/2PPPP1P/R1BQKBR1 b Qkq - 0 9', d: 1 },
  { fen: 'rnbk1b1r/p1Nppp1p/1p5q/2p3p1/1P2n2P/4PN2/P1PP1PP1/R1BQKBR1 w Q - 2 9', d: 1 },
  { fen: '1rbqkb2/1ppnppp1/p1n5/3p2Nr/3P2Pp/2P2P2/PP1NP2P/R1BQKB1R w K - 3 10', d: 1 },
  { fen: 'rnbq1rk1/bp1p1ppp/p1p5/4pn2/6P1/NP1P1P1P/P1P1P1BR/R1B1QK2 w - - 1 11', d: 1 },
  { fen: 'r1b2b1r/1pppk2p/p3p3/n4p1n/1PPP3q/N3P1p1/P4PPP/R1BQKB1R w K - 0 13', d: 1 },
  { fen: 'rn1k1b1r/pp1bp2p/6pn/q1p2p1Q/BP1p3P/N3P2R/P1PP1PP1/R1BK2N1 w - - 0 11', d: 1 },
  { fen: 'rnbqk2r/3pppb1/Pp3n1B/2p4p/2P3p1/P2P3N/4PPPP/RN1QKB1R w KQkq - 3 10', d: 1 },
  { fen: 'r2q1bnr/p1p1pk2/n4p1p/3p2p1/P1pPb1P1/RPN5/1B1QPP1P/4KBNR b K - 5 11', d: 1 },
  { fen: 'rn1qkB1r/2pb1p1p/3pp1pn/pp6/2PP4/P6N/1P2PPPP/RN1QKB1R w KQkq - 0 8', d: 1 },
  { fen: 'rn2kbnr/p1p2pp1/bp1pp2p/P3P3/q7/3B1P2/1PPP2P1/RNBQ1KNR w kq - 2 9', d: 1 },
  { fen: 'r1b1kb1r/3qpp1p/pp1p1n2/n1p1N3/5p1P/1PPP2PR/P2QP3/RNBK1B2 b kq - 1 11', d: 1 },
  { fen: '1nbqk1nr/3pp1bp/r4pp1/p1P1N3/p3P3/P2P3P/1P3PP1/1RBQKB1R b Kk - 0 13', d: 1 },
  { fen: 'r1b2bnr/pppkppp1/2n4p/N1Pp1P2/P1Q5/3B4/RP1P1PPP/1NB1K1R1 b - - 2 14', d: 1 },
  { fen: 'r1bqkb1r/p1ppp3/Bp4pn/5p1p/P5PP/2N1P3/1PPP1P2/R1BQK1NR b Qkq - 2 8', d: 2 },
  { fen: 'rnb1kbnr/pp1ppppp/8/2p5/2P2P2/3PB2P/PP2P1q1/RN2KBNR b KQkq - 0 7', d: 2 },
  { fen: 'r1b1k1nr/pp1ppp1p/B1p2P1b/2n1q1p1/8/4PN2/PPPP2PP/RNBQK1R1 w Qkq - 7 8', d: 2 },
  { fen: 'r3kbnr/pp1b2p1/2q1ppnp/PPpp1P2/2B5/4P2P/1BPPNRP1/RN1Q2K1 b - - 0 14', d: 2 },
  { fen: 'rnq1kbn1/4p1p1/2p2p1r/Pp5p/2p2P2/N2Q2PP/P2PP1B1/R1BbK1NR w KQq - 4 13', d: 2 },
  { fen: 'r1b2b1r/ppkq1p1p/2ppp3/5Pp1/4n2N/3QP2P/PP1P2P1/RNBK1BR1 b - - 3 13', d: 2 },
  { fen: 'rnbqk1nr/p1p5/1p1pp3/5ppp/3N2PP/b1N5/PPPPPP2/R1BQKB1R w KQkq - 0 8', d: 2 },
  { fen: 'r1b2bnr/1p1p1kpN/1q3p1p/pnp1p3/2N1P2P/1PQ5/P1PP1PP1/1RB1KB1R w K - 7 14', d: 2 },
  { fen: '3r1bnr/pppkq2p/3p2p1/4ppP1/1nP1PPb1/P6P/1P1PQ1B1/RNB1K1NR w KQ - 1 11', d: 2 },
  { fen: 'rn2kb1r/p5p1/1ppB1n1p/3P1p2/5P1N/P4b2/RPP1B1PP/1N1QK2R b Kkq - 0 13', d: 2 },
  { fen: '1nb1k1nr/2p3p1/rp1p1p1p/8/pbPPp1P1/4P2N/PP1Q1PRP/RNBK1B2 w k - 0 12', d: 2 },
  { fen: 'r1b1kbr1/pp1pp1p1/1N3n2/2p2pBp/3PP1n1/5PP1/P1P3P1/R2QKBNR b KQq - 4 13', d: 2 },
  { fen: 'r1b1kb1r/1ppn1p2/p2p2pn/4p1qp/P2B1N1P/NP1P2P1/2PKPP2/R3QB1R b kq - 2 14', d: 2 },
  { fen: '1nbqk1nr/1p1pp1Bp/8/r1p2pp1/p2P4/2N1P3/PPP2PPP/R2QKBNR w KQk - 2 8', d: 2 },

  // --- Pinned-Defender Traps (34..47, difficulty 2-3) ---
  { fen: '4k3/4p3/3n4/8/1B6/8/5PPP/4R1K1 w - - 0 1', d: 2 },
  { fen: '3k4/3n4/1b6/8/1Q6/8/5PPP/3R2K1 w - - 0 1', d: 2 },
  { fen: '4k3/4p3/5r2/8/7B/8/5PPP/4R1K1 w - - 0 1', d: 2 },
  { fen: '4k3/4p3/5b2/8/8/2B5/5PPP/4R1K1 w - - 0 1', d: 2 },
  { fen: '4k3/4r3/5b2/8/4N3/8/4R3/4K3 w - - 0 1', d: 2 },
  { fen: '3rk3/3n4/4b3/8/2B5/8/3R4/4K3 w - - 0 1', d: 2 },
  { fen: '4k3/4n3/3b4/8/1Q6/8/5PPP/4R1K1 w - - 0 1', d: 2 },
  { fen: '3k4/3b4/4n3/8/8/1Q6/5PPP/3R2K1 w - - 0 1', d: 2 },
  { fen: '7k/6b1/5n2/4r3/8/2Q5/5PPP/6K1 w - - 0 1', d: 3 },
  { fen: 'k7/1r6/2b5/8/8/4B3/6Q1/6K1 w - - 0 1', d: 3 },
  { fen: '4k3/4p3/5n2/8/3B4/8/5PPP/4R1K1 w - - 0 1', d: 2 },
  { fen: '3k4/3p4/2r5/8/Q7/8/5PPP/3R2K1 w - - 0 1', d: 3 },
  { fen: '3k4/3p4/4r3/8/8/4Q3/5PPP/3R2K1 w - - 0 1', d: 3 },
  { fen: '4k3/4p3/3r4/8/1B6/8/5PPP/4R1K1 w - - 0 1', d: 3 },

  // --- Clean Endgames & Choose-the-Bigger-Prize (48..55, difficulty 1-3) ---
  { fen: '3r2k1/pp3ppp/8/4b3/8/7P/PPP2PP1/4R1K1 w - - 0 1', d: 1 },
  { fen: '6k1/5ppp/8/8/R4n2/7P/5PP1/6K1 w - - 0 1', d: 1 },
  { fen: '7r/5k2/8/8/8/7P/1B3PP1/6K1 w - - 0 1', d: 1 },
  { fen: '6k1/5ppp/3b4/8/8/7P/5PP1/3Q2K1 w - - 0 1', d: 1 },
  { fen: '6k1/5pp1/8/7p/r7/7P/5PP1/3Q2K1 w - - 0 1', d: 2 },
  { fen: '6k1/5ppp/8/1b3b2/3N4/7P/5PP1/6K1 w - - 0 1', d: 2 },
  { fen: '6k1/8/p7/1P6/8/8/3r4/3R2K1 w - - 0 1', d: 3 },
  { fen: '6k1/5pp1/8/2n2b2/8/4Q2P/5PP1/6K1 w - - 0 1', d: 3 }
];

export const FREE_PIECE_TEMPLATES = CURATED_FREE_ENTRIES.map((e, i) => ({
  id: `free-base-${i + 1}`,
  fen: e.fen,
  difficulty: e.d
}));

/** Compose a clean, realistic procedural free-piece position so drills never run out. */
function generateProceduralFreePiece(Chess, rng, level) {
  const pieceTypes = ['n', 'b', 'r', 'q'];
  const attackerTypes = level === 1 ? ['p', 'n', 'b', 'r', 'q'] : ['n', 'b', 'r', 'q'];

  for (let attempt = 0; attempt < 30; attempt++) {
    const board = {};
    const wkF = 1 + Math.floor(rng() * 6);
    const bkF = 1 + Math.floor(rng() * 6);
    board[sqName(wkF, 0)] = 'K';
    board[sqName(bkF, 7)] = 'k';

    // Add 2–4 natural pawns per side
    const wPawnCount = 2 + Math.floor(rng() * 3);
    const bPawnCount = 2 + Math.floor(rng() * 3);
    for (let i = 0; i < wPawnCount; i++) {
      const f = Math.floor(rng() * 8);
      const r = 1 + Math.floor(rng() * 2);
      if (!board[sqName(f, r)]) board[sqName(f, r)] = 'P';
    }
    for (let i = 0; i < bPawnCount; i++) {
      const f = Math.floor(rng() * 8);
      const r = 5 + Math.floor(rng() * 2);
      if (!board[sqName(f, r)]) board[sqName(f, r)] = 'p';
    }

    // Place a hanging target piece
    const tType = pick(pieceTypes, rng);
    const tF = Math.floor(rng() * 8);
    const tR = 2 + Math.floor(rng() * 4);
    const tSq = sqName(tF, tR);
    if (board[tSq]) continue;
    board[tSq] = tType;

    // Place an attacking piece on a clean attack square
    const aType = pick(attackerTypes, rng);
    const candidates = [];
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const s = sqName(f, r);
        if (board[s]) continue;
        const df = tF - f, dr = tR - r;
        const adf = Math.abs(df), adr = Math.abs(dr);
        if (aType === 'p' && dr === 1 && adf === 1) candidates.push(s);
        else if (aType === 'n' && ((adf === 1 && adr === 2) || (adf === 2 && adr === 1))) candidates.push(s);
        else if (aType === 'b' && adf === adr && adf >= 2) candidates.push(s);
        else if (aType === 'r' && (df === 0 || dr === 0) && adf + adr >= 2) candidates.push(s);
        else if (aType === 'q' && (df === 0 || dr === 0 || adf === adr) && adf + adr >= 2) candidates.push(s);
      }
    }
    if (!candidates.length) continue;
    const aSq = pick(candidates, rng);
    board[aSq] = aType.toUpperCase();

    // Optional decoy defended enemy piece on harder levels
    if (level >= 2 && rng() < 0.7) {
      const df = Math.floor(rng() * 8);
      const dr = 3 + Math.floor(rng() * 3);
      const ds = sqName(df, dr);
      const guards = [sqName(df - 1, dr + 1), sqName(df + 1, dr + 1)].filter((g) => /^[a-h][1-8]$/.test(g) && !board[g]);
      if (!board[ds] && guards.length) {
        board[ds] = pick(['n', 'b', 'r'], rng);
        board[pick(guards, rng)] = 'p';
      }
    }

    let fen = fenOf(board);
    const side = rng() < 0.5 ? 'w' : 'b';
    if (side === 'b') fen = invertPuzzleFen(fen);

    let chess;
    try { chess = new Chess(fen); } catch { continue; }
    if (chess.inCheck()) continue;
    try { if (new Chess(flippedTurnFen(fen)).inCheck()) continue; } catch { continue; }

    const picks = findHangingCaptures(Chess, chess);
    if (!picks.length || picks[0].value < 3) continue;

    return {
      id: `free-proc-${fen.split(' ')[0]}`,
      fen,
      difficulty: level,
      procedural: true
    };
  }
  return null;
}

function freePuzzleFromTemplate(Chess, template, sideToMove, level, mirrored = false, seen = null) {
  let fen = template.procedural ? template.fen : (sideToMove === 'b' ? invertPuzzleFen(template.fen) : template.fen);
  if (mirrored && !template.procedural) fen = mirrorPuzzleFen(fen);
  if (seen && seen.has(fen)) return null;
  let chess;
  try { chess = new Chess(fen); } catch { return null; }
  const actualSide = chess.turn();
  const picks = findHangingCaptures(Chess, chess);
  const best = picks[0];
  if (!best) return null;
  const cfg = FREE_LEVELS[level] || FREE_LEVELS[1];
  const attacker = chess.get(best.from);
  if (!attacker) return null;

  const allCaptures = chess.moves({ verbose: true }).filter((m) => m.captured);
  const defendedDecoys = allCaptures.filter((m) => hasImmediateRecapture(Chess, chess, m));
  const pinnedDefender = findPinnedDefenderForCapture(Chess, chess, best);
  const motif = detectFreePieceMotif(Chess, chess, best, picks, template.difficulty || level, pinnedDefender, defendedDecoys);
  const phase = boardPhase(chess);
  const needBest = cfg.needBest || template.difficulty >= 2;
  const explanation = makeFreePieceExplanation(
    attacker.type,
    best.captured,
    best.to,
    best.from,
    best.san,
    other(actualSide),
    defendedDecoys,
    pinnedDefender,
    picks[1] || null
  );
  const hints = makeFreePieceHints(best.to, best.from, best.captured, attacker.type, pinnedDefender);

  return {
    id: template.procedural ? template.id : `${template.id}-${actualSide}${mirrored ? '-m' : ''}`,
    baseId: template.id,
    drill: 'free-piece',
    fen,
    level,
    difficulty: level,
    phase,
    motif,
    attackerPiece: attacker.type,
    attackerSquare: best.from,
    targetPiece: best.captured,
    targetSquare: best.to,
    targetValue: best.value,
    alternativeCaptures: picks.slice(1).map((p) => ({ from: p.from, to: p.to, san: p.san, captured: p.captured, value: p.value })),
    defendedDecoys: defendedDecoys.map((d) => ({ from: d.from, to: d.to, san: d.san, captured: d.captured })),
    pinnedDefender,
    sideToMove: actualSide,
    orientation: actualSide,
    solutionPiece: attacker.type,
    needBest,
    bestValue: best.value,
    solutions: picks,
    target: { from: best.from, to: best.to },
    targetSan: best.san,
    explanation,
    hints,
    ...describeFreePiece(best.captured, best.to, other(actualSide), {
      motif,
      needBest,
      decoyCount: defendedDecoys.length,
      phase
    })
  };
}

/** Curated templates + live procedural generator with resilient multi-pass scheduling. */
export function freePiecePuzzle(Chess, { rng = Math.random, seen, level = 1, scheduler } = {}) {
  let pool = FREE_PIECE_TEMPLATES.filter((p) => p.difficulty <= level);
  if (pool.length < 24) pool = FREE_PIECE_TEMPLATES;
  const start = Math.floor(rng() * pool.length);

  // Mix in a procedural puzzle ~25% of the time when scheduler is active so long sessions stay endless.
  if (scheduler && rng() < 0.25) {
    const proc = generateProceduralFreePiece(Chess, rng, level);
    if (proc) {
      const p = freePuzzleFromTemplate(Chess, proc, 'w', level, false);
      if (p && (!seen || !seen.has(p.fen)) && scheduler.allows(p, { relaxBase: true })) {
        if (seen) seen.add(p.fen);
        return p;
      }
    }
  }

  const passes = [
    { relaxBase: false, relaxSide: false, relaxMotif: false, relaxFrequency: false, relaxPiece: false, relaxLanding: false },
    { relaxBase: false, relaxSide: false, relaxMotif: false, relaxFrequency: false, relaxPiece: true, relaxLanding: true },
    { relaxBase: false, relaxSide: true, relaxMotif: false, relaxFrequency: false, relaxPiece: true, relaxLanding: true },
    { relaxBase: false, relaxSide: true, relaxMotif: false, relaxFrequency: true, relaxPiece: true, relaxLanding: true },
    { relaxBase: false, relaxSide: true, relaxMotif: true, relaxFrequency: true, relaxPiece: true, relaxLanding: true },
    { relaxBase: true, relaxSide: true, relaxMotif: false, relaxFrequency: true, relaxPiece: true, relaxLanding: true },
    { relaxBase: true, relaxSide: true, relaxMotif: true, relaxFrequency: true, relaxPiece: true, relaxLanding: true }
  ];

  // When called without a scheduler (e.g., deterministic unit test), keep White-first order.
  if (!scheduler) {
    for (let i = 0; i < pool.length; i++) {
      const template = pool[(start + i) % pool.length];
      for (const mirrored of [false, true]) {
        for (const side of ['w', 'b']) {
          const p = freePuzzleFromTemplate(Chess, template, side, level, mirrored, seen);
          if (!p) continue;
          if (seen) seen.add(p.fen);
          return p;
        }
      }
    }
    return null;
  }

  for (const relax of passes) {
    for (let i = 0; i < pool.length; i++) {
      const template = pool[(start + i) % pool.length];
      if (!relax.relaxBase && scheduler.usedBases.has(template.id)) continue;
      for (const mirrored of [false, true]) {
        const sides = (i + (mirrored ? 1 : 0)) % 2 ? ['b', 'w'] : ['w', 'b'];
        for (const side of sides) {
          const p = freePuzzleFromTemplate(Chess, template, side, level, mirrored, seen);
          if (!p) continue;
          if (!scheduler.allows(p, relax)) continue;
          if (seen) seen.add(p.fen);
          return p;
        }
      }
    }
  }

  // Try full template pool before falling back to procedural.
  if (pool.length < FREE_PIECE_TEMPLATES.length) {
    for (const relax of passes) {
      for (let i = 0; i < FREE_PIECE_TEMPLATES.length; i++) {
        const template = FREE_PIECE_TEMPLATES[(start + i) % FREE_PIECE_TEMPLATES.length];
        if (!relax.relaxBase && scheduler.usedBases.has(template.id)) continue;
        for (const mirrored of [false, true]) {
          for (const side of ['w', 'b']) {
            const p = freePuzzleFromTemplate(Chess, template, side, level, mirrored, seen);
            if (!p) continue;
            if (!scheduler.allows(p, relax)) continue;
            if (seen) seen.add(p.fen);
            return p;
          }
        }
      }
    }
  }

  const proc = generateProceduralFreePiece(Chess, rng, level);
  if (proc) {
    const p = freePuzzleFromTemplate(Chess, proc, 'w', level, false, seen);
    if (p) {
      if (seen) seen.add(p.fen);
      return p;
    }
  }

  return null;
}

/** Guaranteed varied positions if the generator somehow finds nothing. */
export const FREE_PIECE_FALLBACK = [
  '6k1/5ppp/r7/1P6/8/8/8/6K1 w - - 0 1',
  '6k1/5ppp/8/8/6n1/7P/8/6K1 w - - 0 1',
  '3r2k1/pp3ppp/8/4b3/8/7P/PPP2PP1/4R1K1 w - - 0 1',
  '6k1/5ppp/8/5b2/3N4/7P/5PP1/6K1 w - - 0 1',
  '6k1/5pp1/8/7n/8/7P/5PP1/3Q2K1 w - - 0 1',
  '6k1/5ppp/8/r7/1P6/7P/5PP1/6K1 w - - 0 1',
  '1k2r3/8/8/8/8/8/4N3/1K6 b - - 0 1',
  '1k6/8/8/8/8/4b3/3R4/1K6 b - - 0 1'
];

export function fallbackFreePiece(Chess, { rng = Math.random, level = 1, seen } = {}) {
  const cfg = FREE_LEVELS[level] || FREE_LEVELS[1];
  const candidates = seen ? FREE_PIECE_FALLBACK.filter((f) => !seen.has(f)) : FREE_PIECE_FALLBACK;
  const pool = candidates.length > 0 ? candidates : FREE_PIECE_FALLBACK;
  const fen = pool[Math.floor(rng() * pool.length)];
  if (seen) seen.add(fen);
  const chess = new Chess(fen);
  const picks = findHangingCaptures(Chess, chess);
  const best = picks[0];
  const attacker = chess.get(best.from);
  const motif = detectFreePieceMotif(Chess, chess, best, picks, level);
  const phase = boardPhase(chess);
  const explanation = makeFreePieceExplanation(attacker.type, best.captured, best.to, best.from, best.san, other(chess.turn()), []);
  const hints = makeFreePieceHints(best.to, best.from, best.captured, attacker.type);

  return {
    id: `free-fallback-${fen.split(' ')[0]}`,
    baseId: `free-fallback-${fen.split(' ')[0]}`,
    drill: 'free-piece',
    fen,
    level,
    difficulty: level,
    phase,
    motif,
    attackerPiece: attacker.type,
    attackerSquare: best.from,
    targetPiece: best.captured,
    targetSquare: best.to,
    targetValue: best.value,
    alternativeCaptures: picks.slice(1).map((p) => ({ from: p.from, to: p.to, san: p.san, captured: p.captured, value: p.value })),
    defendedDecoys: [],
    pinnedDefender: null,
    sideToMove: chess.turn(),
    orientation: chess.turn(),
    solutionPiece: attacker.type,
    needBest: cfg.needBest,
    bestValue: best.value,
    solutions: picks,
    target: { from: best.from, to: best.to },
    targetSan: best.san,
    explanation,
    hints,
    ...describeFreePiece(best.captured, best.to, other(chess.turn()), { motif, needBest: cfg.needBest, phase })
  };
}

/** Mate-in-one curated fallback pool (all White to move, re-verified in drills-test.mjs). */
export const MATE_ONE_PUZZLES = [
  { fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', solution: 'Qxf7#' },
  { fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', solution: 'Ra8#' },
  { fen: '6k1/5ppp/8/8/8/8/5PPP/2Q3K1 w - - 0 1', solution: 'Qc8#' },
  { fen: '6k1/5ppp/8/8/8/1Q6/5PPP/6K1 w - - 0 1', solution: 'Qb8#' },
  { fen: 'k7/8/1QK5/8/8/8/8/8 w - - 0 1', solution: 'Qb7#' },
  { fen: '7k/6pp/8/8/8/8/7Q/6K1 w - - 0 1', solution: 'Qb8#' },
  { fen: 'k7/8/8/8/8/8/1R6/1R1K4 w - - 0 1', solution: 'Ra2#' },
  { fen: '6k1/5ppp/8/8/8/1Q6/8/6K1 w - - 0 1', solution: 'Qb8#' },
  { fen: 'r1bqkbnr/pppp2pp/2n2p2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 2 4', solution: 'Qf7#' },
  { fen: '6k1/5ppp/8/8/8/8/2R5/1R4K1 w - - 0 1', solution: 'Rc8#' },
  { fen: '6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1', solution: 'Nf7#' }
];

/** Curated full-board realistic game checkmates (verified unique mate-in-1). */
const REALISTIC_MATE_BANK = [
  { id: 'real-scholars-1', fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', d: 1 },
  { id: 'real-scholars-2', fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', d: 1 },
  { id: 'real-scholars-3', fen: 'r1bqkbnr/ppp2ppp/2np4/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 4', d: 1 },
  { id: 'real-scholars-4', fen: 'r1bqkbnr/1ppp1ppp/p1n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 4', d: 1 },
  { id: 'real-fools-1', fen: 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2', d: 1 },
  { id: 'real-fools-2', fen: 'rnbqkbnr/pppp1ppp/4p3/8/5PP1/8/PPPPP2P/RNBQKBNR b KQkq - 0 2', d: 1 },
  { id: 'real-fools-3', fen: 'rnbqkbnr/ppppp2p/8/5pp1/2P5/4P3/PP1P1PPP/RNBQKBNR w KQkq - 0 3', d: 1 },
  { id: 'real-caro-smother', fen: 'r1bqkb1r/pp1npppp/2p2n2/8/3PN3/8/PPP1QPPP/R1B1KBNR w KQkq - 3 6', d: 1 },
  { id: 'real-italian-smother', fen: 'r1b1kbnr/pppp1Npp/8/8/3nq3/8/PPPPBP1P/RNBQKR2 b Qkq - 1 7', d: 2 },
  { id: 'real-legal', fen: 'rn1q1bnr/ppp1kB1p/3p2p1/4N3/4P3/2N5/PPPP1PPP/R1BbK2R w KQ - 1 7', d: 2 },
  { id: 'real-dutch-q', fen: 'rnbqkbnr/ppppp3/7p/6p1/3P4/4P1p1/PPP2PPP/RN1QKBNR w KQkq - 0 6', d: 1 },
  { id: 'real-budapest-smother', fen: 'r1b1k2r/ppppqppp/2n5/4n3/1PP2B2/5N2/1P1NPPPP/R2QKB1R b KQkq - 0 8', d: 2 },
  { id: 'real-qtrap', fen: 'rnbq1bnr/ppppkppp/8/4p2Q/4P3/8/PPPP1PPP/RNB1KBNR w KQ - 2 3', d: 1 },
  { id: 'real-opera', fen: '3rk3/5p2/4b3/6B1/8/8/5PPP/3R2K1 w - - 0 24', d: 2 },
  { id: 'real-backrank-1', fen: '4r1k1/5ppp/6b1/8/8/7Q/5PPP/4R1K1 w - - 0 25', d: 1 },
  { id: 'real-backrank-2', fen: '3r2k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', d: 1 },
  { id: 'real-backrank-3', fen: '2r3k1/5ppp/8/8/8/2Q5/5PPP/6K1 w - - 0 1', d: 1 },
  { id: 'real-backrank-4', fen: '1r4k1/5ppp/8/8/8/8/1R3PPP/1R4K1 w - - 0 1', d: 1 },
  { id: 'real-qb-h7-1', fen: 'r4rk1/ppp2ppp/2n5/6N1/8/3Q4/PPP2PPP/R5K1 w - - 0 18', d: 1 },
  { id: 'real-qb-h7-2', fen: '5r1k/ppp2ppp/8/8/8/3B3Q/PPP2PPP/6K1 w - - 0 25', d: 1 },
  { id: 'real-qb-h7-3', fen: 'r4rk1/ppp2pp1/2n1p2p/8/8/3B3Q/PPP2PPP/4R1K1 w - - 0 20', d: 2 },
  { id: 'real-epaulette', fen: '3rkr2/8/8/8/8/4Q3/5PPP/6K1 w - - 0 28', d: 1 },
  { id: 'real-smothered', fen: '6rk/6pp/8/6N1/8/8/5PPP/6K1 w - - 0 30', d: 1 },
  { id: 'real-backrank-black', fen: '6k1/5ppp/8/8/8/4r3/5PPP/6K1 b - - 0 28', d: 1 }
];

let _lastMateIndex = -1;

/** Serialize a {square: piece} board as a FEN with White to move, no rights. */
function fenOf(board) {
  let out = '';
  for (let r = 7; r >= 0; r--) {
    let row = '', gap = 0;
    for (let f = 0; f < 8; f++) {
      const p = board[sqName(f, r)];
      if (p) { if (gap) { row += gap; gap = 0; } row += p; } else gap++;
    }
    if (gap) row += gap;
    out += (out ? '/' : '') + row;
  }
  return `${out} w - - 0 1`;
}

/* ==================== 15 Parameterized Mating Families ==================== */

const scaffoldBackRank = (rng) => {
  const board = {};
  const corner = rng() < 0.5;
  const heavy = rng() < 0.5 ? 'Q' : 'R';
  const kf = corner ? (rng() < 0.5 ? 0 : 7) : 2 + Math.floor(rng() * 5);
  board[sqName(kf, 7)] = 'k';
  for (let f = Math.max(0, kf - 1); f <= Math.min(7, kf + 1); f++) {
    board[sqName(f, 6)] = 'p';
  }
  const lane = rng() < 0.5 ? 0 : 7;
  const minHr = corner && heavy === 'Q' ? 1 : 0;
  board[sqName(lane, minHr + Math.floor(rng() * (6 - minHr)))] = heavy;
  const wkf = lane === 0 ? 1 + Math.floor(rng() * 7) : Math.floor(rng() * 7);
  board[sqName(wkf, 0)] = 'K';
  return { board, lane };
};

let cornerBoxCursor = 0;
const scaffoldCornerBox = (rng) => {
  const board = {};
  const variant = cornerBoxCursor++ % 4;
  const right = variant % 2 === 0;
  const top = variant < 2;
  const kf = right ? 7 : 0;
  const kr = top ? 7 : 0;
  board[sqName(kf, kr)] = 'k';
  const lane = right ? 6 : 1;
  const supportRank = top ? 5 : 2;
  board[sqName(right ? 5 : 2, supportRank)] = 'K';
  const starts = top ? [1, 2, 3, 4] : [3, 4, 5, 6];
  board[sqName(lane, starts[Math.floor(rng() * starts.length)])] = 'Q';
  return { board, lane };
};

const KNIGHT_CAGE_MATE = {
  7: ['d6', 'd8', 'e5', 'g5', 'h6'],
  0: ['a6', 'b5', 'd5', 'e6', 'e8']
};
const scaffoldKnightCage = (rng) => {
  const board = {};
  const right = rng() < 0.5;
  const kf = right ? 7 : 0;
  board[sqName(kf, 7)] = 'k';
  const side = right ? kf - 1 : kf + 1;
  board[sqName(side, 7)] = 'r';
  board[sqName(side, 6)] = 'p';
  board[sqName(kf, 6)] = 'p';
  const starts = KNIGHT_CAGE_MATE[kf];
  board[starts[Math.floor(rng() * starts.length)]] = 'N';
  board[sqName(right ? 0 : 7, 0)] = 'K';
  return { board, lane: null };
};

let diagonalCursor = 0;
const scaffoldDiagonalShutter = (rng) => {
  const board = {};
  const heavy = rng() < 0.5 ? 'Q' : 'R';
  const variant = diagonalCursor++;
  const kf = 2 + (variant % 5);
  const openRight = kf === 2 ? true : kf === 6 ? false : Math.floor(variant / 5) % 2 === 0;
  const openF = openRight ? kf + 1 : kf - 1;
  board[sqName(kf, 7)] = 'k';
  if (openRight) {
    board[sqName(kf - 1, 6)] = 'p';
    board[sqName(kf, 6)] = 'p';
  } else {
    board[sqName(kf, 6)] = 'p';
    board[sqName(kf + 1, 6)] = 'p';
  }
  const lane = openRight ? 0 : 7;
  board[sqName(lane, Math.floor(rng() * 6))] = heavy;
  const dir = openRight ? -1 : 1;
  const shutter = [];
  for (let f = openF + dir, r = 5; f >= 0 && f <= 7 && r >= 0; f += dir, r--) {
    shutter.push(sqName(f, r));
  }
  board[shutter[Math.floor(rng() * shutter.length)]] = 'B';
  board[sqName(openRight ? 7 : 0, 0)] = 'K';
  return { board, lane };
};

/** 5. Double-rook ladder: BOTH horizontal (rank 7/8) AND vertical (file a/b or g/h). */
const scaffoldDoubleRook = (rng) => {
  const board = {};
  const vertical = rng() < 0.5;
  if (vertical) {
    const rightSide = rng() < 0.5;
    const kr = 1 + Math.floor(rng() * 6);
    const kf = rightSide ? 7 : 0;
    const cutF = rightSide ? 6 : 1;
    board[sqName(kf, kr)] = 'k';
    board[sqName(cutF, rng() < 0.5 ? 0 : 7)] = 'R';
    const mateStartR = kr > 3 ? 0 : 7;
    board[sqName(kf, mateStartR)] = 'R';
    board[sqName(rightSide ? 0 : 7, 1 + Math.floor(rng() * 5))] = 'K';
    return { board, lane: kf };
  }
  const kf = 1 + Math.floor(rng() * 6);
  board[sqName(kf, 7)] = 'k';
  const cutFile = rng() < 0.5 ? 0 : 7;
  board[sqName(cutFile, 6)] = 'R';
  const lane = cutFile === 0 ? 7 : 0;
  const startR = Math.floor(rng() * 5);
  board[sqName(lane, startR)] = 'R';
  board[sqName(lane === 7 ? 1 : 6, 0)] = 'K';
  return { board, lane };
};

/** 6. Queen-knight support (keeps knight on g5 for White / b4 for Black so
 *  explanation contract holds, while varying queen start & board details). */
const scaffoldQueenKnight = (rng) => {
  const board = {};
  board['h8'] = 'k';
  board['g7'] = 'p';
  board['h7'] = 'p';
  board['c8'] = 'r';
  board['g5'] = 'N';
  const qStarts = ['e4', 'd3', 'f3', 'c2'];
  board[pick(qStarts, rng)] = 'Q';
  board[pick(['g1', 'f1', 'h1'], rng)] = 'K';
  return { board, lane: null };
};

/** 7. Pawn-cover: randomized king file + left/right pawn cover + R/Q mate. */
const scaffoldPawnCover = (rng) => {
  const board = {};
  const flip = rng() < 0.5;
  const kf = 5 + Math.floor(rng() * 3); // f8, g8, h8
  board[sqName(kf, 7)] = 'k';
  if (kf <= 7) board[sqName(kf, 6)] = 'p';
  if (kf - 1 >= 0 && kf === 6) board[sqName(kf + 1, 6)] = 'p';
  board[sqName(kf - 2, 5)] = 'P';
  board['a8'] = 'n';
  const lane = kf - 3;
  const starts = [1, 2, 3, 4];
  board[sqName(lane, pick(starts, rng))] = rng() < 0.5 ? 'Q' : 'R';
  board['b1'] = 'K';
  const out = flip ? mirrorBoardH(board) : board;
  return { board: out, lane: flip ? 7 - lane : lane };
};

/** 8. Arabian mate: all 4 corners + both rook directions (rank & file). */
const scaffoldArabianMate = (rng) => {
  const board = {};
  const right = rng() < 0.5;
  const top = rng() < 0.5;
  const kf = right ? 7 : 0;
  const kr = top ? 7 : 0;
  const nf = right ? 5 : 2;
  const nr = top ? 5 : 2;
  board[sqName(kf, kr)] = 'k';
  board[sqName(nf, nr)] = 'N';
  const rankApproach = rng() < 0.5;
  if (rankApproach) {
    const tr = top ? 6 : 1;
    const rf = right ? Math.floor(rng() * 5) : 3 + Math.floor(rng() * 5);
    board[sqName(rf, tr)] = 'R';
    board[sqName(right ? 1 : 6, top ? 0 : 7)] = 'K';
    return { board, lane: null };
  }
  const tf = right ? 6 : 1;
  const rr = top ? Math.floor(rng() * 5) : 3 + Math.floor(rng() * 5);
  board[sqName(tf, rr)] = 'R';
  board[sqName(right ? 0 : 7, top ? 1 : 6)] = 'K';
  return { board, lane: null };
};

/** 9. Epaulette mate: king on edge flanked by two of its own rooks. */
const scaffoldEpaulette = (rng) => {
  const board = {};
  const kf = 1 + Math.floor(rng() * 6);
  board[sqName(kf, 7)] = 'k';
  board[sqName(kf - 1, 7)] = 'r';
  board[sqName(kf + 1, 7)] = 'r';
  // Start queen off file `kf` so Black is NOT already in check; she slides
  // to (kf, 5) to deliver Qb6#..Qg6#.
  const candidates = [];
  for (let f = 0; f < 8; f++) {
    if (Math.abs(f - kf) >= 2) candidates.push(sqName(f, 5));
  }
  for (const df of [-2, -3, 2, 3]) {
    const f = kf + df;
    const r = 5 - Math.abs(df);
    if (f >= 0 && f <= 7 && r >= 0 && r <= 4) candidates.push(sqName(f, r));
  }
  const qSq = pick(candidates, rng);
  board[qSq] = 'Q';
  board[sqName(kf >= 4 ? 1 : 6, 0)] = 'K';
  return { board, lane: null };
};

/** 10. Dovetail mate: king blocked diagonally behind by own pawns, Queen supported by King. */
const scaffoldDovetail = (rng) => {
  const board = {};
  const kf = 2 + Math.floor(rng() * 4); // c..f
  const kr = 4 + Math.floor(rng() * 2); // rank 5 or 6
  const right = rng() < 0.5;
  board[sqName(kf, kr)] = 'k';
  board[sqName(kf - 1, kr + 1)] = 'p';
  board[sqName(kf + 1, kr + 1)] = 'p';
  // Support King sits diagonally opposite the queen's mate square
  board[sqName(kf + (right ? 1 : -1), kr - 2)] = 'K';
  const qAlongRank = rng() < 0.5;
  if (qAlongRank) {
    const qf = kf + (right ? -2 - Math.floor(rng() * Math.max(1, kf - 1)) : 2 + Math.floor(rng() * Math.max(1, 6 - kf)));
    if (qf >= 0 && qf <= 7) board[sqName(qf, kr - 1)] = 'Q';
    else board[sqName(kf, kr - 4)] = 'Q';
  } else {
    const qr = Math.max(0, kr - 4);
    board[sqName(kf, qr)] = 'Q';
  }
  return { board, lane: null };
};

/** 11. Anastasia mate: knight seals two escape squares, rook swings to the edge file. */
const scaffoldAnastasia = (rng) => {
  const board = {};
  const right = rng() < 0.5;
  const kr = 3 + Math.floor(rng() * 4); // ranks 4..7 (idx 3..6)
  const kf = right ? 7 : 0;
  const nf = right ? 4 : 3;
  const pf = right ? 6 : 1;
  board[sqName(kf, kr)] = 'k';
  board[sqName(nf, kr)] = 'N';
  board[sqName(pf, kr)] = 'p';
  // Rook starts off the edge file so only swinging onto the edge file mates
  const targetR = Math.max(1, kr - 2);
  const rookF = right ? 1 + Math.floor(rng() * 4) : 3 + Math.floor(rng() * 4);
  board[sqName(rookF, targetR)] = 'R';
  board[sqName(right ? 1 : 6, 0)] = 'K';
  return { board, lane: null };
};

/** 12. Double-bishop (Boden's criss-cross) mate across both flanks. */
const scaffoldDoubleBishop = (rng) => {
  const board = {};
  const flip = rng() < 0.5;
  const kingFile = 2; // c8 (or mirrored f8)
  board[sqName(kingFile, 7)] = 'k';
  board[sqName(kingFile + 1, 7)] = 'r';
  board[sqName(kingFile + 1, 6)] = 'p';
  // Dark-squared bishop guards b8/c7/d6
  board[pick(['f4', 'g3', 'e5'], rng)] = 'B';
  // Light-squared bishop slides to a6 (mirrored h6) to mate
  board[pick(['c4', 'd3', 'e2', 'b5'], rng)] = 'B';
  board[pick(['g1', 'h1', 'f1'], rng)] = 'K';
  const out = flip ? mirrorBoardH(board) : board;
  return { board: out, lane: null };
};

/** 13. Opera mate: bishop defends back-rank rook while enemy piece blocks side escape. */
const scaffoldOpera = (rng) => {
  const board = {};
  const flip = rng() < 0.5;
  const kf = 3 + Math.floor(rng() * 3); // d8, e8, f8
  board[sqName(kf, 7)] = 'k';
  board[sqName(kf - 1, 7)] = 'r';
  board[sqName(kf + 1, 6)] = 'p';
  board[sqName(kf + 2, 4)] = 'B';
  if (rng() < 0.5) board[sqName(kf + 1, 7)] = 'b';
  const rStart = Math.floor(rng() * 4);
  board[sqName(kf - 1, rStart)] = 'R';
  board[pick(['a1', 'b1', 'c1'], rng)] = 'K';
  const out = flip ? mirrorBoardH(board) : board;
  return { board: out, lane: flip ? 7 - (kf - 1) : kf - 1 };
};

/** 14. Pawn checkmate: a pawn advances forward to finish the boxed-in king. */
const scaffoldPawnMate = (rng) => {
  const board = {};
  const flip = rng() < 0.5;
  const kf = 2 + Math.floor(rng() * 5); // c8..g8
  board[sqName(kf, 7)] = 'k';
  board[sqName(kf - 1, 7)] = 'b';
  board[sqName(kf + 1, 7)] = 'b';
  board[sqName(kf, 6)] = 'p';
  board[sqName(kf - 1, 5)] = 'P';
  board[sqName(kf, 5)] = 'K';
  const out = flip ? mirrorBoardH(board) : board;
  return { board: out, lane: null };
};

/** 15. Discovered checkmate: a unique move uncovers a fatal slider check. */
const scaffoldDiscoveredMate = (rng) => {
  const flip = rng() < 0.5;
  const variant = Math.floor(rng() * 3);
  const board = {};
  if (variant === 0) {
    // Nf6# discovers Rh1-h8# (or double-check/unique)
    board['h8'] = 'k';
    board['g7'] = 'p';
    board['h1'] = 'R';
    board['h5'] = 'N';
    board['f8'] = 'r';
    board[pick(['a1', 'b1', 'c1'], rng)] = 'K';
  } else if (variant === 1) {
    // Nf7# discovers Rh1-h8# while blocking queen escape
    board['h8'] = 'k';
    board['g7'] = 'p';
    board['g8'] = 'r';
    board['h1'] = 'R';
    board['h6'] = 'N';
    board['e8'] = 'q';
    board[pick(['a1', 'b1', 'c1'], rng)] = 'K';
  } else {
    // Ne6# discovers Ra8-h8# while guarding g7
    board['h8'] = 'k';
    board['h7'] = 'p';
    board['a8'] = 'R';
    board['f8'] = 'N';
    board[pick(['a1', 'b1', 'c1'], rng)] = 'K';
  }
  const out = flip ? mirrorBoardH(board) : board;
  return { board: out, lane: null };
};

/** 16. Realistic full-board game mates family (samples from REALISTIC_MATE_BANK). */
const scaffoldRealisticMate = (rng) => {
  const entry = pick(REALISTIC_MATE_BANK, rng);
  return { fen: entry.fen, baseId: entry.id, realistic: true, board: null, lane: null };
};

const MATE_FAMILIES = {
  backRank: scaffoldBackRank,
  cornerBox: scaffoldCornerBox,
  knightCage: scaffoldKnightCage,
  diagonal: scaffoldDiagonalShutter,
  doubleRook: scaffoldDoubleRook,
  queenKnight: scaffoldQueenKnight,
  pawnCover: scaffoldPawnCover,
  arabianMate: scaffoldArabianMate,
  epaulette: scaffoldEpaulette,
  dovetail: scaffoldDovetail,
  anastasia: scaffoldAnastasia,
  doubleBishop: scaffoldDoubleBishop,
  opera: scaffoldOpera,
  pawnMate: scaffoldPawnMate,
  discovered: scaffoldDiscoveredMate,
  realistic: scaffoldRealisticMate
};

/** Verify a composed board is quiet, legal, and satisfies mate count + lure requirements. */
function inspectMateOne(Chess, board, { minMates = 1, maxMates = 1, wantLure = false } = {}) {
  const fen = fenOf(board);
  let c;
  try { c = new Chess(fen); } catch { return null; }
  if (c.turn() !== 'w' || c.inCheck() || c.isCheckmate() || c.isStalemate()) return null;
  try { if (new Chess(flippedTurnFen(fen)).inCheck()) return null; } catch { return null; }
  const mates = [];
  let lureChecks = 0;
  for (const m of c.moves({ verbose: true })) {
    c.move(m);
    if (c.isCheckmate()) mates.push({ from: m.from, to: m.to, san: m.san });
    else if (c.inCheck()) lureChecks++;
    c.undo();
  }
  if (mates.length < minMates || mates.length > maxMates) return null;
  if (wantLure && lureChecks < 1) return null;
  return { fen, mates };
}

const MATE_DECOYS = ['p', 'p', 'p', 'N', 'B', 'P', 'r'];

function pickDecoySquare(board, rng, lane) {
  const empties = [];
  for (let f = 0; f < 8; f++) {
    if (lane !== null && f === lane) continue;
    for (let r = 0; r < 6; r++) {
      const s = sqName(f, r);
      if (!board[s]) empties.push(s);
    }
  }
  return empties.length ? empties[Math.floor(rng() * empties.length)] : null;
}

/** Add realistic noise pieces with strict per-type caps so boards stay believable. */
function decorateMateBoard(board, lane, rng, range, isGood) {
  const want = range[0] + Math.floor(rng() * (range[1] - range[0] + 1));
  const counts = { p: 0, P: 0, N: 0, B: 0, r: 0 };
  for (const p of Object.values(board)) {
    if (p in counts) counts[p]++;
  }
  const caps = { p: 6, P: 6, N: 2, B: 2, r: 2 };

  for (let n = 0; n < want; n++) {
    let placed = false;
    for (let t = 0; t < 10 && !placed; t++) {
      const s = pickDecoySquare(board, rng, lane);
      if (!s) break;
      const piece = MATE_DECOYS[Math.floor(rng() * MATE_DECOYS.length)];
      if ((counts[piece] || 0) >= (caps[piece] || 2)) continue;
      // Pawns cannot sit on rank 1 or 8
      if ((piece === 'p' || piece === 'P') && (s[1] === '1' || s[1] === '8')) continue;
      board[s] = piece;
      if (isGood(board)) {
        counts[piece] = (counts[piece] || 0) + 1;
        placed = true;
      } else {
        delete board[s];
      }
    }
    if (!placed) break;
  }
}

function makeMateExplanation(motif, first, sideToMove) {
  switch (motif) {
    case 'back-rank':
      return `${first.san} slides to the back rank! The enemy king is trapped behind its own pawn wall with nowhere to run.`;
    case 'queen-touch-support':
      return `${first.san} lands right next to the king! Your king defends your queen, so the enemy king cannot capture it or escape.`;
    case 'smothered-knight':
      return `${first.san} is a smothered checkmate! The knight leaps over the defense, and the king is trapped in the corner by its own pieces.`;
    case 'bishop-battery':
      return `${first.san} delivers checkmate! Your bishop seals off the escape diagonal while your heavy piece attacks the back rank.`;
    case 'double-rook':
      return `${first.san} finishes the two-rook ladder mate! One rook cuts off the escape line, and the other delivers the final blow.`;
    case 'queen-knight':
      return `${first.san} delivers checkmate! Your knight on ${sideToMove === 'b' ? 'b4' : 'g5'} defends the queen on ${first.to} and shuts down the corner.`;
    case 'pawn-cover':
      return `${first.san} finishes the game! Your advanced pawn locks down the escape squares while your heavy piece checks on the back rank.`;
    case 'arabian-mate':
      return `${first.san} is the legendary Arabian mate! Your knight and rook work together: the knight defends the rook and covers the escape square.`;
    case 'epaulette-mate':
      return `${first.san} is an epaulette mate! Two enemy pieces flank their own king like shoulder pads, blocking its sideways escapes.`;
    case 'dovetail-mate':
      return `${first.san} is a dovetail mate! Your supported queen hits up close while enemy pieces block both diagonal retreats.`;
    case 'anastasia-mate':
      return `${first.san} is Anastasia's mate! Your knight seals two escape squares while your rook sweeps down the edge file.`;
    case 'double-bishop':
      return `${first.san} finishes a criss-cross bishop mate! Two bishops slicing across the board leave the king zero safe squares.`;
    case 'opera-mate':
      return `${first.san} is the classic Opera mate! Your bishop defends the rook on the back rank while an enemy blocker traps the king.`;
    case 'pawn-mate':
      return `${first.san} is a sneaky pawn checkmate! Even the smallest piece on the board can end the game when the king is boxed in.`;
    case 'discovered-mate':
      return `${first.san} triggers a discovered checkmate! Moving that piece out of the way unleashed a deadly slider attack behind it.`;
    case 'realistic-mate':
      return `${first.san} wins the game on the spot! That exact kind of checkmate pops up in real games all the time.`;
    default:
      return `${first.san} delivers checkmate! The king has no safe squares and no piece can block or capture.`;
  }
}

function makeMateCaption(motif, level) {
  switch (motif) {
    case 'smothered-knight':
      return 'Look for a leaping piece that traps the king against its own army.';
    case 'double-rook':
      return 'Teamwork wins! Use one heavy piece to seal the exit while the other mates.';
    case 'arabian-mate':
      return 'A knight and a rook can lock down a corner king in one move.';
    case 'epaulette-mate':
      return 'The king is boxed in on both sides — deliver the final check!';
    case 'dovetail-mate':
      return 'Look closely at the squares right next to the king — one check ends it.';
    case 'anastasia-mate':
      return 'Edge-file danger! Combine knight control with a forcing rook check.';
    case 'double-bishop':
      return 'Bishops love long diagonals — can one slice in for mate?';
    case 'opera-mate':
      return 'Check which squares your bishop already defends near the king!';
    case 'pawn-mate':
      return 'Do not overlook the little guys — a sneaky pawn move finishes it!';
    case 'discovered-mate':
      return 'Look for a piece hiding a deadly attack right behind it!';
    case 'realistic-mate':
      return level >= 2
        ? 'Real-game tactic! Watch out for decoy checks — only one move mates.'
        : 'Real-game position — find the knockout move in one!';
    default:
      return level >= 3
        ? 'Watch out for tempting checks that are NOT mate — find the one true finish!'
        : 'The enemy king is in danger — one move finishes the game!';
  }
}

function makeMateHints(first, fen, Chess) {
  let checkCount = 0;
  if (Chess && fen) {
    try {
      const c = new Chess(fen);
      for (const m of c.moves({ verbose: true })) {
        c.move(m);
        if (c.inCheck()) checkCount++;
        c.undo();
      }
    } catch { /* ignore */ }
  }
  const pieceName = /^[KQRBN]/.test(first.san) ? PIECE_NAMES[first.san[0].toLowerCase()] : 'pawn';

  return [
    'Start by looking at every move that gives check.',
    checkCount > 1
      ? `There ${checkCount === 2 ? 'are two moves' : `are ${checkCount} moves`} that give check — but only one is checkmate!`
      : 'Look for a forcing move that puts the king in direct danger.',
    `The checkmating move uses your ${pieceName}.`,
    `Move your ${pieceName} from ${first.from} to ${first.to} (${first.san})!`
  ];
}

function puzzleFromMate(fen, mates, level, motif = 'back-rank', Chess = null, baseId = null) {
  const first = mates[0];
  const sideToMove = fen.split(' ')[1];
  const explanation = makeMateExplanation(motif, first, sideToMove);
  const hints = makeMateHints(first, fen, Chess);

  return {
    id: `${motif}-${sideToMove}-${fen.split(' ')[0]}`,
    baseId: baseId || `${motif}-${first.to}`,
    drill: 'mate-one',
    motif,
    sideToMove,
    orientation: sideToMove,
    difficulty: level,
    fen,
    level,
    solutionPiece: /^[KQRBN]/.test(first.san) ? first.san[0].toLowerCase() : 'p',
    solutions: mates.map((m) => m.san),
    target: { from: first.from, to: first.to },
    targetSan: first.san,
    goal: 'Deliver checkmate in ONE move!',
    caption: makeMateCaption(motif, level),
    hint: `Play ${first.san} and the king will have no safe square to run to.`,
    hints,
    explanation
  };
}

/** Draw from the hand-curated pool as a rare fallback (seen-aware). */
function curatedMateOne(Chess, rng, seen, level) {
  const pool = MATE_ONE_PUZZLES;
  const start = Math.floor(rng() * pool.length);
  for (let k = 0; k < pool.length; k++) {
    const i = (start + k) % pool.length;
    const p = pool[i];
    if (i === _lastMateIndex || (seen && seen.has(p.fen))) continue;
    if (seen) seen.add(p.fen);
    _lastMateIndex = i;
    const mv = new Chess(p.fen).move(p.solution);
    return puzzleFromMate(p.fen, [{ from: mv.from, to: mv.to, san: p.solution }], level, 'curated-mate', Chess, `curated-mate-${i}`);
  }
  return null;
}

/* 16 genuinely different, verified mating families (8 classic + 7 tactical + 1 realistic game bank). */
export const MATE_VARIANTS = [
  ['back-rank', 'backRank'],
  ['queen-touch-support', 'cornerBox'],
  ['smothered-knight', 'knightCage'],
  ['bishop-battery', 'diagonal'],
  ['double-rook', 'doubleRook'],
  ['queen-knight', 'queenKnight'],
  ['pawn-cover', 'pawnCover'],
  ['arabian-mate', 'arabianMate'],
  ['epaulette-mate', 'epaulette'],
  ['dovetail-mate', 'dovetail'],
  ['anastasia-mate', 'anastasia'],
  ['double-bishop', 'doubleBishop'],
  ['opera-mate', 'opera'],
  ['pawn-mate', 'pawnMate'],
  ['discovered-mate', 'discovered'],
  ['realistic-mate', 'realistic']
];

let mateMotifCursor = 0;
export const MATE_GENERATOR_HEALTH = Object.fromEntries(MATE_VARIANTS.map(([motif]) => [motif, { attempts: 0, successes: 0, rejections: 0 }]));
export function resetMateGeneratorHealth() {
  for (const value of Object.values(MATE_GENERATOR_HEALTH)) {
    Object.assign(value, { attempts: 0, successes: 0, rejections: 0 });
  }
}

const MATE_LEVELS = {
  1: { variants: MATE_VARIANTS.filter(([m]) => m !== 'discovered-mate'), minMates: 1, maxMates: 3, decoys: [0, 1], lure: false },
  2: { variants: MATE_VARIANTS, minMates: 1, maxMates: 1, decoys: [1, 2], lure: false },
  3: { variants: MATE_VARIANTS, minMates: 1, maxMates: 1, decoys: [1, 2], lure: true }
};

function mateMovesForFen(Chess, fen) {
  const c = new Chess(fen);
  const mates = [];
  for (const m of c.moves({ verbose: true })) {
    c.move(m);
    if (c.isCheckmate()) mates.push({ from: m.from, to: m.to, san: m.san });
    c.undo();
  }
  return mates;
}

export function mateOnePuzzle(Chess, { rng = Math.random, seen, level = 1, scheduler } = {}) {
  const cfg = MATE_LEVELS[level] || MATE_LEVELS[1];
  const motifNames = cfg.variants.map(([motif]) => motif);
  const first = scheduler ? scheduler.chooseMotif(motifNames, rng) : motifNames[mateMotifCursor++ % motifNames.length];
  const ordered = [first, ...motifNames.filter((m) => m !== first)];

  const passes = [
    { relaxSide: false, relaxMotif: false, relaxPiece: true, relaxLanding: false, relaxBase: true },
    { relaxSide: true, relaxMotif: false, relaxPiece: true, relaxLanding: true, relaxBase: true },
    { relaxSide: true, relaxMotif: true, relaxPiece: true, relaxLanding: true, relaxBase: true }
  ];

  for (const relax of passes) {
    for (const motif of ordered) {
      const family = cfg.variants.find(([name]) => name === motif)[1];
      const maxAttempts = motif === 'realistic-mate' ? 16 : 18;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        MATE_GENERATOR_HEALTH[motif].attempts++;
        const wantLure = cfg.lure && attempt < 10;
        const sample = MATE_FAMILIES[family](rng);

        if (sample.realistic) {
          const baseFen = sample.fen;
          const sides = attempt % 2 ? ['b', 'w'] : ['w', 'b'];
          for (const side of sides) {
            const candidate = side === 'b' ? invertPuzzleFen(baseFen) : baseFen;
            if (seen && seen.has(candidate)) continue;
            let mates;
            try { mates = mateMovesForFen(Chess, candidate); } catch { continue; }
            if (mates.length < cfg.minMates || mates.length > cfg.maxMates) continue;
            const p = puzzleFromMate(candidate, mates, level, motif, Chess, sample.baseId);
            if (scheduler && !scheduler.allows(p, relax)) continue;
            if (seen) seen.add(candidate);
            MATE_GENERATOR_HEALTH[motif].successes++;
            return p;
          }
          MATE_GENERATOR_HEALTH[motif].rejections++;
          continue;
        }

        const { board, lane } = sample;
        const good = () => inspectMateOne(Chess, board, { minMates: cfg.minMates, maxMates: cfg.maxMates, wantLure });
        if (!good()) { MATE_GENERATOR_HEALTH[motif].rejections++; continue; }
        decorateMateBoard(board, lane, rng, cfg.decoys, () => !!good());
        const got = good();
        if (!got) { MATE_GENERATOR_HEALTH[motif].rejections++; continue; }
        for (const side of attempt % 2 ? ['b', 'w'] : ['w', 'b']) {
          const fen = side === 'b' ? invertPuzzleFen(got.fen) : got.fen;
          const mates = side === 'b' ? mateMovesForFen(Chess, fen) : got.mates;
          const p = puzzleFromMate(fen, mates, level, motif, Chess);
          if ((seen && seen.has(fen)) || (scheduler && !scheduler.allows(p, relax))) continue;
          if (seen) seen.add(fen);
          MATE_GENERATOR_HEALTH[motif].successes++;
          return p;
        }
        MATE_GENERATOR_HEALTH[motif].rejections++;
      }
    }
  }
  return curatedMateOne(Chess, rng, seen, level);
}

/** Build a fresh puzzle for a drill id (used by app.js for each new puzzle). */
export function makePuzzle(Chess, drillId, opts) {
  if (drillId === 'mate-one') return mateOnePuzzle(Chess, opts);
  return freePiecePuzzle(Chess, opts) || fallbackFreePiece(Chess, opts);
}

/** Judge a move that was just played on the puzzle: did it solve it? */
export function isSolved(Chess, puzzle, fenBefore, chess, move) {
  if (puzzle.drill === 'mate-one') return chess.isCheckmate();
  if (!move.captured) return false;
  const before = new Chess(fenBefore);
  if (hasImmediateRecapture(Chess, before, move)) return false;
  if (puzzle.needBest && PIECE_VALUES[move.captured] < puzzle.bestValue) return false;
  return true;
}

/** SAN of a {from,to} move on a given FEN (used by the reveal-hint). */
export function sanForMove(Chess, fen, { from, to, promotion }) {
  try {
    const c = new Chess(fen);
    const m = c.move({ from, to, promotion: promotion || 'q' });
    return m ? m.san : null;
  } catch {
    return null;
  }
}

/** Rebuild a full puzzle object from a persisted retry-queue FEN entry. */
export function rebuildPuzzleFromFen(Chess, drillId, { fen, motif = null, baseId = null, level = 1 } = {}) {
  if (!fen) return null;
  if (drillId === 'mate-one') {
    let mates;
    try {
      mates = mateMovesForFen(Chess, fen);
    } catch {
      return null;
    }
    if (!mates || mates.length === 0) return null;
    const p = puzzleFromMate(fen, mates, level, motif || 'back-rank', Chess, baseId);
    return { ...p, isRetry: true };
  }

  const template = {
    id: baseId || `free-retry-${fen.split(' ')[0]}`,
    fen,
    difficulty: level,
    procedural: true
  };
  const built = freePuzzleFromTemplate(Chess, template, 'w', level, false, null);
  if (!built) return null;
  return {
    ...built,
    ...(motif ? { motif } : {}),
    isRetry: true
  };
}
