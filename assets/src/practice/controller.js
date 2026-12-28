/** Pure Practice lifecycle decisions. The app remains responsible for UI,
 * chess mutations, sound, and scheduling the next puzzle. */
import { todayKey } from './progress.js';

export function resetPuzzleSession() {
  return { solved: false, misses: 0, hintStep: 0, attempted: false };
}

export function firstAttempt(progress) {
  return { ...progress, attempted: progress.attempted + 1 };
}

export function solvedProgress(progress, { usedHint, misses = 0, level, motif = null, today = todayKey() }) {
  const currentStreak = progress.currentStreak + 1;
  const clean = !usedHint && misses === 0;
  const recentResults = [...(progress.recentResults || []), { solved: true, clean }].slice(-8);
  const dailySolved = progress.dailyDate === today ? (progress.dailySolved || 0) + 1 : 1;
  const prevMastered = Array.isArray(progress.masteredMotifs) ? progress.masteredMotifs : [];
  const masteredMotifs = motif && !prevMastered.includes(motif)
    ? [...prevMastered, motif]
    : prevMastered;

  return {
    ...progress,
    solved: progress.solved + 1,
    solvedWithoutHint: progress.solvedWithoutHint + (usedHint ? 0 : 1),
    currentStreak,
    bestStreak: Math.max(progress.bestStreak, currentStreak),
    currentLevel: level,
    recentResults,
    dailyDate: today,
    dailySolved,
    masteredMotifs
  };
}

export function revealedProgress(progress, level) {
  const recentResults = [...(progress.recentResults || []), { solved: false, clean: false }].slice(-8);
  return { ...progress, currentStreak: 0, currentLevel: level, recentResults };
}

export function enqueueRetry(progress, puzzle) {
  const queue = Array.isArray(progress.retryQueue) ? [...progress.retryQueue] : [];
  if (!puzzle?.fen || queue.some((item) => item && item.fen === puzzle.fen)) {
    return { ...progress, retryQueue: queue.slice(-10) };
  }
  queue.push({
    fen: puzzle.fen,
    motif: puzzle.motif || null,
    baseId: puzzle.baseId || null,
    level: puzzle.level || 1,
    dueAfter: 4
  });
  return { ...progress, retryQueue: queue.slice(-10) };
}

export function popDueRetry(progress) {
  const queue = Array.isArray(progress.retryQueue) ? progress.retryQueue : [];
  if (queue.length === 0) {
    return { due: null, retryQueue: [] };
  }
  const decremented = queue.map((item) => ({ ...item, dueAfter: (item.dueAfter ?? 0) - 1 }));
  const dueIdx = decremented.findIndex((item) => item.dueAfter <= 0);
  if (dueIdx === -1) {
    return { due: null, retryQueue: decremented };
  }
  const due = decremented[dueIdx];
  const remaining = decremented.filter((_, i) => i !== dueIdx);
  return { due, retryQueue: remaining };
}
