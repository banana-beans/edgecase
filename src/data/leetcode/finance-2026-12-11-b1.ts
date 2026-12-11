import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-11
// A fixed-size min-heap tracking the top-K order sizes in a live
// stream, a positive-sum sliding window bounding trades under a
// notional budget, the generalized at-most-K-transactions stock
// DP, a reflecting-boundary inventory Markov chain solved via its
// balance equations (not naive power iteration), and a sliding
// time-window VWAP tracker (design).
// ============================================================

export const financeBatch20261211: LeetCodeProblem[] = [
  {
    id: "lc-20261211-top-k-order-sizes-streaming",
    title: "Top K Largest Order Sizes Seen So Far in a Live Order Stream",
    difficulty: "medium",
    topics: ["heap"],
    problem:
      "Process a live stream of incoming order sizes one at a time. After each new order arrives, report the K largest order sizes seen so far (including the new one), as a list sorted descending. Do this in better than O(n log n) work per call.",
    examples: [
      {
        input: "k = 2; add(5); add(1); add(9); add(3); add(7)",
        output: "[5], [5, 1], [9, 5], [9, 5], [9, 7]",
        explanation:
          "After add(9), the top 2 of {5, 1, 9} are {9, 5}. After add(3), {5, 1, 9, 3}'s top 2 are still {9, 5} since 3 doesn't crack the top 2. After add(7), {5, 1, 9, 3, 7}'s top 2 become {9, 7}, since 7 displaces 5.",
      },
    ],
    constraints: ["1 <= k", "up to 10^5 total add() calls"],
    approach:
      "Maintain a min-heap that is never allowed to hold more than k elements -- its top is always the SMALLEST of the current top-k, the natural element to evict the instant a bigger one arrives. On add(), push the new size, then if the heap now holds more than k elements, pop the top (the smallest of the top-k survives the cut only if something smaller doesn't bump it out). Reporting the sorted top-k costs O(k log k) since k is a small bound, not the full stream length n, which is what makes this better than re-sorting everything seen so far on every call.",
    code: `import heapq


class TopKOrders:
    def __init__(self, k: int) -> None:
        self.k = k
        self.heap: list[int] = []  # min-heap holding the current top k sizes

    def add(self, size: int) -> list[int]:
        heapq.heappush(self.heap, size)
        if len(self.heap) > self.k:
            heapq.heappop(self.heap)  # evict the smallest of the current top k
        return sorted(self.heap, reverse=True)


tracker = TopKOrders(k=2)
print(tracker.add(5))  # [5]
print(tracker.add(1))  # [5, 1]
print(tracker.add(9))  # [9, 5]
print(tracker.add(3))  # [9, 5]
print(tracker.add(7))  # [9, 7]`,
    language: "python",
    complexity: { time: "O(log k) per add, O(k log k) to report", space: "O(k)" },
  },
  {
    id: "lc-20261211-longest-affordable-trade-run",
    title: "Longest Contiguous Run of Trades Affordable Under a Fixed Notional Budget",
    difficulty: "medium",
    topics: ["sliding-window", "two-pointers"],
    problem:
      "Given an array of positive trade notional values and a fixed budget, return the length of the longest contiguous subarray whose notional values sum to at most budget.",
    examples: [
      {
        input: "notional = [60, 40, 10, 90, 20], budget = 110",
        output: "3",
        explanation:
          "The window at indices 0..2 (60, 40, 10) sums to exactly 110, within budget, giving length 3. Every window of length 4 or more sums past 110, so 3 is optimal.",
      },
    ],
    constraints: ["1 <= notional.length <= 10^5", "every notional value is strictly positive", "0 <= budget"],
    approach:
      "Because every notional value is positive, the running window sum only ever grows as the right pointer advances, which is exactly the monotonicity a two-pointer sliding window needs. Expand right, adding each new value to a running sum; whenever that sum exceeds budget, shrink from the left, subtracting values back out, until the window is affordable again. Track the best (right - left + 1) seen at any point. Each index is touched by each pointer at most once, giving O(n) total time with O(1) extra space -- no need to recompute a window's sum from scratch on every shrink.",
    code: `def longest_affordable_run(notional: list[int], budget: int) -> int:
    left = 0
    window_sum = 0
    best = 0

    for right, amount in enumerate(notional):
        window_sum += amount

        # positive values guarantee the window sum only grows as right
        # advances -- shrinking from the left is the only way back under
        # budget, which is exactly what makes two pointers valid here
        while window_sum > budget:
            window_sum -= notional[left]
            left += 1

        best = max(best, right - left + 1)

    return best


notional = [60, 40, 10, 90, 20]
print(longest_affordable_run(notional, budget=110))
# 3`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261211-max-profit-at-most-k-transactions",
    title: "Maximum Profit With At Most K Non-Overlapping Transactions",
    difficulty: "hard",
    topics: ["dynamic-programming"],
    problem:
      "Given daily prices and an integer k, you may complete at most k non-overlapping buy-sell transactions (you must sell before buying again). Return the maximum achievable profit.",
    examples: [
      {
        input: "k = 2, prices = [3, 2, 6, 5, 0, 3]",
        output: "7",
        explanation:
          "Buy at 2 (day 1), sell at 6 (day 2): profit 4. Buy at 0 (day 4), sell at 3 (day 5): profit 3. Total: 4 + 3 = 7, which beats any other choice of at most two non-overlapping trades.",
      },
    ],
    constraints: ["1 <= k <= 100", "1 <= prices.length <= 1000"],
    approach:
      "Generalize the fixed-k-equals-2 state machine into two length-(k+1) arrays, buy[i] and sell[i], the best profit achievable through the i-th buy and i-th sell respectively. On each day, update buy[i] then sell[i] for i = 1..k IN THAT ORDER: buy[i] = max(buy[i], sell[i-1] - price) can use sell[i-1] already updated earlier in this same day's loop, letting a sale closing state i-1 and a buy opening state i land on the same day when that's optimal -- the same trick that makes the fixed-k=2 version work. One more thing this generalization needs that k=2 didn't: once k exceeds n // 2, more transactions can't possibly help (you can't complete more than n // 2 non-overlapping trades at all), so capping k there bounds the O(n*k) DP instead of wasting work on redundant transaction budgets.",
    code: `def max_profit_k_transactions(prices: list[int], k: int) -> int:
    n = len(prices)
    if n == 0 or k == 0:
        return 0

    # more than n // 2 transactions can't physically fit -- capping k here
    # bounds the DP instead of wasting O(n*k) work on unreachable states
    k = min(k, n // 2)

    buy = [-prices[0]] * (k + 1)
    sell = [0] * (k + 1)

    for price in prices[1:]:
        for i in range(1, k + 1):
            # sell[i - 1] is ALREADY this day's updated value (i - 1 ran
            # earlier in this same inner loop), letting a sale at state
            # i-1 and a buy at state i land on the same day when optimal
            buy[i] = max(buy[i], sell[i - 1] - price)
            sell[i] = max(sell[i], buy[i] + price)

    return sell[k]


print(max_profit_k_transactions([3, 2, 6, 5, 0, 3], k=2))
# 7`,
    language: "python",
    complexity: { time: "O(n*k)", space: "O(k)" },
  },
  {
    id: "lc-20261211-inventory-markov-stationary-distribution",
    title: "Steady-State Inventory Distribution of a Market Maker's Reflecting-Boundary Random Walk",
    difficulty: "hard",
    topics: ["probability", "markov-chain"],
    problem:
      "A market maker's integer inventory moves by +1 with probability p and -1 with probability q = 1 - p each tick. At inventory 0, a passive buy always clears next tick, forcing a move to +1. At inventory N, a passive sell always clears next tick, forcing a move to N-1. Given p and N, compute the stationary (long-run) probability distribution over inventory states 0..N.",
    examples: [
      {
        input: "p = 0.5, N = 2",
        output: "[0.25, 0.5, 0.25]",
        explanation:
          "Balance equations for this 3-state chain: pi(0) = pi(1)*q, pi(2) = pi(1)*p, pi(1) = pi(0) + pi(2). With p = q = 0.5, these force the ratio pi(0):pi(1):pi(2) = 1:2:1, which normalizes to [0.25, 0.5, 0.25].",
      },
    ],
    constraints: ["0 < p < 1", "1 <= N <= 500"],
    approach:
      "Build the (N+1)x(N+1) transition matrix directly from the rule (each row sums to 1), then solve for the stationary distribution pi satisfying pi @ P = pi and sum(pi) = 1 as a linear system: (P - I)^T @ pi = 0, with one row of that system swapped out for the normalization constraint to make it square and uniquely solvable. Do NOT reach for naive power iteration here (repeatedly multiplying a starting distribution by P) -- the forced moves at both reflecting boundaries make every state's parity flip in lockstep each tick, so this chain is periodic (period 2), and plain power iteration oscillates forever instead of converging. The stationary distribution still exists and is unique for this irreducible chain; it just has to come from solving the balance equations directly, not from repeated multiplication.",
    code: `import numpy as np


def stationary_distribution(p: float, n: int) -> np.ndarray:
    size = n + 1
    q = 1 - p
    P = np.zeros((size, size))

    for i in range(size):
        if i == 0:
            P[i, 1] = 1.0  # reflecting boundary: forced up
        elif i == n:
            P[i, n - 1] = 1.0  # reflecting boundary: forced down
        else:
            P[i, i + 1] = p
            P[i, i - 1] = q

    # solve pi @ P = pi, i.e. pi @ (P - I) = 0, with sum(pi) = 1 --
    # replace one redundant balance equation with normalization to get
    # a square system; this sidesteps the periodicity that would make
    # naive power iteration on P oscillate instead of converge
    A = (P - np.eye(size)).T
    A[-1, :] = 1.0
    b = np.zeros(size)
    b[-1] = 1.0

    return np.linalg.solve(A, b)


print(np.round(stationary_distribution(p=0.5, n=2), 3))
# [0.25 0.5  0.25]`,
    language: "python",
    complexity: { time: "O(N^3) for the linear solve", space: "O(N^2)" },
  },
  {
    id: "lc-20261211-sliding-window-vwap-tracker",
    title: "Design a Sliding-Time-Window VWAP Tracker",
    difficulty: "medium",
    topics: ["design", "queue"],
    problem:
      "Design a class tracking trades for a single ticker that reports the volume-weighted average price (VWAP) over the most recent window_seconds, given a stream of add_trade(timestamp, price, volume) calls arriving in increasing timestamp order. get_vwap() returns the VWAP over whatever trades are still inside the window as of the latest timestamp seen, or None if none are.",
    examples: [
      {
        input:
          "window_seconds = 60; add_trade(0, 10.0, 100); add_trade(30, 11.0, 50); add_trade(70, 12.0, 200); get_vwap()",
        output: "11.8",
        explanation:
          "At timestamp 70, the window is (10, 70], so the trade at timestamp 0 has aged out. VWAP over the remaining two trades: (11.0*50 + 12.0*200) / (50 + 200) = 2950 / 250 = 11.8.",
      },
    ],
    constraints: ["timestamps arrive in non-decreasing order", "window_seconds > 0", "up to 10^5 add_trade calls"],
    approach:
      "Keep a deque of (timestamp, price, volume) trades in arrival order, plus two running totals: the sum of price*volume and the sum of volume, both kept in sync with whatever is currently inside the window. On add_trade(), append the new trade and add its contribution to both running totals, then evict from the FRONT of the deque any trade whose timestamp has aged past the window, subtracting its contribution from the totals as it's evicted -- the deque's FIFO order matches arrival order, so the oldest trade is always the first eviction candidate. get_vwap() then costs O(1): divide the two running totals directly, with no need to re-scan the window's contents on every call. Each trade is added once and evicted at most once, so total work is amortized O(1) per trade.",
    code: `from collections import deque


class SlidingVWAP:
    def __init__(self, window_seconds: float) -> None:
        self.window = window_seconds
        self.trades: deque[tuple[float, float, float]] = deque()  # (ts, price, vol)
        self.sum_price_vol = 0.0
        self.sum_vol = 0.0

    def add_trade(self, ts: float, price: float, volume: float) -> None:
        self.trades.append((ts, price, volume))
        self.sum_price_vol += price * volume
        self.sum_vol += volume
        self._evict_stale(ts)

    def _evict_stale(self, latest_ts: float) -> None:
        cutoff = latest_ts - self.window
        while self.trades and self.trades[0][0] <= cutoff:
            old_ts, old_price, old_vol = self.trades.popleft()
            self.sum_price_vol -= old_price * old_vol
            self.sum_vol -= old_vol

    def get_vwap(self) -> float | None:
        if self.sum_vol == 0:
            return None
        return self.sum_price_vol / self.sum_vol


tracker = SlidingVWAP(window_seconds=60)
tracker.add_trade(0, 10.0, 100)
tracker.add_trade(30, 11.0, 50)
tracker.add_trade(70, 12.0, 200)
print(tracker.get_vwap())
# 11.8`,
    language: "python",
    complexity: { time: "O(1) amortized per trade", space: "O(trades currently in the window)" },
  },
];
