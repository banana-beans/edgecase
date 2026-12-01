import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-01
// K closest fill prices to a reference price (heap), the longest
// window where order-book imbalance stays above a threshold
// (sliding window / monotonic deque), max profit with exactly
// two non-overlapping trades under a minimum holding period (DP
// stock variant), the gambler's-ruin probability a mean-reverting
// spread hits its take-profit before its stop-loss (probability),
// and a FIFO tax-lot cost-basis tracker (design).
// ============================================================

export const financeBatch20261201: LeetCodeProblem[] = [
  {
    id: "lc-20261201-k-closest-fills-to-reference-price",
    title: "K Closest Fill Prices to a Reference Price, Streaming",
    difficulty: "medium",
    topics: ["heap", "hash-map"],
    problem:
      "Design a tracker that supports add_fill(price), called once per incoming trade print, and k_closest(ref_price, k), which returns the k fill prices seen so far whose absolute distance to ref_price is smallest (ties broken by the smaller price first).",
    examples: [
      {
        input: "add_fill(101); add_fill(98); add_fill(104); add_fill(100); k_closest(ref_price=100, k=2)",
        output: "[100, 101]",
        explanation:
          "Distances to 100 are |101-100|=1, |98-100|=2, |104-100|=4, |100-100|=0. The two smallest distances belong to 100 and 101.",
      },
    ],
    constraints: ["up to 10^5 calls to add_fill", "k <= number of fills recorded so far at query time"],
    approach:
      "Keep every fill in a sorted container (a balanced structure such as a sorted list via bisect.insort, or a sortedcontainers.SortedList in practice) so add_fill is O(log n) to insert in sorted position. On a query, binary-search for where ref_price would land, then expand outward from that position with two pointers, always taking whichever of the left or right candidate is currently closer (and the smaller value on a tie), which is the same two-pointer merge idea used in LeetCode 658 (Find K Closest Elements) adapted to a dynamically growing array instead of a fixed one. This keeps each query O(log n + k) instead of resorting or rescanning all fills from scratch every time.",
    code: `import bisect


class ClosestFillTracker:
    def __init__(self) -> None:
        self.prices: list[float] = []  # kept sorted at all times

    def add_fill(self, price: float) -> None:
        bisect.insort(self.prices, price)  # O(log n) search, O(n) shift -- fine at this scale

    def k_closest(self, ref_price: float, k: int) -> list[float]:
        pos = bisect.bisect_left(self.prices, ref_price)
        left, right = pos - 1, pos
        result: list[float] = []

        for _ in range(k):
            left_dist = ref_price - self.prices[left] if left >= 0 else float("inf")
            right_dist = self.prices[right] - ref_price if right < len(self.prices) else float("inf")

            if left_dist <= right_dist:  # tie favors the smaller (left) value
                result.append(self.prices[left])
                left -= 1
            else:
                result.append(self.prices[right])
                right += 1

        return sorted(result)


tracker = ClosestFillTracker()
for p in [101, 98, 104, 100]:
    tracker.add_fill(p)
print(tracker.k_closest(ref_price=100, k=2))
# [100, 101]`,
    language: "python",
    complexity: { time: "O(n) per add_fill (insert into sorted list), O(k) per query after an O(log n) search", space: "O(n)" },
    leetcodeNumber: 658,
  },
  {
    id: "lc-20261201-longest-window-imbalance-above-threshold",
    title: "Longest Window Where Order-Book Imbalance Stays Above a Threshold",
    difficulty: "medium",
    topics: ["sliding-window", "monotonic-deque"],
    problem:
      "Given a sequence of order-book imbalance readings (bid volume minus ask volume, divided by total volume, one value per snapshot) and a threshold, find the length of the longest contiguous window in which EVERY reading is at or above the threshold.",
    examples: [
      {
        input: "imbalance = [0.2, 0.5, 0.6, 0.1, 0.7, 0.8, 0.9], threshold = 0.5",
        output: "3",
        explanation:
          "The longest run of consecutive values all >= 0.5 is [0.7, 0.8, 0.9] (also [0.5, 0.6] has length 2), so the answer is 3.",
      },
    ],
    constraints: ["1 <= imbalance.length <= 10^5", "-1 <= imbalance[i] <= 1", "-1 <= threshold <= 1"],
    approach:
      "This doesn't need a monotonic deque at all once you notice the condition is a simple per-element threshold check, not a range-min/max query -- it reduces to the classic 'longest run satisfying a per-element predicate' pattern: walk once, reset a running counter to 0 whenever a reading falls below the threshold, otherwise increment it and track the running maximum. The monotonic-deque machinery earns its keep only if the condition were instead about a WINDOW's min or max (e.g. 'longest window where imbalance never swings more than X from its own rolling average'), so recognizing which of the two problem shapes you actually have -- per-element threshold vs windowed min/max -- is the real skill being tested here, and picking the simpler O(n) single pass over a needless deque is the better answer.",
    code: `def longest_window_above_threshold(imbalance: list[float], threshold: float) -> int:
    best = 0
    current = 0

    for value in imbalance:
        if value >= threshold:
            current += 1
            best = max(best, current)
        else:
            current = 0  # streak broken, restart from the next reading

    return best


print(longest_window_above_threshold([0.2, 0.5, 0.6, 0.1, 0.7, 0.8, 0.9], threshold=0.5))
# 3`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261201-two-trades-min-holding-period",
    title: "Maximum Profit With Exactly Two Non-Overlapping Trades and a Minimum Holding Period",
    difficulty: "hard",
    topics: ["dynamic-programming"],
    problem:
      "Given daily prices and an integer min_hold, find the maximum total profit from exactly two non-overlapping round-trip trades (buy then sell, fully closing before opening the next), where each trade must be held for at least min_hold days (sell day minus buy day >= min_hold). Return 0 if no valid pair of trades is profitable.",
    examples: [
      {
        input: "prices = [3, 1, 4, 8, 2, 9, 1, 10], min_hold = 2",
        output: "15",
        explanation:
          "Buy at index 1 (price 1), sell at index 3 (price 8): held 2 days, profit 7. Buy at index 4 (price 2), sell at index 7 (price 10): held 3 days, profit 8. These two trades don't overlap and both respect the minimum 2-day hold, giving a combined profit of 7 + 8 = 15, which beats any single best trade taken alone.",
      },
    ],
    constraints: ["2 <= prices.length <= 2000", "1 <= min_hold <= prices.length - 1"],
    approach:
      "First build best_single[j] = the maximum profit from ONE valid (holding-period-respecting) trade that sells at or before day j, using the standard 'track the running minimum buy price seen so far, but only among days at least min_hold earlier' trick -- maintained with a running minimum over prices[0 .. i - min_hold]. Then build best_single_suffix[j] = the maximum profit from one valid trade that BUYS at or after day j, symmetric but scanning right to left with a running maximum sell price. The answer is the best split point: max over every day i of best_single[i] + best_single_suffix[i + 1], which is exactly the 'best one trade ending by i, plus best one trade starting after i' decomposition used in the classic Best Time to Buy and Sell Stock III, with the minimum-holding-period constraint folded into how each single-trade profit array is built.",
    code: `def max_profit_two_trades_min_hold(prices: list[int], min_hold: int) -> int:
    n = len(prices)
    if n < 2 * min_hold:
        return 0

    # best_before[i] = max profit from one valid trade that sells on or before day i
    best_before = [0] * n
    running_min = prices[0]
    for i in range(1, n):
        if i >= min_hold:
            running_min = min(running_min, prices[i - min_hold])
        best_before[i] = max(best_before[i - 1], prices[i] - running_min)

    # best_after[i] = max profit from one valid trade that buys on or after day i
    best_after = [0] * (n + 1)
    running_max = prices[-1]
    for i in range(n - 2, -1, -1):
        if i + min_hold <= n - 1:
            running_max = max(running_max, prices[i + min_hold])
        best_after[i] = max(best_after[i + 1], running_max - prices[i])

    # split the timeline at every possible boundary and combine one trade on each side
    best = 0
    for split in range(n):
        best = max(best, best_before[split] + best_after[split + 1])

    return best


print(max_profit_two_trades_min_hold([3, 1, 4, 8, 2, 9, 1, 10], min_hold=2))
# 15 -- buy@1 sell@3 (profit 7) plus buy@4 sell@7 (profit 8)`,
    language: "python",
    complexity: { time: "O(n)", space: "O(n)" },
    leetcodeNumber: 123,
  },
  {
    id: "lc-20261201-gamblers-ruin-spread-take-profit-vs-stop-loss",
    title: "Probability a Mean-Reverting Spread Hits Its Take-Profit Before Its Stop-Loss",
    difficulty: "hard",
    topics: ["probability", "markov-chain", "math"],
    problem:
      "A pairs-trade spread starts at integer level 0 and moves +1 with probability p or -1 with probability 1-p each tick, independently. You exit with a win if the spread reaches +a (take-profit) and with a loss if it reaches -b (stop-loss) first, where a and b are positive integers. Return the probability the spread hits the take-profit before the stop-loss.",
    examples: [
      {
        input: "p = 0.5, a = 3, b = 2",
        output: "0.4",
        explanation:
          "For a fair random walk (p = 0.5), the probability of reaching +a before -b from 0 is simply b / (a + b) = 2 / 5 = 0.4 -- the symmetric case reduces to a ratio of distances, with no exponential terms needed.",
      },
    ],
    constraints: ["0 < p < 1", "1 <= a, b <= 10^4"],
    approach:
      "This is the classic gambler's ruin problem. Let P(k) be the probability of reaching +a before -b starting from level k (with -b <= k <= a). The recurrence is P(k) = p * P(k+1) + (1-p) * P(k-1), with boundary conditions P(a) = 1 and P(-b) = 0. For p != 0.5, the closed-form solution involves the ratio r = (1-p)/p: P(k) = (1 - r^(k + b)) / (1 - r^(a + b)); for the symmetric case p = 0.5 this formula is a 0/0 indeterminate form and the correct limiting answer is instead the simple linear ratio P(k) = (k + b) / (a + b). The key interview insight is recognizing BOTH branches are needed -- naively plugging p = 0.5 into the p != 0.5 formula divides by zero, and candidates who only memorize one case miss it.",
    code: `def prob_take_profit_before_stop_loss(p: float, a: int, b: int) -> float:
    if abs(p - 0.5) < 1e-12:
        # symmetric random walk: probability is just the ratio of distances
        return b / (a + b)

    r = (1 - p) / p
    # starting level k = 0
    return (1 - r ** b) / (1 - r ** (a + b))


print(round(prob_take_profit_before_stop_loss(p=0.5, a=3, b=2), 4))
# 0.4

print(round(prob_take_profit_before_stop_loss(p=0.55, a=3, b=2), 4))
# > 0.4 -- a favorable per-tick drift raises the odds of hitting take-profit first`,
    language: "python",
    complexity: { time: "O(log(a+b)) for the power terms via exponentiation by squaring, effectively O(1) for practical a, b", space: "O(1)" },
  },
  {
    id: "lc-20261201-design-fifo-cost-basis-tracker",
    title: "Design a FIFO Tax-Lot Cost-Basis Tracker",
    difficulty: "medium",
    topics: ["design", "queue"],
    problem:
      "Design a position tracker that supports buy(shares, price), which records a new tax lot, and sell(shares, price), which closes out shares using First-In-First-Out lot order and returns the realized P&L from that sale. Selling may consume shares across multiple lots, including partially consuming a lot.",
    examples: [
      {
        input: "buy(100, 10); buy(50, 12); sell(120, 15)",
        output: "560",
        explanation:
          "FIFO consumes the oldest lot first: 100 shares from the first lot (cost 10) plus 20 shares from the second lot (cost 12). Realized P&L = 100*(15-10) + 20*(15-12) = 500 + 60 = 560.",
      },
    ],
    constraints: ["up to 10^5 calls to buy and sell combined", "a sell never requests more shares than are currently held in open lots"],
    approach:
      "Maintain a deque of (shares, cost_basis_price) tuples in arrival order -- FIFO means the oldest lot (front of the deque) is always consumed first. On each sell, repeatedly look at the front lot: if it has fewer shares than still needed, consume it entirely (add its full P&L contribution, pop it, continue), otherwise consume only the needed portion (add partial P&L, decrement that lot's remaining shares in place, and stop). Each lot is popped from the deque at most once over its lifetime, so the amortized per-share cost of matching sales against lots is O(1), making the whole tracker O(1) amortized per call despite a sell sometimes walking across several lots.",
    code: `from collections import deque


class FifoCostBasisTracker:
    def __init__(self) -> None:
        self.lots: deque[list[float]] = deque()  # each entry: [shares_remaining, cost_price]

    def buy(self, shares: float, price: float) -> None:
        self.lots.append([shares, price])

    def sell(self, shares: float, price: float) -> float:
        remaining_to_sell = shares
        realized_pnl = 0.0

        while remaining_to_sell > 0:
            lot_shares, lot_price = self.lots[0]
            matched = min(lot_shares, remaining_to_sell)

            realized_pnl += matched * (price - lot_price)
            remaining_to_sell -= matched
            self.lots[0][0] -= matched

            if self.lots[0][0] == 0:
                self.lots.popleft()  # this lot is fully consumed, move to the next-oldest

        return realized_pnl


tracker = FifoCostBasisTracker()
tracker.buy(100, 10)
tracker.buy(50, 12)
print(tracker.sell(120, 15))
# 100 shares @ cost 10 -> profit 500, plus 20 shares @ cost 12 -> profit 60 => 560.0`,
    language: "python",
    complexity: { time: "O(1) amortized per buy/sell call", space: "O(open lots)" },
  },
];
