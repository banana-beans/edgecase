import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-25
// A running-median tracker backed by two heaps, a sliding window
// for the longest risk-compliant trading stretch, a cooldown-aware
// stock DP generalized to an arbitrary cooldown length, a Markov
// chain for the expected wait until a streak of consecutive wins,
// and a FIFO lot-matching position tracker for realized P&L.
// ============================================================

export const financeBatch20261225: LeetCodeProblem[] = [
  {
    id: "lc-20261225-median-trade-price-streaming-two-heaps",
    title: "Running Median Trade Price From a Streaming Fill Feed Using Two Heaps",
    difficulty: "medium",
    topics: ["heap"],
    problem:
      "Design a class that processes a stream of trade prices one at a time via add(price) and reports the median of all prices seen so far via get_median(), after every addition.",
    examples: [
      {
        input: "add(10); add(5); get_median(); add(15); get_median()",
        output: "7.5, 10",
        explanation:
          "After [10, 5], sorted that's [5, 10], so the median is (5+10)/2 = 7.5. After adding 15, sorted that's [5, 10, 15], an odd count, so the median is the single middle value, 10.",
      },
    ],
    constraints: ["up to 10^5 add calls", "price > 0"],
    approach:
      "Maintain two heaps: a max-heap 'low' holding the smaller half of values seen so far, and a min-heap 'high' holding the larger half, kept balanced so their sizes differ by at most one. Each new price is pushed into low first, then low's max is always promoted into high -- this keeps the invariant 'everything in low is <= everything in high' correct even on ties -- after which one element is moved back from high to low if high has grown larger than low. The median is then either the top of whichever heap holds one more element, or the average of both tops when the sizes are equal, turning an operation that would naively need a full re-sort on every insertion into O(log n) work per trade.",
    code: `import heapq

class RunningMedian:
    def __init__(self) -> None:
        self.low: list[float] = []   # max-heap (values negated) for the smaller half
        self.high: list[float] = []  # min-heap for the larger half

    def add(self, price: float) -> None:
        # push onto low first (negated), then always promote low's max into high --
        # this keeps "low's max <= high's min" correct even when prices tie
        heapq.heappush(self.low, -price)
        heapq.heappush(self.high, -heapq.heappop(self.low))

        # rebalance: low should hold the smaller half, sized == high or high + 1
        if len(self.high) > len(self.low):
            heapq.heappush(self.low, -heapq.heappop(self.high))

    def get_median(self) -> float:
        if len(self.low) > len(self.high):
            return -self.low[0]
        return (-self.low[0] + self.high[0]) / 2

rm = RunningMedian()
rm.add(10)
rm.add(5)
print(rm.get_median())  # 7.5
rm.add(15)
print(rm.get_median())  # 10`,
    language: "python",
    complexity: { time: "O(log n) per add, O(1) per get_median", space: "O(n)" },
  },
  {
    id: "lc-20261225-longest-window-cumulative-notional-risk-limit",
    title: "Longest Contiguous Trading Window Where Cumulative Notional Traded Stays Within a Risk Limit",
    difficulty: "easy",
    topics: ["sliding-window"],
    problem:
      "Given an array of daily traded notional values (all non-negative) and a risk limit, find the length of the longest contiguous run of days whose notional values sum to at most the limit.",
    examples: [
      {
        input: "notional=[4,2,1,7,3], limit=8",
        output: "3",
        explanation:
          "The window [4,2,1] (days 0..2) sums to 7, which fits the limit and is the longest such window; every window of length 4 sums to at least 14, and extending past day 2 any other way also breaks the limit.",
      },
    ],
    constraints: ["1 <= len(notional) <= 10^5", "notional[i] >= 0", "limit >= 0"],
    approach:
      "Because every value is non-negative, growing the window can only increase its sum, so a classic two-pointer sliding window applies: expand the right edge each step, and whenever the running sum exceeds the limit, shrink from the left until it's back within limit, tracking the best window length seen along the way. Non-negativity is what makes shrinking monotonic -- the same technique silently breaks the moment a value can be negative, since removing a negative number from the window only grows the sum further, so a shrink step that assumes the sum will decrease can get stuck.",
    code: `def longest_window_within_risk_limit(notional: list[float], limit: float) -> int:
    left = 0
    window_sum = 0.0
    best = 0

    for right in range(len(notional)):
        window_sum += notional[right]

        # shrink from the left while over limit -- safe only because every
        # notional value is >= 0, so removing one can only help, never hurt
        while window_sum > limit:
            window_sum -= notional[left]
            left += 1

        best = max(best, right - left + 1)

    return best

print(longest_window_within_risk_limit([4, 2, 1, 7, 3], limit=8))
# 3 -- the window [4, 2, 1]`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261225-max-profit-stock-cooldown-c-days",
    title: "Maximum Profit From Unlimited Stock Transactions With a Cooldown of Exactly C Days After Selling",
    difficulty: "hard",
    topics: ["dynamic-programming"],
    problem:
      "Given daily prices and an integer cooldown C, find the maximum profit from any number of buy/sell transactions (one share position at a time, must sell before buying again), where after selling you must let C full cooldown days pass before you're allowed to buy again.",
    examples: [
      {
        input: "prices=[1,2,3,0,2,4], cooldown=2",
        output: "4",
        explanation:
          "The best play turns out to be a single transaction: buy at day 3 (price 0) and sell at day 5 (price 4) for a profit of 4. A two-transaction plan -- buy day 0 (1), sell day 2 (3) for profit 2, then cooldown through days 3-4 -- leaves no day left to sell a second position, so it nets only 2, worse than waiting for the one clean trade.",
      },
    ],
    constraints: ["1 <= len(prices) <= 5000", "cooldown >= 0", "0 <= prices[i] <= 10^4"],
    approach:
      "Extend the classic buy/sell-with-cooldown state machine (hold, sold, rest) to an arbitrary cooldown length C by tracking all three as day-indexed arrays and looking back exactly C days for the state transition that matters: you only become free to buy again (enter 'rest') once a sale that happened C days ago finishes its cooldown, so rest[i] = max(rest[i-1], sold[i-C]) instead of the fixed one-day lookback sold[i-1] the textbook version uses. hold[i] = max(hold[i-1], rest[i-1] - price[i]) and sold[i] = hold[i-1] + price[i] are unchanged from the standard problem. Setting C=1 collapses this exactly back to the textbook cooldown-of-one-day version, which is a good way to sanity check the generalization is right.",
    code: `def max_profit_with_cooldown(prices: list[float], cooldown: int) -> float:
    n = len(prices)
    NEG = float("-inf")

    hold = [NEG] * n   # holding a share, bought on or before day i
    sold = [NEG] * n   # just sold on day i (starts the cooldown clock)
    rest = [0.0] * n   # flat and free to buy on day i

    hold[0] = -prices[0]
    # sold[0] stays NEG: you can't sell on day 0 without already holding
    # rest[0] stays 0: flat with no trades yet

    for i in range(1, n):
        hold[i] = max(hold[i - 1], rest[i - 1] - prices[i])
        sold[i] = hold[i - 1] + prices[i]

        # the KEY generalization: a sale only finishes its cooldown and
        # frees up "rest" exactly cooldown days later -- not 1 day later
        if i - cooldown >= 0:
            rest[i] = max(rest[i - 1], sold[i - cooldown])
        else:
            rest[i] = rest[i - 1]

    return max(rest[n - 1], sold[n - 1])

print(max_profit_with_cooldown([1, 2, 3, 0, 2, 4], cooldown=2))
# 4.0 -- one clean trade: buy at 0 (day 3), sell at 4 (day 5)`,
    language: "python",
    complexity: { time: "O(n)", space: "O(n)" },
  },
  {
    id: "lc-20261225-expected-trades-k-consecutive-wins-markov",
    title: "Expected Number of Trades Until K Consecutive Winning Trades, Given a Win Probability p",
    difficulty: "hard",
    topics: ["probability"],
    problem:
      "A trader's wins and losses are i.i.d., each trade winning independently with probability p. Let T be the number of trades until the FIRST time you observe k consecutive wins in a row. Derive E[T] as a function of p and k, and verify it both by solving the underlying linear system and against the known closed form.",
    examples: [
      {
        input: "p=0.5, k=3",
        output: "14.0",
        explanation:
          "With a fair coin and k=3, the closed form sum(1/p^i for i in 1..k) gives 1/0.5 + 1/0.25 + 1/0.125 = 2 + 4 + 8 = 14, which matches solving the 3-state Markov chain directly.",
      },
    ],
    constraints: ["0 < p < 1", "k >= 1"],
    approach:
      "Model the current streak length as a Markov chain with states 0..k-1 for 'on a streak of exactly this many consecutive wins' plus an absorbing state k. From any streak state s < k, a win (probability p) advances to state s+1 (or to absorption if s = k-1), and a loss (probability 1-p) resets ALL THE WAY back to state 0, not to state s-1 -- that reset-to-zero, not reset-by-one, is the detail this problem is really testing. Writing E_s for the expected number of additional trades to absorption starting from state s gives the linear system E_s = 1 + p*E_(s+1) + (1-p)*E_0 for s < k-1, and E_(k-1) = 1 + (1-p)*E_0, since a win from the last pre-absorbing state ends the process and contributes nothing further. Solving this system for E_0 yields the closed form sum of 1/p^i for i from 1 to k.",
    code: `import numpy as np

def expected_trades_for_k_streak(p: float, k: int) -> float:
    # states 0..k-1 are "currently on a streak of this length"; state k is absorbing.
    # a LOSS from any state resets all the way to state 0 -- not state s-1 --
    # which is the most common modeling mistake on this problem
    A = np.eye(k)
    b = np.ones(k)
    for s in range(k):
        A[s, 0] -= (1 - p)       # loss resets to state 0
        if s < k - 1:
            A[s, s + 1] -= p     # win advances the streak by one
        # a win from state k-1 reaches absorption and adds nothing further,
        # so no extra term is needed for that transition

    E = np.linalg.solve(A, b)
    return E[0]

def closed_form(p: float, k: int) -> float:
    # the known closed form for this exact problem: sum_{i=1}^{k} 1/p^i
    return sum(1.0 / p ** i for i in range(1, k + 1))

print(expected_trades_for_k_streak(0.5, 3))  # 14.0
print(closed_form(0.5, 3))                   # 14.0`,
    language: "python",
    complexity: {
      time: "O(k^3) to solve the k x k linear system, O(k) for the closed form",
      space: "O(k^2) for the linear-system approach, O(1) for the closed form",
    },
  },
  {
    id: "lc-20261225-design-fifo-lot-position-tracker",
    title: "Design a Position Tracker That Computes Realized P&L on Partial Sells Using FIFO Lot Matching",
    difficulty: "medium",
    topics: ["design"],
    problem:
      "Design a class for a single symbol that supports buy(quantity, price) and sell(quantity, price), matching every sell against the OLDEST open buy lots first (FIFO, first-in-first-out). realized_pnl() returns total realized profit/loss from all sells so far, and open_quantity() returns the net shares still held.",
    examples: [
      {
        input: "buy(100, 10.0); buy(50, 12.0); sell(120, 15.0)",
        output: "realized_pnl=560.0, open_quantity=30",
        explanation:
          "FIFO matches the sell against the oldest lot first: 100 shares from the first lot (bought at 10.0) realize (15-10)*100 = 500, then the remaining 20 shares of the sell come from the second lot (bought at 12.0), realizing (15-12)*20 = 60. Total realized P&L is 560, leaving 50-20 = 30 shares still open from the second lot.",
      },
    ],
    constraints: [
      "quantity > 0, price > 0",
      "a sell's quantity never exceeds the open_quantity() at the time it's called",
    ],
    approach:
      "Keep open lots in a deque, each one storing its remaining quantity and its own buy price, appended on every buy. On a sell, repeatedly peel shares off the FRONT of the deque -- the oldest lot -- matching however many shares that lot still has or however many the sell still needs, whichever is smaller; accumulate (sell_price - lot_price) * matched_quantity into realized P&L, and shrink or pop that lot before moving to the next one if the sell isn't fully matched yet. This mirrors how FIFO cost-basis accounting actually matches lots by default, as opposed to specific-lot identification (which would need lots addressable by id in a dict) or average-cost accounting (which only needs a single running weighted average, no per-lot tracking at all).",
    code: `from collections import deque

class FIFOPositionTracker:
    def __init__(self) -> None:
        self.lots: deque[list[float]] = deque()  # each lot: [quantity_remaining, buy_price]
        self.realized_pnl = 0.0

    def buy(self, quantity: float, price: float) -> None:
        self.lots.append([quantity, price])

    def sell(self, quantity: float, price: float) -> None:
        remaining_to_sell = quantity
        while remaining_to_sell > 0:
            lot_qty, lot_price = self.lots[0]
            matched = min(lot_qty, remaining_to_sell)

            # FIFO: always match against the OLDEST open lot first
            self.realized_pnl += (price - lot_price) * matched
            remaining_to_sell -= matched
            self.lots[0][0] -= matched

            if self.lots[0][0] == 0:
                self.lots.popleft()

    def open_quantity(self) -> float:
        return sum(lot_qty for lot_qty, _ in self.lots)

tracker = FIFOPositionTracker()
tracker.buy(100, 10.0)
tracker.buy(50, 12.0)
tracker.sell(120, 15.0)
print(tracker.realized_pnl)      # 560.0
print(tracker.open_quantity())   # 30`,
    language: "python",
    complexity: { time: "O(1) amortized per buy, O(lots matched) per sell", space: "O(number of open lots)" },
  },
];
