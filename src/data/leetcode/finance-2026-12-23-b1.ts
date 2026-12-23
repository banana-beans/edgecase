import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-23
// A two-heap running-median tracker over a live trade-price
// stream, a sliding window for the longest up-day streak
// tolerating a bounded number of down-day exceptions, a
// buy/sell stock DP with a one-day post-sale cooldown, a
// Markov-chain steady-state solve for a 3-state market regime,
// and a design problem for a price-time priority limit order
// book matching engine.
// ============================================================

export const financeBatch20261223: LeetCodeProblem[] = [
  {
    id: "lc-20261223-running-median-trade-price-two-heaps",
    title: "Running Median of a Live Trade Price Stream Using Two Heaps",
    difficulty: "medium",
    topics: ["heap", "design"],
    problem:
      "Design a data structure that supports adding a new trade price to a stream (add_price) and querying the median of every price seen so far (find_median), where each operation must be faster than re-sorting the whole stream from scratch every time a new price arrives.",
    examples: [
      {
        input: "add_price(100); add_price(105); find_median(); add_price(98); find_median()",
        output: "102.5, then 100.0",
        explanation:
          "After [100, 105], the sorted stream is [100, 105], so the median is (100+105)/2 = 102.5. After adding 98, the sorted stream is [98, 100, 105], an odd count, so the median is the single middle element, 100.",
      },
    ],
    constraints: ["up to 10^5 add_price calls", "prices are positive floats"],
    approach:
      "This is the classic two-heap running-median pattern: a max-heap holding the smaller half of all values seen so far, and a min-heap holding the larger half, kept balanced so their sizes never differ by more than one. Python's heapq only implements a min-heap, so the 'smaller half' max-heap is simulated by negating every value on push and pop. Every new price goes into one heap and then gets rebalanced -- if the heaps drift apart by more than one element, the top of the larger one moves across to the smaller one. The median then falls out directly: either the top of whichever heap has one extra element (odd total count), or the average of both tops (even count). This brings insertion down to O(log n) and the median query down to O(1), instead of O(n log n) to re-sort after every single new price.",
    code: `import heapq

class RunningMedian:
    def __init__(self) -> None:
        self.small: list[float] = []  # max-heap (negated), holds the smaller half
        self.large: list[float] = []  # min-heap, holds the larger half

    def add_price(self, price: float) -> None:
        # push to the smaller-half heap, then let the larger-half heap
        # skim off the biggest value from it to keep things ordered
        heapq.heappush(self.small, -price)
        heapq.heappush(self.large, -heapq.heappop(self.small))
        # rebalance: never let the larger half outgrow the smaller half
        if len(self.large) > len(self.small):
            heapq.heappush(self.small, -heapq.heappop(self.large))

    def find_median(self) -> float:
        if len(self.small) > len(self.large):
            return -self.small[0]
        return (-self.small[0] + self.large[0]) / 2.0

stream = RunningMedian()
stream.add_price(100.0)
stream.add_price(105.0)
print(stream.find_median())  # 102.5
stream.add_price(98.0)
print(stream.find_median())  # 100.0`,
    language: "python",
    complexity: { time: "O(log n) per add_price, O(1) per find_median", space: "O(n)" },
  },
  {
    id: "lc-20261223-longest-up-streak-at-most-k-down-day-exceptions",
    title: "Longest Window of Up-Days Allowing At Most K Down-Day Exceptions",
    difficulty: "medium",
    topics: ["sliding-window"],
    problem:
      "Given a boolean array is_up where is_up[i] is True if day i closed higher than it opened, and an integer k, find the length of the longest contiguous window of days containing at most k False (down) days.",
    examples: [
      {
        input: "is_up=[True,True,False,True,True,True,False,True], k=1",
        output: "6",
        explanation:
          "The window spanning indices 0 through 5 (True,True,False,True,True,True) contains exactly one down-day, within the budget of k=1, giving length 6 -- longer than any window that tries to include both False days, which would need a budget of at least 2.",
      },
    ],
    constraints: ["1 <= len(is_up) <= 10^5", "0 <= k <= len(is_up)"],
    approach:
      "This is the 'longest subarray with at most K zeros' pattern, solved with a two-pointer sliding window instead of checking every candidate window from scratch. Expand the right pointer one day at a time, incrementing a running count of down-days currently inside the window; whenever that count exceeds k, shrink from the left until the window is back within budget. Because each index enters and leaves the window boundary at most once across the whole scan, the total work stays O(n) despite implicitly considering every valid window length.",
    code: `def longest_up_streak_with_exceptions(is_up: list[bool], k: int) -> int:
    left = 0
    down_days_in_window = 0
    best = 0

    for right, up in enumerate(is_up):
        if not up:
            down_days_in_window += 1

        # shrink from the left until down-days in window fit the budget k
        while down_days_in_window > k:
            if not is_up[left]:
                down_days_in_window -= 1
            left += 1

        best = max(best, right - left + 1)

    return best

print(longest_up_streak_with_exceptions(
    [True, True, False, True, True, True, False, True], k=1
))
# 6 -- window indices 0..5, one down-day (index 2) tolerated`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261223-max-profit-buy-sell-stock-with-cooldown",
    title: "Maximum Profit From Unlimited Buy-Sell Transactions With a One-Day Post-Sale Cooldown",
    difficulty: "medium",
    topics: ["dynamic-programming"],
    problem:
      "Given daily prices, find the maximum profit from an unlimited number of buy/sell transactions (never holding more than one share at a time), with the rule that after selling a share you cannot buy again the very next day -- a one-day cooldown modeling settlement-style friction.",
    examples: [
      {
        input: "prices=[1,2,3,0,2]",
        output: "3",
        explanation:
          "Buy at day-index 0 (price 1), sell at day-index 1 (price 2) for profit 1, which forces a cooldown on day-index 2. Buy at day-index 3 (price 0), sell at day-index 4 (price 2) for profit 2. Total profit 1+2=3, which beats any single buy-sell pair alone.",
      },
    ],
    constraints: ["1 <= len(prices) <= 5000", "0 <= prices[i] <= 1000"],
    approach:
      "A state-machine DP tracking three running values per day: held (currently holding a share), sold_today (just sold today, entering cooldown), and resting (not holding, free to buy). The transitions are: held = max(previous held, previous resting - price) -- either keep holding, or buy today starting from a resting state; sold_today = previous held + price -- sell today's share; resting = max(previous resting, previous sold_today) -- stay resting, or roll out of yesterday's cooldown into resting today. The cooldown is enforced structurally rather than with an explicit counter: a buy can only originate from the 'resting' state, and 'resting' only becomes reachable from 'sold' one full day after the sale, never on the same day as the sale itself.",
    code: `def max_profit_with_cooldown(prices: list[float]) -> float:
    if not prices:
        return 0.0

    held = -prices[0]   # holding a share, bought as cheaply as possible so far
    sold_today = 0.0     # just sold today -- tomorrow is a forced cooldown
    resting = 0.0        # not holding, free to buy

    for price in prices[1:]:
        prev_held, prev_sold, prev_resting = held, sold_today, resting
        # buy only ever originates from 'resting' -- this is what
        # structurally enforces the one-day cooldown after a sale
        held = max(prev_held, prev_resting - price)
        sold_today = prev_held + price
        resting = max(prev_resting, prev_sold)

    return max(sold_today, resting)

print(max_profit_with_cooldown([1, 2, 3, 0, 2]))
# 3.0`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261223-markov-chain-steady-state-market-regime",
    title: "Steady-State Probability of a 3-State Market Regime Markov Chain",
    difficulty: "medium",
    topics: ["probability", "linear-algebra"],
    problem:
      "Given a Markov chain's row-stochastic transition matrix over 3 market regimes (low-vol, normal, crisis), compute the long-run steady-state probability of being in each regime, assuming the chain is irreducible and aperiodic.",
    examples: [
      {
        input:
          "P = [[0.90,0.09,0.01],[0.10,0.80,0.10],[0.05,0.25,0.70]] (rows = from-state, columns = to-state, order low-vol/normal/crisis)",
        output: "approximately [0.657, 0.264, 0.079]",
        explanation:
          "The steady-state vector pi solves pi = pi @ P subject to sum(pi) = 1 -- it is the left eigenvector of P for eigenvalue 1, normalized to sum to 1. Over a long horizon the chain spends about 65.7% of its time in low-vol, 26.4% in normal, and 7.9% in crisis, regardless of which regime it actually started in.",
      },
    ],
    constraints: ["3x3 row-stochastic matrix (each row sums to 1)", "chain is irreducible and aperiodic"],
    approach:
      "The steady-state distribution pi is defined by the fixed-point equation pi = pi @ P together with the constraint that pi's entries sum to 1. Rearranged, that is (P^T - I) @ pi^T = 0, a homogeneous linear system -- but that system is singular by construction, since any scalar multiple of a valid pi also satisfies it, so it cannot simply be inverted as-is. The standard fix: drop one of the homogeneous equations (they are redundant given the others) and replace it with the explicit normalization equation sum(pi) = 1, which makes the system square and non-singular and solvable with ordinary linear algebra. A useful independent check for a well-behaved chain is power iteration -- repeatedly multiply any starting distribution by P many times -- which converges to the same pi regardless of the starting point, just more slowly.",
    code: `import numpy as np

P = np.array([
    [0.90, 0.09, 0.01],
    [0.10, 0.80, 0.10],
    [0.05, 0.25, 0.70],
])
n = P.shape[0]

# (P^T - I) pi = 0, with the LAST row replaced by sum(pi) = 1 --
# the raw homogeneous system is singular, so this replacement is required
A = P.T - np.eye(n)
A[-1, :] = 1.0
b = np.zeros(n)
b[-1] = 1.0

pi = np.linalg.solve(A, b)
print(np.round(pi, 3))
# [0.657 0.264 0.079]

# sanity check via power iteration: converges to the same pi from ANY start
state = np.array([1.0, 0.0, 0.0])
for _ in range(200):
    state = state @ P
print(np.round(state, 3))
# [0.657 0.264 0.079] -- matches the direct solve`,
    language: "python",
    complexity: { time: "O(n^3) for the direct solve (trivial at n=3)", space: "O(n^2)" },
  },
  {
    id: "lc-20261223-design-price-time-priority-order-matching-engine",
    title: "Design a Single-Sided Limit Order Book With Price-Time Priority Matching",
    difficulty: "hard",
    topics: ["design", "heap"],
    problem:
      "Design a limit order book for one side only (resting sell orders), supporting add_sell_order(order_id, price, qty) to rest a new sell limit order, and match_buy(qty) to match an incoming market buy against resting sell orders in PRICE-TIME priority: the lowest resting price fills first, and within the same price, the earliest-resting order fills first. Return the list of (order_id, filled_qty, price) fills, partially filling an order when needed and leaving any remainder resting.",
    examples: [
      {
        input: "add_sell_order('A',101.0,100); add_sell_order('B',100.5,50); add_sell_order('C',100.5,30); match_buy(60)",
        output: "[('B',50,100.5), ('C',10,100.5)]",
        explanation:
          "100.5 is the best (lowest) resting ask price, so it fills entirely ahead of order A's 101.0, even though A was placed first overall -- price priority always wins over time priority. Within the tied 100.5 level, B arrived before C, so B fills completely (50 of the 60 shares) before C fills any of its own order (the remaining 10), leaving C resting with 20 shares still unfilled and A untouched.",
      },
    ],
    constraints: ["qty, price > 0", "order_ids are unique"],
    approach:
      "Price priority needs the best (lowest, for resting sell orders) price retrievable in O(log n) -- a min-heap keyed by price is the natural structure for that. Time priority within a single price level needs strict FIFO order, so each price level is itself a deque of orders rather than one order, and a new order arriving at an existing price level appends to the back of that level's deque. Matching repeatedly peeks the cheapest price on the heap, looks at the FRONT of that level's deque (the oldest order there), fills as much of the incoming quantity as that single order can supply, and only advances to the next order (or the next price level entirely) once the current order is fully filled or the incoming market order is fully satisfied. A price level whose deque has been fully drained gets popped off the heap immediately, so the heap never holds a stale, already-exhausted price level.",
    code: `import heapq
from collections import deque

class SellBook:
    def __init__(self) -> None:
        self.price_heap: list[float] = []     # min-heap of resting ask prices
        self.levels: dict[float, deque] = {}  # price -> FIFO deque of [order_id, qty]

    def add_sell_order(self, order_id: str, price: float, qty: int) -> None:
        if price not in self.levels:
            self.levels[price] = deque()
            heapq.heappush(self.price_heap, price)
        self.levels[price].append([order_id, qty])  # list, not tuple -- qty mutates in place

    def match_buy(self, qty: int) -> list[tuple[str, int, float]]:
        fills: list[tuple[str, int, float]] = []
        remaining = qty

        while remaining > 0 and self.price_heap:
            best_price = self.price_heap[0]   # lowest resting ask -- price priority first
            level = self.levels[best_price]

            if not level:
                heapq.heappop(self.price_heap)  # drained level -- discard, never stale
                continue

            order_id, resting_qty = level[0]    # oldest order at this price -- time priority
            fill_qty = min(remaining, resting_qty)
            fills.append((order_id, fill_qty, best_price))
            remaining -= fill_qty
            level[0][1] -= fill_qty
            if level[0][1] == 0:
                level.popleft()  # this order is fully filled, drop it from the queue

        return fills

book = SellBook()
book.add_sell_order("A", 101.0, 100)
book.add_sell_order("B", 100.5, 50)
book.add_sell_order("C", 100.5, 30)
print(book.match_buy(60))
# [('B', 50, 100.5), ('C', 10, 100.5)]`,
    language: "python",
    complexity: { time: "O(log n) amortized per price level touched, O(k log n) for k fills", space: "O(n)" },
  },
];
