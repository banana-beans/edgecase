import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-10
// A bucket-and-heap top-K aggregation problem, a sliding-window
// variant bounding loss days in a holding period, the classic
// at-most-two-transactions stock DP, a gambler's-ruin probability
// problem for inventory risk, and a price-time priority order
// matching engine (design).
// ============================================================

export const financeBatch20261210: LeetCodeProblem[] = [
  {
    id: "lc-20261210-top-k-tickers-by-volume",
    title: "Top K Tickers by Total Trade Volume",
    difficulty: "medium",
    topics: ["heap", "hash-table"],
    problem:
      "Given a stream of (ticker, volume) trade records, return the K tickers with the highest total traded volume, as a list sorted descending by total volume, with ties broken by ticker in ascending alphabetical order.",
    examples: [
      {
        input:
          'records = [("AAPL", 100), ("MSFT", 50), ("AAPL", 80), ("GOOG", 120), ("MSFT", 90)], k = 2',
        output: '["AAPL", "MSFT"]',
        explanation:
          "Aggregated totals: AAPL = 180, MSFT = 140, GOOG = 120. The two highest totals belong to AAPL and MSFT, in that order.",
      },
    ],
    constraints: ["1 <= records.length <= 10^5", "1 <= k <= number of distinct tickers"],
    approach:
      "First aggregate total volume per ticker in a hash map in O(n). Finding the top k out of m distinct tickers doesn't need a full O(m log m) sort: build a list of (-volume, ticker) tuples for every distinct ticker and heapify it in O(m), then pop k times. Negating volume turns 'largest volume first' into 'smallest tuple first', which is exactly what a min-heap pops, and because the ticker field isn't negated, a tie in volume naturally breaks toward the alphabetically smaller ticker with no extra tie-break logic needed. Total cost O(m + k log m), better than sorting all m tickers when k is much smaller than m.",
    code: `import heapq
from collections import defaultdict


def top_k_tickers_by_volume(records: list[tuple[str, int]], k: int) -> list[str]:
    totals: dict[str, int] = defaultdict(int)
    for ticker, volume in records:
        totals[ticker] += volume

    # negate volume so the min-heap's smallest tuple is the largest volume;
    # ticker is left un-negated so a volume tie breaks toward the smaller name
    heap = [(-volume, ticker) for ticker, volume in totals.items()]
    heapq.heapify(heap)

    return [heapq.heappop(heap)[1] for _ in range(k)]


records = [("AAPL", 100), ("MSFT", 50), ("AAPL", 80), ("GOOG", 120), ("MSFT", 90)]
print(top_k_tickers_by_volume(records, k=2))
# ["AAPL", "MSFT"]`,
    language: "python",
    complexity: { time: "O(n + m + k log m)", space: "O(m)" },
  },
  {
    id: "lc-20261210-longest-window-at-most-k-loss-days",
    title: "Longest Holding Window With At Most K Loss Days",
    difficulty: "medium",
    topics: ["sliding-window", "two-pointers"],
    problem:
      "Given a boolean array where True marks a day with negative P&L (a loss day) over a continuous holding period, and an integer k, return the length of the longest contiguous window containing at most k loss days.",
    examples: [
      {
        input: "is_loss = [False, False, True, False, True, True, False], k = 1",
        output: "4",
        explanation:
          "The window at indices 0..3 (False, False, True, False) contains exactly 1 loss day and has length 4. No window of length 5 or more stays within the 1-loss-day budget.",
      },
    ],
    constraints: ["1 <= is_loss.length <= 10^5", "0 <= k <= is_loss.length"],
    approach:
      "Classic two-pointer sliding window, the same pattern as 'longest subarray with at most k zeros flipped'. Advance a right pointer, incrementing a running loss-day count whenever is_loss[right] is True. The window's loss count only ever needs to shrink, never needs recomputation from scratch, so whenever that count exceeds k, advance the left pointer (decrementing the count if the day leaving the window was itself a loss day) until the window is valid again. Track the best (right - left + 1) seen at every step. Each index is visited by each pointer at most once, giving O(n) total time and O(1) extra space.",
    code: `def longest_window_at_most_k_losses(is_loss: list[bool], k: int) -> int:
    left = 0
    loss_count = 0
    best = 0

    for right, loss in enumerate(is_loss):
        if loss:
            loss_count += 1

        while loss_count > k:
            if is_loss[left]:
                loss_count -= 1
            left += 1

        best = max(best, right - left + 1)

    return best


is_loss = [False, False, True, False, True, True, False]
print(longest_window_at_most_k_losses(is_loss, k=1))
# 4`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261210-max-profit-at-most-two-transactions",
    title: "Maximum Profit With At Most Two Non-Overlapping Transactions",
    difficulty: "hard",
    topics: ["dynamic-programming"],
    problem:
      "Given daily prices, you may complete at most two non-overlapping buy-sell transactions (you must sell before buying again). Return the maximum achievable profit.",
    examples: [
      {
        input: "prices = [3, 3, 5, 0, 0, 3, 1, 4]",
        output: "6",
        explanation:
          "Buy at 0 (index 3), sell at 3 (index 5): profit 3. Buy at 1 (index 6), sell at 4 (index 7): profit 3. Total: 3 + 3 = 6, which beats any single transaction or other pairing of two.",
      },
    ],
    constraints: ["1 <= prices.length <= 10^5"],
    approach:
      "Track four running values, each the best achievable profit through a specific point in the state sequence buy1 -> sell1 -> buy2 -> sell2: buy1 (max profit after first buy, i.e. negative cost), sell1 (max profit after closing the first trade), buy2 (max profit after a second buy, funded by sell1's proceeds), sell2 (max profit after closing the second trade). Each day, update them in this exact order so buy2 can use the SAME day's sell1 (allowing back-to-back buy-sell-buy-sell on one day when prices make that optimal), which is why this generalizes cleanly to 'at most 2' rather than needing to force a gap day between trades. The answer is sell2, since any unsold position is strictly dominated by having sold it. O(n) time, O(1) space -- no need for the more general O(n*k) DP when k is fixed at 2.",
    code: `def max_profit_two_transactions(prices: list[int]) -> int:
    if not prices:
        return 0

    buy1 = -prices[0]
    sell1 = 0
    buy2 = -prices[0]
    sell2 = 0

    for price in prices[1:]:
        buy1 = max(buy1, -price)
        sell1 = max(sell1, buy1 + price)
        buy2 = max(buy2, sell1 - price)
        sell2 = max(sell2, buy2 + price)

    return sell2


prices = [3, 3, 5, 0, 0, 3, 1, 4]
print(max_profit_two_transactions(prices))
# 6`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261210-gamblers-ruin-inventory-risk",
    title: "Gambler's Ruin: Probability a Market Maker's Inventory Hits Zero Before a Target",
    difficulty: "hard",
    topics: ["probability", "math"],
    problem:
      "A market maker's unit inventory does a random walk: each tick it goes up by 1 with probability p and down by 1 with probability q = 1 - p, starting at i units, with absorbing barriers at 0 (forced wind-down) and N (position limit reached). Compute the probability inventory hits 0 before it hits N.",
    examples: [
      {
        input: "p = 0.5, i = 3, N = 10",
        output: "0.7",
        explanation:
          "At p = q = 0.5 (a fair, driftless walk), the classical gambler's-ruin result reduces to a linear formula: probability of ruin = (N - i) / N = (10 - 3) / 10 = 0.7.",
      },
    ],
    constraints: ["0 < p < 1", "0 <= i <= N", "1 <= N <= 10^4"],
    approach:
      "This is the textbook gambler's ruin problem. Let r = q/p. When p != q (r != 1), the probability of reaching N before 0, starting from i, is (1 - r^i) / (1 - r^N); the probability of ruin (hitting 0 first) is 1 minus that. When p = q = 0.5, the walk has no drift and the formula degenerates to the simple linear case: probability of ruin = (N - i) / N. The closed form is O(1) to evaluate (ignoring the cost of r^i and r^N themselves); a direct Monte Carlo simulation of the actual random walk is a good independent sanity check that the formula and its p=0.5 special case are both being applied correctly.",
    code: `def prob_ruin_before_target(p: float, i: int, N: int) -> float:
    q = 1 - p
    if p == q:
        # driftless walk: ruin probability is purely linear in starting position
        return (N - i) / N

    r = q / p
    prob_reach_target_first = (1 - r ** i) / (1 - r ** N)
    return 1 - prob_reach_target_first


print(round(prob_ruin_before_target(p=0.5, i=3, N=10), 4))
# 0.7

# sanity check via direct simulation of the actual random walk
import random


def simulate_ruin(p: float, i: int, N: int, trials: int = 200_000) -> float:
    ruins = 0
    for _ in range(trials):
        pos = i
        while 0 < pos < N:
            pos += 1 if random.random() < p else -1
        if pos == 0:
            ruins += 1
    return ruins / trials


print(round(simulate_ruin(0.5, 3, 10), 2))
# close to 0.7`,
    language: "python",
    complexity: { time: "O(log i + log N) for the closed form via exponentiation", space: "O(1)" },
  },
  {
    id: "lc-20261210-price-time-priority-matching-engine",
    title: "Design a Price-Time Priority Order Matching Engine",
    difficulty: "hard",
    topics: ["design", "heap"],
    problem:
      "Design a single-symbol matching engine. submit(order_id, side, price, size) adds an incoming limit order and immediately matches it against resting orders on the opposite side wherever prices cross (incoming buy price >= a resting ask price, or incoming sell price <= a resting bid price), filling at the RESTING order's price, oldest-at-that-price-first. Any unfilled remainder rests in the book. Return the list of fills as (resting_order_id, fill_price, fill_size) tuples, in the order they occurred.",
    examples: [
      {
        input:
          'submit(1, "sell", 101, 10); submit(2, "sell", 101, 5); submit(3, "buy", 101, 12)',
        output: "[(1, 101, 10), (2, 101, 2)]",
        explanation:
          "Both resting asks are at 101, so the incoming buy for 12 matches price-time priority: it fully fills against order 1 (10 units, the older order at that price) first, then partially fills against order 2 for the remaining 2 units, leaving order 2 resting with 3 units left.",
      },
    ],
    constraints: ["up to 10^5 submit calls", "sizes and prices are positive integers"],
    approach:
      "Maintain two heaps for resting orders -- a min-heap of (price, sequence_number, order_id) for asks and a max-heap (via negated price) of (-price, sequence_number, order_id) for bids -- plus a dict of order_id -> remaining size. A monotonically increasing sequence number breaks ties by arrival order, giving time priority at a given price level for free from the heap's own tuple comparison. On submit(), while the incoming order still has size left AND the opposite book's best price crosses the incoming price, pop the opposite book's top, fill the smaller of the two remaining sizes at the RESTING order's price, decrement both sides' remaining size, and push the resting order back only if it still has size left (it keeps its original sequence number, preserving its original time priority). Once no more crosses are possible, push whatever incoming size remains onto its own side as a new resting order.",
    code: `import heapq
import itertools


class MatchingEngine:
    def __init__(self) -> None:
        self.bids: list[tuple[int, int, int]] = []  # (-price, seq, order_id)
        self.asks: list[tuple[int, int, int]] = []  # (price, seq, order_id)
        self.remaining: dict[int, int] = {}
        self._seq = itertools.count()

    def submit(self, order_id: int, side: str, price: int, size: int):
        fills = []
        self.remaining[order_id] = size
        book, opposite = (self.bids, self.asks) if side == "buy" else (self.asks, self.bids)

        while self.remaining[order_id] > 0 and opposite:
            top_price, top_seq, top_id = opposite[0]
            resting_price = top_price if side == "buy" else -top_price

            if self.remaining.get(top_id, 0) == 0:
                heapq.heappop(opposite)  # stale: already fully filled earlier, discard
                continue

            crosses = price >= resting_price if side == "buy" else price <= resting_price
            if not crosses:
                break  # best opposite price no longer crosses -- nothing more to match

            fill_size = min(self.remaining[order_id], self.remaining[top_id])
            fills.append((top_id, resting_price, fill_size))
            self.remaining[order_id] -= fill_size
            self.remaining[top_id] -= fill_size

            heapq.heappop(opposite)
            if self.remaining[top_id] > 0:
                heapq.heappush(opposite, (top_price, top_seq, top_id))  # keep time priority

        if self.remaining[order_id] > 0:
            seq = next(self._seq)
            entry = (-price, seq, order_id) if side == "buy" else (price, seq, order_id)
            heapq.heappush(book, entry)

        return fills


engine = MatchingEngine()
engine.submit(1, "sell", 101, 10)
engine.submit(2, "sell", 101, 5)
print(engine.submit(3, "buy", 101, 12))
# [(1, 101, 10), (2, 101, 2)]`,
    language: "python",
    complexity: { time: "O(log n) amortized per fill/rest", space: "O(n)" },
  },
];
