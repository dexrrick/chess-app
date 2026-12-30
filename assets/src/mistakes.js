/**
 * mistakes.js — persists the player's recent real-game mistakes for review.
 *
 * Pure ES module with no DOM dependency; gracefully degrades if localStorage
 * is unavailable (e.g. Node unit tests or restricted browsing modes).
 */

export const MISTAKES_STORAGE_KEY = 'chessclub.mistakes.v1';
const MAX_MISTAKES = 10;

function normalizeEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  if (typeof entry.fenBefore !== 'string' || !entry.fenBefore.trim()) return null;
  const bm = entry.betterMove;
  if (!bm || typeof bm.from !== 'string' || typeof bm.to !== 'string') return null;
  return {
    id: entry.id || `mistake-${entry.fenBefore.split(' ')[0]}`,
    fenBefore: entry.fenBefore,
    color: entry.color === 'b' ? 'b' : 'w',
    playedSan: typeof entry.playedSan === 'string' ? entry.playedSan : '',
    betterMove: {
      from: bm.from,
      to: bm.to,
      san: typeof bm.san === 'string' ? bm.san : `${bm.from}-${bm.to}`
    },
    loss: typeof entry.loss === 'number' ? entry.loss : 0,
    moveNumber: typeof entry.moveNumber === 'number' ? entry.moveNumber : 1,
    text: typeof entry.text === 'string' ? entry.text : '',
    savedAt: typeof entry.savedAt === 'number' ? entry.savedAt : Date.now()
  };
}

export function loadMistakes() {
  try {
    const raw = JSON.parse(localStorage.getItem(MISTAKES_STORAGE_KEY));
    if (!Array.isArray(raw)) return [];
    return raw.map(normalizeEntry).filter(Boolean).slice(0, MAX_MISTAKES);
  } catch {
    return [];
  }
}

export function saveMistakes(list) {
  const safe = Array.isArray(list)
    ? list.map(normalizeEntry).filter(Boolean).slice(0, MAX_MISTAKES)
    : [];
  try {
    localStorage.setItem(MISTAKES_STORAGE_KEY, JSON.stringify(safe));
  } catch { /* optional browser storage */ }
  return safe;
}

export function recordMistake(list, entry) {
  const normalized = normalizeEntry(entry);
  const current = Array.isArray(list) ? list : [];
  if (!normalized) return current.slice(0, MAX_MISTAKES);
  const deduped = current.filter((item) => item && item.fenBefore !== normalized.fenBefore);
  return [normalized, ...deduped].slice(0, MAX_MISTAKES);
}

export function removeMistake(list, fenBefore) {
  const current = Array.isArray(list) ? list : [];
  return current.filter((item) => item && item.fenBefore !== fenBefore);
}

export function clearMistakes() {
  saveMistakes([]);
  return [];
}
