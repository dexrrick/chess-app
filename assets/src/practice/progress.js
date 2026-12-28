export const PRACTICE_STORAGE_KEY = 'chessclub.practice.v1';

export function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

export function emptyPracticeDrill() {
  return {
    attempted: 0,
    solved: 0,
    solvedWithoutHint: 0,
    currentStreak: 0,
    bestStreak: 0,
    currentLevel: 1,
    recentResults: [],
    recentBaseIds: [],
    dailyDate: todayKey(),
    dailySolved: 0,
    masteredMotifs: [],
    retryQueue: []
  };
}

export function emptyPracticeProgress() {
  return { drills: { 'free-piece': emptyPracticeDrill(), 'mate-one': emptyPracticeDrill() } };
}

export function loadPracticeProgress(drillIds) {
  try {
    const stored = JSON.parse(localStorage.getItem(PRACTICE_STORAGE_KEY));
    if (!stored || typeof stored !== 'object' || !stored.drills) return emptyPracticeProgress();
    const today = todayKey();
    for (const id of drillIds) {
      const merged = { ...emptyPracticeDrill(), ...(stored.drills[id] || {}) };
      if (!Array.isArray(merged.recentResults)) {
        merged.recentResults = [];
      } else {
        merged.recentResults = merged.recentResults.slice(-8);
      }
      if (!Array.isArray(merged.recentBaseIds)) {
        merged.recentBaseIds = [];
      } else {
        merged.recentBaseIds = merged.recentBaseIds.slice(-24);
      }
      if (merged.dailyDate !== today) {
        merged.dailyDate = today;
        merged.dailySolved = 0;
      } else if (typeof merged.dailySolved !== 'number' || merged.dailySolved < 0) {
        merged.dailySolved = 0;
      }
      if (!Array.isArray(merged.masteredMotifs)) {
        merged.masteredMotifs = [];
      }
      if (!Array.isArray(merged.retryQueue)) {
        merged.retryQueue = [];
      } else {
        merged.retryQueue = merged.retryQueue.slice(-10);
      }
      stored.drills[id] = merged;
    }
    return stored;
  } catch { return emptyPracticeProgress(); }
}

export function savePracticeProgress(progress) {
  try { localStorage.setItem(PRACTICE_STORAGE_KEY, JSON.stringify(progress)); } catch { /* optional browser storage */ }
}
