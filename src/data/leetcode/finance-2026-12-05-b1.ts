import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-05
// A heap-based top-k Sharpe scan over fixed-length return windows,
// a two-pointer longest-window-with-tolerated-dips problem, a 3-state
// DP for at-most-K transactions under a 1-day sell cooldown, a
// gambler's-ruin probability closed form with absorbing barriers,
// and a streaming O(1)-update rolling z-score tracker (design).
// ============================================================

export const financeBatch20261205: LeetCodeProblem[] = [
  {
    id: "lc-20261205-topk-window-sharpe",
    title: "Top-K Sharpe Ratios Among All Fixed-Length Return Windows",
    difficulty: "medium",
    topics: ["heap", "sliding-window"],
    problem:
      "Given an array of daily returns and a window length w, consider every contiguous window of exactly w days. Define each window's Sharpe ratio as mean(window) / std(window), using the population standard deviation (no annualization). Return the k largest Sharpe ratios across all windows, sorted descending.",
    examples: [
      {
        input: "returns = [0.01, -0.02, 0.03, 0.01, -0.01, 0.02], w = 3, k = 2",
        output: "[0.6124, 0.5345]",
        explanation:
          "There are 4 windows of length 3. Computing mean/std for each and taking the 2 largest Sharpe ratios gives approximately 0.6124 and 0.5345.",
      },
    ],
    constraints: ["1 <= w <= returns.length <= 10^5", "1 <= k <= returns.length - w + 1"],
    approach:
      "Computing each window's mean and std from scratch would cost O(w) per window; instead maintain running prefix sums of the returns AND of the squared returns in one O(n) pass, so any window's sum and sum-of-squares -- and therefore its mean and variance -- come out in O(1) via two subtractions. That turns 'compute every window's Sharpe' into an O(n) pass producing one Sharpe value per window. Selecting the k largest out of up to n-w+1 values is then a classic top-k problem: heapq.nlargest scans the list once while maintaining an internal size-k min-heap, giving O(m log k) instead of sorting all m window-Sharpes in O(m log m) -- the right choice whenever k is small relative to the number of windows.",
    code: `import heapq


def topk_window_sharpe(returns: list[float], w: int, k: int) -> list[float]:
    n = len(returns)
    # prefix sums of returns and of squared returns -> O(1) window mean/var
    prefix_sum = [0.0] * (n + 1)
    prefix_sq = [0.0] * (n + 1)
    for i, r in enumerate(returns):
        prefix_sum[i + 1] = prefix_sum[i] + r
        prefix_sq[i + 1] = prefix_sq[i] + r * r

    sharpes = []
    for start in range(n - w + 1):
        window_sum = prefix_sum[start + w] - prefix_sum[start]
        window_sq = prefix_sq[start + w] - prefix_sq[start]
        mean = window_sum / w
        variance = window_sq / w - mean * mean
        sharpes.append(mean / variance ** 0.5)

    # size-k min-heap scan, cheaper than sorting all window Sharpes
    return heapq.nlargest(k, sharpes)


returns = [0.01, -0.02, 0.03, 0.01, -0.01, 0.02]
result = topk_window_sharpe(returns, w=3, k=2)
print([round(x, 4) for x in result])
# [0.6124, 0.5345]`,
    language: "python",
    complexity: { time: "O(n) to build Sharpes, O(m log k) to select top-k", space: "O(n)" },
  },
  {
    id: "lc-20261205-longest-window-tolerated-dips",
    title: "Longest Window Where a Signal Stays Above Threshold, Tolerating At Most C Dips",
    difficulty: "medium",
    topics: ["sliding-window", "two-pointer"],
    problem:
      "Given an array of signal values, a threshold, and a tolerance max_dips, find the length of the longest contiguous window in which the number of values strictly below threshold is at most max_dips.",
    examples: [
      {
        input: "signal = [5, 6, 3, 7, 8, 2, 9, 10], threshold = 5, max_dips = 1",
        output: "5",
        explanation:
          "The window [7, 8, 2, 9, 10] (indices 3..7) has exactly one value below threshold (the 2) and length 5, which is the longest such window.",
      },
    ],
    constraints: ["1 <= signal.length <= 10^5", "0 <= max_dips <= signal.length"],
    approach:
      "This is the 'longest subarray with at most K zeros' pattern applied to a threshold crossing instead of a literal zero. Maintain a two-pointer window [left, right]: expand right by one each step, and whenever the running count of below-threshold values inside the window exceeds max_dips, advance left until it's back within budget, decrementing the count whenever the value leaving the window was itself below threshold. Because left only ever moves forward and right only ever moves forward, the whole scan is O(n) with O(1) extra state, no nested loop re-scanning the window from scratch.",
    code: `def longest_window_with_dips(signal: list[int], threshold: int, max_dips: int) -> int:
    left = 0
    dips = 0
    best = 0

    for right, val in enumerate(signal):
        if val < threshold:
            dips += 1

        # shrink from the left only as far as needed to get back in budget
        while dips > max_dips:
            if signal[left] < threshold:
                dips -= 1
            left += 1

        best = max(best, right - left + 1)

    return best


signal = [5, 6, 3, 7, 8, 2, 9, 10]
print(longest_window_with_dips(signal, threshold=5, max_dips=1))
# 5`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261205-k-transactions-with-cooldown",
    title: "Maximum Profit With At Most K Transactions and a One-Day Sell Cooldown",
    difficulty: "hard",
    topics: ["dynamic-programming"],
    problem:
      "Given daily prices and an integer k, you may hold at most one share at a time and complete at most k buy/sell transactions. After selling, you must wait at least one full day (a cooldown) before buying again. Find the maximum total profit achievable.",
    examples: [
      {
        input: "prices = [1, 4, 2, 7, 3, 9], k = 2",
        output: "9",
        explanation:
          "Buy at 1, sell at 4 (+3); cooldown one day; buy at 3, sell at 9 (+6). Total profit 3 + 6 = 9, using exactly 2 of the allowed transactions.",
      },
    ],
    constraints: ["1 <= prices.length <= 1000", "1 <= k <= prices.length"],
    approach:
      "Extend the two-state (cash/holding) buy-sell DP into three per-transaction-count arrays: hold[j] (holding stock, j-th transaction in progress), sold[j] (just sold today, in cooldown), and rest[j] (free to buy again, j transactions completed so far). Each day: hold[j] can either stay held, or be freshly bought using money from rest[j-1] (the slot BEFORE this transaction); sold[j] always comes from selling today's hold[j] from the PREVIOUS day; rest[j] can either stay as-is or absorb yesterday's sold[j] -- using yesterday's sold[j] rather than today's is exactly what encodes the one-day cooldown, since a sale only becomes 'free capital for buying' on the day after it happens, not the same day. The answer is the best of sold[k] or rest[k] at the end.",
    code: `def max_profit_k_transactions_cooldown(prices: list[int], k: int) -> float:
    NEG = float("-inf")
    hold = [NEG] * (k + 1)   # holding stock, j-th transaction in progress
    sold = [NEG] * (k + 1)   # sold today -- in cooldown
    rest = [0.0] * (k + 1)   # free to buy, j transactions completed

    for price in prices:
        new_hold, new_sold, new_rest = hold[:], sold[:], rest[:]
        for j in range(1, k + 1):
            new_hold[j] = max(hold[j], rest[j - 1] - price)
            new_sold[j] = hold[j] + price
            # using YESTERDAY's sold[j] (not today's new_sold[j]) is the
            # one-day cooldown: a sale frees up capital starting tomorrow
            new_rest[j] = max(rest[j], sold[j])
        hold, sold, rest = new_hold, new_sold, new_rest

    return max(max(sold), max(rest))


prices = [1, 4, 2, 7, 3, 9]
print(max_profit_k_transactions_cooldown(prices, k=2))
# 9.0`,
    language: "python",
    complexity: { time: "O(n * k)", space: "O(k)" },
  },
  {
    id: "lc-20261205-gamblers-ruin-probability",
    title: "Gambler's Ruin: Probability of Hitting Zero Before a Target on a Biased Random Walk",
    difficulty: "medium",
    topics: ["probability", "math"],
    problem:
      "A trader starts with i units of capital and makes repeated +1/-1 unit bets: +1 with probability p, -1 with probability 1 - p, independently each round. The process stops the moment capital hits 0 (ruin) or hits a target N (success). Compute the probability of ruin (hitting 0 before N).",
    examples: [
      {
        input: "p = 0.45, i = 50, N = 100",
        output: "0.999956",
        explanation:
          "Even a modest 5-point edge against you (45% vs 50% win probability) makes ruin almost certain over a symmetric 100-unit barrier -- this is the textbook illustration of why a negative-edge bettor can't survive indefinitely no matter the bankroll size, relative to the barrier.",
      },
    ],
    constraints: ["0 < p < 1", "0 <= i <= N", "1 <= N <= 10^6"],
    approach:
      "Let f(i) be the probability of ruin starting from capital i. Conditioning on the first bet gives the difference equation f(i) = p * f(i+1) + (1-p) * f(i-1), with boundary conditions f(0) = 1 (already ruined) and f(N) = 0 (already succeeded). This linear recurrence has a standard solution: writing r = (1-p)/p, the general solution is f(i) = (r^N - r^i) / (r^N - 1) when p != 1-p, and reduces to the symmetric-walk case f(i) = (N - i) / N when p = 1-p = 0.5 (the recurrence becomes linear in i directly). Both branches are O(1) to evaluate -- no simulation or DP table needed once the closed form is derived from the boundary value problem.",
    code: `def ruin_probability(p: float, i: int, n: int) -> float:
    q = 1 - p
    if p == q:
        # symmetric walk: ruin probability is linear in starting capital
        return (n - i) / n

    r = q / p
    # closed-form solution of the difference equation f(i) = p*f(i+1) + q*f(i-1)
    # with boundary conditions f(0) = 1, f(n) = 0
    return (r ** n - r ** i) / (r ** n - 1)


print(round(ruin_probability(0.45, 50, 100), 6))
# 0.999956
print(round(ruin_probability(0.5, 50, 100), 6))
# 0.5`,
    language: "python",
    complexity: { time: "O(1)", space: "O(1)" },
  },
  {
    id: "lc-20261205-design-rolling-zscore-tracker",
    title: "Design a Streaming Rolling Z-Score Tracker With O(1) Updates",
    difficulty: "medium",
    topics: ["design", "sliding-window"],
    problem:
      "Design a class that ingests a stream of numeric values one at a time and, after each new value, reports that value's z-score relative to the trailing window of the last w values (population mean and std, most recent value included). Implement add(x) and zscore(), both O(1) amortized, using a fixed window size w given at construction.",
    examples: [
      {
        input: "window = 4; add(10); add(12); add(11); add(13); zscore(); add(50); zscore()",
        output: "1.3416, 1.7305",
        explanation:
          "After the first 4 adds the window is [10, 12, 11, 13], giving the most recent value (13) a z-score of about 1.3416. After adding 50, the window becomes [12, 11, 13, 50], giving 50 a z-score of about 1.7305.",
      },
    ],
    constraints: ["2 <= window", "values are finite floats"],
    approach:
      "Avoid recomputing mean and std over the whole window on every call by maintaining a deque of the current window's values alongside a running sum and running sum-of-squares. On add(x): push x, add it to both running sums, and if the window now exceeds size w, pop the oldest value and subtract it from both running sums -- each of those operations is O(1). zscore() then derives mean and variance from the two running sums in O(1), with no need to touch every element in the window.",
    code: `from collections import deque


class RollingZScore:
    def __init__(self, window: int) -> None:
        self.window = window
        self.buf: deque[float] = deque()
        self.sum = 0.0
        self.sumsq = 0.0

    def add(self, x: float) -> None:
        self.buf.append(x)
        self.sum += x
        self.sumsq += x * x
        if len(self.buf) > self.window:
            old = self.buf.popleft()
            self.sum -= old
            self.sumsq -= old * old

    def zscore(self) -> float:
        n = len(self.buf)
        mean = self.sum / n
        variance = self.sumsq / n - mean * mean
        std = variance ** 0.5
        return (self.buf[-1] - mean) / std


rz = RollingZScore(window=4)
for v in [10, 12, 11, 13]:
    rz.add(v)
print(round(rz.zscore(), 4))
# 1.3416
rz.add(50)
print(round(rz.zscore(), 4))
# 1.7305`,
    language: "python",
    complexity: { time: "O(1) amortized per add, O(1) per zscore", space: "O(window)" },
  },
];
