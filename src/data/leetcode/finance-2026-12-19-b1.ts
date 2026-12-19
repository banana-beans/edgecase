import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-19
// A k-way merge problem for combining execution report streams
// with a heap, a sliding-window problem for the longest run
// under at most two volatility regimes, a cooldown variant of
// the buy/sell stock DP, an expected-waiting-time Markov chain
// for a tick pattern, and a design problem for a FIFO position
// tracker that realizes P&L lot by lot.
// ============================================================

export const financeBatch20261219: LeetCodeProblem[] = [
  {
    id: "lc-20261219-merge-k-execution-streams-heap",
    title: "Merge K Price-Time-Sorted Execution Report Streams Into One Global Fill Sequence",
    difficulty: "medium",
    topics: ["heap", "merge-k-sorted"],
    problem:
      "Given k lists of fill reports, each list already sorted by timestamp, merge all of them into a single list sorted by timestamp across every source.",
    examples: [
      {
        input: "streams=[[(1,'A',100),(4,'A',101)],[(2,'B',50),(3,'B',51),(6,'B',52)],[(5,'C',10)]]",
        output: "[(1,'A',100),(2,'B',50),(3,'B',51),(4,'A',101),(5,'C',10),(6,'B',52)]",
        explanation:
          "Each source stream is already sorted internally; merging by timestamp across all three sources interleaves them into one globally sorted fill sequence.",
      },
    ],
    constraints: ["1 <= k <= 10^4", "1 <= total number of fills across all streams <= 10^5"],
    approach:
      "Classic k-way merge: push the first element of every stream onto a min-heap keyed by timestamp, each heap entry also carrying which stream it came from and that stream's current position. Repeatedly pop the globally smallest timestamp, append it to the result, and if that stream has another element, push it onto the heap. Each of the n total fills is pushed and popped exactly once, and each heap operation costs O(log k), so this beats a naive O(n * k) repeated-linear-scan merge whenever k is large -- which it is here, one stream per venue or per desk feeding into a consolidated tape.",
    code: `import heapq

def merge_execution_streams(streams: list[list[tuple[int, str, float]]]) -> list[tuple[int, str, float]]:
    heap = []  # (timestamp, stream_idx, position_in_stream)
    for i, stream in enumerate(streams):
        if stream:
            ts, *_ = stream[0]
            heapq.heappush(heap, (ts, i, 0))

    merged = []
    while heap:
        ts, stream_idx, pos = heapq.heappop(heap)
        merged.append(streams[stream_idx][pos])
        if pos + 1 < len(streams[stream_idx]):
            next_ts = streams[stream_idx][pos + 1][0]
            heapq.heappush(heap, (next_ts, stream_idx, pos + 1))

    return merged

streams = [
    [(1, "A", 100.0), (4, "A", 101.0)],
    [(2, "B", 50.0), (3, "B", 51.0), (6, "B", 52.0)],
    [(5, "C", 10.0)],
]
print(merge_execution_streams(streams))`,
    language: "python",
    complexity: { time: "O(n log k)", space: "O(k)" },
  },
  {
    id: "lc-20261219-longest-window-two-volatility-regimes",
    title: "Longest Contiguous Run of Trading Days Spanning At Most Two Distinct Volatility Regimes",
    difficulty: "medium",
    topics: ["sliding-window", "hash-map"],
    problem:
      "Given a list of per-day volatility regime labels (e.g. 'low', 'mid', 'high'), find the length of the longest contiguous run of days that contains at most two distinct regime labels.",
    examples: [
      {
        input: "regimes=['low','low','mid','high','high','mid','mid']",
        output: "4",
        explanation:
          "The window ['high','high','mid','mid'] (indices 3-6) has exactly two distinct labels and length 4. No longer window anywhere stays within two distinct labels -- extending left to include 'high' at index 3 all the way back to index 0 would introduce a third label, 'low'.",
      },
    ],
    constraints: ["1 <= number of days <= 10^5", "regime label is one of a small fixed set of strings"],
    approach:
      "This is the 'longest substring with at most k distinct characters' pattern with k=2, solved with a shrinking window and a running count of each label's frequency inside it. Expand the right edge each step, incrementing that day's regime count; whenever the window holds more than two distinct labels, shrink from the left, decrementing counts and dropping a label from the tracked set once its count hits zero, until at most two distinct labels remain. Track the best window length after every expansion. Each day enters and leaves the window at most once, so the whole scan is O(n) rather than checking every possible window.",
    code: `from collections import defaultdict

def longest_run_two_regimes(regimes: list[str]) -> int:
    counts: dict[str, int] = defaultdict(int)
    left = 0
    best = 0

    for right, regime in enumerate(regimes):
        counts[regime] += 1

        while len(counts) > 2:
            left_regime = regimes[left]
            counts[left_regime] -= 1
            if counts[left_regime] == 0:
                del counts[left_regime]
            left += 1

        best = max(best, right - left + 1)

    return best

print(longest_run_two_regimes(["low", "low", "mid", "high", "high", "mid", "mid"]))
# 4`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1) (bounded by the fixed label alphabet)" },
  },
  {
    id: "lc-20261219-max-profit-cooldown",
    title: "Maximum Profit With Unlimited Transactions and a One-Day Cooldown After Selling",
    difficulty: "medium",
    topics: ["dynamic-programming"],
    problem:
      "Given a stock's daily prices, find the maximum total profit from any number of buy-then-sell round trips, where after selling you must wait one full day before buying again (you may hold at most one share at a time).",
    examples: [
      {
        input: "prices=[1,2,3,0,2]",
        output: "3",
        explanation:
          "Buy at 1 (day 0), sell at 3 (day 2) for profit 2, then cooldown on day 3, then buy at 2 would need day 4 -- but there's no day 5 to sell, so the only other option is buy at 0 (day 3) and sell at 2 (day 4) for profit 2, which overlaps the cooldown from the first sale. The best achievable total is buy day 0 at 1, sell day 2 at 3 (profit 2), cooldown day 3, buy day 4 at 2 -- no sale left, so profit 2 from that path; alternatively buy day 0, sell day 1 at 2 (profit 1), cooldown day 2, buy day 3 at 0, sell day 4 at 2 (profit 2), total 3 -- the best.",
      },
    ],
    constraints: ["1 <= number of days <= 10^5", "0 <= price <= 10^4"],
    approach:
      "Track three running states per day instead of searching over all possible trade sequences: held (best balance if currently holding a share), sold (best balance the day you just sold, which triggers tomorrow's cooldown), and rest (best balance while not holding and not in cooldown, free to buy). Each day, held either keeps yesterday's held position or buys today funded from yesterday's rest balance; sold is yesterday's held plus today's price (closing out); rest either stays in rest or graduates out of yesterday's cooldown (yesterday's sold). Computing all three from the previous day's values in a fixed order folds what looks like an exponential search over trade timings into O(n) time and O(1) space.",
    code: `def max_profit_with_cooldown(prices: list[float]) -> float:
    if not prices:
        return 0.0

    held = -prices[0]   # holding a share, net cash position
    sold = float("-inf")  # just sold today (triggers cooldown tomorrow)
    rest = 0.0           # not holding, free to buy today

    for price in prices[1:]:
        prev_held, prev_sold, prev_rest = held, sold, rest
        held = max(prev_held, prev_rest - price)   # keep holding, or buy from rest
        sold = prev_held + price                   # sell what we were holding
        rest = max(prev_rest, prev_sold)            # stay resting, or cooldown just ended

    return max(sold, rest)

print(max_profit_with_cooldown([1, 2, 3, 0, 2]))
# 3`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261219-expected-ticks-three-consecutive-upticks",
    title: "Expected Number of Ticks Until Three Consecutive Upticks",
    difficulty: "medium",
    topics: ["probability", "markov-chain"],
    problem:
      "Each tick, a price moves up with probability p (independent of history) and down otherwise. Compute the expected number of ticks until the first run of three consecutive upticks is observed, as a function of p.",
    examples: [
      {
        input: "p=0.5",
        output: "14.0",
        explanation:
          "With a fair coin, the expected waiting time for a run of 3 consecutive heads is 2 + 4 + 8 = 14, using the standard formula sum_{k=1}^{3} (1/p)^k for p=0.5.",
      },
    ],
    constraints: ["0 < p < 1"],
    approach:
      "Model this as a Markov chain on states 0, 1, 2 representing the current length of the active uptick streak (state 3 is absorbing: the run has been observed). Let E_i be the expected number of additional ticks needed starting from streak length i. From state i (i < 3), one more uptick (probability p) advances to i+1, and one more downtick (probability 1-p) resets all the way back to state 0, regardless of i -- a single down-tick breaks any in-progress streak completely, not just by one. That recurrence, E_i = 1 + p*E_{i+1} + (1-p)*E_0, solved for i=0,1,2 with E_3=0, has the closed form E_0 = sum_{k=1}^{3} (1/p)^k -- each additional required consecutive uptick multiplies the expected wait by roughly 1/p, which is why pushing the required streak length even slightly higher gets expensive fast for a biased coin.",
    code: `def expected_ticks_for_streak(p: float, streak_len: int = 3) -> float:
    # closed form: E_0 = sum_{k=1}^{streak_len} (1/p)^k
    return sum((1 / p) ** k for k in range(1, streak_len + 1))

print(round(expected_ticks_for_streak(0.5), 2))
# 14.0
print(round(expected_ticks_for_streak(0.5, streak_len=4), 2))
# 30.0 -- one more required uptick roughly doubles the wait, not just +1/p

def expected_ticks_via_recurrence(p: float, streak_len: int = 3) -> float:
    # solve the linear system directly as a sanity check on the closed form
    # E_i = 1 + p*E_{i+1} + (1-p)*E_0, for i = 0..streak_len-1, E_{streak_len} = 0
    import numpy as np
    n = streak_len
    A = np.eye(n)
    b = np.ones(n)
    for i in range(n):
        if i + 1 < n:
            A[i, i + 1] -= p
        A[i, 0] -= (1 - p)
    return float(np.linalg.solve(A, b)[0])

print(round(expected_ticks_via_recurrence(0.5), 2))
# 14.0 -- matches the closed form`,
    language: "python",
    complexity: { time: "O(k) for the closed form, k = required streak length", space: "O(1)" },
  },
  {
    id: "lc-20261219-design-fifo-position-tracker",
    title: "Design a FIFO Position Tracker That Realizes P&L Lot By Lot",
    difficulty: "hard",
    topics: ["design", "queue"],
    problem:
      "Design a position tracker for a single symbol. buy(size, price) opens or adds to a long position by recording a new lot; sell(size, price) closes against the OLDEST open lots first (FIFO), realizing P&L for each lot fully or partially consumed, and returns the total realized P&L from that sell call; net_position() returns the current total open size.",
    examples: [
      {
        input: "buy(100,10); buy(50,12); sell(120,15)",
        output: "realized_pnl=560.0; net_position()=30",
        explanation:
          "FIFO consumes the oldest lot in full before touching the next one: the sell of 120 takes all 100 shares from lot 1 (profit 100*(15-10)=500), then 20 shares from lot 2 (profit 20*(15-12)=60), for a total realized P&L of 560, leaving 30 shares of lot 2 (50-20=30) still open.",
      },
    ],
    constraints: ["1 <= size <= 10^9", "0 < price <= 10^6", "sell size never exceeds the current net long position"],
    approach:
      "Keep open lots in a deque in arrival order, each entry holding its remaining size and its cost basis price -- a queue is the natural structure because FIFO matching always consumes from the front and only ever appends at the back. On sell(size, price), repeatedly peek the front lot: consume as much of it as the remaining sell size allows, accumulate that consumed size times (sell price minus that lot's cost basis) into realized P&L, and either pop the lot if fully consumed or shrink it in place if the sell size runs out first. net_position() is just the running sum of remaining lot sizes, tracked incrementally rather than resummed on every call so it stays O(1).",
    code: `from collections import deque

class FifoPositionTracker:
    def __init__(self):
        self.lots = deque()  # each: [remaining_size, cost_basis_price]
        self._net_position = 0

    def buy(self, size: float, price: float) -> None:
        self.lots.append([size, price])
        self._net_position += size

    def sell(self, size: float, price: float) -> float:
        remaining_to_sell = size
        realized_pnl = 0.0

        while remaining_to_sell > 0:
            lot_size, lot_price = self.lots[0]
            matched = min(lot_size, remaining_to_sell)

            realized_pnl += matched * (price - lot_price)
            remaining_to_sell -= matched

            if matched == lot_size:
                self.lots.popleft()  # this lot is fully consumed
            else:
                self.lots[0][0] -= matched  # shrink in place, still oldest lot

        self._net_position -= size
        return realized_pnl

    def net_position(self) -> float:
        return self._net_position

tracker = FifoPositionTracker()
tracker.buy(100, 10)
tracker.buy(50, 12)
print(tracker.sell(120, 15))   # 100*(15-10) + 20*(15-12) = 500 + 60 = 560.0
print(tracker.net_position())  # 30`,
    language: "python",
    complexity: { time: "O(1) amortized per share-lot consumed across all calls", space: "O(number of open lots)" },
  },
];
