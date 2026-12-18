import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-18
// A sliding-window-maximum problem for a rolling best-bid feed
// solved with a monotonic deque, a sliding-window problem for
// the longest streak under a risk budget, a buy-with-at-most-two
// transactions DP, an expected-value random walk for hedge
// rebalancing frequency, and a design problem for a VWAP order
// slicer.
// ============================================================

export const financeBatch20261218: LeetCodeProblem[] = [
  {
    id: "lc-20261218-sliding-window-max-best-bid-deque",
    title: "Rolling Maximum Best Bid Over the Last K Ticks Using a Monotonic Deque",
    difficulty: "medium",
    topics: ["sliding-window", "deque"],
    problem:
      "Given a stream of best-bid prices, one per tick, return the maximum best bid in every window of the last k ticks, computed in a single pass without re-scanning each window.",
    examples: [
      {
        input: "bids=[3,1,4,1,5,9,2], k=3",
        output: "[4, 4, 5, 9, 9]",
        explanation:
          "Window [3,1,4] -> 4, [1,4,1] -> 4, [4,1,5] -> 5, [1,5,9] -> 9, [5,9,2] -> 9.",
      },
    ],
    constraints: ["1 <= number of ticks <= 10^5", "1 <= k <= number of ticks"],
    approach:
      "Keep a deque of tick indices whose bids are in strictly decreasing order front-to-back, so the front always holds the index of the current window's maximum. On each new tick, pop from the back any indices whose bid is less than or equal to the new bid (they can never be the max again while the new one is in the window), push the new index, then pop from the front any index that has fallen outside the last k ticks. The front of the deque after that maintenance is the window's max. Each index enters and leaves the deque at most once, so the whole scan is O(n) despite looking like it recomputes a max every tick.",
    code: `from collections import deque

def rolling_max_bid(bids: list[float], k: int) -> list[float]:
    dq: deque[int] = deque()  # indices, bids strictly decreasing front-to-back
    result = []

    for i, bid in enumerate(bids):
        while dq and bids[dq[-1]] <= bid:
            dq.pop()  # a smaller-or-equal bid can never be the max again
        dq.append(i)

        if dq[0] <= i - k:
            dq.popleft()  # fell out of the trailing k-tick window

        if i >= k - 1:
            result.append(bids[dq[0]])

    return result

print(rolling_max_bid([3, 1, 4, 1, 5, 9, 2], k=3))
# [4, 4, 5, 9, 9]`,
    language: "python",
    complexity: { time: "O(n) amortized", space: "O(k)" },
  },
  {
    id: "lc-20261218-longest-window-under-risk-budget",
    title: "Longest Streak of Consecutive Trading Days Whose Rolling Realized Vol Stays Under a Risk Budget",
    difficulty: "medium",
    topics: ["sliding-window"],
    problem:
      "Given daily absolute returns, find the length of the longest contiguous run of days whose SUM of absolute returns never exceeds a fixed risk budget.",
    examples: [
      {
        input: "abs_returns=[0.01,0.02,0.01,0.05,0.01,0.01], budget=0.04",
        output: "3",
        explanation:
          "[0.01,0.02,0.01] sums to 0.04, within budget, length 3. Adding the next 0.05 day alone already exceeds budget, and no length-4 window anywhere else fits under 0.04 either.",
      },
    ],
    constraints: ["1 <= number of days <= 10^5", "0 <= abs_return <= 1", "0 < budget <= number of days"],
    approach:
      "Classic shrinking-window pattern: expand the right edge by adding each day's absolute return to a running window sum, and while that sum exceeds the budget, shrink from the left, subtracting absolute returns back out until it's back within budget. Track the best (right - left + 1) seen after each expansion. Every day enters and leaves the window sum exactly once, so this is a single O(n) pass rather than checking every possible window length.",
    code: `def longest_run_under_budget(abs_returns: list[float], budget: float) -> int:
    left = 0
    window_sum = 0.0
    best = 0

    for right, r in enumerate(abs_returns):
        window_sum += r
        while window_sum > budget:
            window_sum -= abs_returns[left]
            left += 1
        best = max(best, right - left + 1)

    return best

print(longest_run_under_budget([0.01, 0.02, 0.01, 0.05, 0.01, 0.01], budget=0.04))
# 3`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261218-max-profit-at-most-two-transactions",
    title: "Maximum Profit With At Most Two Buy-Sell Round Trips, No Overlap",
    difficulty: "hard",
    topics: ["dynamic-programming"],
    problem:
      "Given a stock's daily prices, find the maximum profit achievable with at most two non-overlapping buy-then-sell transactions (must sell before buying again).",
    examples: [
      {
        input: "prices=[3,3,5,0,0,3,1,4]",
        output: "6",
        explanation:
          "Buy at 0 (index 3), sell at 3 (index 5) for profit 3; buy at 1 (index 6), sell at 4 (index 7) for profit 3. Total 6, better than any single transaction here.",
      },
    ],
    constraints: ["1 <= number of days <= 10^5", "0 <= price <= 10^4"],
    approach:
      "Track four running states day by day instead of searching over all pairs of transaction windows: buy1 (best running balance after one buy), sell1 (best profit after closing the first round trip), buy2 (best balance after a second buy, funded by sell1's proceeds), sell2 (best profit after closing the second round trip). Each day, update all four from the previous day's values in a fixed order so earlier states don't see today's update before later ones need yesterday's value. This folds an O(n^2) 'try every split point' search into O(n) time and O(1) space.",
    code: `def max_profit_two_transactions(prices: list[float]) -> float:
    if not prices:
        return 0.0

    buy1 = -prices[0]
    sell1 = 0.0
    buy2 = -prices[0]
    sell2 = 0.0

    for price in prices[1:]:
        buy1 = max(buy1, -price)
        sell1 = max(sell1, buy1 + price)
        buy2 = max(buy2, sell1 - price)
        sell2 = max(sell2, buy2 + price)

    return sell2

print(max_profit_two_transactions([3, 3, 5, 0, 0, 3, 1, 4]))
# 6`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261218-expected-ticks-hedge-rebalance-band",
    title: "Expected Number of Ticks Before a Delta-Hedge Ratio Drifts Outside a No-Trade Band",
    difficulty: "medium",
    topics: ["probability", "markov-chain"],
    problem:
      "A hedge ratio starts at the center of a no-trade band of half-width b (in units of one tick step), and each tick moves up or down by one unit with equal probability. Compute the expected number of ticks until it first drifts to either edge of the band, as a function of b.",
    examples: [
      {
        input: "b=2",
        output: "4",
        explanation:
          "This is a symmetric random walk starting at the midpoint of an interval of total width 2*b=4 (absorbing at 0 and 2*b=4, starting at b=2). The expected hitting time for a symmetric walk starting at position i inside [0, N] is i*(N-i), giving 2*(4-2)=4.",
      },
    ],
    constraints: ["1 <= b <= 10^6"],
    approach:
      "Map the band to an absorbing random walk on integers 0..2b, starting at position b (the center), absorbing at 0 and 2b (the band's edges). For a symmetric walk, the expected number of steps to absorption starting from position i on [0, N] has the closed form i*(N-i) -- derivable from the recurrence E(i) = 1 + 0.5*E(i-1) + 0.5*E(i+1) with boundary E(0)=E(N)=0, which a quadratic ansatz E(i)=i*(N-i) satisfies exactly. Starting at the center (i=N/2=b) gives E(b) = b*(2b-b) = b^2, which collapses the general two-sided gambler's-ruin machinery into one O(1) formula when the band is symmetric and the start is centered.",
    code: `def expected_ticks_to_band_edge(b: int) -> int:
    # symmetric walk, absorbing at 0 and 2b, starting centered at b:
    # E(i) = i * (N - i) with N = 2b, i = b  ->  E(b) = b * b = b**2
    return b * b

print(expected_ticks_to_band_edge(b=2))
# 4
print(expected_ticks_to_band_edge(b=5))
# 25 -- doubling the band width more than doubles patience needed (quadratic, not linear)`,
    language: "python",
    complexity: { time: "O(1) via the closed form", space: "O(1)" },
  },
  {
    id: "lc-20261218-design-vwap-order-slicer",
    title: "Design a VWAP Order Slicer That Schedules Child Orders Against a Historical Volume Curve",
    difficulty: "hard",
    topics: ["design"],
    problem:
      "Design a VWAP execution scheduler. Given a parent order of total size S to execute over N equal time buckets, and a historical volume curve giving each bucket's expected fraction of the day's volume, schedule(S, curve) returns the target child order size for each bucket so that the schedule tracks the historical volume profile; record_fill(bucket, filled) records an actual fill and re-allocates any shortfall from an under-filled bucket across the remaining buckets, weighted by their own curve weights.",
    examples: [
      {
        input: "S=1000, curve=[0.4, 0.35, 0.25]; record_fill(0, 300)",
        output: "initial=[400,350,250]; after record_fill(0,300): remaining buckets get [350+58.3,250+41.7]=[408.3,291.7]",
        explanation:
          "Bucket 0 under-filled by 100 shares (300 filled vs 400 targeted). That 100-share shortfall is redistributed across remaining buckets 1 and 2 in proportion to their curve weights (0.35 and 0.25, renormalized to 0.583 and 0.417), adding 58.3 and 41.7 respectively.",
      },
    ],
    constraints: ["1 <= N <= 390 (one-minute buckets in a trading day)", "curve weights sum to 1.0", "0 <= filled <= scheduled size for that bucket"],
    approach:
      "The initial schedule is just S times each curve weight. The interesting part is re-allocation: when a bucket under-fills, don't just carry the shortfall to the very next bucket (that front-loads risk unevenly) -- spread it across ALL remaining, not-yet-executed buckets, weighted by their own relative curve weights, so the schedule still tracks the historical volume shape rather than degenerating into a lump dumped on whichever bucket happens to be next. Track remaining buckets' weights renormalized to sum to 1 each time a reallocation happens, since the set of 'remaining' buckets shrinks as the day progresses.",
    code: `class VwapSlicer:
    def __init__(self, total_size: float, curve: list[float]):
        self.curve = curve
        self.target = [total_size * w for w in curve]
        self.filled = [0.0] * len(curve)
        self.done = [False] * len(curve)

    def record_fill(self, bucket: int, filled: float) -> None:
        shortfall = self.target[bucket] - filled
        self.filled[bucket] = filled
        self.done[bucket] = True

        if shortfall <= 0:
            return

        remaining = [i for i in range(len(self.curve)) if not self.done[i]]
        if not remaining:
            return  # nothing left to reallocate into -- shortfall is simply unfilled

        weight_sum = sum(self.curve[i] for i in remaining)
        for i in remaining:
            self.target[i] += shortfall * (self.curve[i] / weight_sum)

    def remaining_targets(self) -> list[float]:
        return [self.target[i] for i in range(len(self.curve)) if not self.done[i]]

slicer = VwapSlicer(1000, [0.4, 0.35, 0.25])
print(slicer.target)              # [400.0, 350.0, 250.0]
slicer.record_fill(0, 300)
print(slicer.remaining_targets())  # [408.33.., 291.66..] -- shortfall spread by curve weight`,
    language: "python",
    complexity: { time: "O(N) per record_fill reallocation", space: "O(N)" },
  },
];
