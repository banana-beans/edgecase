import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-24
// A streaming kth-largest-trade-size tracker backed by a capped
// min-heap, a fixed-size sliding window for the best k-day P&L
// stretch, a long-or-short two-transaction DP, a random-walk
// brainteaser on a market maker's inventory return time, and a
// design problem for a rolling-window price-move circuit breaker.
// ============================================================

export const financeBatch20261224: LeetCodeProblem[] = [
  {
    id: "lc-20261224-kth-largest-trade-size-streaming-min-heap",
    title: "Kth Largest Trade Size So Far in a Streaming Fill Feed Using a Min-Heap",
    difficulty: "medium",
    topics: ["heap"],
    problem:
      "Design a class that processes a stream of trade sizes one at a time (add(size)) and after each addition reports the k-th largest trade size seen so far, where k is fixed at construction. Return None if fewer than k trades have arrived yet.",
    examples: [
      {
        input: "k=3; add(50); add(10); add(80); add(20)",
        output: "None, None, 10, 20",
        explanation:
          "After the first two trades there aren't yet 3 sizes to rank, so both calls return None. After add(80), the 3 sizes seen are [50,10,80], whose 3rd largest (i.e. smallest of the three) is 10. After add(20), the 4 sizes are [50,10,80,20]; sorted descending that's 80,50,20,10, so the 3rd largest is 20.",
      },
    ],
    constraints: ["1 <= k <= 10^4", "up to 10^5 add calls", "size > 0"],
    approach:
      "Maintain a min-heap capped at size k holding only the k largest trade sizes seen so far: every new size gets pushed, and if that grows the heap past k elements, the smallest one is popped back off. Once the heap has exactly k elements, its root (the minimum of that set) is by definition the k-th largest value among everything seen -- anything smaller already got evicted, and anything in the heap is one of the top k. This turns what looks like it needs a full re-sort on every trade into O(log k) work per add, independent of how many trades have streamed through in total.",
    code: `import heapq

class KthLargestTradeSize:
    def __init__(self, k: int) -> None:
        self.k = k
        self.heap: list[int] = []  # min-heap holding only the k largest seen so far

    def add(self, size: int) -> int | None:
        heapq.heappush(self.heap, size)
        if len(self.heap) > self.k:
            heapq.heappop(self.heap)  # evict the smallest of the "top k" set
        if len(self.heap) < self.k:
            return None  # not enough trades yet to define a k-th largest
        return self.heap[0]  # the min of the top-k heap IS the k-th largest overall

tracker = KthLargestTradeSize(3)
print(tracker.add(50))  # None
print(tracker.add(10))  # None
print(tracker.add(80))  # 10
print(tracker.add(20))  # 20`,
    language: "python",
    complexity: { time: "O(log k) per add", space: "O(k)" },
  },
  {
    id: "lc-20261224-max-k-day-pnl-sum-fixed-sliding-window",
    title: "Maximum K-Day Sum of Daily P&L Using a Fixed-Size Sliding Window",
    difficulty: "easy",
    topics: ["sliding-window"],
    problem:
      "Given an array of daily P&L values (can be negative) and an integer k, find the maximum sum of any k CONSECUTIVE days -- the best k-day stretch in the whole series.",
    examples: [
      {
        input: "pnl=[-2,5,-1,3,-4,6,2], k=3",
        output: "7",
        explanation:
          "The window [5,-1,3] (indices 1..3) sums to 7, which beats every other 3-day window: [-2,5,-1]=2, [-1,3,-4]=-2, [3,-4,6]=5, [-4,6,2]=4.",
      },
    ],
    constraints: ["1 <= k <= len(pnl) <= 10^5", "pnl[i] can be negative"],
    approach:
      "A fixed-size window means every slide drops exactly one day and adds exactly one day, so there's no need to re-sum the whole window at each position -- maintain a running sum, subtract the day that falls out the back as the window slides forward one day, add the new day at the front, and track the running maximum. This is O(n) total instead of the O(n*k) a naive re-sum-every-window approach would cost.",
    code: `def max_k_day_pnl(pnl: list[float], k: int) -> float:
    window_sum = sum(pnl[:k])
    best = window_sum

    # fixed window: drop the day leaving the window, add the day entering it --
    # O(1) update per step instead of re-summing k days from scratch
    for i in range(k, len(pnl)):
        window_sum += pnl[i] - pnl[i - k]
        best = max(best, window_sum)

    return best

print(max_k_day_pnl([-2, 5, -1, 3, -4, 6, 2], k=3))
# 7 -- the window [5, -1, 3]`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261224-max-profit-two-transactions-long-or-short",
    title: "Maximum Profit With At Most Two Transactions, Each Either a Long or a Short",
    difficulty: "hard",
    topics: ["dynamic-programming"],
    problem:
      "Given daily prices, find the maximum total profit from at most two non-overlapping transactions, where EACH transaction independently can be either a long trade (buy then sell, profiting when price rises) or a short trade (sell-to-open then buy-to-cover, profiting when price falls). At most one position open at a time.",
    examples: [
      {
        input: "prices=[10,8,5,9,12,7]",
        output: "12",
        explanation:
          "Open a short at day 0 (price 10), cover it at day 2 (price 5) for a profit of 5 -- that's transaction one. Then buy long at day 2 (price 5) and sell at day 4 (price 12) for a profit of 7 -- transaction two. Total profit 5+7=12, which beats any combination using only long trades.",
      },
    ],
    constraints: ["1 <= len(prices) <= 1000", "0 <= prices[i] <= 10^4"],
    approach:
      "Extend the classic 'at most k transactions' state-machine DP with a mirrored pair of states for shorting. Track, for each transaction count j from 1 to k: buy[j] (holding a long opened as the j-th transaction), sell[j] (flat, having closed a long as the j-th transaction), short[j] (holding a short opened as the j-th transaction), and cover[j] (flat, having closed a short as the j-th transaction). A flat[j] state folds sell[j] and cover[j] together as 'flat after j transactions, by either route.' Each day, a new long or short can only open from flat[j-1] (using up transaction j), and closing it feeds back into flat[j] -- so the DP never needs to know in advance which direction each transaction will take.",
    code: `def max_profit_long_or_short(prices: list[float], k: int = 2) -> float:
    NEG = float("-inf")
    buy = [NEG] * (k + 1)
    short = [NEG] * (k + 1)
    sell = [NEG] * (k + 1)
    cover = [NEG] * (k + 1)
    flat = [0.0] + [NEG] * k  # flat[0] = 0 cash, no transactions used yet

    for price in prices:
        for j in range(1, k + 1):
            # opening a long or short both spend transaction j, starting from flat[j-1]
            buy[j] = max(buy[j], flat[j - 1] - price)
            short[j] = max(short[j], flat[j - 1] + price)
            # closing either position returns to a flat state tagged with transaction j
            sell[j] = max(sell[j], buy[j] + price)
            cover[j] = max(cover[j], short[j] - price)
            flat[j] = max(flat[j], sell[j], cover[j])

    return flat[k]

print(max_profit_long_or_short([10, 8, 5, 9, 12, 7], k=2))
# 12.0 -- short 10 -> 5 (profit 5), then long 5 -> 12 (profit 7)`,
    language: "python",
    complexity: { time: "O(n * k)", space: "O(k)" },
  },
  {
    id: "lc-20261224-expected-trades-until-inventory-returns-to-zero",
    title: "Expected Number of Trades Until a Market Maker's Inventory Returns to Zero",
    difficulty: "hard",
    topics: ["probability"],
    problem:
      "A market maker's inventory changes by +1 or -1 with equal probability on each trade, starting at 0. Define the return time T as the number of trades until the inventory is exactly 0 again for the first time (T is always even and at least 2). Is E[T] finite? Write a simulation that estimates it and explain what the result reveals.",
    examples: [
      {
        input: "simulate many independent random walks, record each one's first return time T",
        output: "the sample mean of T keeps climbing as you raise the simulation's step cap, never settling down to a stable number",
        explanation:
          "The walk returns to 0 with probability 1 (it is RECURRENT), so every simulated trial eventually produces some finite T. But the distribution of T has a heavy power-law tail, and the true expected value E[T] is infinite -- so no amount of simulation converges on a finite average; raising the cap just uncovers rarer, even-longer excursions that keep dragging the sample mean upward.",
      },
    ],
    constraints: ["each step is +1 or -1 with probability 0.5, independently", "T is defined as the first step at which the running sum returns to 0"],
    approach:
      "This is the classic 'simple random walk is recurrent but null recurrent' result. By the reflection principle, the probability the first return to 0 happens exactly at step 2n is P(T=2n) = C(2n,n) / (4^n * (2n-1)), and Stirling's approximation shows this decays like n^(-3/2) for large n, not exponentially. A tail decaying like n^(-3/2) is the textbook boundary case: it's summable to a total probability of 1 (so the walk truly does return with certainty), but weighting each outcome by its own time -- which is what computing E[T] requires -- turns that into a series behaving like n^(-1/2), and a series of n^(-1/2) terms diverges. So E[T] is infinite even though T itself is finite with probability 1.",
    code: `import numpy as np

def simulate_first_return_time(rng: np.random.Generator, max_steps: int) -> int:
    position = 0
    for step in range(1, max_steps + 1):
        position += rng.choice([-1, 1])
        if position == 0:
            return step
    return max_steps  # censored -- didn't return within the cap

rng = np.random.default_rng(0)

for cap in [100, 10_000, 1_000_000]:
    trials = [simulate_first_return_time(rng, cap) for _ in range(5_000)]
    # the sample mean keeps climbing as the cap grows, instead of settling --
    # the hallmark of a distribution whose true mean is infinite
    print(cap, np.mean(trials))`,
    language: "python",
    complexity: { time: "O(max_steps) per simulated trial", space: "O(1)" },
  },
  {
    id: "lc-20261224-design-circuit-breaker-rolling-window-price-moves",
    title: "Design a Circuit Breaker That Halts a Symbol When Its Price Move Exceeds a Threshold Within a Rolling Time Window",
    difficulty: "medium",
    topics: ["design", "sliding-window"],
    problem:
      "Design a class that ingests timestamped prices for one symbol (on_price(timestamp, price)) and reports is_halted() -- true if the current price has moved by more than a given percentage threshold relative to the OLDEST price still inside the last window_seconds (not just the single previous price).",
    examples: [
      {
        input: "window_seconds=60, threshold_pct=0.05; on_price(0,100.0); on_price(45,103.0); on_price(70,96.0); is_halted()",
        output: "True",
        explanation:
          "By t=70, the rolling 60-second window only covers timestamps after 70-60=10, so the price at t=0 has aged out, leaving t=45 (price 103) as the oldest price still in the window. Comparing the current price 96 against that 103 gives a move of about 6.8%, which exceeds the 5% threshold.",
      },
    ],
    constraints: ["timestamps arrive in non-decreasing order", "window_seconds > 0", "0 < threshold_pct < 1"],
    approach:
      "A deque holds every (timestamp, price) pair that's still inside the rolling window, ordered oldest-to-newest since timestamps only ever increase. Each new price first evicts anything that's aged out from the front of the deque, then compares the new price against whatever's left at the front -- the oldest price still considered 'in play' for this window. This is the same sliding-window-by-time pattern used for a rolling time-based mean, just comparing the window's two endpoints directly instead of aggregating every value inside it, so each on_price call does O(1) amortized work despite the window's membership changing on every call.",
    code: `from collections import deque

class CircuitBreaker:
    def __init__(self, window_seconds: float, threshold_pct: float) -> None:
        self.window_seconds = window_seconds
        self.threshold_pct = threshold_pct
        self.history: deque[tuple[float, float]] = deque()  # (timestamp, price), oldest first
        self._halted = False

    def on_price(self, timestamp: float, price: float) -> None:
        self.history.append((timestamp, price))

        # evict entries that have fallen OUT of the rolling window --
        # anything at or before (timestamp - window_seconds) is too old
        cutoff = timestamp - self.window_seconds
        while self.history and self.history[0][0] <= cutoff:
            self.history.popleft()

        oldest_price = self.history[0][1]  # earliest price still inside the window
        move_pct = abs(price - oldest_price) / oldest_price
        self._halted = move_pct > self.threshold_pct

    def is_halted(self) -> bool:
        return self._halted

cb = CircuitBreaker(window_seconds=60, threshold_pct=0.05)
cb.on_price(0, 100.0)
cb.on_price(45, 103.0)
cb.on_price(70, 96.0)
print(cb.is_halted())  # True -- 96 vs 103 (oldest price still in the 60s window) is a 6.8% move`,
    language: "python",
    complexity: { time: "O(1) amortized per on_price", space: "O(w), the number of prices within one window" },
  },
];
