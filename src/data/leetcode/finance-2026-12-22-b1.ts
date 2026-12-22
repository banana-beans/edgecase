import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-22
// A heap-based k-closest problem over trade prices, a sliding
// window using two monotonic deques to bound a window's full
// high-minus-low range, a bounded-transaction stock DP with a
// flat per-round-trip fee, a biased (p != 0.5) gambler's ruin
// probability problem, and a design problem for an average-cost
// (not FIFO) position tracker.
// ============================================================

export const financeBatch20261222: LeetCodeProblem[] = [
  {
    id: "lc-20261222-k-closest-trades-to-last-price",
    title: "K Closest Trades to the Last Traded Price by Absolute Price Distance",
    difficulty: "medium",
    topics: ["heap"],
    problem:
      "Given a list of trade prices from a session and a reference price last_price, return the K trades whose price is closest to last_price (by absolute distance), in any order. Break distance ties by preferring the trade that occurred earlier in the list.",
    examples: [
      {
        input: "prices=[100,105,98,102,110], last_price=101, K=3",
        output: "[100,102,98]",
        explanation:
          "Distances from 101 are 1,4,3,1,9. Sorted by (distance, index) to break the tie between 100 and 102 (both distance 1) in favor of the earlier index: 100 (d=1,idx0), 102 (d=1,idx3), 98 (d=3,idx2) are the 3 closest.",
      },
    ],
    constraints: ["1 <= K <= len(prices) <= 10^5"],
    approach:
      "This is the k-closest-points pattern adapted to 1-D distance with an explicit tie-break rule. heapq.nsmallest(k, ..., key=...) is the right tool: it maintains a heap of size k internally and runs in O(n log k), rather than sorting the full list in O(n log n) just to take the first k. The key tuple (distance, index) makes the tie-break for equal distances fall out automatically, since Python compares tuples lexicographically and a smaller original index naturally sorts first whenever two distances are equal.",
    code: `import heapq

def k_closest_trades(prices: list[float], last_price: float, k: int) -> list[float]:
    # heapq.nsmallest maintains a heap internally -- O(n log k), not O(n log n)
    # key tuple (distance, index): ties on distance fall back to earlier index
    closest_indices = heapq.nsmallest(
        k, range(len(prices)), key=lambda i: (abs(prices[i] - last_price), i)
    )
    return [prices[i] for i in closest_indices]

print(k_closest_trades([100, 105, 98, 102, 110], 101, 3))
# [100, 102, 98]`,
    language: "python",
    complexity: { time: "O(n log k)", space: "O(k)" },
  },
  {
    id: "lc-20261222-longest-window-range-within-band",
    title: "Longest Window Where High Minus Low Stays Within a Fixed Tick Band (Monotonic Deque Max and Min)",
    difficulty: "medium",
    topics: ["sliding-window", "monotonic-deque"],
    problem:
      "Given a list of tick prices and a threshold band, find the length of the longest contiguous window where (max price in window) minus (min price in window) is less than or equal to band. Unlike checking only adjacent differences, this bounds the full range of the window.",
    examples: [
      {
        input: "prices=[100,102,99,101,108,107], band=3",
        output: "4",
        explanation:
          "The window [100,102,99,101] has max=102, min=99, range=3 <= 3, length 4. Extending to include 108 gives max=108, min=99, range=9, which breaks the band, so 4 is the longest valid window.",
      },
    ],
    constraints: ["1 <= n <= 10^5", "0 < band"],
    approach:
      "A naive approach recomputes the min and max of every candidate window from scratch, costing O(n) per window and O(n^2) overall. The standard fix is two monotonic deques -- one tracking candidate maxima (strictly decreasing front to back) and one tracking candidate minima (strictly increasing front to back) -- maintained alongside a two-pointer sliding window: advance the right pointer, push onto both deques after popping any now-dominated entries from the back, then while the window's current max minus min exceeds band, advance the left pointer and drop any deque entries that fell outside the window from the front. Each index enters and leaves each deque at most once across the whole scan, so the total work stays O(n) despite the window's length being arbitrary rather than fixed.",
    code: `from collections import deque

def longest_window_within_band(prices: list[float], band: float) -> int:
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

        # shrink from the left until the window's range fits the band
        while prices[max_deque[0]] - prices[min_deque[0]] > band:
            left += 1
            if max_deque[0] < left:
                max_deque.popleft()
            if min_deque[0] < left:
                min_deque.popleft()

        best = max(best, right - left + 1)

    return best

print(longest_window_within_band([100, 102, 99, 101, 108, 107], 3))
# 4`,
    language: "python",
    complexity: { time: "O(n)", space: "O(n) worst case for the deques" },
  },
  {
    id: "lc-20261222-max-profit-at-most-k-transactions-with-fee",
    title: "Maximum Profit With At Most K Buy-Sell Transactions, Each Round Trip Charged a Flat Fee",
    difficulty: "hard",
    topics: ["dynamic-programming"],
    problem:
      "Given daily prices, a transaction limit K, and a flat fee charged once per completed round trip (buy then sell), find the maximum profit from at most K non-overlapping transactions. You may never hold more than one share at a time.",
    examples: [
      {
        input: "prices=[3,1,4,8,2,9], K=2, fee=2",
        output: "10",
        explanation:
          "Two round trips: buy at 1 sell at 8 (profit 7), buy at 2 sell at 9 (profit 7), total raw profit 14, minus the flat fee of 2 charged per completed round trip (2 trips x 2 = 4), net 10. A single big round trip (buy at 1, sell at 9) only nets 8-2=6, worse despite using fewer transactions -- the extra trip still clears its own fee and then some.",
      },
    ],
    constraints: ["1 <= days <= 10^4", "0 <= K <= 1000", "prices, fee >= 0"],
    approach:
      "This is the bounded-transaction stock DP (the 'Best Time to Buy and Sell Stock IV' shape) with a fee folded into the sell step. Track two arrays indexed by transaction count j from 1..K: hold[j] is the best profit while currently holding a share on transaction j, and sold[j] is the best profit having just completed transaction j's sale. Each day, in ascending j order, update hold[j] = max(hold[j], sold[j-1] - price) -- opening transaction j, funded by transaction j-1's completed profit -- then sold[j] = max(sold[j], hold[j] + price - fee), closing transaction j and paying the fee exactly once, at the sell. Charging the fee at the sell rather than the buy is an arbitrary but clean convention; it only needs to be charged once per completed round trip.",
    code: `def max_profit_k_transactions_with_fee(
    prices: list[float], k: int, fee: float
) -> float:
    if k == 0 or not prices:
        return 0.0

    # hold[j]: best profit currently holding a share, on transaction j
    # sold[j]: best profit having completed exactly j transactions
    hold = [float("-inf")] * (k + 1)
    sold = [0.0] * (k + 1)

    for price in prices:
        for j in range(1, k + 1):
            # open transaction j, funded by transaction j-1's completed profit
            hold[j] = max(hold[j], sold[j - 1] - price)
            # close transaction j -- fee charged once, at the sell
            sold[j] = max(sold[j], hold[j] + price - fee)

    return max(sold)

print(max_profit_k_transactions_with_fee([3, 1, 4, 8, 2, 9], 2, 2))
# 10.0`,
    language: "python",
    complexity: { time: "O(n*k)", space: "O(k)" },
  },
  {
    id: "lc-20261222-biased-random-walk-gamblers-ruin",
    title: "Probability a Biased Random Walk (Up-Probability p != 0.5) Hits a Stop-Loss Before a Take-Profit",
    difficulty: "medium",
    topics: ["probability", "dynamic-programming"],
    problem:
      "A price starts at integer position 0 between -stop and +target (stop, target > 0). Each step it moves +1 with probability p and -1 with probability (1-p), where p is not necessarily 0.5. Compute the probability it hits -stop before +target.",
    examples: [
      {
        input: "stop=2, target=3, p=0.4",
        output: "0.8103",
        explanation:
          "The walk is biased downward (p=0.4 < 0.5), on top of the stop-loss already being closer than the target, so hitting the stop-loss first is likely. Reindexing so -stop is offset 0 and +target is offset N=5, starting at offset i=2, the gambler's-ruin closed form gives (r^2 - r^5)/(1 - r^5) with r=(1-p)/p=1.5, which evaluates to about 0.8103.",
      },
    ],
    constraints: ["1 <= stop <= 10^4", "1 <= target <= 10^4", "0 < p < 1"],
    approach:
      "The fair-walk gambler's ruin formula, target/(stop+target), only holds when p=0.5, because that's the one case where position is a martingale and the recurrence P(x) = p*P(x+1) + (1-p)*P(x-1) collapses to a linear function of x. For a biased walk, reindex positions so the stop-loss barrier is offset 0 and the take-profit barrier is offset N=stop+target, starting at offset i=stop. The classic gambler's-ruin closed form for the probability of hitting 0 before N with per-step win probability p is (r^i - r^N) / (1 - r^N), where r=(1-p)/p is the odds ratio against winning each step -- the characteristic equation for the biased recurrence has two distinct roots (1 and r) instead of a repeated root, so the general solution is a combination of powers of r rather than a straight line. Always special-case p=0.5 separately, since r=1 there and the general formula divides by zero.",
    code: `def prob_stop_before_target_biased(stop: int, target: int, p: float) -> float:
    if p == 0.5:
        # fair-walk special case -- the general formula divides by zero here
        return target / (stop + target)

    r = (1 - p) / p  # odds ratio against an up-move each step
    n = stop + target
    i = stop  # offset of the start from the stop-loss barrier
    return (r**i - r**n) / (1 - r**n)

print(round(prob_stop_before_target_biased(2, 3, 0.4), 4))
# 0.8103

# Monte Carlo sanity check against the closed form
import numpy as np
rng = np.random.default_rng(0)

def simulate(stop: int, target: int, p: float, trials: int = 20000) -> float:
    hits_stop = 0
    for _ in range(trials):
        pos = 0
        while -stop < pos < target:
            pos += 1 if rng.random() < p else -1
        if pos <= -stop:
            hits_stop += 1
    return hits_stop / trials

print(round(simulate(2, 3, 0.4), 2))
# roughly 0.80-0.82, consistent with the closed form`,
    language: "python",
    complexity: { time: "O(1) for the closed form", space: "O(1)" },
  },
  {
    id: "lc-20261222-design-average-cost-position-tracker",
    title: "Design an Average-Cost Position Tracker That Realizes P&L on Partial Sells Using a Running Weighted-Average Basis",
    difficulty: "medium",
    topics: ["design", "hash-map"],
    problem:
      "Design a position tracker supporting buy(symbol, qty, price) and sell(symbol, qty, price), using the AVERAGE COST method (not FIFO): every buy updates a single running weighted-average cost basis for that symbol's whole position, and every sell realizes P&L against that one blended average, not against specific lots. Also support position(symbol) returning the current (quantity, average_cost) and realized_pnl() returning total realized P&L across all symbols so far.",
    examples: [
      {
        input: "buy('AAPL',10,100.0); buy('AAPL',10,110.0); sell('AAPL',5,120.0); position('AAPL')",
        output: "(15.0, 105.0), realized P&L from the sell = 75.0",
        explanation:
          "The two buys blend into one average cost: (10*100 + 10*110)/20 = 105. The sell realizes 5*(120-105)=75 and only reduces quantity to 15 -- the average cost itself doesn't change on a sell, since you're drawing down one blended basis, not consuming a specific lot.",
      },
    ],
    constraints: ["sell qty never exceeds current held qty", "qty, price > 0"],
    approach:
      "The defining feature of average-cost (vs FIFO) is that a BUY blends into one number instead of appending a new lot: new_avg_cost = (old_qty*old_avg_cost + buy_qty*buy_price) / (old_qty+buy_qty), and the position's quantity just increases with no lot list to maintain at all. A SELL is simpler than FIFO's lot-walking logic: realized P&L is just sell_qty*(sell_price - current_average_cost), and the average cost doesn't change on a sell -- only the quantity shrinks, since you're drawing down a single blended basis rather than consuming lots at different costs. This tracker needs O(1) state per symbol (one running quantity and one running average), versus FIFO's O(number of open lots).",
    code: `class AverageCostPositionTracker:
    def __init__(self) -> None:
        # symbol -> [quantity, average_cost]
        self.positions: dict[str, list[float]] = {}
        self.total_realized_pnl: float = 0.0

    def buy(self, symbol: str, qty: float, price: float) -> None:
        if symbol not in self.positions:
            self.positions[symbol] = [0.0, 0.0]
        old_qty, old_avg = self.positions[symbol]
        new_qty = old_qty + qty
        # blend the new fill into one running average -- no lot list at all
        new_avg = (old_qty * old_avg + qty * price) / new_qty
        self.positions[symbol] = [new_qty, new_avg]

    def sell(self, symbol: str, qty: float, price: float) -> float:
        current_qty, avg_cost = self.positions[symbol]
        # average cost doesn't change on a sell -- only quantity shrinks
        realized = qty * (price - avg_cost)
        self.total_realized_pnl += realized
        self.positions[symbol] = [current_qty - qty, avg_cost]
        return realized

    def position(self, symbol: str) -> tuple[float, float]:
        qty, avg_cost = self.positions.get(symbol, [0.0, 0.0])
        return (qty, avg_cost)

    def realized_pnl(self) -> float:
        return self.total_realized_pnl

tracker = AverageCostPositionTracker()
tracker.buy("AAPL", 10, 100.0)
tracker.buy("AAPL", 10, 110.0)
tracker.sell("AAPL", 5, 120.0)
print(tracker.position("AAPL"))     # (15.0, 105.0)
print(tracker.realized_pnl())       # 75.0`,
    language: "python",
    complexity: { time: "O(1) per operation", space: "O(number of distinct symbols)" },
  },
];
