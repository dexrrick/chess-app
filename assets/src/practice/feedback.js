const PRAISE = {
  'free-piece': [
    'You are spotting hanging pieces like a pro!',
    'Sharp eyes — nothing slips past you!',
    'Great scan of the board!',
    'Nice catch! Free material wins games.',
    'Awesome board vision — keep hunting those loose pieces!',
    'Boom! Always rewarding to punish an unguarded piece.'
  ],
  'mate-one': [
    'You are learning to spot checkmating moves!',
    'Game over — what a crisp finish!',
    'Checkmate vision on point!',
    'Awesome tactic — their king had nowhere to hide!',
    'Brilliant finish! That pattern will show up in real games too.',
    'Right on target — that is how you close out a game!'
  ]
};

const _lastPraiseIdx = { 'free-piece': -1, 'mate-one': -1 };

function pickPraise(drill) {
  const pool = PRAISE[drill] || PRAISE['free-piece'];
  if (pool.length <= 1) return pool[0] || '';
  const prev = _lastPraiseIdx[drill] ?? -1;
  let idx = Math.floor(Math.random() * pool.length);
  if (idx === prev) idx = (idx + 1) % pool.length;
  _lastPraiseIdx[drill] = idx;
  return pool[idx];
}

export function getPracticeHint(puzzle, step) {
  const hints = puzzle.hints?.length ? puzzle.hints : [puzzle.hint];
  const index = Math.min(step, hints.length - 1);
  let highlight = null;
  if (hints.length >= 4) {
    if (index === 2 && puzzle.target?.from) {
      highlight = { from: puzzle.target.from };
    } else if (index >= 3) {
      highlight = puzzle.target || null;
    }
  } else if (index >= 1) {
    highlight = puzzle.target || null;
  }
  return { index, text: hints[index], highlight };
}

export function getWrongMoveFeedback(puzzle, { givesCheck, captured, smallerPrize = false, recapturer = null, escapeReply = null } = {}) {
  if (puzzle.drill === 'mate-one') {
    if (givesCheck && escapeReply) {
      return `That gives check, but they can answer with ${escapeReply}! Look for a check they cannot escape.`;
    }
    return givesCheck
      ? 'That gives check, but the king still has an escape square.'
      : 'That move is safe, but it is not checkmate. Start by looking at your checks.';
  }
  if (smallerPrize) {
    return 'Nice eye — that piece was free, but there is an even bigger unguarded piece on the board!';
  }
  if (captured && recapturer?.piece && recapturer?.square) {
    return `That capture lets their ${recapturer.piece} on ${recapturer.square} take right back. Look for a truly unguarded piece.`;
  }
  return captured
    ? 'That capture can be legally recaptured. Look for a clean capture.'
    : 'Look for an attacked enemy piece with no legal recapture.';
}

export function getSolvedFeedback(puzzle, captured) {
  const praise = pickPraise(puzzle.drill);
  if (puzzle.drill === 'mate-one') {
    const text = puzzle.explanation
      ? `Brilliant! ${puzzle.explanation} ${praise}`
      : `Brilliant! ${puzzle.targetSan} traps the king. ${praise}`;
    return { title: 'Checkmate!', text };
  }
  const text = puzzle.explanation
    ? `You took the ${captured}! ${puzzle.explanation} ${praise}`
    : `You took the ${captured} — it really was all alone. ${praise}`;
  return { title: 'Solved!', text };
}

export function getRevealFeedback(puzzle) {
  if (puzzle.explanation) {
    return puzzle.explanation;
  }
  return `${puzzle.hint} ${puzzle.drill === 'mate-one' ? 'That is checkmate!' : 'Remember this pattern — always scan for lonely pieces.'}`;
}
