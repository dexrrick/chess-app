/**
 * coach.js — turns engine numbers and concrete board facts into kid-friendly,
 * non-repetitive, phase-aware advice.
 *
 * Responsibilities:
 *   1. classify()       — turn a centipawn swing into a tier.
 *   2. describeMove()   — explain *why* a move is good or bad using exact board
 *                         facts (hanging pieces, forks, pins, skewers, mates,
 *                         trades, better alternatives, game phase).
 *   3. describeHint()   — explain *why* a hinted move is strong.
 *   4. openingTip()     — varied opening principles without repeating back-to-back.
 *   5. resetCoachMemory() — clear anti-repetition memory on new game.
 */

import { PIECE_NAMES, PIECE_VALUES } from './pieces.js';

/** Tiers, ordered best → worst. `max` is the centipawn loss ceiling. */
export const TIERS = {
  brilliant: { key: 'brilliant', label: 'Brilliant!', max: 0, icon: '\u2605' },
  best: { key: 'best', label: 'Best move!', max: 10, icon: '\u2605' },
  good: { key: 'good', label: 'Solid', max: 50, icon: '\u2713' },
  okay: { key: 'okay', label: 'Okay', max: 120, icon: '\u2713' },
  inaccuracy: { key: 'inaccuracy', label: 'Hmm…', max: 250, icon: '\u26A0' },
  mistake: { key: 'mistake', label: 'Careful!', max: 500, icon: '\u26A0' },
  blunder: { key: 'blunder', label: 'Oops!', max: Infinity, icon: '\u2716' }
};

/**
 * Loss-graded tiers, best → worst. `brilliant` is deliberately absent: it is
 * gated on the move's *quality* rather than on a centipawn ceiling, so it is
 * decided separately in classify().
 */
const LOSS_TIERS = ['best', 'good', 'okay', 'inaccuracy', 'mistake'];

/** Anti-repetition memory per phrase bucket. */
const _recentPicks = new Map();

export function resetCoachMemory() {
  _recentPicks.clear();
}

function pickFresh(bucket, arr) {
  if (!arr || arr.length === 0) return '';
  if (arr.length === 1) return arr[0];
  const recent = _recentPicks.get(bucket) || [];
  const cap = Math.min(4, arr.length - 1);
  const candidates = [];
  for (let i = 0; i < arr.length; i++) {
    if (!recent.includes(i)) candidates.push(i);
  }
  const pool = candidates.length > 0 ? candidates : arr.map((_, i) => i);
  const chosen = pool[Math.floor(Math.random() * pool.length)];
  const next = [...recent, chosen].slice(-cap);
  _recentPicks.set(bucket, next);
  return arr[chosen];
}

/** Varied friendly openers per tier. */
const OPENERS = {
  brilliant: [
    'Wow — spot on!',
    'Brilliant!',
    'Amazing move!',
    'What a find!',
    'Sharp thinking!',
    'Crushing move!',
    'Superstar chess!'
  ],
  best: [
    'That is the one.',
    'Exactly right!',
    'Top choice!',
    'Bullseye!',
    'Right on target!',
    'Smartest move on the board.',
    'Spot on!'
  ],
  good: [
    'Nice one!',
    'Good move.',
    'That works well.',
    'Solid play.',
    'Steady and smart.',
    'Likable move.',
    'Good eye!'
  ],
  okay: [
    'Fine move.',
    'That is okay.',
    'Playable move.',
    'Reasonable choice.',
    'Nothing wrong with that.',
    'Keeps the game going smoothly.',
    'Fair enough.'
  ],
  inaccuracy: [
    'Hmm, careful.',
    'Almost — there was a sharper try.',
    'Not bad, though you had stronger.',
    'Playable, but look closer.',
    'Close! There was a slightly better plan.',
    'Okay, but you missed a small chance.',
    'Good try — let us double-check the idea.'
  ],
  mistake: [
    'Careful!',
    'Hold on — that one is risky.',
    'Whoa, that gives something away.',
    'Uh-oh, tricky spot now.',
    'Watch out on this one.',
    'That lets them get back at you.',
    'Pause and check what they can do now.'
  ],
  blunder: [
    'Oops!',
    'Oh no — watch out!',
    'Ouch, that one hurts.',
    'Careful — big slip there.',
    'Yikes, check that tactic!',
    'Tough break — look what opened up.',
    'Hold on! There was a hidden danger.'
  ]
};

const CENTER_SQUARES = new Set(['d4', 'e4', 'd5', 'e5']);
const EXTENDED_CENTER = new Set([
  'c3', 'd3', 'e3', 'f3', 'c4', 'd4', 'e4', 'f4',
  'c5', 'd5', 'e5', 'f5', 'c6', 'd6', 'e6', 'f6'
]);

function pName(type) {
  return PIECE_NAMES[type] || 'piece';
}

function formatTargets(targets) {
  if (!Array.isArray(targets) || targets.length < 2) return 'two enemy pieces';
  const a = targets[0];
  const b = targets[1];
  const aLabel = a.piece === 'k' ? `the king on ${a.square}` : `the ${pName(a.piece)} on ${a.square}`;
  const bLabel = b.piece === 'k' ? `the king on ${b.square}` : `the ${pName(b.piece)} on ${b.square}`;
  return `${aLabel} and ${bLabel}`;
}

export function formatBetterSuggestion(better) {
  if (!better || !better.san) return '';
  switch (better.kind) {
    case 'mate':
      return `**${better.san}** would have been checkmate!`;
    case 'free-capture':
      return `**${better.san}** won a free ${pName(better.capturedPiece)} on ${better.targetSquare}.`;
    case 'winning-trade':
      return `**${better.san}** traded up for their ${pName(better.capturedPiece)}.`;
    case 'fork':
      return `**${better.san}** would have forked two of their pieces.`;
    case 'save-piece':
      return `**${better.san}** would have saved your ${pName(better.savedPiece)} on ${better.targetSquare}.`;
    case 'castle':
      return `**${better.san}** (castling) would have tucked your king away safely.`;
    case 'promotion':
      return `**${better.san}** would have promoted your pawn right away!`;
    case 'passed-pawn':
      return `Pushing with **${better.san}** created more promotion danger.`;
    case 'develop':
      return `Bringing out your ${pName(better.piece)} with **${better.san}** was stronger.`;
    default:
      return `**${better.san}** was the strongest option here.`;
  }
}

function formatBetterClue(better) {
  if (!better) return 'There was a stronger move available — scan checks, captures, and threats.';
  switch (better.kind) {
    case 'mate':
      return 'You had checkmate in one move right there — scan every check!';
    case 'free-capture':
      return 'There was an unguarded enemy piece you could capture for free.';
    case 'winning-trade':
      return 'There was a winning trade waiting on the board.';
    case 'fork':
      return 'You had a chance to fork two enemy pieces at once.';
    case 'save-piece':
      return `There was a way to save your ${pName(better.savedPiece)} on ${better.targetSquare}.`;
    case 'castle':
      return 'Castling to tuck your king away safely was a stronger plan.';
    case 'promotion':
      return 'You had a chance to promote your pawn right away!';
    case 'passed-pawn':
      return 'Pushing your passed pawn was stronger here.';
    case 'develop':
      return 'Bringing out an undeveloped piece was stronger here.';
    default:
      return 'There was a stronger move available — scan checks, captures, and threats.';
  }
}

/**
 * Classify a move by centipawn loss.
 * @param {number} loss       centipawns lost vs. the best available move
 * @param {boolean} isBest    true when the played move *was* the engine's choice
 * @param {object} details    facts from coach-analysis.js
 */
export function classify(loss, isBest, details = {}) {
  if (isBest || loss <= TIERS.best.max) {
    const special = details.wasCapture || details.wasCheck || details.wasCastle ||
      details.isSacrifice || details.wasPromotion || details.wasFork ||
      details.wasPin || details.wasSkewer || details.wasCheckmate;
    return special ? 'brilliant' : 'best';
  }

  for (const tier of LOSS_TIERS) {
    if (loss <= TIERS[tier].max) return tier;
  }
  return 'blunder';
}

/**
 * Build the full coach message for a played move.
 *
 * @returns {{tier:string, label:string, text:string, title:string}}
 */
export function describeMove(ctx) {
  const {
    tier,
    san,
    color,          // 'w' | 'b'
    details = {},
    revealBetter = true
  } = ctx;

  const opener = pickFresh(`opener:${tier}`, OPENERS[tier] || OPENERS.good);
  const meta = TIERS[tier] || TIERS.good;
  const side = color === 'w' ? 'White' : 'Black';
  const phase = details.phase || 'middlegame';
  const to = details.to;
  const piece = pName(details.piece);
  const better = details.betterMove || null;
  const reasons = [];

  if (tier === 'blunder' || tier === 'mistake') {
    if (details.allowsMateInOne) {
      reasons.push(`that opens up checkmate in one with **${details.allowsMateInOne}**. Always check your king's escape squares first.`);
    } else if (details.missedMateInOne) {
      reasons.push(revealBetter
        ? `you had checkmate in one right there with **${details.missedMateInOne}**! Always scan every check before moving.`
        : 'you had checkmate in one right there! Always scan every check before moving.');
    } else if (details.movedIntoDanger) {
      const md = details.movedIntoDanger;
      const attackerDesc = md.attackerPiece && md.attackerSquare
        ? `their ${pName(md.attackerPiece)} on ${md.attackerSquare}`
        : (details.refutationSan ? `**${details.refutationSan}**` : 'an enemy piece');
      if (md.isFree) {
        reasons.push(`your ${piece} on ${to} is unguarded — ${attackerDesc} can take it for free.`);
      } else {
        reasons.push(`${attackerDesc} can capture your ${piece} on ${to} and win material.`);
      }
      if (revealBetter && better && better.san) reasons.push(formatBetterSuggestion(better));
    } else if (details.captureType === 'losing-trade') {
      const cap = pName(details.capturedPiece);
      const reply = details.refutationSan ? ` with **${details.refutationSan}**` : '';
      reasons.push(`trading your ${piece} for a ${cap} loses material — they can recapture${reply}.`);
      if (revealBetter && better && better.san) reasons.push(formatBetterSuggestion(better));
    } else if (details.ignoredThreat) {
      const ig = details.ignoredThreat;
      reasons.push(`your ${pName(ig.piece)} on ${ig.square} was already attacked by their ${pName(ig.attackerPiece)} on ${ig.attackerSquare}.`);
      if (revealBetter && better && better.san) reasons.push(formatBetterSuggestion(better));
    } else if (details.leftHanging) {
      const lh = details.leftHanging;
      const by = lh.attackerPiece && lh.attackerSquare
        ? `their ${pName(lh.attackerPiece)} on ${lh.attackerSquare}`
        : 'their next move';
      reasons.push(`moving left your ${pName(lh.piece)} on ${lh.square} open to ${by}.`);
      if (revealBetter && better && better.san) reasons.push(formatBetterSuggestion(better));
    } else if (details.refutationForkTargets && details.refutationSan) {
      reasons.push(`now **${details.refutationSan}** can fork ${formatTargets(details.refutationForkTargets)}!`);
      if (revealBetter && better && better.san) reasons.push(formatBetterSuggestion(better));
    } else if (details.opponentBestReplyIsCapture && details.hungPiece) {
      const sq = details.hungSquare || to;
      const by = details.refutationAttacker ? ` with their ${pName(details.refutationAttacker)}` : '';
      reasons.push(`your ${pName(details.hungPiece)} on ${sq} is hanging — they can grab it${by}.`);
      if (revealBetter && better && better.san) reasons.push(formatBetterSuggestion(better));
    } else if (better && (better.kind === 'free-capture' || better.kind === 'winning-trade' || better.kind === 'fork')) {
      reasons.push(revealBetter ? formatBetterSuggestion(better) : formatBetterClue(better));
    } else if (details.kingShieldBroken) {
      reasons.push(`pushing that pawn opened up the shield in front of your king.`);
      if (revealBetter && better && better.san) reasons.push(formatBetterSuggestion(better));
    } else if (details.kingExposed && phase !== 'endgame') {
      reasons.push(`your king is getting caught in the open with very few defenders nearby.`);
      if (revealBetter && better && better.san) reasons.push(formatBetterSuggestion(better));
    } else {
      if (better && better.san) {
        reasons.push(revealBetter ? formatBetterSuggestion(better) : formatBetterClue(better));
      } else {
        const fallbacks = phase === 'endgame'
          ? [
            'in the endgame every tempo counts — look closely at pawn races and king safety.',
            'that lets their position get much stronger. Double-check enemy checks and threats first.'
          ]
          : [
            'there was a much stronger reply. Check captures, checks, and threats before you move.',
            'that hands them the initiative. Make sure every piece you leave behind is still protected.'
          ];
        reasons.push(pickFresh(`mistake:fallback:${phase}`, fallbacks));
      }
    }
  } else if (tier === 'inaccuracy') {
    if (details.missedMateInOne) {
      reasons.push(revealBetter
        ? `there was actually a mate in one with **${details.missedMateInOne}**!`
        : 'there was actually checkmate in one right there — scan every check!');
    } else if (better && (better.kind === 'free-capture' || better.kind === 'winning-trade' || better.kind === 'fork' || better.kind === 'save-piece' || better.kind === 'promotion' || better.kind === 'castle')) {
      reasons.push(revealBetter ? formatBetterSuggestion(better) : formatBetterClue(better));
    } else if (details.betterWasCapture) {
      reasons.push('there was a winning capture waiting on the board — scan captures first next time.');
    } else if (details.earlyQueen) {
      reasons.push('bringing the queen out so early can let their minors chase her around. Wake up your knights and bishops first.');
      if (revealBetter && better && better.san) reasons.push(formatBetterSuggestion(better));
    } else if (details.movedSamePieceTwice) {
      reasons.push(`your ${piece} already moved — try bringing out a fresh piece before moving the same one again.`);
      if (revealBetter && better && better.san) reasons.push(formatBetterSuggestion(better));
    } else if (details.knightOnRim) {
      reasons.push(`a knight on ${to} reaches fewer squares than one closer to the middle.`);
      if (revealBetter && better && better.san) reasons.push(formatBetterSuggestion(better));
    } else if (details.kingShieldBroken) {
      reasons.push('that pawn move slightly loosens your king shelter. Keep an eye on their checks.');
      if (revealBetter && better && better.san) reasons.push(formatBetterSuggestion(better));
    } else if (revealBetter && better && better.san) {
      reasons.push(formatBetterSuggestion(better));
    } else if (phase === 'endgame') {
      reasons.push(pickFresh('inacc:endgame', [
        'safe, though a more active king or pawn push was slightly stronger.',
        'playable, but in endgames pushing passed pawns or activating your king makes a big difference.'
      ]));
    } else if (phase === 'opening') {
      reasons.push(pickFresh('inacc:opening', [
        'safe, though bringing a new piece out or fighting for the centre was a bit sharper.',
        'nothing is hanging, but keep developing your minor pieces and castling early.'
      ]));
    } else {
      reasons.push(pickFresh('inacc:mid', [
        'safe, though a slightly more active square was available.',
        'it holds together, but look for moves that improve your least active piece.'
      ]));
    }
  } else {
    // brilliant / best / good / okay
    if (details.wasCheckmate) {
      reasons.push('checkmate! Their king has no escape squares left.');
    } else if (details.wasFork) {
      reasons.push(`that forks ${formatTargets(details.forkTargets)} — they cannot save both!`);
    } else if (details.wasPin && details.pinInfo) {
      const { front, back } = details.pinInfo;
      reasons.push(`you pinned their ${pName(front.piece)} on ${front.square} against their ${pName(back.piece)} on ${back.square}.`);
    } else if (details.wasSkewer && details.skewerInfo) {
      const { front, back } = details.skewerInfo;
      reasons.push(`a clever skewer! Their ${pName(front.piece)} on ${front.square} has to move, exposing the ${pName(back.piece)} on ${back.square}.`);
    }

    if (details.wasPromotion) {
      const promoted = pName(details.promotedTo || 'q');
      reasons.push(`your pawn reached the end and became a ${promoted}!`);
    }
    if (details.wasCastle) {
      reasons.push(pickFresh('castle', [
        'castling tucks your king away safely and wakes up your rook.',
        'great castling — your king is sheltered and your rook enters the game!'
      ]));
    }
    if (tier === 'brilliant' && details.isSacrifice && !details.wasCheckmate) {
      reasons.push('what a daring sacrifice — the position works right in your favour!');
    }
    if (details.threatensMateInOne && !details.wasCheckmate && reasons.length < 2) {
      reasons.push('you are now threatening checkmate on the very next move!');
    }
    if (details.wasCapture && reasons.length < 2) {
      const cap = pName(details.capturedPiece);
      if (details.captureType === 'free') {
        reasons.push(pickFresh('cap:free', [
          `you scooped up an unguarded ${cap} on ${to}!`,
          `free ${cap}! No defender could take you back on ${to}.`
        ]));
      } else if (details.captureType === 'winning-trade') {
        reasons.push(`you traded your ${piece} for their ${cap} — winning material!`);
      } else if (details.captureType === 'equal-trade') {
        reasons.push(pickFresh('cap:equal', [
          `a clean trade for their ${cap}.`,
          `swapping your ${piece} for their ${cap} keeps things balanced.`
        ]));
      } else if (details.capturedValue > 0 && tier !== 'brilliant') {
        reasons.push(`you captured their ${cap} on ${to}.`);
      }
    }
    if (details.savedHanging && reasons.length < 2) {
      const s = details.savedHanging;
      if (s.how === 'retreated') {
        reasons.push(`you tucked your ${pName(s.piece)} safely out of danger.`);
      } else if (s.how === 'captured') {
        reasons.push(`you removed the attacker threatening your ${pName(s.piece)} on ${s.square}!`);
      } else {
        reasons.push(`that protects your ${pName(s.piece)} on ${s.square}.`);
      }
    }
    if (details.promotionThreat && reasons.length < 2) {
      reasons.push(`your passed pawn on ${to} is racing dangerously close to promotion!`);
    } else if (details.passedPawnPush && reasons.length < 2) {
      reasons.push(`pushing that passed pawn on ${to} forces them to watch it closely.`);
    }
    if (details.kingActivation && reasons.length < 2) {
      reasons.push('great endgame habit — your king is stepping up into the fight!');
    }
    if (details.rookToSeventh && reasons.length < 2) {
      reasons.push('your rook invaded their camp, putting pressure on their pawns and king.');
    } else if (details.rookToOpenFile && reasons.length < 2) {
      reasons.push(`your rook owns the open ${to[0]}-file where it can slide freely.`);
    }
    if (details.createdThreat && reasons.length < 2) {
      const ct = details.createdThreat;
      const alreadyInFork = details.wasFork && Array.isArray(details.forkTargets) &&
        details.forkTargets.some((t) => t.square === ct.square && t.piece === ct.piece);
      if (!alreadyInFork) {
        reasons.push(ct.undefended
          ? `that attacks their undefended ${pName(ct.piece)} on ${ct.square}!`
          : `that puts pressure on their ${pName(ct.piece)} on ${ct.square}.`);
      }
    }
    if (details.isDevelopment && reasons.length < 2) {
      reasons.push(pickFresh('develop', [
        `this brings your ${piece} into the action early.`,
        `another piece enters the game — your ${piece} looks active on ${to}.`,
        `nice teamwork, getting your ${piece} off the back rank.`
      ]));
    }
    if (to && CENTER_SQUARES.has(to) && reasons.length < 2) {
      reasons.push(pickFresh('center', [
        `your ${piece} claims the key centre square ${to}.`,
        `strong square — your ${piece} controls lots of space from ${to}.`
      ]));
    } else if (to && EXTENDED_CENTER.has(to) && phase !== 'endgame' && reasons.length < 2) {
      reasons.push(pickFresh('extcenter', [
        `your ${piece} on ${to} helps squeeze the middle of the board.`,
        `good control near the centre with your ${piece}.`
      ]));
    }
    if (details.wasCheck && !details.wasCheckmate && reasons.length < 2) {
      reasons.push(pickFresh('check', [
        'check! Their king has to answer right away.',
        'that forces their king to deal with the check.'
      ]));
    }
    if (reasons.length === 0) {
      const fallbackPool = phase === 'endgame'
        ? [
          'steady endgame play — keeping everything tight and safe.',
          'a calm, practical move for the endgame.',
          'nice patience — waiting for the right chance to break through.'
        ]
        : phase === 'opening'
          ? [
            'a safe, sensible move to start your plan.',
            'keeps everything protected while the position builds.',
            'solid opening choice — keep bringing your pieces together.'
          ]
          : [
            'keeps your position solid and your pieces working together.',
            'a smart, quiet move that leaves nothing hanging.',
            'everything stays protected — steady chess!'
          ];
      reasons.push(pickFresh(`good:fallback:${phase}`, fallbackPool));
    }
  }

  const text = `${opener} ${capitalize(reasons[0])}${reasons.length > 1 ? ' ' + capitalize(reasons[1]) : ''}`;

  return {
    tier,
    label: meta.label,
    title: `${side} played ${san}`,
    text
  };
}

/**
 * Describe a hint in friendly language.
 *
 * Keeps exact backward-compatibility with coach-test.mjs when `details` has
 * no specific tactical flags, and gives concrete reasons whenever analyzer
 * details are supplied.
 */
export function describeHint(hintCtx) {
  const { san, from, to, tier, details = {} } = hintCtx;
  const strong = tier === 'brilliant' || tier === 'best';
  let why = 'It keeps everything safe and makes your position a bit better.';

  if (details.wasCheckmate) {
    why = 'It is checkmate in one move!';
  } else if (details.wasFork) {
    why = `It forks ${formatTargets(details.forkTargets)} at the same time!`;
  } else if (details.wasPin && details.pinInfo) {
    const { front, back } = details.pinInfo;
    why = `It pins their ${pName(front.piece)} on ${front.square} against their ${pName(back.piece)} on ${back.square}.`;
  } else if (details.wasSkewer && details.skewerInfo) {
    const { front, back } = details.skewerInfo;
    why = `It skewers their ${pName(front.piece)} on ${front.square} to win the ${pName(back.piece)} behind it on ${back.square}.`;
  } else if (details.wasPromotion) {
    why = 'It promotes your pawn into a big piece!';
  } else if (details.wasCapture) {
    const cap = pName(details.capturedPiece);
    if (details.captureType === 'winning-trade') {
      why = `It trades up to win their ${cap}!`;
    } else if (details.captureType === 'equal-trade') {
      why = `It makes a clean trade for their ${cap}.`;
    } else {
      why = `It wins their ${cap} safely.`;
    }
  } else if (details.savedHanging) {
    const s = details.savedHanging;
    why = s.how === 'retreated'
      ? `It moves your ${pName(s.piece)} on ${s.square} out of danger.`
      : `It defends your ${pName(s.piece)} on ${s.square}.`;
  } else if (details.threatensMateInOne) {
    why = 'It sets up a checkmate threat on the very next move!';
  } else if (details.wasCheck) {
    why = 'It gives check, so their king must answer you.';
  } else if (details.wasCastle) {
    why = 'It puts your king somewhere safer and brings your rook into play.';
  } else if (details.rookToSeventh) {
    why = 'It sends your rook deep into their camp to attack pawns and cut off their king.';
  } else if (details.rookToOpenFile) {
    why = `It puts your rook on the open ${to[0]}-file where it controls lots of squares.`;
  } else if (details.passedPawnPush) {
    why = 'It pushes a passed pawn closer to promotion!';
  } else if (details.kingActivation) {
    why = 'It activates your king for the endgame, bringing it closer to the action.';
  } else if (details.createdThreat) {
    const ct = details.createdThreat;
    why = `It attacks their ${ct.undefended ? 'undefended ' : ''}${pName(ct.piece)} on ${ct.square}!`;
  } else if (details.isDevelopment) {
    why = `It brings out your ${pName(details.piece)} — then try not to move it again too soon.`;
  } else if (to && CENTER_SQUARES.has(to)) {
    why = 'It takes space in the centre, where your pieces can reach more squares.';
  }

  return [
    `Try ${san} — move from ${from} to ${to}.`,
    strong
      ? `This is a strong idea. ${why} Then look at what it attacks!`
      : why
  ].join(' ');
}

/** Opening principles shown at the start of a game. */
export function openingTip() {
  return pickFresh('openingTip', [
    'Remember the three rules of the opening: **get the centre**, **bring out your knights and bishops**, and **castle early**.',
    'Tip: start by putting a pawn in the middle (e4 or d4), then wake up your knights.',
    'Tip: before every move, ask “is my piece safe there?” That one question wins lots of games.',
    'Tip: try not to move the same piece twice in the opening. There are friends waiting to play!',
    'Tip: **knights before bishops** is a handy rule — knights love jumping to c3 and f3 (or c6 and f6).',
    'Tip: keep your queen tucked behind your army for the first few moves so she does not get chased.',
    'Tip: always scan **checks, captures, and threats** — both yours and your opponent’s!',
    'Tip: try to connect your rooks by developing your minor pieces and castling your king away.',
    'Tip: watch out for sneaky attacks on f7 (or f2) — only the king guards it at the start.',
    'Tip: if an opponent offers you a piece, pause and ask: “is it really free, or is it a trap?”'
  ]);
}

/** Positional assessment text for the eval meter. */
export function evalText(cp) {
  if (cp === null || cp === undefined || Number.isNaN(cp)) return 'Thinking…';
  const abs = Math.abs(cp);
  const who = cp > 0 ? 'White' : 'Black';
  if (abs < 25) return 'Even game';
  if (abs < 75) return `${who} is a tiny bit ahead`;
  if (abs < 200) return `${who} is a little better`;
  if (abs < 500) return `${who} is clearly better`;
  if (abs < 1500) return `${who} is winning`;
  return abs >= 1990 ? `${who} has mate soon` : `${who} is completely winning`;
}

/* ============================== helpers ================================== */

function capitalize(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

export function materialCount(chess) {
  const board = chess.board();
  const totals = { w: 0, b: 0 };
  for (const row of board) {
    for (const sq of row) {
      if (!sq) continue;
      totals[sq.color] += PIECE_VALUES[sq.type] || 0;
    }
  }
  return totals;
}

export function phaseOf(chess) {
  const m = materialCount(chess);
  const total = m.w + m.b;
  if (total > 40) return 'opening';
  if (total > 20) return 'middlegame';
  return 'endgame';
}
