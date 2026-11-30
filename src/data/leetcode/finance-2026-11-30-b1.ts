import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-11-30
// Running median of a live trade tape (two-heap median), the
// smallest window of fills covering at least k distinct venues
// (variable sliding window), max profit with a flat per-trade
// fee (DP stock variant), expected ticks until three consecutive
// up-ticks (probability/Markov chain), and a streaming VWAP
// calculator with trade expiry (design).
// ============================================================

export const financeBatch20261130: LeetCodeProblem[] = [
  {
    id: "lc-20261130-running-median-trade-tape",
    title: "Running Median of Trade Prices on a Live Tape",
    difficulty: "medium",
    topics: ["heap", "design"],
    problem:
      "Design a tracker that supports add_trade(price), called once per incoming trade print, and median(), which returns the median of every price seen so far at any point in the stream.",
    examples: [
      {
        input: "add_trade(5); add_trade(2); median(); add_trade(8); median()",
        output: "3.5, 5",
        explanation:
          "After [5, 2] the sorted order is [2, 5], so the median of an even count is the average of the two middle values, 3.5. After adding 8 the sorted order is [2, 5, 8], an odd count, so the median is the single middle value, 5.",
      },
    ],
    constraints: ["up to 10^5 calls to add_trade", "prices fit in a double", "median() may be called after any number of trades, including zero added since the last call"],
    approach:
      "Maintain two heaps that split the stream in half: a max-heap for the lower half of prices (so its top is the largest of the small values) and a min-heap for the upper half (so its top is the smallest of the large values). On each insert, push into whichever half the new price clearly belongs to, then rebalance by moving one root across if the heaps' sizes drift more than one apart, keeping the invariant that the max-heap's size is always equal to or exactly one more than the min-heap's size. The median is then always obtainable from just the two roots in O(1): either the max-heap's top alone (odd total count) or the average of both tops (even total count) -- no full re-sort is ever needed, since each insertion only does O(log n) heap work to restore the balance invariant, instead of an O(n log n) re-sort of the whole history on every single new trade.",
    code: `import heapq


class RunningMedian:
    def __init__(self) -> None:
        self.lower: list[float] = []  # max-heap (negated), holds the smaller half
        self.upper: list[float] = []  # min-heap, holds the larger half

    def add_trade(self, price: float) -> None:
        if not self.lower or price <= -self.lower[0]:
            heapq.heappush(self.lower, -price)
        else:
            heapq.heappush(self.upper, price)

        # rebalance so len(lower) is always equal to len(upper) or one more
        if len(self.lower) > len(self.upper) + 1:
            heapq.heappush(self.upper, -heapq.heappop(self.lower))
        elif len(self.upper) > len(self.lower):
            heapq.heappush(self.lower, -heapq.heappop(self.upper))

    def median(self) -> float:
        if len(self.lower) > len(self.upper):
            return -self.lower[0]
        return (-self.lower[0] + self.upper[0]) / 2


tape = RunningMedian()
tape.add_trade(5)
tape.add_trade(2)
print(tape.median())  # 3.5
tape.add_trade(8)
print(tape.median())  # 5`,
    language: "python",
    complexity: { time: "O(log n) per add_trade, O(1) per median", space: "O(n)" },
    leetcodeNumber: 295,
  },
  {
    id: "lc-20261130-smallest-window-k-distinct-venues",
    title: "Smallest Window of Consecutive Fills Covering At Least K Distinct Venues",
    difficulty: "medium",
    topics: ["sliding-window", "hash-map"],
    problem:
      "Given a list of fills, each tagged with the venue it executed on, and an integer k, find the length of the shortest contiguous window of fills that includes at least k distinct venues. Return 0 if no window covers k distinct venues.",
    examples: [
      {
        input: "venues = ['NYSE', 'ARCA', 'NYSE', 'IEX', 'ARCA'], k = 3",
        output: "3",
        explanation:
          "The window ['NYSE', 'IEX', 'ARCA'] (indices 1 through 3, 'ARCA','NYSE','IEX') has exactly 3 distinct venues and length 3; no shorter window anywhere in the list reaches 3 distinct venues.",
      },
    ],
    constraints: ["1 <= venues.length <= 10^5", "1 <= k <= number of distinct venues present"],
    approach:
      "This is the minimum-window variant of the classic variable sliding window: grow the right edge one fill at a time, tracking each venue's count in the current window with a hash map, and increment a running count of distinct venues whenever a venue's count goes from 0 to 1. Once the window has at least k distinct venues, repeatedly try to shrink from the left -- dropping the leftmost fill, decrementing its venue's count, and decrementing the distinct count if that venue's count hits 0 -- recording the window length each time the k-distinct condition still holds, until shrinking further would drop below k. Each fill enters and leaves the window at most once across the whole pass, so the total work is O(n) despite the nested-looking left/right pointer movement, versus the O(n^2) cost of checking every candidate window's distinct-venue count from scratch.",
    code: `from collections import defaultdict


def smallest_window_k_venues(venues: list[str], k: int) -> int:
    counts: dict[str, int] = defaultdict(int)
    distinct = 0
    left = 0
    best = float("inf")

    for right, venue in enumerate(venues):
        if counts[venue] == 0:
            distinct += 1
        counts[venue] += 1

        while distinct >= k:
            best = min(best, right - left + 1)
            counts[venues[left]] -= 1
            if counts[venues[left]] == 0:
                distinct -= 1
            left += 1

    return 0 if best == float("inf") else int(best)


print(smallest_window_k_venues(["NYSE", "ARCA", "NYSE", "IEX", "ARCA"], k=3))
# 3`,
    language: "python",
    complexity: { time: "O(n)", space: "O(number of distinct venues)" },
    leetcodeNumber: 76,
  },
  {
    id: "lc-20261130-max-profit-transaction-fee",
    title: "Maximum Profit With a Flat Fee Charged on Every Completed Trade",
    difficulty: "medium",
    topics: ["dynamic-programming"],
    problem:
      "Given daily prices and a flat fee charged once per completed round-trip trade (one buy followed by one sell), you may buy and sell any number of times but must fully close a position before opening another. Return the maximum achievable profit net of fees.",
    examples: [
      {
        input: "prices = [1, 3, 2, 8, 4, 9], fee = 2",
        output: "8",
        explanation:
          "Buy at 1, sell at 8 (profit 7, minus fee 2 = 5), then buy at 4, sell at 9 (profit 5, minus fee 2 = 3). Total 5 + 3 = 8; splitting the first leg into buy-1-sell-3, buy-2-sell-8 would pay the fee twice for less combined profit.",
      },
    ],
    constraints: ["1 <= prices.length <= 10^5", "0 <= prices[i] <= 10^4", "0 <= fee <= 10^4"],
    approach:
      "Track two running states day by day: cash (max net profit while holding nothing) and hold (max net profit while currently holding one share, counting its purchase cost as already spent). Each day, cash can either stay the same or come from selling today, paying the fee once at the point of sale: cash = max(cash, hold + price - fee); hold can either stay the same or come from buying today out of yesterday's cash: hold = max(hold, cash - price). Charging the fee exactly once per sale (not per buy, and not twice if you mentally split a round trip) is what keeps this O(n) time, O(1) space recurrence correct -- the same two-state shape as the fee-free unlimited-trades variant, with the fee folded into exactly one of the two transitions.",
    code: `def max_profit_with_fee(prices: list[int], fee: int) -> int:
    if not prices:
        return 0

    cash = 0              # holding nothing right now
    hold = -prices[0]     # holding a share bought on day 0

    for price in prices[1:]:
        cash = max(cash, hold + price - fee)  # sell today, fee charged once here
        hold = max(hold, cash - price)        # buy today out of yesterday's cash

    return cash  # ending while holding a share is never better than having sold


print(max_profit_with_fee([1, 3, 2, 8, 4, 9], fee=2))
# 8`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
    leetcodeNumber: 714,
  },
  {
    id: "lc-20261130-expected-ticks-three-consecutive-upticks",
    title: "Expected Number of Ticks Until Three Consecutive Up-Ticks",
    difficulty: "hard",
    topics: ["probability", "markov-chain", "math"],
    problem:
      "Each tick independently moves up with probability p or down with probability 1-p. Starting fresh, return the expected number of ticks until you first observe three consecutive up-ticks in a row.",
    examples: [
      {
        input: "p = 0.5",
        output: "14.0",
        explanation:
          "For a fair coin, the expected number of flips to see a run of 3 consecutive heads is the well-known value 14 -- substantially more than 3 times the expected gap between individual up-ticks, because any single down-tick resets the whole streak back to zero.",
      },
    ],
    constraints: ["0 < p < 1"],
    approach:
      "Model this as an absorbing Markov chain with states 0, 1, 2 representing the length of the current up-tick streak (state 3 is absorbing: streak achieved). Let E_i be the expected number of additional ticks needed starting from streak length i. From state i (i less than 3), one more tick either extends the streak to i+1 with probability p, or a down-tick resets the streak all the way to 0 with probability 1-p: E_i = 1 + p*E_(i+1) + (1-p)*E_0, with E_3 = 0. This gives three linear equations in three unknowns (E_0, E_1, E_2); solving them directly (rather than simulating) gives an exact closed-form answer in O(1) instead of needing a Monte Carlo approximation, and the general pattern -- expected waiting time for a run of k successes -- has a known formula, (1 - p^k) / (p^k * (1 - p)), which this recurrence reproduces for k = 3.",
    code: `def expected_ticks_for_run(p: float, k: int = 3) -> float:
    # closed form for expected waiting time until k consecutive successes
    # with per-tick success probability p
    q = 1 - p
    return (1 - p ** k) / ((p ** k) * q)


print(round(expected_ticks_for_run(p=0.5, k=3), 2))
# 14.0


def expected_ticks_via_linear_system(p: float) -> float:
    # solve the 3-state recurrence directly as a sanity check on the formula:
    # E0 = 1 + p*E1 + (1-p)*E0
    # E1 = 1 + p*E2 + (1-p)*E0
    # E2 = 1 + p*0  + (1-p)*E0
    import numpy as np

    q = 1 - p
    # rearranged into A @ [E0, E1, E2] = b
    A = np.array([[p - 1, p, 0], [-q, 1, -p], [-q, 0, 1]])
    b = np.array([1, 1, 1])
    e0, e1, e2 = np.linalg.solve(A, b)
    return e0


print(round(expected_ticks_via_linear_system(p=0.5), 2))
# 14.0 -- matches the closed form`,
    language: "python",
    complexity: { time: "O(1) for the closed form, O(1) for the fixed 3x3 linear solve", space: "O(1)" },
  },
  {
    id: "lc-20261130-design-streaming-vwap-with-expiry",
    title: "Design a Streaming VWAP Calculator With Trade Expiry",
    difficulty: "hard",
    topics: ["design", "sliding-window", "queue"],
    problem:
      "Design a VWAP (volume-weighted average price) tracker over a trailing time window of length w. Support add_trade(timestamp, price, size), which records a new trade, and vwap(now), which returns the volume-weighted average price of every trade with timestamp strictly greater than now - w (trades older than the window must not count).",
    examples: [
      {
        input: "w = 60; add_trade(0, 10, 100); add_trade(30, 12, 50); vwap(now=40); add_trade(70, 20, 10); vwap(now=70)",
        output: "10.67, 14.55",
        explanation:
          "At now=40, both trades (t=0 and t=30) are within the last 60 seconds, so vwap = (10*100 + 12*50) / 150 = 10.67. By now=70, the window is (10, 70], so the t=0 trade has expired and only t=30 and t=70 remain: (12*50 + 20*10) / 60 = 14.55.",
      },
    ],
    constraints: ["up to 10^5 calls across add_trade and vwap", "timestamps are non-decreasing across add_trade calls", "w > 0"],
    approach:
      "Keep trades in a deque in arrival order (timestamps are non-decreasing, so the oldest trade is always at the front) along with two running accumulators: total notional (sum of price times size) and total size, over whatever is currently in the deque. On every vwap(now) call, pop from the front and subtract that trade's contribution from both accumulators as long as the front trade's timestamp is at or before now - w, i.e. it has fallen out of the window; what's left in the deque is exactly the in-window trades, and the running accumulators mean vwap is just notional / size in O(1), with no need to re-sum the whole window on every query. Each trade is popped from the deque at most once over its lifetime, so the amortized cost of expiring old trades, spread across every add_trade and vwap call, is O(1) each.",
    code: `from collections import deque


class StreamingVWAP:
    def __init__(self, window: float) -> None:
        self.window = window
        self.trades: deque[tuple[float, float, float]] = deque()  # (timestamp, price, size)
        self.total_notional = 0.0
        self.total_size = 0.0

    def add_trade(self, timestamp: float, price: float, size: float) -> None:
        self.trades.append((timestamp, price, size))
        self.total_notional += price * size
        self.total_size += size

    def _expire(self, now: float) -> None:
        cutoff = now - self.window
        while self.trades and self.trades[0][0] <= cutoff:
            ts, price, size = self.trades.popleft()
            self.total_notional -= price * size
            self.total_size -= size

    def vwap(self, now: float) -> float | None:
        self._expire(now)
        if self.total_size == 0:
            return None
        return self.total_notional / self.total_size


tracker = StreamingVWAP(window=60)
tracker.add_trade(0, 10, 100)
tracker.add_trade(30, 12, 50)
print(round(tracker.vwap(now=40), 2))  # 10.67
tracker.add_trade(70, 20, 10)
print(round(tracker.vwap(now=70), 2))  # 14.55`,
    language: "python",
    complexity: { time: "O(1) amortized per call", space: "O(trades currently inside the window)" },
  },
];
