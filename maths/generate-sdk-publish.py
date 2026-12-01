"""
Sea Raider — Stake Engine math publisher.

Builds fun, frequent-win distributions that:
  • target 96.7% RTP
  • improve the base hit-rate while keeping the standard 25,000x cap
  • pass Stake risk checks (CVaR / tail liability)
  • emit index.json + CSV lookup + jsonl.zst books
"""

from __future__ import annotations

import json
import math
import random
import copy
from pathlib import Path

import zstandard as zstd

ROOT = Path(__file__).parent
PUBLISH_ROOT = ROOT / "publish_files"
TOTAL_WEIGHT = 1_000_000_000_000  # 1e12 — matches Stake SDK convention
TARGET_RTP = 0.967
RNG = random.Random(42)
FRAME_RNG = random.Random(20261106)
WILD_SURGE_WILDS_PER_LINE = {"curse": 5, "ghost": 20, "legend": 45, "ethereal": 30}
WILD_SURGE_MAX_LINES = 3
BONUS_PAYOUT_SCALE = 1.0
BONUS_START_MIN_BY_SCATTERS = {3: 1, 4: 10, 5: 20, 6: 50}
BONUS_MULTIPLIER_MAX = 50_000
ETHEREAL_MINIMUM_PAYOUT = 8_000.0
UNKNOWN_EXTREME_FIVE_SCATTER_MINIMUM = 1_000.0


def bonus_payout_floor(mode: str, scatter_count: int) -> float:
    if scatter_count == 6:
        return ETHEREAL_MINIMUM_PAYOUT
    if scatter_count == 5:
        if mode == "unknown_extreme":
            return UNKNOWN_EXTREME_FIVE_SCATTER_MINIMUM
        return {"super_bonus": 10.0, "pirates_chance": 25.0}.get(mode, 1_500.0)
    return 0.1

# payoutMultiplier uses hundredths of base bet: 100 == 1.00x
SYMBOLS = ["H1", "H2", "H3", "H4", "L1", "L2", "L3", "L4", "L5", "WILD", "SCATTER"]
LINE_VARIANT_SYMBOLS = [symbol for symbol in SYMBOLS if symbol != "SCATTER"]
LOWS = ["L1", "L2", "L3", "L4", "L5"]
HIGHS = ["H1", "H2", "H3", "H4"]
HIGHS_SET = frozenset(HIGHS)
LOWS_SET = frozenset(LOWS)
REGULAR_SYMBOLS = HIGHS + LOWS
# Rich pirate symbol weights (~53% premiums H1-H4, ~47% royals L1-L5)
RICH_WEIGHTS = [12, 13, 14, 14, 10, 10, 9, 9, 9]
PREMIUM_PICK_WEIGHTS = [24, 26, 25, 25]
LOW_PICK_WEIGHTS = [22, 22, 19, 19, 18]
PAYTABLE = {
    # Multiples of 4 keep each 20-line payout representable in SDK 0.1x steps
    # for every supported mode cost (1x, 1.5x, 5x, 10x, 25x, 250x, 500x).
    "H1": {3: 4.0, 4: 12.0, 5: 36.0}, "H2": {3: 4.0, 4: 8.0, 5: 28.0},
    "H3": {3: 4.0, 4: 8.0, 5: 20.0}, "H4": {3: 4.0, 4: 8.0, 5: 16.0},
    "L1": {3: 4.0, 4: 8.0, 5: 12.0}, "L2": {3: 4.0, 4: 8.0, 5: 12.0},
    "L3": {3: 4.0, 4: 4.0, 5: 8.0}, "L4": {3: 4.0, 4: 4.0, 5: 8.0},
    "L5": {3: 4.0, 4: 4.0, 5: 8.0}, "WILD": {3: 4.0, 4: 12.0, 5: 48.0},
}
# Unit payouts per line (1 unit == 0.2x at 1x cost & 1x multiplier == paytable 4.0)
UNIT_TABLE = {
    sym: {cnt: int(round(val / 4.0)) for cnt, val in payouts.items()}
    for sym, payouts in PAYTABLE.items()
}
PAYLINES = [
    [(0,0),(1,0),(2,0),(3,0),(4,0)], [(0,1),(1,1),(2,1),(3,1),(4,1)], [(0,2),(1,2),(2,2),(3,2),(4,2)],
    [(0,0),(1,1),(2,2),(3,1),(4,0)], [(0,2),(1,1),(2,0),(3,1),(4,2)],
    [(0,0),(1,0),(2,1),(3,2),(4,2)], [(0,2),(1,2),(2,1),(3,0),(4,0)],
    [(0,1),(1,2),(2,2),(3,2),(4,1)], [(0,1),(1,0),(2,0),(3,0),(4,1)],
    [(0,1),(1,0),(2,1),(3,2),(4,1)], [(0,1),(1,2),(2,1),(3,0),(4,1)],
    [(0,0),(1,1),(2,0),(3,1),(4,0)], [(0,2),(1,1),(2,2),(3,1),(4,2)],
    [(0,1),(1,1),(2,0),(3,1),(4,1)], [(0,1),(1,1),(2,2),(3,1),(4,1)],
    [(0,0),(1,2),(2,0),(3,2),(4,0)], [(0,2),(1,0),(2,2),(3,0),(4,2)],
    [(0,0),(1,1),(2,1),(3,1),(4,0)], [(0,2),(1,1),(2,1),(3,1),(4,2)],
    [(0,0),(1,2),(2,1),(3,0),(4,2)],
]

MODES = [
    # name, cost, max_win_x, hit_rate_target
    ("base", 1.0, 25_000, 0.55),
    ("bonus_chance", 5.0, 25_000, 0.40),
    ("super_bonus", 7.0, 25_000, 0.70),
    ("pirates_chance", 25.0, 25_000, 0.55),
    ("feature_spin", 10.0, 25_000, 0.70),
    # Every purchase awards a feature; the rare 50k row is the 6-scatter Ethereal.
    ("unknown_bonus", 250.0, 50_000, 1.00),
    ("unknown_extreme", 500.0, 50_000, 0.15),
]


def x_to_payout(x: float) -> int:
    """Convert to SDK payoutMultiplier units (0.1x steps; 100 == 1.0x)."""
    return max(0, int(round(x * 10)) * 10)


def payout_to_x(payout: int) -> float:
    return payout / 100.0


def board_key(board: list[list[str]]) -> tuple[tuple[str, ...], ...]:
    return tuple(tuple(col) for col in board)


def count_wilds(board: list[list[str]]) -> int:
    return sum(1 for col in board for sym in col if sym == "WILD")


def count_scatters(board: list[list[str]]) -> int:
    return sum(1 for col in board for sym in col if sym == "SCATTER")


def has_five_wild_line(board: list[list[str]]) -> bool:
    return any(all(board[c][r] == "WILD" for c, r in line) for line in PAYLINES)


def eval_line_hits(board: list[list[str]]) -> list[tuple[int, str, int, bool]]:
    """Return [(line_idx, symbol, count, used_wild), ...] matching frontend evaluateGrid."""
    hits: list[tuple[int, str, int, bool]] = []
    for line_idx, line in enumerate(PAYLINES):
        col0, row0 = line[0]
        match_symbol = board[col0][row0]
        if match_symbol == "SCATTER":
            continue
        count = 1
        used_wild = match_symbol == "WILD"
        for col, row in line[1:]:
            symbol = board[col][row]
            if symbol == "SCATTER":
                break
            if match_symbol == "WILD":
                if symbol != "WILD":
                    match_symbol = symbol
                count += 1
            elif symbol == match_symbol or symbol == "WILD":
                if symbol == "WILD":
                    used_wild = True
                count += 1
            else:
                break
        if count >= 3 and PAYTABLE.get(match_symbol, {}).get(count, 0.0) > 0:
            hits.append((line_idx, match_symbol, count, used_wild))
    return hits


def board_units(board: list[list[str]]) -> int:
    """Exact integer number of 0.2x base units on a board."""
    total = 0
    for line in PAYLINES:
        c0, r0 = line[0]
        ms = board[c0][r0]
        if ms == "SCATTER":
            continue
        cnt = 1
        for c, r in line[1:]:
            s = board[c][r]
            if s == "SCATTER":
                break
            if ms == "WILD":
                if s != "WILD":
                    ms = s
                cnt += 1
            elif s == ms or s == "WILD":
                cnt += 1
            else:
                break
        if cnt >= 3:
            total += UNIT_TABLE.get(ms, {}).get(cnt, 0)
    return total


def pick_rich_symbol(rng: random.Random, exclude: set[str] | None = None) -> str:
    if not exclude:
        return rng.choices(REGULAR_SYMBOLS, weights=RICH_WEIGHTS, k=1)[0]
    pool = [(s, w) for s, w in zip(REGULAR_SYMBOLS, RICH_WEIGHTS) if s not in exclude]
    if not pool:
        return rng.choice(REGULAR_SYMBOLS)
    syms, weights = zip(*pool)
    return rng.choices(syms, weights=weights, k=1)[0]


def make_empty_board(rng: random.Random = RNG) -> list[list[str]]:
    """Build a natural pirate-themed 5x3 board mixing premiums (H1-H4) and royals (L1-L5)."""
    return [rng.choices(REGULAR_SYMBOLS, weights=RICH_WEIGHTS, k=3) for _ in range(5)]


def make_diverse_dead_board(
    rng: random.Random = RNG,
    *,
    mode: str = "base",
    allow_scatters: bool = False,
    retrigger_scatters: int = 0,
    wild_count: int = 0,
    seen_boards: set[tuple] | None = None,
) -> list[list[str]]:
    """Construct a unique, visually rich non-winning 5x3 grid with premiums & royals."""
    need_wild = max(wild_count, 1 if mode == "feature_spin" else 0)
    for _ in range(400):
        # Pick 3 distinct symbols for Reel 0 with at least 1 premium and 1 royal.
        p0 = rng.sample(HIGHS, k=rng.choice((1, 2)))
        l0 = rng.sample(LOWS, k=3 - len(p0))
        col0 = p0 + l0
        rng.shuffle(col0)
        set0 = set(col0)

        # Pick 3 symbols for Reel 1 (allow 0-1 overlap with Reel 0 for fun near-misses when no wild on Reel 2)
        if need_wild > 0:
            rem1 = [s for s in REGULAR_SYMBOLS if s not in set0]
            col1 = rng.sample(rem1, k=3)
        else:
            overlap = rng.choice((0, 1))
            shared = rng.sample(col0, k=overlap)
            rem1 = [s for s in REGULAR_SYMBOLS if s not in set0]
            col1 = shared + rng.sample(rem1, k=3 - overlap)
            rng.shuffle(col1)
        set1 = set(col1)

        # Pick 3 symbols for Reel 2 strictly disjoint from Reel 0 (and Reel 1 if wilds present)
        forbidden2 = (set0 | set1) if need_wild > 0 else set0
        avail2 = [s for s in REGULAR_SYMBOLS if s not in forbidden2]
        if len(avail2) < 3:
            avail2 = [s for s in REGULAR_SYMBOLS if s not in set0]
        col2 = rng.sample(avail2, k=3) if len(avail2) >= 3 else rng.choices(avail2, k=3)

        # Reels 3 & 4 can be freely filled with rich premiums + royals!
        col3 = rng.choices(REGULAR_SYMBOLS, weights=RICH_WEIGHTS, k=3)
        col4 = rng.choices(REGULAR_SYMBOLS, weights=RICH_WEIGHTS, k=3)
        board = [col0, col1, col2, col3, col4]

        # Place requested WILDs safely (preferring reels 3-4, or reel 2 when Reels 0 & 1 are disjoint)
        if need_wild > 0:
            wild_cells = [(c, r) for c in (3, 4, 2) for r in range(3)]
            rng.shuffle(wild_cells)
            placed = 0
            for c, r in wild_cells:
                if placed >= need_wild:
                    break
                board[c][r] = "WILD"
                placed += 1

        # Place exact retrigger scatters (for bonus dead spin with retrigger) or 1-2 tease scatters
        scat_target = retrigger_scatters
        if scat_target == 0 and allow_scatters and rng.random() < 0.36:
            scat_target = 2 if rng.random() < 0.45 else 1
        if scat_target > 0:
            avail_reels = [c for c in range(5) if any(board[c][r] != "WILD" for r in range(3))]
            rng.shuffle(avail_reels)
            placed_s = 0
            for c in avail_reels:
                if placed_s >= scat_target:
                    break
                rows = [r for r in range(3) if board[c][r] != "WILD"]
                if rows:
                    board[c][rng.choice(rows)] = "SCATTER"
                    placed_s += 1

        if board_units(board) != 0:
            continue
        if retrigger_scatters > 0 and count_scatters(board) != retrigger_scatters:
            continue
        if retrigger_scatters == 0 and count_scatters(board) >= 3:
            continue
        if mode == "feature_spin" and count_wilds(board) < 1:
            continue
        if wild_count > 0 and count_wilds(board) != need_wild:
            continue
        if seen_boards is not None and board_key(board) in seen_boards:
            continue
        return board

    # Guaranteed fallback with unique shuffle across reels 3 & 4
    rem = list(REGULAR_SYMBOLS)
    rng.shuffle(rem)
    board = [rem[0:3], rem[3:6], rem[6:9], rng.choices(REGULAR_SYMBOLS, k=3), rng.choices(REGULAR_SYMBOLS, k=3)]
    if need_wild > 0:
        board[4][rng.randrange(3)] = "WILD"
    return board


def force_line_win(
    board: list[list[str]],
    symbol: str,
    count: int = 3,
    *,
    rng: random.Random = RNG,
    line_idx: int | None = None,
    add_wild: bool = False,
) -> None:
    """Paint a left-to-right line win on a randomized payline across all 20 paylines."""
    idx = line_idx if line_idx is not None else rng.randrange(len(PAYLINES))
    line = PAYLINES[idx]
    for step in range(count):
        col, row = line[step]
        board[col][row] = symbol
    if add_wild and count >= 3 and symbol != "WILD":
        w_step = rng.randrange(1, count)
        wc, wr = line[w_step]
        board[wc][wr] = "WILD"
    if count < 5:
        bc, br = line[count]
        if board[bc][br] in (symbol, "WILD"):
            board[bc][br] = pick_rich_symbol(rng, {symbol})


def force_scatters(board: list[list[str]], count: int, rng: random.Random = RNG) -> None:
    # Clear any accidental existing scatters first
    for c in range(5):
        for r in range(3):
            if board[c][r] == "SCATTER":
                board[c][r] = pick_rich_symbol(rng)
    cols = list(range(5))
    rng.shuffle(cols)
    for col in cols[: min(count, 5)]:
        board[col][rng.randrange(3)] = "SCATTER"
    if count >= 6:
        c0 = cols[0]
        existing_row = board[c0].index("SCATTER")
        other_rows = [r for r in range(3) if r != existing_row]
        board[c0][rng.choice(other_rows)] = "SCATTER"


def line_total(board: list[list[str]], cost: float, multiplier: float = 1.0) -> float:
    """Match the front-end's left-to-right, highest symbol win per payline math."""
    total = 0.0
    for line in PAYLINES:
        col, row = line[0]
        match_symbol = board[col][row]
        if match_symbol == "SCATTER":
            continue
        count = 1
        for col, row in line[1:]:
            symbol = board[col][row]
            if symbol == "SCATTER":
                break
            if match_symbol == "WILD":
                if symbol != "WILD":
                    match_symbol = symbol
                count += 1
            elif symbol == match_symbol or symbol == "WILD":
                count += 1
            else:
                break
        total += PAYTABLE.get(match_symbol, {}).get(count, 0.0) * (cost / len(PAYLINES))
    return total * multiplier


def _pick_win_symbol(rng: random.Random, prefer_premium: bool, recent_symbols: list[str] | None = None) -> str:
    pool = HIGHS if prefer_premium else LOWS
    weights = list(PREMIUM_PICK_WEIGHTS if prefer_premium else LOW_PICK_WEIGHTS)
    if recent_symbols:
        last = recent_symbols[-1]
        prev = recent_symbols[-2] if len(recent_symbols) >= 2 else None
        for i, s in enumerate(pool):
            if s == last:
                weights[i] = max(1, weights[i] // 6)
            elif s == prev:
                weights[i] = max(2, weights[i] // 2)
    return rng.choices(pool, weights=weights, k=1)[0]


def _single_line_candidates(units: int, prefer_premium: bool, allow_pure_wild: bool, forbid_5wild: bool) -> list[tuple[str, int]]:
    """All (symbol, count) pairs worth exactly `units` on a single payline."""
    cands: list[tuple[str, int]] = []
    for sym in (HIGHS if prefer_premium else LOWS):
        for cnt, u in UNIT_TABLE[sym].items():
            if u == units:
                cands.append((sym, cnt))
    if not cands:
        for sym in REGULAR_SYMBOLS:
            for cnt, u in UNIT_TABLE[sym].items():
                if u == units:
                    cands.append((sym, cnt))
    if allow_pure_wild:
        for cnt, u in UNIT_TABLE["WILD"].items():
            if u == units and not (forbid_5wild and cnt == 5):
                cands.append(("WILD", cnt))
    return cands


# Pre-indexed rich cluster board pool for high-unit multi-line explosions
_RICH_CLUSTER_POOL: dict[int, list[list[list[str]]]] | None = None


def _get_rich_cluster_pool() -> dict[int, list[list[list[str]]]]:
    global _RICH_CLUSTER_POOL
    if _RICH_CLUSTER_POOL is not None:
        return _RICH_CLUSTER_POOL
    pool: dict[int, list[list[list[str]]]] = {}
    seen: set[tuple] = set()
    crng = random.Random(20261119)
    # Build rich multi-line organic boards spanning 1..160+ units with premiums & WILDs
    for i in range(65_000):
        # Vary WILD density across samples to populate small, mid, and mega multi-line clusters
        wild_w = 10 if i % 5 == 0 else 18 if i % 5 == 1 else 26 if i % 5 == 2 else 6
        syms = REGULAR_SYMBOLS + ["WILD"]
        weights = [13, 14, 14, 14, 9, 9, 8, 8, 8, wild_w]
        board = [crng.choices(syms, weights=weights, k=3) for _ in range(5)]
        if i % 3 == 0:
            # Seed 1 or 2 premium lines to enrich 4-oak and 5-oak multi-line hits
            n_seed = 1 if i % 6 == 0 else 2
            for _ in range(n_seed):
                line = crng.choice(PAYLINES)
                sym = crng.choices(HIGHS, weights=PREMIUM_PICK_WEIGHTS, k=1)[0]
                cnt = crng.choices((3, 4, 5), weights=(30, 40, 30), k=1)[0]
                for step in range(cnt):
                    c, r = line[step]
                    board[c][r] = "WILD" if (step > 0 and crng.random() < 0.25) else sym
        u = board_units(board)
        if u <= 0 or u > 240:
            continue
        hits = eval_line_hits(board)
        if not any(h[1] in HIGHS_SET or h[1] == "WILD" for h in hits):
            continue
        bk = board_key(board)
        if bk in seen:
            continue
        bucket = pool.setdefault(u, [])
        if len(bucket) < 36:
            seen.add(bk)
            bucket.append(board)
    _RICH_CLUSTER_POOL = pool
    return pool


def build_exact_unit_board(
    rng: random.Random,
    target_units: int,
    *,
    prefer_premium: bool = True,
    preferred_symbol: str | None = None,
    min_wilds: int = 0,
    max_wilds: int = 3,
    retrigger_scatters: int = 0,
    used_lines: set[int] | None = None,
    used_sigs: set[tuple[int, str, int]] | None = None,
    used_boards: set[tuple] | None = None,
    recent_symbols: list[str] | None = None,
    forbid_5wild: bool = False,
    allow_relax_sigs: bool = True,
) -> list[list[str]] | None:
    """Construct a paytable-exact winning board worth `target_units` (1 unit == 0.2x).

    Guarantees rich premium+royal filler, all-20-payline variety, controlled WILD
    placement, exact retrigger scatters, and zero repetition against used_sigs / used_boards.
    """
    if target_units <= 0:
        return None
    used_lines = used_lines or set()
    used_sigs = used_sigs or set()
    used_boards = used_boards or set()

    # Order paylines: unused paylines first (shuffled), then remaining paylines (shuffled)
    fresh_lines = [i for i in range(len(PAYLINES)) if i not in used_lines]
    stale_lines = [i for i in range(len(PAYLINES)) if i in used_lines]
    rng.shuffle(fresh_lines)
    rng.shuffle(stale_lines)
    ordered_lines = fresh_lines + stale_lines

    def validate_candidate(board: list[list[str]], require_premium: bool) -> bool:
        if board_units(board) != target_units:
            return False
        wc = count_wilds(board)
        if wc < min_wilds or wc > max_wilds:
            return False
        if count_scatters(board) != retrigger_scatters:
            return False
        if forbid_5wild and has_five_wild_line(board):
            return False
        if board_key(board) in used_boards:
            return False
        hits = eval_line_hits(board)
        if not hits:
            return False
        if require_premium and not any(h[1] in HIGHS_SET or h[1] == "WILD" for h in hits):
            return False
        sigs = {(h[0], h[1], h[2]) for h in hits}
        if sigs & used_sigs:
            return False
        return True

    def fill_disjoint_safe(
        locked: dict[tuple[int, int], str],
        line_syms: set[str],
        break_cells: dict[tuple[int, int], set[str]],
        extra_wilds: int,
        scatters: int,
    ) -> list[list[str]]:
        """Fill all unlocked cells with rich H1-H4 + L1-L5 avoiding accidental extra paylines."""
        board: list[list[str]] = [[""] * 3 for _ in range(5)]
        for (c, r), s in locked.items():
            board[c][r] = s

        # Choose disjoint safe pools for Reels 0, 1, 2 to prevent unwanted connections
        avail = [s for s in REGULAR_SYMBOLS if s not in line_syms]
        rng.shuffle(avail)
        # Partition remaining regular symbols into 3 groups for reels 0, 1, 2
        g0 = avail[0:2] if len(avail) >= 6 else avail[0:max(1, len(avail) // 3)]
        g1 = avail[2:4] if len(avail) >= 6 else avail[max(1, len(avail) // 3):max(2, 2 * len(avail) // 3)]
        g2 = avail[4:] if len(avail) >= 6 else avail[max(2, 2 * len(avail) // 3):]
        if not g0:
            g0 = [s for s in REGULAR_SYMBOLS if s not in line_syms][:2] or REGULAR_SYMBOLS[:2]
        if not g1:
            g1 = [s for s in REGULAR_SYMBOLS if s not in line_syms and s not in g0][:2] or REGULAR_SYMBOLS[2:4]
        if not g2:
            g2 = [s for s in REGULAR_SYMBOLS if s not in line_syms and s not in g0 and s not in g1] or REGULAR_SYMBOLS[4:6]

        reel_pools = [g0, g1, g2]
        for c in range(3):
            pool = reel_pools[c]
            for r in range(3):
                if board[c][r]:
                    continue
                forb = break_cells.get((c, r), set())
                choices = [s for s in pool if s not in forb] or [s for s in REGULAR_SYMBOLS if s not in forb and s not in line_syms] or REGULAR_SYMBOLS
                board[c][r] = rng.choice(choices)

        for c in (3, 4):
            for r in range(3):
                if board[c][r]:
                    continue
                forb = break_cells.get((c, r), set()) | {"WILD"}
                board[c][r] = pick_rich_symbol(rng, forb)

        # Place any extra needed WILDs safely on reels 3 or 4 (off break cells)
        if extra_wilds > 0:
            wild_slots = [
                (c, r) for c in (4, 3) for r in range(3)
                if (c, r) not in locked and (c, r) not in break_cells
            ]
            rng.shuffle(wild_slots)
            for c, r in wild_slots[:extra_wilds]:
                board[c][r] = "WILD"

        # Place exact retrigger scatters on unlocked cells across distinct reels
        if scatters > 0:
            scat_reels = [c for c in range(5) if any((c, r) not in locked and board[c][r] != "WILD" for r in range(3))]
            rng.shuffle(scat_reels)
            placed = 0
            for c in scat_reels:
                if placed >= scatters:
                    break
                rows = [r for r in range(3) if (c, r) not in locked and board[c][r] != "WILD"]
                if rows:
                    board[c][rng.choice(rows)] = "SCATTER"
                    placed += 1

        return board

    # Strategy 1: Single-line exact match (for units in {1, 2, 3, 4, 5, 7, 9, 12})
    single_cands = _single_line_candidates(target_units, prefer_premium, max_wilds >= 3, forbid_5wild)
    if single_cands:
        pref_cands = [c for c in single_cands if c[0] == preferred_symbol] if preferred_symbol else []
        # Weight preferred/non-recent symbols higher
        for attempt in range(45):
            # Mix single-line with 2-line for units 2..5 ~30% of the time for richer multi-line variety
            if not pref_cands and target_units in (2, 3, 4, 5) and attempt < 10 and rng.random() < 0.30:
                break
            line_idx = ordered_lines[attempt % len(ordered_lines)]
            if pref_cands and attempt < 24:
                sym, cnt = rng.choice(pref_cands)
            else:
                sym, cnt = rng.choice(single_cands)
                if recent_symbols and len(single_cands) > 1:
                    avoid = set(recent_symbols[-2:])
                    fresh_syms = [c for c in single_cands if c[0] not in avoid]
                    if fresh_syms and rng.random() < 0.82:
                        sym, cnt = rng.choice(fresh_syms)
                    elif sym == recent_symbols[-1] and rng.random() < 0.85:
                        other = [c for c in single_cands if c[0] != sym]
                        if other:
                            sym, cnt = rng.choice(other)
            if (line_idx, sym, cnt) in used_sigs:
                continue
            line = PAYLINES[line_idx]
            locked: dict[tuple[int, int], str] = {}
            break_cells: dict[tuple[int, int], set[str]] = {}
            placed_wilds = 0
            if sym == "WILD":
                for step in range(cnt):
                    locked[line[step]] = "WILD"
                placed_wilds = cnt
            else:
                # Decide how many WILD substitutions to place inside the winning line
                max_sub = min(cnt - 1, max_wilds)
                if min_wilds > 0:
                    n_sub = min(max_sub, max(1, min_wilds if min_wilds <= max_sub else max_sub))
                elif max_sub >= 1 and rng.random() < (0.48 if sym in HIGHS_SET else 0.25):
                    n_sub = 2 if (max_sub >= 2 and cnt >= 4 and rng.random() < 0.30) else 1
                else:
                    n_sub = 0
                # Pick substitution positions (allow reel 0 occasionally if cnt >= 3 so WILD leads!)
                sub_positions = set(rng.sample(range(cnt), k=n_sub)) if n_sub > 0 else set()
                # Ensure not all positions become WILD
                if len(sub_positions) >= cnt:
                    sub_positions.pop()
                for step in range(cnt):
                    if step in sub_positions:
                        locked[line[step]] = "WILD"
                        placed_wilds += 1
                    else:
                        locked[line[step]] = sym
            if cnt < 5:
                break_cells[line[cnt]] = {sym, "WILD"}
            extra_w = max(0, min_wilds - placed_wilds)
            board = fill_disjoint_safe(locked, {sym}, break_cells, extra_w, retrigger_scatters)
            if validate_candidate(board, prefer_premium):
                return board

    # Strategy 2: Two-line exact decomposition (fantastic for 2..18 units — overlapping & disjoint!)
    if 2 <= target_units <= 18:
        single_unit_vals = [1, 2, 3, 4, 5, 7, 9]
        pairs = [
            (a, target_units - a)
            for a in single_unit_vals
            if (target_units - a) in single_unit_vals and a >= target_units - a
        ]
        rng.shuffle(pairs)
        for a_u, b_u in pairs:
            cands_a = _single_line_candidates(a_u, prefer_premium, False, forbid_5wild)
            cands_b = _single_line_candidates(b_u, rng.random() < 0.70 if prefer_premium else False, False, forbid_5wild)
            if not cands_a or not cands_b:
                continue
            for attempt in range(40):
                li_a = ordered_lines[(attempt * 3) % len(ordered_lines)]
                li_b = ordered_lines[(attempt * 3 + 1 + rng.randrange(max(1, len(ordered_lines) - 1))) % len(ordered_lines)]
                if li_a == li_b:
                    continue
                sym_a, cnt_a = rng.choice(cands_a)
                sym_b, cnt_b = rng.choice(cands_b)
                if (li_a, sym_a, cnt_a) in used_sigs or (li_b, sym_b, cnt_b) in used_sigs:
                    continue
                line_a, line_b = PAYLINES[li_a], PAYLINES[li_b]
                cells_a = set(line_a[:cnt_a])
                cells_b = set(line_b[:cnt_b])
                overlap = cells_a & cells_b
                # Allow overlap either when sym_a == sym_b OR by placing WILD on shared cells!
                if overlap and sym_a != sym_b and len(overlap) > max_wilds:
                    continue
                locked = {}
                placed_wilds = 0
                conflict = False
                for cell in cells_a:
                    if cell in overlap and sym_a != sym_b:
                        locked[cell] = "WILD"
                        placed_wilds += 1
                    else:
                        locked[cell] = sym_a
                for cell in cells_b:
                    if cell in locked:
                        if locked[cell] not in (sym_b, "WILD"):
                            conflict = True
                            break
                    else:
                        locked[cell] = sym_b
                if conflict:
                    continue
                # Optional extra WILD substitution on one interior cell
                if placed_wilds < max_wilds and (placed_wilds < min_wilds or rng.random() < 0.42):
                    non_wild_interior = [cell for cell, s in locked.items() if s != "WILD" and cell[0] in (1, 2, 3)]
                    if non_wild_interior:
                        wc = rng.choice(non_wild_interior)
                        locked[wc] = "WILD"
                        placed_wilds += 1
                break_cells = {}
                if cnt_a < 5:
                    bc = line_a[cnt_a]
                    if bc in locked and locked[bc] in (sym_a, "WILD"):
                        continue
                    break_cells.setdefault(bc, set()).update({sym_a, "WILD"})
                if cnt_b < 5:
                    bc = line_b[cnt_b]
                    if bc in locked and locked[bc] in (sym_b, "WILD"):
                        continue
                    break_cells.setdefault(bc, set()).update({sym_b, "WILD"})
                extra_w = max(0, min_wilds - placed_wilds)
                board = fill_disjoint_safe(locked, {sym_a, sym_b}, break_cells, extra_w, retrigger_scatters)
                if validate_candidate(board, prefer_premium):
                    return board

    # Strategy 3: Pre-indexed rich organic multi-line cluster pool (great for 3..240 units!)
    pool = _get_rich_cluster_pool()
    candidates = pool.get(target_units)
    if candidates:
        idxs = list(range(len(candidates)))
        rng.shuffle(idxs)
        for idx in idxs:
            board = copy.deepcopy(candidates[idx])
            if retrigger_scatters > 0:
                # Try placing retrigger scatters on non-winning cells
                hits = eval_line_hits(board)
                win_cells = {PAYLINES[h[0]][step] for h in hits for step in range(h[2])}
                free_reels = [c for c in range(5) if any((c, r) not in win_cells and board[c][r] != "WILD" for r in range(3))]
                if len(free_reels) < retrigger_scatters:
                    continue
                rng.shuffle(free_reels)
                for c in free_reels[:retrigger_scatters]:
                    rows = [r for r in range(3) if (c, r) not in win_cells and board[c][r] != "WILD"]
                    board[c][rng.choice(rows)] = "SCATTER"
            if validate_candidate(board, prefer_premium):
                return board
        # Relax wild_budget check slightly only if retrigger==0 and min_wilds==0
        if retrigger_scatters == 0 and min_wilds == 0:
            for idx in idxs:
                board = copy.deepcopy(candidates[idx])
                wc = count_wilds(board)
                if wc <= max_wilds and not (forbid_5wild and has_five_wild_line(board)):
                    if board_key(board) not in used_boards:
                        hits = eval_line_hits(board)
                        sigs = {(h[0], h[1], h[2]) for h in hits}
                        if not (sigs & used_sigs):
                            return board

    # Strategy 4: Iterative stochastic premium+WILD builder for arbitrary target_units
    for _ in range(350):
        # Construct 2-3 stacked premium columns + WILDs matching approximate density
        board = make_empty_board(rng)
        n_lines = min(4, max(1, target_units // 4 + 1))
        chosen = rng.sample(ordered_lines, k=min(n_lines, len(ordered_lines)))
        for li in chosen:
            sym = _pick_win_symbol(rng, prefer_premium, recent_symbols)
            cnt = rng.choices((3, 4, 5), weights=(35, 35, 30), k=1)[0]
            line = PAYLINES[li]
            for step in range(cnt):
                c, r = line[step]
                board[c][r] = "WILD" if (step > 0 and max_wilds > 0 and rng.random() < 0.25) else sym
        if retrigger_scatters > 0:
            avail = [(c, r) for c in range(5) for r in range(3) if board[c][r] != "WILD"]
            rng.shuffle(avail)
            for c, r in avail[:retrigger_scatters]:
                board[c][r] = "SCATTER"
        if validate_candidate(board, prefer_premium):
            return board

    # Strategy 5: Relax prefer_premium / used_sigs only as absolute last resort (keep exact units & wilds & scatters)
    if prefer_premium:
        return build_exact_unit_board(
            rng, target_units, prefer_premium=False,
            min_wilds=min_wilds, max_wilds=max_wilds,
            retrigger_scatters=retrigger_scatters,
            used_lines=used_lines, used_sigs=used_sigs,
            used_boards=used_boards, recent_symbols=recent_symbols,
            forbid_5wild=forbid_5wild,
            allow_relax_sigs=allow_relax_sigs,
        )
    if allow_relax_sigs and used_sigs:
        return build_exact_unit_board(
            rng, target_units, prefer_premium=True,
            min_wilds=min_wilds, max_wilds=max_wilds,
            retrigger_scatters=retrigger_scatters,
            used_lines=used_lines, used_sigs=set(),
            used_boards=used_boards, recent_symbols=recent_symbols,
            forbid_5wild=forbid_5wild,
            allow_relax_sigs=False,
        )
    return None


LINE_VARIANT_CATALOGS: dict[tuple[str, float, float], dict[int, list[list[list[str]]]]] = {}
LINE_VARIANT_CURSOR: dict[tuple[str, float, float, int], int] = {}


def line_variant_catalog(mode: str, cost: float, multiplier: float) -> dict[int, list[list[list[str]]]]:
    """Collect rich, premium-forward, all-20-payline screens across exact paytable totals."""
    key = (mode, cost, multiplier)
    if key in LINE_VARIANT_CATALOGS:
        return LINE_VARIANT_CATALOGS[key]

    seed = sum((index + 1) * ord(char) for index, char in enumerate(mode))
    seed += int(cost * 100) * 17 + int(multiplier * 100) * 31 + 20261119
    rng = random.Random(seed)
    prem_buckets: dict[int, list[list[list[str]]]] = {}
    low_buckets: dict[int, list[list[list[str]]]] = {}
    seen_boards: set[tuple] = set()
    seen_sigs_by_payout: dict[int, set[tuple]] = {}
    need_wild = mode == "feature_spin"

    def add_board(board: list[list[str]]) -> None:
        if need_wild and count_wilds(board) == 0:
            return
        payout = x_to_payout(line_total(board, cost, multiplier))
        if payout <= 0:
            return
        bk = board_key(board)
        if bk in seen_boards:
            return
        hits = eval_line_hits(board)
        if not hits:
            return
        is_prem = any(h[1] in HIGHS_SET or h[1] == "WILD" for h in hits)
        target = prem_buckets.setdefault(payout, []) if is_prem else low_buckets.setdefault(payout, [])
        limit = 24 if is_prem else 8
        if len(target) >= limit:
            return
        sig_key = tuple(sorted((h[0], h[1], h[2]) for h in hits))
        sig_set = seen_sigs_by_payout.setdefault(payout, set())
        if sig_key in sig_set and len(target) >= 4:
            return
        seen_boards.add(bk)
        sig_set.add(sig_key)
        target.append(board)

    # 1. Constructively populate small & mid exact unit stops (1..18 units) across ALL 20 paylines & H1-H4 + WILD!
    prem_cycle = ["H1", "H2", "H3", "H4"]
    for units in range(1, 19):
        local_used_lines: set[int] = set()
        local_used_sigs: set[tuple[int, str, int]] = set()
        recent: list[str] = []
        prem_cursor = 0
        for idx in range(28):
            prefer_prem = (idx % 5 != 4)  # 80% premium/WILD, 20% royal
            pref_sym = prem_cycle[prem_cursor % len(prem_cycle)] if prefer_prem else None
            if prefer_prem:
                prem_cursor += 1
            # Encourage WILD-assisted premium hits (~45% of premium screens on base/enhancers, 100% on feature_spin)
            want_wild = 1 if (need_wild or (prefer_prem and units <= 4 and idx % 2 == 0)) else 0
            b = build_exact_unit_board(
                rng,
                units,
                prefer_premium=prefer_prem,
                preferred_symbol=pref_sym,
                min_wilds=want_wild,
                max_wilds=3,
                used_lines=local_used_lines,
                used_sigs=local_used_sigs,
                used_boards=seen_boards,
                recent_symbols=recent,
            )
            if b is not None:
                hits = eval_line_hits(b)
                for h in hits:
                    local_used_lines.add(h[0])
                    local_used_sigs.add((h[0], h[1], h[2]))
                if len(local_used_lines) >= 18:
                    local_used_lines.clear()
                if hits:
                    recent.append(hits[0][1])
                add_board(b)

    # 2. Sample 50,000 rich premium-weighted organic boards for mid/large multi-line payouts
    syms_with_wild = REGULAR_SYMBOLS + ["WILD"]
    for index in range(50_000):
        wild_w = 16 if need_wild else (12 if index % 3 == 0 else 7)
        weights = list(RICH_WEIGHTS) + [wild_w]
        board = [rng.choices(syms_with_wild, weights=weights, k=3) for _ in range(5)]
        if index % 2:
            line = rng.choice(PAYLINES)
            symbol = rng.choices(HIGHS, weights=PREMIUM_PICK_WEIGHTS, k=1)[0] if rng.random() < 0.72 else rng.choice(LOWS)
            count = rng.choices((3, 4, 5), weights=(40, 35, 25), k=1)[0]
            for step, (reel, row) in enumerate(line[:count]):
                board[reel][row] = "WILD" if (step > 0 and rng.random() < 0.25) else symbol
            if count < 5:
                reel, row = line[count]
                board[reel][row] = pick_rich_symbol(rng, {symbol})
        if need_wild and count_wilds(board) == 0:
            cell = rng.randrange(15)
            board[cell // 3][cell % 3] = "WILD"
        add_board(board)

    # 3. Round-robin premiums across (H1, H2, H3, H4, WILD), then interleave ~3 premium : 1 royal
    catalog: dict[int, list[list[list[str]]]] = {}
    all_payouts = sorted(set(prem_buckets.keys()) | set(low_buckets.keys()))
    for payout in all_payouts:
        p_raw = prem_buckets.get(payout, [])
        by_sym: dict[str, list[list[list[str]]]] = {"H1": [], "H2": [], "H3": [], "H4": [], "WILD": []}
        for b in p_raw:
            hits = eval_line_hits(b)
            lead_prem = next((h[1] for h in hits if h[1] in by_sym), "H1")
            by_sym[lead_prem].append(b)
        p_list: list[list[list[str]]] = []
        sym_order = ["H1", "H2", "H3", "H4", "WILD"]
        while any(by_sym.values()):
            for sym in sym_order:
                if by_sym[sym]:
                    p_list.append(by_sym[sym].pop(0))
        l_list = low_buckets.get(payout, [])
        merged: list[list[list[str]]] = []
        pi = li = 0
        while pi < len(p_list) or li < len(l_list):
            for _ in range(3):
                if pi < len(p_list):
                    merged.append(p_list[pi])
                    pi += 1
            if li < len(l_list):
                merged.append(l_list[li])
                li += 1
        if merged:
            catalog[payout] = merged

    if not catalog:
        raise ValueError(f"{mode}: could not find valid line-paying presentation boards")
    LINE_VARIANT_CATALOGS[key] = catalog
    return catalog


def diversify_line_outcomes(
    mode: str,
    cost: float,
    max_win: int,
    rows: list[tuple[int, int, int]],
    events: list[dict],
) -> None:
    """Add many valid, premium-rich, all-20-payline outcomes while preserving each Wild-multiplier group's mean."""
    if mode == "unknown_extreme":
        return

    source_rows = list(rows)
    source_events = list(events)
    group_indices: dict[float, list[int]] = {}
    for index, (_, weight, payout) in enumerate(source_rows):
        event = source_events[index]["events"][0]
        if weight > 0 and payout > 0 and not event["bonusTriggered"]:
            group_indices.setdefault(float(event["wildMultiplier"]), []).append(index)

    spread_by_mode = {
        "base": 20.0,
        "bonus_chance": 15.0,
        "super_bonus": 15.0,
        "pirates_chance": 10.0,
        "feature_spin": 12.0,
        "unknown_extreme": 10.0,
    }
    target_variants = 18
    replaced_indices: set[int] = set()
    replacements: list[tuple[int, int, dict]] = []

    for multiplier, indices in group_indices.items():
        catalog = line_variant_catalog(mode, cost, multiplier)
        original_weight = sum(source_rows[index][1] for index in indices)
        original_return = sum(source_rows[index][1] * source_rows[index][2] for index in indices)
        original_payouts = {source_rows[index][2] for index in indices}
        for index in indices:
            payout = source_rows[index][2]
            screens = catalog.setdefault(payout, [])
            board = source_events[index]["events"][0]["board"]
            if not screens:
                screens.append(board)
        catalog = {payout: boards for payout, boards in catalog.items() if payout > 0}

        mode_limit = x_to_payout(min(max_win, cost * spread_by_mode.get(mode, 10.0)))
        available = sorted(payout for payout in catalog if payout <= max(mode_limit, max(original_payouts)))
        if len(available) < 2:
            continue

        count = min(target_variants, len(available))
        selected_indices = sorted({round(i * (len(available) - 1) / (count - 1)) for i in range(count)})
        selected = [available[index] for index in selected_indices]
        min_payout, max_payout = available[0], available[-1]

        # Spread generous probability mass across varied paytable stops while
        # preserving exact group weight and exact group return!
        seed_weight = 0
        for fraction in (0.30, 0.22, 0.15, 0.10, 0.05, 0.025, 0.0125, 0.00625, 0.003125, 0.0015625):
            candidate = max(1, int(original_weight * fraction / count))
            remainder_weight = original_weight - candidate * count
            remainder_return = original_return - candidate * sum(selected)
            if remainder_weight > 0 and min_payout <= remainder_return / remainder_weight <= max_payout:
                seed_weight = candidate
                break
        if seed_weight <= 0:
            continue

        distribution: dict[int, int] = {payout: seed_weight for payout in selected}
        remainder_weight = original_weight - seed_weight * count
        remainder_return = original_return - seed_weight * sum(selected)
        remainder_average = remainder_return / remainder_weight
        lower = max((payout for payout in available if payout <= remainder_average), default=min_payout)
        upper = min((payout for payout in available if payout >= remainder_average), default=max_payout)
        if lower == upper:
            distribution[lower] = distribution.get(lower, 0) + remainder_weight
        else:
            upper_weight = round((remainder_return - remainder_weight * lower) / (upper - lower))
            upper_weight = min(remainder_weight, max(0, upper_weight))
            lower_weight = remainder_weight - upper_weight
            distribution[lower] = distribution.get(lower, 0) + lower_weight
            distribution[upper] = distribution.get(upper, 0) + upper_weight

        group_replacements = []
        for payout, weight in sorted(distribution.items()):
            if weight <= 0:
                continue
            screens = catalog.get(payout) or []
            if not screens:
                source = next(index for index in indices if source_rows[index][2] == payout)
                screens = [source_events[source]["events"][0]["board"]]
            # Give heavily weighted payout stops up to 16 distinct screens, others up to 8
            max_screens = 16 if weight >= original_weight * 0.08 else 8
            screen_count = min(max_screens, len(screens))
            screen_base_weight, screen_extra_weight = divmod(weight, screen_count)
            cursor_key = (mode, cost, multiplier, payout)
            cursor = LINE_VARIANT_CURSOR.get(cursor_key, 0)
            source_event = source_events[indices[0]]["events"][0]
            for screen_index in range(screen_count):
                screen_weight = screen_base_weight + (1 if screen_index < screen_extra_weight else 0)
                if screen_weight <= 0:
                    continue
                board = copy.deepcopy(screens[(cursor + screen_index) % len(screens)])
                event = {
                    **source_event,
                    "board": board,
                    "result": "small_win" if payout < 100 else "line_win",
                    "payoutX": round(payout / 100.0, 4),
                }
                group_replacements.append((screen_weight, payout, event))
            LINE_VARIANT_CURSOR[cursor_key] = cursor + screen_count

        if not group_replacements:
            continue
        replaced_indices.update(indices)
        replacements.extend(group_replacements)

    kept_rows = [row for index, row in enumerate(source_rows) if index not in replaced_indices]
    kept_events = [event for index, event in enumerate(source_events) if index not in replaced_indices]
    rows[:] = kept_rows
    events[:] = kept_events
    for weight, payout, event in replacements:
        rows.append((len(rows), weight, payout))
        events.append({"id": len(events), "events": [event], "payoutMultiplier": payout})


def smooth_unknown_extreme_bands(
    rows: list[tuple[int, int, int]], events: list[dict]
) -> None:
    """Redistribute 4% of five-scatter mass from 1,000–2,000x into 750x and 3,000x."""
    requested_to_move = round(0.04 * TOTAL_WEIGHT)
    sources = [
        index for index, (_, weight, payout) in enumerate(rows)
        if weight > 0 and 100_000 <= payout < 200_000
        and events[index]["events"][0].get("scatterCount") == 5
        and events[index]["events"][0].get("bonusTriggered")
    ]
    available = sum(rows[index][1] for index in sources)
    total_to_move = min(requested_to_move, available)
    remaining = total_to_move
    sources.sort(key=lambda index: rows[index][2])
    additions = []
    for index in sources:
        sim_id, weight, payout = rows[index]
        moved = min(weight, remaining)
        if moved <= 0:
            continue
        # Split each moved share so the weighted payout remains equal to its
        # original 1,000–2,000x result, while creating both target bands.
        low_weight = round(moved * (3_000 - payout) / (3_000 - 750))
        low_weight = min(moved, max(0, low_weight))
        high_weight = moved - low_weight
        source_event = events[index]["events"][0]
        for variant_weight, variant_payout in ((low_weight, 75000), (high_weight, 300000)):
            if variant_weight <= 0:
                continue
            variant_event = copy.deepcopy(source_event)
            variant_event["payoutX"] = variant_payout / 100.0
            additions.append((variant_weight, variant_payout, variant_event))
        rows[index] = (sim_id, weight - moved, payout)
        remaining -= moved
        if remaining <= 0:
            break
    if remaining > 0:
        raise ValueError(
            f"unknown_extreme: insufficient five-scatter mass to smooth the requested bands "
            f"(moved {(total_to_move - remaining) / TOTAL_WEIGHT:.3%}, target {requested_to_move / TOTAL_WEIGHT:.3%})"
        )
    for weight, payout, event in additions:
        rows.append((len(rows), weight, payout))
        events.append({"id": len(events), "events": [event], "payoutMultiplier": payout})


def cap_unknown_extreme_ten_k_frequency(
    rows: list[tuple[int, int, int]], events: list[dict]
) -> None:
    """Meet the 1-in-100 10,000x risk limit without changing RTP or scatter odds."""
    threshold = x_to_payout(10_000)
    tail_weight = sum(weight for _, weight, payout in rows if payout >= threshold)
    max_tail_weight = TOTAL_WEIGHT // 100
    excess = tail_weight - max_tail_weight
    if excess <= 0:
        return

    sources = sorted(
        (i for i, (_, weight, payout) in enumerate(rows)
         if weight > 0 and payout >= threshold
         and events[i]["events"][0].get("scatterCount") == 6),
        key=lambda i: rows[i][2],
    )
    recipients = sorted(
        (i for i, (_, weight, payout) in enumerate(rows)
         if weight > 0 and payout < threshold
         and events[i]["events"][0].get("scatterCount") == 6),
        key=lambda i: rows[i][2],
        reverse=True,
    )

    for source in sources:
        source_id, source_weight, source_payout = rows[source]
        move = min(excess, source_weight)
        if move <= 0:
            continue
        for recipient in recipients:
            recipient_id, recipient_weight, recipient_payout = rows[recipient]
            if recipient == source or recipient_payout >= source_payout:
                continue
            donors = sorted(
                (i for i, (_, weight, payout) in enumerate(rows)
                 if weight > 0 and payout < recipient_payout
                 and events[i]["events"][0].get("scatterCount") == 6
                 and i not in (source, recipient)),
                key=lambda i: rows[i][2],
                reverse=True,
            )
            for donor in donors:
                donor_id, donor_weight, donor_payout = rows[donor]
                # Replace some lower payout mass with the recipient payout to
                # offset the return lost by moving high-tail mass below 10,000x.
                difference = recipient_payout - donor_payout
                required_y = round(move * (source_payout - recipient_payout) / difference)
                if required_y <= donor_weight:
                    rows[source] = (source_id, source_weight - move, source_payout)
                    rows[recipient] = (recipient_id, recipient_weight + move + required_y, recipient_payout)
                    rows[donor] = (donor_id, donor_weight - required_y, donor_payout)
                    residual = (
                        move * (source_payout - recipient_payout)
                        - required_y * difference
                    )
                    if abs(residual) > max(1, int(TARGET_RTP * 500 * 100 * TOTAL_WEIGHT * 1e-8)):
                        raise ValueError(f"unknown_extreme: 10,000x frequency adjustment exceeded RTP tolerance ({residual})")
                    return
    raise ValueError("unknown_extreme: cannot meet the 10,000x frequency limit within the six-scatter payout rows")


def prepare_low_payout_bonus_frames(event: dict, target_x: float | None = None) -> None:
    """Rebuild a mid-tier bonus row with a fresh, premium-rich, zero-repetition sequence."""
    goal = target_x if target_x is not None else float(event.get("payoutX") or 10.0)
    rebuild_bonus_event_for_target(event, goal)


def apply_cost_recovery_target(
    mode: str,
    cost: float,
    target_rate: float,
    rows: list[tuple[int, int, int]],
    events: list[dict],
) -> None:
    """Move losing probability into real cost-covering results and fund it from feature tails."""
    previous_payouts = [payout for _, _, payout in rows]
    cost_units = x_to_payout(cost)
    target_weight = round(target_rate * TOTAL_WEIGHT)
    current_weight = sum(weight for _, weight, payout in rows if payout >= cost_units)
    remaining = target_weight - current_weight
    if remaining <= 0:
        return

    target_specs: list[tuple[int, list[list[list[str]]] | None, list[int], int]] = []
    if mode == "unknown_bonus":
        sources = [i for i, (_, weight, payout) in enumerate(rows)
                   if weight and payout < cost_units
                   and events[i]["events"][0].get("scatterCount") == 4]
        half = remaining // 2
        target_specs = [
            (x_to_payout(300.0), None, sources, half),
            (x_to_payout(700.0), None, sources, remaining - half),
        ]
    else:
        sources = [i for i, (_, weight, payout) in enumerate(rows)
                   if weight and 0 < payout < cost_units
                   and not events[i]["events"][0].get("bonusTriggered")
                   and events[i]["events"][0].get("scatterCount", 0) == 0]
        multipliers = sorted({float(events[i]["events"][0]["wildMultiplier"]) for i in sources})
        groups = []
        for multiplier in multipliers:
            group = [i for i in sources if float(events[i]["events"][0]["wildMultiplier"]) == multiplier]
            catalog = line_variant_catalog(mode, cost, multiplier)
            upper_bound = x_to_payout(cost * (8 if mode == "super_bonus" else 5))
            valid = [p for p in catalog if cost_units <= p < upper_bound]
            if valid:
                groups.append((group, catalog, valid))
        desired = [cost * 2.2, cost * 3.2] if mode == "super_bonus" else [cost * 1.6, cost * 3.2]
        target_slices = [remaining // 2, remaining - remaining // 2]
        remaining_caps = [sum(rows[i][1] for i in group) for group, _, _ in groups]
        for goal, slice_weight in zip(desired, target_slices):
            left = slice_weight
            ordered_groups = sorted(range(len(groups)), key=lambda g: remaining_caps[g], reverse=True)
            for group_index in ordered_groups:
                group, catalog, valid = groups[group_index]
                capacity = remaining_caps[group_index]
                take = min(left, capacity)
                if take <= 0:
                    continue
                payout = min(valid, key=lambda value: abs(payout_to_x(value) - goal))
                target_specs.append((payout, catalog[payout], group, take))
                left -= take
                remaining_caps[group_index] -= take
                if not left:
                    break
            if left:
                raise ValueError(f"{mode}: insufficient paytable-valid line outcomes for its cost-recovery target")
    if not target_specs:
        raise ValueError(f"{mode}: no paytable-valid outcome can reach its cost-recovery target")

    additions = []
    needed_return = 0
    for target_payout, target_boards, sources, target_weight_slice in target_specs:
        slice_remaining = target_weight_slice
        source_order = sorted(sources, key=lambda i: rows[i][2])
        board_cursor = 0
        for index in source_order:
            sim_id, weight, payout = rows[index]
            amount = min(weight, slice_remaining)
            if amount <= 0:
                continue
            rows[index] = (sim_id, weight - amount, payout)
            needed_return += amount * (target_payout - payout)
            slice_remaining -= amount
            remaining -= amount
            if mode == "unknown_bonus":
                event = copy.deepcopy(events[index]["events"][0])
                event["payoutX"] = target_payout / 100.0
                additions.append((amount, target_payout, event))
            else:
                boards = target_boards or []
                n_screens = min(6, len(boards)) if boards else 1
                base_w, extra_w = divmod(amount, n_screens)
                for s_idx in range(n_screens):
                    sw = base_w + (1 if s_idx < extra_w else 0)
                    if sw <= 0:
                        continue
                    event = copy.deepcopy(events[index]["events"][0])
                    event["board"] = copy.deepcopy(boards[(board_cursor + s_idx) % len(boards)])
                    event["result"] = "line_win"
                    event["payoutX"] = target_payout / 100.0
                    additions.append((sw, target_payout, event))
                board_cursor += n_screens
            if not slice_remaining:
                break
        if slice_remaining:
            raise ValueError(f"{mode}: insufficient losing outcome weight for its cost-recovery target")
    if remaining:
        raise ValueError(f"{mode}: insufficient losing outcome weight for its cost-recovery target")
    for weight, payout, event in additions:
        rows.append((len(rows), weight, payout))
        events.append({"id": len(events), "events": [event], "payoutMultiplier": payout})

    donors_by_mode = {"unknown_bonus": {5, 6}, "super_bonus": {5}, "pirates_chance": {5}}
    eligible = donors_by_mode[mode]
    donors = []
    for i, (_, weight, payout) in enumerate(rows):
        event = events[i]["events"][0]
        if not weight or payout <= 0 or not event.get("bonusTriggered") or event.get("scatterCount") not in eligible:
            continue
        floor = x_to_payout(bonus_payout_floor(mode, event["scatterCount"]))
        if payout > floor:
            donors.append((weight * (payout - floor), i, floor))
    donors.sort(reverse=True)
    for _, index, floor in donors:
        sim_id, weight, payout = rows[index]
        max_reduction = ((payout - floor) // 10) * 10
        reduction = min(max_reduction, int(math.ceil(needed_return / max(weight, 1) / 10) * 10))
        if reduction <= 0:
            continue
        rows[index] = (sim_id, weight, payout - reduction)
        events[index]["payoutMultiplier"] = payout - reduction
        events[index]["events"][0]["payoutX"] = (payout - reduction) / 100.0
        needed_return -= weight * reduction
        if needed_return <= 0:
            break
    if needed_return > 0:
        raise ValueError(f"{mode}: feature payout range cannot fund its cost-recovery target")

    for index, (_, _, payout) in enumerate(rows):
        event = events[index]["events"][0]
        if (
            not event.get("bonusTriggered") or payout <= 0
            or (index < len(previous_payouts) and previous_payouts[index] == payout)
        ):
            continue
        visible = rebuild_bonus_event_for_target(event, payout / 100.0)
        adjusted = x_to_payout(visible)
        sim_id, weight, _ = rows[index]
        rows[index] = (sim_id, weight, adjusted)
        events[index]["payoutMultiplier"] = adjusted
        event["payoutX"] = adjusted / 100.0


def smooth_unknown_bonus_payout_bands(
    rows: list[tuple[int, int, int]], events: list[dict]
) -> None:
    """Shift about 10% of RTP from 1,000–2,000x into cost-near bonus bands."""
    low_payout = x_to_payout(900)
    low_band_return = round(0.065 * TARGET_RTP * 250 * 100 * TOTAL_WEIGHT)
    move_needed = math.ceil(low_band_return / low_payout)
    tail_rows = sorted(
        (i for i, (_, weight, payout) in enumerate(rows)
         if weight > 0 and x_to_payout(1_000) <= payout < x_to_payout(2_000)
         and events[i]["events"][0].get("scatterCount") == 5),
        key=lambda i: rows[i][2],
    )
    additions = []
    lost_return = 0
    for index in tail_rows:
        sim_id, weight, payout = rows[index]
        amount = min(weight, move_needed)
        if amount <= 0:
            continue
        variant = copy.deepcopy(events[index]["events"][0])
        visible = rebuild_bonus_event_for_target(variant, 900.0)
        variant_payout = x_to_payout(visible)
        variant["payoutX"] = variant_payout / 100.0
        rows[index] = (sim_id, weight - amount, payout)
        additions.append((amount, variant_payout, variant))
        lost_return += amount * (payout - variant_payout)
        move_needed -= amount
        if not move_needed:
            break
    if move_needed:
        raise ValueError("unknown_bonus: not enough 1,000–2,000x five-scatter mass to smooth")
    for weight, payout, event in additions:
        rows.append((len(rows), weight, payout))
        events.append({"id": len(events), "events": [event], "payoutMultiplier": payout})

    # Reinvest the released RTP in four-scatter results just below the 250x buy
    # cost; this fills 200–500x without changing the cost-or-more frequency.
    remaining = lost_return
    donors = sorted(
        (i for i, (_, weight, payout) in enumerate(rows)
         if weight > 0 and payout < x_to_payout(250)
         and events[i]["events"][0].get("bonusTriggered")
         and events[i]["events"][0].get("scatterCount") == 4),
        key=lambda i: rows[i][2],
    )
    for index in donors:
        sim_id, weight, payout = rows[index]
        target = x_to_payout(240)
        difference = target - payout
        if difference <= 0:
            continue
        amount = min(weight, math.ceil(remaining / difference))
        variant = copy.deepcopy(events[index]["events"][0])
        visible = rebuild_bonus_event_for_target(variant, 240.0)
        variant_payout = x_to_payout(visible)
        if variant_payout >= x_to_payout(250):
            continue
        variant["payoutX"] = variant_payout / 100.0
        rows[index] = (sim_id, weight - amount, payout)
        rows.append((len(rows), amount, variant_payout))
        events.append({"id": len(events), "events": [variant], "payoutMultiplier": variant_payout})
        remaining -= amount * (variant_payout - payout)
        if remaining <= 0:
            break
    if remaining > max(1, int(TARGET_RTP * 250 * 100 * TOTAL_WEIGHT * 1e-8)):
        raise ValueError("unknown_bonus: could not reinvest band smoothing return below the buy cost")


def rebalance_cost_mode_rtp(
    cost: float,
    rows: list[tuple[int, int, int]],
    events: list[dict],
    target_weighted_units: int,
) -> None:
    """Recenter RTP by swapping weight between cost-winning rows of the same scatter class."""
    delta = target_weighted_units - sum(weight * payout for _, weight, payout in rows)
    if not delta:
        return
    direction = 1 if delta > 0 else -1
    threshold = x_to_payout(cost)
    options = []
    for source, (_, source_weight, source_payout) in enumerate(rows):
        if source_weight <= 0 or source_payout < threshold:
            continue
        source_event = events[source]["events"][0]
        source_scatter = int(source_event.get("scatterCount", 0))
        for destination, (_, _, destination_payout) in enumerate(rows):
            if source == destination or destination_payout < threshold:
                continue
            if int(events[destination]["events"][0].get("scatterCount", 0)) != source_scatter:
                continue
            difference = direction * (destination_payout - source_payout)
            if difference > 0:
                options.append((difference, source, destination))
    for difference, source, destination in sorted(options, reverse=True):
        amount = min(rows[source][1], abs(delta) // difference)
        if amount <= 0:
            continue
        source_id, source_weight, source_payout = rows[source]
        destination_id, destination_weight, destination_payout = rows[destination]
        rows[source] = (source_id, source_weight - amount, source_payout)
        rows[destination] = (destination_id, destination_weight + amount, destination_payout)
        delta = target_weighted_units - sum(weight * payout for _, weight, payout in rows)
        if abs(delta) <= max(1, int(target_weighted_units * 1e-8)):
            break
    if abs(delta) > max(1, int(target_weighted_units * 1e-8)):
        raise ValueError(f"cost-win frequency RTP recentering left an excessive residual ({delta})")


def calibrate_bonus_frame_multipliers(event: dict, booked_payout_x: float) -> float:
    """Fit a non-decreasing sequence using the published multiplier ladder."""
    frames = event.get("bonusSpinFrames") or []
    surge = event.get("wildSurge")
    included_frames = list(frames)
    if surge and surge.get("linesAwarded", 0) > 0:
        included_frames.append(surge["frame"])
    if not included_frames:
        raise ValueError("bonus outcome is missing its saved payout frames")

    coefficients = [line_total(frame["board"], 1.0, 1.0) for frame in included_frames]
    if not any(value > 0 for value in coefficients):
        raise ValueError("bonus outcome has no winning paylines to carry its booked payout")
    units_per_line = []
    for coefficient in coefficients:
        units = round(coefficient / 0.2)
        if not math.isclose(coefficient, units * 0.2, rel_tol=0, abs_tol=1e-8):
            raise ValueError(f"bonus line coefficient {coefficient:.10f} is not in 0.2x units")
        units_per_line.append(units)

    active_indices = [index for index, units in enumerate(units_per_line) if units > 0]
    base_multipliers = [int(frame["multiplier"]) for frame in included_frames]
    raw_units = sum(units_per_line[index] * base_multipliers[index] for index in active_indices)
    if raw_units <= 0:
        raise ValueError("bonus outcome has no positive line payout before multiplier calibration")

    min_units = sum(units_per_line[index] for index in active_indices)
    wanted_units = max(int(math.floor(booked_payout_x / 0.2 + 1e-8)), min_units)

    def scaled_sequence(scale: float) -> tuple[list[int], int]:
        values = [max(1, int(math.floor(value * scale + 0.5))) for value in base_multipliers]
        return values, sum(units_per_line[i] * values[i] for i in active_indices)

    low, high = 0.0, max(1.0, wanted_units / raw_units)
    while scaled_sequence(high)[1] < wanted_units:
        high *= 2
    for _ in range(80):
        middle = (low + high) / 2
        if scaled_sequence(middle)[1] < wanted_units:
            low = middle
        else:
            high = middle

    candidates = [scaled_sequence(low), scaled_sequence(high)]

    def add_monotone_suffix_steps(values: list[int], gap: int) -> list[int] | None:
        """Raise only suffixes: this preserves a non-decreasing sequence."""
        if gap == 0:
            return values
        suffix_coins = []
        for start in active_indices:
            coin = sum(units_per_line[i] for i in active_indices if i >= start)
            if coin > 0:
                suffix_coins.append((coin, start))
        reachable = [False] * (gap + 1)
        previous: list[tuple[int, int] | None] = [None] * (gap + 1)
        reachable[0] = True
        for amount in range(1, gap + 1):
            for coin, start in suffix_coins:
                if amount >= coin and reachable[amount - coin]:
                    reachable[amount] = True
                    previous[amount] = (amount - coin, start)
                    break
        if not reachable[gap]:
            return None
        adjusted = list(values)
        remainder = gap
        while remainder:
            item = previous[remainder]
            if item is None:
                return None
            remainder, start = item
            for index in range(start, len(adjusted)):
                adjusted[index] += 1
        return adjusted

    cap = 50_000 if event["scatterCount"] == 6 else 25_000
    floor = bonus_payout_floor(event.get("mode", ""), event["scatterCount"])
    min_allowed = int(math.ceil(floor / 0.2 - 1e-8))
    max_allowed = int(math.floor(cap / 0.2 + 1e-8))
    chosen: tuple[list[int], int] | None = None
    for values, total in candidates:
        if total > wanted_units:
            continue
        if total < min_allowed:
            raised = add_monotone_suffix_steps(values, min_allowed - total)
            if raised is None:
                continue
            values = raised
            total = min_allowed
        if total <= max_allowed and (chosen is None or total > chosen[1]):
            chosen = (values, total)

    exact_jackpot_values = [cap]
    is_jackpot_row = any(
        math.isclose(booked_payout_x, value, rel_tol=0, abs_tol=0.051)
        for value in exact_jackpot_values
    )
    if chosen is None:
        # A tier's minimum start can make its booked target too small for the
        # previous scaling fit. Keep the generated feature progression and let
        # its actual paylines set the authoritative round payout below.
        values = list(base_multipliers)
        chosen = (values, sum(units_per_line[i] * values[i] for i in active_indices))

    def selectable(value: int) -> int:
        value = min(cap, max(1, value))
        if value <= 10:
            return value
        # The wheel uses ten-point stops after 10x: 20x, 30x, 40x, …
        return min(cap, max(20, int(math.floor((value + 5) / 10) * 10)))

    minimum_start = (
        3 if event.get("mode") == "super_bonus" and event["scatterCount"] == 4
        else BONUS_START_MIN_BY_SCATTERS.get(event["scatterCount"], 1)
    )

    def ladder_options(value: int, radius: int) -> list[int]:
        if value <= 10:
            return [value]
        lower = max(20, (value // 10) * 10)
        upper = max(20, ((value + 9) // 10) * 10)
        options = {lower, upper}
        for offset in range(1, radius + 1):
            options.add(max(20, lower - offset * 10))
            options.add(upper + offset * 10)
        return sorted(option for option in options if option <= cap)

    if is_jackpot_row:
        # Keep the feature cap exact while restricting every stop to the
        # selectable multiplier ladder. Intermediate tiers settle naturally.
        target_units = int(round(booked_payout_x / 0.2))
        multipliers = None
        for radius in range(5):
            states: dict[tuple[int, int], list[int]] = {(minimum_start, 0): []}
            for index, value in enumerate(chosen[0]):
                options = ladder_options(value, radius)
                if index == 0:
                    options = [option for option in options if option >= minimum_start]
                next_states: dict[tuple[int, int], list[int]] = {}
                coefficient = units_per_line[index]
                for (last, total), sequence in states.items():
                    for rung in options:
                        if rung < last:
                            continue
                        new_total = total + coefficient * rung
                        if new_total <= target_units:
                            next_states.setdefault((rung, new_total), sequence + [rung])
                states = next_states
                if not states:
                    break
            multipliers = next(
                (sequence for (_, total), sequence in states.items() if total == target_units),
                None,
            )
            if multipliers is not None:
                break
        if multipliers is None:
            raise ValueError(f"could not reach the {booked_payout_x:.1f}x jackpot with selectable multiplier stops")
    else:
        previous = minimum_start
        multipliers = []
        for index, value in enumerate(chosen[0]):
            rung = selectable(value)
            if index == 0:
                rung = selectable(max(rung, minimum_start))
            rung = max(previous, rung)
            multipliers.append(rung)
            previous = rung

        # Quantizing onto the selectable stops can move a low feature result
        # below its guaranteed 5/6-scatter floor. Raise a monotone suffix by
        # the smallest available ladder step until its real paylines meet it.
        floor_units = int(math.ceil(floor / 0.2 - 1e-8))
        current_units = sum(units_per_line[i] * multipliers[i] for i in active_indices)

        def next_stop(value: int) -> int:
            if value < 10:
                return value + 1
            if value == 10:
                return 20
            return min(cap, value + 10)

        while current_units < floor_units:
            best: tuple[int, list[int], int] | None = None
            for start in active_indices:
                adjusted = list(multipliers)
                previous_stop = adjusted[start - 1] if start else minimum_start
                for index in range(start, len(adjusted)):
                    adjusted[index] = max(next_stop(adjusted[index]), previous_stop)
                    previous_stop = adjusted[index]
                new_units = sum(units_per_line[i] * adjusted[i] for i in active_indices)
                if new_units > max_allowed or new_units <= current_units:
                    continue
                candidate = (new_units - current_units, adjusted, new_units)
                if best is None or candidate[0] < best[0]:
                    best = candidate
            if best is None:
                raise ValueError(f"could not meet the {floor}x bonus floor with selectable stops")
            _, multipliers, current_units = best
    total_units = sum(units_per_line[i] * multipliers[i] for i in active_indices)

    for index, frame in enumerate(included_frames):
        frame.pop("featureAwardX", None)
        frame["multiplier"] = multipliers[index]
    if any(
        included_frames[index]["multiplier"] > included_frames[index + 1]["multiplier"]
        for index in range(len(included_frames) - 1)
    ):
        raise ValueError("bonus multiplier sequence must only rise or hold steady")
    event.pop("featureAwardX", None)
    return total_units * 0.2


def nonwinning_board(mode: str, cost: float, multiplier: float, rng: random.Random = RNG, seen_boards: set[tuple] | None = None) -> list[list[str]]:
    """Construct a visually rich dead grid mixing premiums & royals; feature_spin keeps its Wild."""
    board = make_diverse_dead_board(
        rng,
        mode=mode,
        allow_scatters=False,
        seen_boards=seen_boards,
    )
    if line_total(board, cost, multiplier) != 0:
        raise ValueError(f"{mode}: constructed non-winning board unexpectedly paid")
    return board


def board_for_outcome(mode: str, payout_x: float, max_win: int, bonus_tier: str | None = None) -> dict:
    """Build a display board + metadata that fits the payout bucket."""
    board = make_empty_board()
    scatter_count = 0
    bonus_triggered = False
    bonus_type = None
    spins = 0
    wild_mult = 1
    mystery = None
    result = "no_win"

    if mode == "unknown_bonus":
        # Six scatters unlock the 50,000x Ethereal cap; five-scatter outcomes
        # settle naturally at up to 24,988x–25,000x on the published paylines.
        result = "max_hunt" if payout_x >= 50_000 else "bonus_win"
        if bonus_tier == "ethereal" or (bonus_tier is None and payout_x >= 50_000):
            scatter_count, bonus_type, spins, wild_mult = 6, "ethereal", 10, 10
            mystery = "ETHEREAL CATACLYSM! 6 SCATTERS!"
        else:
            scatter_count = {"curse": 3, "ghost": 4, "legend": 5}.get(
                bonus_tier, 5 if payout_x >= 5_000 else 4 if payout_x >= 1_000 else 3
            )
            bonus_type = "legend" if scatter_count == 5 else "ghost" if scatter_count == 4 else "curse"
            spins = 15 if scatter_count == 5 else 12 if scatter_count == 4 else 10
            wild_mult = 5 if scatter_count == 5 else 3 if scatter_count == 4 else 2
            mystery = f"{scatter_count} SCATTERS! BONUS FEATURE AWARDED"
        force_scatters(board, scatter_count)
        bonus_triggered = True
    elif mode == "unknown_extreme" and bonus_tier:
        if bonus_tier == "ethereal":
            scatter_count, bonus_type, spins, wild_mult = 6, "ethereal", 10, 10
            mystery = "ETHEREAL CATACLYSM! 6 SCATTERS!"
            result = "max_hunt" if payout_x >= max_win else "bonus_win"
        elif bonus_tier == "hidden":
            scatter_count, bonus_type, spins, wild_mult = 5, "legend", 15, 5
            mystery = "HIDDEN BONUS UNLOCKED! 5 SCATTERS!"
            result = "bonus_win"
        else:
            # Keep premium-buy non-bonus outcomes visibly below the trigger.
            scatter_count = 0
            result = "no_win" if payout_x <= 0 else "line_win"
        if scatter_count:
            force_scatters(board, scatter_count)
            bonus_triggered = True
    elif mode == "unknown_extreme" and bonus_tier == "none":
        result = "no_win" if payout_x <= 0 else "line_win"
        if payout_x > 0:
            force_line_win(board, RNG.choices(HIGHS, weights=PREMIUM_PICK_WEIGHTS, k=1)[0], 3, add_wild=RNG.random() < 0.4)
    elif mode in ("base", "bonus_chance", "super_bonus", "pirates_chance") and bonus_tier is not None:
        scatter_by_tier = {"curse": 3, "ghost": 4, "legend": 5}
        if bonus_tier in scatter_by_tier:
            scatter_count = scatter_by_tier[bonus_tier]
            force_scatters(board, scatter_count)
            bonus_triggered = True
            bonus_type = bonus_tier
            spins = {3: 10, 4: 12, 5: 15}[scatter_count]
            wild_mult = {3: 2, 4: 3, 5: 5}[scatter_count]
            result = "bonus_win"
            mystery = f"{scatter_count} SCATTERS! BONUS FEATURE AWARDED"
        else:
            # Non-feature outcomes retain their booked win without accidental scatters.
            result = "no_win" if payout_x <= 0 else "line_win"
    elif payout_x <= 0:
        result = "no_win"
        board = make_diverse_dead_board(RNG, mode=mode)
    elif payout_x < 1:
        result = "small_win"
        sym = RNG.choices(HIGHS, weights=PREMIUM_PICK_WEIGHTS, k=1)[0] if RNG.random() < 0.72 else RNG.choice(LOWS)
        force_line_win(board, sym, 3, add_wild=RNG.random() < 0.35)
    elif payout_x < 5:
        result = "line_win"
        sym = RNG.choices(HIGHS, weights=PREMIUM_PICK_WEIGHTS, k=1)[0] if RNG.random() < 0.75 else RNG.choice(LOWS)
        force_line_win(board, sym, 3, add_wild=RNG.random() < 0.45)
        if RNG.random() < 0.25:
            board[RNG.choice((1, 2, 3))][RNG.randrange(3)] = "WILD"
            wild_mult = 2
    elif payout_x < 20:
        result = "nice_win"
        force_line_win(board, RNG.choices(HIGHS, weights=PREMIUM_PICK_WEIGHTS, k=1)[0], 4, add_wild=True)
        wild_mult = 2
    elif payout_x < 40:
        result = "solid_win"
        force_line_win(board, RNG.choices(HIGHS, weights=PREMIUM_PICK_WEIGHTS, k=1)[0], 5, add_wild=True)
        wild_mult = 3
    elif payout_x < max_win * 0.2:
        # Feature / bonus territory
        result = "bonus_win"
        if mode == "feature_spin":
            force_line_win(board, RNG.choices(HIGHS, weights=PREMIUM_PICK_WEIGHTS, k=1)[0], 4, add_wild=True)
            wild_mult = 5
        elif mode.startswith("unknown"):
            scatter_count = 5 if payout_x >= 200 else 3
            force_scatters(board, scatter_count)
            bonus_triggered = True
            bonus_type = "legend" if scatter_count >= 5 else "curse"
            spins = 15 if scatter_count >= 5 else 10
            wild_mult = 5 if scatter_count >= 5 else 2
            mystery = f"{scatter_count} SCATTERS LANDED!"
        else:
            scatter_count = 3
            force_scatters(board, 3)
            bonus_triggered = True
            bonus_type = "curse"
            spins = 10
            wild_mult = 2
    else:
        result = "max_hunt"
        scatter_count = 6 if max_win >= 50_000 and payout_x >= max_win * 0.5 else 5
        force_scatters(board, scatter_count)
        bonus_triggered = True
        bonus_type = "ethereal" if scatter_count >= 6 else "legend"
        spins = 10 if scatter_count >= 6 else 15
        wild_mult = 10 if scatter_count >= 6 else 5
        mystery = f"{'ETHEREAL CATACLYSM' if scatter_count >= 6 else 'PIRATE LEGEND'}!"

    # Feature Spin always shows at least one Wild. Choose an unoccupied cell so
    # a booked Scatter and its already-decided trigger count are never changed.
    if mode == "feature_spin" and not any("WILD" in col for col in board):
        cols = [0, 1, 2, 3, 4]
        RNG.shuffle(cols)
        for col_idx in cols:
            row_idx = next((r for r, symbol in enumerate(board[col_idx]) if symbol != "SCATTER"), None)
            if row_idx is not None:
                board[col_idx][row_idx] = "WILD"
                break

    return {
        "type": "reveal",
        "mode": mode,
        "result": result,
        "board": board,
        "scatterCount": scatter_count,
        "bonusTriggered": bonus_triggered,
        "bonusType": bonus_type,
        "bonusSpinsAwarded": spins,
        "wildMultiplier": wild_mult,
        "mysteryOutcomeText": mystery,
        "payoutX": round(payout_x, 4),
    }


BONUS_PACING_ARCS = (
    "early_fireworks",
    "rising_crescendo",
    "rollercoaster",
    "mid_surge",
    "steady_plunder",
    "late_heist",
)


def _snap_ladder(value: float, min_val: int, max_val: int) -> int:
    v = max(min_val, min(max_val, int(round(value))))
    if v <= 10:
        return v
    snapped = max(20, (v // 10) * 10)
    if snapped < min_val:
        snapped = ((min_val + 9) // 10) * 10
    return min(max_val, snapped)


def _make_rich_wild_surge_board(rng: random.Random, lines_awarded: int) -> list[list[str]]:
    """Build a visually lush Wild Surge finale board with `lines_awarded` full WILD rows."""
    if lines_awarded <= 0:
        return make_diverse_dead_board(rng)
    board = make_empty_board(rng)
    surge_rows = [0, 1, 2]
    rng.shuffle(surge_rows)
    wild_rows = set(surge_rows[:lines_awarded])
    for row in wild_rows:
        for reel in range(5):
            board[reel][row] = "WILD"
    # On remaining rows, mix premiums & royals cleanly so diagonal/V connections look exciting
    if lines_awarded < 3:
        for reel in range(5):
            for row in range(3):
                if row not in wild_rows:
                    board[reel][row] = pick_rich_symbol(rng)
    return board


def _solve_exact_units(
    rem_units: int,
    win_indices: list[int],
    multipliers: list[int],
    arc_weights: list[float],
    max_u_per_spin: int,
    rng: random.Random,
) -> dict[int, int] | None:
    """Solve exact integer units u[i] >= 1 for i in win_indices such that sum(u[i] * M[i]) == rem_units."""
    if not win_indices or rem_units <= 0:
        return None
    active_m = [multipliers[i] for i in win_indices]
    min_sum = sum(active_m)
    if min_sum > rem_units:
        return None
    g = 0
    for m in active_m:
        g = math.gcd(g, m)
    if g <= 0 or rem_units % g != 0:
        return None

    # Initialize proportional to pacing arc weights
    u: dict[int, int] = {i: 1 for i in win_indices}
    left = rem_units - min_sum
    w_sum = sum(arc_weights) or 1.0
    for i, w in zip(win_indices, arc_weights):
        m = multipliers[i]
        add = int((left * (w / w_sum)) // m)
        cap_add = max(0, max_u_per_spin - u[i])
        u[i] += min(add, cap_add)

    # Phase 1: Greedy single-spin adjustments
    for _ in range(2_000):
        delta = rem_units - sum(u[i] * multipliers[i] for i in win_indices)
        if delta == 0:
            return u
        best_move = None
        for i in win_indices:
            m = multipliers[i]
            if delta > 0 and u[i] < max_u_per_spin:
                step = min(max_u_per_spin - u[i], max(1, delta // m)) if delta >= m else 1
                new_d = abs(delta - step * m)
                if new_d < abs(delta):
                    cand = (new_d, -step * m, i, step)
                    if best_move is None or cand < best_move:
                        best_move = cand
            elif delta < 0 and u[i] > 1:
                step = min(u[i] - 1, max(1, (-delta) // m)) if (-delta) >= m else 1
                new_d = abs(delta + step * m)
                if new_d < abs(delta):
                    cand = (new_d, -step * m, i, -step)
                    if best_move is None or cand < best_move:
                        best_move = cand
        if best_move is None:
            break
        _, _, idx, step = best_move
        u[idx] += step

    # Phase 2: Exact pair-shift adjustments (M[j] - M[i]) to close any residual multiple of g
    for _ in range(1_500):
        delta = rem_units - sum(u[i] * multipliers[i] for i in win_indices)
        if delta == 0:
            return u
        # Try single-spin +1/-1 or pair-shift (+1 on j, -1 on i)
        best_pair = None
        for a in win_indices:
            for b in win_indices:
                if a == b:
                    continue
                diff = multipliers[b] - multipliers[a]
                if diff == 0:
                    continue
                if delta > 0 and diff > 0 and u[b] < max_u_per_spin and u[a] > 1:
                    new_d = abs(delta - diff)
                    if new_d < abs(delta) or (diff == g and abs(delta) < max(active_m)):
                        cand = (new_d, diff, a, b, -1, 1)
                        if best_pair is None or cand < best_pair:
                            best_pair = cand
                elif delta < 0 and diff > 0 and u[a] < max_u_per_spin and u[b] > 1:
                    new_d = abs(delta + diff)
                    if new_d < abs(delta) or (diff == g and abs(delta) < max(active_m)):
                        cand = (new_d, diff, a, b, 1, -1)
                        if best_pair is None or cand < best_pair:
                            best_pair = cand
        if best_pair is None:
            # Allow bumping a lower-multiplier spin up by 1 and higher down by 1 even if temporarily overshooting
            moved = False
            pairs = [
                (a, b) for a in win_indices for b in win_indices
                if a != b and multipliers[b] - multipliers[a] == g
            ]
            rng.shuffle(pairs)
            for a, b in pairs:
                if delta > 0 and u[b] < max_u_per_spin and u[a] > 1:
                    u[b] += 1
                    u[a] -= 1
                    moved = True
                    break
                if delta < 0 and u[a] < max_u_per_spin and u[b] > 1:
                    u[a] += 1
                    u[b] -= 1
                    moved = True
                    break
            if not moved:
                # If a spin hit u==1, trade one higher-M unit into smaller-M spins to refill headroom
                for hi in reversed(win_indices):
                    if u[hi] > 2:
                        lo = win_indices[0]
                        if multipliers[lo] < multipliers[hi]:
                            ratio = multipliers[hi] // multipliers[lo]
                            if u[lo] + ratio <= max_u_per_spin:
                                u[hi] -= 1
                                u[lo] += ratio
                                moved = True
                                break
                if not moved:
                    break
        else:
            _, _, a, b, da, db = best_pair
            u[a] += da
            u[b] += db

    delta = rem_units - sum(u[i] * multipliers[i] for i in win_indices)
    return u if delta == 0 else None


def _reconcile_frame_wilds(
    frames: list[dict],
    u_by_spin: list[int],
    target_min_wilds: int,
    target_max_wilds: int,
    forbid_5wild: bool,
    rng: random.Random,
) -> int:
    """Safely adjust non-winning cells so total WILD count falls strictly in [target_min_wilds, target_max_wilds] without changing any spin's payout."""
    total_w = sum(count_wilds(f["board"]) for f in frames)
    if target_min_wilds <= total_w <= target_max_wilds:
        return total_w

    # Need to ADD wilds without changing any frame's board_units
    if total_w < target_min_wilds:
        spin_order = list(range(len(frames)))
        rng.shuffle(spin_order)
        # Prefer adding on reel 4, then reel 3, then reel 2 on cells that keep board_units identical
        for col in (4, 3, 2, 1, 0):
            for idx in spin_order:
                if total_w >= target_min_wilds:
                    break
                board = frames[idx]["board"]
                want_u = u_by_spin[idx]
                rows = [0, 1, 2]
                rng.shuffle(rows)
                for r in rows:
                    if total_w >= target_min_wilds:
                        break
                    prev = board[col][r]
                    if prev in ("WILD", "SCATTER"):
                        continue
                    board[col][r] = "WILD"
                    if board_units(board) == want_u and not (forbid_5wild and has_five_wild_line(board)):
                        total_w += 1
                    else:
                        board[col][r] = prev

    # Need to REMOVE wilds without changing any frame's board_units
    if total_w > target_max_wilds:
        spin_order = list(range(len(frames)))
        rng.shuffle(spin_order)
        for idx in spin_order:
            if total_w <= target_max_wilds:
                break
            board = frames[idx]["board"]
            want_u = u_by_spin[idx]
            wild_cells = [(c, r) for c in range(5) for r in range(3) if board[c][r] == "WILD"]
            rng.shuffle(wild_cells)
            for c, r in wild_cells:
                if total_w <= target_max_wilds:
                    break
                candidates = list(REGULAR_SYMBOLS)
                rng.shuffle(candidates)
                for sym in candidates:
                    board[c][r] = sym
                    if board_units(board) == want_u:
                        total_w -= 1
                        break
                else:
                    board[c][r] = "WILD"

    return total_w


def make_rich_bonus_sequence(
    mode: str,
    bonus_type: str,
    scatter_count: int,
    initial_spins: int,
    target_x: float,
    rng: random.Random = FRAME_RNG,
    *,
    arc_index: int | None = None,
) -> tuple[list[dict], dict, float]:
    """Build a premium-rich, zero-repetition bonus round hitting target_x exactly on selectable multiplier stops."""
    minimum_start = (
        3 if mode == "super_bonus" and scatter_count == 4
        else BONUS_START_MIN_BY_SCATTERS.get(scatter_count, 1)
    )
    cap = 50_000 if scatter_count == 6 else 25_000
    floor = bonus_payout_floor(mode, scatter_count)
    floor_units = int(math.ceil(floor / 0.2 - 1e-8))
    cap_units = int(math.floor(cap / 0.2 + 1e-8))
    raw_target = min(cap_units, max(floor_units, int(round(target_x / 0.2))))

    gcd_step = 10 if minimum_start >= 10 else 1
    if gcd_step == 10:
        lo10 = ((floor_units + 9) // 10) * 10
        hi10 = (cap_units // 10) * 10
        target_units = min(hi10, max(lo10, int(round(raw_target / 10)) * 10))
    else:
        target_units = raw_target

    wilds_per_line = (
        5 if bonus_type == "legend" and mode in {"unknown_bonus", "super_bonus", "pirates_chance"}
        else WILD_SURGE_WILDS_PER_LINE[bonus_type]
    )
    forbid_5wild = (bonus_type == "ethereal" or scatter_count == 6)

    for attempt in range(32):
        arc = BONUS_PACING_ARCS[(arc_index + attempt) % len(BONUS_PACING_ARCS)] if arc_index is not None else rng.choice(BONUS_PACING_ARCS)

        # Optional retrigger (+3 spins for 2 scatters, +5 spins for 3 scatters) when budget allows
        extra_spins = 0
        retrigger_spin = -1
        retrigger_scatters_cnt = 0
        if attempt < 10 and target_units >= minimum_start * 28 and rng.random() < 0.14:
            if rng.random() < 0.25:
                retrigger_scatters_cnt, extra_spins = 3, 5
            else:
                retrigger_scatters_cnt, extra_spins = 2, 3
            retrigger_spin = rng.randrange(1, max(2, initial_spins - 1))
        total_spins = initial_spins + extra_spins

        # Choose planned Wild Surge rows (0..3) compatible with both target_units and Wild collection capacity
        max_collectable_rows = min(WILD_SURGE_MAX_LINES, (total_spins * 4) // wilds_per_line)
        if attempt >= 16:
            planned_surge_rows = 0
        elif bonus_type == "curse":
            if target_units >= 320 and max_collectable_rows >= 2 and rng.random() < 0.25:
                planned_surge_rows = 2
            elif target_units >= 120 and max_collectable_rows >= 1 and rng.random() < 0.55:
                planned_surge_rows = 1
            else:
                planned_surge_rows = 0
        elif bonus_type == "ghost":
            if target_units >= 2_800 and max_collectable_rows >= 2 and rng.random() < 0.28:
                planned_surge_rows = 2
            elif target_units >= 1_200 and max_collectable_rows >= 1 and rng.random() < 0.52:
                planned_surge_rows = 1
            else:
                planned_surge_rows = 0
        elif bonus_type == "legend":
            if target_units >= 60_000 and max_collectable_rows >= 3 and rng.random() < 0.25:
                planned_surge_rows = 3
            elif target_units >= 10_000 and max_collectable_rows >= 2 and rng.random() < 0.40:
                planned_surge_rows = 2
            elif target_units >= 3_000 and max_collectable_rows >= 1 and rng.random() < 0.65:
                planned_surge_rows = 1
            else:
                planned_surge_rows = 0
        else:  # ethereal (6-scatter, >= 8,000x)
            if target_units >= 110_000 and max_collectable_rows >= 3 and rng.random() < 0.30:
                planned_surge_rows = 3
            elif target_units >= 50_000 and max_collectable_rows >= 2 and rng.random() < 0.45:
                planned_surge_rows = 2
            elif max_collectable_rows >= 1 and rng.random() < 0.70:
                planned_surge_rows = 1
            else:
                planned_surge_rows = 0

        # Decide number of winning spins & indices shaped by pacing arc
        max_possible_wins = max(1, min(total_spins - 2 if total_spins >= 6 else total_spins, target_units // minimum_start))
        if max_possible_wins <= 4:
            num_wins = max_possible_wins
        else:
            lo_w = max(5, int(round(total_spins * 0.56)))
            hi_w = min(max_possible_wins, max(lo_w, int(round(total_spins * 0.80))))
            num_wins = rng.randint(lo_w, hi_w) if lo_w <= hi_w else max_possible_wins

        # Build arc priority weights across all spin positions 0..total_spins-1
        pos_weights: list[float] = []
        for idx in range(total_spins):
            t = idx / max(1, total_spins - 1)
            if arc == "early_fireworks":
                w = 2.6 - 1.5 * t
            elif arc == "rising_crescendo":
                w = 0.7 + 2.4 * (t ** 1.4)
            elif arc == "rollercoaster":
                w = 2.1 if idx % 2 == 0 else 0.75
            elif arc == "mid_surge":
                w = 0.8 + 2.2 * math.exp(-((t - 0.52) ** 2) / 0.08)
            elif arc == "late_heist":
                w = 0.65 + (2.9 if t >= 0.65 else 0.4 * t)
            else:  # steady_plunder
                w = 1.2 + 0.6 * t
            pos_weights.append(w * rng.uniform(0.82, 1.22))

        # Select win_indices: always ensure early index (for low-M exact reachability) + arc-favored indices
        pool_idxs = list(range(total_spins))
        chosen_wins: set[int] = {0} if num_wins >= 2 else set()
        if num_wins >= 3 and arc in ("rising_crescendo", "late_heist"):
            chosen_wins.add(total_spins - 1)
        if num_wins >= 3 and arc == "early_fireworks":
            chosen_wins.add(1)
        while len(chosen_wins) < num_wins:
            rem_pool = [i for i in pool_idxs if i not in chosen_wins]
            rem_w = [pos_weights[i] for i in rem_pool]
            pick = rng.choices(rem_pool, weights=rem_w, k=1)[0]
            chosen_wins.add(pick)
        win_indices = sorted(chosen_wins)
        arc_win_weights = [pos_weights[i] for i in win_indices]

        # Target realistic base-unit scale per winning spin
        avg_u_map = {"curse": 3.4, "ghost": 4.2, "legend": 8.0, "ethereal": 12.0}
        avg_u = avg_u_map.get(bonus_type, 4.0) * rng.uniform(0.75, 1.35)
        max_u_per_spin = 24 if bonus_type in ("curse", "ghost") else 52
        est_surge_u = {0: 0, 1: 22, 2: 75, 3: 240}[planned_surge_rows]

        # Build selectable monotonic multiplier progression M[0..total_spins-1]
        est_avg_m = target_units / max(1.0, num_wins * avg_u + est_surge_u)
        if minimum_start == 1 and target_units < 70:
            start_m = 1
            end_m = _snap_ladder(max(1.0, min(6.0, est_avg_m * 1.5)), 1, 8)
        elif minimum_start == 1:
            start_m = _snap_ladder(max(1.0, min(est_avg_m * 0.55, 10.0)), 1, 10)
            end_m = _snap_ladder(max(start_m, est_avg_m * 1.65), start_m, min(cap, 80))
        elif minimum_start == 3:
            start_m = 3 if target_units < 400 else _snap_ladder(max(3.0, est_avg_m * 0.55), 3, 20)
            end_m = _snap_ladder(max(start_m + 1, est_avg_m * 1.6), start_m, min(cap, 100))
        else:
            # 4-scatter (min 10), 5-scatter (min 20), 6-scatter (min 50)
            low_frac = 0.14 if (bonus_type == "ethereal" and target_units <= 55_000) else 0.35
            start_m = _snap_ladder(max(float(minimum_start), est_avg_m * rng.uniform(low_frac, 0.65)), minimum_start, cap)
            end_m = _snap_ladder(max(float(start_m), est_avg_m * rng.uniform(1.35, 2.05)), start_m, cap)

        # Keep early rung modest enough for exact Bezout adjustment without blowing up units
        if gcd_step == 10 and start_m > minimum_start and target_units < start_m * 60:
            start_m = minimum_start

        multipliers: list[int] = []
        prev_m = start_m
        for idx in range(total_spins):
            t = idx / max(1, total_spins - 1)
            if arc == "early_fireworks":
                frac = min(1.0, t * 1.5)
            elif arc == "late_heist":
                frac = t ** 1.8
            elif arc == "mid_surge":
                frac = min(1.0, max(0.0, (t - 0.15) * 1.3))
            else:
                frac = t
            val = start_m + (end_m - start_m) * frac
            m_val = max(prev_m, _snap_ladder(val, minimum_start, cap))
            multipliers.append(m_val)
            prev_m = m_val

        # Ensure gcd of active multipliers divides target_units!
        active_gcd = 0
        for i in win_indices:
            active_gcd = math.gcd(active_gcd, multipliers[i])
        if active_gcd > gcd_step and target_units % active_gcd != 0:
            if gcd_step == 1:
                # Set spin 0 to minimum_start (1 or 3); if 3, ensure at least one 4
                multipliers[0] = minimum_start
                if minimum_start == 3 and len(win_indices) >= 2:
                    k_idx = win_indices[1]
                    if all(multipliers[i] % 3 == 0 for i in win_indices):
                        for j in range(k_idx, total_spins):
                            multipliers[j] = max(multipliers[j], 4)
            else:
                # Raise a suffix starting at win_indices[1] (or last) by +10 so gcd(m, m+10) == 10!
                if len(win_indices) >= 2:
                    split_at = win_indices[len(win_indices) // 2]
                    base_val = multipliers[split_at]
                    bump_to = min(cap, base_val + 10)
                    for j in range(split_at, total_spins):
                        multipliers[j] = max(multipliers[j], bump_to)
                        if multipliers[j] == base_val:
                            multipliers[j] = bump_to

        # Build Wild Surge board FIRST so we know its exact units
        surge_board: list[list[str]] | None = None
        surge_units = 0
        if planned_surge_rows > 0:
            for _ in range(12):
                cand_surge = _make_rich_wild_surge_board(rng, planned_surge_rows)
                su = board_units(cand_surge)
                rem_check = target_units - su * multipliers[-1]
                if rem_check >= sum(multipliers[i] for i in win_indices) * 2 and su * multipliers[-1] <= target_units * 0.58:
                    surge_board = cand_surge
                    surge_units = su
                    break
            if surge_board is None:
                # Try reducing planned_surge_rows to 1, else 0
                if planned_surge_rows > 1:
                    cand_surge = _make_rich_wild_surge_board(rng, 1)
                    su = board_units(cand_surge)
                    rem_check = target_units - su * multipliers[-1]
                    if rem_check >= sum(multipliers[i] for i in win_indices) * 2 and su * multipliers[-1] <= target_units * 0.58:
                        planned_surge_rows = 1
                        surge_board = cand_surge
                        surge_units = su
                    else:
                        planned_surge_rows = 0
                else:
                    planned_surge_rows = 0

        rem_units = target_units - surge_units * multipliers[-1]
        if rem_units < sum(multipliers[i] for i in win_indices):
            # Lower multipliers gently toward minimum_start, preserving a gentle rise when budget allows
            multipliers = [minimum_start] * total_spins
            step_bump = 10 if gcd_step == 10 else 1
            if len(win_indices) >= 2:
                half_idx = win_indices[len(win_indices) // 2]
                bumped = [minimum_start if j < half_idx else min(cap, minimum_start + step_bump) for j in range(total_spins)]
                if sum(bumped[i] for i in win_indices) <= target_units:
                    multipliers = bumped
            if gcd_step == 1 and minimum_start == 3 and target_units % 3 != 0 and len(win_indices) >= 2:
                for j in range(win_indices[-1], total_spins):
                    multipliers[j] = max(multipliers[j], 4)
            if gcd_step == 10 and minimum_start > 10 and target_units % minimum_start != 0 and len(win_indices) >= 2:
                for j in range(win_indices[-1], total_spins):
                    multipliers[j] = max(multipliers[j], minimum_start + 10)
            planned_surge_rows = 0
            surge_board = None
            surge_units = 0
            rem_units = target_units

        # Check if max_u_per_spin is large enough for rem_units; if not, scale multipliers up
        cap_sum = sum(max_u_per_spin * multipliers[i] for i in win_indices)
        if cap_sum < rem_units:
            scale_up = (rem_units / max(1, cap_sum)) * 1.4
            prev_m = minimum_start
            new_m = []
            for m in multipliers:
                nm = max(prev_m, _snap_ladder(m * scale_up, minimum_start, cap))
                new_m.append(nm)
                prev_m = nm
            # Keep exact gcd_step reachability
            if gcd_step == 10 and len(win_indices) >= 2:
                ag = 0
                for i in win_indices:
                    ag = math.gcd(ag, new_m[i])
                if ag > 10 and rem_units % ag != 0:
                    s_at = win_indices[1]
                    bv = new_m[s_at]
                    for j in range(s_at, total_spins):
                        if new_m[j] == bv:
                            new_m[j] = min(cap, bv + 10)
                        else:
                            new_m[j] = max(new_m[j], min(cap, bv + 10))
            multipliers = new_m
            if planned_surge_rows > 0:
                rem_units = target_units - surge_units * multipliers[-1]
                if rem_units < sum(multipliers[i] for i in win_indices):
                    planned_surge_rows = 0
                    surge_board = None
                    surge_units = 0
                    rem_units = target_units

        solved = _solve_exact_units(rem_units, win_indices, multipliers, arc_win_weights, max_u_per_spin, rng)
        if solved is None:
            continue

        # Plan per-frame WILD targets to match planned_surge_rows exactly!
        if planned_surge_rows == 0:
            w_min_total = min(2, wilds_per_line - 1)
            w_max_total = wilds_per_line - 1
            desired_wilds = rng.randint(w_min_total, min(w_max_total, max(w_min_total, total_spins // 2 + 2)))
        else:
            w_min_total = planned_surge_rows * wilds_per_line
            w_max_total = (planned_surge_rows + 1) * wilds_per_line - 1
            desired_wilds = rng.randint(w_min_total, min(w_max_total, w_min_total + min(4, wilds_per_line - 1)))

        # Distribute desired_wilds across spins (preferring winning spins for premium WILD substitutions)
        w_need = [0] * total_spins
        left_w = desired_wilds
        w_order = list(win_indices) + [i for i in range(total_spins) if i not in solved]
        rng.shuffle(w_order[: len(win_indices)])
        round_cap = 1
        while left_w > 0 and round_cap <= 4:
            for idx in w_order:
                if left_w <= 0:
                    break
                if w_need[idx] < round_cap:
                    w_need[idx] += 1
                    left_w -= 1
            round_cap += 1

        # Construct all frames with ZERO repetition and strong premium ratio (~85%+, >= 65% floor)!
        used_boards: set[tuple] = set()
        used_lines: set[int] = set()
        used_sigs: set[tuple[int, str, int]] = set()
        recent_symbols: list[str] = []
        prem_order = list(HIGHS)
        rng.shuffle(prem_order)
        prem_rot = 0
        frames: list[dict] = []
        u_by_spin: list[int] = [solved.get(i, 0) for i in range(total_spins)]
        min_prem_needed = max(1, math.ceil(len(win_indices) * 0.72))
        prem_count = 0
        win_seen = 0
        build_ok = True

        for i in range(total_spins):
            retrig_sc = retrigger_scatters_cnt if i == retrigger_spin else 0
            retrig_sp = extra_spins if i == retrigger_spin else 0
            u_val = u_by_spin[i]
            if u_val <= 0:
                board = make_diverse_dead_board(
                    rng,
                    mode=mode if mode != "feature_spin" else "base",
                    allow_scatters=(retrig_sc == 0),
                    retrigger_scatters=retrig_sc,
                    wild_count=w_need[i],
                    seen_boards=used_boards,
                )
            else:
                remaining_wins = len(win_indices) - win_seen
                must_prem = (prem_count + remaining_wins <= min_prem_needed) or (prem_count < min(3, len(win_indices)))
                prefer_prem = True if (must_prem or rng.random() < 0.85) else False
                pref_sym = prem_order[prem_rot % len(prem_order)] if prefer_prem else None
                if prefer_prem:
                    prem_rot += 1
                win_seen += 1
                max_w_frame = max(w_need[i], min(3, max(0, w_max_total - sum(w_need[j] for j in range(i + 1, total_spins)))))
                board = build_exact_unit_board(
                    rng,
                    u_val,
                    prefer_premium=prefer_prem,
                    preferred_symbol=pref_sym,
                    min_wilds=w_need[i],
                    max_wilds=max(w_need[i], max_w_frame),
                    retrigger_scatters=retrig_sc,
                    used_lines=used_lines,
                    used_sigs=used_sigs,
                    used_boards=used_boards,
                    recent_symbols=recent_symbols,
                    forbid_5wild=forbid_5wild,
                    allow_relax_sigs=False,
                )
                if board is None:
                    build_ok = False
                    break
                hits = eval_line_hits(board)
                if any(h[1] in HIGHS_SET or h[1] == "WILD" for h in hits):
                    prem_count += 1
                for h in hits:
                    used_lines.add(h[0])
                    used_sigs.add((h[0], h[1], h[2]))
                if len(used_lines) >= 18:
                    used_lines.clear()
                if hits:
                    recent_symbols.append(hits[0][1])

            used_boards.add(board_key(board))
            frames.append({
                "board": board,
                "multiplier": multipliers[i],
                "retriggerSpins": retrig_sp,
            })

        if not build_ok or prem_count < max(1, math.ceil(len(win_indices) * 0.65)):
            continue

        # Reconcile total Wilds strictly inside [w_min_total, w_max_total]
        actual_wilds = _reconcile_frame_wilds(
            frames, u_by_spin, w_min_total, w_max_total, forbid_5wild, rng
        )
        actual_lines_awarded = min(WILD_SURGE_MAX_LINES, actual_wilds // wilds_per_line)
        if actual_lines_awarded != planned_surge_rows:
            continue

        final_surge_board = surge_board if planned_surge_rows > 0 and surge_board is not None else make_diverse_dead_board(rng, seen_boards=used_boards)
        wild_surge = {
            "wildCount": actual_wilds,
            "wildsPerLine": wilds_per_line,
            "linesAwarded": actual_lines_awarded,
            "frame": {
                "board": final_surge_board,
                "multiplier": multipliers[-1],
                "retriggerSpins": 0,
            },
        }

        visible_total = sum(line_total(f["board"], 1.0, f["multiplier"]) for f in frames)
        if actual_lines_awarded > 0:
            visible_total += line_total(wild_surge["frame"]["board"], 1.0, wild_surge["frame"]["multiplier"])

        if math.isclose(visible_total, target_units * 0.2, rel_tol=0, abs_tol=1e-7):
            return frames, wild_surge, target_units * 0.2

    raise ValueError(
        f"{mode}/{bonus_type} (sc={scatter_count}): could not build rich bonus sequence for {target_x:.2f}x"
    )


def rebuild_bonus_event_for_target(
    event: dict,
    target_x: float,
    rng: random.Random = FRAME_RNG,
    *,
    arc_index: int | None = None,
) -> float:
    """Populate event['bonusSpinFrames'] and event['wildSurge'] cleanly for target_x and return exact visible_x."""
    frames, surge, visible_x = make_rich_bonus_sequence(
        event.get("mode", "base"),
        event["bonusType"],
        int(event["scatterCount"]),
        int(event["bonusSpinsAwarded"]),
        target_x,
        rng,
        arc_index=arc_index,
    )
    event["bonusSpinFrames"] = frames
    event["wildSurge"] = surge
    event.pop("featureAwardX", None)
    return visible_x


def make_bonus_spin_frames(
    bonus_type: str,
    initial_spins: int,
    mode: str = "base",
    target_x: float | None = None,
) -> list[dict]:
    """Precalculate a rich, zero-repetition visible bonus sequence."""
    scatter_by_type = {"curse": 3, "ghost": 4, "legend": 5, "ethereal": 6}
    sc = scatter_by_type.get(bonus_type, 3)
    default_x = {"curse": 32.0, "ghost": 240.0, "legend": 2_200.0, "ethereal": 12_000.0}.get(bonus_type, 30.0)
    frames, _, _ = make_rich_bonus_sequence(
        mode, bonus_type, sc, initial_spins, target_x if target_x is not None else default_x, FRAME_RNG
    )
    return frames


def make_wild_surge(bonus_type: str, frames: list[dict], mode: str = "base") -> dict:
    """Precompute a bonus-end Wild board from Wilds revealed during free spins."""
    wild_count = sum(
        symbol == "WILD"
        for frame in frames
        for reel in frame["board"]
        for symbol in reel
    )
    wilds_per_line = 5 if bonus_type == "legend" and mode in {
        "unknown_bonus", "super_bonus", "pirates_chance"
    } else WILD_SURGE_WILDS_PER_LINE[bonus_type]
    lines_awarded = min(WILD_SURGE_MAX_LINES, wild_count // wilds_per_line)
    board = _make_rich_wild_surge_board(FRAME_RNG, lines_awarded)
    return {
        "wildCount": wild_count,
        "wildsPerLine": wilds_per_line,
        "linesAwarded": lines_awarded,
        "frame": {
            "board": board,
            "multiplier": frames[-1]["multiplier"] if frames else 1,
            "retriggerSpins": 0,
        },
    }


def allocate_weights(probs: list[float]) -> list[int]:
    """Convert probabilities to integer weights that sum exactly to TOTAL_WEIGHT."""
    raw = [p * TOTAL_WEIGHT for p in probs]
    weights = [int(math.floor(v)) for v in raw]
    # Put integer rounding drift into the largest bucket, never into a no-win
    # row when a mode is designed to have a guaranteed feature.
    drift = TOTAL_WEIGHT - sum(weights)
    weights[max(range(len(weights)), key=weights.__getitem__)] += drift
    if any(w < 0 for w in weights):
        raise ValueError("Negative weight after allocation")
    return weights


def build_curve(cost: float, max_win: int, hit_rate: float, mode_name: str) -> list[tuple[float, float]]:
    """
    Return [(payout_x, probability), ...] including the 0x bucket.
    Designed so:
      • hit rate ≈ hit_rate
      • RTP ≈ 0.965 * cost  (absolute base-bet multiples)
      • ≥10% of RTP comes from wins < 40×cost
      • average of top 0.1% outcomes ≤ 700×cost
    """
    target_return = TARGET_RTP * cost  # absolute x of base bet
    threshold_40 = 40.0 * cost

    # Win shape in *absolute* base-bet multiples, as fractions of hit mass.
    # Tuned for a lively mid-volatility pirate slot.
    if mode_name == "base":
        # Make the base game less punishing: frequent small/medium returns,
        # while leaving the shared payline table and jackpot ladder unchanged.
        shape = [
            (0.5, 0.10),
            (1.0, 0.30),
            (1.5, 0.30),
            (2.5, 0.20),
            (4.58, 0.10),
        ]
    elif mode_name == "bonus_chance":
        # Bonus Chance (5x): reduce 1x/2x sub-cost churn; solid hits and exciting features
        shape = [
            (2.5, 0.20),
            (5.0, 0.25),
            (7.5, 0.20),
            (10.0, 0.15),
            (15.0, 0.10),
            (25.0, 0.05),
            (40.0, 0.03),
            (80.0, 0.015),
            (150.0, 0.005),
        ]
    elif cost <= 2:
        # base / bonus_chance — lots of small line wins
        shape = [
            (0.25, 0.22),
            (0.50, 0.16),
            (1.00, 0.14),
            (2.00, 0.12),
            (3.50, 0.08),
            (5.00, 0.06),
            (8.00, 0.05),
            (12.0, 0.04),
            (20.0, 0.03),
            (30.0, 0.025),
            (50.0, 0.02),
            (80.0, 0.015),
            (150.0, 0.012),
            (300.0, 0.008),
            (600.0, 0.005),
            (1200.0, 0.003),
            (2500.0, 0.0015),
            (5000.0, 0.0008),
            (10000.0, 0.0004),
            (min(max_win, 25000), 0.0003),
        ]
    elif cost <= 10:
        # super_bonus / feature_spin
        shape = [
            (cost * 0.3, 0.18),
            (cost * 0.6, 0.15),
            (cost * 1.0, 0.14),
            (cost * 1.5, 0.12),
            (cost * 2.5, 0.10),
            (cost * 4.0, 0.08),
            (cost * 6.0, 0.06),
            (cost * 10.0, 0.05),
            (cost * 15.0, 0.04),
            (cost * 25.0, 0.03),
            (cost * 40.0, 0.02),
            (cost * 70.0, 0.015),
            (cost * 120.0, 0.01),
            (cost * 250.0, 0.006),
            (cost * 500.0, 0.003),
            (min(max_win, cost * 2000), 0.001),
            (min(max_win, 25000), 0.0005),
        ]
    elif cost <= 50:
        # pirates_chance
        shape = [
            (cost * 0.4, 0.16),
            (cost * 0.8, 0.14),
            (cost * 1.2, 0.13),
            (cost * 2.0, 0.12),
            (cost * 3.0, 0.10),
            (cost * 5.0, 0.09),
            (cost * 8.0, 0.07),
            (cost * 12.0, 0.06),
            (cost * 20.0, 0.05),
            (cost * 35.0, 0.035),
            (cost * 60.0, 0.02),
            (cost * 100.0, 0.012),
            (cost * 200.0, 0.007),
            (min(max_win, cost * 500), 0.004),
            (min(max_win, 25000), 0.002),
        ]
    else:
        # unknown buys — mostly feature outcomes, still some dead / small
        shape = [
            (cost * 0.2, 0.10),
            (cost * 0.5, 0.12),
            (cost * 0.9, 0.14),
            (cost * 1.2, 0.16),
            (cost * 1.8, 0.14),
            (cost * 2.5, 0.10),
            (cost * 4.0, 0.08),
            (cost * 6.0, 0.06),
            (cost * 10.0, 0.04),
            (cost * 18.0, 0.025),
            (cost * 30.0, 0.015),
            (cost * 50.0, 0.01),
            (cost * 80.0, 0.006),
            (min(max_win, cost * 120), 0.003),
            (min(max_win, 50000), 0.001),
        ]

    # Normalize shape, apply hit_rate, clamp payouts
    shape = [(min(px, max_win), max(w, 0.0)) for px, w in shape if px > 0]
    shape_sum = sum(w for _, w in shape)
    shape = [(px, w / shape_sum) for px, w in shape]

    win_probs = [(px, share * hit_rate) for px, share in shape]
    # Scale win probs so expected return matches target RTP
    raw_return = sum(px * p for px, p in win_probs)
    if raw_return <= 0:
        raise ValueError("Invalid curve return")
    scale = target_return / raw_return
    # Scaling payouts keeps probabilities (hit rate) intact
    # SDK lookup tables require every non-zero payout to be at least 10
    # hundredths of a base bet (0.10x). Keep probability mass intact, then the
    # RTP nudge below funds the minimum from the largest compatible bucket.
    win_probs = [(max(0.1, min(px * scale, max_win)), p) for px, p in win_probs]

    # If scaling blew past max_win too often, trim and re-normalize return via hit mass
    actual_return = sum(px * p for px, p in win_probs)
    if actual_return < target_return * 0.98:
        # Boost mid buckets slightly by raising hit rate
        boost = target_return / actual_return
        new_hit = min(0.95, hit_rate * boost)
        ratio = new_hit / hit_rate
        win_probs = [(px, p * ratio) for px, p in win_probs]
        hit_rate = new_hit

    no_win_p = 1.0 - sum(p for _, p in win_probs)
    if no_win_p < 0.02 and cost != 250.0:
        # Extremely high hit modes (unknown_bonus) can sit near always-on features
        # Rebalance lightly toward no-win while preserving RTP via payout bump
        deficit = 0.05 - no_win_p
        win_probs = [(px, p * (1.0 - deficit / max(sum(p for _, p in win_probs), 1e-12))) for px, p in win_probs]
        no_win_p = 1.0 - sum(p for _, p in win_probs)

    curve = [(0.0, no_win_p)] + win_probs

    # Final RTP nudge on the largest non-zero bucket
    current = sum(px * p for px, p in curve)
    if abs(current - target_return) > 1e-6:
        # adjust top non-max bucket payout
        for i in range(len(curve) - 2, 0, -1):
            px, p = curve[i]
            if p <= 0:
                continue
            needed = target_return - (current - px * p)
            new_px = max(0.1, needed / p)
            if new_px <= max_win:
                curve[i] = (new_px, p)
                break

    return curve


def risk_report(curve: list[tuple[float, float]], cost: float) -> dict:
    """Approximate Stake risk metrics from the discrete curve."""
    rtp = sum(px * p for px, p in curve)
    mean = rtp
    second = sum((px**2) * p for px, p in curve)
    variance = max(0.0, second - mean**2)
    std = math.sqrt(variance)
    vol = std / cost  # relative to cost

    # RTP from ≥ 40× cost
    thr = 40.0 * cost
    rtp_40 = sum(px * p for px, p in curve if px >= thr)
    share_40 = rtp_40 / rtp if rtp > 0 else 0.0
    rtp_10k = sum(px * p for px, p in curve if px >= 10_000)
    share_10k = rtp_10k / rtp if rtp > 0 else 0.0

    # CVaR of worst (largest) 0.1% of rounds, relative to cost
    tail_mass = 0.001
    remaining = tail_mass
    ordered = sorted(curve, key=lambda t: t[0], reverse=True)
    cvar_sum = 0.0
    for px, p in ordered:
        if remaining <= 0:
            break
        take = min(p, remaining)
        cvar_sum += px * take
        remaining -= take
    cvar_abs = cvar_sum / tail_mass
    cvar_rel = cvar_abs / cost

    def hit_odds(threshold: float) -> float:
        p = sum(prob for px, prob in curve if px >= threshold)
        return (1.0 / p) if p > 0 else float("inf")

    hit = sum(p for px, p in curve if px > 0)
    # Stake big-win frequency caps (most-frequent allowed)
    odds_5k = hit_odds(5_000)
    odds_10k = hit_odds(10_000)
    odds_25k = hit_odds(25_000)
    odds_50k = hit_odds(50_000)
    return {
        "rtp": rtp / cost,
        "hit_rate": hit,
        "volatility": vol,
        "cvar_rel": cvar_rel,
        "rtp_from_40x_cost": share_40,
        "rtp_from_10k": share_10k,
        "odds_5k": odds_5k,
        "odds_10k": odds_10k,
        "odds_25k": odds_25k,
        "odds_50k": odds_50k,
        "pass_cvar": cvar_rel <= 700.0,
        "pass_tail": share_40 <= 0.90 and share_10k <= 0.80,
        "pass_vol": vol <= 60.0,
        # Limits are "1 in N" minimum spacing — rarer (higher N) always OK
        "pass_bigwin": (
            odds_5k >= 20
            and odds_10k >= 100
            and odds_25k >= 200
            and odds_50k >= 1_000
        ),
    }


def jackpot_ladder(name: str, max_win: int) -> list[tuple[float, float]]:
    """
    Real jackpot odds — exciting, but inside Stake big-win caps:
      5k ≥ 1/20, 10k ≥ 1/100, 25k ≥ 1/200, 50k ≥ 1/1000
    """
    if max_win >= 50_000:
        if name == "unknown_extreme":
            # Premium buy: max feels achievable
            return [
                (12_500, 1 / 900),
                (25_000, 1 / 2_500),
                (35_000, 1 / 4_500),
                (50_000, 1 / 7_500),
            ]
        # unknown_bonus
        return [
            (12_500, 1 / 2_500),
            (25_000, 1 / 4_000),
            (35_000, 1 / 8_000),
            (50_000, 1 / 5_000),
        ]
    # Standard 25,000x modes
    ladders = {
        "bonus_chance": [
            (5_000, 1 / 75_000),
            (10_000, 1 / 225_000),
            (25_000, 1 / 200_000),
        ],
        "base": [
            (5_000, 1 / 50_000),
            (10_000, 1 / 150_000),
            (25_000, 1 / 200_000),
        ],
        "super_bonus": [
            (5_000, 1 / 18_000),
            (10_000, 1 / 55_000),
            (25_000, 1 / 160_000),
        ],
        "pirates_chance": [
            (5_000, 1 / 10_000),
            (10_000, 1 / 35_000),
            (25_000, 1 / 90_000),
        ],
        "feature_spin": [
            (5_000, 1 / 12_000),
            (10_000, 1 / 40_000),
            (25_000, 1 / 110_000),
        ],
    }
    return ladders.get(
        name,
        [(5_000, 1 / 25_000), (10_000, 1 / 80_000), (25_000, 1 / 250_000)],
    )


def inject_jackpots(
    curve: list[tuple[float, float]],
    ladder: list[tuple[float, float]],
    cost: float,
    max_win: int,
) -> list[tuple[float, float]]:
    """
    Pin exact high-tier payouts with real odds.
    Fund them by trimming mid-tier win mass (keeps hit-rate feel, preserves RTP).
    """
    # Replace near-max placeholders with the minimum payable unit instead of
    # discarding their probability mass. The explicit ladder below owns the
    # published jackpot odds; dropping placeholder mass silently crushed hit rate.
    existing: dict[float, float] = {}
    for px, p in curve:
        mapped_px = px if px < max_win * 0.9 else 0.1
        existing[mapped_px] = existing.get(mapped_px, 0.0) + p

    add_p = sum(p for _, p in ladder)
    add_rtp = sum(px * p for px, p in ladder)

    # Steal probability from no-win first (keeps more winning feel), then small wins
    remaining_p = add_p
    remaining_rtp = add_rtp
    new_curve: list[tuple[float, float]] = []
    for px, p in sorted(existing.items()):
        if remaining_p <= 0:
            new_curve.append((px, p))
            continue
        if px == 0.0:
            take = min(p * 0.15, remaining_p)  # don't gut the dead-spin mass
            new_curve.append((px, p - take))
            remaining_p -= take
            continue
        # Trim mid wins (2x–200x cost) to fund jackpots
        if 2.0 * cost <= px <= 200.0 * cost and remaining_rtp > 0:
            take_rtp = min(px * p * 0.35, remaining_rtp)
            take_p = take_rtp / px if px > 0 else 0.0
            take_p = min(take_p, p * 0.35, remaining_p)
            new_curve.append((px, p - take_p))
            remaining_p -= take_p
            remaining_rtp -= take_p * px
        else:
            new_curve.append((px, p))

    # If still short on probability, pull more from no-win
    if remaining_p > 1e-15:
        for i, (px, p) in enumerate(new_curve):
            if px == 0.0 and p > remaining_p:
                new_curve[i] = (0.0, p - remaining_p)
                remaining_p = 0.0
                break

    jackpot_px = {float(px) for px, _ in ladder}
    for px, p in ladder:
        new_curve.append((float(px), p))

    # Renormalize tiny float drift on no-win
    total_p = sum(p for _, p in new_curve)
    if abs(total_p - 1.0) > 1e-12:
        for i, (px, p) in enumerate(new_curve):
            if px == 0.0:
                new_curve[i] = (0.0, max(0.0, p + (1.0 - total_p)))
                break

    # Force RTP back to target by scaling non-jackpot win payouts while
    # retaining the SDK's minimum non-zero amount of 0.10x.
    target = TARGET_RTP * cost
    jackpot_rtp = sum(px * p for px, p in new_curve if px in jackpot_px)
    other_rtp = sum(px * p for px, p in new_curve if px not in jackpot_px and px > 0)
    need_other = target - jackpot_rtp
    if other_rtp > 0 and need_other > 0:
        low, high = 0.0, max(1.0, need_other / other_rtp)
        def other_return(scale: float) -> float:
            return sum(
                (min(max_win, max(0.1, px * scale)) if px > 0 and px not in jackpot_px else px) * p
                for px, p in new_curve
            ) - jackpot_rtp
        while other_return(high) < need_other:
            high *= 2
        for _ in range(80):
            mid = (low + high) / 2
            if other_return(mid) < need_other:
                low = mid
            else:
                high = mid
        scale = (low + high) / 2
        new_curve = [
            (min(max_win, max(0.1, px * scale)), p)
            if (px > 0 and px not in jackpot_px) else (px, p)
            for px, p in new_curve
        ]
    elif need_other <= 0:
        # Jackpots alone exceed target — thin jackpot odds, restore dead-spin mass
        thin = target / max(jackpot_rtp, 1e-12)
        freed = 0.0
        adjusted = []
        for px, p in new_curve:
            if px in jackpot_px:
                adjusted.append((px, p * thin))
                freed += p * (1.0 - thin)
            else:
                adjusted.append((px, p))
        for i, (px, p) in enumerate(adjusted):
            if px == 0.0:
                adjusted[i] = (0.0, p + freed)
                break
        new_curve = adjusted

    return new_curve


def calibrate_precise_bonus_frames(event: dict, booked_payout_x: float) -> float:
    """Rebuild bonus frames and Wild Surge cleanly to hit booked_payout_x with rich premiums & zero repetition."""
    return rebuild_bonus_event_for_target(event, booked_payout_x)


def power_weights_for_return(
    payouts: list[int],
    total_weight: int,
    target_weighted_units: int,
    pinned_weights: dict[int, int] | None = None,
    min_weight_floor: int = 1_000_000,
) -> list[int]:
    """Allocate integer weights via a power-law ladder to hit target_weighted_units with a positive floor."""
    pinned_weights = pinned_weights or {}
    free_indices = [i for i in range(len(payouts)) if i not in pinned_weights]
    pinned_w_sum = sum(pinned_weights.values())
    pinned_ret_sum = sum(pinned_weights[i] * payouts[i] for i in pinned_weights)
    rem_weight = total_weight - pinned_w_sum
    rem_target = target_weighted_units - pinned_ret_sum
    p_min = min(payouts[i] for i in free_indices)
    p_max = max(payouts[i] for i in free_indices)
    avg_needed = rem_target / rem_weight
    if not (p_min <= avg_needed <= p_max):
        raise ValueError(
            f"Target average {avg_needed / 100:.2f}x outside [{p_min / 100:.2f}x, {p_max / 100:.2f}x]"
        )

    def weights_at_alpha(alpha: float) -> list[int]:
        raw = [
            math.exp(-alpha * math.log(payouts[i] / p_min)) if payouts[i] > p_min else 1.0
            for i in free_indices
        ]
        s = sum(raw)
        alloc = [max(min_weight_floor, int(math.floor(rem_weight * r / s))) for r in raw]
        drift = rem_weight - sum(alloc)
        if drift >= 0:
            idx_max = max(range(len(alloc)), key=alloc.__getitem__)
            alloc[idx_max] += drift
        else:
            for idx in sorted(range(len(alloc)), key=alloc.__getitem__, reverse=True):
                take = min(-drift, alloc[idx] - min_weight_floor)
                alloc[idx] -= take
                drift += take
                if drift == 0:
                    break
        res = [0] * len(payouts)
        for idx, val in pinned_weights.items():
            res[idx] = val
        for idx, val in zip(free_indices, alloc):
            res[idx] = val
        return res

    low, high = -10.0, 25.0
    for _ in range(80):
        mid = (low + high) / 2
        w = weights_at_alpha(mid)
        ret = sum(wi * pi for wi, pi in zip(w, payouts))
        if ret > target_weighted_units:
            low = mid
        else:
            high = mid

    weights = weights_at_alpha((low + high) / 2)
    for _ in range(100_000):
        delta = target_weighted_units - sum(wi * pi for wi, pi in zip(weights, payouts))
        if abs(delta) <= max(1, int(target_weighted_units * 1e-11)):
            break
        direction = 1 if delta > 0 else -1
        best_move = None
        for src in free_indices:
            if weights[src] <= min_weight_floor:
                continue
            for dst in free_indices:
                if src == dst:
                    continue
                diff = direction * (payouts[dst] - payouts[src])
                if 0 < diff <= abs(delta):
                    if best_move is None or diff > best_move[0]:
                        best_move = (diff, src, dst)
        if best_move is None:
            break
        diff, src, dst = best_move
        amt = min(weights[src] - min_weight_floor, abs(delta) // diff)
        if amt <= 0:
            break
        weights[src] -= amt
        weights[dst] += amt

    return weights


def build_structured_mode(
    name: str, cost: float, max_win: int, mode_seed: int
) -> tuple[list[tuple[int, int, int]], list[dict]]:
    """Build rich, band-complete payout ladders for bonus_chance, unknown_bonus, and unknown_extreme."""
    saved_frame_rng = FRAME_RNG.getstate()
    FRAME_RNG.seed(mode_seed + 20261106)
    target_units = round(TARGET_RTP * cost * 100 * TOTAL_WEIGHT)

    arc_counter = 0

    def make_bonus_row(target_x: float, tier: str) -> tuple[int, dict]:
        nonlocal arc_counter
        meta = board_for_outcome(name, target_x, max_win, tier)
        visible = rebuild_bonus_event_for_target(meta, target_x, FRAME_RNG, arc_index=arc_counter)
        arc_counter += 1
        payout = x_to_payout(visible)
        meta["payoutX"] = round(payout / 100.0, 4)
        return payout, meta

    rows: list[tuple[int, int, int]] = []
    events: list[dict] = []

    def append_row(weight: int, payout: int, meta: dict) -> None:
        sim_id = len(rows)
        rows.append((sim_id, weight, payout))
        events.append({"id": sim_id, "events": [meta], "payoutMultiplier": payout})

    if name == "unknown_extreme":
        none_meta = board_for_outcome(name, 0.0, max_win, "none")
        none_meta["board"] = nonwinning_board(name, cost, none_meta["wildMultiplier"])
        none_meta["payoutX"] = 0.0
        append_row(850_000_000_000, 0, none_meta)

        eth_targets = [
            8050, 8350, 8700, 9100, 9550,
            10500, 11800, 13500, 15800, 18500,
            22500, 28500, 36000, 50000,
        ]
        eth_rows = [make_bonus_row(float(t), "ethereal") for t in eth_targets]
        eth_weights = [
            3_200_000_000, 2_800_000_000, 2_400_000_000, 2_000_000_000, 1_800_000_000,
            2_000_000_000, 1_600_000_000, 1_300_000_000, 1_000_000_000, 750_000_000,
            500_000_000, 300_000_000, 150_000_000, 200_000_000,
        ]
        eth_ret = sum(w * p for w, (p, _) in zip(eth_weights, eth_rows))

        hid_targets = [
            1020, 1080, 1150, 1230, 1320, 1420, 1540, 1680, 1840,
            2050, 2300, 2600, 3000, 3500, 4100, 4800,
            5600, 6600, 7800, 9200,
            13500, 25000,
        ]
        hid_rows = [make_bonus_row(float(t), "hidden") for t in hid_targets]
        hid_payouts = [p for p, _ in hid_rows]
        hid_pinned = {len(hid_targets) - 2: 800_000_000, len(hid_targets) - 1: 400_000_000}
        hid_weights = power_weights_for_return(
            hid_payouts,
            130_000_000_000,
            target_units - eth_ret,
            pinned_weights=hid_pinned,
            min_weight_floor=50_000_000,
        )
        for w, (p, m) in zip(hid_weights, hid_rows):
            append_row(w, p, m)
        for w, (p, m) in zip(eth_weights, eth_rows):
            append_row(w, p, m)

    elif name == "unknown_bonus":
        eth_targets = [8100, 9200, 10600, 12400, 14800, 17800, 21500, 26500, 35000, 50000]
        eth_rows = [make_bonus_row(float(t), "ethereal") for t in eth_targets]
        eth_payouts = [p for p, _ in eth_rows]
        eth_weights = power_weights_for_return(
            eth_payouts,
            1_000_000_000,
            round(20.5 * 100 * TOTAL_WEIGHT),
            pinned_weights={len(eth_targets) - 1: 200_000_000},
            min_weight_floor=10_000_000,
        )
        eth_ret = sum(w * p for w, p in zip(eth_weights, eth_payouts))

        leg_targets = [
            1500, 1550, 1610, 1680, 1760, 1850, 1950,
            2100, 2300, 2550, 2850, 3250, 3750, 4350,
            5100, 6000, 7200, 8600,
            10500, 13200, 17000,
            21500, 25000,
        ]
        leg_rows = [make_bonus_row(float(t), "legend") for t in leg_targets]
        leg_payouts = [p for p, _ in leg_rows]
        leg_weights = power_weights_for_return(
            leg_payouts,
            110_000_000_000,
            round(184.0 * 100 * TOTAL_WEIGHT),
            pinned_weights={len(leg_targets) - 1: 250_000_000},
            min_weight_floor=100_000_000,
        )
        leg_ret = sum(w * p for w, p in zip(leg_weights, leg_payouts))

        cur_targets = [
            5.8, 6.6, 7.4, 8.4, 9.4,
            10.8, 12.4, 14.2, 16.2, 18.4,
            21.0, 24.0, 27.4, 31.2, 35.6, 40.6, 46.2,
            52.4, 59.4, 67.2, 76.0, 85.0,
        ]
        cur_rows = [make_bonus_row(float(t), "curse") for t in cur_targets]
        cur_payouts = [p for p, _ in cur_rows]
        cur_weights = power_weights_for_return(
            cur_payouts,
            520_000_000_000,
            round(8.5 * 100 * TOTAL_WEIGHT),
            min_weight_floor=500_000_000,
        )
        cur_ret = sum(w * p for w, p in zip(cur_weights, cur_payouts))

        gho_targets = [
            56, 64, 72, 82, 94,
            108, 124, 142, 162, 186,
            214, 246, 284, 328, 378, 436,
            504, 580, 668, 768, 860, 950,
        ]
        gho_rows = [make_bonus_row(float(t), "ghost") for t in gho_targets]
        gho_payouts = [p for p, _ in gho_rows]
        gho_weights = power_weights_for_return(
            gho_payouts,
            369_000_000_000,
            target_units - eth_ret - leg_ret - cur_ret,
            min_weight_floor=300_000_000,
        )

        for w, (p, m) in zip(cur_weights, cur_rows):
            append_row(w, p, m)
        for w, (p, m) in zip(gho_weights, gho_rows):
            append_row(w, p, m)
        for w, (p, m) in zip(leg_weights, leg_rows):
            append_row(w, p, m)
        for w, (p, m) in zip(eth_weights, eth_rows):
            append_row(w, p, m)

    elif name == "bonus_chance":
        none_meta = board_for_outcome(name, 0.0, max_win, "none")
        none_meta["board"] = nonwinning_board(name, cost, none_meta["wildMultiplier"])
        none_meta["payoutX"] = 0.0
        append_row(600_000_000_000, 0, none_meta)

        leg_targets = [
            1500, 1600, 1740, 1920, 2200, 2650, 3400, 4500, 5000, 7200, 10000, 15000, 25000
        ]
        leg_rows = [make_bonus_row(float(t), "legend") for t in leg_targets]
        leg_payouts = [p for p, _ in leg_rows]
        leg_weights = power_weights_for_return(
            leg_payouts,
            500_000_000,
            round(0.905 * 100 * TOTAL_WEIGHT),
            pinned_weights={
                len(leg_targets) - 1: 4_000_000,
                len(leg_targets) - 2: 600_000,
                len(leg_targets) - 3: 1_200_000,
                len(leg_targets) - 5: 2_500_000,
            },
            min_weight_floor=400_000,
        )
        leg_ret = sum(w * p for w, p in zip(leg_weights, leg_payouts))

        gho_targets = [190, 206, 224, 244, 268, 296, 330, 370, 416, 470, 530, 600]
        gho_rows = [make_bonus_row(float(t), "ghost") for t in gho_targets]
        gho_payouts = [p for p, _ in gho_rows]
        gho_weights = power_weights_for_return(
            gho_payouts,
            3_500_000_000,
            round(0.882 * 100 * TOTAL_WEIGHT),
            min_weight_floor=20_000_000,
        )
        gho_ret = sum(w * p for w, p in zip(gho_weights, gho_payouts))

        cur_targets = [
            18, 20, 22, 24, 26, 28, 30.6, 33.6, 37, 41, 46, 52, 59, 67, 77, 89, 104, 118, 132
        ]
        cur_rows = [make_bonus_row(float(t), "curse") for t in cur_targets]
        cur_payouts = [p for p, _ in cur_rows]
        cur_weights = power_weights_for_return(
            cur_payouts,
            96_000_000_000,
            round(2.690 * 100 * TOTAL_WEIGHT),
            min_weight_floor=100_000_000,
        )
        cur_ret = sum(w * p for w, p in zip(cur_weights, cur_payouts))

        by_payout: dict[int, tuple[int, int, list[list[list[str]]]]] = {}
        for mult in (1, 2, 3):
            cat = line_variant_catalog(name, cost, float(mult))
            for p, boards in sorted(cat.items()):
                if p <= x_to_payout(80.0) and p not in by_payout:
                    by_payout[p] = (p, mult, boards)
        line_unique = [by_payout[p] for p in sorted(by_payout)[:20]]
        line_payouts = [p for p, _, _ in line_unique]
        line_weights = power_weights_for_return(
            line_payouts,
            300_000_000_000,
            target_units - leg_ret - gho_ret - cur_ret,
            min_weight_floor=5_000_000,
        )

        for w, (p, mult, boards) in zip(line_weights, line_unique):
            n_screens = min(8 if w >= 15_000_000_000 else 6, len(boards))
            base_w, extra_w = divmod(w, n_screens)
            for s_idx in range(n_screens):
                sw = base_w + (1 if s_idx < extra_w else 0)
                if sw <= 0:
                    continue
                meta = board_for_outcome(name, p / 100.0, max_win, "none")
                meta["board"] = copy.deepcopy(boards[s_idx])
                meta["wildMultiplier"] = mult
                meta["result"] = "small_win" if p < 100 else "line_win"
                meta["payoutX"] = round(p / 100.0, 4)
                append_row(sw, p, meta)
        for w, (p, m) in zip(cur_weights, cur_rows):
            append_row(w, p, m)
        for w, (p, m) in zip(gho_weights, gho_rows):
            append_row(w, p, m)
        for w, (p, m) in zip(leg_weights, leg_rows):
            append_row(w, p, m)

        FRAME_RNG.setstate(saved_frame_rng)

    return rows, events


def build_mode(name: str, cost: float, max_win: int, hit_rate: float) -> dict:
    # Each mode has its own deterministic stream so adding outcomes to one mode
    # cannot silently alter the subsequent modes' books.
    mode_seed = sum((index + 1) * ord(char) for index, char in enumerate(name)) + 42
    RNG.seed(mode_seed)
    if name in ("bonus_chance", "unknown_bonus", "unknown_extreme"):
        rows, events = build_structured_mode(name, cost, max_win, mode_seed)
    else:
        rows, events = _build_legacy_mode_rows(name, cost, max_win, hit_rate)
    return _finalize_mode(name, cost, max_win, rows, events)


def _build_legacy_mode_rows(
    name: str, cost: float, max_win: int, hit_rate: float
) -> tuple[list[tuple[int, int, int]], list[dict]]:
    curve = build_curve(cost, max_win, hit_rate, name)
    report = risk_report(curve, cost)

    # If risk fails, compress the far tail into mid wins
    guard = 0
    while (not report["pass_cvar"] or not report["pass_tail"]) and guard < 8:
        guard += 1
        thr = 40.0 * cost
        new_curve: list[tuple[float, float]] = []
        spilled_rtp = 0.0
        spilled_p = 0.0
        for px, p in curve:
            if px > max(thr * 2.5, 500.0 * cost / 25.0) and px < max_win:
                spilled_rtp += px * p
                spilled_p += p
            else:
                new_curve.append((px, p))
        # Reinject spilled mass as ~15×cost wins (under CVaR pressure, still exciting)
        inject_px = min(max_win * 0.05, 15.0 * cost)
        if spilled_p > 0:
            new_curve.append((inject_px, spilled_p))
            # Preserve RTP by bumping inject payout
            needed = spilled_rtp
            new_curve[-1] = (min(max_win, needed / spilled_p), spilled_p)
        curve = new_curve
        report = risk_report(curve, cost)

    # Real jackpot ladder (replaces the old 1-in-1e12 placeholder)
    curve = inject_jackpots(curve, jackpot_ladder(name, max_win), cost, max_win)
    report = risk_report(curve, cost)

    # If jackpots pushed CVaR/tail over, thin the very top odds slightly
    guard = 0
    while (
        not (
            report["pass_cvar"]
            and report["pass_tail"]
            and report["pass_bigwin"]
            and report["pass_vol"]
        )
        and guard < 6
    ):
        guard += 1
        thinned: list[tuple[float, float]] = []
        freed_p = 0.0
        freed_rtp = 0.0
        for px, p in curve:
            if px >= max_win * 0.7:
                thinned.append((px, p * 0.7))
                freed_p += p * 0.3
                freed_rtp += px * p * 0.3
            else:
                thinned.append((px, p))
        # Put freed mass into ~8×cost wins
        inject_px = min(max_win * 0.05, 8.0 * cost)
        thinned.append((inject_px, freed_p))
        # keep RTP: bump inject
        if freed_p > 0:
            thinned[-1] = (min(max_win * 0.2, freed_rtp / freed_p), freed_p)
        curve = thinned
        report = risk_report(curve, cost)

    probs = [p for _, p in curve]
    payouts_x = [px for px, _ in curve]
    weights = allocate_weights(probs)

    weighted_outcomes = [(float(px), weight, None) for px, weight in zip(payouts_x, weights)]
    if name in ("unknown_bonus", "unknown_extreme", "base", "bonus_chance", "super_bonus", "pirates_chance"):
        # Match the advertised outcome odds exactly in integer math weights.
        remaining = [[px, weight] for px, weight in zip(payouts_x, weights)]
        weighted_outcomes = []
        tier_plans = {
            "unknown_bonus": (("ethereal", 1_000_000_000), ("legend", 110_000_000_000),
                              ("ghost", 369_000_000_000), ("curse", 520_000_000_000)),
            "unknown_extreme": (("ethereal", 20_000_000_000), ("hidden", 130_000_000_000),
                                ("none", 850_000_000_000)),
            "base": (("legend", 28_666_666), ("curse", 1_823_513_790),
                     ("none", 998_147_819_544)),
            "bonus_chance": (("legend", 500_000_000), ("ghost", 3_500_000_000),
                             ("curse", 96_000_000_000), ("none", 900_000_000_000)),
            "super_bonus": (("legend", 2_750_000_000), ("ghost", 22_000_000_000),
                            ("curse", 30_250_000_000), ("none", 945_000_000_000)),
            "pirates_chance": (("legend", 7_500_000_000), ("ghost", 3_125_000_000),
                               ("curse", 1_875_000_000), ("none", 987_500_000_000)),
        }
        tiers = tier_plans[name]
        for tier, target in tiers:
            need = target
            if name == "unknown_bonus" and tier == "ethereal":
                # Reserve the five-scatter 25k booked tier for Legend.
                order = sorted(
                    (i for i in range(len(remaining)) if remaining[i][0] != 25_000.0),
                    key=lambda i: remaining[i][0],
                    reverse=True,
                )
            elif name == "bonus_chance" and tier in ("curse", "ghost"):
                # Bonus Chance trades some feature payout size for its higher
                # trigger rate, preserving room for frequent ordinary wins.
                target_band = (6.0 if tier == "curse" else 32.0) * cost
                order = sorted(range(len(remaining)), key=lambda i: abs(remaining[i][0] - target_band))
            elif name == "super_bonus" and tier in ("curse", "ghost"):
                # Give the frequent 3-scatter Super Bonus tier a meaningful
                # chance to clear its 7x buy cost; preserve the higher scatter
                # tiers as the main path to outsized wins.
                target_band = (10.0 if tier == "curse" else 6.0) * cost
                order = sorted(range(len(remaining)), key=lambda i: abs(remaining[i][0] - target_band))
            elif name == "base" and tier in ("curse", "ghost"):
                # Keep the common 3-scatter feature in a satisfying mid-win
                # band instead of assigning every trigger to the extreme tail.
                target_band = (50.0 if tier == "curse" else 250.0) * cost
                order = sorted(range(len(remaining)), key=lambda i: abs(remaining[i][0] - target_band))
            else:
                order = sorted(range(len(remaining)), key=lambda i: remaining[i][0], reverse=True)
            for idx in order:
                px, available = remaining[idx]
                take = min(available, need)
                if take:
                    weighted_outcomes.append((px, take, tier))
                    remaining[idx][1] -= take
                    need -= take
                if need == 0:
                    break
            if need:
                raise ValueError(f"{name}: could not allocate {tier} weight")
        for px, weight in remaining:
            if weight:
                raise ValueError(f"{name}: unassigned weight {weight}")

        # Enforce guaranteed round totals and tier-specific caps, then rescale
        # the non-jackpot rows together so RTP stays inside the published target.
        floors = {"legend": 1_500.0, "hidden": 1_500.0, "ethereal": ETHEREAL_MINIMUM_PAYOUT}
        if name == "unknown_extreme":
            floors["hidden"] = UNKNOWN_EXTREME_FIVE_SCATTER_MINIMUM
        caps = {"legend": 25_000.0, "hidden": 25_000.0, "ethereal": 50_000.0}
        jackpot_values = [px for px, _ in jackpot_ladder(name, max_win)]

        def scaled_outcomes(scale: float) -> list[list]:
            normalized = []
            for original_px, weight, tier in weighted_outcomes:
                is_jackpot = any(abs(original_px - value) < 1e-6 for value in jackpot_values)
                px = original_px if is_jackpot else original_px * scale
                px = min(max_win, px)
                if tier in floors:
                    px = min(caps[tier], max(floors[tier], px))
                normalized.append([px, weight, tier])
            return normalized

        target_return = TARGET_RTP * cost
        minimum_rows = scaled_outcomes(0)
        minimum_return = sum(px * weight for px, weight, _ in minimum_rows) / TOTAL_WEIGHT
        if minimum_return > target_return + 1e-9:
            raise ValueError(
                f"{name}: guaranteed scatter floors require at least {minimum_return:.4f}x return, "
                f"above its {target_return:.4f}x RTP budget"
            )

        low, high = 0.0, 1.0
        while sum(px * weight for px, weight, _ in scaled_outcomes(high)) / TOTAL_WEIGHT < target_return:
            high *= 2
            if high > 1_000_000:
                raise ValueError(f"{name}: could not scale outcomes to target RTP")
        for _ in range(80):
            mid = (low + high) / 2
            value = sum(px * weight for px, weight, _ in scaled_outcomes(mid)) / TOTAL_WEIGHT
            if value < target_return:
                low = mid
            else:
                high = mid
        normalized = scaled_outcomes((low + high) / 2)
        weighted_outcomes = [(float(px), weight, tier) for px, weight, tier in normalized]

    rows = []
    events = []
    for i, (px, weight, bonus_tier) in enumerate(weighted_outcomes):
        payout = x_to_payout(px)
        # Keep max-win exact
        if abs(px - max_win) < 1e-6 or (i == len(payouts_x) - 1 and px >= max_win * 0.99):
            payout = x_to_payout(max_win)
            px = float(max_win)
        meta = board_for_outcome(name, px, max_win, bonus_tier)
        if meta["bonusTriggered"] and meta["bonusType"] and meta["bonusSpinsAwarded"]:
            rebuild_bonus_event_for_target(meta, max(px, bonus_payout_floor(name, meta["scatterCount"])), FRAME_RNG, arc_index=i)
        if not meta["bonusTriggered"]:
            if payout > 0:
                multiplier = meta["wildMultiplier"]
                cat = line_variant_catalog(name, cost, float(multiplier))
                closest_p = min(cat.keys(), key=lambda p: abs(p - payout)) if cat else 0
                if closest_p > 0:
                    meta["board"] = copy.deepcopy(cat[closest_p][i % len(cat[closest_p])])
                    payout = closest_p
                else:
                    if line_total(meta["board"], cost, multiplier) <= 0:
                        force_line_win(meta["board"], RNG.choices(HIGHS, weights=PREMIUM_PICK_WEIGHTS, k=1)[0], 3, add_wild=True)
                    payout = x_to_payout(line_total(meta["board"], cost, multiplier))
                if payout <= 0:
                    raise ValueError(f"{name}: paying outcome {i} rounds below the SDK minimum payout")
                meta["payoutX"] = round(payout / 100.0, 4)
            else:
                meta["board"] = nonwinning_board(name, cost, meta["wildMultiplier"])
                meta["payoutX"] = 0.0
        rows.append((len(rows), weight, payout))
        events.append(
            {
                "id": len(events),
                "events": [meta],
                "payoutMultiplier": payout,
            }
        )

    # Spread ordinary line-win probability over a wider range of screens and
    # paytable totals while retaining the same total line return and hit rate.
    diversify_line_outcomes(name, cost, max_win, rows, events)
    if name == "unknown_extreme":
        smooth_unknown_extreme_bands(rows, events)
    # Restore the target RTP by adjusting precomputed feature round values.
    # The visible boards are calibrated to those values as real line wins below.
    jackpot_units = {x_to_payout(px) for px, _ in jackpot_ladder(name, max_win)}
    if name == "unknown_bonus":
        jackpot_units.add(x_to_payout(25_000))
    target_weighted_units = round(TARGET_RTP * cost * 100 * TOTAL_WEIGHT)
    def rows_at_feature_scale(scale: float) -> list[tuple[int, int, int]]:
        scaled_rows = []
        for row_idx, (sim_id, weight, original_payout) in enumerate(rows):
            event = events[row_idx]["events"][0]
            if not event["bonusTriggered"] or original_payout <= 0 or original_payout in jackpot_units:
                scaled_rows.append((sim_id, weight, original_payout))
                continue
            bonus_type = event["bonusType"]
            scatter_count = event["scatterCount"]
            floor = bonus_payout_floor(name, scatter_count)
            cap = 50_000.0 if bonus_type == "ethereal" else 25_000.0
            amount = min(cap, max(floor, (original_payout / 100.0) * scale))
            scaled_rows.append((sim_id, weight, x_to_payout(amount)))
        return scaled_rows

    def weighted_return(candidate_rows: list[tuple[int, int, int]]) -> int:
        return sum(weight * payout for _, weight, payout in candidate_rows)

    candidate_rows = rows_at_feature_scale(1.0)
    candidate_return = weighted_return(candidate_rows)
    if candidate_return > target_weighted_units:
        # When natural line wins plus the selected feature mix exceed the RTP
        # budget, reduce the frequency of ordinary line wins and move that
        # probability to a zero-win row. Keep every 3/4/5/6-scatter outcome and
        # its tier payout intact. This preserves honest line math and the
        # advertised bonus odds without inventing a line multiplier.
        def feature_return_for(candidate: list[tuple[int, int, int]]) -> int:
            return sum(
                payout * weight
                for (_, weight, payout), event_row in zip(candidate, events)
                if event_row["events"][0]["bonusTriggered"]
            )

        feature_return = feature_return_for(candidate_rows)
        if feature_return > target_weighted_units:
            # Reduce feature outcomes only as far as needed; tier floors remain
            # enforced by rows_at_feature_scale.
            low, high = 0.0, 1.0
            floor_rows = rows_at_feature_scale(0)
            if feature_return_for(floor_rows) > target_weighted_units:
                raise ValueError(f"{name}: protected bonus payouts alone exceed the RTP budget")
            for _ in range(80):
                mid = (low + high) / 2
                if feature_return_for(rows_at_feature_scale(mid)) <= target_weighted_units:
                    low = mid
                else:
                    high = mid
            candidate_rows = rows_at_feature_scale(low)
            feature_return = feature_return_for(candidate_rows)
        ordinary_return = sum(
            payout * weight
            for (_, weight, payout), event_row in zip(candidate_rows, events)
            if not event_row["events"][0]["bonusTriggered"]
        )
        zero_sink = next((i for i, ((_, _, payout), event_row) in enumerate(zip(rows, events))
                          if payout == 0 and not event_row["events"][0]["bonusTriggered"]), None)
        if ordinary_return > 0 and zero_sink is None:
            raise ValueError(f"{name}: cannot rebalance ordinary wins without a zero-win row")
        factor = min(1.0, max(0.0, (target_weighted_units - feature_return) / max(ordinary_return, 1)))
        mutable = list(candidate_rows)
        freed_weight = 0
        for i, ((sim_id, weight, payout), event_row) in enumerate(zip(mutable, events)):
            if payout > 0 and not event_row["events"][0]["bonusTriggered"]:
                adjusted_weight = int(round(weight * factor))
                freed_weight += weight - adjusted_weight
                mutable[i] = (sim_id, adjusted_weight, payout)
        if zero_sink is not None:
            sim_id, weight, payout = mutable[zero_sink]
            mutable[zero_sink] = (sim_id, weight + freed_weight, payout)
        rows = mutable
    else:
        low, high = 0.0, 1.0
        rebalanced = False
        while weighted_return(rows_at_feature_scale(high)) < target_weighted_units:
            high *= 2
            if high > 1_000_000:
                # Awards have reached their mode caps. If ordinary line wins
                # are the limiting factor, transfer some no-win probability
                # into those already-visible connections (never alter a
                # connection's payout or the advertised scatter odds).
                rows = rows_at_feature_scale(1_000_000)
                feature_return = sum(
                    payout * weight for (_, weight, payout), event_row in zip(rows, events)
                    if event_row["events"][0]["bonusTriggered"]
                )
                ordinary_return = sum(
                    payout * weight for (_, weight, payout), event_row in zip(rows, events)
                    if not event_row["events"][0]["bonusTriggered"]
                )
                deficit = target_weighted_units - weighted_return(rows)
                sink = next((i for i, ((_, _, payout), event_row) in enumerate(zip(rows, events))
                             if payout == 0 and not event_row["events"][0]["bonusTriggered"]), None)
                if deficit > 0 and ordinary_return > 0 and sink is not None:
                    factor = 1 + deficit / ordinary_return
                    mutable = list(rows)
                    moved = 0
                    for i, ((sim_id, weight, payout), event_row) in enumerate(zip(mutable, events)):
                        if payout > 0 and not event_row["events"][0]["bonusTriggered"]:
                            new_weight = int(round(weight * factor))
                            moved += new_weight - weight
                            mutable[i] = (sim_id, new_weight, payout)
                    if moved <= mutable[sink][1]:
                        sim_id, weight, payout = mutable[sink]
                        mutable[sink] = (sim_id, weight - moved, payout)
                        rows = mutable
                        rebalanced = True
                        break
                raise ValueError(f"{name}: feature and line payouts cannot fund the target RTP within mode caps")
        if not rebalanced:
            for _ in range(80):
                mid = (low + high) / 2
                if weighted_return(rows_at_feature_scale(mid)) < target_weighted_units:
                    low = mid
                else:
                    high = mid
            rows = rows_at_feature_scale((low + high) / 2)
    for row_idx, (sim_id, _, payout) in enumerate(rows):
        events[row_idx]["payoutMultiplier"] = payout
        events[row_idx]["events"][0]["payoutX"] = round(payout / 100.0, 4)

    # The SDK accepts 0.1x payout increments. Re-center the tiny quantization
    # residual in one feature result while protecting scatter floors and caps.
    current_weighted_units = weighted_return(rows)
    delta_units = target_weighted_units - current_weighted_units
    if delta_units:
        best_adjustment = None
        for row_idx, (sim_id, weight, payout) in enumerate(rows):
            event = events[row_idx]["events"][0]
            if not event["bonusTriggered"] or payout <= 0 or payout in jackpot_units or weight <= 0:
                continue
            scatter_count = event["scatterCount"]
            floor = x_to_payout(bonus_payout_floor(name, scatter_count))
            cap = x_to_payout(50_000 if scatter_count == 6 else 25_000 if scatter_count == 5 else max_win)
            step = round(delta_units / (weight * 10)) * 10
            adjusted = payout + step
            if adjusted < floor or adjusted > cap:
                continue
            residual = abs(delta_units - step * weight)
            if best_adjustment is None or residual < best_adjustment[0]:
                best_adjustment = (residual, row_idx, adjusted)
        if best_adjustment is None:
            achieved = current_weighted_units / (TOTAL_WEIGHT * 100 * cost)
            if abs(achieved - TARGET_RTP) > 0.00001:
                raise ValueError(
                    f"{name}: could not reconcile SDK-rounded RTP without breaking feature limits "
                    f"(achieved {achieved:.8%}, target {TARGET_RTP:.8%})"
                )
        else:
            _, row_idx, adjusted = best_adjustment
            sim_id, weight, _ = rows[row_idx]
            rows[row_idx] = (sim_id, weight, adjusted)
            events[row_idx]["payoutMultiplier"] = adjusted
            events[row_idx]["events"][0]["payoutX"] = round(adjusted / 100.0, 4)

    # Calibrate the displayed bonus frames & multipliers so all actual line wins,
    # including the Wild Surge finale, equal the RGS booked round payout with
    # rich premiums and zero repeatable formations.
    for row_idx, (_, _, payout) in enumerate(rows):
        event = events[row_idx]["events"][0]
        if event["bonusTriggered"]:
            expected_x = payout / 100.0
            visible_total = rebuild_bonus_event_for_target(event, expected_x, FRAME_RNG, arc_index=row_idx)
            adjusted_payout = x_to_payout(visible_total)
            scatter_count = event["scatterCount"]
            floor = bonus_payout_floor(name, scatter_count)
            cap = 50_000 if scatter_count == 6 else 25_000
            if visible_total + 1e-8 < floor or visible_total > cap + 1e-8:
                raise ValueError(
                    f"{name}: integer-multiplier bonus total {visible_total:.1f}x violates its {floor}x–{cap}x limits"
                )
            is_jackpot_row = (
                payout == x_to_payout(cap)
                or (name == "unknown_bonus" and payout == x_to_payout(24_988))
            )
            if is_jackpot_row and adjusted_payout != payout:
                raise ValueError(
                    f"{name}: whole-number paylines cannot exactly reach the {payout / 100:.1f}x jackpot row"
                )
            sim_id, weight, _ = rows[row_idx]
            rows[row_idx] = (sim_id, weight, adjusted_payout)
            events[row_idx]["payoutMultiplier"] = adjusted_payout
            event["payoutX"] = round(adjusted_payout / 100.0, 4)

    # Rebalance probability mass only within the same scatter-count class.
    # This keeps bonus/scatter hit rates, zero-win frequency, and max-win odds
    # intact after multiplier stops change the exact line payouts.
    jackpot_units = {x_to_payout(px) for px, _ in jackpot_ladder(name, max_win)}
    if name == "unknown_bonus":
        jackpot_units.add(x_to_payout(24_988))
    cap_by_row = [
        x_to_payout(50_000 if event["events"][0].get("scatterCount") == 6 else max_win)
        for event in events
    ]
    groups: dict[int, list[int]] = {}
    for index, event_row in enumerate(events):
        scatter_count = int(event_row["events"][0].get("scatterCount", 0))
        groups.setdefault(scatter_count, []).append(index)

    def weighted_units() -> int:
        return sum(weight * payout for _, weight, payout in rows)

    target_weighted_units = round(TARGET_RTP * cost * 100 * TOTAL_WEIGHT)
    for _ in range(100_000):
        delta = target_weighted_units - weighted_units()
        tolerance = max(1, int(target_weighted_units * 1e-10))
        if abs(delta) <= tolerance:
            break
        direction = 1 if delta > 0 else -1
        moves = []
        for indices in groups.values():
            flexible = [
                i for i in indices
                if rows[i][2] > 0
                and rows[i][2] != cap_by_row[i]
                and rows[i][2] not in jackpot_units
                and rows[i][1] > 0
            ]
            for source in flexible:
                for destination in flexible:
                    difference = direction * (rows[destination][2] - rows[source][2])
                    if difference > 0 and difference <= abs(delta):
                        moves.append((difference, source, destination))
        if not moves:
            break
        difference, source, destination = max(moves, key=lambda item: item[0])
        transferable = rows[source][1]
        amount = min(transferable, abs(delta) // difference)
        if amount <= 0:
            break
        source_id, source_weight, source_payout = rows[source]
        dest_id, dest_weight, dest_payout = rows[destination]
        rows[source] = (source_id, source_weight - amount, source_payout)
        rows[destination] = (dest_id, dest_weight + amount, dest_payout)
    final_delta = target_weighted_units - weighted_units()
    if abs(final_delta) > max(1, int(target_weighted_units * 1e-8)):
        achieved = weighted_units() / (TOTAL_WEIGHT * 100 * cost)
        raise ValueError(
            f"{name}: selectable multipliers cannot retain scatter odds and reach target RTP "
            f"(achieved {achieved:.6%}, target {TARGET_RTP:.6%})"
        )

    cost_recovery_targets = {"unknown_bonus": 0.145, "super_bonus": 0.125, "pirates_chance": 0.095}
    if name in cost_recovery_targets:
        apply_cost_recovery_target(name, cost, cost_recovery_targets[name], rows, events)
    if name == "unknown_bonus":
        smooth_unknown_bonus_payout_bands(rows, events)
    if name in cost_recovery_targets:
        rebalance_cost_mode_rtp(cost, rows, events, target_weighted_units)

    if name == "unknown_extreme":
        cap_unknown_extreme_ten_k_frequency(rows, events)

    return rows, events


def expand_mode_book_variety(
    name: str,
    cost: float,
    rows: list[tuple[int, int, int]],
    events: list[dict],
) -> tuple[list[tuple[int, int, int]], list[dict]]:
    """Split single dead boards & bonus rows into multiple distinct, exact-payout books.

    Because every split preserves exact total weight and exact payout per row,
    RTP, volatility, CVaR, tail liability, and scatter trigger shares remain
    mathematically unchanged while dramatically multiplying screen & bonus variety.
    """
    exp_rng = random.Random(sum((i + 1) * ord(ch) for i, ch in enumerate(name)) + 20261120)

    # Count active bonus rows & total weight per scatter tier
    tier_row_counts: dict[int, int] = {}
    tier_weight_sums: dict[int, int] = {}
    for (_, weight, payout), book in zip(rows, events):
        if weight <= 0:
            continue
        ev = book["events"][0]
        if ev.get("bonusTriggered"):
            sc = int(ev["scatterCount"])
            tier_row_counts[sc] = tier_row_counts.get(sc, 0) + 1
            tier_weight_sums[sc] = tier_weight_sums.get(sc, 0) + weight

    new_rows: list[tuple[int, int, int]] = []
    new_events: list[dict] = []
    seen_dead_boards: set[tuple] = set()
    allow_dead_tease = name in {"base", "bonus_chance", "super_bonus", "pirates_chance", "unknown_extreme"}

    for orig_idx, (_, weight, payout) in enumerate(rows):
        ev = events[orig_idx]["events"][0]
        if weight <= 0:
            continue

        # 1. Split 0x non-bonus dead boards into 24 distinct rich dead screens
        if not ev.get("bonusTriggered") and payout == 0 and weight >= 24:
            n_dead = 24
            base_w, extra_w = divmod(weight, n_dead)
            for d_idx in range(n_dead):
                dw = base_w + (1 if d_idx < extra_w else 0)
                if dw <= 0:
                    continue
                variant = copy.deepcopy(ev)
                board = make_diverse_dead_board(
                    exp_rng,
                    mode=name,
                    allow_scatters=allow_dead_tease,
                    seen_boards=seen_dead_boards,
                )
                seen_dead_boards.add(board_key(board))
                variant["board"] = board
                variant["scatterCount"] = 0  # non-triggering tease never alters booked scatter tier
                sim_id = len(new_rows)
                new_rows.append((sim_id, dw, 0))
                new_events.append({"id": sim_id, "events": [variant], "payoutMultiplier": 0})
            continue

        # 2. Split bonus rows into multiple distinct pacing arcs & screen sequences at the EXACT same payout!
        if ev.get("bonusTriggered") and payout > 0:
            sc = int(ev["scatterCount"])
            t_count = tier_row_counts.get(sc, 1)
            t_weight = max(1, tier_weight_sums.get(sc, weight))
            share = weight / t_weight

            if t_count == 1:
                n_variants = 14
            elif t_count <= 4:
                n_variants = 8
            elif share >= 0.15:
                n_variants = 8
            elif share >= 0.08:
                n_variants = 6
            elif share >= 0.04:
                n_variants = 4
            elif share >= 0.015:
                n_variants = 3
            elif sc in (3, 4):
                n_variants = 2
            else:
                n_variants = 1

            n_variants = min(n_variants, weight)
            if n_variants <= 1:
                sim_id = len(new_rows)
                new_rows.append((sim_id, weight, payout))
                new_events.append({"id": sim_id, "events": [ev], "payoutMultiplier": payout})
                continue

            # For single-row non-jackpot bonus tiers (e.g. base 3-scatter, pirates_chance 3/4-scatter),
            # spread across distinct total win sizes while preserving exact weight AND exact weighted return!
            payout_x = payout / 100.0
            is_single_tier_spread = (
                t_count == 1
                and sc in (3, 4)
                and payout_x >= max(cost * 2.0, 20.0)
                and payout_x <= 2_500.0
            )
            variant_specs: list[tuple[int, int]] = []
            if is_single_tier_spread:
                step_x = 2.0
                fl_x = math.ceil(max(bonus_payout_floor(name, sc), cost if payout_x >= cost else 4.0) / step_x) * step_x
                hi_x = math.floor(min(3_000.0, payout_x * 1.90) / step_x) * step_x
                factors = (0.42, 0.52, 0.62, 0.72, 0.82, 0.91, 1.00, 1.10, 1.22, 1.35, 1.48, 1.62, 1.76, 1.90)
                cand_p = sorted({
                    x_to_payout(min(hi_x, max(fl_x, round((payout_x * f) / step_x) * step_x)))
                    for f in factors
                })
                if len(cand_p) >= 4 and min(cand_p) < payout < max(cand_p):
                    try:
                        spread_w = power_weights_for_return(
                            cand_p,
                            weight,
                            weight * payout,
                            min_weight_floor=max(1, weight // (len(cand_p) * 20)),
                        )
                        if sum(spread_w) == weight and sum(sw * sp for sw, sp in zip(spread_w, cand_p)) == weight * payout:
                            variant_specs = [(sw, sp) for sw, sp in zip(spread_w, cand_p) if sw > 0]
                    except ValueError:
                        variant_specs = []

            if not variant_specs:
                base_w, extra_w = divmod(weight, n_variants)
                variant_specs = [
                    (base_w + (1 if v_idx < extra_w else 0), payout)
                    for v_idx in range(n_variants)
                ]

            for v_idx, (vw, vp) in enumerate(variant_specs):
                if vw <= 0:
                    continue
                if v_idx == 0 and vp == payout:
                    variant = ev
                else:
                    variant = copy.deepcopy(ev)
                    # Build fresh diverse trigger board with exact scatterCount (+ WILD if feature_spin)
                    t_board = make_empty_board(exp_rng)
                    force_scatters(t_board, sc, exp_rng)
                    if name == "feature_spin" and count_wilds(t_board) == 0:
                        avail = [(c, r) for c in range(5) for r in range(3) if t_board[c][r] != "SCATTER"]
                        wc, wr = exp_rng.choice(avail)
                        t_board[wc][wr] = "WILD"
                    variant["board"] = t_board
                    vis = rebuild_bonus_event_for_target(
                        variant,
                        vp / 100.0,
                        exp_rng,
                        arc_index=(orig_idx + v_idx) % len(BONUS_PACING_ARCS),
                    )
                    if x_to_payout(vis) != vp:
                        if vp == payout:
                            variant = copy.deepcopy(ev)
                        else:
                            raise ValueError(f"{name}: single-tier spread could not hit exact {vp/100:.2f}x")
                    variant["payoutX"] = round(vp / 100.0, 4)
                sim_id = len(new_rows)
                new_rows.append((sim_id, vw, vp))
                new_events.append({"id": sim_id, "events": [variant], "payoutMultiplier": vp})
            continue

        # 3. Ordinary non-bonus winning row (already diversified across many screens)
        sim_id = len(new_rows)
        new_rows.append((sim_id, weight, payout))
        new_events.append({"id": sim_id, "events": [ev], "payoutMultiplier": payout})

    return new_rows, new_events


def _finalize_mode(
    name: str,
    cost: float,
    max_win: int,
    rows: list[tuple[int, int, int]],
    events: list[dict],
) -> dict:
    # Expand dead boards and bonus rows into distinct, exact-payout variants
    rows, events = expand_mode_book_variety(name, cost, rows, events)

    # Fail generation unless every line payout adds to the SDK's authoritative
    # round payout, including all saved bonus spins and Wild Surge, and every
    # bonus round has zero repeatable formations and hits premium symbols.
    for row_idx, (_, _, payout) in enumerate(rows):
        event = events[row_idx]["events"][0]
        if event.get("bonusTriggered"):
            frames = event.get("bonusSpinFrames") or []
            seen_f_boards: set[tuple] = set()
            seen_f_sigs: set[tuple[int, str, int]] = set()
            win_frames_in_bonus = 0
            prem_hits_in_bonus = 0
            for frame_idx, frame in enumerate(frames):
                f_board = frame["board"]
                bk = board_key(f_board)
                if bk in seen_f_boards:
                    raise ValueError(
                        f"{name}: bonus row {row_idx} repeats identical board on frame {frame_idx}"
                    )
                seen_f_boards.add(bk)
                f_hits = eval_line_hits(f_board)
                if f_hits:
                    win_frames_in_bonus += 1
                    f_sigs = {(h[0], h[1], h[2]) for h in f_hits}
                    if f_sigs & seen_f_sigs:
                        raise ValueError(
                            f"{name}: bonus row {row_idx} repeats winning formation on frame {frame_idx}"
                        )
                    seen_f_sigs |= f_sigs
                    if any(h[1] in HIGHS_SET or h[1] == "WILD" for h in f_hits):
                        prem_hits_in_bonus += 1
                if event.get("bonusType") == "ethereal" or event.get("scatterCount") == 6:
                    for line in PAYLINES:
                        if all(f_board[c][r] == "WILD" for c, r in line):
                            raise ValueError(
                                f"{name}: ethereal bonusSpinFrames[{frame_idx}] at row {row_idx} "
                                f"contains a prohibited full 5-WILD payline"
                            )
            min_required_prem = max(1, math.ceil(win_frames_in_bonus * 0.65))
            if prem_hits_in_bonus < min_required_prem:
                raise ValueError(
                    f"{name}: bonus row {row_idx} (sc={event.get('scatterCount')}) has only "
                    f"{prem_hits_in_bonus}/{win_frames_in_bonus} premium frames (min {min_required_prem})"
                )
        if payout <= 0:
            continue
        if event["bonusTriggered"]:
            visible_total = sum(
                line_total(frame["board"], 1.0, frame["multiplier"]) * BONUS_PAYOUT_SCALE
                for frame in event["bonusSpinFrames"]
            )
            surge = event.get("wildSurge")
            if surge and surge.get("linesAwarded", 0) > 0:
                visible_total += line_total(
                    surge["frame"]["board"], 1.0, surge["frame"]["multiplier"]
                ) * BONUS_PAYOUT_SCALE
        else:
            visible_total = line_total(event["board"], cost, event["wildMultiplier"])
        if not math.isclose(visible_total, payout / 100.0, rel_tol=0, abs_tol=1e-8):
            raise ValueError(
                f"{name}: visible payout total {visible_total:.10f}x but row {row_idx} books {payout / 100:.2f}x"
            )

    # Write CSV + JSONL + ZST
    PUBLISH_ROOT.mkdir(exist_ok=True)
    csv_path = PUBLISH_ROOT / f"{name}.csv"
    jsonl_path = ROOT / f"{name}.jsonl"
    zst_path = PUBLISH_ROOT / f"{name}.jsonl.zst"

    with csv_path.open("w", encoding="utf-8", newline="\n") as fh:
        for sim_id, weight, payout in rows:
            fh.write(f"{sim_id},{weight},{payout}\n")

    with jsonl_path.open("w", encoding="utf-8", newline="\n") as fh:
        for book in events:
            fh.write(json.dumps(book, separators=(",", ":")) + "\n")

    compressor = zstd.ZstdCompressor(level=10)
    with jsonl_path.open("rb") as src, zst_path.open("wb") as dst:
        compressor.copy_stream(src, dst)

    # Exact stats from integer weights
    total_w = sum(w for _, w, _ in rows)
    rtp_abs = sum(w * payout_to_x(p) for _, w, p in rows) / total_w
    hit = sum(w for _, w, p in rows if p > 0) / total_w
    report = risk_report(
        [(payout_to_x(payout), weight / total_w) for _, weight, payout in rows], cost
    )
    odds_top = report["odds_50k"] if max_win >= 50_000 else report["odds_25k"]
    top_label = "50k" if max_win >= 50_000 else "25k"
    all_pass = (
        report["pass_cvar"]
        and report["pass_tail"]
        and report["pass_vol"]
        and report["pass_bigwin"]
    )
    print(
        f"  {name:16s} cost={cost:6.1f}x  RTP={rtp_abs/cost*100:6.2f}%  "
        f"hit={hit*100:5.1f}%  vol={report['volatility']:5.2f}  "
        f"CVaR={report['cvar_rel']:6.1f}  {top_label}=1/{odds_top:,.0f}  "
        f"{'OK' if all_pass else 'CHECK'}"
    )
    return {
        "name": name,
        "cost": cost,
        "events": f"{name}.jsonl.zst",
        "weights": f"{name}.csv",
        "stats": {
            "rtp": rtp_abs / cost,
            "hit_rate": hit,
            **report,
        },
    }


def main() -> None:
    print("Generating Sea Raider publish math…")
    modes_out = []
    for mode in MODES:
        modes_out.append(build_mode(*mode))

    # Publish the actual start-value range/options for the rules menu and the
    # pre-bonus multiplier reel, directly from the same books sent to Engine.
    start_values_by_scatter: dict[int, set[int]] = {}
    for mode_meta in modes_out:
        for line in (ROOT / f"{mode_meta['name']}.jsonl").read_text(encoding="utf-8").splitlines():
            if not line:
                continue
            event = json.loads(line)["events"][0]
            frames = event.get("bonusSpinFrames") or []
            if event.get("bonusTriggered") and frames:
                start_values_by_scatter.setdefault(int(event["scatterCount"]), set()).add(
                    int(frames[0]["multiplier"])
                )
    start_ranges = {
        str(scatter_count): {
            "min": min(values),
            "max": max(values),
            "values": sorted(values),
        }
        for scatter_count, values in sorted(start_values_by_scatter.items())
    }
    (ROOT / "bonus-multiplier-ranges.json").write_text(
        json.dumps(start_ranges, indent=2) + "\n", encoding="utf-8"
    )

    manifest = {
        "modes": [
            {
                "name": m["name"],
                "cost": m["cost"],
                "events": m["events"],
                "weights": m["weights"],
            }
            for m in modes_out
        ]
    }
    (PUBLISH_ROOT / "index.json").write_text(
        json.dumps(manifest, indent=2) + "\n", encoding="utf-8"
    )

    # Sidecar summary for the frontend / QA
    summary = {
        "targetRtp": TARGET_RTP,
        "modes": {
            m["name"]: {
                "cost": m["cost"],
                "rtp": round(m["stats"]["rtp"], 6),
                "hitRate": round(m["stats"]["hit_rate"], 6),
                "volatility": round(m["stats"]["volatility"], 4),
                "cvarRel": round(m["stats"]["cvar_rel"], 4),
                "rtpFrom40xCost": round(m["stats"]["rtp_from_40x_cost"], 4),
            }
            for m in modes_out
        },
    }
    (ROOT / "math-summary.json").write_text(
        json.dumps(summary, indent=2) + "\n", encoding="utf-8"
    )

    # Compact book tables for local/demo sampling (same weights as publish CSVs)
    book_tables: dict = {"targetRtp": TARGET_RTP, "modes": {}}
    for mode_meta, mode_tuple in zip(modes_out, MODES):
        name = mode_meta["name"]
        csv_rows = (PUBLISH_ROOT / f"{name}.csv").read_text(encoding="utf-8").strip().splitlines()
        jsonl_rows = (ROOT / f"{name}.jsonl").read_text(encoding="utf-8").strip().splitlines()
        entries = []
        for csv_line, jsonl_line in zip(csv_rows, jsonl_rows):
            sim_id, weight, payout = csv_line.split(",")
            book = json.loads(jsonl_line)
            entries.append(
                {
                    "id": int(sim_id),
                    "weight": int(weight),
                    "payoutMultiplier": int(payout),
                    "event": book["events"][0],
                }
            )
        book_tables["modes"][name] = {
            "cost": mode_tuple[1],
            "maxWin": mode_tuple[2],
            "entries": entries,
        }
    (ROOT / "book-tables.json").write_text(
        json.dumps(book_tables, separators=(",", ":")) + "\n", encoding="utf-8"
    )
    print("Wrote publish_files/ + math-summary.json + book-tables.json")


if __name__ == "__main__":
    main()
