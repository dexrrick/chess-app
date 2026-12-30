/**
 * coach-test.mjs — unit tests for the move grader (assets/src/coach.js).
 *
 * A pure module with no DOM or engine dependency, so the tier boundaries and
 * the wording can be pinned down exactly and instantly in Node.
 *
 * The two defects these guard against: a declared tier that no loss value could
 * ever produce, and hint text that never varied because the caller passed no
 * tier.
 */

import { TIERS, classify, describeMove, describeHint, formatBetterSuggestion, openingTip, resetCoachMemory } from './assets/src/coach.js';
import { analyzeMoveForCoach, analyzeHintMove } from './assets/src/coach-analysis.js';
import { matchOpening } from './assets/src/openings.js';
import { MISTAKES_STORAGE_KEY, loadMistakes, saveMistakes, recordMistake, removeMistake, clearMistakes } from './assets/src/mistakes.js';
import { Chess } from './assets/vendor/chess.js';

let failures = 0;
function check(name, ok, detail = '') {
  if (!ok) failures++;
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}${detail ? '  -> ' + detail : ''}`);
}

const TIER_ORDER = Object.keys(TIERS);     // declared best → worst
const SPECIAL = { wasCapture: true };

/* ---- 1. the tier table is self-consistent ---- */
{
  for (const [name, meta] of Object.entries(TIERS)) {
    check(`tier "${name}" has a matching key`, meta.key === name, String(meta.key));
    check(`tier "${name}" has a label`,
      typeof meta.label === 'string' && meta.label.length > 0);
  }
  const ceilings = TIER_ORDER.map((t) => TIERS[t].max);
  check('tier ceilings increase from best to worst',
    ceilings.every((m, i) => i === 0 || m > ceilings[i - 1]), ceilings.join(','));
}

/* ---- 2. classify boundaries ---- */
{
  check('loss 10 is still "best"', classify(10) === 'best', classify(10));
  check('loss 11 drops to "good"', classify(11) === 'good', classify(11));
  check('loss 50 is "good"', classify(50) === 'good', classify(50));
  check('loss 51 drops to "okay"', classify(51) === 'okay', classify(51));
  check('loss 120 is "okay"', classify(120) === 'okay', classify(120));
  check('loss 121 drops to "inaccuracy"', classify(121) === 'inaccuracy', classify(121));
  check('loss 250 is "inaccuracy"', classify(250) === 'inaccuracy', classify(250));
  check('loss 251 drops to "mistake"', classify(251) === 'mistake', classify(251));
  check('loss 500 is "mistake"', classify(500) === 'mistake', classify(500));
  check('loss 501 drops to "blunder"', classify(501) === 'blunder', classify(501));
}

/* ---- 3. brilliant is gated on quality; plain "best" is reachable ---- */
{
  check('an engine-best quiet move is "best"', classify(0, true, {}) === 'best',
    classify(0, true, {}));
  check('an engine-best capture is "brilliant"',
    classify(0, true, SPECIAL) === 'brilliant');
  check('an engine-best check is "brilliant"',
    classify(0, true, { wasCheck: true }) === 'brilliant');
  check('an engine-best castle is "brilliant"',
    classify(0, true, { wasCastle: true }) === 'brilliant');
  check('an engine-best promotion is "brilliant"',
    classify(0, true, { wasPromotion: true }) === 'brilliant');
  check('a lossy capture is never brilliant',
    classify(400, false, SPECIAL) === 'mistake', classify(400, false, SPECIAL));
}

/* ---- 4. every declared tier is reachable (the bug that started this) ---- */
{
  const reached = new Set();
  for (let loss = 0; loss <= 2000; loss += 1) {
    for (const isBest of [false, true]) {
      for (const details of [{}, SPECIAL, { wasCheck: true }]) {
        reached.add(classify(loss, isBest, details));
      }
    }
  }
  const unreachable = TIER_ORDER.filter((t) => !reached.has(t));
  check('no declared tier is unreachable', unreachable.length === 0,
    unreachable.join(', ') || 'all reachable');
  const unknown = [...reached].filter((t) => !TIERS[t]);
  check('classify never returns an undeclared tier', unknown.length === 0,
    unknown.join(', ') || 'none');
}

/* ---- 5. grading never improves as the loss grows ---- */
{
  let previous = 0;
  let monotonic = true;
  let brokeAt = -1;
  for (let loss = 0; loss <= 2000; loss += 1) {
    const rank = TIER_ORDER.indexOf(classify(loss, false, {}));
    if (rank < previous) { monotonic = false; brokeAt = loss; break; }
    previous = rank;
  }
  check('severity never improves as the loss grows', monotonic, `broke at loss=${brokeAt}`);
}

/* ---- 6. hint wording depends on the tier ---- */
{
  const strong = describeHint({ san: 'Nf3', from: 'g1', to: 'f3', tier: 'best' });
  const weak = describeHint({ san: 'Nf3', from: 'g1', to: 'f3', tier: 'good' });
  check('a top-choice hint names the move and squares',
    /Nf3/.test(strong) && /g1/.test(strong) && /f3/.test(strong), strong);
  check('a top-choice hint uses the strong line', /strong idea/i.test(strong), strong);
  check('a lesser hint uses the safe line', /keeps everything safe/i.test(weak), weak);
  check('the two hint texts are no longer identical', strong !== weak);
  check('a brilliant hint also uses the strong line',
    /strong idea/i.test(describeHint({ san: 'Qh5', from: 'd1', to: 'h5', tier: 'brilliant' })));
  check('an untiered hint still returns a sentence',
    /^Try .+ — move from .+ to .+\./.test(describeHint({ san: 'e4', from: 'e2', to: 'e4' })));
}

/* ---- 7. describeMove labels match the tier table ---- */
{
  for (const tier of TIER_ORDER) {
    const msg = describeMove({ tier, san: 'e4', color: 'w', details: {}, loss: 0 });
    check(`describeMove wires up tier "${tier}"`, msg.label === TIERS[tier].label,
      `${msg.label} vs ${TIERS[tier].label}`);
    check(`describeMove gives "${tier}" real text`,
      typeof msg.text === 'string' && msg.text.length > 10);
  }
  const msg = describeMove({ tier: 'blunder', san: 'Qh5', color: 'b', details: {}, loss: 900 });
  check('describeMove titles include the side and the move',
    /Black/.test(msg.title) && /Qh5/.test(msg.title), msg.title);
}

/* ---- 8. hanging piece detection & no false alarm on defended pieces ---- */
{
  const cHang = new Chess('3r2k1/5pp1/7p/8/8/8/5PPP/3Q2K1 w - - 0 1');
  const fbH = cHang.fen();
  const mHang = cHang.move('Qd4'); // Rd8 takes queen on d4 for free!
  const detailsH = analyzeMoveForCoach(Chess, { fenBefore: fbH, fenAfter: cHang.fen(), move: mHang });
  check('moving queen into rook attack flags movedIntoDanger',
    !!detailsH.movedIntoDanger && detailsH.movedIntoDanger.attackerPiece === 'r' && detailsH.movedIntoDanger.attackerSquare === 'd8',
    JSON.stringify(detailsH.movedIntoDanger));
  const msgH = describeMove({ tier: 'blunder', san: mHang.san, color: 'w', details: detailsH, loss: 900 });
  check('blunder message names the attacking rook and square',
    /rook/i.test(msgH.text) && /d8/.test(msgH.text) && /queen/i.test(msgH.text), msgH.text);

  // Defended piece traded equally must NOT trigger false hanging warning
  const cDef = new Chess('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3');
  const fbDef = cDef.fen();
  const mDef = cDef.move('Bb5');
  const detailsDef = analyzeMoveForCoach(Chess, { fenBefore: fbDef, fenAfter: cDef.fen(), move: mDef });
  check('defended developing move does not falsely flag movedIntoDanger', !detailsDef.movedIntoDanger);
}

/* ---- 9. saved hanging piece (retreated / defended / captured) ---- */
{
  const c1 = new Chess('4k3/8/8/8/8/8/1r2N3/7K w - - 0 1');
  const fb1 = c1.fen();
  const m1 = c1.move('Nc3'); // retreats hanging knight attacked by b2 rook
  const dRetreat = analyzeMoveForCoach(Chess, { fenBefore: fb1, fenAfter: c1.fen(), move: m1 });
  check('retreating an attacked knight marks savedHanging.how === "retreated"',
    dRetreat.savedHanging?.how === 'retreated', JSON.stringify(dRetreat.savedHanging));

  const c2 = new Chess('4k3/8/8/8/8/8/1r2N3/3R3K w - - 0 1');
  const fb2 = c2.fen();
  const m2 = c2.move('Rd2'); // blocks rook attack on hanging e2 knight
  const dDef = analyzeMoveForCoach(Chess, { fenBefore: fb2, fenAfter: c2.fen(), move: m2 });
  check('defending/blocking saves a hanging piece', !!dDef.savedHanging, JSON.stringify(dDef.savedHanging));
}

/* ---- 10. royal knight fork (with check!), pin, and skewer ---- */
{
  // Classic royal fork: Nc7+ forks King on e8 and Rook on a8!
  const cFork = new Chess('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1');
  const fbFork = cFork.fen();
  const mFork = cFork.move('Nc7+');
  const dFork = analyzeMoveForCoach(Chess, { fenBefore: fbFork, fenAfter: cFork.fen(), move: mFork });
  check('royal knight fork with check is detected',
    dFork.wasFork && dFork.forkTargets.some((t) => t.piece === 'k') && dFork.forkTargets.some((t) => t.piece === 'r'),
    JSON.stringify(dFork.forkTargets));
  const msgFork = describeMove({ tier: 'brilliant', san: mFork.san, color: 'w', details: dFork, loss: 0 });
  check('fork message explains both forked pieces', /fork/i.test(msgFork.text) && /king/i.test(msgFork.text) && /rook/i.test(msgFork.text), msgFork.text);

  // Pin: Bb5 pins knight on c6 to king on e8 (d7 pawn already moved to d6!)
  const cPin = new Chess('r1bqkbnr/ppp2ppp/2np4/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 3');
  const fbPin = cPin.fen();
  const mPin = cPin.move('Bb5');
  const dPin = analyzeMoveForCoach(Chess, { fenBefore: fbPin, fenAfter: cPin.fen(), move: mPin });
  check('bishop pinning knight to king is detected',
    dPin.wasPin && dPin.pinInfo?.front?.piece === 'n' && dPin.pinInfo?.back?.piece === 'k',
    JSON.stringify(dPin.pinInfo));

  // Skewer: Ra8+ skewers king on e8 and queen on h8!
  const cSkewer = new Chess('4k2q/8/8/8/8/8/8/R3K3 w - - 0 1');
  const fbSkew = cSkewer.fen();
  const mSkew = cSkewer.move('Ra8+');
  const dSkew = analyzeMoveForCoach(Chess, { fenBefore: fbSkew, fenAfter: cSkewer.fen(), move: mSkew });
  check('rook skewering king to queen is detected',
    dSkew.wasSkewer && dSkew.skewerInfo?.front?.piece === 'k' && dSkew.skewerInfo?.back?.piece === 'q',
    JSON.stringify(dSkew.skewerInfo));
}

/* ---- 11. missed mate-in-1 and walked into mate-in-1 ---- */
{
  const cMiss = new Chess('r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4');
  const fbMiss = cMiss.fen();
  const mMiss = cMiss.move('Nc3');
  const dMiss = analyzeMoveForCoach(Chess, { fenBefore: fbMiss, fenAfter: cMiss.fen(), move: mMiss });
  check('missed mate-in-1 records Qxf7#', dMiss.missedMateInOne === 'Qxf7#', String(dMiss.missedMateInOne));
  const msgMiss = describeMove({ tier: 'blunder', san: mMiss.san, color: 'w', details: dMiss, loss: 2000 });
  check('missed mate message names Qxf7#', /Qxf7#/.test(msgMiss.text), msgMiss.text);

  const cAllow = new Chess('6k1/5ppp/8/8/8/P7/r4PPP/6K1 w - - 0 1');
  const fbAllow = cAllow.fen();
  const mAllow = cAllow.move('a4'); // fails to make luft -> allows Ra1#
  const dAllow = analyzeMoveForCoach(Chess, { fenBefore: fbAllow, fenAfter: cAllow.fen(), move: mAllow });
  check('allowing back-rank mate records allowsMateInOne', dAllow.allowsMateInOne === 'Ra1#', String(dAllow.allowsMateInOne));
  const msgAllow = describeMove({ tier: 'blunder', san: mAllow.san, color: 'w', details: dAllow, loss: 2000 });
  check('allowed mate message warns about Ra1#', /Ra1#/.test(msgAllow.text), msgAllow.text);
}

/* ---- 12. missed free capture with beforeAnalysis.bestMove ---- */
{
  const cMissed = new Chess('6k1/5ppp/r7/1P6/8/8/5PPP/6K1 w - - 0 1');
  const fb = cMissed.fen();
  const m = cMissed.move('g3');
  const d = analyzeMoveForCoach(Chess, {
    fenBefore: fb,
    fenAfter: cMissed.fen(),
    move: m,
    beforeAnalysis: { bestMove: { from: 'b5', to: 'a6' } }
  });
  check('betterMove captures free rook as free-capture',
    d.betterMove?.kind === 'free-capture' && d.betterMove?.san === 'bxa6',
    JSON.stringify(d.betterMove));
  const msg = describeMove({ tier: 'blunder', san: m.san, color: 'w', details: d, loss: 500 });
  check('missed free capture message names bxa6', /bxa6/.test(msg.text), msg.text);
}

/* ---- 13. endgame phase awareness & anti-repetition ---- */
{
  const cEnd = new Chess('6k1/8/8/4P3/8/8/4K3/8 w - - 0 40');
  const fbEnd = cEnd.fen();
  const mEnd = cEnd.move('e6');
  const dEnd = analyzeMoveForCoach(Chess, { fenBefore: fbEnd, fenAfter: cEnd.fen(), move: mEnd });
  check('endgame passed pawn push is detected', dEnd.phase === 'endgame' && dEnd.passedPawnPush, JSON.stringify(dEnd));
  const msgEnd = describeMove({ tier: 'inaccuracy', san: 'Kh3', color: 'w', details: { phase: 'endgame', to: 'h3' }, loss: 150 });
  check('endgame inaccuracy never advises developing pieces or controlling centre',
    !/develop|centre/i.test(msgEnd.text), msgEnd.text);

  // Anti-repetition across 5 consecutive quiet moves
  resetCoachMemory();
  const texts = [];
  for (let i = 0; i < 5; i++) {
    texts.push(describeMove({ tier: 'good', san: 'h3', color: 'w', details: { phase: 'middlegame', to: 'h3' }, loss: 20 }).text);
  }
  const hasBackToBackDup = texts.some((t, i) => i > 0 && t === texts[i - 1]);
  check('5 consecutive quiet moves never repeat identical coach text back-to-back', !hasBackToBackDup, texts.join(' | '));
  check('openingTip returns varied text without immediate repeats', openingTip() !== openingTip());
}

/* ---- 14. rich describeHint via analyzeHintMove ---- */
{
  const forkFen = 'r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1';
  const hd = analyzeHintMove(Chess, forkFen, { from: 'b5', to: 'c7' });
  check('analyzeHintMove detects royal fork', hd.wasFork && hd.forkTargets.length === 2, JSON.stringify(hd));
  const hintMsg = describeHint({ san: 'Nc7+', from: 'b5', to: 'c7', tier: 'best', details: hd });
  check('rich describeHint explains the fork', /fork/i.test(hintMsg) && /king/i.test(hintMsg), hintMsg);
}

/* ---- 15. opening recognition (deepest prefix wins) ---- */
{
  const italian = matchOpening(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4']);
  check('Italian Game recognized', italian?.name === 'Italian Game' && italian.depth === 5, JSON.stringify(italian));
  const giuoco = matchOpening(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5', 'd3']);
  check('deepest prefix Giuoco Piano beats Italian Game', giuoco?.name === 'Giuoco Piano' && giuoco.depth === 6, JSON.stringify(giuoco));
  const sicilian = matchOpening(['e4', 'c5']);
  check('Sicilian Defense recognized', sicilian?.name === 'Sicilian Defense', JSON.stringify(sicilian));
  const qg = matchOpening(['d4', 'd5', 'c4']);
  check("Queen's Gambit recognized", qg?.name === "Queen's Gambit", JSON.stringify(qg));
  check('unknown opening returns null', matchOpening(['h4', 'a5']) === null);
  check('empty move list returns null', matchOpening([]) === null);
}

/* ---- 16. mistakes persistence (dedup, cap at 10, remove, clear) ---- */
{
  const prevLS = globalThis.localStorage;
  const store = new Map();
  globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); }
  };
  try {
    let list = clearMistakes();
    check('clearMistakes empties storage', loadMistakes().length === 0 && !store.get(MISTAKES_STORAGE_KEY)?.includes('fenBefore'));
    for (let i = 1; i <= 12; i++) {
      list = recordMistake(list, {
        fenBefore: `fen-${i}`,
        color: 'w',
        playedSan: `h${i}`,
        betterMove: { from: 'e2', to: 'e4', san: 'e4' },
        loss: 400 + i,
        moveNumber: i,
        text: `Mistake ${i}`
      });
    }
    check('recordMistake caps list at 10 newest entries', list.length === 10 && list[0].fenBefore === 'fen-12' && list[9].fenBefore === 'fen-3', `${list.length}, first=${list[0]?.fenBefore}`);
    list = recordMistake(list, {
      fenBefore: 'fen-5',
      color: 'w',
      playedSan: 'g4',
      betterMove: { from: 'd2', to: 'd4', san: 'd4' },
      loss: 700,
      moveNumber: 5,
      text: 'Updated mistake 5'
    });
    check('recordMistake deduplicates by fenBefore and moves newest to front', list.length === 10 && list[0].fenBefore === 'fen-5' && list[0].betterMove.san === 'd4', JSON.stringify(list[0]));
    saveMistakes(list);
    const reloaded = loadMistakes();
    check('saveMistakes/loadMistakes round-trips through localStorage', reloaded.length === 10 && reloaded[0].fenBefore === 'fen-5', `${reloaded.length}`);
    const removed = removeMistake(reloaded, 'fen-5');
    check('removeMistake drops matching fenBefore', removed.length === 9 && !removed.some((m) => m.fenBefore === 'fen-5'));
    clearMistakes();
    check('clearMistakes leaves zero entries', loadMistakes().length === 0);
  } finally {
    if (prevLS === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = prevLS;
  }
}

/* ---- 17. non-spoiler revealBetter: false & formatBetterSuggestion ---- */
{
  const dangerMsg = describeMove({
    tier: 'blunder',
    san: 'Qh5',
    color: 'w',
    loss: 900,
    revealBetter: false,
    details: {
      piece: 'q',
      to: 'h5',
      movedIntoDanger: { attackerPiece: 'p', attackerSquare: 'g6', isFree: true },
      betterMove: { from: 'g1', to: 'f3', san: 'Nf3', kind: 'develop', piece: 'n' }
    }
  });
  check('non-spoiler movedIntoDanger explains danger without naming Nf3',
    /pawn on g6/i.test(dangerMsg.text) && !/Nf3/.test(dangerMsg.text), dangerMsg.text);

  const mateMsg = describeMove({
    tier: 'blunder',
    san: 'Nc3',
    color: 'w',
    loss: 2000,
    revealBetter: false,
    details: { missedMateInOne: 'Qxf7#' }
  });
  check('non-spoiler missed mate gives checkmate-in-one clue without naming Qxf7#',
    /checkmate in one/i.test(mateMsg.text) && !/Qxf7#/.test(mateMsg.text), mateMsg.text);

  const freeCapMsg = describeMove({
    tier: 'blunder',
    san: 'g3',
    color: 'w',
    loss: 500,
    revealBetter: false,
    details: {
      betterMove: { from: 'b5', to: 'a6', san: 'bxa6', kind: 'free-capture', capturedPiece: 'r', targetSquare: 'a6' }
    }
  });
  check('non-spoiler free capture gives clue without naming bxa6',
    /unguarded enemy piece/i.test(freeCapMsg.text) && !/bxa6/.test(freeCapMsg.text), freeCapMsg.text);

  const reveal = formatBetterSuggestion({
    from: 'b5', to: 'a6', san: 'bxa6', kind: 'free-capture', capturedPiece: 'r', targetSquare: 'a6'
  });
  check('formatBetterSuggestion reveals bxa6 when explicitly requested', /bxa6/.test(reveal), reveal);
}

console.log('\n========================================');
console.log(failures === 0 ? '  ALL COACH TESTS PASSED' : `  ${failures} CHECK(S) FAILED`);
console.log('========================================\n');
process.exit(failures ? 1 : 0);
