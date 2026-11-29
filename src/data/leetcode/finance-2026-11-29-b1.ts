import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-11-29
// Merging k price-sorted venue order books into one ladder
// (heap/k-way merge), the longest run of minute bars whose
// high-low range stays inside a band (sliding window/monotonic
// deque), max profit with a mandatory post-sale cooldown (DP
// stock variant), gambler's-ruin-style inventory risk limits for
// a market maker (probability/Markov), and a lazily-cleaned
// top-of-book tracker (design).
// ============================================================

export const financeBatch20261129: LeetCodeProblem[] = [
  {
    id: "lc-20261129-merge-k-sorted-order-books",
    title: "Merge K Price-Sorted Order Books Into One Combined Price Ladder",
    difficulty: "medium",
    topics: ["heap", "divide-and-conquer"],
    problem:
      "You're given k lists of resting ask prices, one list per venue, each already sorted ascending (every venue maintains its own book sorted by price-time priority). Merge all k lists into one combined ascending list representing the full cross-venue price ladder.",
    examples: [
      {
        input: "books = [[101, 105, 109], [100, 102], [103, 104, 110]]",
        output: "[100, 101, 102, 103, 104, 105, 109, 110]",
        explanation:
          "All 8 prices across the 3 venues, merged into one ascending ladder, preserving every value from every book.",
      },
    ],
    constraints: ["1 <= k <= 500", "each book is sorted ascending", "total prices across all books up to 10^5"],
    approach:
      "Push the first element of each of the k books onto a min-heap as (price, book_index, item_index). Repeatedly pop the smallest entry, append its price to the merged result, and if that book has a next element, push it onto the heap. This processes every price exactly once with O(log k) heap work per price, giving O(n log k) total for n total prices -- much better than concatenating everything and sorting from scratch in O(n log n) once k is small relative to n, since the heap only ever holds k candidates at a time instead of re-sorting the whole combined set.",
    code: `import heapq


def merge_order_books(books: list[list[float]]) -> list[float]:
    heap = []  # (price, book_index, item_index)
    for b, book in enumerate(books):
        if book:
            heapq.heappush(heap, (book[0], b, 0))

    merged: list[float] = []
    while heap:
        price, b, i = heapq.heappop(heap)
        merged.append(price)
        if i + 1 < len(books[b]):
            heapq.heappush(heap, (books[b][i + 1], b, i + 1))

    return merged


books = [[101, 105, 109], [100, 102], [103, 104, 110]]
print(merge_order_books(books))
# [100, 101, 102, 103, 104, 105, 109, 110]`,
    language: "python",
    complexity: { time: "O(n log k) for n total prices across k venues", space: "O(k)" },
    leetcodeNumber: 23,
  },
  {
    id: "lc-20261129-longest-window-price-range-within-band",
    title: "Longest Window of Consecutive Minute Bars Where High Minus Low Stays Within a Band",
    difficulty: "medium",
    topics: ["sliding-window", "monotonic-deque"],
    problem:
      "Given an array of minute-bar closing prices and a maximum allowed range limit, find the length of the longest contiguous window where (max price in the window) minus (min price in the window) is at most limit.",
    examples: [
      {
        input: "prices = [8, 2, 4, 7], limit = 4",
        output: "2",
        explanation:
          "Windows [2, 4] and [4, 7] each have a range of 2 and 3, both within the limit of 4, and have length 2. Any 3-bar window (e.g. [8, 2, 4] or [2, 4, 7]) has a range exceeding 4, so 2 is the longest valid window.",
      },
    ],
    constraints: ["1 <= prices.length <= 10^5", "0 <= prices[i] <= 10^9", "0 <= limit <= 10^9"],
    approach:
      "Maintain two monotonic deques of indices as the right edge advances: one non-increasing (its front always holds the index of the current window's maximum) and one non-decreasing (its front holds the current minimum). For each new price, pop from the back of each deque while the incoming price would make it non-monotonic, then push the new index. While the window's current max minus min exceeds the limit, advance the left edge and drop any now-out-of-window indices from the front of both deques. Each index is pushed and popped from each deque at most once over the whole pass, so the total work is O(n) -- far better than recomputing the max and min of every candidate window from scratch, which would cost O(n^2) or O(n log n) with a sorted structure.",
    code: `from collections import deque


def longest_window_within_band(prices: list[int], limit: int) -> int:
    max_deque: deque[int] = deque()  # indices, prices non-increasing front-to-back
    min_deque: deque[int] = deque()  # indices, prices non-decreasing front-to-back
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


print(longest_window_within_band([8, 2, 4, 7], limit=4))
# 2`,
    language: "python",
    complexity: { time: "O(n)", space: "O(n) worst case for the deques" },
    leetcodeNumber: 1438,
  },
  {
    id: "lc-20261129-max-profit-cooldown",
    title: "Maximum Profit With a Mandatory Cooldown Day After Every Sale",
    difficulty: "medium",
    topics: ["dynamic-programming"],
    problem:
      "Given daily prices, you may buy and sell any number of times (holding at most one unit at a time), but after selling you must wait one full day -- a cooldown -- before buying again, modeling a rule against immediately re-entering a position you just exited. Return the maximum achievable profit.",
    examples: [
      {
        input: "prices = [1, 2, 3, 0, 2]",
        output: "3",
        explanation:
          "Buy at 1, sell at 2 (profit 1), cooldown on the day priced 3, buy at 0, sell at 2 (profit 2). Total 1 + 2 = 3, better than any schedule that skips the cooldown-forced idle day or trades differently.",
      },
    ],
    constraints: ["1 <= prices.length <= 10^5", "0 <= prices[i] <= 10^4"],
    approach:
      "Track three running states day by day instead of a 2D table: hold (max profit while currently holding a position), sold (max profit on a day you just sold, which forces cooldown tomorrow), and rest (max profit while holding nothing and free to buy, cooldown already over). Each day's new hold comes from either staying in a held position or buying today from yesterday's rest state; new sold comes from selling today's held position; new rest comes from either staying idle or yesterday's cooldown ending because it followed a sale two days back no sell. All three must be updated from the SAME previous day's values simultaneously, since they depend on each other -- this is the same O(n) time, O(1) space state-machine shape as the flat-fee variant, with one extra state to encode the forced idle day.",
    code: `def max_profit_with_cooldown(prices: list[int]) -> int:
    if not prices:
        return 0

    hold = -prices[0]   # holding a position bought today
    sold = 0            # just sold today -- cooldown starts tomorrow
    rest = 0            # not holding, free to buy -- any prior cooldown is over

    for price in prices[1:]:
        prev_hold, prev_sold, prev_rest = hold, sold, rest
        hold = max(prev_hold, prev_rest - price)   # keep holding, or buy from a rest day
        sold = prev_hold + price                   # sell today's position
        rest = max(prev_rest, prev_sold)            # stay resting, or yesterday's sale's cooldown just ended

    return max(sold, rest)   # ending while holding nothing is always at least as good


print(max_profit_with_cooldown([1, 2, 3, 0, 2]))
# 3`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
    leetcodeNumber: 309,
  },
  {
    id: "lc-20261129-market-maker-inventory-ruin-probability",
    title: "Probability a Market Maker's Inventory Hits One Risk Limit Before the Other",
    difficulty: "hard",
    topics: ["probability", "markov-chain", "math"],
    problem:
      "A market maker's signed inventory moves up by one lot with probability p or down by one lot with probability 1-p on each fill, independently each time. Starting from inventory 0, the desk has a hard risk limit at +N lots and a symmetric limit at -N lots; hitting either forces the desk to stop quoting. Given p and N, return the probability the inventory hits +N before it hits -N.",
    examples: [
      {
        input: "p = 0.5, n = 5",
        output: "0.5",
        explanation:
          "A fair, unbiased walk starting exactly equidistant from two symmetric barriers is equally likely to hit either one first, regardless of how far away they are -- by symmetry alone, with no computation needed.",
      },
    ],
    constraints: ["0 < p < 1", "1 <= n <= 1000"],
    approach:
      "This is the classic gambler's-ruin problem, relabeled as inventory risk. Shift coordinates so the lower barrier sits at 0 and the upper barrier sits at b = 2n, with the walk starting at position i = n (equidistant from both). Solving the standard first-step difference equation P(i) = p*P(i+1) + (1-p)*P(i-1) with boundary conditions P(0) = 0 and P(b) = 1 gives the closed form P(i) = (1 - r^i) / (1 - r^b), where r = (1-p)/p, for any p != 0.5. At p = 0.5 that formula is a 0/0 indeterminate form, and the correct limiting value is simply i/b (here n / 2n = 1/2), matching the direct symmetry argument. A numerically careful implementation branches on p == 0.5 explicitly rather than letting floating point try to evaluate r^i / r^b near r = 1, where rounding error can dominate the true, nearly-cancelling result.",
    code: `def inventory_ruin_probability(p: float, n: int) -> float:
    if p == 0.5:
        return 0.5  # symmetric walk, equidistant from both barriers

    q = 1 - p
    r = q / p
    b = 2 * n      # total distance between the two absorbing barriers
    i = n          # starting position, shifted so the lower barrier sits at 0

    # classic gambler's-ruin closed form for P(reach b before 0 | start at i)
    return (1 - r ** i) / (1 - r ** b)


print(inventory_ruin_probability(p=0.5, n=5))
# 0.5
print(round(inventory_ruin_probability(p=0.6, n=3), 4))
# 0.7714 -- a slight upward bias makes hitting the +N limit meaningfully
# more likely than hitting the -N limit first`,
    language: "python",
    complexity: { time: "O(log n) via exponentiation", space: "O(1)" },
  },
  {
    id: "lc-20261129-design-top-of-book-tracker",
    title: "Design a Top-of-Book Tracker Supporting Add, Cancel, and Best Bid/Ask in O(log n)",
    difficulty: "medium",
    topics: ["design", "heap"],
    problem:
      "Design a TopOfBook tracker for a single symbol supporting add_order(order_id, side, price), where side is 'buy' or 'sell'; cancel_order(order_id), which removes a previously added, not-yet-cancelled order; and best_bid() / best_ask(), each returning the best (highest buy / lowest sell) price currently resting, or None if that side is empty.",
    examples: [
      {
        input:
          "add_order(1,'buy',100); add_order(2,'buy',102); add_order(3,'sell',105); best_bid(); cancel_order(2); best_bid(); best_ask()",
        output: "102, 100, 105",
        explanation:
          "best_bid() is 102 (the higher of the two resting buys). After cancelling order 2 (price 102), best_bid() drops to 100, the only remaining buy. best_ask() stays 105, untouched by the cancellation on the buy side.",
      },
    ],
    constraints: ["up to 10^5 total calls across add_order, cancel_order, best_bid, best_ask", "order_ids are unique while active"],
    approach:
      "Maintain two heaps: a max-heap (prices stored negated) for buy orders, and a min-heap for sell orders, each holding (price, order_id) pairs, plus a dict mapping every currently-active order_id to its (side, price). cancel_order can't efficiently remove an arbitrary entry from the middle of a heap, so it does lazy deletion: just delete the order_id from the active dict in O(1), leaving the stale entry sitting in its heap. best_bid() and best_ask() each pop entries off the top of their heap as long as that entry's order_id is no longer in the active dict (i.e. it was cancelled), discarding them, until the top is either a genuinely active order or the heap is empty. Every entry is pushed and ultimately popped from its heap at most once over its lifetime, so the amortized cost of each add_order, cancel_order, and the cleanup work spread across best_bid/best_ask calls all come out to O(log n).",
    code: `import heapq


class TopOfBook:
    def __init__(self) -> None:
        self.buys: list[tuple[float, int]] = []    # max-heap via negated price
        self.sells: list[tuple[float, int]] = []   # min-heap
        self.active: dict[int, tuple[str, float]] = {}  # order_id -> (side, price)

    def add_order(self, order_id: int, side: str, price: float) -> None:
        self.active[order_id] = (side, price)
        if side == "buy":
            heapq.heappush(self.buys, (-price, order_id))
        else:
            heapq.heappush(self.sells, (price, order_id))

    def cancel_order(self, order_id: int) -> None:
        self.active.pop(order_id, None)   # lazy delete -- heap cleaned up later

    def best_bid(self) -> float | None:
        while self.buys and self.buys[0][1] not in self.active:
            heapq.heappop(self.buys)   # discard stale (cancelled) entries
        return -self.buys[0][0] if self.buys else None

    def best_ask(self) -> float | None:
        while self.sells and self.sells[0][1] not in self.active:
            heapq.heappop(self.sells)
        return self.sells[0][0] if self.sells else None


book = TopOfBook()
book.add_order(1, "buy", 100)
book.add_order(2, "buy", 102)
book.add_order(3, "sell", 105)
print(book.best_bid())    # 102
book.cancel_order(2)
print(book.best_bid())    # 100
print(book.best_ask())    # 105`,
    language: "python",
    complexity: { time: "O(log n) amortized per operation", space: "O(n)" },
  },
];
