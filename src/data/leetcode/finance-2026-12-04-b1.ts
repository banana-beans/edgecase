import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-04
// A heap-based kth-largest-gap tracker on inter-trade timing, a
// prefix-sum/hash-map count of zero-net-flow windows, a 3-state
// DP for long/short trading under a daily short-borrow fee, an
// expected-hitting-time ("cover time") computation for a market
// regime Markov chain via per-subset linear systems, and a greedy
// lot-constrained basket order allocator (design).
// ============================================================

export const financeBatch20261204: LeetCodeProblem[] = [
  {
    id: "lc-20261204-kth-largest-inter-trade-gap",
    title: "Kth Largest Inter-Trade Time Gap in a Streaming Tick Feed",
    difficulty: "medium",
    topics: ["heap", "streaming"],
    problem:
      "Trade timestamps arrive one at a time, strictly increasing. After the second trade onward, each new trade creates a 'gap' equal to the difference between its timestamp and the previous trade's timestamp. Design a tracker supporting add_trade(timestamp) and kth_largest_gap(k), which returns the k-th largest gap (k=1 is the single largest) among all gaps seen so far.",
    examples: [
      {
        input: "add_trade(10); add_trade(12); add_trade(13); add_trade(20); add_trade(21); kth_largest_gap(2)",
        output: "2",
        explanation:
          "The gaps are [2, 1, 7, 1]. Sorted descending: [7, 2, 1, 1]. The 2nd largest is 2.",
      },
    ],
    constraints: ["up to 10^5 calls to add_trade", "k passed to kth_largest_gap never exceeds the number of gaps recorded so far"],
    approach:
      "Because k varies from call to call (this isn't the classic 'maintain a fixed-k top-k heap incrementally' setup), the right tool is heapq.nlargest, which is itself implemented as a heap of size k internally: it scans the full gap list once, maintaining a min-heap of the k largest-so-far candidates, giving O(n log k) instead of a full O(n log n) sort. That's the key distinction worth stating out loud in an interview -- if k were FIXED across every query, you'd maintain one persistent size-k min-heap across all adds and never re-scan; because k is arbitrary per query here, you can't precompute one heap that answers every possible k, so each query re-derives its own top-k via the heap-based selection algorithm instead of a full sort, still strictly cheaper than sorting when k is small relative to n.",
    code: `import heapq


class GapTracker:
    def __init__(self) -> None:
        self.last_ts: float | None = None
        self.gaps: list[float] = []  # every inter-trade gap seen so far

    def add_trade(self, timestamp: float) -> None:
        if self.last_ts is not None:
            self.gaps.append(timestamp - self.last_ts)
        self.last_ts = timestamp

    def kth_largest_gap(self, k: int) -> float:
        # heapq.nlargest keeps an internal size-k min-heap while scanning
        # once -- O(n log k), cheaper than sorting the whole list when
        # k is small, and correct for an ARBITRARY k chosen at query time
        return heapq.nlargest(k, self.gaps)[-1]


tracker = GapTracker()
for ts in [10, 12, 13, 20, 21]:
    tracker.add_trade(ts)
print(tracker.kth_largest_gap(2))
# 2`,
    language: "python",
    complexity: { time: "O(1) per add, O(n log k) per query", space: "O(n)" },
  },
  {
    id: "lc-20261204-count-windows-net-flow-flat",
    title: "Count of Trading Windows Where Net Order Flow Returns to Exactly Flat",
    difficulty: "medium",
    topics: ["prefix-sum", "hash-map"],
    problem:
      "Given a sequence of signed order-flow ticks (+1 for a buy-initiated trade, -1 for a sell-initiated trade), count the number of contiguous subarrays (windows) whose ticks sum to exactly zero -- windows where buy-initiated and sell-initiated flow are perfectly balanced.",
    examples: [
      {
        input: "flow = [1, -1, 1, 1, -1, -1]",
        output: "6",
        explanation:
          "The zero-sum windows (0-indexed, inclusive) are [0,1], [1,2], [3,4], [1,4], [2,5], and [0,5] -- six in total.",
      },
    ],
    constraints: ["1 <= flow.length <= 10^5", "each tick is +1 or -1"],
    approach:
      "A window sums to zero exactly when its two prefix sums (just before the window starts, and at the window's end) are equal -- so the problem reduces to counting pairs of equal prefix-sum values, the same prefix-sum-plus-hash-map trick used for 'subarray sum equals k' but specialized to k=0. Walk the sequence once maintaining a running prefix sum and a hash map of how many times each prefix value has occurred so far (seeded with {0: 1} for the empty prefix before index 0); at each step, every PRIOR occurrence of the current prefix value closes exactly one zero-sum window ending here, so add that count to the running total before incrementing the map for the current value. This counts every zero-sum window in a single O(n) pass, no nested loops.",
    code: `from collections import defaultdict


def count_flat_windows(flow: list[int]) -> int:
    counts: dict[int, int] = defaultdict(int)
    counts[0] = 1  # the empty prefix (before any ticks) counts as one occurrence
    prefix = 0
    total = 0

    for tick in flow:
        prefix += tick
        # every earlier index with this same prefix value closes a
        # zero-sum window ending at the current index
        total += counts[prefix]
        counts[prefix] += 1

    return total


print(count_flat_windows([1, -1, 1, 1, -1, -1]))
# 6`,
    language: "python",
    complexity: { time: "O(n)", space: "O(n)" },
  },
  {
    id: "lc-20261204-long-short-profit-borrow-fee",
    title: "Maximum Profit With Long and Short Positions Under a Daily Borrow Fee While Short",
    difficulty: "hard",
    topics: ["dynamic-programming"],
    problem:
      "Given daily prices, you may hold at most one position at a time -- long, short, or flat -- switching freely between them with no transaction fee on switches. Every day you END the day holding a short position, you pay a fixed borrow_fee against that day's P&L (compensating the stock lender). Find the maximum total profit, assuming you close out (at no extra cost) using the final day's own price.",
    examples: [
      {
        input: "prices = [10, 9, 8, 12, 11], borrow_fee = 0.5",
        output: "4.5",
      },
    ],
    constraints: ["1 <= prices.length <= 10^5", "0 <= borrow_fee"],
    approach:
      "Extend the classic cash/holding two-state buy-sell DP to three states: cash (flat), long, and short. Each day, cash can stay flat, come from selling an existing long at today's price, or come from covering an existing short by paying today's price; long can stay held or be freshly bought today for today's price; short can stay held (paying today's borrow fee again, since the fee is charged for every day you END short) or be freshly opened today, receiving today's price as sale proceeds minus today's fee. The borrow fee shows up in the short transition on EVERY iteration the state persists or is entered, which is exactly 'charged per day held' without needing a separate day-counter. Without any fee, the optimal strategy degenerates into capturing every single day-to-day move in whichever direction it goes (go long on up-days, short on down-days) -- the fee is what makes some of those down-moves not worth shorting into, forcing a genuine DP instead of a closed-form sum of absolute differences.",
    code: `def max_profit_long_short_with_borrow_fee(prices: list[int], borrow_fee: float) -> float:
    cash = 0.0               # best profit while flat
    long = float("-inf")     # best profit while holding long
    short = float("-inf")    # best profit while holding short

    for price in prices:
        new_cash = max(cash, long + price, short - price)
        new_long = max(long, cash - price)
        # short is charged borrow_fee for every day it's held AT THE CLOSE,
        # whether it was opened today or carried over from yesterday
        new_short = max(short - borrow_fee, cash + price - borrow_fee)
        cash, long, short = new_cash, new_long, new_short

    # close out for free using the final day's own price -- no extra fee,
    # since the fee is only for holding short BEFORE the final settlement
    last_price = prices[-1]
    return max(cash, long + last_price, short - last_price)


print(max_profit_long_short_with_borrow_fee([10, 9, 8, 12, 11], borrow_fee=0.5))
# 4.5`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261204-expected-ticks-markov-cover-time",
    title: "Expected Number of Ticks Until a Market-Regime Markov Chain Has Visited Every Regime At Least Once",
    difficulty: "hard",
    topics: ["probability", "markov-chain", "linear-algebra"],
    problem:
      "A market has K regimes with a given K x K transition probability matrix P (P[i][j] is the probability of moving from regime i to regime j on the next tick), starting in regime start. Compute the expected number of ticks (transitions) until every regime has been visited at least once, counting the starting regime as already visited at tick 0.",
    examples: [
      {
        input: "P = [[0.7, 0.3], [0.4, 0.6]], start = 0",
        output: "3.3333333333333335",
        explanation:
          "With only two regimes, this is just the expected first-passage time from regime 0 to regime 1: solving m = 1 + 0.7*m gives m = 1/0.3, about 3.333.",
      },
    ],
    constraints: ["2 <= K <= 10", "each row of P sums to 1", "0 <= start < K"],
    approach:
      "Define E[v, S] as the expected remaining ticks starting at regime v, given the set of regimes visited so far is S (with v always in S). The base case is E[v, full_set] = 0. Otherwise, one tick either stays within S (moving to some u already in S, an unknown that's part of the SAME linear system, since the mask doesn't grow) or grows the mask (moving to some u not in S, whose value E[u, S|{u}] was already solved, since that mask is strictly larger). This gives a linear system (I - P_S) * E_S = 1 + known_terms for each mask S, where P_S zeroes out any transition to a regime outside S. Process masks from the full set downward (via memoized recursion, so masks are naturally solved in the right dependency order), solving each K-by-K system with ordinary linear algebra. The answer is E[start, {start}].",
    code: `import numpy as np


def expected_ticks_to_visit_all(p: list[list[float]], start: int) -> float:
    k = len(p)
    full = (1 << k) - 1
    cache: dict[int, np.ndarray] = {}

    def solve(mask: int) -> np.ndarray:
        if mask in cache:
            return cache[mask]
        if mask == full:
            cache[mask] = np.zeros(k)
            return cache[mask]

        a = np.eye(k)
        b = np.ones(k)
        for v in range(k):
            for u in range(k):
                prob = p[v][u]
                if prob == 0:
                    continue
                if (mask >> u) & 1:
                    # transition stays within this mask -- unknown, goes on the LHS
                    a[v][u] -= prob
                else:
                    # transition grows the mask -- already solved, a known constant
                    b[v] += prob * solve(mask | (1 << u))[u]

        cache[mask] = np.linalg.solve(a, b)
        return cache[mask]

    return float(solve(1 << start)[start])


print(expected_ticks_to_visit_all([[0.7, 0.3], [0.4, 0.6]], start=0))
# 3.3333333333333335`,
    language: "python",
    complexity: { time: "O(2^K * K^3)", space: "O(2^K * K)" },
  },
  {
    id: "lc-20261204-design-basket-order-allocator",
    title: "Design a Basket Order Allocator That Splits a Parent Notional Across Legs by Target Weight and Lot Size",
    difficulty: "medium",
    topics: ["design", "greedy"],
    problem:
      "Design a class that takes a list of legs (each with price, target_weight, and lot_size -- the leg can only be bought in whole multiples of lot_size shares) whose target_weights sum to 1, plus a total notional budget. Implement allocate(), returning, for each leg, the number of LOTS to buy so the dollar allocation lands as close as possible to target_weight * total_notional, without ever spending more than total_notional in aggregate.",
    examples: [
      {
        input:
          "legs = [{price:37, weight:0.5, lot:10}, {price:29, weight:0.3, lot:15}, {price:61, weight:0.2, lot:5}], total_notional = 100000",
        output: "[135, 69, 65]",
        explanation:
          "Each leg's lot costs 370, 435, and 305 respectively. A baseline floor-division allocation leaves 645 of leftover budget, which the greedy pass hands almost entirely to leg 1 (the most underweight leg whose next lot still fits), landing one lot above its own floor.",
      },
    ],
    constraints: ["1 <= legs.length <= 100", "every leg's price * lot_size > 0"],
    approach:
      "First give each leg an independent baseline: as many whole lots as fit under ITS OWN target notional alone (floor division), which is always under its target and never over the total budget. This leaves some leftover budget, since floor division on each leg individually rounds down. Distribute that leftover one lot at a time using a max-heap keyed by each leg's current deficit (target notional minus money already allocated to it) -- the largest-remainder method adapted to discrete lots instead of continuous shares: always offer the next lot to whichever leg is currently furthest below its own target, and only actually buy it if the lot's cost still fits in what's left of the leftover budget. Because the leftover budget strictly shrinks with every purchase and a leg's own lot cost never changes, a leg that doesn't fit once will never fit later, so it's safe to drop it from consideration for good rather than re-checking it.",
    code: `import heapq


class BasketAllocator:
    def __init__(self, legs: list[dict], total_notional: float) -> None:
        self.legs = legs
        self.total_notional = total_notional

    def allocate(self) -> list[int]:
        n = len(self.legs)
        lot_cost = [leg["price"] * leg["lot_size"] for leg in self.legs]
        target = [leg["target_weight"] * self.total_notional for leg in self.legs]

        # baseline: as many whole lots as fit under each leg's OWN target,
        # considered independently -- always under budget, never over
        lots = [int(target[i] // lot_cost[i]) for i in range(n)]
        spend = [lots[i] * lot_cost[i] for i in range(n)]
        leftover = self.total_notional - sum(spend)

        # hand out the leftover one lot at a time to whichever leg is
        # currently furthest below its own target (largest-remainder method)
        heap = [(-(target[i] - spend[i]), i) for i in range(n)]
        heapq.heapify(heap)

        while heap:
            _, i = heapq.heappop(heap)
            if lot_cost[i] <= leftover + 1e-9:
                lots[i] += 1
                spend[i] += lot_cost[i]
                leftover -= lot_cost[i]
                heapq.heappush(heap, (-(target[i] - spend[i]), i))
            # else: this leg's lot no longer fits, and leftover only shrinks
            # from here on, so it will never fit again -- drop it for good

        return lots


allocator = BasketAllocator(
    legs=[
        {"price": 37, "target_weight": 0.5, "lot_size": 10},
        {"price": 29, "target_weight": 0.3, "lot_size": 15},
        {"price": 61, "target_weight": 0.2, "lot_size": 5},
    ],
    total_notional=100_000,
)
print(allocator.allocate())
# [135, 69, 65]`,
    language: "python",
    complexity: { time: "O(n log n) plus O(m log n) for m leftover lots allocated", space: "O(n)" },
  },
];
