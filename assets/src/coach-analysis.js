/**
 * coach-analysis.js — pure tactical & positional move analyzer for the Coach.
 *
 * No DOM dependency; takes the chess.js `Chess` constructor as an argument so
 * it stays directly unit-testable in Node. Uses direct board ray/delta probing
 * where needed so checks (like royal forks!) never trip chess.js's illegal
 * flipped-turn check restriction.
 */

import { PIECE_NAMES, PIECE_VALUES } from './pieces.js';

const FILES = 'abcdefgh';
const other = (c) => (c === 'w' ? 'b' : 'w');

const KNIGHT_DELTAS = [
  [-2, -1], [-2, 1], [-1, -2], [-1, 2],
  [1, -2], [1, 2], [2, -1], [2, 1]
];
const KING_DELTAS = [
  [-1, -1], [-1, 0], [-1, 1],
  [0, -1], [0, 1],
  [1, -1], [1, 0], [1, 1]
];
const BISHOP_RAYS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
const ROOK_RAYS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const QUEEN_RAYS = [...BISHOP_RAYS, ...ROOK_RAYS];

const MINOR_HOME = {
  w: new Set(['b1', 'c1', 'f1', 'g1']),
  b: new Set(['b8', 'c8', 'f8', 'g8'])
};

function sqToCoords(sq) {
  return { f: FILES.indexOf(sq[0]), r: parseInt(sq[1], 10) - 1 };
}

function coordsToSq(f, r) {
  if (f < 0 || f > 7 || r < 0 || r > 7) return null;
  return FILES[f] + (r + 1);
}

/** chess.board() returns row 0 = rank 8, row 7 = rank 1. */
function pieceAt(board, f, r) {
  if (f < 0 || f > 7 || r < 0 || r > 7) return null;
  return board[7 - r][f];
}

function flippedTurnFen(fen) {
  const [pieces, turn, , , half = '0', full = '1'] = fen.split(' ');
  return [pieces, other(turn), '-', '-', half, full].join(' ');
}

function phaseFromBoard(board, historyLen = 0) {
  let total = 0;
  let queens = 0;
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = board[r][f];
      if (!sq) continue;
      total += PIECE_VALUES[sq.type] || 0;
      if (sq.type === 'q') queens++;
    }
  }
  if (total <= 20 || (queens === 0 && total <= 26)) return 'endgame';
  if (historyLen <= 16 && total > 40) return 'opening';
  return 'middlegame';
}

function findKingSq(board, color) {
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq = pieceAt(board, f, r);
      if (sq && sq.type === 'k' && sq.color === color) return coordsToSq(f, r);
    }
  }
  return null;
}

/** True when a piece of `color` on `targetSq` has a legal recapture if enemy took on `destSq`. */
function hasImmediateRecapture(Chess, chess, move) {
  try {
    const after = new Chess(chess.fen());
    const played = after.move({ from: move.from, to: move.to, promotion: move.promotion || 'q' });
    return !!played && after.moves({ verbose: true }).some((reply) => reply.captured && reply.to === played.to);
  } catch {
    return true;
  }
}

/** Compute squares attacked by a piece standing on `sq` directly from board occupancy.
 *  Works even when the opposing king is in check (unlike flipped-turn chess.js). */
function attackedSquaresFrom(board, sq, piece) {
  const { f, r } = sqToCoords(sq);
  const targets = [];
  if (!piece) return targets;

  if (piece.type === 'p') {
    const dir = piece.color === 'w' ? 1 : -1;
    for (const df of [-1, 1]) {
      const t = coordsToSq(f + df, r + dir);
      if (t) targets.push({ square: t, piece: pieceAt(board, f + df, r + dir) });
    }
    return targets;
  }

  if (piece.type === 'n') {
    for (const [df, dr] of KNIGHT_DELTAS) {
      const t = coordsToSq(f + df, r + dr);
      if (t) targets.push({ square: t, piece: pieceAt(board, f + df, r + dr) });
    }
    return targets;
  }

  if (piece.type === 'k') {
    for (const [df, dr] of KING_DELTAS) {
      const t = coordsToSq(f + df, r + dr);
      if (t) targets.push({ square: t, piece: pieceAt(board, f + df, r + dr) });
    }
    return targets;
  }

  const rays = piece.type === 'b' ? BISHOP_RAYS : piece.type === 'r' ? ROOK_RAYS : QUEEN_RAYS;
  for (const [df, dr] of rays) {
    let nf = f + df;
    let nr = r + dr;
    while (nf >= 0 && nf <= 7 && nr >= 0 && nr <= 7) {
      const occ = pieceAt(board, nf, nr);
      targets.push({ square: coordsToSq(nf, nr), piece: occ });
      if (occ) break;
      nf += df;
      nr += dr;
    }
  }
  return targets;
}

/** True if `sq` is pseudo-attacked by any piece of `attackerColor` (ignoring pins). */
function isPseudoAttackedBy(board, sq, attackerColor) {
  const target = sqToCoords(sq);
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const p = pieceAt(board, f, r);
      if (!p || p.color !== attackerColor) continue;
      if (p.type === 'p') {
        const dir = attackerColor === 'w' ? 1 : -1;
        if (r + dir === target.r && Math.abs(f - target.f) === 1) return true;
        continue;
      }
      const fromSq = coordsToSq(f, r);
      if (attackedSquaresFrom(board, fromSq, p).some((a) => a.square === sq)) return true;
    }
  }
  return false;
}

/** Return the first legal move on `chess` that delivers checkmate, or null. */
export function findMateInOne(Chess, chess) {
  try {
    const clone = new Chess(chess.fen());
    for (const m of clone.moves({ verbose: true })) {
      clone.move(m);
      const mate = clone.isCheckmate();
      clone.undo();
      if (mate) {
        return {
          from: m.from,
          to: m.to,
          san: m.san,
          ...(m.promotion ? { promotion: m.promotion } : {})
        };
      }
    }
  } catch { /* invalid/terminal position */ }
  return null;
}

/** Check if `color` has a mate-in-one threat if it could move right now. */
function hasMateInOneThreat(Chess, fen, color) {
  try {
    const probeFen = fen.split(' ')[1] === color ? fen : flippedTurnFen(fen);
    const probe = new Chess(probeFen);
    return !!findMateInOne(Chess, probe);
  } catch {
    return false;
  }
}

/**
 * Find pieces belonging to `color` that the opponent can capture profitably
 * right now (either completely free, or attacked by a strictly cheaper piece).
 * Sorted highest risk first.
 */
export function findVulnerablePieces(Chess, chess, color) {
  const fen = chess.fen();
  let opp;
  try {
    opp = chess.turn() === color ? new Chess(flippedTurnFen(fen)) : new Chess(fen);
  } catch {
    return [];
  }

  const bestBySquare = new Map();
  for (const m of opp.moves({ verbose: true })) {
    if (!m.captured) continue;
    const targetVal = PIECE_VALUES[m.captured] || 0;
    const attackerVal = PIECE_VALUES[m.piece] || 0;
    if (targetVal === 0) continue;

    const hasRecap = hasImmediateRecapture(Chess, opp, m);
    const isFree = !hasRecap;
    const cheaperAttacker = attackerVal < targetVal;
    if (!isFree && !cheaperAttacker) continue;

    const risk = isFree ? targetVal : (targetVal - attackerVal);
    const existing = bestBySquare.get(m.to);
    if (!existing || attackerVal < existing.attackerValue || (attackerVal === existing.attackerValue && risk > existing.risk)) {
      bestBySquare.set(m.to, {
        piece: m.captured,
        square: m.to,
        value: targetVal,
        attackerPiece: m.piece,
        attackerSquare: m.from,
        attackerValue: attackerVal,
        isFree,
        risk
      });
    }
  }

  return [...bestBySquare.values()].sort((a, b) => b.risk - a.risk || b.value - a.value || a.square.localeCompare(b.square));
}

/**
 * Detect whether `move` creates a fork from `move.to`.
 * Works directly off board occupancy so royal forks (giving check) are always found.
 */
export function detectFork(Chess, chessAfter, move) {
  if (!move || !move.to) return null;
  const board = chessAfter.board();
  const { f, r } = sqToCoords(move.to);
  const mover = pieceAt(board, f, r);
  if (!mover) return null;

  const givesCheck = chessAfter.isCheck();
  // Unless the move gives check, a piece landing where it can be immediately
  // lost for free (or to a cheaper piece) is hanging, not a clean fork.
  if (!givesCheck) {
    const oppCaptures = chessAfter.moves({ verbose: true }).filter((m) => m.captured && m.to === move.to);
    const moverVal = PIECE_VALUES[mover.type] || 0;
    const losing = oppCaptures.some((m) => {
      const aVal = PIECE_VALUES[m.piece] || 0;
      return aVal < moverVal || !hasImmediateRecapture(Chess, chessAfter, m);
    });
    if (losing) return null;
  } else {
    // Even a checking fork can be captured directly by an enemy piece if unguarded.
    const oppCaptures = chessAfter.moves({ verbose: true }).filter((m) => m.captured && m.to === move.to);
    const moverVal = PIECE_VALUES[mover.type] || 0;
    const badCheck = oppCaptures.some((m) => {
      const aVal = PIECE_VALUES[m.piece] || 0;
      return aVal < moverVal || !hasImmediateRecapture(Chess, chessAfter, m);
    });
    if (badCheck) return null;
  }

  const moverVal = PIECE_VALUES[mover.type] || 0;
  const enemy = other(mover.color);
  const attacked = attackedSquaresFrom(board, move.to, mover);
  const rawTargets = [];

  for (const hit of attacked) {
    if (!hit.piece || hit.piece.color !== enemy) continue;
    const tVal = PIECE_VALUES[hit.piece.type] || 0;
    const isKing = hit.piece.type === 'k';
    const strictlyBigger = hit.piece.type !== 'p' && tVal > moverVal;
    const undefendedPiece = tVal >= 3 && !isPseudoAttackedBy(board, hit.square, enemy);
    const undefendedPawn = hit.piece.type === 'p' && !isPseudoAttackedBy(board, hit.square, enemy);
    rawTargets.push({
      piece: hit.piece.type,
      square: hit.square,
      value: isKing ? 100 : tVal,
      significant: isKing || strictlyBigger || undefendedPiece,
      isPawnFallback: undefendedPawn
    });
  }

  const significant = rawTargets.filter((t) => t.significant);
  const hasKingOrMajor = significant.some((t) => t.piece === 'k' || t.value >= 5);
  let targets = significant;
  if (targets.length === 1 && hasKingOrMajor) {
    const pawnExtra = rawTargets.find((t) => t.isPawnFallback && t.square !== targets[0].square);
    if (pawnExtra) targets = [...targets, pawnExtra];
  }

  if (targets.length < 2) return null;
  targets.sort((a, b) => b.value - a.value || a.square.localeCompare(b.square));
  return {
    targets: targets.slice(0, 3).map(({ piece, square, value }) => ({
      piece,
      square,
      value: value === 100 ? 0 : value
    }))
  };
}

/**
 * Detect whether a sliding piece moving to `move.to` creates a pin or skewer.
 */
export function detectPinOrSkewer(chessAfter, move) {
  if (!move || !move.to) return null;
  const board = chessAfter.board();
  const { f, r } = sqToCoords(move.to);
  const mover = pieceAt(board, f, r);
  if (!mover || !['b', 'r', 'q'].includes(mover.type)) return null;

  const enemy = other(mover.color);
  const rays = mover.type === 'b' ? BISHOP_RAYS : mover.type === 'r' ? ROOK_RAYS : QUEEN_RAYS;

  let best = null;
  for (const [df, dr] of rays) {
    let nf = f + df;
    let nr = r + dr;
    let front = null;
    let back = null;
    while (nf >= 0 && nf <= 7 && nr >= 0 && nr <= 7) {
      const occ = pieceAt(board, nf, nr);
      if (occ) {
        if (!front) {
          if (occ.color !== enemy) break;
          front = { piece: occ.type, square: coordsToSq(nf, nr), value: PIECE_VALUES[occ.type] || 0 };
        } else {
          if (occ.color !== enemy) break;
          back = { piece: occ.type, square: coordsToSq(nf, nr), value: PIECE_VALUES[occ.type] || 0 };
          break;
        }
      }
      nf += df;
      nr += dr;
    }

    if (!front || !back) continue;
    const frontIsKing = front.piece === 'k';
    const backIsKing = back.piece === 'k';

    // Pin against King or Queen
    if (backIsKing && !frontIsKing) {
      const cand = { kind: 'pin', front: { piece: front.piece, square: front.square }, back: { piece: back.piece, square: back.square }, score: 100 + front.value };
      if (!best || cand.score > best.score) best = cand;
    } else if (back.piece === 'q' && front.piece !== 'k' && front.value < 9 && front.value >= 1) {
      const cand = { kind: 'pin', front: { piece: front.piece, square: front.square }, back: { piece: back.piece, square: back.square }, score: 60 + front.value };
      if (!best || cand.score > best.score) best = cand;
    } else if (frontIsKing && back.value >= 3) {
      const cand = { kind: 'skewer', front: { piece: front.piece, square: front.square }, back: { piece: back.piece, square: back.square }, score: 90 + back.value };
      if (!best || cand.score > best.score) best = cand;
    } else if (front.piece === 'q' && back.piece === 'r') {
      const cand = { kind: 'skewer', front: { piece: front.piece, square: front.square }, back: { piece: back.piece, square: back.square }, score: 70 + back.value };
      if (!best || cand.score > best.score) best = cand;
    } else if (front.value > back.value && back.value >= 3 && !isPseudoAttackedBy(board, back.square, enemy)) {
      const cand = { kind: 'skewer', front: { piece: front.piece, square: front.square }, back: { piece: back.piece, square: back.square }, score: 40 + back.value };
      if (!best || cand.score > best.score) best = cand;
    }
  }

  return best ? { kind: best.kind, front: best.front, back: best.back } : null;
}

function isPassedPawn(board, sq, color) {
  const { f, r } = sqToCoords(sq);
  const enemy = other(color);
  const dir = color === 'w' ? 1 : -1;
  for (let nr = r + dir; nr >= 0 && nr <= 7; nr += dir) {
    for (let df = -1; df <= 1; df++) {
      const p = pieceAt(board, f + df, nr);
      if (p && p.color === enemy && p.type === 'p') return false;
    }
  }
  return true;
}

function isOpenFileForColor(board, fileChar, color) {
  const f = FILES.indexOf(fileChar);
  for (let r = 0; r < 8; r++) {
    const p = pieceAt(board, f, r);
    if (p && p.color === color && p.type === 'p') return false;
  }
  return true;
}

function isKingShieldBroken(boardBefore, boardAfter, move) {
  if (move.piece !== 'p' || move.captured) return false;
  const color = move.color;
  const kingSq = findKingSq(boardBefore, color);
  if (!kingSq) return false;
  const homeRank = color === 'w' ? '1' : '8';
  const shieldRank = color === 'w' ? '2' : '7';
  if (kingSq[1] !== homeRank || move.from[1] !== shieldRank) return false;
  if (kingSq[0] === 'g' || kingSq[0] === 'h') {
    return ['f', 'g', 'h'].includes(move.from[0]) && !['f', 'g', 'h'].includes(move.to[0]) ? false : ['f', 'g', 'h'].includes(move.from[0]);
  }
  if (kingSq[0] === 'b' || kingSq[0] === 'c' || kingSq[0] === 'a') {
    return ['a', 'b', 'c'].includes(move.from[0]);
  }
  return false;
}

function isKingExposedInPhase(board, color, phase) {
  if (phase === 'endgame') return false;
  const kingSq = findKingSq(board, color);
  if (!kingSq) return false;
  const homeRank = color === 'w' ? '1' : '8';
  if (kingSq[1] === homeRank) return false;
  const { f, r } = sqToCoords(kingSq);
  let pawns = 0;
  for (let dr = -1; dr <= 1; dr++) {
    for (let df = -1; df <= 1; df++) {
      if (dr === 0 && df === 0) continue;
      const p = pieceAt(board, f + df, r + dr);
      if (p && p.color === color && p.type === 'p') pawns++;
    }
  }
  return pawns === 0;
}

function countUndevelopedMinors(board, color) {
  let count = 0;
  for (const sq of MINOR_HOME[color]) {
    const { f, r } = sqToCoords(sq);
    const p = pieceAt(board, f, r);
    if (p && p.color === color && (p.type === 'n' || p.type === 'b')) count++;
  }
  return count;
}

function pieceAlreadyMovedInOpening(history, move) {
  if (!Array.isArray(history) || history.length < 2) return false;
  // Walk backwards through this color's previous moves; exclude the very last
  // entry if it is the move we are currently reviewing.
  let currentTo = move.from;
  let movedBefore = false;
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i];
    if (!h || h.color !== move.color) continue;
    const m = h.move;
    if (!m) continue;
    if (i === history.length - 1 && m.from === move.from && m.to === move.to && m.san === move.san) {
      continue;
    }
    if (m.to === currentTo && m.piece === move.piece) {
      movedBefore = true;
      currentTo = m.from;
    }
  }
  return movedBefore;
}

function findCreatedThreat(board, move, enemyColor) {
  const { f, r } = sqToCoords(move.to);
  const mover = pieceAt(board, f, r);
  if (!mover) return null;
  const moverVal = PIECE_VALUES[mover.type] || 0;
  const attacked = attackedSquaresFrom(board, move.to, mover);
  let best = null;
  for (const hit of attacked) {
    if (!hit.piece || hit.piece.color !== enemyColor || hit.piece.type === 'k') continue;
    const val = PIECE_VALUES[hit.piece.type] || 0;
    const undefended = !isPseudoAttackedBy(board, hit.square, enemyColor);
    const higher = val > moverVal;
    if (!higher && !(undefended && val >= 3)) continue;
    const score = (higher ? 10 : 0) + val;
    if (!best || score > best.score) {
      best = { piece: hit.piece.type, square: hit.square, value: val, undefended, score };
    }
  }
  return best ? { piece: best.piece, square: best.square, value: best.value, undefended: best.undefended } : null;
}

function summarizeBetterMove(Chess, fenBefore, bestMove, vulnBefore, color) {
  if (!bestMove || !bestMove.from || !bestMove.to) return null;
  try {
    const before = new Chess(fenBefore);
    const played = before.move({ from: bestMove.from, to: bestMove.to, promotion: bestMove.promotion || 'q' });
    if (!played) return null;

    const base = {
      san: played.san,
      from: played.from,
      to: played.to,
      piece: played.piece,
      capturedPiece: played.captured || null,
      targetSquare: played.to,
      savedPiece: null,
      kind: 'general'
    };

    if (before.isCheckmate()) {
      return { ...base, kind: 'mate' };
    }
    if (played.captured) {
      const recap = hasImmediateRecapture(Chess, new Chess(fenBefore), played);
      const capVal = PIECE_VALUES[played.captured] || 0;
      const movVal = PIECE_VALUES[played.piece] || 0;
      if (!recap && capVal >= 1) return { ...base, kind: 'free-capture' };
      if (capVal > movVal) return { ...base, kind: 'winning-trade' };
    }
    if (detectFork(Chess, before, played)) {
      return { ...base, kind: 'fork' };
    }
    const vulnAfter = findVulnerablePieces(Chess, before, color);
    const saved = vulnBefore.find((vb) => vb.risk >= 3 && !vulnAfter.some((va) => va.square === vb.square && va.piece === vb.piece));
    if (saved) {
      return { ...base, kind: 'save-piece', savedPiece: saved.piece, targetSquare: saved.square };
    }
    if (played.flags.includes('k') || played.flags.includes('q')) {
      return { ...base, kind: 'castle' };
    }
    if (played.promotion) {
      return { ...base, kind: 'promotion' };
    }
    if (played.piece === 'p' && isPassedPawn(before.board(), played.to, color)) {
      return { ...base, kind: 'passed-pawn' };
    }
    if ((played.piece === 'n' || played.piece === 'b') && MINOR_HOME[color].has(played.from)) {
      return { ...base, kind: 'develop' };
    }
    return base;
  } catch {
    return null;
  }
}

/**
 * Full concrete move analysis for Coach feedback.
 */
export function analyzeMoveForCoach(Chess, { fenBefore, fenAfter, move, beforeAnalysis = null, afterAnalysis = null, history = [] }) {
  const chessBefore = new Chess(fenBefore);
  const chessAfter = new Chess(fenAfter);
  const boardBefore = chessBefore.board();
  const boardAfter = chessAfter.board();
  const color = move.color;
  const enemy = other(color);
  const phase = phaseFromBoard(boardAfter, history.length);

  const wasCapture = !!move.captured;
  const capturedPiece = move.captured || null;
  const capturedValue = capturedPiece ? (PIECE_VALUES[capturedPiece] || 0) : 0;
  const moverValue = PIECE_VALUES[move.piece] || 0;

  let captureType = null;
  if (wasCapture) {
    const canRecap = chessAfter.moves({ verbose: true }).some((r) => r.captured && r.to === move.to);
    if (!canRecap) captureType = 'free';
    else if (capturedValue > moverValue) captureType = 'winning-trade';
    else if (capturedValue === moverValue) captureType = 'equal-trade';
    else captureType = 'losing-trade';
  }

  const wasCheck = chessAfter.isCheck();
  const wasCheckmate = chessAfter.isCheckmate();
  const wasCastle = move.flags ? (move.flags.includes('k') || move.flags.includes('q')) : false;
  const wasPromotion = !!move.promotion;

  // Vulnerabilities before vs after
  const vulnBefore = findVulnerablePieces(Chess, chessBefore, color);
  const vulnAfter = wasCheckmate ? [] : findVulnerablePieces(Chess, chessAfter, color);

  const movedIntoDanger = vulnAfter.find((v) => v.square === move.to && v.piece === (move.promotion || move.piece)) || null;
  const leftHanging = vulnAfter.find((v) =>
    v.square !== move.to && !vulnBefore.some((b) => b.square === v.square && b.piece === v.piece)
  ) || null;
  const ignoredThreat = vulnAfter.find((v) =>
    v.risk >= 3 && vulnBefore.some((b) => b.square === v.square && b.piece === v.piece)
  ) || null;

  let savedHanging = null;
  for (const vb of vulnBefore) {
    // Skip if the opponent's threatened square simply got captured by us leaving? (No, we moved.)
    // Skip if our own piece was just moved off the board? (Cannot happen.)
    const stillAtSq = vulnAfter.some((va) => va.square === vb.square && va.piece === vb.piece);
    if (stillAtSq) continue;
    // Also skip if the piece merely moved into another vulnerable square at move.to.
    if (move.from === vb.square && movedIntoDanger) continue;
    const how = move.from === vb.square
      ? 'retreated'
      : move.to === vb.attackerSquare
        ? 'captured'
        : 'defended';
    savedHanging = { ...vb, how };
    break;
  }

  // Mate checks
  const missedMateObj = wasCheckmate ? null : findMateInOne(Chess, chessBefore);
  const missedMateInOne = missedMateObj ? missedMateObj.san : null;
  const allowsMateObj = wasCheckmate ? null : findMateInOne(Chess, chessAfter);
  let allowsMateInOne = allowsMateObj ? allowsMateObj.san : null;
  const threatensMateInOne = !wasCheckmate && !chessAfter.isCheck() && hasMateInOneThreat(Chess, fenAfter, color);

  // Tactics created by the played move
  const fork = wasCheckmate ? null : detectFork(Chess, chessAfter, move);
  const pinOrSkewer = wasCheckmate ? null : detectPinOrSkewer(chessAfter, move);
  const wasFork = !!fork;
  const forkTargets = fork ? fork.targets : null;
  const wasPin = !!pinOrSkewer && pinOrSkewer.kind === 'pin';
  const pinInfo = wasPin ? pinOrSkewer : null;
  const wasSkewer = !!pinOrSkewer && pinOrSkewer.kind === 'skewer';
  const skewerInfo = wasSkewer ? pinOrSkewer : null;
  const createdThreat = wasCheckmate ? null : findCreatedThreat(boardAfter, move, enemy);

  // Positional motifs (phase-aware)
  const undeveloped = countUndevelopedMinors(boardBefore, color);
  const isDevelopment = !wasCapture && (move.piece === 'n' || move.piece === 'b') &&
    MINOR_HOME[color].has(move.from) && phase !== 'endgame';
  const movedSamePieceTwice = history.length <= 16 && move.piece !== 'p' && !wasCapture && !wasCheck &&
    !savedHanging && !wasCastle && undeveloped >= 2 && pieceAlreadyMovedInOpening(history, move);
  const earlyQueen = history.length <= 12 && move.piece === 'q' && !wasCapture && !wasCheck &&
    !savedHanging && undeveloped >= 2;
  const knightOnRim = move.piece === 'n' && (move.to[0] === 'a' || move.to[0] === 'h') &&
    !wasCapture && !wasCheck && !savedHanging && !wasFork;
  const rookToOpenFile = move.piece === 'r' && isOpenFileForColor(boardAfter, move.to[0], color);
  const rookToSeventh = move.piece === 'r' && move.to[1] === (color === 'w' ? '7' : '2');
  const kingShieldBroken = isKingShieldBroken(boardBefore, boardAfter, move);
  const kingExposed = isKingExposedInPhase(boardAfter, color, phase);
  const passedPawnPush = move.piece === 'p' && isPassedPawn(boardAfter, move.to, color);
  const targetRank = parseInt(move.to[1], 10);
  const promotionThreat = move.piece === 'p' && passedPawnPush && (color === 'w' ? targetRank >= 6 : targetRank <= 3);
  const kingActivation = phase === 'endgame' && move.piece === 'k' && (() => {
    const fromC = sqToCoords(move.from);
    const toC = sqToCoords(move.to);
    const distFrom = Math.abs(fromC.f - 3.5) + Math.abs(fromC.r - 3.5);
    const distTo = Math.abs(toC.f - 3.5) + Math.abs(toC.r - 3.5);
    return distTo < distFrom;
  })();

  // Engine refutation details (afterAnalysis.bestMove)
  let opponentBestReplyIsCapture = false;
  let hungPiece = null;
  let hungSquare = null;
  let refutationSan = null;
  let refutationAttacker = null;
  let refutationForkTargets = null;
  let losesMaterial = false;

  if (afterAnalysis?.bestMove && !wasCheckmate) {
    try {
      const refClone = new Chess(fenAfter);
      const rep = refClone.move({
        from: afterAnalysis.bestMove.from,
        to: afterAnalysis.bestMove.to,
        promotion: afterAnalysis.bestMove.promotion || 'q'
      });
      if (rep) {
        refutationSan = rep.san;
        if (refClone.isCheckmate()) {
          allowsMateInOne = rep.san;
        }
        if (rep.captured) {
          const recap = hasImmediateRecapture(Chess, new Chess(fenAfter), rep);
          const capVal = PIECE_VALUES[rep.captured] || 0;
          const repVal = PIECE_VALUES[rep.piece] || 0;
          if (!recap || capVal > repVal) {
            opponentBestReplyIsCapture = true;
            hungPiece = rep.captured;
            hungSquare = rep.to;
            refutationAttacker = rep.piece;
            losesMaterial = !recap ? capVal >= 1 : (capVal - repVal >= 2);
          }
        }
        const repFork = detectFork(Chess, refClone, rep);
        if (repFork) refutationForkTargets = repFork.targets;
      }
    } catch { /* ignore invalid cached refutation */ }
  }

  // Strictly accurate fallback if engine refutation wasn't available
  if (!opponentBestReplyIsCapture) {
    const worst = movedIntoDanger || leftHanging || ignoredThreat;
    if (worst) {
      opponentBestReplyIsCapture = true;
      hungPiece = worst.piece;
      hungSquare = worst.square;
      refutationAttacker = worst.attackerPiece;
      losesMaterial = worst.risk >= 1;
    }
  }

  // Better alternative from beforeAnalysis
  let betterMove = null;
  if (beforeAnalysis?.bestMove &&
      (beforeAnalysis.bestMove.from !== move.from || beforeAnalysis.bestMove.to !== move.to)) {
    betterMove = summarizeBetterMove(Chess, fenBefore, beforeAnalysis.bestMove, vulnBefore, color);
  }
  const betterWasCapture = !!betterMove && (betterMove.kind === 'free-capture' || betterMove.kind === 'winning-trade');
  const isSacrifice = !!(movedIntoDanger || captureType === 'losing-trade');

  return {
    piece: move.promotion || move.piece,
    from: move.from,
    to: move.to,
    san: move.san,
    color,
    phase,
    wasCapture,
    capturedPiece,
    capturedValue,
    moverValue,
    captureType,
    wasCheck,
    wasCheckmate,
    wasCastle,
    wasPromotion,
    promotedTo: move.promotion || null,
    movedIntoDanger,
    leftHanging,
    ignoredThreat,
    savedHanging,
    defendsHanging: !!savedHanging,
    missedMateInOne,
    allowsMateInOne,
    threatensMateInOne,
    wasFork,
    forkTargets,
    wasPin,
    pinInfo,
    wasSkewer,
    skewerInfo,
    createdThreat,
    isDevelopment,
    movedSamePieceTwice,
    earlyQueen,
    knightOnRim,
    rookToOpenFile,
    rookToSeventh,
    kingShieldBroken,
    kingExposed,
    passedPawnPush,
    promotionThreat,
    kingActivation,
    opponentBestReplyIsCapture,
    hungPiece,
    hungSquare,
    refutationSan,
    refutationAttacker,
    refutationForkTargets,
    losesMaterial,
    betterMove,
    betterWasCapture,
    isSacrifice
  };
}

/**
 * Lightweight tactical & positional analysis for a recommended hint move.
 */
export function analyzeHintMove(Chess, fen, uciMove) {
  if (!uciMove || !uciMove.from || !uciMove.to) return {};
  try {
    const before = new Chess(fen);
    const color = before.turn();
    const enemy = other(color);
    const boardBefore = before.board();
    const vulnBefore = findVulnerablePieces(Chess, before, color);

    const move = before.move({
      from: uciMove.from,
      to: uciMove.to,
      promotion: uciMove.promotion || 'q'
    });
    if (!move) return {};

    const boardAfter = before.board();
    const phase = phaseFromBoard(boardAfter, 0);
    const wasCapture = !!move.captured;
    const capturedPiece = move.captured || null;
    const capturedValue = capturedPiece ? (PIECE_VALUES[capturedPiece] || 0) : 0;
    const moverValue = PIECE_VALUES[move.piece] || 0;

    let captureType = null;
    if (wasCapture) {
      const canRecap = before.moves({ verbose: true }).some((r) => r.captured && r.to === move.to);
      if (!canRecap) captureType = 'free';
      else if (capturedValue > moverValue) captureType = 'winning-trade';
      else if (capturedValue === moverValue) captureType = 'equal-trade';
      else captureType = 'losing-trade';
    }

    const wasCheck = before.isCheck();
    const wasCheckmate = before.isCheckmate();
    const wasCastle = move.flags.includes('k') || move.flags.includes('q');
    const wasPromotion = !!move.promotion;
    const fork = wasCheckmate ? null : detectFork(Chess, before, move);
    const pinOrSkewer = wasCheckmate ? null : detectPinOrSkewer(before, move);
    const vulnAfter = wasCheckmate ? [] : findVulnerablePieces(Chess, before, color);
    const saved = vulnBefore.find((vb) => vb.risk >= 3 && !vulnAfter.some((va) => va.square === vb.square && va.piece === vb.piece));
    const savedHanging = saved ? {
      ...saved,
      how: move.from === saved.square ? 'retreated' : move.to === saved.attackerSquare ? 'captured' : 'defended'
    } : null;

    const createdThreat = wasCheckmate ? null : findCreatedThreat(boardAfter, move, enemy);
    const isDevelopment = !wasCapture && (move.piece === 'n' || move.piece === 'b') &&
      MINOR_HOME[color].has(move.from) && phase !== 'endgame';
    const rookToOpenFile = move.piece === 'r' && isOpenFileForColor(boardAfter, move.to[0], color);
    const rookToSeventh = move.piece === 'r' && move.to[1] === (color === 'w' ? '7' : '2');
    const passedPawnPush = move.piece === 'p' && isPassedPawn(boardAfter, move.to, color);
    const kingActivation = phase === 'endgame' && move.piece === 'k' && (() => {
      const fromC = sqToCoords(move.from);
      const toC = sqToCoords(move.to);
      return (Math.abs(toC.f - 3.5) + Math.abs(toC.r - 3.5)) < (Math.abs(fromC.f - 3.5) + Math.abs(fromC.r - 3.5));
    })();
    const threatensMateInOne = !wasCheckmate && !wasCheck && hasMateInOneThreat(Chess, before.fen(), color);

    return {
      piece: move.promotion || move.piece,
      from: move.from,
      to: move.to,
      phase,
      wasCapture,
      captureType,
      capturedPiece,
      wasCheck,
      wasCheckmate,
      wasCastle,
      wasPromotion,
      isDevelopment,
      wasFork: !!fork,
      forkTargets: fork ? fork.targets : null,
      wasPin: !!pinOrSkewer && pinOrSkewer.kind === 'pin',
      pinInfo: pinOrSkewer && pinOrSkewer.kind === 'pin' ? pinOrSkewer : null,
      wasSkewer: !!pinOrSkewer && pinOrSkewer.kind === 'skewer',
      skewerInfo: pinOrSkewer && pinOrSkewer.kind === 'skewer' ? pinOrSkewer : null,
      savedHanging,
      createdThreat,
      rookToOpenFile,
      rookToSeventh,
      passedPawnPush,
      kingActivation,
      threatensMateInOne
    };
  } catch {
    return {};
  }
}
