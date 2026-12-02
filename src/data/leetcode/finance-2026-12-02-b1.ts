import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-02
// K largest resting order sizes under cancellations (heap with
// lazy deletion), the longest window where price stays within a
// fixed band (sliding window / two monotonic deques), max profit
// with at most K transactions and a flat per-trade fee (DP stock
// variant), the long-run stationary distribution of a two-regime
// Markov chain (probability / linear algebra), and a minimal
// price-time-priority limit order book matching engine (design).
// ============================================================

export const financeBatch20261202: LeetCodeProblem[] = [
  {
    id: "lc-20261202-k-largest-resting-orders-lazy-heap",
    title: "K Largest Resting Order Sizes, With Cancellations",
    difficulty: "medium",
    topics: ["heap", "lazy-deletion", "hash-map"],
    problem:
      "Design a tracker for a single symbol's resting orders that supports add_order(order_id, size), cancel_order(order_id), and k_largest(k), which returns the k largest currently-active order sizes (as (order_id, size) pairs, largest first). A cancelled order must never appear in a k_largest result.",
    examples: [
      {
        input: 'add_order(1, 100); add_order(2, 250); add_order(3, 80); cancel_order(2); k_largest(2)',
        output: "[(1, 100), (3, 80)]",
        explanation:
          "Order 2 (size 250) was cancelled, so despite being the largest order ever added it must not appear; the two largest ACTIVE orders are order 1 (100) and order 3 (80).",
      },
    ],
    constraints: ["up to 10^5 calls to add_order/cancel_order combined", "k <= number of currently active orders"],
    approach:
      "A max-heap keyed on size answers 'largest order' in O(log n), but a plain heap has no efficient way to remove an arbitrary cancelled order from the middle -- the standard fix is lazy deletion: cancel_order only records the cancellation in a hash set/dict, it never touches the heap directly. k_largest then pops from the heap as usual, but for each popped entry checks whether it's still active (present in the active map with a matching size); a stale, cancelled entry is simply discarded for good, while a still-active entry is both counted toward the answer AND pushed back onto the heap (since the order remains available for the NEXT query). Because every cancelled entry is permanently discarded the first time it's popped, each order contributes at most one wasted pop over its entire lifetime, keeping the amortized cost logarithmic despite cancellations.",
    code: `import heapq


class KLargestRestingOrders:
    def __init__(self) -> None:
        self.heap: list[tuple[int, int]] = []  # (-size, order_id) -- max-heap via negation
        self.active: dict[int, int] = {}  # order_id -> size, only while still resting

    def add_order(self, order_id: int, size: int) -> None:
        self.active[order_id] = size
        heapq.heappush(self.heap, (-size, order_id))

    def cancel_order(self, order_id: int) -> None:
        # lazy deletion: just forget it's active -- the heap entry is
        # cleaned up the first time k_largest happens to pop it
        self.active.pop(order_id, None)

    def k_largest(self, k: int) -> list[tuple[int, int]]:
        result: list[tuple[int, int]] = []
        to_restore: list[tuple[int, int]] = []

        while self.heap and len(result) < k:
            neg_size, order_id = heapq.heappop(self.heap)
            if self.active.get(order_id) == -neg_size:
                result.append((order_id, -neg_size))
                to_restore.append((neg_size, order_id))
            # else: stale/cancelled entry -- drop it permanently, do not push back

        for entry in to_restore:
            heapq.heappush(self.heap, entry)

        return result


tracker = KLargestRestingOrders()
tracker.add_order(1, 100)
tracker.add_order(2, 250)
tracker.add_order(3, 80)
tracker.cancel_order(2)
print(tracker.k_largest(2))
# [(1, 100), (3, 80)]`,
    language: "python",
    complexity: { time: "O(log n) amortized per call", space: "O(n)" },
  },
  {
    id: "lc-20261202-longest-window-price-band-two-deques",
    title: "Longest Window Where Price Stays Within a Fixed Band",
    difficulty: "medium",
    topics: ["sliding-window", "monotonic-deque"],
    problem:
      "Given a sequence of trade prices and a band width, find the length of the longest contiguous window in which the gap between the window's highest and lowest price never exceeds the band.",
    examples: [
      {
        input: "prices = [8, 2, 4, 7], band = 4",
        output: "2",
        explanation:
          "No window of length 3 or 4 keeps max-min <= 4 (e.g. [8,2,4] has a spread of 6), but several length-2 windows do, such as [2,4] (spread 2) and [4,7] (spread 3), so the answer is 2.",
      },
    ],
    constraints: ["1 <= prices.length <= 10^5", "0 <= prices[i] <= 10^9", "0 <= band"],
    approach:
      "Unlike a window that just needs a per-element threshold check, this one genuinely needs the window's running MAX and MIN, which is exactly what two monotonic deques are for: a decreasing deque tracks candidate maximums (anything smaller than the new price gets popped from the back before the new price is appended) and an increasing deque does the same for minimums. Slide the right pointer forward one step at a time; after each step, while the window's current max minus min exceeds the band, advance the left pointer and drop any deque entries that have fallen outside the window. Because each index is pushed and popped from each deque at most once, the whole scan is O(n) despite maintaining a live max and min at every step.",
    code: `from collections import deque


def longest_window_within_band(prices: list[int], band: int) -> int:
    max_deque: deque[int] = deque()  # indices, prices decreasing
    min_deque: deque[int] = deque()  # indices, prices increasing
    left = 0
    best = 0

    for right, price in enumerate(prices):
        while max_deque and prices[max_deque[-1]] <= price:
            max_deque.pop()
        max_deque.append(right)

        while min_deque and prices[min_deque[-1]] >= price:
            min_deque.pop()
        min_deque.append(right)

        while prices[max_deque[0]] - prices[min_deque[0]] > band:
            left += 1
            if max_deque[0] < left:
                max_deque.popleft()
            if min_deque[0] < left:
                min_deque.popleft()

        best = max(best, right - left + 1)

    return best


print(longest_window_within_band([8, 2, 4, 7], band=4))
# 2`,
    language: "python",
    complexity: { time: "O(n)", space: "O(n)" },
    leetcodeNumber: 1438,
  },
  {
    id: "lc-20261202-max-profit-k-transactions-with-fee",
    title: "Maximum Profit With At Most K Transactions and a Flat Per-Trade Fee",
    difficulty: "hard",
    topics: ["dynamic-programming"],
    problem:
      "Given daily prices, an integer k, and a flat fee charged on every completed round-trip trade, find the maximum total profit from at most k non-overlapping buy-then-sell transactions.",
    examples: [
      {
        input: "prices = [1, 5, 3, 8, 4, 9], k = 2, fee = 1",
        output: "10",
        explanation:
          "Buy at index 0 (price 1), sell at index 3 (price 8): profit 8 - 1 - 1(fee) = 6. Buy at index 4 (price 4), sell at index 5 (price 9): profit 9 - 4 - 1(fee) = 4. Total 10, which beats any other split into at most two trades.",
      },
    ],
    constraints: ["1 <= prices.length <= 1000", "0 <= k <= 100", "0 <= fee <= 10^4"],
    approach:
      "Track two rolling arrays sized k+1: buy[j] = the best profit-so-far position after having bought into your j-th transaction (a running max, since 'holding' is itself a max over all past buy days), and sell[j] = the best realized profit after COMPLETING j transactions. The transitions are buy[j] = max(buy[j], sell[j-1] - price) (start transaction j, paying today's price, funded by profit already locked in from j-1 completed trades) and sell[j] = max(sell[j], buy[j] + price - fee) (close transaction j today, selling at today's price and paying the fee once per completed round trip, not per leg). This is exactly Best Time to Buy and Sell Stock IV with the flat fee folded into the sell transition, and iterating j from 1 to k inside the price loop (in that order) is what lets sell[j-1] already reflect today's price when buy[j] uses it.",
    code: `def max_profit_k_transactions_with_fee(prices: list[int], k: int, fee: int) -> int:
    if not prices or k == 0:
        return 0

    buy = [float("-inf")] * (k + 1)
    sell = [0] * (k + 1)

    for price in prices:
        for j in range(1, k + 1):
            # start transaction j, funded by profit already banked from j-1
            buy[j] = max(buy[j], sell[j - 1] - price)
            # close transaction j today -- fee charged once per round trip
            sell[j] = max(sell[j], buy[j] + price - fee)

    return sell[k]


print(max_profit_k_transactions_with_fee([1, 5, 3, 8, 4, 9], k=2, fee=1))
# 10`,
    language: "python",
    complexity: { time: "O(n * k)", space: "O(k)" },
    leetcodeNumber: 188,
  },
  {
    id: "lc-20261202-two-regime-markov-stationary-distribution",
    title: "Long-Run Stationary Distribution of a Two-Regime Markov Chain",
    difficulty: "medium",
    topics: ["markov-chain", "linear-algebra", "math"],
    problem:
      "A simplified regime model has two states, Trending and Choppy, with a daily transition probability matrix P (P[i][j] is the probability of moving from state i to state j tomorrow). Compute the long-run stationary distribution pi, the row vector satisfying pi @ P == pi with pi summing to 1.",
    examples: [
      {
        input: "P = [[0.9, 0.1], [0.5, 0.5]]  (rows: Trending, Choppy)",
        output: "[0.8333, 0.1667]",
        explanation:
          "For a 2-state chain, detailed balance gives a one-line check: pi_trending * P[trending->choppy] must equal pi_choppy * P[choppy->trending], i.e. pi_trending * 0.1 = pi_choppy * 0.5, so pi_trending = 5 * pi_choppy; combined with pi_trending + pi_choppy = 1, that's pi_choppy = 1/6 and pi_trending = 5/6.",
      },
    ],
    constraints: ["P is a valid row-stochastic square matrix (each row sums to 1)", "the chain is irreducible and aperiodic"],
    approach:
      "pi @ P == pi is equivalent to (P^T - I) @ pi^T == 0 -- pi is a left null vector of (P - I), which only pins pi down to a scale factor, so you need one more equation to fix the normalization: sum(pi) == 1. Stack the n balance equations from (P^T - I) with that single normalization row into an (n+1) x n system and solve it with least squares (np.linalg.lstsq) instead of a square solve, since the balance equations alone are rank-deficient by exactly one dimension. This generalizes cleanly past two states; the 2-state case has a closed form (detailed balance) purely because reversibility is automatic for any 2-state chain, which is a useful sanity check but not a method that extends to three or more states.",
    code: `import numpy as np


def stationary_distribution(P: np.ndarray) -> np.ndarray:
    n = P.shape[0]
    # balance equations (P^T - I) pi = 0, plus one normalization row
    # summing pi to 1 -- together they pin down the otherwise scale-free
    # null-space solution
    A = np.vstack([P.T - np.eye(n), np.ones(n)])
    b = np.zeros(n + 1)
    b[-1] = 1.0

    pi, *_ = np.linalg.lstsq(A, b, rcond=None)
    return pi


P = np.array([[0.9, 0.1], [0.5, 0.5]])
print(np.round(stationary_distribution(P), 4))
# [0.8333 0.1667]`,
    language: "python",
    complexity: { time: "O(n^3) for the least-squares solve", space: "O(n^2)" },
  },
  {
    id: "lc-20261202-design-limit-order-book-matcher",
    title: "Design a Minimal Price-Time-Priority Limit Order Book Matcher",
    difficulty: "hard",
    topics: ["design", "heap", "greedy"],
    problem:
      "Design a single-symbol limit order book that supports add_order(order_id, side, price, size). An incoming buy order matches against resting sell orders priced at or below its price, cheapest resting price first; an incoming sell order matches against resting buy orders priced at or above its price, highest resting price first. At the same price level, orders match in arrival order (FIFO). Any unmatched remainder of an incoming order rests in the book. Return the list of trades (resting_order_id, incoming_order_id, price, size) produced by the call.",
    examples: [
      {
        input: 'add_order(1,"sell",101,50); add_order(2,"buy",101,30); add_order(3,"buy",102,25)',
        output: "call 2 -> [(1, 2, 101, 30)]; call 3 -> [(1, 3, 101, 20)], with order 3 resting 5 shares at 102",
        explanation:
          "Order 2 takes 30 of order 1's 50 resting shares at 101, leaving 20 resting. Order 3 (willing to pay up to 102) still matches the cheaper resting ask at 101 first (price priority), consuming the remaining 20; its last 5 shares find no resting ask left, so they rest in the book as a new bid at 102.",
      },
    ],
    constraints: ["up to 10^5 calls to add_order", "price and size are positive integers"],
    approach:
      "Keep two heaps: asks as a min-heap on (price, arrival_sequence, order_id, size) so the cheapest, then oldest, resting sell is always at the top; bids as a max-heap on (-price, arrival_sequence, order_id, size) for the symmetric reason. A tuple's natural ordering already encodes both price priority (first element) and, for ties, time priority (the monotonically increasing sequence number is the second element), so a plain heap gives FIFO-within-price for free without a separate per-price-level queue. Matching an incoming order is a loop: while there's remaining size and the best resting order on the opposite side crosses the incoming price, pop it, fill the smaller of the two remaining sizes, push back any leftover of the resting order, and record a trade; once nothing crosses (or the incoming order is fully filled), push whatever size remains of the incoming order onto its own side of the book.",
    code: `import heapq
import itertools


class LimitOrderBook:
    def __init__(self) -> None:
        self.asks: list[tuple[int, int, int, int]] = []  # (price, seq, order_id, size)
        self.bids: list[tuple[int, int, int, int]] = []  # (-price, seq, order_id, size)
        self._seq = itertools.count()

    def add_order(self, order_id: int, side: str, price: int, size: int) -> list[tuple[int, int, int, int]]:
        trades: list[tuple[int, int, int, int]] = []
        seq = next(self._seq)

        if side == "buy":
            while size > 0 and self.asks and self.asks[0][0] <= price:
                ask_price, ask_seq, ask_id, ask_size = heapq.heappop(self.asks)
                fill = min(size, ask_size)
                trades.append((ask_id, order_id, ask_price, fill))
                size -= fill
                ask_size -= fill
                if ask_size > 0:
                    heapq.heappush(self.asks, (ask_price, ask_seq, ask_id, ask_size))
            if size > 0:
                heapq.heappush(self.bids, (-price, seq, order_id, size))
        else:
            while size > 0 and self.bids and -self.bids[0][0] >= price:
                neg_bid_price, bid_seq, bid_id, bid_size = heapq.heappop(self.bids)
                fill = min(size, bid_size)
                trades.append((bid_id, order_id, -neg_bid_price, fill))
                size -= fill
                bid_size -= fill
                if bid_size > 0:
                    heapq.heappush(self.bids, (neg_bid_price, bid_seq, bid_id, bid_size))
            if size > 0:
                heapq.heappush(self.asks, (price, seq, order_id, size))

        return trades


book = LimitOrderBook()
book.add_order(1, "sell", 101, 50)
print(book.add_order(2, "buy", 101, 30))
# [(1, 2, 101, 30)]
print(book.add_order(3, "buy", 102, 25))
# [(1, 3, 101, 20)] -- then 5 shares of order 3 rest at 102`,
    language: "python",
    complexity: { time: "O(log n) amortized per add_order", space: "O(n)" },
  },
];
