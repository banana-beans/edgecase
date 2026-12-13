import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-13
// A bounded max-heap for k-closest-trades, a monotonic-deque
// sliding window capping rolling high-low range, the classic
// flat-fee stock DP, an absorbing-Markov-chain expected value
// for consecutive winning trades, and a design problem for an
// aggregated price-level depth ladder with O(log n) top-N query.
// ============================================================

export const financeBatch20261213: LeetCodeProblem[] = [
  {
    id: "lc-20261213-k-closest-trades-to-reference-price",
    title: "K Trade Prices Closest to a Reference Price Using a Bounded Max-Heap",
    difficulty: "medium",
    topics: ["heap"],
    problem:
      "Given an array of executed trade prices and a reference price ref, return the k prices closest to ref (ties broken by the smaller price), without fully sorting the array.",
    examples: [
      {
        input: "prices = [10.0, 10.5, 9.8, 11.2, 10.1], ref = 10.0, k = 3",
        output: "[9.8, 10.0, 10.1]",
        explanation:
          "Distances from 10.0 are 0, 0.5, 0.2, 1.2, 0.1. The three smallest distances belong to 10.0 (0), 10.1 (0.1), and 9.8 (0.2), sorted ascending by price for the output.",
      },
    ],
    constraints: ["1 <= prices.length <= 10^5", "1 <= k <= prices.length"],
    approach:
      "Maintain a max-heap of size k keyed by (distance from ref, negated so the largest distance sits on top). Push each price's (distance, price) pair; whenever the heap exceeds size k, pop the top -- the current worst (largest-distance) element -- so the heap always holds the k best candidates seen so far. This is O(n log k) rather than O(n log n) from a full sort, which matters when k is much smaller than n. At the end, drain the heap and sort just those k elements by price for a clean, deterministic output order.",
    code: `import heapq


def k_closest_trades(prices: list[float], ref: float, k: int) -> list[float]:
    heap: list[tuple[float, float]] = []  # max-heap via negated distance

    for price in prices:
        dist = abs(price - ref)
        # push negated distance so heapq's min-heap behaves like a max-heap on distance
        heapq.heappush(heap, (-dist, -price))
        if len(heap) > k:
            heapq.heappop(heap)  # evict the current worst (largest-distance) candidate

    closest = [-price for _, price in heap]
    closest.sort()
    return closest


print(k_closest_trades([10.0, 10.5, 9.8, 11.2, 10.1], ref=10.0, k=3))
# [9.8, 10.0, 10.1]`,
    language: "python",
    complexity: { time: "O(n log k)", space: "O(k)" },
  },
  {
    id: "lc-20261213-longest-window-capped-range",
    title: "Longest Contiguous Window Where the Rolling High-Low Range Stays Under a Cap",
    difficulty: "hard",
    topics: ["sliding-window", "monotonic-deque"],
    problem:
      "Given daily prices, find the length of the longest contiguous window where (max price in the window - min price in the window) is strictly less than a given cap. This is a proxy for 'the longest stretch where realized range stayed contained.'",
    examples: [
      {
        input: "prices = [5, 6, 7, 8, 4, 5, 6], cap = 3",
        output: "3",
        explanation:
          "Window [6, 7, 8] has range 2 (< 3), length 3. Including the leading 5 gives [5,6,7,8] with range 3, which is not strictly less than 3, so that 4-window doesn't qualify. The best valid window has length 3.",
      },
    ],
    constraints: ["1 <= prices.length <= 10^5"],
    approach:
      "A classic two-pointer sliding window needs O(1) access to the current window's max and min as the window grows and shrinks -- a plain variable can't do that cheaply when old elements leave from the left. Maintain two monotonic deques of indices: one decreasing (front is always the max of the current window) and one increasing (front is always the min). Expand the right pointer, pushing the new index onto both deques after popping any now-dominated entries from their backs. While the window's max minus min is >= cap, shrink from the left, popping any deque fronts that match the index leaving. Track the best window length seen. Each index enters and leaves each deque at most once, so the whole scan is O(n) amortized.",
    code: `from collections import deque


def longest_window_capped_range(prices: list[int], cap: int) -> int:
    max_dq: deque[int] = deque()  # indices, decreasing by price -- front is window max
    min_dq: deque[int] = deque()  # indices, increasing by price -- front is window min

    left = 0
    best = 0

    for right, price in enumerate(prices):
        while max_dq and prices[max_dq[-1]] <= price:
            max_dq.pop()
        max_dq.append(right)

        while min_dq and prices[min_dq[-1]] >= price:
            min_dq.pop()
        min_dq.append(right)

        # shrink from the left while the window's range is too wide
        while prices[max_dq[0]] - prices[min_dq[0]] >= cap:
            if max_dq[0] == left:
                max_dq.popleft()
            if min_dq[0] == left:
                min_dq.popleft()
            left += 1

        best = max(best, right - left + 1)

    return best


print(longest_window_capped_range([5, 6, 7, 8, 4, 5, 6], cap=3))
# 3`,
    language: "python",
    complexity: { time: "O(n) amortized", space: "O(n)" },
  },
  {
    id: "lc-20261213-max-profit-flat-fee-unlimited-trades",
    title: "Maximum Profit With Unlimited Trades, Each Round Trip Charged a Flat Fee",
    difficulty: "medium",
    topics: ["dynamic-programming"],
    problem:
      "Given daily prices and a flat per-transaction fee, you may buy and sell as many times as you like (must sell before buying again). Each completed round trip (one buy plus its matching sell) costs fee. Return the maximum achievable profit.",
    examples: [
      {
        input: "prices = [1, 3, 2, 8, 4, 9], fee = 2",
        output: "8",
        explanation:
          "Buy at 1, sell at 8: profit 7, minus fee 2 = 5. Then buy at 4, sell at 9: profit 5, minus fee 2 = 3. Total 5 + 3 = 8 -- better than taking the smaller intermediate moves, since each full round trip pays the fee again.",
      },
    ],
    constraints: ["1 <= prices.length <= 10^5", "0 <= fee <= 10^4"],
    approach:
      "Track two running states: cash, the best profit achievable while currently holding no shares, and hold, the best profit achievable while currently holding one share (profit here is already net of what was paid to buy it). Each day, cash can either stay as-is or come from selling off of yesterday's hold (hold + price - fee, paying the fee at the sell leg, which is an arbitrary but clean convention -- paying it at the buy leg instead works equally well as long as it's charged exactly once per round trip). hold can either stay as-is or come from buying off of yesterday's cash (cash - price). Folding the fee into one leg's transition is what keeps this O(n) instead of needing to track a separate 'just bought, haven't paid fee yet' state.",
    code: `def max_profit_with_fee(prices: list[int], fee: int) -> int:
    if not prices:
        return 0

    cash = 0                 # best profit, currently holding nothing
    hold = -prices[0]        # best profit, currently holding one share

    for price in prices[1:]:
        # sell off yesterday's holding today; fee charged once, on the sell leg
        cash = max(cash, hold + price - fee)
        # buy today, funded from yesterday's cash position
        hold = max(hold, cash - price)

    return cash  # ending while holding a share is never optimal -- can't realize that profit


print(max_profit_with_fee([1, 3, 2, 8, 4, 9], fee=2))
# 8`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261213-expected-trades-until-three-consecutive-wins",
    title: "Expected Number of Trades Until Three Consecutive Winning Trades",
    difficulty: "hard",
    topics: ["probability", "dynamic-programming"],
    problem:
      "Each trade independently wins with probability p and loses with probability 1 - p. Compute the expected number of trades needed to see three WINS in a row for the first time.",
    examples: [
      {
        input: "p = 0.5",
        output: "14.0",
        explanation:
          "This is the classic expected-waiting-time-for-a-run problem. For a fair coin (p = 0.5) and a run length of 3, the closed-form expected number of trials is (2^4 - 2) = 14.",
      },
    ],
    constraints: ["0 < p < 1"],
    approach:
      "Model this as an absorbing Markov chain with states 0, 1, 2, 3, where state i means 'currently on a streak of i consecutive wins' and state 3 is absorbing (streak achieved). Let E[i] be the expected number of ADDITIONAL trades needed starting from state i. From state i < 3: with probability p you move to state i+1 (one more trade spent), and with probability (1-p) you drop back to state 0 (one more trade spent, streak broken). This gives E[i] = 1 + p*E[i+1] + (1-p)*E[0] for i = 0, 1, 2, with E[3] = 0. That's three linear equations in E[0], E[1], E[2] (note E[0] appears in every equation, including its own), solvable in closed form or by substitution back-to-front from E[2]. The general closed form for a run of length n is E = (1 - p^n) / (p^n * (1 - p)), which reduces to 2^(n+1) - 2 when p = 0.5. A common wrong shortcut is streak_len / p (just dividing the run length by the win probability) -- that's the expected trades to see streak_len TOTAL wins, not streak_len CONSECUTIVE wins, which is a strictly harder, larger quantity since any single loss resets progress back to zero.",
    code: `def expected_trades_for_streak(p: float, streak_len: int = 3) -> float:
    # E[i] = expected additional trades from a current streak of length i
    # solved back-to-front: E[n] = 0, then substitute down to E[0]
    q = 1 - p
    e = [0.0] * (streak_len + 1)

    # E[i] = 1 + p*E[i+1] + q*E[0] -- but E[0] is unknown until we close the loop,
    # so use the closed form directly rather than an unsolved linear system here
    e_total = (1 - p ** streak_len) / (p ** streak_len * q) if q > 0 else float("inf")
    return e_total


print(round(expected_trades_for_streak(p=0.5, streak_len=3), 4))
# 14.0
print(round(expected_trades_for_streak(p=0.6, streak_len=3), 4))
# a biased-up win rate needs fewer expected trades than the fair-coin case`,
    language: "python",
    complexity: { time: "O(1) via closed form", space: "O(1)" },
  },
  {
    id: "lc-20261213-price-level-depth-aggregator-top-n",
    title: "Design a Price-Level Depth Aggregator Supporting Add, Remove, and Top-N Levels in O(log n)",
    difficulty: "hard",
    topics: ["design", "heap", "hash-map"],
    problem:
      "Design a class for one side of a limit order book that tracks AGGREGATE resting size at each price level (not individual orders). Support add_size(price, qty) to add resting quantity at a price level, remove_size(price, qty) to remove quantity from a level (removing the level entirely once its size hits zero), and top_levels(n) to return the n highest price levels with their current aggregate sizes, sorted best-price-first.",
    examples: [
      {
        input:
          "add_size(10.0, 100); add_size(10.5, 50); add_size(10.0, 20); top_levels(2); remove_size(10.5, 50); top_levels(2)",
        output: "[(10.5, 50), (10.0, 120)]  then  [(10.0, 120)]",
        explanation:
          "After the three add_size calls, level 10.0 has aggregated to 120 total and level 10.5 has 50 -- top_levels(2) returns both, best price first. After removing all 50 from level 10.5, that level's size hits zero and disappears entirely, leaving only level 10.0.",
      },
    ],
    constraints: ["up to 10^5 total operations", "qty removed from a level never exceeds its current size"],
    approach:
      "Keep a hash map from price to aggregate size for O(1) add/remove accounting, plus a max-heap of prices for ordering. add_size() updates the map and, only if this price level didn't already have a heap entry, pushes it onto the heap -- re-adding size to an already-resting level doesn't need a new heap entry, since the price's position in the ordering hasn't changed. remove_size() just decrements the map entry (deleting the key once it reaches zero) without touching the heap, which would require an O(n) search to find and remove that specific price -- the heap entry is left in place as a lazy-deletion marker. top_levels(n) lazily pops from the heap any price whose map entry is now gone (size zero or removed), re-pushing prices back only if they're still live past the point being inspected isn't needed since they're read-only here, then peeks the top n live prices without permanently removing them, by draining into a temporary list and pushing them back after collecting the answer.",
    code: `import heapq


class DepthAggregator:
    def __init__(self) -> None:
        self.size_by_price: dict[float, int] = {}
        self.heap: list[float] = []  # max-heap via negated price
        self.on_heap: set[float] = set()  # which prices already have a heap entry

    def add_size(self, price: float, qty: int) -> None:
        self.size_by_price[price] = self.size_by_price.get(price, 0) + qty
        if price not in self.on_heap:
            heapq.heappush(self.heap, -price)
            self.on_heap.add(price)

    def remove_size(self, price: float, qty: int) -> None:
        self.size_by_price[price] -= qty
        if self.size_by_price[price] <= 0:
            del self.size_by_price[price]  # heap entry stays; purged lazily on next read

    def top_levels(self, n: int) -> list[tuple[float, int]]:
        result: list[tuple[float, int]] = []
        scratch: list[float] = []

        while self.heap and len(result) < n:
            price = -heapq.heappop(self.heap)
            if price in self.size_by_price:
                result.append((price, self.size_by_price[price]))
                scratch.append(price)
            else:
                self.on_heap.discard(price)  # genuinely gone, don't restore it

        for price in scratch:
            heapq.heappush(self.heap, -price)  # restore the live levels we peeked at

        return result


book = DepthAggregator()
book.add_size(10.0, 100)
book.add_size(10.5, 50)
book.add_size(10.0, 20)
print(book.top_levels(2))  # [(10.5, 50), (10.0, 120)]
book.remove_size(10.5, 50)
print(book.top_levels(2))  # [(10.0, 120)]`,
    language: "python",
    complexity: { time: "O(log n) amortized per operation", space: "O(n)" },
  },
];
