import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-03
// Two heaps for a streaming median absolute deviation (robust
// dispersion, not just the median), the longest window where
// up-ticks genuinely outnumber down-ticks (prefix-sum trick, the
// quant framing of LC 1124), unlimited-transaction max profit
// with a PERCENTAGE (not flat) sale fee, the probability a random
// fill-to-order assignment leaves no fill in its own original slot
// (derangements), and an aggregated price-level depth tracker for
// a limit order book (design).
// ============================================================

export const financeBatch20261203: LeetCodeProblem[] = [
  {
    id: "lc-20261203-streaming-mad-two-heaps",
    title: "Streaming Median Absolute Deviation of a Price Series",
    difficulty: "hard",
    topics: ["heap", "two-heaps", "math"],
    problem:
      "Design a tracker that supports add(price), processing one price at a time, and mad(), which returns the running median absolute deviation of all prices seen so far: the sum of |price - current_median| over every price, where current_median is the median of all prices seen so far.",
    examples: [
      {
        input: "add(5); add(1); add(9); add(3); mad()",
        output: "10.0",
        explanation:
          "After these four adds the sorted values are [1, 3, 5, 9], median is (3+5)/2 = 4, and the MAD is |5-4| + |1-4| + |9-4| + |3-4| = 1 + 3 + 5 + 1 = 10.",
      },
    ],
    constraints: ["up to 10^5 calls to add", "mad() can be called after any number of adds, including zero adds (define as 0)"],
    approach:
      "The standard two-heap running-median structure (a max-heap 'low' for the bottom half, a min-heap 'high' for the top half, rebalanced after every insert so their sizes never differ by more than one) gives you the median in O(1) per query, but MAD needs the sum of absolute deviations from that median over EVERY element, not just the median itself -- recomputing that sum from scratch on every call would be O(n). The trick is to also track sum_low (sum of everything in the low heap) and sum_high (sum of everything in the high heap) incrementally as elements move between heaps. Since every element in 'low' is <= the median and every element in 'high' is >= the median, the total absolute deviation splits cleanly into two non-negative pieces: median times count_low minus sum_low (how far the low half sits below the median, in aggregate) plus sum_high minus median times count_high (how far the high half sits above). Both pieces update in O(log n) alongside the heap insert, so MAD is O(1) to read off at any time.",
    code: `import heapq


class RunningMAD:
    def __init__(self) -> None:
        self.low: list[float] = []   # max-heap (negated): elements <= median
        self.high: list[float] = []  # min-heap: elements > median
        self.sum_low = 0.0
        self.sum_high = 0.0

    def _rebalance(self) -> None:
        if len(self.low) > len(self.high) + 1:
            v = -heapq.heappop(self.low)
            self.sum_low -= v
            heapq.heappush(self.high, v)
            self.sum_high += v
        elif len(self.high) > len(self.low):
            v = heapq.heappop(self.high)
            self.sum_high -= v
            heapq.heappush(self.low, -v)
            self.sum_low += v

    def add(self, price: float) -> None:
        if not self.low or price <= -self.low[0]:
            heapq.heappush(self.low, -price)
            self.sum_low += price
        else:
            heapq.heappush(self.high, price)
            self.sum_high += price
        self._rebalance()

    def median(self) -> float:
        if not self.low:
            return 0.0
        if len(self.low) > len(self.high):
            return -self.low[0]
        return (-self.low[0] + self.high[0]) / 2

    def mad(self) -> float:
        m = self.median()
        n_low, n_high = len(self.low), len(self.high)
        # low half sits at or below m, high half sits at or above m --
        # both parenthesized terms are individually non-negative
        return (m * n_low - self.sum_low) + (self.sum_high - m * n_high)


tracker = RunningMAD()
for price in [5, 1, 9, 3]:
    tracker.add(price)
print(tracker.mad())
# 10.0`,
    language: "python",
    complexity: { time: "O(log n) per add, O(1) per mad() read", space: "O(n)" },
  },
  {
    id: "lc-20261203-longest-window-more-upticks",
    title: "Longest Window Where Up-Ticks Outnumber Down-Ticks",
    difficulty: "hard",
    topics: ["prefix-sum", "hash-map", "sliding-window"],
    problem:
      "Given a sequence of tick directions (each either an up-tick or a down-tick), find the length of the longest contiguous window in which the number of up-ticks is strictly greater than the number of down-ticks.",
    examples: [
      {
        input: "ticks = [up, up, down, up, down, down, up, up, up]",
        output: "9",
        explanation:
          "Score each up-tick as +1 and each down-tick as -1: the running total over the whole sequence is 1+1-1+1-1-1+1+1+1 = 3, which is positive, so the entire 9-tick sequence already qualifies as its own answer.",
      },
    ],
    constraints: ["1 <= ticks.length <= 10^5"],
    approach:
      "Score each up-tick +1 and each down-tick -1, and the question becomes: what's the longest subarray whose SUM is strictly positive -- a classic that a plain two-pointer sliding window cannot solve, because 'sum > 0' is not a monotonic property as the window's left edge moves (shrinking a window can make the sum go up or down depending on what you drop). Instead use prefix sums with a hash map of each prefix value's EARLIEST index. For prefix[i] already positive, the whole run from the start works. Otherwise, you need some earlier index j with prefix[j] == prefix[i] - 1 (the smallest possible positive gap, which maximizes the window length for that right endpoint, since any larger gap would require an even earlier j that's not guaranteed to exist) -- look that value up directly in the map in O(1). Recording only the EARLIEST occurrence of each prefix value (never overwriting it) is what maximizes the window length once you find a match.",
    code: `def longest_window_more_upticks(ticks: list[str]) -> int:
    first_seen = {0: -1}  # prefix-sum value -> earliest index it occurred at
    prefix = 0
    best = 0

    for i, tick in enumerate(ticks):
        prefix += 1 if tick == "up" else -1

        if prefix > 0:
            # the whole run from the very start already has more ups
            best = max(best, i + 1)
        elif (prefix - 1) in first_seen:
            # need prefix[i+1] - prefix[j] == 1, the smallest positive gap --
            # the earliest such j gives the longest valid window ending here
            best = max(best, i - first_seen[prefix - 1])

        if prefix not in first_seen:
            first_seen[prefix] = i

    return best


print(longest_window_more_upticks(["up", "up", "down", "up", "down", "down", "up", "up", "up"]))
# 9`,
    language: "python",
    complexity: { time: "O(n)", space: "O(n)" },
    leetcodeNumber: 1124,
  },
  {
    id: "lc-20261203-max-profit-percentage-fee",
    title: "Maximum Profit With Unlimited Transactions and a Percentage Sale Fee",
    difficulty: "medium",
    topics: ["dynamic-programming", "greedy"],
    problem:
      "Given daily prices and a fee charged as a PERCENTAGE of the sale price (not a flat amount) on every sell, find the maximum total profit from any number of non-overlapping buy-then-sell transactions.",
    examples: [
      {
        input: "prices = [10, 15, 12, 20, 18, 25], fee_rate = 0.05",
        output: "17.0",
      },
    ],
    constraints: ["1 <= prices.length <= 10^5", "0 <= fee_rate < 1"],
    approach:
      "Track two running values: cash, the best profit so far while NOT currently holding a share, and holding, the best profit so far while currently holding one. Each day, cash can either stay the same or come from selling today (holding's value plus today's price, with the percentage fee taken OFF the sale proceeds before it's added -- the key difference from a flat fee, which would just be a constant subtracted instead of a multiplicative shave), and holding can either stay the same or come from buying today (cash's value minus today's price). Because the fee scales with the sale price rather than being a fixed cost per trade, there's no threshold price move needed to make a trade worthwhile the way there is with a flat fee -- any positive price movement net of the percentage still contributes positively, which is why the state transition is a direct multiply rather than a subtract-then-compare against a fixed cost.",
    code: `def max_profit_percentage_fee(prices: list[int], fee_rate: float) -> float:
    cash = 0.0               # best profit while not holding a share
    holding = float("-inf")  # best profit while holding a share

    for price in prices:
        cash = max(cash, holding + price * (1 - fee_rate))
        holding = max(holding, cash - price)

    return cash


print(max_profit_percentage_fee([10, 15, 12, 20, 18, 25], fee_rate=0.05))
# 17.0`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261203-derangement-probability-fills",
    title: "Probability That a Random Fill Assignment Leaves No Fill In Its Own Slot",
    difficulty: "medium",
    topics: ["math", "combinatorics", "dynamic-programming"],
    problem:
      "N child orders are routed to N venues, one order per venue, and a bug randomly shuffles which fill report is attributed to which order (a uniformly random permutation). Compute the probability that NOT A SINGLE order ends up correctly attributed to its own original venue -- i.e. the shuffle is a derangement of all N items.",
    examples: [
      {
        input: "n = 4",
        output: "0.375",
        explanation:
          "Of the 24 permutations of 4 items, exactly 9 have no element in its original position, giving 9/24 = 0.375.",
      },
    ],
    constraints: ["1 <= n <= 1000"],
    approach:
      "Let D(n) count derangements of n items -- permutations with zero fixed points. The standard recurrence comes from considering where item 1 goes: it swaps with some item k (giving D(n-2) ways to derange the rest, since items 1 and k are now mutually settled) or it goes to k's slot while k does NOT go to 1's slot (giving D(n-1) ways, treating k's forced non-choice of slot 1 as if slot 1 didn't exist), and k can be any of the other n-1 items, so D(n) = (n-1) * (D(n-1) + D(n-2)), with D(0) = 1 and D(1) = 0 as base cases. The probability is simply D(n) divided by n factorial. As n grows, D(n)/n! converges extremely quickly to 1/e (about 0.367879), which is itself a classic result worth recognizing: the chance a uniformly random shuffle fixes nothing converges to 1/e regardless of how large the book gets.",
    code: `import math


def derangement_probability(n: int) -> float:
    if n == 0:
        return 1.0

    d = [1, 0]  # D(0), D(1)
    for i in range(2, n + 1):
        d.append((i - 1) * (d[i - 1] + d[i - 2]))

    return d[n] / math.factorial(n)


print(round(derangement_probability(4), 6))
# 0.375
print(round(derangement_probability(20), 6))
# 0.367879 -- already essentially 1/e`,
    language: "python",
    complexity: { time: "O(n)", space: "O(n)" },
  },
  {
    id: "lc-20261203-design-aggregated-depth-tracker",
    title: "Design an Aggregated Price-Level Depth Tracker",
    difficulty: "hard",
    topics: ["design", "heap", "hash-map"],
    problem:
      "Design a single-symbol order book depth tracker that supports add_order(side, price, size), which adds size to the resting quantity at that price level on that side, cancel_order(side, price, size), which removes size from that price level, and top_levels(side, n), which returns the n best price levels on that side (highest prices first for 'buy', lowest first for 'sell') as (price, total_size) pairs, aggregated across every order resting at each price.",
    examples: [
      {
        input: 'add_order("buy",100,50); add_order("buy",100,30); add_order("buy",99,20); add_order("buy",101,10); top_levels("buy",2)',
        output: "[(101, 10), (100, 80)]",
        explanation:
          "Price level 100 aggregates two separate add_order calls into a single resting size of 80; the two best buy levels by price are 101 (size 10) and 100 (size 80).",
      },
    ],
    constraints: ["up to 10^5 calls combined", "cancel_order never removes more size than is currently resting at that price"],
    approach:
      "Keep the aggregated size at each price in a hash map per side, and a heap per side (max-heap of prices for buy, min-heap for sell) that can contain STALE duplicate price entries -- every add_order pushes a new heap entry even if that price is already in the heap, and cancel_order only updates the hash map, never touches the heap directly. top_levels lazily cleans up as it goes: pop from the heap, skip (permanently) any price already collected this call or any price whose aggregated size has dropped to zero or below (it was cancelled away), and only count prices still genuinely resting; once n valid levels are collected, push just those n back onto the heap so future calls still see them. This keeps add_order and cancel_order O(log n) and O(1) respectively, with the lazy cleanup cost amortized into whichever top_levels call eventually encounters the stale entries.",
    code: `import heapq
from collections import defaultdict


class DepthTracker:
    def __init__(self) -> None:
        self.bid_size: dict[int, int] = defaultdict(int)
        self.ask_size: dict[int, int] = defaultdict(int)
        self.bid_heap: list[int] = []  # max-heap via negated prices
        self.ask_heap: list[int] = []  # min-heap

    def add_order(self, side: str, price: int, size: int) -> None:
        if side == "buy":
            self.bid_size[price] += size
            heapq.heappush(self.bid_heap, -price)
        else:
            self.ask_size[price] += size
            heapq.heappush(self.ask_heap, price)

    def cancel_order(self, side: str, price: int, size: int) -> None:
        book = self.bid_size if side == "buy" else self.ask_size
        book[price] -= size
        if book[price] <= 0:
            del book[price]  # stale heap entries are cleaned up lazily

    def top_levels(self, side: str, n: int) -> list[tuple[int, int]]:
        book = self.bid_size if side == "buy" else self.ask_size
        heap = self.bid_heap if side == "buy" else self.ask_heap
        result: list[tuple[int, int]] = []
        seen: set[int] = set()

        while heap and len(result) < n:
            raw = heapq.heappop(heap)
            price = -raw if side == "buy" else raw
            if price in seen:
                continue  # duplicate heap entry for a price already handled
            seen.add(price)
            if price in book:
                result.append((price, book[price]))

        for price, _ in result:
            heapq.heappush(heap, -price if side == "buy" else price)
        return result


tracker = DepthTracker()
tracker.add_order("buy", 100, 50)
tracker.add_order("buy", 100, 30)
tracker.add_order("buy", 99, 20)
tracker.add_order("buy", 101, 10)
print(tracker.top_levels("buy", 2))
# [(101, 10), (100, 80)]`,
    language: "python",
    complexity: { time: "O(log n) amortized per call", space: "O(n)" },
  },
];
