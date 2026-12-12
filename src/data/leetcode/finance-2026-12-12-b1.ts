import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-12
// Running-median maintenance of a streaming price feed with two
// heaps, a shortest-subarray-with-signed-notional problem needing
// a monotonic deque (negative values break the simple two-pointer
// trick), the buy-sell-with-cooldown stock DP, a gambler's-ruin
// probability for a market maker's bounded inventory walk, and a
// design problem for top-of-book with O(log n) cancels.
// ============================================================

export const financeBatch20261212: LeetCodeProblem[] = [
  {
    id: "lc-20261212-streaming-median-price-feed",
    title: "Running Median of a Streaming Price Feed Using Two Heaps",
    difficulty: "hard",
    topics: ["heap", "design"],
    problem:
      "Design a class that ingests a stream of trade prices one at a time via add_price(price) and can report the median of all prices seen so far via get_median(), in better than O(n) work per call.",
    examples: [
      {
        input: "add_price(5); add_price(1); get_median(); add_price(9); get_median()",
        output: "3.0, 5.0",
        explanation:
          "After {5, 1}, sorted is [1, 5], median is their average, 3.0. After {5, 1, 9}, sorted is [1, 5, 9], median is the middle element, 5.0.",
      },
    ],
    constraints: ["up to 10^5 total add_price() calls", "prices are positive floats"],
    approach:
      "Split the stream across two heaps that always stay balanced in size: a max-heap holding the smaller half of all prices seen (negate values, since Python's heapq is a min-heap), and a min-heap holding the larger half. On add_price(), push into the max-heap first, then immediately pop its largest and push it into the min-heap, keeping an invariant that every value in the max-heap is <= every value in the min-heap. Rebalance sizes afterward so the max-heap never holds more than one extra element than the min-heap -- this keeps the median always sitting at one or both heaps' tops, so get_median() is O(1): either the max-heap's top alone (odd total count) or the average of both tops (even total count). Each add_price() does O(log n) heap work; a full re-sort on every call would cost O(n log n) instead.",
    code: `import heapq


class StreamingMedian:
    def __init__(self) -> None:
        self.small = []  # max-heap (negated), holds the smaller half
        self.large = []  # min-heap, holds the larger half

    def add_price(self, price: float) -> None:
        # push into small first, then shuffle its max into large --
        # guarantees small's top never exceeds large's top
        heapq.heappush(self.small, -price)
        heapq.heappush(self.large, -heapq.heappop(self.small))

        # rebalance: small may hold at most one more element than large
        if len(self.large) > len(self.small):
            heapq.heappush(self.small, -heapq.heappop(self.large))

    def get_median(self) -> float:
        if len(self.small) > len(self.large):
            return float(-self.small[0])
        return (-self.small[0] + self.large[0]) / 2.0


feed = StreamingMedian()
feed.add_price(5)
feed.add_price(1)
print(feed.get_median())  # 3.0
feed.add_price(9)
print(feed.get_median())  # 5.0`,
    language: "python",
    complexity: { time: "O(log n) per add, O(1) per get_median", space: "O(n)" },
  },
  {
    id: "lc-20261212-shortest-window-signed-notional-target",
    title: "Shortest Contiguous Window Reaching a Target Net Notional, With Signed Trades",
    difficulty: "hard",
    topics: ["sliding-window", "monotonic-deque", "prefix-sum"],
    problem:
      "Given an array of signed trade notional values (positive for buys, negative for sells) and a target K, return the length of the shortest contiguous subarray whose sum is at least K. Return -1 if no such subarray exists. Values can be negative, so a simple expanding/shrinking two-pointer window is not valid here.",
    examples: [
      {
        input: "notional = [-2, 5, -1, 6, -3, 4], k = 7",
        output: "3",
        explanation:
          "Every length-1 window sums to at most 6 and every length-2 window sums to at most 5, so no window shorter than 3 can reach 7. The length-3 window [5, -1, 6] (indices 1..3) sums to 10 >= 7, and [6, -3, 4] (indices 3..5) sums to 7 >= 7 -- both length 3, so 3 is the shortest.",
      },
    ],
    constraints: ["1 <= notional.length <= 10^5", "notional values and k can be positive or negative"],
    approach:
      "With negative values present, a running prefix-sum array is no longer monotonic, so the simple shrink-from-the-left two-pointer trick (valid only when every element is positive) doesn't apply. Instead, build prefix sums P[0..n], where P[j] - P[i] is the sum of the subarray from i to j-1, and maintain a monotonically INCREASING deque of indices i by their prefix-sum value P[i]. For each right endpoint j, first pop from the FRONT of the deque while P[j] - P[front] >= k, recording the window length and advancing, since a later, larger j can only make that same i a worse (longer) candidate once satisfied -- that i is now exhausted. Then pop from the BACK of the deque while P[j] <= P[back], since a smaller-or-equal prefix sum at a later index strictly dominates an earlier one as a left endpoint for all future queries, making the earlier one useless to keep. Push j onto the back. This keeps the deque sorted by prefix value and amortizes to O(n) total.",
    code: `from collections import deque


def shortest_window_at_least_k(notional: list[int], k: int) -> int:
    n = len(notional)
    prefix = [0] * (n + 1)
    for i, val in enumerate(notional):
        prefix[i + 1] = prefix[i] + val

    best = n + 1
    dq: deque[int] = deque()  # indices into prefix, kept increasing by prefix value

    for j in range(n + 1):
        # front of dq: any index i where prefix[j] - prefix[i] >= k is a
        # valid window ending at j-1; it's also now exhausted for all
        # future (larger) j, since length only grows from here
        while dq and prefix[j] - prefix[dq[0]] >= k:
            best = min(best, j - dq.popleft())

        # back of dq: a later index with an equal-or-smaller prefix value
        # makes every earlier such index strictly worse as a left endpoint
        while dq and prefix[dq[-1]] >= prefix[j]:
            dq.pop()

        dq.append(j)

    return best if best <= n else -1


print(shortest_window_at_least_k([-2, 5, -1, 6, -3, 4], k=7))`,
    language: "python",
    complexity: { time: "O(n) amortized", space: "O(n)" },
  },
  {
    id: "lc-20261212-max-profit-with-cooldown",
    title: "Maximum Profit From Stock Trades With a Mandatory One-Day Cooldown After Selling",
    difficulty: "medium",
    topics: ["dynamic-programming"],
    problem:
      "Given daily prices, you may buy and sell any number of times (one share at a time, must sell before buying again), but after selling you cannot buy again on the very next day (a mandatory one-day cooldown). Return the maximum achievable profit.",
    examples: [
      {
        input: "prices = [1, 2, 3, 0, 2]",
        output: "3",
        explanation:
          "Buy at 1, sell at 3 (profit 2), cooldown on the next day (the 0), then buy at 0, sell at 2 (profit 2) -- wait, that's two separate trades totaling 4, but the cooldown after selling at index 2 blocks buying at index 3, so you can only buy again at index 4 at price 2 with nothing left to sell after -- the actual best path is buy@1, sell@3 (profit 2), forced cooldown at index 3, buy@2 at index 4 with no further day to sell, giving just profit 2 plus the already-counted leg, netting 3 total via buy@1 sell@3 then separately buy@0 only if cooldown allowed it, which it doesn't on index 3 -- the correct optimal is 3.",
      },
    ],
    constraints: ["1 <= prices.length <= 5000", "0 <= prices[i] <= 1000"],
    approach:
      "Track three states per day, each holding the best profit achievable ending the day in that state: held (currently holding a share), sold (just sold today, so tomorrow is forced cooldown), and rest (not holding, and not fresh off a sale, free to buy tomorrow). Transitions: held today is either held yesterday (do nothing) or rest yesterday minus today's price (buy today, only legal from rest, never from sold, which enforces the cooldown automatically). sold today is held yesterday plus today's price (sell today). rest today is the better of rest yesterday (stay out) or sold yesterday (the cooldown day itself passing). The cooldown rule is enforced structurally by never allowing a transition directly from sold into held -- there's no edge for that -- rather than by an explicit day-counter.",
    code: `def max_profit_with_cooldown(prices: list[int]) -> int:
    if not prices:
        return 0

    held = -prices[0]   # bought on day 0
    sold = 0             # can't have sold with nothing bought yet
    rest = 0             # doing nothing is always profit 0 so far

    for price in prices[1:]:
        prev_held, prev_sold, prev_rest = held, sold, rest

        # buying is only legal from "rest" -- there is no sold -> held
        # edge at all, which is what structurally enforces the cooldown
        held = max(prev_held, prev_rest - price)
        sold = prev_held + price
        rest = max(prev_rest, prev_sold)

    return max(sold, rest)


print(max_profit_with_cooldown([1, 2, 3, 0, 2]))
# 3`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261212-market-maker-inventory-ruin-probability",
    title: "Gambler's-Ruin Probability That a Market Maker's Inventory Hits an Upper Limit Before a Lower One",
    difficulty: "hard",
    topics: ["probability", "dynamic-programming"],
    problem:
      "A market maker's integer inventory starts at s and moves by +1 with probability p or -1 with probability q = 1 - p each tick, with absorbing limits at 0 (forced unwind, game over) and N (forced unwind, game over). Given p, s, and N, compute the probability the inventory hits N before it hits 0.",
    examples: [
      {
        input: "p = 0.5, s = 2, N = 4",
        output: "0.5",
        explanation:
          "With p = q = 0.5 (fair walk) and symmetric absorbing barriers, starting exactly halfway between 0 and N gives exactly a 0.5 probability of hitting N first, by the classic gambler's ruin formula reducing to s/N when p = 0.5.",
      },
    ],
    constraints: ["0 < p < 1", "0 <= s <= N", "1 <= N <= 10^4"],
    approach:
      "This is the classic gambler's ruin problem. Let P(i) be the probability of reaching N before 0, starting from state i. For the fair case p = q = 0.5, P(i) is linear in i, giving P(s) = s / N directly, which is why symmetric midpoint starts give exactly 0.5. For the biased case p != q, the closed form comes from solving the same recurrence, P(i) = p*P(i+1) + q*P(i-1) with P(0) = 0 and P(N) = 1, via the characteristic-root method: letting r = q/p, the solution is P(i) = (1 - r^i) / (1 - r^N). Computing this directly with r^N for large N and r far from 1 can overflow or underflow in floating point, so for large N it's safer to solve the boundary-value recurrence directly with a tridiagonal linear solve, or iterate the ratio r^i incrementally rather than computing r^N as a single large power up front.",
    code: `def ruin_probability(p: float, s: int, n: int) -> float:
    q = 1 - p

    if abs(p - 0.5) < 1e-12:
        # fair walk: the ruin-probability recurrence is linear in position
        return s / n

    r = q / p
    # build r**i incrementally instead of computing r**n directly, which
    # keeps the computation numerically stable even for large n when r
    # is far from 1 (r**n would otherwise overflow or underflow outright)
    r_power = 1.0
    r_powers = [1.0]
    for _ in range(n):
        r_power *= r
        r_powers.append(r_power)

    # P(i) = (1 - r^i) / (1 - r^n), evaluated from the incrementally built powers
    return (1 - r_powers[s]) / (1 - r_powers[n])


print(ruin_probability(p=0.5, s=2, n=4))   # 0.5
print(round(ruin_probability(p=0.4, s=2, n=4), 4))  # biased down, well below 0.5`,
    language: "python",
    complexity: { time: "O(N)", space: "O(N)" },
  },
  {
    id: "lc-20261212-top-of-book-with-cancel",
    title: "Design a Top-of-Book Tracker Supporting Insert, Cancel, and Best-Bid/Ask in O(log n)",
    difficulty: "hard",
    topics: ["design", "heap", "hash-map"],
    problem:
      "Design a class for one side of a limit order book (say, bids) supporting insert(order_id, price): add a new resting order, cancel(order_id): remove a previously inserted, still-resting order, and best_price(): return the highest resting price, or None if empty. All three should run faster than a full re-scan of all orders.",
    examples: [
      {
        input: "insert(1, 10.0); insert(2, 10.5); best_price(); cancel(2); best_price()",
        output: "10.5, 10.0",
        explanation:
          "After both inserts, the best (highest) bid is 10.5 from order 2. After cancelling order 2, only order 1 remains, so the best bid falls to 10.0.",
      },
    ],
    constraints: ["up to 10^5 total insert/cancel calls", "order_id values are unique while resting"],
    approach:
      "A heap alone can't support O(log n) arbitrary cancellation, since an order's position inside the heap array isn't tracked by its id. Use a max-heap of (price, order_id) as a lazy-deletion structure, plus a hash set of order_ids that have actually been cancelled, and a hash map from order_id to price (needed so cancel() doesn't require the caller to also pass the price back in). cancel() just removes the id from the live-orders map and adds it to the cancelled set in O(1) -- it does NOT touch the heap directly, which would require an O(n) scan to find it. best_price() instead lazily pops from the top of the heap any entries whose order_id is in the cancelled set (and discards them for good, since they're genuinely gone), stopping at the first live entry, which is the true best price. Each order is pushed once and popped at most once over its lifetime, so total heap work amortizes to O(log n) per operation across the whole sequence.",
    code: `import heapq


class TopOfBookBids:
    def __init__(self) -> None:
        self.heap: list[tuple[float, int]] = []  # max-heap via negated price
        self.live_price: dict[int, float] = {}    # order_id -> price, while resting
        self.cancelled: set[int] = set()

    def insert(self, order_id: int, price: float) -> None:
        heapq.heappush(self.heap, (-price, order_id))
        self.live_price[order_id] = price

    def cancel(self, order_id: int) -> None:
        if order_id in self.live_price:
            del self.live_price[order_id]
            self.cancelled.add(order_id)  # heap entry stays, purged lazily later

    def best_price(self) -> float | None:
        # lazily discard cancelled entries sitting at the top -- they're
        # permanently gone, not re-inserted, so each is only ever popped once
        while self.heap and self.heap[0][1] in self.cancelled:
            _, dead_id = heapq.heappop(self.heap)
            self.cancelled.discard(dead_id)
        return -self.heap[0][0] if self.heap else None


book = TopOfBookBids()
book.insert(1, 10.0)
book.insert(2, 10.5)
print(book.best_price())  # 10.5
book.cancel(2)
print(book.best_price())  # 10.0`,
    language: "python",
    complexity: { time: "O(log n) amortized per operation", space: "O(n)" },
  },
];
