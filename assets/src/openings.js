/**
 * openings.js — offline classic opening recognition with kid-friendly goals.
 *
 * Pure ES module with no DOM dependency. Matches the deepest known SAN prefix
 * from `chess.history()` and returns `{ name, tip, depth }` or `null`.
 */

export const OPENINGS = [
  // ---- 1. e4 e5 ----
  { moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Bc5'], name: 'Giuoco Piano', tip: 'Classic Italian! Castle early, control the centre with c3 and d4, and keep your eyes on f7.' },
  { moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'Ng5'], name: 'Fried Liver Attack', tip: 'Sharp attack on f7! Double-check tactics carefully — both sides must stay alert.' },
  { moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6'], name: 'Two Knights Defense', tip: 'Active and tactical! Black attacks e4 while White eyes the weak f7 square.' },
  { moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'], name: 'Italian Game', tip: 'Aim your bishop at f7, castle early, and fight for the centre squares!' },
  { moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'], name: 'Ruy Lopez', tip: 'One of the oldest openings! Pressure the knight on c6, castle safely, and build a strong centre.' },
  { moves: ['e4', 'e5', 'Nf3', 'Nc6', 'd4'], name: 'Scotch Game', tip: 'Open the centre right away! Bring out your bishops quickly after the pawn trade.' },
  { moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Nc3', 'Nf6'], name: 'Four Knights Game', tip: 'Super solid teamwork — all four knights are out! Next step: bishops and castling.' },
  { moves: ['e4', 'e5', 'Nf3', 'Nf6'], name: "Petrov's Defense", tip: 'Solid mirror defense! Black counterattacks e4 right away — watch for tricky traps.' },
  { moves: ['e4', 'e5', 'Nf3', 'd6'], name: 'Philidor Defense', tip: 'A sturdy pawn shield for e5. Watch out for crowding your dark-squared bishop.' },
  { moves: ['e4', 'e5', 'Nc3'], name: 'Vienna Game', tip: 'Develops the knight first to protect e4 and keep the f-pawn flexible.' },
  { moves: ['e4', 'e5', 'f4'], name: "King's Gambit", tip: 'A bold pawn sacrifice to open the f-file and grab the centre fast!' },
  { moves: ['e4', 'e5', 'Bc4'], name: "Bishop's Opening", tip: 'Targets f7 immediately while leaving White’s f-pawn and knights flexible.' },
  { moves: ['e4', 'e5', 'Qh5'], name: "Scholar's Mate Setup", tip: 'White brings the queen out early to threaten f7 and e5 — Black can defend safely with Nc6 and g6!' },

  // ---- 1. e4 (semi-open) ----
  { moves: ['e4', 'c5', 'Nf3', 'd6', 'd4'], name: 'Open Sicilian', tip: 'Fighting for the centre right away! Active piece play and opposite-side attacks often follow.' },
  { moves: ['e4', 'c5', 'c3'], name: 'Alapin Sicilian', tip: 'Prepares a strong d4 pawn centre to challenge Black’s c5 pawn.' },
  { moves: ['e4', 'c5'], name: 'Sicilian Defense', tip: 'A fierce counterattacking opening! Fight for the d4 square and bring out your knights.' },
  { moves: ['e4', 'e6', 'd4', 'd5', 'e5'], name: 'French Advance', tip: 'Closed pawn chain! White attacks on the kingside while Black hits d4 with c5.' },
  { moves: ['e4', 'e6'], name: 'French Defense', tip: 'Prepares ...d5 to challenge White’s centre with a rock-solid pawn chain.' },
  { moves: ['e4', 'c6'], name: 'Caro-Kann Defense', tip: 'Solid and reliable! Prepares ...d5 while keeping the light-squared bishop free.' },
  { moves: ['e4', 'd5'], name: 'Scandinavian Defense', tip: 'Immediate challenge in the centre! After exd5, bring pieces out quickly.' },
  { moves: ['e4', 'd6', 'd4', 'Nf6'], name: 'Pirc Defense', tip: 'Black invites White to take the centre first, planning to counterattack it with pieces.' },
  { moves: ['e4', 'Nf6'], name: "Alekhine's Defense", tip: 'Provokes White’s pawns forward hoping they become targets later.' },
  { moves: ['e4', 'g6'], name: 'Modern Defense', tip: 'Prepares a fianchetto bishop on g7 to slice across the long dark diagonal!' },

  // ---- 1. d4 ----
  { moves: ['d4', 'd5', 'c4', 'e6'], name: "Queen's Gambit Declined", tip: 'Black holds the centre firmly with the e6 pawn. Both sides focus on smooth development.' },
  { moves: ['d4', 'd5', 'c4', 'dxc4'], name: "Queen's Gambit Accepted", tip: 'Black grabs the pawn on c4 and should develop quickly rather than trying to cling to it.' },
  { moves: ['d4', 'd5', 'c4', 'c6'], name: 'Slav Defense', tip: 'Supports d5 with the c-pawn so the light-squared bishop can still step out!' },
  { moves: ['d4', 'd5', 'c4'], name: "Queen's Gambit", tip: 'Offers a side pawn to win control of the middle! Watch whether Black takes or defends d5.' },
  { moves: ['d4', 'd5', 'Nf3', 'Nf6', 'Bf4'], name: 'London System', tip: 'Build the sturdy pyramid (d4-e3-c3), tuck the bishop outside, and castle early.' },
  { moves: ['d4', 'd5', 'Bf4'], name: 'London System', tip: 'Calm and reliable! Get your dark-squared bishop out before playing e3.' },
  { moves: ['d4', 'Nf6', 'Bf4'], name: 'London System', tip: 'Solid setup — bring out your bishop, knights, and build a strong pawn pyramid.' },
  { moves: ['d4', 'd5', 'Nf3', 'Nf6', 'e3'], name: 'Colle System', tip: 'A quiet, sturdy setup aiming to strike in the centre with e4 later.' },
  { moves: ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'd5'], name: 'Grünfeld Defense', tip: 'Black strikes at White’s centre immediately with the g7 bishop backing it up.' },
  { moves: ['d4', 'Nf6', 'c4', 'g6'], name: "King's Indian Defense", tip: 'Black castles fast with a fianchetto bishop, gearing up for a dramatic kingside attack!' },
  { moves: ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4'], name: 'Nimzo-Indian Defense', tip: 'Pins the c3 knight to fight for the crucial e4 square!' },
  { moves: ['d4', 'Nf6', 'c4', 'e6', 'Nf3', 'b6'], name: "Queen's Indian Defense", tip: 'Black fianchettoes the queen’s bishop to control the long light diagonal and e4.' },
  { moves: ['d4', 'Nf6', 'c4', 'c5'], name: 'Benoni Defense', tip: 'Dynamic and fighting — Black immediately challenges White’s d4 pawn.' },
  { moves: ['d4', 'f5'], name: 'Dutch Defense', tip: 'Black fights hard for the e4 square right away — watch king safety on the diagonal.' },

  // ---- Flank openings ----
  { moves: ['c4', 'e5'], name: 'English Opening', tip: 'Controls d5 from the side! Knights and a fianchetto bishop on g2 pair nicely here.' },
  { moves: ['c4', 'c5'], name: 'Symmetrical English', tip: 'A balanced positional battle for the centre squares.' },
  { moves: ['c4', 'Nf6'], name: 'English Opening', tip: 'Flexible flank start — White can keep options open between d4 and g3.' },
  { moves: ['Nf3', 'd5', 'c4'], name: 'Réti Opening', tip: 'Develops the knight first and attacks Black’s d5 pawn from the side!' },
  { moves: ['Nf3', 'd5'], name: 'Réti Opening', tip: 'Flexible and smart — bring out your pieces before deciding where the pawns go.' },
  { moves: ['f4', 'd5'], name: "Bird's Opening", tip: 'Fights for the e5 square from move one — remember to watch your king’s diagonal.' }
];

/**
 * Find the deepest matching opening for a SAN move history array.
 * @param {string[]} sans  e.g. `chess.history()`
 * @returns {{ name: string, tip: string, depth: number } | null}
 */
export function matchOpening(sans) {
  if (!Array.isArray(sans) || sans.length === 0) return null;
  let best = null;
  for (const entry of OPENINGS) {
    const len = entry.moves.length;
    if (len > sans.length) continue;
    if (best && len <= best.depth) continue;
    let matches = true;
    for (let i = 0; i < len; i++) {
      if (sans[i] !== entry.moves[i]) {
        matches = false;
        break;
      }
    }
    if (matches) {
      best = { name: entry.name, tip: entry.tip, depth: len };
    }
  }
  return best;
}
