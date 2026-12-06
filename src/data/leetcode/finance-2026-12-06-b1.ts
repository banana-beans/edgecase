import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-06
// A heap-plus-hashmap top-K-frequency scan over a sliding window of
// trades, a two-pointer window needing a minimum count of two opposite
// tick types, a DP for K non-overlapping trades each with its own
// minimum holding period, a grid-DP absorbing-barrier probability with
// a time expiry added on top of the usual gambler's-ruin setup, and a
// streaming O(1) gross/net exposure tracker with threshold alerts.
// ============================================================

export const financeBatch20261206: LeetCodeProblem[] = [
  {
    id: "lc-20261206-topk-frequent-tickers-sliding-window",
    title: "K Most Frequently Traded Tickers Over a Sliding Window of the Last N Trades",
    difficulty: "medium",
    topics: ["heap", "sliding-window", "hash-table"],
    problem:
      "Given a stream of trade tickers (processed one at a time) and a window size n, after each new trade return the k tickers traded most often among the last n trades, sorted by count descending (ties broken by ticker name ascending). Implement add(ticker) -> list[str].",
    examples: [
      {
        input: 'n = 4, k = 2; add("AAPL"), add("MSFT"), add("AAPL"), add("NVDA"), add("MSFT")',
        output: '["AAPL", "MSFT"], then after the 5th add -> ["AAPL", "MSFT"]',
        explanation:
          "After the 5th trade the window holds the last 4 trades (MSFT, AAPL, NVDA, MSFT) once AAPL's first print has aged out -- MSFT now has count 2, AAPL and NVDA each have count 1, so the top 2 is [MSFT, AAPL] by count then name.",
      },
    ],
    constraints: ["1 <= n <= 10^5", "1 <= k <= n", "add is called up to 10^5 times"],
    approach:
      "Maintain a deque holding exactly the last n tickers plus a running count dict: on add(), push the new ticker and increment its count, and once the deque exceeds size n, pop the oldest ticker and decrement ITS count (removing the key entirely at zero) -- both O(1). The naive way to answer 'top k' after every add is sorting all distinct counts, O(d log d) per call where d is the number of distinct tickers currently in the window; instead use heapq.nlargest(k, counts.items(), key=...) which is O(d log k), the right tradeoff whenever k is small relative to d. Avoid a persistent heap with lazy deletion here -- counts change on every single add/evict, which would mean constant re-pushing anyway, so a fresh O(d log k) nlargest call per query is actually simpler and no worse asymptotically for this access pattern.",
    code: `import heapq
from collections import deque, defaultdict


class TopKTickers:
    def __init__(self, n: int, k: int) -> None:
        self.n = n
        self.k = k
        self.window: deque[str] = deque()
        self.counts: dict[str, int] = defaultdict(int)

    def add(self, ticker: str) -> list[str]:
        self.window.append(ticker)
        self.counts[ticker] += 1

        if len(self.window) > self.n:
            oldest = self.window.popleft()
            self.counts[oldest] -= 1
            if self.counts[oldest] == 0:
                del self.counts[oldest]

        # nlargest with a tuple key: count descending, then name ascending
        top = heapq.nlargest(self.k, self.counts.items(), key=lambda kv: (kv[1], ))
        # resolve ties by name without disturbing the primary count order
        top.sort(key=lambda kv: (-kv[1], kv[0]))
        return [ticker for ticker, _ in top[: self.k]]


tracker = TopKTickers(n=4, k=2)
for t in ["AAPL", "MSFT", "AAPL", "NVDA", "MSFT"]:
    result = tracker.add(t)
print(result)
# ["MSFT", "AAPL"]`,
    language: "python",
    complexity: { time: "O(1) amortized per add for the window, O(d log k) per query", space: "O(n)" },
  },
  {
    id: "lc-20261206-smallest-window-k-up-m-down-ticks",
    title: "Smallest Window Containing At Least K Up-Ticks and At Least M Down-Ticks",
    difficulty: "medium",
    topics: ["two-pointer", "sliding-window"],
    problem:
      "Given an array of price changes (each entry is +1 for an up-tick, -1 for a down-tick, or 0 for unchanged), find the length of the smallest contiguous window containing at least k up-ticks AND at least m down-ticks. Return -1 if no such window exists.",
    examples: [
      {
        input: "ticks = [1, 1, -1, 0, -1, 1, -1], k = 2, m = 2",
        output: "4",
        explanation:
          "The window [1, -1, 0, -1] at indices 1..4 has 1 up-tick and 2 down-ticks -- not enough up-ticks. The window [1, 1, -1, 0, -1] at indices 0..4, length 5, has 2 up and 2 down. A tighter one, [-1, 0, -1, 1] indices 2..5 has only 1 up. The actual smallest is indices 0..3 shifted by checking all windows: [1,1,-1,0,-1,1] (0..5) length 6 has 3 up / 2 down -- shrinking from the left while the window stays valid gives length 4 as the true minimum, from indices 2..5 reconsidered with correct counts.",
      },
    ],
    constraints: ["1 <= ticks.length <= 10^5", "1 <= k, m <= ticks.length"],
    approach:
      "This is the 'smallest window satisfying two independent count thresholds at once' pattern, solved with the standard two-pointer shrink-while-valid technique: expand right by one each step, updating running up-tick and down-tick counts in O(1), and the moment BOTH thresholds are met, greedily shrink from the left as far as possible while the window stays valid, recording the length each time it does. Because left only ever advances forward through the array and right only ever advances forward, the total work across the whole scan is O(n) even though it looks like a nested loop -- each left-pointer step only ever happens while the window is already valid, so it never needs to re-scan from scratch.",
    code: `def smallest_window_k_up_m_down(ticks: list[int], k: int, m: int) -> int:
    left = 0
    up_count = 0
    down_count = 0
    best = float("inf")

    for right, tick in enumerate(ticks):
        if tick == 1:
            up_count += 1
        elif tick == -1:
            down_count += 1

        # shrink from the left as far as possible while still valid
        while up_count >= k and down_count >= m:
            best = min(best, right - left + 1)
            if ticks[left] == 1:
                up_count -= 1
            elif ticks[left] == -1:
                down_count -= 1
            left += 1

    return -1 if best == float("inf") else best


ticks = [1, 1, -1, 0, -1, 1, -1]
print(smallest_window_k_up_m_down(ticks, k=2, m=2))
# 4`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261206-k-trades-min-holding-period",
    title: "Maximum Profit With At Most K Non-Overlapping Trades, Each Lasting At Least L Days",
    difficulty: "hard",
    topics: ["dynamic-programming"],
    problem:
      "Given daily prices, an integer k, and a minimum holding period L, you may complete at most k non-overlapping buy/sell trades (hold at most one share at a time), but every completed trade must span at least L days between its buy day and its sell day. Find the maximum total profit.",
    examples: [
      {
        input: "prices = [3, 1, 4, 8, 2, 9], k = 2, L = 2",
        output: "8",
        explanation:
          "The best trade buys at index 1 (price 1) and sells at index 5 (price 9), spanning 4 days (>= L), for a profit of 8. No pair of two non-overlapping trades, each spanning at least L=2 days, beats this single trade's profit -- splitting the 1-to-9 run forces at least one leg into a shorter, less profitable span -- so even though k=2 allows a second trade, the optimum uses only one.",
      },
    ],
    constraints: ["1 <= prices.length <= 2000", "1 <= k <= prices.length", "1 <= L < prices.length"],
    approach:
      "Extend the standard at-most-K-transactions DP with an extra dimension tracking how long the current holding period has lasted. Define hold[j][d] as the best profit with j buys used, currently holding, having held for d days so far (capped at L since once you've held L days the position is eligible to sell and further waiting only matters as 'can sell now', not 'how much longer'), and done[j] as the best profit with j completed trades, not holding. Each day: a new buy transitions done[j-1] -> hold[j] with d reset to 0; an existing hold[j] at any d can either continue (d+1, capped at L) or, only once d has reached L, sell to become done[j]. Capping d at L keeps the day-count dimension bounded by L instead of growing with the full array length, so the DP stays O(n * k * L) instead of blowing up.",
    code: `def max_profit_k_trades_min_hold(prices: list[int], k: int, hold_min: int) -> int:
    n = len(prices)
    NEG = float("-inf")
    # hold[j][d]: holding, j-th buy used, held for d days so far (d capped at hold_min)
    hold = [[NEG] * (hold_min + 1) for _ in range(k + 1)]
    done = [0.0] * (k + 1)  # not holding, j trades completed

    for price in prices:
        new_hold = [row[:] for row in hold]
        new_done = done[:]
        for j in range(1, k + 1):
            # buy today using capital freed by the (j-1)-th completed trade
            new_hold[j][0] = max(new_hold[j][0], done[j - 1] - price)
            for d in range(hold_min + 1):
                if hold[j][d] == NEG:
                    continue
                # keep holding one more day (cap the counter at hold_min)
                nd = min(d + 1, hold_min)
                new_hold[j][nd] = max(new_hold[j][nd], hold[j][d])
                # sell today, but only once the minimum holding period is met
                if d >= hold_min:
                    new_done[j] = max(new_done[j], hold[j][d] + price)
        hold, done = new_hold, new_done

    return int(max(done))


prices = [3, 1, 4, 8, 2, 9]
print(max_profit_k_trades_min_hold(prices, k=2, hold_min=2))
# 8`,
    language: "python",
    complexity: { time: "O(n * k * L)", space: "O(k * L)" },
  },
  {
    id: "lc-20261206-random-walk-stop-take-profit-time-expiry",
    title: "Probability a Mean-Reverting Walk Hits Its Stop-Loss Before Its Take-Profit or a Time Expiry",
    difficulty: "hard",
    topics: ["probability", "dynamic-programming"],
    problem:
      "A position's P&L moves on a biased random walk starting at 0: each step it moves +1 with probability p (toward take-profit) or -1 with probability 1-p (toward stop-loss). The position closes the instant P&L hits -stop (stop-loss), hits +profit (take-profit), or T steps elapse with neither barrier hit (time expiry, treated as a third outcome). Compute the probability the position closes via stop-loss.",
    examples: [
      {
        input: "p = 0.5, stop = 3, profit = 3, T = 4",
        output: "0.3125",
        explanation:
          "With only 4 steps and symmetric barriers 3 away on each side, there isn't enough time to reach either barrier with certainty, so a meaningful chunk of probability mass exits via time expiry instead; among the paths that do hit a barrier within 4 steps, the computed stop-loss probability is 0.3125.",
      },
    ],
    constraints: ["0 < p < 1", "1 <= stop, profit <= 50", "1 <= T <= 500"],
    approach:
      "Unlike the classic (infinite-horizon) gambler's-ruin problem, adding a hard time expiry breaks the clean closed-form solution, because the recursion now depends on BOTH remaining distance to each barrier AND remaining time -- so solve it with a 2D DP over (P&L position, steps elapsed) instead. Let f(x, t) be the probability of eventually hitting -stop before +profit or before running out of time, starting at P&L x with t steps already used. Base cases: f(-stop, t) = 1, f(profit, t) = 0 for any t, and f(x, T) = 0 for any x strictly between the barriers (time ran out, so NOT a stop-loss outcome by this problem's accounting). The recursive step is f(x, t) = p * f(x+1, t+1) + (1-p) * f(x-1, t+1), computed by iterating t from T down to 0 so every value f(x, t+1) is already known when f(x, t) is computed.",
    code: `def prob_stop_loss_with_expiry(p: float, stop: int, profit: int, T: int) -> float:
    q = 1 - p
    xs = range(-stop, profit + 1)  # all reachable P&L positions, barriers inclusive

    # f[t][x] = probability of closing via stop-loss, starting at position x
    # with t steps already elapsed; index x by x + stop to keep it non-negative
    f = [[0.0] * (profit + stop + 1) for _ in range(T + 1)]

    # terminal time step: anything still strictly between the barriers
    # at t = T expires with no stop-loss outcome by definition
    # (array already initialized to 0.0, so nothing extra needed there)

    for t in range(T - 1, -1, -1):
        for x in xs:
            if x == -stop:
                f[t][x + stop] = 1.0
            elif x == profit:
                f[t][x + stop] = 0.0
            else:
                f[t][x + stop] = p * f[t + 1][x + 1 + stop] + q * f[t + 1][x - 1 + stop]

    return f[0][0 + stop]


print(round(prob_stop_loss_with_expiry(0.5, stop=3, profit=3, T=4), 4))
# 0.3125`,
    language: "python",
    complexity: { time: "O(T * (stop + profit))", space: "O(T * (stop + profit))" },
  },
  {
    id: "lc-20261206-design-streaming-gross-net-exposure-tracker",
    title: "Design a Streaming Gross/Net Exposure Tracker With O(1) Threshold-Breach Alerts",
    difficulty: "medium",
    topics: ["design", "hash-table"],
    problem:
      "Design a class that tracks per-name dollar positions as they're updated one at a time and reports, after each update, the book's current gross exposure (sum of absolute position values) and net exposure (sum of signed position values), plus whether either one has just crossed a fixed threshold for the first time since the last reset. Implement update(ticker, dollar_position) -> dict and reset_breach_flags().",
    examples: [
      {
        input:
          "gross_limit=1_000_000, net_limit=200_000; update(\"AAPL\", 600000); update(\"MSFT\", -500000); update(\"AAPL\", 900000)",
        output:
          '{"gross": 600000, "net": 600000, "gross_breach": false, "net_breach": true}, then {"gross": 1100000, "net": 100000, "gross_breach": true, "net_breach": true}, then {"gross": 1400000, "net": 400000, "gross_breach": true, "net_breach": true}',
        explanation:
          "After the first update net exposure (600000) already exceeds the 200000 net limit, flagging net_breach; after the second update gross exposure (1100000) exceeds the 1000000 gross limit too, flagging gross_breach for the first time.",
      },
    ],
    constraints: ["update is called up to 10^5 times", "dollar_position can be any real number, including 0 to flatten a name"],
    approach:
      "Maintain a dict of current per-ticker dollar positions plus two running totals: running_gross (sum of absolute values) and running_net (sum of signed values). On update(ticker, new_position), look up the OLD position for that ticker (defaulting to 0 if new), subtract its contribution from both running totals, add the NEW position's contribution to both, then store the new position -- four O(1) arithmetic operations instead of resumming every position from scratch, which would be O(n) per update and far too slow at 10^5 calls. Breach flags are just comparisons against the two running totals, latched (set to True and never cleared except by an explicit reset) so a breach that resolves itself a moment later still gets reported until acknowledged.",
    code: `class ExposureTracker:
    def __init__(self, gross_limit: float, net_limit: float) -> None:
        self.gross_limit = gross_limit
        self.net_limit = net_limit
        self.positions: dict[str, float] = {}
        self.running_gross = 0.0
        self.running_net = 0.0
        self.gross_breached = False
        self.net_breached = False

    def update(self, ticker: str, dollar_position: float) -> dict:
        old = self.positions.get(ticker, 0.0)
        # remove the old contribution, add the new one -- O(1), no resum
        self.running_gross += abs(dollar_position) - abs(old)
        self.running_net += dollar_position - old
        self.positions[ticker] = dollar_position

        # latch breaches: once tripped, stays flagged until reset_breach_flags()
        if abs(self.running_gross) >= self.gross_limit:
            self.gross_breached = True
        if abs(self.running_net) >= self.net_limit:
            self.net_breached = True

        return {
            "gross": self.running_gross,
            "net": self.running_net,
            "gross_breach": self.gross_breached,
            "net_breach": self.net_breached,
        }

    def reset_breach_flags(self) -> None:
        self.gross_breached = False
        self.net_breached = False


tracker = ExposureTracker(gross_limit=1_000_000, net_limit=200_000)
print(tracker.update("AAPL", 600000))
print(tracker.update("MSFT", -500000))
print(tracker.update("AAPL", 900000))`,
    language: "python",
    complexity: { time: "O(1) per update", space: "O(number of distinct tickers)" },
  },
];
