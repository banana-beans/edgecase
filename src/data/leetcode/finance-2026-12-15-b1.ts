import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-15
// A sliding-window median of bid-ask spreads via two heaps with
// lazy deletion, a monotonic sliding window bounded by total
// absolute return (a turnover/volatility budget), a stock DP
// that combines a K-transaction cap with a flat per-round-trip
// fee, a credit-rating Markov chain solved by matrix
// exponentiation, and a design problem for a FIFO-lot position
// tracker with realized P&L on partial closes.
// ============================================================

export const financeBatch20261215: LeetCodeProblem[] = [
  {
    id: "lc-20261215-sliding-window-median-bid-ask-spread",
    title: "Sliding-Window Median of Bid-Ask Spreads Using Two Heaps With Lazy Deletion",
    difficulty: "hard",
    topics: ["heap", "sliding-window"],
    problem:
      "Given a stream of bid-ask spreads (one value per quote tick) and a window size k, return the median spread over the most recent k ticks after each new tick arrives, once at least k ticks have arrived. Use two heaps so each tick costs O(log k) amortized instead of re-sorting the window from scratch.",
    examples: [
      {
        input: "spreads=[5,3,8,1,9,2], k=3",
        output: "[5, 3, 8, 2]",
        explanation:
          "Windows (5,3,8)->5, (3,8,1)->3, (8,1,9)->8, (1,9,2)->2 -- each median is the middle value of that window's sorted 3 elements.",
      },
    ],
    constraints: ["1 <= k <= number of ticks <= 10^5", "spreads are positive floats"],
    approach:
      "Maintain a max-heap (negated) for the smaller half of the window and a min-heap for the larger half, keeping the max-heap's EFFECTIVE size equal to ceil(k/2) at all times so its top is always the median (or one of the two middle values). A naive sliding-window median would need to find and remove an arbitrary element as the window slides, which heaps don't support directly -- instead, use lazy deletion: when a tick falls out of the window, just record it in a 'pending removal' counter keyed by value, and only actually pop it from a heap once it bubbles up to that heap's top, at which point it's discarded before being read. Track each heap's effective size separately from its raw length (which may include not-yet-popped stale entries), rebalance by moving the top element between heaps whenever the effective sizes drift apart by more than the sorted-order invariant allows, and prune both heaps' tops before reading the median.",
    code: `import heapq
from collections import defaultdict

def sliding_window_median(spreads: list[float], k: int) -> list[float]:
    lower: list[float] = []   # max-heap (negated): the smaller half of the window
    upper: list[float] = []   # min-heap: the larger half of the window
    delayed: dict[float, int] = defaultdict(int)  # lazy-deletion counts, by true value
    lower_size = upper_size = 0
    medians: list[float] = []

    def prune(heap: list[float], sign: int) -> None:
        # drop the top of the heap while it's marked for lazy deletion
        while heap and delayed[sign * heap[0]] > 0:
            delayed[sign * heap[0]] -= 1
            heapq.heappop(heap)

    for i, x in enumerate(spreads):
        if lower and x <= -lower[0]:
            heapq.heappush(lower, -x)
            lower_size += 1
        else:
            heapq.heappush(upper, x)
            upper_size += 1

        if i >= k:
            out = spreads[i - k]           # tick falling out of the window
            delayed[out] += 1
            if out <= -lower[0]:
                lower_size -= 1
            else:
                upper_size -= 1

        if lower_size > upper_size + 1:
            prune(lower, -1)
            heapq.heappush(upper, -heapq.heappop(lower))
            lower_size -= 1
            upper_size += 1
        elif lower_size < upper_size:
            prune(upper, 1)
            heapq.heappush(lower, -heapq.heappop(upper))
            upper_size -= 1
            lower_size += 1

        prune(lower, -1)
        prune(upper, 1)

        if i >= k - 1:
            if k % 2 == 1:
                medians.append(-lower[0])
            else:
                medians.append((-lower[0] + upper[0]) / 2)

    return medians

print(sliding_window_median([5, 3, 8, 1, 9, 2], k=3))
# [5, 3, 8, 2]`,
    language: "python",
    complexity: { time: "O(log k) amortized per tick", space: "O(k)" },
  },
  {
    id: "lc-20261215-longest-window-under-volatility-budget",
    title: "Longest Window of Consecutive Days Where Total Absolute Return Stays Under a Volatility Budget",
    difficulty: "medium",
    topics: ["sliding-window"],
    problem:
      "Given a sequence of daily returns (each can be positive or negative) and a budget, find the length of the longest contiguous window whose SUM OF ABSOLUTE daily returns (total variation, a simple proxy for realized volatility or turnover) stays less than or equal to the budget.",
    examples: [
      {
        input: "returns=[0.01, -0.02, 0.005, 0.03, -0.01], budget=0.045",
        output: "3",
        explanation:
          "Window [0.005, 0.03, -0.01] has absolute values summing to 0.045, the longest run that fits the budget; the first three days already sum to 0.035, but extending to the fourth day pushes the running sum over budget until day 0 and day 1 are dropped.",
      },
    ],
    constraints: ["1 <= number of days <= 10^5", "-1 <= daily return <= 1", "budget >= 0"],
    approach:
      "Unlike a window condition on raw signed returns, abs() is always non-negative, so the windowed sum of absolute returns is monotonically non-decreasing as the right pointer extends with the left pointer fixed -- that monotonicity is exactly the property the classic two-pointer sliding-window pattern needs. Expand the window one day at a time by adding abs(returns[right]) to a running sum; whenever the running sum exceeds the budget, shrink from the left by subtracting abs(returns[left]) and advancing left, until the window is back within budget. Track the best (right - left + 1) seen after each expansion. Because every element only enters and leaves the window once, the whole scan is O(n) despite the nested-looking loop.",
    code: `def longest_window_under_volatility_budget(returns: list[float], budget: float) -> int:
    left = 0
    window_sum = 0.0   # sum of abs(returns) in the current window [left, right]
    best = 0

    for right, r in enumerate(returns):
        window_sum += abs(r)
        # abs() is always >= 0, so window_sum only grows as we extend right --
        # that monotonicity is exactly what makes the two-pointer shrink-left
        # loop correct: once we're back under budget we never need to re-expand
        while window_sum > budget:
            window_sum -= abs(returns[left])
            left += 1
        best = max(best, right - left + 1)

    return best

print(longest_window_under_volatility_budget([0.01, -0.02, 0.005, 0.03, -0.01], budget=0.045))
# 3`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261215-max-profit-k-transactions-with-fee",
    title: "Maximum Profit With At Most K Transactions, Each Charged a Flat Fee",
    difficulty: "hard",
    topics: ["dynamic-programming"],
    problem:
      "Given a sequence of daily prices, a maximum number of transactions k, and a flat fee charged once per completed round trip (buy then sell), find the maximum total profit achievable using at most k transactions.",
    examples: [
      {
        input: "prices=[3,2,6,5,0,3], k=2, fee=1",
        output: "5",
        explanation:
          "Buy at 2, sell at 6 (profit 4, minus fee 1 = 3); buy at 0, sell at 3 (profit 3, minus fee 1 = 2); total 5, using exactly the 2 allowed transactions.",
      },
    ],
    constraints: ["1 <= number of days <= 10^5", "0 <= price <= 10^5", "0 <= k <= 100", "0 <= fee <= 10^4"],
    approach:
      "Track two families of rolling states indexed by how many transactions have been STARTED (at most j): hold[j] is the best profit so far while currently holding stock, having started at most j buys, and cash[j] is the best profit so far while flat, having completed at most j full round trips. Each new price updates both in order, for j from 1 up to k: hold[j] can either keep its old value or start a fresh buy funded by cash[j-1] (profit after j-1 completed round trips), and cash[j] can either keep its old value or sell out of hold[j], paying the flat fee once. This is the same two-state DP used for the unlimited-transactions-with-fee problem, just with an added dimension capping how many times the buy-then-sell cycle can repeat -- the fee only gets charged exactly once per completed round trip, on the sell leg.",
    code: `def max_profit_k_transactions_with_fee(prices: list[float], k: int, fee: float) -> float:
    if not prices or k == 0:
        return 0.0

    NEG_INF = float("-inf")
    # hold[j]: best profit while CURRENTLY holding, having started <= j buys
    # cash[j]: best profit while NOT holding, having completed <= j sells
    hold = [NEG_INF] * (k + 1)
    cash = [0.0] + [NEG_INF] * k

    for p in prices:
        for j in range(1, k + 1):
            # start the j-th buy, funded by cash after at most (j-1) round trips
            hold[j] = max(hold[j], cash[j - 1] - p)
            # complete the j-th sell, paying the flat fee once per round trip
            cash[j] = max(cash[j], hold[j] + p - fee)

    return max(cash)

print(max_profit_k_transactions_with_fee([3, 2, 6, 5, 0, 3], k=2, fee=1))
# 5`,
    language: "python",
    complexity: { time: "O(n * k)", space: "O(k)" },
  },
  {
    id: "lc-20261215-n-year-default-probability-markov-matrix-power",
    title: "N-Year Cumulative Default Probability From an Annual Credit-Rating Transition Matrix",
    difficulty: "medium",
    topics: ["probability", "markov-chain", "linear-algebra"],
    problem:
      "Given an annual credit-rating transition matrix over a fixed set of states where the last state is an absorbing Default state, a starting rating, and a number of years N, compute the probability the bond is in Default by the end of year N. Transitions are Markov: each year's move depends only on the current rating, and the matrix is the same every year.",
    examples: [
      {
        input:
          "transition=[[0.92,0.07,0.01],[0.05,0.90,0.05],[0,0,1]], start_state=1 (BBB), n_years=1",
        output: "0.05",
        explanation:
          "With n_years=1, the answer is exactly the matrix entry transition[start_state][Default] -- a direct sanity check on the general matrix-power formula before trusting it for larger N.",
      },
    ],
    constraints: ["2 <= number of states <= 20", "1 <= n_years <= 10^6", "rows of transition sum to 1"],
    approach:
      "The probability of being in each state after N years is given by raising the one-year transition matrix to the Nth power and reading off the row for the starting state: (transition^N)[start_state]. Multiplying the matrix by itself N times sequentially would cost O(N) matrix multiplications; instead use exponentiation by squaring -- the same trick as fast integer power -- to compute transition^N in O(log N) matrix multiplications, which matters when N is large or when this needs to run across many starting matrices or many horizons. Because Default is absorbing, its row in the matrix is already [0, ..., 0, 1], and that property is preserved automatically by matrix multiplication, so the Default column of the powered matrix always reads as a valid cumulative probability with no special-casing needed.",
    code: `import numpy as np

def n_year_default_probability(transition: np.ndarray, start_state: int, n_years: int) -> float:
    # repeated squaring: computes transition ** n_years in O(log n_years) matrix
    # multiplications instead of n_years sequential multiplications -- matters
    # when this runs for many horizons or many starting matrices at once
    result = np.eye(transition.shape[0])
    base = transition.copy()
    power = n_years
    while power > 0:
        if power % 2 == 1:
            result = result @ base
        base = base @ base
        power //= 2

    default_col = transition.shape[0] - 1   # Default is the last state, absorbing
    return result[start_state, default_col]

# states: 0=AAA, 1=BBB, 2=Default (absorbing -- its row is [0, 0, 1])
transition = np.array([
    [0.92, 0.07, 0.01],
    [0.05, 0.90, 0.05],
    [0.00, 0.00, 1.00],
])

print(round(n_year_default_probability(transition, start_state=1, n_years=1), 4))
# 0.05 -- matches transition[1][2] directly, the sanity check
print(round(n_year_default_probability(transition, start_state=1, n_years=5), 4))
# cumulative probability a BBB-rated bond has defaulted by year 5`,
    language: "python",
    complexity: { time: "O(s^3 log n_years)", space: "O(s^2)" },
  },
  {
    id: "lc-20261215-fifo-lot-position-tracker-realized-pnl",
    title: "Design a Position Tracker Supporting FIFO-Lot Realized P&L on Partial Closes",
    difficulty: "medium",
    topics: ["design"],
    problem:
      "Design a position tracker that records buys as separate lots, each with its own cost basis, and matches sells against the OLDEST open lots first (FIFO). buy(qty, price) adds a new lot. sell(qty, price) must realize P&L lot-by-lot against the oldest lots until the sell quantity is fully matched, splitting a lot if the sell only partially consumes it, and return the total realized P&L for that sell. Also support querying total open quantity and the volume-weighted average cost of the remaining open lots.",
    examples: [
      {
        input: "buy(100, 10.0); buy(50, 12.0); sell(120, 15.0)",
        output: "560.0",
        explanation:
          "The sell of 120 shares first consumes all 100 shares of the first lot (profit 100*(15-10)=500), then 20 of the 50 shares in the second lot (profit 20*(15-12)=60), for a total realized P&L of 560, leaving 30 shares of the second lot open.",
      },
    ],
    constraints: ["1 <= qty, price <= 10^6", "a sell can never exceed total open quantity"],
    approach:
      "Keep open lots in a FIFO queue (a deque), each entry holding its remaining quantity and its cost price. A buy simply appends a new lot to the back. A sell walks the queue from the front: for each lot, match the smaller of the remaining sell quantity and that lot's remaining quantity, realize P&L for exactly that matched amount at (sell_price - lot_price), and either pop the lot entirely if it's now fully consumed or shrink it in place if only part of it was used, continuing until the full sell quantity has been matched across possibly several lots. Open quantity and average cost are simple aggregates over whatever lots remain in the deque at query time -- no separate bookkeeping needed since the deque is always the current source of truth.",
    code: `from collections import deque

class FIFOPositionTracker:
    def __init__(self):
        self.lots: deque[list[float]] = deque()   # each lot: [remaining_qty, cost_price]

    def buy(self, qty: float, price: float) -> None:
        self.lots.append([qty, price])

    def sell(self, qty: float, price: float) -> float:
        # match the sell against the OLDEST open lots first (FIFO), realizing
        # P&L lot-by-lot since each lot can have a different cost basis
        realized = 0.0
        remaining = qty
        while remaining > 0:
            if not self.lots:
                raise ValueError("sell quantity exceeds open position")
            lot_qty, lot_price = self.lots[0]
            matched = min(remaining, lot_qty)
            realized += matched * (price - lot_price)
            lot_qty -= matched
            remaining -= matched
            if lot_qty == 0:
                self.lots.popleft()
            else:
                self.lots[0][0] = lot_qty   # partial lot stays at the front
        return realized

    def open_quantity(self) -> float:
        return sum(q for q, _ in self.lots)

    def average_cost(self) -> float:
        total_qty = self.open_quantity()
        if total_qty == 0:
            return 0.0
        return sum(q * p for q, p in self.lots) / total_qty

tracker = FIFOPositionTracker()
tracker.buy(100, 10.0)
tracker.buy(50, 12.0)
print(tracker.sell(120, 15.0))   # 560.0 -- all of lot 1 plus 20 shares of lot 2
print(tracker.open_quantity())   # 30.0 -- the remainder of lot 2
print(tracker.average_cost())    # 12.0 -- only the remaining 30 shares, all at $12`,
    language: "python",
    complexity: { time: "O(1) amortized per buy, O(lots matched) per sell", space: "O(number of open lots)" },
  },
];
