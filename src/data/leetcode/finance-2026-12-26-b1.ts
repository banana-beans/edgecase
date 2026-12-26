import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-26
// A top-K streaming returns tracker backed by a capped min-heap, a
// monotonic-deque sliding window for the longest spread-compliant
// price window, the at-most-K-transactions stock DP generalized
// beyond the single/unlimited-transaction special cases, a gambler's
// ruin probability derivation with a closed form and a simulation
// check, and a price-time-priority limit order matching engine.
// ============================================================

export const financeBatch20261226: LeetCodeProblem[] = [
  {
    id: "lc-20261226-top-k-largest-returns-streaming-min-heap",
    title: "Top-K Largest Daily Returns Seen So Far From a Streaming Returns Feed Using a Min-Heap",
    difficulty: "medium",
    topics: ["heap"],
    problem:
      "Design a class that processes a stream of daily returns one at a time via add(value) and reports the K largest returns seen so far, in any order, via top_k(), for a fixed K supplied at construction.",
    examples: [
      {
        input: "k=3; add(0.01); add(0.05); add(-0.02); add(0.03); top_k()",
        output: "[0.05, 0.03, 0.01]",
        explanation:
          "After the four adds, the returns seen are 0.01, 0.05, -0.02, 0.03. The 3 largest are 0.05, 0.03, and 0.01 -- -0.02 is excluded as the smallest of the four.",
      },
    ],
    constraints: [
      "up to 10^5 add calls",
      "1 <= k",
      "k may exceed the number of values added so far, in which case top_k returns everything seen",
    ],
    approach:
      "Maintain a min-heap capped at size k. On each add, push the new value; if the heap's size exceeds k, pop the minimum -- that pop is always safe, because anything smaller than the current k-th largest value can never belong to the true top-k no matter what arrives later. The heap's root is therefore always the smallest member of the current top-k, which is exactly the implicit threshold the next arrival gets compared against by the push-then-maybe-pop sequence. This turns an operation that would naively need re-sorting the whole stream on every query into O(log k) work per add and O(k log k) to materialize a sorted top-k, independent of how many values have streamed in total.",
    code: `import heapq

class TopKReturns:
    def __init__(self, k: int) -> None:
        self.k = k
        self.heap: list[float] = []  # min-heap, capped at size k

    def add(self, value: float) -> None:
        heapq.heappush(self.heap, value)
        if len(self.heap) > self.k:
            heapq.heappop(self.heap)  # safe: smaller than the true k-th largest

    def top_k(self) -> list[float]:
        return sorted(self.heap, reverse=True)

tracker = TopKReturns(k=3)
for r in [0.01, 0.05, -0.02, 0.03]:
    tracker.add(r)
print(tracker.top_k())  # [0.05, 0.03, 0.01]`,
    language: "python",
    complexity: { time: "O(log k) per add, O(k log k) per top_k", space: "O(k)" },
  },
  {
    id: "lc-20261226-longest-window-price-spread-within-band-monotonic-deque",
    title: "Longest Contiguous Window Where the High-Minus-Low Price Spread Stays Within a Volatility Band",
    difficulty: "hard",
    topics: ["sliding-window", "monotonic-deque"],
    problem:
      "Given an array of daily prices and a maximum allowed spread, find the length of the longest contiguous window where (max price in window) minus (min price in window) does not exceed the spread.",
    examples: [
      {
        input: "prices=[8,2,4,7], limit=4",
        output: "2",
        explanation:
          "The window [4,7] (indices 2..3) has spread 7-4=3, within the limit of 4, giving length 2. Any longer window includes either 2 or 8 and pushes the spread past 4 -- e.g. [2,4,7] has spread 7-2=5.",
      },
    ],
    constraints: ["1 <= len(prices) <= 10^5", "prices[i] >= 0", "limit >= 0"],
    approach:
      "A plain running max/min can't shrink correctly, because removing the left element might remove the very value that was the window's max or min, forcing a rescan of the whole window to find the new one -- that is where a naive approach degrades to O(n^2). The fix is two monotonic deques of indices: one tracking max candidates in decreasing price order, one tracking min candidates in increasing price order. Before pushing a new index on the right, pop from the back of each deque anything the new price makes irrelevant -- a max-deque entry with a smaller price can never be the max again once something bigger has arrived, and symmetrically for the min-deque. The window's current max and min are then always just the FRONT of each deque, read in O(1), and whenever front-max minus front-min exceeds the limit, shrink from the left, popping an index from the front of either deque exactly when that index falls out of the window.",
    code: `from collections import deque

def longest_window_within_spread(prices: list[int], limit: int) -> int:
    max_deque: deque[int] = deque()  # indices, prices decreasing front-to-back
    min_deque: deque[int] = deque()  # indices, prices increasing front-to-back
    left = 0
    best = 0

    for right, price in enumerate(prices):
        # maintain monotonic invariants: drop anything the new price makes
        # irrelevant as a future max/min candidate
        while max_deque and prices[max_deque[-1]] <= price:
            max_deque.pop()
        max_deque.append(right)

        while min_deque and prices[min_deque[-1]] >= price:
            min_deque.pop()
        min_deque.append(right)

        # shrink from the left while the window's spread exceeds the limit --
        # the current max/min are always the deques' front elements
        while prices[max_deque[0]] - prices[min_deque[0]] > limit:
            if max_deque[0] == left:
                max_deque.popleft()
            if min_deque[0] == left:
                min_deque.popleft()
            left += 1

        best = max(best, right - left + 1)

    return best

print(longest_window_within_spread([8, 2, 4, 7], limit=4))
# 2 -- the window [4, 7]`,
    language: "python",
    complexity: {
      time: "O(n) amortized -- each index enters and leaves each deque at most once",
      space: "O(n)",
    },
  },
  {
    id: "lc-20261226-max-profit-at-most-k-transactions",
    title: "Maximum Profit From At Most K Buy-Sell Transactions",
    difficulty: "hard",
    topics: ["dynamic-programming"],
    problem:
      "Given daily prices and an integer k, find the maximum profit from at most k buy/sell transactions (one share position at a time, must sell before buying again).",
    examples: [
      {
        input: "prices=[3,2,6,5,0,3], k=2",
        output: "7",
        explanation:
          "Buy at 2 (day 1), sell at 6 (day 2) for profit 4. Buy at 0 (day 4), sell at 3 (day 5) for profit 3. Total 7, using exactly 2 of the allowed transactions.",
      },
    ],
    constraints: ["0 <= k <= 100", "1 <= len(prices) <= 1000", "0 <= prices[i] <= 1000"],
    approach:
      "Track two DP arrays indexed by transaction number j from 1 to k: hold[j] is the best profit so far while holding a share bought as the j-th transaction, and cash[j] is the best profit so far having completed exactly j transactions and sitting flat. hold[j] = max(hold[j], cash[j-1] - price) -- either keep holding from before, or buy today funded by having just finished transaction j-1; cash[j] = max(cash[j], hold[j] + price) -- either stay flat from before, or sell today's j-th holding. Processing j in increasing order within the same day uses cash[j-1] already updated THAT day, which is intentional: it lets the recurrence model buying and selling on the same day correctly, with no separate same-day special case. When k is large enough that 2k exceeds the number of days, transactions are never actually the binding constraint, so it is worth special-casing k at least n // 2 to the unlimited-transactions greedy -- summing every positive day-over-day move -- rather than paying the full O(n*k) DP for no reason.",
    code: `def max_profit_k_transactions(prices: list[int], k: int) -> int:
    n = len(prices)
    if n < 2 or k == 0:
        return 0

    # unlimited transactions are effectively free once k >= n // 2 --
    # skip the O(n*k) DP entirely in that case
    if k >= n // 2:
        return sum(max(prices[i + 1] - prices[i], 0) for i in range(n - 1))

    hold = [float("-inf")] * (k + 1)
    cash = [0] * (k + 1)

    for price in prices:
        for j in range(1, k + 1):
            # cash[j - 1] is already updated for TODAY, allowing a same-day
            # buy funded by a same-day sell from the previous transaction
            hold[j] = max(hold[j], cash[j - 1] - price)
            cash[j] = max(cash[j], hold[j] + price)

    return cash[k]

print(max_profit_k_transactions([3, 2, 6, 5, 0, 3], k=2))
# 7`,
    language: "python",
    complexity: { time: "O(n*k), or O(n) when k >= n // 2 via the greedy shortcut", space: "O(k)" },
  },
  {
    id: "lc-20261226-gamblers-ruin-probability-reach-target-before-bust",
    title: "Gambler's Ruin: Probability of Reaching a Target Bankroll Before Going Bust",
    difficulty: "medium",
    topics: ["probability"],
    problem:
      "A trader starts with i dollars (integer), wins each $1 bet independently with probability p, and stops either at 0 (bust) or at N dollars (target). Compute the probability of reaching N before 0, as a function of i, N, and p, and verify it against a direct simulation.",
    examples: [
      {
        input: "i=5, N=10, p=0.5",
        output: "0.5",
        explanation:
          "At p=0.5 (a fair game), the classic gambler's ruin result reduces to the simple linear form i/N, so starting at half the target gives exactly a 50% chance of reaching it before busting.",
      },
    ],
    constraints: ["0 <= i <= N", "0 < p < 1", "N is a positive integer"],
    approach:
      "Let P(i) be the probability of reaching N before 0 starting from i dollars. Conditioning on the first bet gives the recurrence P(i) = p * P(i+1) + (1-p) * P(i-1), with boundary conditions P(0) = 0 and P(N) = 1 -- the state only needs the current bankroll, not how you got there, which is what makes this a clean one-dimensional Markov chain rather than something path-dependent. For p != 0.5, solving the recurrence gives the closed form P(i) = (1 - r^i) / (1 - r^N), where r = (1-p)/p; at the fair-game edge case p=0.5 the recurrence degenerates (r=1) and the closed form reduces to the simple linear P(i) = i/N instead. The qualitative fact worth internalizing cold: even a small edge, p slightly above 0.5, makes the ruin probability shrink exponentially fast as the starting bankroll grows, while at exactly p=0.5 ruin probability only shrinks linearly in bankroll -- the mathematical reason a small, genuine edge is enormously more bankroll-efficient than no edge at all, and why gambler's ruin shows up constantly in position-sizing intuition.",
    code: `import numpy as np

def ruin_closed_form(i: int, N: int, p: float) -> float:
    if abs(p - 0.5) < 1e-12:
        return i / N  # fair game: ruin probability is linear in bankroll
    r = (1 - p) / p
    return (1 - r ** i) / (1 - r ** N)

def ruin_simulation(i: int, N: int, p: float, trials: int = 50_000) -> float:
    rng = np.random.default_rng(0)
    reached_target = 0
    for _ in range(trials):
        bankroll = i
        while 0 < bankroll < N:
            bankroll += 1 if rng.random() < p else -1
        reached_target += (bankroll == N)
    return reached_target / trials

print(ruin_closed_form(5, 10, 0.5))        # 0.5
print(ruin_simulation(5, 10, 0.5))         # close to 0.5

print(ruin_closed_form(5, 10, 0.52))       # slightly above 0.5 -- a small edge helps
print(ruin_closed_form(5, 100, 0.52))      # much closer to 1 -- the edge compounds fast with more room to run`,
    language: "python",
    complexity: { time: "O(1) for the closed form, O(trials * (N-i)) for the simulation", space: "O(1)" },
  },
  {
    id: "lc-20261226-design-price-time-priority-limit-order-matcher",
    title: "Design a Limit Order Matching Engine With Price-Time Priority for a Single Symbol",
    difficulty: "hard",
    topics: ["design", "heap"],
    problem:
      "Design a class for a single symbol's limit order book supporting add_buy(order_id, price, quantity) and add_sell(order_id, price, quantity). Each new order immediately matches against the best resting orders on the opposite side while price allows (buy price >= sell price), filling at the RESTING order's price, in price-then-time priority, leaving any unfilled remainder resting in the book. Return the list of fills produced by each call.",
    examples: [
      {
        input: "add_sell('s1', 101, 50); add_sell('s2', 100, 30); add_buy('b1', 101, 60)",
        output: "[('s2', 'b1', 100, 30), ('s1', 'b1', 101, 30)]",
        explanation:
          "b1 wants to buy 60 shares at up to 101. The best (lowest) resting sell is s2 at 100 for 30 shares, which fills first and fully, at s2's price of 100. b1 still needs 30 more, which fills against s1 at 101 for the remaining 30, exactly using up b1's full quantity with nothing left resting.",
      },
    ],
    constraints: [
      "prices and quantities are positive integers",
      "order_ids are unique strings",
      "an order_id is never reused across calls",
    ],
    approach:
      "Price-time priority means: among resting orders on one side, the best price wins first (lowest ask for sells, highest bid for buys), and among orders at the same price, the earliest-submitted wins -- so each side of the book is naturally a priority queue ordered by (price, arrival sequence), which a heap gives directly by pushing (price, sequence_number, order) tuples, negating price for the buy side since Python's heapq is a min-heap and buys want the highest price to pop first. An incoming order repeatedly peeks at the best resting order on the opposite side; while that resting price is still acceptable to the incoming order (incoming buy price >= resting ask, or incoming sell price <= resting bid) and the incoming order still has quantity left, match the smaller of the two remaining quantities at the RESTING order's price, since the resting side earned price priority by being willing to wait, record the fill, and either pop the resting order if it is now fully filled or leave its remaining quantity in place. Whatever quantity the incoming order has left once no acceptable resting order remains gets pushed onto its own side's heap as a new resting order.",
    code: `import heapq
import itertools

class OrderMatcher:
    def __init__(self) -> None:
        self.sells: list[tuple[int, int, str, int]] = []  # min-heap: (price, seq, id, qty)
        self.buys: list[tuple[int, int, str, int]] = []   # min-heap on (-price, seq) for highest-price-first
        self._seq = itertools.count()

    def add_buy(self, order_id: str, price: int, quantity: int):
        return self._add(order_id, price, quantity, is_buy=True)

    def add_sell(self, order_id: str, price: int, quantity: int):
        return self._add(order_id, price, quantity, is_buy=False)

    def _add(self, order_id: str, price: int, quantity: int, is_buy: bool):
        fills = []
        resting_side = self.sells if is_buy else self.buys

        while quantity > 0 and resting_side:
            # peek at the best resting order on the opposite side
            best_price, seq, best_id, best_qty = resting_side[0]
            resting_price = best_price if is_buy else -best_price
            if (is_buy and price < resting_price) or (not is_buy and price > resting_price):
                break  # no acceptable resting price left -- stop matching

            matched = min(quantity, best_qty)
            fills.append((best_id, order_id, resting_price, matched))
            quantity -= matched
            remaining = best_qty - matched
            heapq.heappop(resting_side)
            if remaining > 0:
                heapq.heappush(resting_side, (best_price, seq, best_id, remaining))

        if quantity > 0:
            own_side = self.buys if is_buy else self.sells
            key_price = -price if is_buy else price
            heapq.heappush(own_side, (key_price, next(self._seq), order_id, quantity))

        return fills

book = OrderMatcher()
book.add_sell("s1", 101, 50)
book.add_sell("s2", 100, 30)
print(book.add_buy("b1", 101, 60))
# [('s2', 'b1', 100, 30), ('s1', 'b1', 101, 30)]`,
    language: "python",
    complexity: { time: "O(log n) per matched or resting order, n = resting orders on that side", space: "O(n)" },
  },
];
