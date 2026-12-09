import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-09
// A fixed-size max-heap for K trades closest to a mid-price, a
// minimum-window-substring variant covering every required
// venue, a state-machine DP for buy/sell with a cooldown, an
// expected-waiting-time probability problem for a losing streak,
// and a FIFO lot-matching position tracker (design).
// ============================================================

export const financeBatch20261209: LeetCodeProblem[] = [
  {
    id: "lc-20261209-k-trades-closest-to-mid-price",
    title: "K Trade Prices Closest to the Mid-Price",
    difficulty: "medium",
    topics: ["heap", "sorting"],
    problem:
      "Given an array of trade prices and a target mid-price, return the K trade prices closest to the mid-price, sorted ascending. On a tie in distance, prefer the smaller price. Do better than sorting the full array when K is much smaller than n.",
    examples: [
      {
        input: "prices = [98, 102, 101, 95, 103], mid = 100, k = 2",
        output: "[98, 101]",
        explanation:
          "Distances to 100: 98->2, 102->2, 101->1, 95->5, 103->3. The closest is 101 (distance 1). For the second slot, 98 and 102 tie at distance 2, and the tie-break prefers the smaller price, 98. Result, sorted ascending: [98, 101].",
      },
    ],
    constraints: ["1 <= k <= prices.length <= 10^5"],
    approach:
      "Maintain a fixed-size max-heap of size k keyed by (distance, price), where the heap's top is the WORST candidate currently kept -- largest distance, and on a distance tie, the largest price, since the smaller price should win the tie. Simulate the max-heap in python's min-heap by pushing (-distance, -price): the smallest such tuple corresponds to the largest distance (tie-broken by largest price), which is exactly the entry you want sitting at the top so a plain heappop() evicts it. Push every price, and whenever the heap grows past size k, pop its top. What's left after one pass over the array is the k closest prices; sort them ascending for the final answer. O(n log k) time, O(k) space.",
    code: `import heapq


def k_closest_to_mid(prices: list[float], mid: float, k: int) -> list[float]:
    heap: list[tuple[float, float]] = []  # max-heap by (distance, price) via negation
    for p in prices:
        dist = abs(p - mid)
        heapq.heappush(heap, (-dist, -p))
        if len(heap) > k:
            heapq.heappop(heap)  # evict the worst: largest distance, tie -> largest price
    return sorted(-p for _, p in heap)


prices = [98, 102, 101, 95, 103]
print(k_closest_to_mid(prices, mid=100, k=2))
# [98, 101]`,
    language: "python",
    complexity: { time: "O(n log k)", space: "O(k)" },
  },
  {
    id: "lc-20261209-smallest-window-all-required-venues",
    title: "Smallest Contiguous Window Covering a Fill From Every Required Venue",
    difficulty: "medium",
    topics: ["sliding-window", "hash-table"],
    problem:
      "Given a sequence of trade venue tags and a set of required venues, return the length of the smallest contiguous window of trades that includes at least one trade from every required venue. Return -1 if no such window exists.",
    examples: [
      {
        input:
          'venues = ["NYSE", "NASDAQ", "NYSE", "ARCA", "NASDAQ"], required = {"NYSE", "ARCA", "NASDAQ"}',
        output: "3",
        explanation:
          "The window [NYSE, ARCA, NASDAQ] at indices 2..4 contains all three required venues and has length 3. No window of length 1 or 2 can contain three distinct required venues, so 3 is optimal.",
      },
    ],
    constraints: ["1 <= venues.length <= 10^5", "1 <= required.size <= 26"],
    approach:
      "This is the minimum-window-substring pattern applied to venues instead of characters. Expand a right pointer, tracking a count per required venue seen in the current window and how many distinct required venues currently have count >= 1 ('satisfied'). The instant all required venues are satisfied, the window is valid -- greedily shrink it from the left, decrementing counts and dropping 'satisfied' the moment a required venue's count hits zero, recording the minimum valid length seen along the way. Every trade is visited by the right pointer once and the left pointer at most once, giving O(n) total time.",
    code: `def smallest_window_all_venues(venues: list[str], required: set[str]) -> int:
    if not required:
        return 0

    counts = {v: 0 for v in required}
    satisfied = 0
    left = 0
    best = float("inf")

    for right, v in enumerate(venues):
        if v in counts:
            counts[v] += 1
            if counts[v] == 1:
                satisfied += 1

        while satisfied == len(required):
            best = min(best, right - left + 1)
            left_v = venues[left]
            if left_v in counts:
                counts[left_v] -= 1
                if counts[left_v] == 0:
                    satisfied -= 1
            left += 1

    return best if best != float("inf") else -1


venues = ["NYSE", "NASDAQ", "NYSE", "ARCA", "NASDAQ"]
print(smallest_window_all_venues(venues, {"NYSE", "ARCA", "NASDAQ"}))
# 3`,
    language: "python",
    complexity: { time: "O(n)", space: "O(|required|)" },
  },
  {
    id: "lc-20261209-max-profit-with-cooldown",
    title: "Maximum Profit With Unlimited Transactions and a One-Day Settlement Cooldown",
    difficulty: "medium",
    topics: ["dynamic-programming"],
    problem:
      "You may buy and sell a stock any number of times, holding at most one share at a time, to maximize profit. After selling, you must wait one full day (a settlement cooldown) before buying again. Given daily prices, compute the maximum achievable profit.",
    examples: [
      {
        input: "prices = [1, 2, 3, 0, 2]",
        output: "3",
        explanation:
          "Buy at 1, sell at 2: profit 1. The next day is a forced cooldown (can't buy). Buy at 0, sell at 2: profit 2. Total: 1 + 2 = 3, which beats any other combination given the forced one-day gap after each sale.",
      },
    ],
    constraints: ["1 <= prices.length <= 5000"],
    approach:
      "State-machine DP with three running values per day: held (currently holding a share), sold (just sold today -- in cooldown, can't buy tomorrow), and rest (not holding, free to buy today). Transitions, using the PREVIOUS day's three values: held = max(prev_held, prev_rest - price) -- keep holding, or buy today only if you were resting (not fresh off a sale); sold = prev_held + price -- sell today's holding; rest = max(prev_rest, prev_sold) -- stay resting, or finish a cooldown from a sale two days ago. The answer is the better of ending sold or resting, since ending held means still owning an unsold share.",
    code: `def max_profit_cooldown(prices: list[int]) -> int:
    if not prices:
        return 0

    held = -prices[0]  # currently holding a share
    sold = 0            # just sold today -- in cooldown, can't buy tomorrow
    rest = 0             # not holding, free to buy

    for price in prices[1:]:
        prev_held, prev_sold, prev_rest = held, sold, rest
        held = max(prev_held, prev_rest - price)
        sold = prev_held + price
        rest = max(prev_rest, prev_sold)

    return max(sold, rest)


print(max_profit_cooldown([1, 2, 3, 0, 2]))
# 3`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261209-expected-days-to-down-streak",
    title: "Expected Number of Trading Days Until the First K-Day Losing Streak",
    difficulty: "hard",
    topics: ["probability", "math"],
    problem:
      "Each trading day independently closes down with probability q (and up otherwise). Compute the expected number of trading days until the first streak of K consecutive down-days occurs.",
    examples: [
      {
        input: "q = 0.5, k = 3",
        output: "14.0",
        explanation:
          "This is the classic 'expected flips until k heads in a row' result applied to down-days instead of heads: with q = 0.5 and k = 3, the expected wait is 2 + 4 + 8 = 14 days.",
      },
    ],
    constraints: ["0 < q < 1", "1 <= k <= 60"],
    approach:
      "A renewal-theory argument gives a closed form directly: every time the streak breaks, the days already spent building it are effectively wasted, and unrolling the resulting recursion for the expected additional wait at each streak length collapses to E = sum over i = 1..k of (1/q)^i. There's no loop over trading days needed at all -- the formula is O(k) to evaluate, which matters when scanning it across many (q, k) combinations, for instance to set a monitoring threshold. A Monte Carlo simulation of the literal process is a useful independent check that the closed form is being applied correctly.",
    code: `def expected_days_to_streak(q: float, k: int) -> float:
    # renewal-theory closed form for the expected wait until k consecutive
    # "down" days, each independently down with probability q
    return sum(q ** (-i) for i in range(1, k + 1))


print(expected_days_to_streak(q=0.5, k=3))
# 14.0

# sanity check via direct simulation of the actual waiting-time process
import random


def simulate_wait(q: float, k: int, trials: int = 200_000) -> float:
    total_days = 0
    for _ in range(trials):
        streak = 0
        days = 0
        while streak < k:
            days += 1
            streak = streak + 1 if random.random() < q else 0
        total_days += days
    return total_days / trials


print(round(simulate_wait(0.5, 3), 2))
# close to 14.0`,
    language: "python",
    complexity: { time: "O(k) for the closed form", space: "O(1)" },
  },
  {
    id: "lc-20261209-fifo-position-tracker-realized-pnl",
    title: "Design a FIFO Position Tracker With Realized P&L",
    difficulty: "medium",
    topics: ["design", "queue"],
    problem:
      "Design a class that tracks a single ticker's position as buys and sells arrive one at a time, using FIFO (first-in, first-out) lot matching. Implement buy(qty, price) -> None, sell(qty, price) -> float returning the realized P&L from that sell, and open_position() -> (qty, avg_cost) describing the remaining open lots.",
    examples: [
      {
        input: "buy(100, 10.0); buy(50, 12.0); sell(120, 13.0); open_position()",
        output: "320.0, then (30.0, 12.0)",
        explanation:
          "FIFO consumes the oldest lot first: all 100 shares from the 10.0 lot, then 20 of the 50 shares from the 12.0 lot. Realized P&L: 100*(13-10) + 20*(13-12) = 300 + 20 = 320.0. The remaining open position is 30 shares, all from the second lot, at an average cost of 12.0.",
      },
    ],
    constraints: ["sell() never requests more quantity than is currently open"],
    approach:
      "Maintain a deque of open lots, each a mutable [quantity, price] pair, in FIFO order. buy() appends a new lot to the back. sell() repeatedly consumes from the FRONT of the deque -- the oldest lot -- realizing (sell_price - lot_price) times the matched quantity for each lot it touches, partially consuming a lot if the remaining sell quantity is smaller than what's left in it, and popping a lot only once it's fully drained. open_position() sums the remaining lots' quantities and computes a quantity-weighted average cost across whatever lots are still open. Each lot is fully consumed at most once over its lifetime, so total work across all sells is amortized proportional to the number of lots ever created.",
    code: `from collections import deque


class FIFOPositionTracker:
    def __init__(self) -> None:
        self.lots: deque[list[float]] = deque()  # each lot: [qty, price]

    def buy(self, qty: float, price: float) -> None:
        self.lots.append([qty, price])

    def sell(self, qty: float, price: float) -> float:
        realized = 0.0
        remaining = qty
        while remaining > 0:
            if not self.lots:
                raise ValueError("selling more than the open position")
            lot_qty, lot_price = self.lots[0]
            matched = min(remaining, lot_qty)
            realized += matched * (price - lot_price)
            self.lots[0][0] -= matched
            if self.lots[0][0] == 0:
                self.lots.popleft()  # oldest lot fully consumed -- FIFO
            remaining -= matched
        return realized

    def open_position(self) -> tuple[float, float]:
        total_qty = sum(q for q, _ in self.lots)
        if total_qty == 0:
            return (0.0, 0.0)
        avg_cost = sum(q * p for q, p in self.lots) / total_qty
        return (total_qty, avg_cost)


tracker = FIFOPositionTracker()
tracker.buy(100, 10.0)
tracker.buy(50, 12.0)
print(tracker.sell(120, 13.0))   # 320.0
print(tracker.open_position())   # (30.0, 12.0)`,
    language: "python",
    complexity: { time: "O(1) amortized per unit traded", space: "O(open lots)" },
  },
];
