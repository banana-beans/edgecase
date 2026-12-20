import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-20
// A task-scheduler-style heap problem for clearing per-symbol
// cancel requests under a cooldown, a shortest-subarray problem
// for signed trade volumes using a monotonic deque on prefix
// sums, a minimum-holding-period variant of the stock DP, a
// coupon-collector probability problem for tick-size buckets,
// and a design problem for an O(1) sliding-window mean/variance
// tracker.
// ============================================================

export const financeBatch20261220: LeetCodeProblem[] = [
  {
    id: "lc-20261220-min-ticks-clear-cancels-per-symbol-cooldown",
    title: "Minimum Ticks to Clear All Pending Order Cancellations With a Per-Symbol Cooldown",
    difficulty: "hard",
    topics: ["heap", "greedy"],
    problem:
      "Given a list of pending cancellation requests, each tagged with the symbol it targets, and an integer n: processing a cancellation for a given symbol requires a cooldown of n ticks before another cancellation for that SAME symbol can be processed (a venue rate limit, per symbol). Each tick you may process one cancellation for any symbol currently off cooldown with pending work, or idle. Return the minimum number of ticks needed to process every pending cancellation.",
    examples: [
      {
        input: "cancels=['AAPL','AAPL','AAPL','MSFT','MSFT','MSFT'], n=2",
        output: "8",
        explanation:
          "One optimal schedule is AAPL, MSFT, idle, AAPL, MSFT, idle, AAPL, MSFT -- every repeat of the same symbol is at least n+1=3 ticks apart, and 8 ticks is the minimum needed given only 2 distinct symbols to interleave while each one cools down.",
      },
    ],
    constraints: ["1 <= number of pending cancels <= 10^5", "0 <= n <= 100"],
    approach:
      "This is the classic CPU task scheduler problem with symbols in place of tasks. Keep a max-heap of remaining counts per symbol (negated, since heapq is a min-heap) for symbols currently off cooldown, and a FIFO queue of symbols on cooldown paired with the tick they become available again. Each tick: first release any cooldown entries whose available tick has arrived back into the heap, then pop the symbol with the most remaining work and process one unit of it, pushing it onto the cooldown queue with availability tick = now + n + 1 if it still has remaining work. The queue stays naturally ordered by availability since exactly one item is processed per tick and n is constant, so a plain deque suffices -- no need to re-sort it.",
    code: `from collections import Counter, deque
import heapq

def min_ticks_to_clear_cancels(cancels: list[str], n: int) -> int:
    counts = Counter(cancels)
    heap = [-c for c in counts.values()]
    heapq.heapify(heap)
    cooldown: deque[tuple[int, int]] = deque()  # (tick_available_again, neg_remaining)
    tick = 0

    while heap or cooldown:
        tick += 1
        # release any symbol whose cooldown just expired back into the heap
        if cooldown and cooldown[0][0] == tick:
            heapq.heappush(heap, cooldown.popleft()[1])
        if heap:
            remaining = heapq.heappop(heap) + 1  # one fewer pending (still <= 0)
            if remaining < 0:
                cooldown.append((tick + n + 1, remaining))
        # else: heap empty but cooldown non-empty -- this tick is a forced idle

    return tick

print(min_ticks_to_clear_cancels(["AAPL", "AAPL", "AAPL", "MSFT", "MSFT", "MSFT"], 2))
# 8`,
    language: "python",
    complexity: { time: "O(n log k), k = number of distinct symbols", space: "O(k)" },
  },
  {
    id: "lc-20261220-shortest-window-signed-volume-liquidity-target",
    title: "Shortest Contiguous Run of Trades Whose Cumulative Signed Volume Reaches a Liquidity Target",
    difficulty: "hard",
    topics: ["sliding-window", "monotonic-deque", "prefix-sum"],
    problem:
      "Given a list of signed trade volumes (positive for buys, negative for sells), find the length of the shortest contiguous run of trades whose volumes sum to at least a target K. Return -1 if no such run exists. Volumes can be negative, so a simple two-pointer shrink-from-left window does not directly apply.",
    examples: [
      {
        input: "volumes=[2,-1,2,4,3], target=7",
        output: "2",
        explanation:
          "The window [4,3] (the last two trades) sums to 7, meeting the target in just 2 trades. No shorter window anywhere reaches 7 -- the negative trade in the middle means a longer prefix doesn't monotonically help the way it would if every volume were positive.",
      },
    ],
    constraints: ["1 <= number of trades <= 10^5", "-10^4 <= volume <= 10^4", "-10^9 <= target <= 10^9"],
    approach:
      "Because volumes can be negative, a plain two-pointer window can't safely shrink from the left (a shorter window isn't guaranteed to have a smaller sum). Work on prefix sums instead: build prefix[0..n], then for each right endpoint find the earliest index i with prefix[right]-prefix[i] >= target. Maintain a deque of indices with strictly increasing prefix values -- when the current right satisfies the target against the deque's front, that front index gives the shortest window ending here and can be popped (any later right only makes right-i larger using that same i). Before appending the current index, pop any deque tail whose prefix value is >= the current prefix value, since that tail index could never beat the current one for a future right.",
    code: `from collections import deque

def shortest_window_reaching_target(volumes: list[int], target: int) -> int:
    n = len(volumes)
    prefix = [0] * (n + 1)
    for i, v in enumerate(volumes):
        prefix[i + 1] = prefix[i] + v

    dq: deque[int] = deque()  # indices into prefix, kept at strictly increasing values
    best = n + 1

    for right in range(n + 1):
        # this index can satisfy the target for the current right -- and any
        # LATER right only grows the window using this same left, so pop it now
        while dq and prefix[right] - prefix[dq[0]] >= target:
            best = min(best, right - dq.popleft())
        # drop any tail index whose prefix is already >= current -- it can
        # never produce a shorter window than using the current index instead
        while dq and prefix[dq[-1]] >= prefix[right]:
            dq.pop()
        dq.append(right)

    return best if best <= n else -1

print(shortest_window_reaching_target([2, -1, 2, 4, 3], 7))
# 2`,
    language: "python",
    complexity: { time: "O(n)", space: "O(n)" },
  },
  {
    id: "lc-20261220-max-profit-minimum-holding-period",
    title: "Maximum Profit From Stock Trades With a Mandatory Minimum Holding Period",
    difficulty: "hard",
    topics: ["dynamic-programming"],
    problem:
      "Given a stock's daily prices and an integer min_hold, find the maximum total profit from any number of non-overlapping buy-then-sell round trips, where a position must be held for at least min_hold days before it can be sold (at most one share held at a time).",
    examples: [
      {
        input: "prices=[1,2,3,0,2], min_hold=2",
        output: "2",
        explanation:
          "Buy on day 0 at price 1, hold through day 1, sell on day 2 at price 3 (held exactly 2 days, satisfying the minimum) for a profit of 2. Buying again on day 3 at price 0 would need day 5 to sell after a 2-day hold, which doesn't exist, so profit 2 is the best achievable.",
      },
    ],
    constraints: ["1 <= number of days <= 10^5", "0 <= price <= 10^4", "1 <= min_hold <= number of days"],
    approach:
      "Track two running states per day: cash[i] (best profit, not holding, through day i) and hold[i] (best net value -- profit so far minus purchase cost -- if holding a share bought on or before day i). hold[i] updates from either keeping yesterday's held position or buying today funded by yesterday's cash. The key move is that selling today can only use a hold value from AT LEAST min_hold days ago: sell_today = hold[i - min_hold] + price[i], which is valid because hold[i - min_hold] already reflects a purchase made on some day <= i - min_hold, so the holding duration is guaranteed to be at least min_hold. cash[i] = max(cash[i-1], sell_today). This generalizes the classic cooldown DP by replacing a fixed 1-day lag with an arbitrary min_hold lag.",
    code: `def max_profit_min_hold(prices: list[float], min_hold: int) -> float:
    n = len(prices)
    NEG = float("-inf")
    cash = [0.0] * n   # best profit, not holding, through day i
    hold = [NEG] * n    # best (profit so far - cost), holding a share bought by day i

    for i in range(n):
        prev_cash = cash[i - 1] if i > 0 else 0.0
        prev_hold = hold[i - 1] if i > 0 else NEG
        hold[i] = max(prev_hold, prev_cash - prices[i])  # keep holding, or buy today

        sell_today = NEG
        if i >= min_hold and hold[i - min_hold] != NEG:
            # hold[i - min_hold] reflects a buy made >= min_hold days ago --
            # selling now always satisfies the minimum holding requirement
            sell_today = hold[i - min_hold] + prices[i]

        cash[i] = max(prev_cash, sell_today)

    return cash[-1] if n > 0 else 0.0

print(max_profit_min_hold([1, 2, 3, 0, 2], 2))
# 2.0`,
    language: "python",
    complexity: { time: "O(n)", space: "O(n), reducible to O(min_hold) with a circular buffer" },
  },
  {
    id: "lc-20261220-expected-ticks-coupon-collector-tick-buckets",
    title: "Expected Number of Ticks to Observe Every One of N Distinct Tick-Size Buckets At Least Once",
    difficulty: "medium",
    topics: ["probability", "expected-value"],
    problem:
      "Each tick, a price move is classified into one of N equally likely tick-size buckets, independent of history. Compute the expected number of ticks until every one of the N buckets has been observed at least once.",
    examples: [
      {
        input: "n_buckets=5",
        output: "11.42",
        explanation:
          "This is the coupon collector problem: the expected wait is N times the Nth harmonic number, H_N = sum_{k=1}^{N} 1/k. For N=5, H_5 = 1 + 1/2 + 1/3 + 1/4 + 1/5 = 2.2833..., so the expected number of ticks is 5 * 2.2833 = 11.4167, rounding to 11.42.",
      },
    ],
    constraints: ["1 <= n_buckets <= 10^4"],
    approach:
      "Split the process into N phases by how many distinct buckets have been seen so far. In phase k (having already seen k-1 distinct buckets), each tick lands on a new, not-yet-seen bucket with probability (N-k+1)/N, independent of past ticks -- that's a geometric random variable, with expected wait N/(N-k+1) ticks to finish this phase. Summing the N phases gives E_total = sum_{k=1}^{N} N/(N-k+1), which reindexes to N * sum_{j=1}^{N} 1/j = N * H_N, the Nth harmonic number. This closed form avoids simulating anything, and grows like N*ln(N) rather than linearly in N -- each additional bucket gets proportionally harder to complete as the collection nears full.",
    code: `def expected_ticks_all_buckets(n_buckets: int) -> float:
    # closed form: E = N * H_N, the Nth harmonic number
    harmonic = sum(1 / k for k in range(1, n_buckets + 1))
    return n_buckets * harmonic

print(round(expected_ticks_all_buckets(5), 2))
# 11.42

# Monte Carlo sanity check against the closed form
import numpy as np

rng = np.random.default_rng(0)

def simulate_avg_ticks(n_buckets: int, trials: int = 5000) -> float:
    totals = np.empty(trials)
    for t in range(trials):
        seen: set[int] = set()
        ticks = 0
        while len(seen) < n_buckets:
            ticks += 1
            seen.add(int(rng.integers(0, n_buckets)))
        totals[t] = ticks
    return float(totals.mean())

print(round(simulate_avg_ticks(5), 2))
# roughly 11.3-11.5, consistent with the closed form`,
    language: "python",
    complexity: { time: "O(N) for the closed form", space: "O(1)" },
  },
  {
    id: "lc-20261220-design-sliding-window-mean-variance-tracker",
    title: "Design a Fixed-Capacity Ring Buffer That Tracks O(1) Running Mean and Variance of the Last N Trade Prices",
    difficulty: "medium",
    topics: ["design", "queue"],
    problem:
      "Design a data structure that holds the last N trade prices -- once capacity N is reached, adding a new price evicts the oldest one -- and supports add(price) in O(1), and mean() / variance() queries in O(1), without rescanning the window on every call.",
    examples: [
      {
        input: "capacity=3; add(100.0); add(101.0); add(99.0); add(102.0)",
        output: "mean()=100.6667; variance()=1.5556",
        explanation:
          "After the 4th add, the window holds only the last 3 prices [101.0, 99.0, 102.0] since the capacity of 3 evicted the oldest price (100.0). The mean and (population) variance are computed over exactly those 3 values, maintained incrementally rather than recomputed from a full rescan.",
      },
    ],
    constraints: ["1 <= capacity <= 10^5", "any real-valued price"],
    approach:
      "Maintain a deque of the window's current values alongside a running sum and running sum-of-squares. On add: append the new price, add it into both running totals, and if the window now exceeds capacity, pop the oldest price and subtract it back out of both totals. mean() is sum/n; variance() is sum_sq/n - mean^2 (the identity Var(X) = E[X^2] - E[X]^2), clamped at 0 since repeated floating-point subtraction can occasionally push it a hair negative due to cancellation. This trades a small amount of numerical precision for true O(1) updates and queries -- a production system would periodically recompute from scratch to bound long-run drift.",
    code: `from collections import deque

class SlidingStats:
    def __init__(self, capacity: int) -> None:
        self.capacity = capacity
        self.window: deque[float] = deque()
        self.total = 0.0
        self.total_sq = 0.0

    def add(self, price: float) -> None:
        self.window.append(price)
        self.total += price
        self.total_sq += price * price
        if len(self.window) > self.capacity:
            old = self.window.popleft()
            self.total -= old
            self.total_sq -= old * old

    def mean(self) -> float:
        n = len(self.window)
        return self.total / n if n else 0.0

    def variance(self) -> float:
        n = len(self.window)
        if n == 0:
            return 0.0
        m = self.mean()
        # clamp: repeated subtraction can push this a hair below zero
        return max(self.total_sq / n - m * m, 0.0)

stats = SlidingStats(capacity=3)
for p in [100.0, 101.0, 99.0, 102.0]:
    stats.add(p)
print(round(stats.mean(), 4), round(stats.variance(), 4))
# 100.6667 1.5556 -- computed over the last 3 prices [101.0, 99.0, 102.0]`,
    language: "python",
    complexity: { time: "O(1) amortized per add/mean/variance call", space: "O(capacity)" },
  },
];
