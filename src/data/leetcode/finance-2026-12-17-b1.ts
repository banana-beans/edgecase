import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-17
// A running-median order-book spread problem solved with two
// heaps, a minimum-window-substring variant for finding the
// smallest trade window covering every required venue, a
// cooldown-plus-fee stock DP, a gambler's-ruin closed form for
// a market maker's inventory hitting a cap before zero, and a
// design problem for a price-time-priority limit order book.
// ============================================================

export const financeBatch20261217: LeetCodeProblem[] = [
  {
    id: "lc-20261217-running-median-bid-ask-spread-two-heaps",
    title: "Running Median of the Bid-Ask Spread Using Two Heaps",
    difficulty: "medium",
    topics: ["heap"],
    problem:
      "Quotes arrive one at a time, each carrying a bid-ask spread. After every new quote, report the running median spread seen so far, without re-sorting the full history on each update.",
    examples: [
      {
        input: "spreads=[5,2,8,1]",
        output: "[5, 3.5, 5, 3.5]",
        explanation:
          "After [5] the median is 5; after [5,2] it's (2+5)/2=3.5; after [5,2,8] it's 5; after [5,2,8,1] the sorted values are [1,2,5,8] and the median is (2+5)/2=3.5.",
      },
    ],
    constraints: ["1 <= number of quotes <= 10^5", "0 <= spread <= 10^4"],
    approach:
      "Split the running history into two heaps: a max-heap holding the smaller half of values and a min-heap holding the larger half, kept balanced so their sizes never differ by more than one. On each new value, push it into whichever heap it belongs based on the current max-heap's top, then rebalance by moving one element across if the sizes drift apart. The median is then either the max-heap's top (odd total count) or the average of both heaps' tops (even count) -- O(log n) to insert, O(1) to read the median, versus O(n log n) to re-sort from scratch every time.",
    code: `import heapq

class RunningMedian:
    def __init__(self):
        self.lo: list[float] = []   # max-heap (negated) -- smaller half
        self.hi: list[float] = []   # min-heap -- larger half

    def add(self, value: float) -> float:
        if self.lo and value > -self.lo[0]:
            heapq.heappush(self.hi, value)
        else:
            heapq.heappush(self.lo, -value)

        # rebalance so the two halves never differ by more than one element
        if len(self.lo) > len(self.hi) + 1:
            heapq.heappush(self.hi, -heapq.heappop(self.lo))
        elif len(self.hi) > len(self.lo):
            heapq.heappush(self.lo, -heapq.heappop(self.hi))

        if len(self.lo) > len(self.hi):
            return -self.lo[0]
        return (-self.lo[0] + self.hi[0]) / 2

rm = RunningMedian()
print([rm.add(x) for x in [5, 2, 8, 1]])
# [5, 3.5, 5, 3.5]`,
    language: "python",
    complexity: { time: "O(log n) per update", space: "O(n)" },
  },
  {
    id: "lc-20261217-min-window-all-venues-covered",
    title: "Smallest Window of Trades Containing a Fill From Every Required Venue",
    difficulty: "hard",
    topics: ["sliding-window", "hash-map"],
    problem:
      "Given a sequence of trade venue tags and a set of required venues, find the length of the smallest contiguous window of trades that contains at least one fill from every required venue.",
    examples: [
      {
        input:
          "trades=['NYSE','NASDAQ','NYSE','ARCA','NASDAQ'], required={'NYSE','ARCA','NASDAQ'}",
        output: "3",
        explanation:
          "The window at indices 1-3 (NASDAQ, NYSE, ARCA) already covers all three required venues in length 3 -- no shorter window can, since it needs at least one fill per required venue.",
      },
    ],
    constraints: ["1 <= number of trades <= 10^5", "1 <= number of required venues <= 26"],
    approach:
      "This is the minimum-window-substring pattern. Track how many of the required venues are currently 'satisfied' inside the window with a counts dict and a satisfied counter. Expand the window by moving right forward, incrementing counts.; each time a required venue's count crosses from 0 to 1, bump satisfied. Once satisfied equals the number of required venues, the window is valid, so shrink from the left as far as possible while it stays valid, recording the shortest length seen -- decrementing counts on the way out and dropping satisfied back down the moment a required venue's count returns to 0. Every trade enters and leaves the window at most once, so the whole scan is O(n).",
    code: `from collections import defaultdict

def smallest_window_all_venues(trades: list[str], required: set[str]) -> int:
    need = len(required)
    counts: dict[str, int] = defaultdict(int)
    satisfied = 0
    left = 0
    best = float("inf")

    for right, venue in enumerate(trades):
        if venue in required:
            counts[venue] += 1
            if counts[venue] == 1:
                satisfied += 1

        # window is valid -- shrink from the left as far as it stays valid
        while satisfied == need:
            best = min(best, right - left + 1)
            left_venue = trades[left]
            if left_venue in required:
                counts[left_venue] -= 1
                if counts[left_venue] == 0:
                    satisfied -= 1
            left += 1

    return best if best != float("inf") else -1

print(smallest_window_all_venues(
    ["NYSE", "NASDAQ", "NYSE", "ARCA", "NASDAQ"], {"NYSE", "ARCA", "NASDAQ"}
))
# 3`,
    language: "python",
    complexity: { time: "O(n)", space: "O(number of required venues)" },
  },
  {
    id: "lc-20261217-max-profit-cooldown-fee",
    title: "Maximum Trading Profit With a Cooldown Day and a Per-Trade Fee",
    difficulty: "hard",
    topics: ["dynamic-programming"],
    problem:
      "Given a stock's daily prices, find the maximum profit from unlimited buy/sell transactions, where after selling you must wait one full cooldown day before buying again, and every completed round trip costs a flat fee.",
    examples: [
      {
        input: "prices=[1,3,2,8,4,9], fee=2",
        output: "8",
        explanation:
          "Buy at 1, sell at 8 for a 7-2=5 profit after the fee, cooldown the next day, then buy at 4 and sell at 9 for a 5-2=3 profit -- total 8. Trying to also trade the small 2-to-3 wiggle doesn't help once its own fee is paid.",
      },
    ],
    constraints: ["1 <= number of days <= 10^5", "0 <= price, fee <= 10^4"],
    approach:
      "Track three running states instead of a full day-by-day branching search: held (currently holding a share), sold (just sold today, so tomorrow is a forced cooldown), and rest (not holding, free to buy). Each day's held can come from staying held or buying out of rest; each day's sold comes only from selling out of held, with the fee subtracted there; each day's rest comes from staying in rest or advancing out of yesterday's sold cooldown. Carrying only the previous day's three values forward turns an exponential-looking decision tree into O(n) time and O(1) space.",
    code: `def max_profit_cooldown_fee(prices: list[float], fee: float) -> float:
    if not prices:
        return 0.0

    held = -prices[0]   # holding a share, net of its purchase price
    sold = 0.0           # just sold today -- tomorrow is a forced cooldown
    rest = 0.0           # not holding, free to buy today

    for price in prices[1:]:
        prev_held, prev_sold, prev_rest = held, sold, rest
        held = max(prev_held, prev_rest - price)
        sold = prev_held + price - fee
        rest = max(prev_rest, prev_sold)

    return max(sold, rest)

print(max_profit_cooldown_fee([1, 3, 2, 8, 4, 9], fee=2))
# 8`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261217-gamblers-ruin-inventory-cap",
    title: "Gambler's Ruin: Probability a Market Maker's Inventory Hits a Cap Before Zero",
    difficulty: "medium",
    topics: ["probability", "markov-chain"],
    problem:
      "A market maker's inventory starts at i shares. Each tick it goes up by one share with probability p (a buy order gets filled against them) or down by one share with probability 1-p, independently each tick. Compute the probability that inventory reaches a cap of N shares before it ever reaches 0, as a function of i, p, and N.",
    examples: [
      {
        input: "i=3, N=10, p=0.5",
        output: "0.3",
        explanation:
          "At p=0.5 the walk is symmetric, so the classic gambler's-ruin result collapses to a linear ramp: probability of reaching N before 0 starting from i is just i/N = 3/10 = 0.3.",
      },
    ],
    constraints: ["0 <= i <= N", "0 < N <= 10^6", "0 < p < 1"],
    approach:
      "This is the textbook gambler's ruin random walk. Let P(i) be the probability of hitting N before 0 starting from i. Setting up the first-step recurrence P(i) = p*P(i+1) + (1-p)*P(i-1) with boundary conditions P(0)=0 and P(N)=1 and solving it gives a closed form, not something you need to simulate or DP from scratch: for p != 0.5, P(i) = (1 - (q/p)^i) / (1 - (q/p)^N) where q = 1-p; for the symmetric p=0.5 case the closed form degenerates (division by a vanishing denominator), and the limit works out to the simple linear ramp P(i) = i/N. Evaluating the formula directly is O(1) once you remember to special-case p=0.5 rather than dividing by zero.",
    code: `def prob_hits_cap_first(i: int, cap: int, p: float) -> float:
    if p == 0.5:
        return i / cap   # symmetric walk: the closed form's limiting case

    q = 1 - p
    ratio = q / p
    # P(i) = (1 - ratio**i) / (1 - ratio**cap), from solving the
    # first-step recurrence with boundaries P(0)=0, P(cap)=1
    return (1 - ratio ** i) / (1 - ratio ** cap)

print(round(prob_hits_cap_first(i=3, cap=10, p=0.5), 4))   # 0.3
print(round(prob_hits_cap_first(i=3, cap=10, p=0.45), 4))  # < 0.3 -- a slight sell bias
# makes reaching the inventory cap (more buys absorbed) less likely`,
    language: "python",
    complexity: { time: "O(1) via the closed form (O(N) if solved by DP instead)", space: "O(1)" },
  },
  {
    id: "lc-20261217-design-limit-order-book-matcher",
    title: "Design a Limit Order Book That Matches Crossing Orders and Reports Best Bid/Ask",
    difficulty: "hard",
    topics: ["design", "heap"],
    problem:
      "Design a limit order book. add_order(side, price, size, time) tries to match the incoming order against resting opposite-side orders at prices that cross (a buy at or above the best ask, or a sell at or below the best bid), filling price-time priority first and resting any unfilled remainder; best_bid() and best_ask() return the current best resting price on each side, or None if that side is empty.",
    examples: [
      {
        input:
          "add_order('sell',101,5,t=0); add_order('sell',100,3,t=1); add_order('buy',101,4,t=2); best_bid(); best_ask()",
        output: "[None, 100]",
        explanation:
          "The incoming buy at 101 matches the cheapest resting ask first (100, better price than 101), fully filling its 3 shares, then takes the remaining 1 share from the 101 ask, leaving no resting buy (best_bid is None) and 4 shares still resting on the 101 ask (best_ask is 101).",
      },
    ],
    constraints: ["1 <= size <= 10^6", "0 < price <= 10^6", "time strictly increasing across calls"],
    approach:
      "Keep bids in a max-heap and asks in a min-heap, each entry keyed as (price_for_heap_order, time, size) so that within a price level, earlier time sorts first -- that's price-time priority in one key. On a new order, repeatedly peek the best price on the OPPOSITE side; while it exists and crosses (ask <= incoming buy price, or bid >= incoming sell price), match as much size as possible against it, popping that resting order if fully consumed or shrinking it in place if only partially filled. Once nothing left to cross, rest any remaining size of the incoming order on its own side. Lazily skip over heap entries that were fully consumed by an earlier match rather than searching the heap for them, since heaps don't support efficient arbitrary deletion.",
    code: `import heapq

class LimitOrderBook:
    def __init__(self):
        self.bids: list[tuple[float, int, int]] = []  # (-price, time, size), max-heap via negation
        self.asks: list[tuple[float, int, int]] = []  # (price, time, size), min-heap

    def add_order(self, side: str, price: float, size: int, time: int) -> None:
        book, other = (self.bids, self.asks) if side == "buy" else (self.asks, self.bids)
        crosses = (lambda p: p <= price) if side == "buy" else (lambda p: p >= price)

        while size > 0 and other:
            top_price_key, top_time, top_size = other[0]
            top_price = -top_price_key if side == "buy" else top_price_key
            if not crosses(top_price):
                break
            filled = min(size, top_size)
            size -= filled
            remaining = top_size - filled
            heapq.heappop(other)
            if remaining > 0:
                heapq.heappush(other, (top_price_key, top_time, remaining))

        if size > 0:
            key = -price if side == "buy" else price
            heapq.heappush(book, (key, time, size))

    def best_bid(self) -> float | None:
        return -self.bids[0][0] if self.bids else None

    def best_ask(self) -> float | None:
        return self.asks[0][0] if self.asks else None

book = LimitOrderBook()
book.add_order("sell", 101, 5, time=0)
book.add_order("sell", 100, 3, time=1)
book.add_order("buy", 101, 4, time=2)
print(book.best_bid(), book.best_ask())
# None 101 -- the buy consumed the 100 ask (3) then 1 more from the 101 ask, leaving 4 resting there`,
    language: "python",
    complexity: { time: "O(log n) amortized per order", space: "O(n)" },
  },
];
