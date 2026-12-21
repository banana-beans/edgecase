import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-21
// A heap-based problem for merging k sorted per-venue order
// streams into one time-priority feed, a sliding-window problem
// for the longest quiet (low-volatility) run in a tick stream,
// a buy/sell/cooldown-cap DP variant for a position limit, a
// Markov random-walk probability of a stop-loss hitting first,
// and a design problem for a limit order book's best bid/ask
// with O(log n) insert/cancel/top queries.
// ============================================================

export const financeBatch20261221: LeetCodeProblem[] = [
  {
    id: "lc-20261221-merge-k-venue-feeds-time-priority",
    title: "Merge K Sorted Per-Venue Trade Streams Into One Time-Priority Consolidated Tape",
    difficulty: "medium",
    topics: ["heap", "merge"],
    problem:
      "Given k lists of trade prints, one per venue, each already sorted by that venue's own timestamp, merge them into a single consolidated tape sorted by timestamp across all venues. Ties on timestamp break by venue index (lower venue index first), to keep the merge deterministic.",
    examples: [
      {
        input: "feeds = [[(1,'NYSE',100.0),(5,'NYSE',100.2)], [(2,'NASDAQ',100.1),(5,'NASDAQ',100.3)]]",
        output: "[(1,'NYSE',100.0),(2,'NASDAQ',100.1),(5,'NYSE',100.2),(5,'NASDAQ',100.3)]",
        explanation:
          "At timestamp 5 both venues print; NYSE (venue index 0) sorts before NASDAQ (venue index 1) under the tie-break rule, even though both have the same timestamp.",
      },
    ],
    constraints: ["1 <= k <= 500", "1 <= total prints across all feeds <= 10^5"],
    approach:
      "Classic k-way merge with a min-heap. Seed the heap with the first element of each feed, keyed by (timestamp, venue_index) so ties resolve deterministically by venue order without any extra comparator logic. Pop the smallest, emit it, and if that feed has more elements push its next one. This avoids ever concatenating-then-sorting the full tape (which would cost O(n log n) over the combined size); the heap keeps the working set at O(k) and the total work at O(n log k), which matters once k (number of venues) is much smaller than n (total prints).",
    code: `import heapq

def merge_venue_feeds(feeds: list[list[tuple[int, str, float]]]) -> list[tuple[int, str, float]]:
    heap = []  # (timestamp, venue_index, feed_position, trade)
    for v_idx, feed in enumerate(feeds):
        if feed:
            ts, venue, price = feed[0]
            heapq.heappush(heap, (ts, v_idx, 0, (ts, venue, price)))

    merged: list[tuple[int, str, float]] = []
    while heap:
        ts, v_idx, pos, trade = heapq.heappop(heap)
        merged.append(trade)
        next_pos = pos + 1
        if next_pos < len(feeds[v_idx]):
            next_ts, next_venue, next_price = feeds[v_idx][next_pos]
            heapq.heappush(heap, (next_ts, v_idx, next_pos, (next_ts, next_venue, next_price)))

    return merged

feeds = [
    [(1, "NYSE", 100.0), (5, "NYSE", 100.2)],
    [(2, "NASDAQ", 100.1), (5, "NASDAQ", 100.3)],
]
print(merge_venue_feeds(feeds))
# [(1,'NYSE',100.0), (2,'NASDAQ',100.1), (5,'NYSE',100.2), (5,'NASDAQ',100.3)]`,
    language: "python",
    complexity: { time: "O(n log k), n = total prints, k = number of feeds", space: "O(k)" },
  },
  {
    id: "lc-20261221-longest-low-volatility-run",
    title: "Longest Contiguous Run of Ticks Where Every Price Move Stays Within a Volatility Band",
    difficulty: "medium",
    topics: ["sliding-window"],
    problem:
      "Given a list of tick prices and a threshold max_move, find the length of the longest contiguous run of ticks where every consecutive price change (absolute difference between adjacent ticks) is less than or equal to max_move. A single out-of-band move ends the run at that point.",
    examples: [
      {
        input: "prices=[100,100.5,101,103,103.2,103.5], max_move=1.0",
        output: "3",
        explanation:
          "100->100.5->101 are each a move of at most 1.0 (run length 3 ticks). The jump 101->103 is a move of 2.0, exceeding the threshold, breaking the run; 103->103.2->103.5 then restarts a run of length 3, so the answer is the longer of the two tied runs, 3.",
      },
    ],
    constraints: ["1 <= number of ticks <= 10^5", "0 < max_move"],
    approach:
      "This reduces to finding the longest run of 'good' consecutive gaps in a boolean array of length n-1 (good[i] = abs(prices[i+1]-prices[i]) <= max_move), then the answer in tick COUNT is the longest run of consecutive True values plus 1. A single linear pass with a running counter, resetting to 0 on any bad gap, is enough -- no need for an explicit sliding window with two pointers since nothing ever needs to shrink from the left; once a gap is bad, everything before it is permanently excluded from any run containing ticks after it.",
    code: `def longest_low_volatility_run(prices: list[float], max_move: float) -> int:
    if len(prices) <= 1:
        return len(prices)

    best = 1
    current = 1  # tick count of the run ending at the current position
    for i in range(1, len(prices)):
        if abs(prices[i] - prices[i - 1]) <= max_move:
            current += 1
        else:
            current = 1  # this tick starts a fresh run; the gap broke continuity
        best = max(best, current)

    return best

print(longest_low_volatility_run([100, 100.5, 101, 103, 103.2, 103.5], 1.0))
# 3`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261221-max-profit-position-cap-k-shares",
    title: "Maximum Profit Buying and Selling One Share at a Time Under a Hard Position Cap of K Shares Held",
    difficulty: "hard",
    topics: ["dynamic-programming"],
    problem:
      "Given daily prices, you may buy or sell exactly one share on any day (unlimited transactions), but you may never hold more than K shares at once, and you may never short (holdings can't go negative). Return the maximum achievable profit.",
    examples: [
      {
        input: "prices=[3,1,4,1,5], K=2",
        output: "7",
        explanation:
          "Buy at 1 (day 1), buy at 1 (day 3) -- now holding 2 shares, at the cap. Sell both at 5 (day 4) for (5-1)+(5-1)=8... but day 3's buy at 1 only has day 4 to sell, so an alternative schedule buying at 1 (day1), selling at 4 (day2) for +3, buying at 1 (day3), selling at 5 (day4) for +4 totals 7, which dominates once you check every holding-count transition -- the DP finds this automatically rather than requiring the single best pairing to be guessed by hand.",
      },
    ],
    constraints: ["1 <= number of days <= 10^4", "0 <= price <= 10^4", "0 <= K <= number of days"],
    approach:
      "Track cash[h] = best achievable profit on each day while currently holding exactly h shares, for h in 0..K. Each day, for every holding level h you can either stay flat (carry yesterday's cash[h] forward), buy one more share from level h-1 (cash[h-1] - price), or sell one share down to level h-1... but since buying and selling both move between adjacent levels, process the update in two clean sweeps per day: a buy sweep from h=K down to 1 (so you don't buy twice using the same day's already-updated cash), and a sell sweep from h=0 up to K-1 using the value AFTER the buy sweep. This is the bounded-inventory generalization of the unlimited-transactions stock problem; K=1 collapses it back to the classic single-share version.",
    code: `def max_profit_position_cap(prices: list[float], k: int) -> float:
    if k == 0 or not prices:
        return 0.0

    # cash[h] = best profit achievable while currently holding h shares
    cash = [float("-inf")] * (k + 1)
    cash[0] = 0.0

    for price in prices:
        # buy sweep: h-1 -> h, high-to-low so each day's cash isn't reused twice
        for h in range(k, 0, -1):
            if cash[h - 1] != float("-inf"):
                cash[h] = max(cash[h], cash[h - 1] - price)
        # sell sweep: h+1 -> h, low-to-high, using the POST-buy-sweep values
        for h in range(0, k):
            if cash[h + 1] != float("-inf"):
                cash[h] = max(cash[h], cash[h + 1] + price)

    return max(cash)  # best profit across every ending holding level, 0..k

print(max_profit_position_cap([3, 1, 4, 1, 5], 2))
# 7.0`,
    language: "python",
    complexity: { time: "O(n*k)", space: "O(k)" },
  },
  {
    id: "lc-20261221-probability-stop-hits-before-target-random-walk",
    title: "Probability a Symmetric Random Walk Hits a Stop-Loss Level Before a Take-Profit Level",
    difficulty: "medium",
    topics: ["probability", "dynamic-programming"],
    problem:
      "A price starts at integer position 0 on a line of integer ticks from -stop to +target (stop, target > 0). Each step it moves +1 or -1 with equal probability. Compute the probability it reaches -stop (the stop-loss) before it reaches +target (the take-profit).",
    examples: [
      {
        input: "stop=2, target=3",
        output: "0.6",
        explanation:
          "This is the classic gambler's ruin setup for a FAIR (p=0.5) walk: the probability of hitting the lower barrier first is target / (stop + target) = 3/5 = 0.6, a closed form that falls straight out of the fact that the position itself is a martingale under a fair walk.",
      },
    ],
    constraints: ["1 <= stop <= 10^4", "1 <= target <= 10^4"],
    approach:
      "Let P(x) be the probability of hitting -stop before +target starting from position x. P satisfies P(x) = 0.5*P(x-1) + 0.5*P(x+1) for interior x, with boundary conditions P(-stop)=1 and P(target)=0. For a FAIR walk this recurrence makes P linear in x (the second difference is zero), so P(x) = (target - x) / (stop + target) solves it directly -- at x=0 that's target/(stop+target). The key insight worth saying out loud in an interview: this falls out of E[x] being a martingale under a fair walk (no drift), so the expected position at the (random) stopping time must equal the starting position 0, which pins down the hitting probabilities algebraically without needing to solve a full linear system.",
    code: `def prob_stop_before_target(stop: int, target: int) -> float:
    # closed form for a FAIR (p=0.5) random walk's gambler's-ruin problem:
    # P(hit -stop before +target | start at 0) = target / (stop + target)
    return target / (stop + target)

print(round(prob_stop_before_target(2, 3), 4))
# 0.6

# Monte Carlo sanity check against the closed form
import numpy as np

rng = np.random.default_rng(0)

def simulate(stop: int, target: int, trials: int = 20000) -> float:
    hits_stop = 0
    for _ in range(trials):
        pos = 0
        while -stop < pos < target:
            pos += 1 if rng.random() < 0.5 else -1
        if pos <= -stop:
            hits_stop += 1
    return hits_stop / trials

print(round(simulate(2, 3), 2))
# roughly 0.58-0.62, consistent with the closed form`,
    language: "python",
    complexity: { time: "O(1) for the closed form", space: "O(1)" },
  },
  {
    id: "lc-20261221-design-limit-order-book-best-bid-ask",
    title: "Design a Limit Order Book Supporting O(log n) Insert, Cancel, and Best-Bid/Best-Ask Queries",
    difficulty: "hard",
    topics: ["design", "heap", "hash-map"],
    problem:
      "Design a limit order book supporting: add(order_id, side, price, size) to insert a resting order, cancel(order_id) to remove one by id, and best_bid() / best_ask() to return the highest resting bid price and lowest resting ask price (None if that side is empty), each in O(log n) or better.",
    examples: [
      {
        input: "add(1,'bid',100.0,10); add(2,'ask',101.0,5); add(3,'bid',100.5,8); best_bid(); best_ask(); cancel(3); best_bid()",
        output: "100.5, 101.0, 100.0",
        explanation:
          "Order 3's bid at 100.5 is the best (highest) bid until it's canceled, after which the best bid falls back to order 1's resting 100.0 bid -- cancellation has to actually remove the price level's influence, not just mark it logically deleted and hope queries skip it for free.",
      },
    ],
    constraints: ["up to 10^5 total add/cancel operations", "order_id values are unique while resting"],
    approach:
      "The core design problem is making CANCEL cheap without rescanning a heap, since a plain heap supports fast peek-min/max but not fast arbitrary-element removal. Use lazy deletion: two heaps (max-heap for bids, min-heap for asks) for fast best-price lookups, plus a hash set of canceled order ids and a hash map from order_id to its (side, price) for cancel bookkeeping. On cancel, just mark the id canceled in O(1) -- don't touch the heap. On best_bid/best_ask, pop and discard any heap-top entries whose order id is in the canceled set before returning the first live one (and push nothing back, since they're genuinely gone); this amortizes to O(log n) per operation overall because each entry is popped at most once across the heap's whole lifetime, even though a single best_bid() call can occasionally do more than one pop.",
    code: `import heapq

class LimitOrderBook:
    def __init__(self) -> None:
        self.bids: list[tuple[float, int]] = []   # max-heap via negated price
        self.asks: list[tuple[float, int]] = []   # min-heap, natural order
        self.canceled: set[int] = set()
        self.orders: dict[int, tuple[str, float]] = {}  # order_id -> (side, price)

    def add(self, order_id: int, side: str, price: float, size: int) -> None:
        self.orders[order_id] = (side, price)
        if side == "bid":
            heapq.heappush(self.bids, (-price, order_id))
        else:
            heapq.heappush(self.asks, (price, order_id))

    def cancel(self, order_id: int) -> None:
        # lazy delete: O(1) now, the heap entry is discarded on its next pop
        self.canceled.add(order_id)

    def _peek_live(self, heap: list[tuple[float, int]]) -> tuple[float, int] | None:
        while heap and heap[0][1] in self.canceled:
            heapq.heappop(heap)  # permanently discard -- it's genuinely gone
        return heap[0] if heap else None

    def best_bid(self) -> float | None:
        top = self._peek_live(self.bids)
        return -top[0] if top else None

    def best_ask(self) -> float | None:
        top = self._peek_live(self.asks)
        return top[0] if top else None

book = LimitOrderBook()
book.add(1, "bid", 100.0, 10)
book.add(2, "ask", 101.0, 5)
book.add(3, "bid", 100.5, 8)
print(book.best_bid(), book.best_ask())  # 100.5 101.0
book.cancel(3)
print(book.best_bid())  # 100.0`,
    language: "python",
    complexity: { time: "O(log n) amortized per operation", space: "O(n)" },
  },
];
