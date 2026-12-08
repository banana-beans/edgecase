import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-08
// A two-heap streaming median tracker, a monotonic-deque sliding
// window bounding intraday price range, a state-machine DP for
// unlimited transactions under a flat round-trip fee, a Markov-chain
// DP for the probability of a consecutive up-day streak, and a
// lazy-deletion limit order book (design).
// ============================================================

export const financeBatch20261208: LeetCodeProblem[] = [
  {
    id: "lc-20261208-streaming-median-trade-price",
    title: "Streaming Median Trade Price Using Two Heaps",
    difficulty: "medium",
    topics: ["heap", "design"],
    problem:
      "Design a class that ingests trade prices one at a time and can report the current median trade price after each ingestion in O(log n) time. Implement add(price) -> None and median() -> float.",
    examples: [
      {
        input: "add(5); add(2); add(8); call median() after each add",
        output: "5, 3.5, 5",
        explanation:
          "After add(5): [5], median 5. After add(2): [2, 5] sorted, median is the average of the two middle values, (2+5)/2 = 3.5. After add(8): [2, 5, 8], median is the single middle value, 5.",
      },
    ],
    constraints: ["add is called up to 10^5 times", "prices are real numbers"],
    approach:
      "Maintain two heaps: a max-heap for the lower half of values and a min-heap for the upper half, keeping their sizes balanced (differ by at most 1). On add(), push into whichever heap the new price belongs to based on comparison with the max-heap's top, then rebalance by moving the top of whichever heap has grown too large over to the other -- each step is O(log n). median() reads off the top of one or both heaps in O(1): if sizes are equal, average the two tops; otherwise return the top of the larger heap. Python's heapq is min-heap only, so the max-heap is simulated by negating values on insert and read.",
    code: `import heapq


class StreamingMedian:
    def __init__(self) -> None:
        self.lower = []  # max-heap of the smaller half, stored negated
        self.upper = []  # min-heap of the larger half

    def add(self, price: float) -> None:
        if self.lower and price > -self.lower[0]:
            heapq.heappush(self.upper, price)
        else:
            heapq.heappush(self.lower, -price)

        # rebalance so sizes never differ by more than 1
        if len(self.lower) > len(self.upper) + 1:
            heapq.heappush(self.upper, -heapq.heappop(self.lower))
        elif len(self.upper) > len(self.lower):
            heapq.heappush(self.lower, -heapq.heappop(self.upper))

    def median(self) -> float:
        if len(self.lower) == len(self.upper):
            return (-self.lower[0] + self.upper[0]) / 2
        return float(-self.lower[0])


tracker = StreamingMedian()
for p in [5, 2, 8]:
    tracker.add(p)
    print(tracker.median())
# 5, 3.5, 5`,
    language: "python",
    complexity: { time: "O(log n) per add, O(1) per median", space: "O(n)" },
  },
  {
    id: "lc-20261208-longest-window-price-range-within-band",
    title: "Longest Window Where the Intraday Price Range Stays Within a Volatility Band",
    difficulty: "medium",
    topics: ["sliding-window", "monotonic-deque"],
    problem:
      "Given an array of intraday prices sampled at fixed intervals and an integer limit, find the length of the longest contiguous window where the difference between the window's maximum and minimum price is at most limit.",
    examples: [
      {
        input: "prices = [10, 12, 9, 15, 13], limit = 3",
        output: "3",
        explanation:
          "The window [10, 12, 9] (indices 0..2) has max 12, min 9, range 3 -- valid, length 3. Extending it to include 15 pushes the range to 6, which exceeds the limit. No other window reaches length 3 while staying within the band, so 3 is the answer.",
      },
    ],
    constraints: ["1 <= prices.length <= 10^5", "0 <= limit <= 10^9"],
    approach:
      "Use two monotonic deques tracking candidate maximums and minimums within the current window, plus a left pointer. As the right pointer advances, pop from the back of the max-deque any indices whose price is <= the new price (they can never be the window's max again while the new price is present) and symmetrically for the min-deque; then push the new index onto both. The window's current max and min are always at the front of each deque, readable in O(1). Whenever max - min exceeds limit, advance left by one, popping any deque fronts whose index has fallen out of the window. Because max - min is monotonically non-decreasing as the window grows with left fixed, shrinking from the left is always safe, and each index is pushed and popped from each deque at most once, giving O(n) total.",
    code: `from collections import deque


def longest_window_within_band(prices: list[int], limit: int) -> int:
    max_deque: deque[int] = deque()  # indices, prices decreasing front-to-back
    min_deque: deque[int] = deque()  # indices, prices increasing front-to-back
    left = 0
    best = 0

    for right, price in enumerate(prices):
        while max_deque and prices[max_deque[-1]] <= price:
            max_deque.pop()
        max_deque.append(right)

        while min_deque and prices[min_deque[-1]] >= price:
            min_deque.pop()
        min_deque.append(right)

        while prices[max_deque[0]] - prices[min_deque[0]] > limit:
            left += 1
            if max_deque[0] < left:
                max_deque.popleft()
            if min_deque[0] < left:
                min_deque.popleft()

        best = max(best, right - left + 1)

    return best


prices = [10, 12, 9, 15, 13]
print(longest_window_within_band(prices, limit=3))
# 3`,
    language: "python",
    complexity: { time: "O(n)", space: "O(n)" },
  },
  {
    id: "lc-20261208-max-profit-transaction-fee",
    title: "Maximum Profit With Unlimited Transactions and a Flat Fee Per Round Trip",
    difficulty: "medium",
    topics: ["dynamic-programming", "greedy"],
    problem:
      "Given daily prices and a flat brokerage fee charged once per completed buy-sell round trip (not per leg), find the maximum profit from any number of non-overlapping trades, holding at most one share at a time.",
    examples: [
      {
        input: "prices = [1, 3, 2, 8, 4, 9], fee = 2",
        output: "8",
        explanation:
          "Buy at 1, sell at 8: profit 7, minus the fee of 2, nets 5. Buy at 4, sell at 9: profit 5, minus the fee of 2, nets 3. Total: 5 + 3 = 8. No other combination of round trips beats this.",
      },
    ],
    constraints: ["1 <= prices.length <= 5 * 10^4", "0 <= fee <= 10^4"],
    approach:
      "Standard state-machine DP with two running values: cash (max profit if currently not holding a share) and hold (max profit if currently holding one). Transition day to day: cash = max(cash, hold + price - fee) -- sell today, with the flat fee folded entirely into this transition; hold = max(hold, cash - price) -- buy today. Charging the fee exactly once, on the sell leg, is what keeps a single round trip from being double- or half-counted across its two legs; initialize hold to -prices[0] (as if bought on day one) and cash to 0.",
    code: `def max_profit_with_fee(prices: list[int], fee: int) -> int:
    cash, hold = 0, -prices[0]  # cash: not holding; hold: holding one share
    for price in prices[1:]:
        cash = max(cash, hold + price - fee)  # sell today, pay the round-trip fee once
        hold = max(hold, cash - price)         # buy today
    return cash


prices = [1, 3, 2, 8, 4, 9]
print(max_profit_with_fee(prices, fee=2))
# 8`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261208-probability-streak-k-consecutive-up-days",
    title: "Probability of At Least One Streak of K Consecutive Up-Days in N Trading Days",
    difficulty: "hard",
    topics: ["probability", "dynamic-programming"],
    problem:
      "Each trading day is independently an 'up' day with probability p. Over N consecutive trading days, compute the probability that there is at least one streak of K or more consecutive up-days somewhere in the sequence.",
    examples: [
      {
        input: "p = 0.5, K = 2, N = 3",
        output: "0.375",
        explanation:
          "Of the 8 equally likely 3-day up/down sequences, exactly 3 contain a run of 2+ consecutive up-days: UUU, UUD, and DUU. 3/8 = 0.375.",
      },
    ],
    constraints: ["0 < p < 1", "1 <= K <= N <= 500"],
    approach:
      "Model the process as a Markov chain over states 0..K-1 representing the current consecutive up-streak length, plus one absorbing SUCCESS state entered the instant a streak would reach K. From state s, an up day (probability p) moves to state s+1, which is SUCCESS if s+1 equals K; a down day (probability 1-p) resets to state 0 regardless of s. Track the probability vector over the K non-absorbing states plus the cumulative absorbed-success probability, updating it for N steps -- O(N*K) time. This beats trying to directly count 'sequences containing a run of K' via inclusion-exclusion over all possible run positions, which gets combinatorially messy fast because overlapping candidate runs aren't independent events.",
    code: `def prob_streak_of_k_updays(p: float, K: int, N: int) -> float:
    # state[s] = probability of currently sitting at streak length s, not yet succeeded
    state = [0.0] * K
    state[0] = 1.0
    success = 0.0

    for _ in range(N):
        new_state = [0.0] * K
        for s in range(K):
            prob = state[s]
            if prob == 0.0:
                continue
            new_state[0] += prob * (1 - p)  # down day: streak resets to 0
            if s + 1 == K:
                success += prob * p          # up day hits K: absorbed into success
            else:
                new_state[s + 1] += prob * p  # up day: streak extends
        state = new_state

    return success


print(round(prob_streak_of_k_updays(p=0.5, K=2, N=3), 4))
# 0.375`,
    language: "python",
    complexity: { time: "O(N * K)", space: "O(K)" },
  },
  {
    id: "lc-20261208-design-limit-order-book-best-bid-ask",
    title: "Design a Limit Order Book Supporting Add, Cancel, and Best Bid/Ask in O(log n)",
    difficulty: "hard",
    topics: ["design", "heap", "hash-table"],
    problem:
      "Design a limit order book for a single symbol supporting: add_order(order_id, side, price, size) to add a resting limit order; cancel_order(order_id) to remove a resting order (orders can be canceled in any order, not just LIFO/FIFO); and best_bid() / best_ask() to return the highest resting buy price / lowest resting sell price currently in the book, or None if that side is empty.",
    examples: [
      {
        input:
          'add_order(1, "buy", 100, 10); add_order(2, "buy", 101, 5); add_order(3, "sell", 105, 8); best_bid(); best_ask(); cancel_order(2); best_bid()',
        output: "101, 105, then 100",
        explanation:
          "With orders 1 and 2 resting as bids, the best bid is the higher price, 101. The only ask is 105. After canceling order 2 (the 101 bid), the best bid falls to the next-highest resting bid, 100.",
      },
    ],
    constraints: ["up to 10^5 total calls across add_order/cancel_order/best_bid/best_ask"],
    approach:
      "Use two heaps -- a max-heap of (price, order_id) for bids and a min-heap of (price, order_id) for asks -- plus a hash set of canceled order ids. cancel_order() doesn't search the heap, which would be O(n); it just marks the id canceled in O(1). best_bid()/best_ask() lazily pop from the top of the relevant heap any entries whose order_id has been canceled, stopping at the first live entry -- the lazy-deletion pattern, needed because a binary heap has no efficient way to remove an arbitrary interior element. Each order is pushed once and popped at most once as garbage, so the amortized cost per operation stays O(log n) even though a single best_bid() call can occasionally pop several stale entries in a row.",
    code: `import heapq


class LimitOrderBook:
    def __init__(self) -> None:
        self.bids: list[tuple[float, int]] = []  # max-heap via negated price
        self.asks: list[tuple[float, int]] = []  # min-heap
        self.canceled: set[int] = set()

    def add_order(self, order_id: int, side: str, price: float, size: int) -> None:
        if side == "buy":
            heapq.heappush(self.bids, (-price, order_id))
        else:
            heapq.heappush(self.asks, (price, order_id))

    def cancel_order(self, order_id: int) -> None:
        # O(1): just mark it -- the heap lazily skips it later, never searched directly
        self.canceled.add(order_id)

    def best_bid(self):
        while self.bids and self.bids[0][1] in self.canceled:
            heapq.heappop(self.bids)
        return -self.bids[0][0] if self.bids else None

    def best_ask(self):
        while self.asks and self.asks[0][1] in self.canceled:
            heapq.heappop(self.asks)
        return self.asks[0][0] if self.asks else None


book = LimitOrderBook()
book.add_order(1, "buy", 100, 10)
book.add_order(2, "buy", 101, 5)
book.add_order(3, "sell", 105, 8)
print(book.best_bid(), book.best_ask())  # 101 105
book.cancel_order(2)
print(book.best_bid())  # 100`,
    language: "python",
    complexity: { time: "O(log n) amortized per operation", space: "O(n)" },
  },
];
