/**
 * Samples Sea Raider outcomes from the same weighted books published to Stake Engine.
 * Keeps local/demo play aligned with maths/publish_files while preserving premium
 * symbol variety, exact paytable parity, and zero back-to-back screen repetition.
 */
import bookTables from './book-tables.json';
import {
  MODE_CONFIGS,
  PAYLINES,
  SYMBOL_METAS,
  PlayMode,
  SpinResult,
  SymbolId,
  BonusType,
  BonusSpinFrame,
  WildSurgeResult,
  evaluateGrid,
} from './slot-engine';

interface BookEvent {
  type: string;
  mode: string;
  result: string;
  board: SymbolId[][];
  scatterCount: number;
  bonusTriggered: boolean;
  bonusType: BonusType | null;
  bonusSpinsAwarded: number;
  wildMultiplier: number;
  mysteryOutcomeText: string | null;
  payoutX: number;
  bonusSpinFrames?: BonusSpinFrame[];
  wildSurge?: WildSurgeResult;
}

interface BookEntry {
  id: number;
  weight: number;
  payoutMultiplier: number;
  event: BookEvent;
}

interface ModeTable {
  cost: number;
  maxWin: number;
  entries: BookEntry[];
}

const TABLES = bookTables as {
  targetRtp: number;
  modes: Record<string, ModeTable>;
};

const PREMIUM_SYMBOLS: readonly SymbolId[] = ['H1', 'H2', 'H3', 'H4'];
const LOW_SYMBOLS: readonly SymbolId[] = ['L1', 'L2', 'L3', 'L4', 'L5'];
const REGULAR_SYMBOLS: readonly SymbolId[] = [...PREMIUM_SYMBOLS, ...LOW_SYMBOLS];
// Pirate-rich weights (~53% H1–H4 premiums, ~47% L1–L5 royals)
const RICH_WEIGHTS: readonly number[] = [12, 13, 14, 14, 10, 10, 9, 9, 9];
const PREMIUM_SET = new Set<SymbolId>(PREMIUM_SYMBOLS);

const RECENT_BOOK_HISTORY_LIMIT = 24;
const RECENT_BOARD_HISTORY_LIMIT = 24;
const RECENT_LINE_HISTORY_LIMIT = 8;

const recentBookIdsByMode = new Map<PlayMode, number[]>();
const recentBonusIdsByMode = new Map<PlayMode, number[]>();
const recentBoardSigsByMode = new Map<PlayMode, string[]>();
const recentWinLinesByMode = new Map<PlayMode, number[]>();

function pushRecent<T>(map: Map<PlayMode, T[]>, mode: PlayMode, value: T, limit: number): void {
  let list = map.get(mode);
  if (!list) {
    list = [];
    map.set(mode, list);
  }
  list.push(value);
  if (list.length > limit) {
    list.shift();
  }
}

function getRecent<T>(map: Map<PlayMode, T[]>, mode: PlayMode): T[] {
  return map.get(mode) ?? [];
}

function boardSignature(board: SymbolId[][]): string {
  return board.map((col) => col.join(',')).join('|');
}

function boardHasWild(board: SymbolId[][]): boolean {
  return board.some((reel) => reel.includes('WILD'));
}

function shuffleInPlace<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function pickRichSymbol(exclude?: Set<SymbolId>): SymbolId {
  let total = 0;
  for (let i = 0; i < REGULAR_SYMBOLS.length; i += 1) {
    if (exclude && exclude.has(REGULAR_SYMBOLS[i])) continue;
    total += RICH_WEIGHTS[i];
  }
  if (total <= 0) {
    return REGULAR_SYMBOLS[Math.floor(Math.random() * REGULAR_SYMBOLS.length)];
  }
  let cursor = Math.random() * total;
  for (let i = 0; i < REGULAR_SYMBOLS.length; i += 1) {
    if (exclude && exclude.has(REGULAR_SYMBOLS[i])) continue;
    cursor -= RICH_WEIGHTS[i];
    if (cursor <= 0) return REGULAR_SYMBOLS[i];
  }
  return REGULAR_SYMBOLS[0];
}

function pickWeighted(entries: BookEntry[]): BookEntry {
  let total = 0;
  for (const entry of entries) total += entry.weight;
  let cursor = Math.random() * total;
  for (const entry of entries) {
    cursor -= entry.weight;
    if (cursor <= 0) return entry;
  }
  return entries[entries.length - 1];
}

/**
 * Draw from published weights with an anti-repeat buffer (last 24 book IDs per mode,
 * plus a dedicated last-24 bonus ID buffer). Swaps strictly among exact-payout siblings
 * sharing (payoutMultiplier, bonusTriggered, scatterCount, wildMultiplier) so theoretical
 * RTP, hit rate, and scatter tier probabilities remain 100% mathematically identical.
 */
function pickWeightedNonRepeating(mode: PlayMode, entries: BookEntry[]): BookEntry {
  const chosen = pickWeighted(entries);
  const isBonus = Boolean(chosen.event.bonusTriggered);
  const recentIds = isBonus
    ? getRecent(recentBonusIdsByMode, mode)
    : getRecent(recentBookIdsByMode, mode);

  let selected = chosen;
  if (recentIds.includes(chosen.id)) {
    const siblings = entries.filter(
      (candidate) =>
        candidate.weight > 0 &&
        candidate.payoutMultiplier === chosen.payoutMultiplier &&
        Boolean(candidate.event.bonusTriggered) === isBonus &&
        (candidate.event.scatterCount || 0) === (chosen.event.scatterCount || 0) &&
        (candidate.event.wildMultiplier || 1) === (chosen.event.wildMultiplier || 1)
    );
    if (siblings.length > 1) {
      const freshSiblings = siblings.filter((candidate) => !recentIds.includes(candidate.id));
      if (freshSiblings.length > 0) {
        selected = pickWeighted(freshSiblings);
      } else {
        // All siblings appeared in the last 24 draws: choose the least recently used one
        let oldestIdx = Infinity;
        let bestSibling = chosen;
        for (const candidate of siblings) {
          const idx = recentIds.lastIndexOf(candidate.id);
          if (idx < oldestIdx) {
            oldestIdx = idx;
            bestSibling = candidate;
          }
        }
        selected = bestSibling;
      }
    }
  }

  pushRecent(recentBookIdsByMode, mode, selected.id, RECENT_BOOK_HISTORY_LIMIT);
  if (isBonus) {
    pushRecent(recentBonusIdsByMode, mode, selected.id, RECENT_BOOK_HISTORY_LIMIT);
  }
  return selected;
}

/**
 * Fill unlocked cells around locked winning cells using disjoint symbol pools on
 * Reels 0–2 and rich pirate filler on Reels 3–4, preventing accidental extra paylines.
 */
function fillDisjointSafeBoard(
  locked: Map<string, SymbolId>,
  lineSyms: Set<SymbolId>,
  breakCells: Map<string, Set<SymbolId>>,
  extraWilds: number,
  teaseScatters: number
): SymbolId[][] {
  const board: SymbolId[][] = Array.from({ length: 5 }, () => ['', '', ''] as unknown as SymbolId[]);
  for (const [key, sym] of locked.entries()) {
    const [c, r] = key.split(',').map(Number);
    board[c][r] = sym;
  }

  const avail = shuffleInPlace(REGULAR_SYMBOLS.filter((s) => !lineSyms.has(s)));
  const g0 = avail.slice(0, 2);
  const g1 = avail.slice(2, 4);
  const g2 = avail.slice(4);
  const pools: SymbolId[][] = [
    g0.length ? g0 : REGULAR_SYMBOLS.slice(0, 2),
    g1.length ? g1 : REGULAR_SYMBOLS.slice(2, 4),
    g2.length ? g2 : REGULAR_SYMBOLS.slice(4, 6),
  ];

  for (let c = 0; c < 3; c += 1) {
    const pool = pools[c];
    for (let r = 0; r < 3; r += 1) {
      if (board[c][r]) continue;
      const forb = breakCells.get(`${c},${r}`);
      const choices = forb ? pool.filter((s) => !forb.has(s)) : pool;
      if (choices.length > 0) {
        board[c][r] = choices[Math.floor(Math.random() * choices.length)];
      } else {
        const exclude = new Set<SymbolId>(lineSyms);
        if (forb) forb.forEach((s) => exclude.add(s));
        board[c][r] = pickRichSymbol(exclude);
      }
    }
  }

  for (let c = 3; c < 5; c += 1) {
    for (let r = 0; r < 3; r += 1) {
      if (board[c][r]) continue;
      const forb = breakCells.get(`${c},${r}`);
      const exclude = new Set<SymbolId>(['WILD']);
      if (forb) forb.forEach((s) => exclude.add(s));
      board[c][r] = pickRichSymbol(exclude);
    }
  }

  if (extraWilds > 0) {
    const slots: [number, number][] = [];
    for (const c of [4, 3]) {
      for (let r = 0; r < 3; r += 1) {
        const key = `${c},${r}`;
        if (!locked.has(key) && !breakCells.has(key)) {
          slots.push([c, r]);
        }
      }
    }
    shuffleInPlace(slots);
    for (let i = 0; i < Math.min(extraWilds, slots.length); i += 1) {
      const [c, r] = slots[i];
      board[c][r] = 'WILD';
    }
  }

  if (teaseScatters > 0) {
    const reels = shuffleInPlace([1, 2, 3]);
    let placed = 0;
    for (const c of reels) {
      if (placed >= teaseScatters) break;
      const freeRows = [0, 1, 2].filter(
        (r) => !locked.has(`${c},${r}`) && board[c][r] !== 'WILD'
      );
      if (freeRows.length > 0) {
        board[c][freeRows[Math.floor(Math.random() * freeRows.length)]] = 'SCATTER';
        placed += 1;
      }
    }
  }

  return board;
}

/**
 * Convert a published book row into a SpinResult the UI already understands.
 * Published math-book payoutMultiplier is hundredths of the base bet
 * (100 = 1x). This is the serialized file format, not the RGS API format.
 */
export function bookEntryToSpinResult(
  entry: BookEntry,
  mode: PlayMode,
  baseBet: number
): SpinResult {
  const event = entry.event;
  const board = event.board.map((col) => [...col]) as SymbolId[][];
  const totalWin = (entry.payoutMultiplier / 100) * baseBet;
  // Engine's payoutMultiplier is expressed against the base bet. Mode cost is
  // applied to the line stake, so source it from the published mode table.
  const wager = baseBet * getPublishedModeCost(mode);
  const effectiveLineMultiplier = event.wildMultiplier || 1;
  const evalRes = evaluateGrid(board, wager, effectiveLineMultiplier);
  // Show the actual paytable connections on ordinary spins. Feature rounds
  // book their full return at the RGS round level, so their scatter board is
  // not presented as a set of line wins.
  // The published round payout is authoritative. Ordinary outcomes are built
  // so their payline total matches it; never rescale individual line awards to
  // hide a mismatch, since that invents payouts that are not in the paytable.
  const lineHits = event.bonusTriggered || totalWin <= 0 || evalRes.totalLineWin <= 0
    ? []
    : evalRes.lineHits;
  const maxCap =
    (event.bonusType === 'ethereal' ? 50_000 : 25_000) * baseBet;

  return {
    grid: board,
    totalLineWin: lineHits.reduce((sum, hit) => sum + hit.winAmount, 0),
    lineHits,
    scatterCount: event.scatterCount || evalRes.scatterCount,
    scatterPositions: evalRes.scatterPositions,
    wildMultiplier: effectiveLineMultiplier,
    bonusTriggered: Boolean(event.bonusTriggered),
    bonusType: (event.bonusType as BonusType | null) || null,
    bonusSpinsAwarded: event.bonusSpinsAwarded || 0,
    totalWin: Math.min(totalWin, maxCap),
    payoutMultiplier: Math.min(totalWin, maxCap) / wager,
    isMaxWin: totalWin >= maxCap * 0.999,
    mysteryOutcomeText: event.mysteryOutcomeText || undefined,
    bonusSpinFrames: event.bonusSpinFrames,
    wildSurge: event.wildSurge,
  };
}

/**
 * Randomize visible reel stops without changing the booked line payout, premium tier,
 * feature_spin Wild guarantee, or scatter trigger. Eliminates repeatable screens while
 * strictly verifying evaluateGrid payout parity.
 */
function randomizePresentationBoard(result: SpinResult, mode: PlayMode, baseBet: number): SpinResult {
  const wager = baseBet * getPublishedModeCost(mode);
  const tol = Math.max(1e-6, baseBet * 1e-6);
  const needWild = mode === 'feature_spin';
  const recentBoards = getRecent(recentBoardSigsByMode, mode);
  const recentLines = getRecent(recentWinLinesByMode, mode);

  // 1. Bonus trigger reveal board: pirate-rich filler + exact scatterCount (+ WILD on feature_spin)
  if (result.bonusTriggered) {
    const targetScatters = Math.max(0, Math.min(6, result.scatterCount));
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const board: SymbolId[][] = Array.from({ length: 5 }, () => [
        pickRichSymbol(),
        pickRichSymbol(),
        pickRichSymbol(),
      ]);
      const cells = shuffleInPlace(Array.from({ length: 15 }, (_, index) => index));
      const usedReels = new Set<number>();
      if (targetScatters > 0) {
        for (const cell of cells) {
          const reel = Math.floor(cell / 3);
          if (usedReels.has(reel)) continue;
          board[reel][cell % 3] = 'SCATTER';
          usedReels.add(reel);
          if (usedReels.size === Math.min(targetScatters, 5)) break;
        }
      }
      if (targetScatters === 6) {
        const extraCell = cells.find((cell) => board[Math.floor(cell / 3)][cell % 3] !== 'SCATTER');
        if (extraCell !== undefined) board[Math.floor(extraCell / 3)][extraCell % 3] = 'SCATTER';
      }
      if (needWild && !boardHasWild(board)) {
        const cell = cells.find((candidate) => board[Math.floor(candidate / 3)][candidate % 3] !== 'SCATTER');
        if (cell !== undefined) board[Math.floor(cell / 3)][cell % 3] = 'WILD';
      }
      const sig = boardSignature(board);
      if (attempt < 30 && recentBoards.includes(sig)) continue;
      const evaluated = evaluateGrid(board, wager, result.wildMultiplier);
      pushRecent(recentBoardSigsByMode, mode, sig, RECENT_BOARD_HISTORY_LIMIT);
      return {
        ...result,
        grid: board,
        scatterCount: targetScatters,
        scatterPositions: evaluated.scatterPositions,
      };
    }
    return result;
  }

  const targetWin = result.totalLineWin;
  const wantsScatterNearMiss =
    mode === 'bonus_chance' || mode === 'unknown_extreme';

  // 2. Non-bonus dead (0x) spin: rich pirate dead board with near-miss scatters / feature_spin WILD
  if (targetWin <= 0) {
    for (let attempt = 0; attempt < 80; attempt += 1) {
      const pCount = Math.random() < 0.55 ? 2 : 1;
      const col0Prem = shuffleInPlace([...PREMIUM_SYMBOLS]).slice(0, pCount);
      const col0Low = shuffleInPlace([...LOW_SYMBOLS]).slice(0, 3 - pCount);
      const col0 = shuffleInPlace([...col0Prem, ...col0Low]);
      const set0 = new Set<SymbolId>(col0);

      let col1: SymbolId[];
      if (needWild) {
        col1 = shuffleInPlace(REGULAR_SYMBOLS.filter((s) => !set0.has(s))).slice(0, 3);
      } else {
        const overlap = Math.random() < 0.5 ? 1 : 0;
        const shared = shuffleInPlace([...col0]).slice(0, overlap);
        const rem1 = shuffleInPlace(REGULAR_SYMBOLS.filter((s) => !set0.has(s))).slice(0, 3 - overlap);
        col1 = shuffleInPlace([...shared, ...rem1]);
      }
      const set1 = new Set<SymbolId>(col1);
      const forb2 = needWild ? new Set<SymbolId>([...set0, ...set1]) : set0;
      const avail2 = shuffleInPlace(REGULAR_SYMBOLS.filter((s) => !forb2.has(s)));
      const col2 = avail2.length >= 3
        ? avail2.slice(0, 3)
        : shuffleInPlace(REGULAR_SYMBOLS.filter((s) => !set0.has(s))).slice(0, 3);
      const col3: SymbolId[] = [pickRichSymbol(), pickRichSymbol(), pickRichSymbol()];
      const col4: SymbolId[] = [pickRichSymbol(), pickRichSymbol(), pickRichSymbol()];
      const board: SymbolId[][] = [col0, col1, col2, col3, col4];

      if (needWild) {
        const wildCol = Math.random() < 0.6 ? 4 : Math.random() < 0.5 ? 3 : 2;
        board[wildCol][Math.floor(Math.random() * 3)] = 'WILD';
      }

      const teaseChance = wantsScatterNearMiss ? 1.0 : mode === 'super_bonus' || mode === 'pirates_chance' ? 0.35 : 0.18;
      if (Math.random() < teaseChance) {
        const targetScatters = wantsScatterNearMiss
          ? (Math.random() < 0.68 ? 2 : 1)
          : (Math.random() < 0.4 ? 2 : 1);
        const teaseReels = shuffleInPlace([1, 2, 3]);
        let placed = 0;
        for (const c of teaseReels) {
          if (placed >= targetScatters) break;
          const freeRows = [0, 1, 2].filter((r) => board[c][r] !== 'WILD');
          if (freeRows.length > 0) {
            board[c][freeRows[Math.floor(Math.random() * freeRows.length)]] = 'SCATTER';
            placed += 1;
          }
        }
      }

      const evaluated = evaluateGrid(board, wager, result.wildMultiplier);
      if (evaluated.totalLineWin > tol || evaluated.scatterCount >= 3) continue;
      if (needWild && !boardHasWild(board)) continue;
      const sig = boardSignature(board);
      if (attempt < 60 && recentBoards.includes(sig)) continue;
      pushRecent(recentBoardSigsByMode, mode, sig, RECENT_BOARD_HISTORY_LIMIT);
      return {
        ...result,
        grid: board,
        lineHits: evaluated.lineHits,
        totalLineWin: evaluated.totalLineWin,
        scatterCount: evaluated.scatterCount,
        scatterPositions: evaluated.scatterPositions,
      };
    }
    return result;
  }

  // 3. Non-bonus WINNING spin: preserve exact payout & premium character while diversifying paylines & filler!
  const hits = result.lineHits;

  // 3a. Single-line win: re-project onto a fresh payline across all 20 paylines,
  // rotate equal-payout premiums (H1/H2/H3/H4) + optional WILD substitution, and randomize all filler!
  if (hits.length === 1) {
    const baseHit = hits[0];
    const baseSym = baseHit.symbol;
    const count = baseHit.count;
    const basePay = SYMBOL_METAS[baseSym]?.payouts[count] ?? 0;

    // Equal-payout symbol pool keeping premium wins strictly premium and royal wins royal
    let symPool: SymbolId[] = [baseSym];
    if (PREMIUM_SET.has(baseSym)) {
      const equalPrems = PREMIUM_SYMBOLS.filter((s) => SYMBOL_METAS[s].payouts[count] === basePay);
      if (equalPrems.length > 0) symPool = equalPrems;
    } else if (baseSym !== 'WILD') {
      const equalLows = LOW_SYMBOLS.filter((s) => SYMBOL_METAS[s].payouts[count] === basePay);
      if (equalLows.length > 0) symPool = equalLows;
    }

    const freshLines = shuffleInPlace(
      Array.from({ length: PAYLINES.length }, (_, idx) => idx).filter((idx) => !recentLines.includes(idx))
    );
    const staleLines = shuffleInPlace(
      Array.from({ length: PAYLINES.length }, (_, idx) => idx).filter((idx) => recentLines.includes(idx))
    );
    const orderedLines = [...freshLines, ...staleLines];

    for (let attempt = 0; attempt < 60; attempt += 1) {
      const lineIdx = orderedLines[attempt % orderedLines.length];
      const line = PAYLINES[lineIdx];
      const sym = symPool[Math.floor(Math.random() * symPool.length)];
      const locked = new Map<string, SymbolId>();
      const breakCells = new Map<string, Set<SymbolId>>();

      let placedWilds = 0;
      if (sym === 'WILD') {
        for (let step = 0; step < count; step += 1) {
          const [c, r] = line[step];
          locked.set(`${c},${r}`, 'WILD');
          placedWilds += 1;
        }
      } else {
        const wantWildSub = needWild || Math.random() < (PREMIUM_SET.has(sym) ? 0.38 : 0.18);
        const wildStep = wantWildSub ? Math.floor(Math.random() * count) : -1;
        for (let step = 0; step < count; step += 1) {
          const [c, r] = line[step];
          if (step === wildStep) {
            locked.set(`${c},${r}`, 'WILD');
            placedWilds += 1;
          } else {
            locked.set(`${c},${r}`, sym);
          }
        }
      }
      if (count < 5) {
        const [bc, br] = line[count];
        breakCells.set(`${bc},${br}`, new Set<SymbolId>([sym, 'WILD']));
      }

      const extraWilds = needWild && placedWilds === 0 ? 1 : 0;
      const board = fillDisjointSafeBoard(locked, new Set<SymbolId>([sym]), breakCells, extraWilds, 0);
      const evaluated = evaluateGrid(board, wager, result.wildMultiplier);
      if (
        evaluated.scatterCount >= 3 ||
        Math.abs(evaluated.totalLineWin - targetWin) > tol ||
        (needWild && !boardHasWild(board))
      ) {
        continue;
      }
      const sig = boardSignature(board);
      if (attempt < 45 && recentBoards.includes(sig)) continue;
      pushRecent(recentBoardSigsByMode, mode, sig, RECENT_BOARD_HISTORY_LIMIT);
      pushRecent(recentWinLinesByMode, mode, lineIdx, RECENT_LINE_HISTORY_LIMIT);
      return {
        ...result,
        grid: board,
        lineHits: evaluated.lineHits,
        totalLineWin: evaluated.totalLineWin,
        scatterCount: evaluated.scatterCount,
        scatterPositions: evaluated.scatterPositions,
      };
    }
  }

  // 3b. Multi-line wins: randomize all non-winning filler cells cleanly while keeping exact booked payout!
  if (hits.length >= 2) {
    const locked = new Map<string, SymbolId>();
    const lineSyms = new Set<SymbolId>();
    const breakCells = new Map<string, Set<SymbolId>>();
    for (const hit of hits) {
      if (hit.symbol !== 'WILD') lineSyms.add(hit.symbol);
      for (const [c, r] of hit.positions) {
        locked.set(`${c},${r}`, result.grid[c][r]);
      }
      const line = PAYLINES[hit.lineIndex - 1];
      if (line && hit.count < 5) {
        const [bc, br] = line[hit.count];
        const key = `${bc},${br}`;
        if (!locked.has(key)) {
          let forb = breakCells.get(key);
          if (!forb) {
            forb = new Set<SymbolId>();
            breakCells.set(key, forb);
          }
          forb.add(hit.symbol);
          forb.add('WILD');
        }
      }
    }
    // Preserve any existing Wilds on feature_spin
    if (needWild) {
      for (let c = 0; c < 5; c += 1) {
        for (let r = 0; r < 3; r += 1) {
          if (result.grid[c][r] === 'WILD') {
            locked.set(`${c},${r}`, 'WILD');
          }
        }
      }
    }

    for (let attempt = 0; attempt < 80; attempt += 1) {
      const board = fillDisjointSafeBoard(locked, lineSyms, breakCells, 0, 0);
      const evaluated = evaluateGrid(board, wager, result.wildMultiplier);
      if (
        evaluated.scatterCount >= 3 ||
        Math.abs(evaluated.totalLineWin - targetWin) > tol ||
        (needWild && !boardHasWild(board))
      ) {
        continue;
      }
      const sig = boardSignature(board);
      if (attempt < 60 && recentBoards.includes(sig)) continue;
      pushRecent(recentBoardSigsByMode, mode, sig, RECENT_BOARD_HISTORY_LIMIT);
      if (evaluated.lineHits.length > 0) {
        pushRecent(recentWinLinesByMode, mode, evaluated.lineHits[0].lineIndex - 1, RECENT_LINE_HISTORY_LIMIT);
      }
      return {
        ...result,
        grid: board,
        lineHits: evaluated.lineHits,
        totalLineWin: evaluated.totalLineWin,
        scatterCount: evaluated.scatterCount,
        scatterPositions: evaluated.scatterPositions,
      };
    }
  }

  return result;
}

/** Sample a spin from published math books (local / demo). */
export function sampleBookSpin(mode: PlayMode, baseBet: number = 1): SpinResult {
  const table = TABLES.modes[mode];
  if (!table) {
    throw new Error(`No published book table for mode "${mode}"`);
  }
  const entry = pickWeightedNonRepeating(mode, table.entries);
  return randomizePresentationBoard(bookEntryToSpinResult(entry, mode, baseBet), mode, baseBet);
}

/** Lightweight sampler for the no-wager autoplay simulator. */
export function sampleBookPayout(mode: PlayMode): { payoutMultiplier: number; bonusType: BonusType | null } {
  const table = TABLES.modes[mode];
  if (!table) throw new Error(`No published book table for mode "${mode}"`);
  const entry = pickWeighted(table.entries);
  return { payoutMultiplier: entry.payoutMultiplier, bonusType: entry.event.bonusType };
}

/** Parse an RGS /wallet/play round payload into a SpinResult. */
export function rgsRoundToSpinResult(
  round: {
    payoutMultiplier?: number;
    state?: unknown;
    events?: unknown;
    mode?: string;
  },
  mode: PlayMode,
  baseBet: number,
  randomizePresentation = false,
): SpinResult {
  const rawState = round.state || round.events || [];
  const stateObject = rawState && typeof rawState === 'object' ? rawState as {
    events?: unknown[];
    state?: unknown[];
    event?: unknown;
    board?: unknown;
  } : null;
  const events = (Array.isArray(rawState) ? rawState
    : Array.isArray(stateObject?.events) ? stateObject.events
    : Array.isArray(stateObject?.state) ? stateObject.state
    : stateObject?.event ? [stateObject.event]
    : stateObject?.board ? [rawState]
    : []) as BookEvent[];
  const reveal = events.find((event) =>
    event &&
    Array.isArray(event.board) &&
    event.board.length === 5 &&
    event.board.every((reel) => Array.isArray(reel) && reel.length >= 3)
  );
  // RGS play and replay APIs return payoutMultiplier as a normal x multiplier
  // (for example, 25.0 means 25x). Published book files instead store 2500.
  const payoutMultiplierX = Number(round.payoutMultiplier ?? 0);
  const payoutMultiplier = Math.round(payoutMultiplierX * 100);
  const entry: BookEntry = {
    id: 0,
    weight: 1,
    payoutMultiplier,
    event: (reveal as BookEvent) || {
      type: 'reveal',
      mode,
      result: payoutMultiplier > 0 ? 'win' : 'no_win',
      board: [
        ['H1', 'L4', 'H3'],
        ['L2', 'H4', 'L1'],
        ['H2', 'L5', 'H1'],
        ['L3', 'H3', 'L2'],
        ['H4', 'L1', 'H2'],
      ],
      scatterCount: 0,
      bonusTriggered: false,
      bonusType: null,
      bonusSpinsAwarded: 0,
      wildMultiplier: 1,
      mysteryOutcomeText: null,
      payoutX: payoutMultiplierX,
    },
  };
  const result = bookEntryToSpinResult(entry, mode, baseBet);
  return randomizePresentation ? randomizePresentationBoard(result, mode, baseBet) : result;
}

export function getPublishedModeCost(mode: PlayMode): number {
  return TABLES.modes[mode]?.cost ?? MODE_CONFIGS[mode].costMultiplier;
}
