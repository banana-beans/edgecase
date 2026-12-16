import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-16
// A k-way merge of sorted intraday trade feeds by timestamp
// using a min-heap, a sliding window bounded by at-most-two
// distinct volatility regimes, a House-Robber-style DP for
// maximum dividend-capture profit on non-adjacent ex-dividend
// dates, an expected-waiting-time problem for a tick pattern
// solved via a KMP automaton plus a linear system, and a design
// problem for an LRU cache with TTL-based quote staleness.
// ============================================================

export const financeBatch20261216: LeetCodeProblem[] = [
  {
    id: "lc-20261216-merge-k-sorted-trade-feeds-heap",
    title: "Merge K Sorted Intraday Trade Feeds by Timestamp Using a Min-Heap",
    difficulty: "medium",
    topics: ["heap"],
    problem:
      "Given k separate intraday trade feeds, each already sorted by timestamp ascending (e.g. one per exchange venue), merge them into a single feed sorted by timestamp, without concatenating everything and re-sorting from scratch.",
    examples: [
      {
        input: "feeds=[[1,4,7],[2,5,8],[3,6,9]]",
        output: "[1, 2, 3, 4, 5, 6, 7, 8, 9]",
        explanation:
          "Each feed is already sorted on its own; a 3-way merge interleaves them into one sorted sequence in O(N log 3) instead of O(N log N) from a full re-sort.",
      },
    ],
    constraints: ["1 <= k <= 500", "1 <= total ticks across all feeds <= 10^5"],
    approach:
      "Push the first element of every feed onto a min-heap, keyed by (timestamp, feed_index, element_index) so ties break deterministically and the heap never needs to compare raw tuples beyond the timestamp. Repeatedly pop the smallest timestamp, append it to the merged output, and if that feed has another element after the one just popped, push it onto the heap. The heap only ever holds at most k elements at a time -- one per feed still being consumed -- so each of the N total ticks costs O(log k) to push and pop, far better than collecting everything into one list and sorting it in O(N log N).",
    code: `import heapq

def merge_k_sorted_feeds(feeds: list[list[int]]) -> list[int]:
    heap: list[tuple[int, int, int]] = []  # (timestamp, feed_idx, elem_idx)
    for feed_idx, feed in enumerate(feeds):
        if feed:
            heapq.heappush(heap, (feed[0], feed_idx, 0))

    merged: list[int] = []
    while heap:
        ts, feed_idx, elem_idx = heapq.heappop(heap)
        merged.append(ts)
        # only push this feed's NEXT element -- the heap never holds
        # more than one pending element per feed at a time
        if elem_idx + 1 < len(feeds[feed_idx]):
            next_ts = feeds[feed_idx][elem_idx + 1]
            heapq.heappush(heap, (next_ts, feed_idx, elem_idx + 1))

    return merged

print(merge_k_sorted_feeds([[1, 4, 7], [2, 5, 8], [3, 6, 9]]))
# [1, 2, 3, 4, 5, 6, 7, 8, 9]`,
    language: "python",
    complexity: { time: "O(N log k)", space: "O(k)" },
  },
  {
    id: "lc-20261216-longest-window-two-volatility-regimes",
    title: "Longest Window of Consecutive Days Containing At Most Two Distinct Volatility Regimes",
    difficulty: "medium",
    topics: ["sliding-window", "two-pointers"],
    problem:
      "Given a sequence of daily volatility-regime labels (small integers assigned by a regime classifier), find the length of the longest contiguous window of days that contains AT MOST two distinct regime labels.",
    examples: [
      {
        input: "regimes=[0,0,1,2,1,1,0]",
        output: "4",
        explanation:
          "The window [1,2,1,1] (indices 2-5) contains only regimes {1,2}, two distinct labels, and length 4 -- extending it either direction pulls in a third distinct regime.",
      },
    ],
    constraints: ["1 <= number of days <= 10^5", "regime labels are small non-negative integers"],
    approach:
      "This is the classic 'at most k distinct values' sliding-window pattern with k=2. Expand the window by one day at a time, tracking a running count of how many days of each regime are currently inside the window. Whenever the number of distinct regimes in that count exceeds two, shrink from the left -- decrementing and removing the leftmost regime's count once it hits zero -- until the window is back down to at most two distinct regimes. Track the best window length after every expansion. Each day enters and leaves the window at most once, so the whole scan is O(n) even though the shrink loop is nested inside the expand loop.",
    code: `from collections import defaultdict

def longest_window_two_regimes(regimes: list[int]) -> int:
    counts: dict[int, int] = defaultdict(int)
    left = 0
    best = 0

    for right, regime in enumerate(regimes):
        counts[regime] += 1
        # shrink from the left until at most 2 distinct regimes remain --
        # each day leaves the window at most once, keeping this O(n) overall
        while len(counts) > 2:
            left_regime = regimes[left]
            counts[left_regime] -= 1
            if counts[left_regime] == 0:
                del counts[left_regime]
            left += 1
        best = max(best, right - left + 1)

    return best

print(longest_window_two_regimes([0, 0, 1, 2, 1, 1, 0]))
# 4`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1) -- at most 3 keys in counts at any time" },
  },
  {
    id: "lc-20261216-max-dividend-capture-non-adjacent-dates",
    title: "Maximum Dividend-Capture Profit Picking Non-Adjacent Ex-Dividend Dates",
    difficulty: "medium",
    topics: ["dynamic-programming"],
    problem:
      "Given the dividend amount paid on each of a stock's consecutive ex-dividend dates, and a rule that you can never capture dividends on two CONSECUTIVE ex-dividend dates, find the maximum total dividend amount capturable.",
    examples: [
      {
        input: "amounts=[5,1,8,9,3]",
        output: "16",
        explanation:
          "Capture day 0 (5), day 2 (8), and day 4 (3) for 16 total -- skipping adjacent days 1 and 3. Grabbing the bigger single amount at day 3 (9) instead only reaches 14 (days 1+3 or 0+3), since it blocks both of its neighbors.",
      },
    ],
    constraints: ["1 <= number of ex-dividend dates <= 10^5", "0 <= dividend amount <= 10^4"],
    approach:
      "This is the House Robber recurrence: at each date you either skip it (carrying forward the best total that doesn't require this date) or capture it (this date's amount plus the best total from two dates back, since the date right before this one is now off-limits). Track only the previous two running totals instead of a full DP array, since each step only ever needs them -- O(1) space instead of O(n).",
    code: `def max_dividend_capture(amounts: list[float]) -> float:
    # prev2: best total NOT including the date two steps back as the cutoff
    # prev1: best total using only dates up through the previous date
    prev2 = prev1 = 0.0
    for amt in amounts:
        prev2, prev1 = prev1, max(prev1, prev2 + amt)
    return prev1

print(max_dividend_capture([5, 1, 8, 9, 3]))
# 16`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261216-expected-ticks-until-updown-pattern-kmp-automaton",
    title: "Expected Number of Ticks Until an Up-Down-Up Micro-Price Pattern First Appears",
    difficulty: "hard",
    topics: ["probability", "markov-chain"],
    problem:
      "Each tick, the micro-price moves up with probability p_up or down with probability 1 - p_up, independently of all other ticks. Compute the expected number of ticks until the specific pattern Up-Down-Up first appears as three consecutive ticks. Generalize to any fixed up/down pattern, not just this one.",
    examples: [
      {
        input: "pattern='UDU', p_up=0.5",
        output: "10.0",
        explanation:
          "This is the classic fair-coin HTH waiting-time result (10 flips expected) -- a good sanity check before trusting the general solver on a biased p_up or a different pattern.",
      },
    ],
    constraints: ["1 <= pattern length <= 20", "0 < p_up < 1"],
    approach:
      "Model progress toward the pattern as a state machine with one state per pattern prefix length already matched, using the same failure-function construction as KMP string matching: from each state, on each possible next tick, follow the longest prefix of the pattern that is still consistent with what's been seen. Let E[s] be the expected remaining ticks starting from state s (having matched a prefix of length s); E[pattern length] = 0 since the pattern is already complete. Each state gives a linear equation E[s] = 1 + sum over outcomes of probability times E[next state], because overlapping patterns (like UDU, where matching 'UD' then seeing 'D' doesn't fully restart) make a closed-form recurrence error-prone to derive by hand -- building the automaton once and solving the resulting linear system with numpy handles any pattern, overlapping or not, uniformly.",
    code: `import numpy as np

def build_kmp_automaton(pattern: str) -> list[dict[str, int]]:
    n = len(pattern)
    fail = [0] * n
    k = 0
    for i in range(1, n):
        while k > 0 and pattern[i] != pattern[k]:
            k = fail[k - 1]
        if pattern[i] == pattern[k]:
            k += 1
        fail[i] = k
    # for each matched-prefix length, where does each next symbol send us
    automaton = []
    for state in range(n):
        trans = {}
        for ch in "UD":
            k = state
            while k > 0 and pattern[k] != ch:
                k = fail[k - 1]
            if pattern[k] == ch:
                k += 1
            trans[ch] = k
        automaton.append(trans)
    return automaton

def expected_ticks_to_pattern(pattern: str, p_up: float) -> float:
    n = len(pattern)
    automaton = build_kmp_automaton(pattern)
    probs = {"U": p_up, "D": 1 - p_up}

    # E[s] - sum(prob(ch) * E[next(s, ch)]) = 1, for s in 0..n-1; E[n] = 0
    a_matrix = np.eye(n)
    b_vector = np.ones(n)
    for s in range(n):
        for ch, pr in probs.items():
            nxt = automaton[s][ch]
            if nxt < n:
                a_matrix[s, nxt] -= pr

    expected = np.linalg.solve(a_matrix, b_vector)
    return float(expected[0])

print(round(expected_ticks_to_pattern("UDU", 0.5), 4))
# 10.0 -- matches the classic fair-coin HTH expected waiting time`,
    language: "python",
    complexity: { time: "O(pattern length^3) to solve the linear system", space: "O(pattern length^2)" },
  },
  {
    id: "lc-20261216-ttl-lru-quote-cache",
    title: "Design a Least-Recently-Used Quote Cache With TTL-Based Staleness Eviction",
    difficulty: "medium",
    topics: ["design"],
    problem:
      "Design a fixed-capacity quote cache. put(symbol, price, now) stores the latest price for a symbol, evicting the least-recently-used entry if the cache is full. get(symbol, now) returns the cached price, but only if it hasn't gone stale -- if more than ttl time units have passed since it was last written, treat it as absent, evict it, and return None instead of serving a stale quote.",
    examples: [
      {
        input: "cache=TTLQuoteCache(capacity=2, ttl=10); put('AAPL',100,0); put('MSFT',50,1); get('AAPL',5); get('AAPL',15)",
        output: "[100, None]",
        explanation:
          "At time 5, AAPL's quote (written at time 0) is only 5 time units old, still fresh, and returned; by time 15 it's 15 units old, past the ttl of 10, so it's treated as stale and evicted instead of served.",
      },
    ],
    constraints: ["1 <= capacity <= 10^4", "0 <= now, ttl <= 10^9", "now is non-decreasing across calls"],
    approach:
      "Use an OrderedDict mapping symbol to (price, write_time), which gives O(1) insertion-order-preserving lookups and O(1) move-to-end for marking an entry as most recently used. On get, if the symbol is missing, return None; if present but now - write_time exceeds ttl, delete it and return None, since a stale quote found on read should never be served even if it hasn't been evicted yet; otherwise move it to the end (most-recently-used) and return the price. On put, if the symbol already exists, just overwrite and move it to the end; otherwise, if the cache is already at capacity, evict the item at the front of the OrderedDict (the least-recently-used one) before inserting the new entry at the end.",
    code: `from collections import OrderedDict

class TTLQuoteCache:
    def __init__(self, capacity: int, ttl: int):
        self.capacity = capacity
        self.ttl = ttl
        self.cache: OrderedDict[str, tuple[float, int]] = OrderedDict()  # symbol -> (price, write_time)

    def get(self, symbol: str, now: int) -> float | None:
        if symbol not in self.cache:
            return None
        price, write_time = self.cache[symbol]
        if now - write_time > self.ttl:
            del self.cache[symbol]   # stale -- evict on read rather than serve it
            return None
        self.cache.move_to_end(symbol)   # mark as most recently used
        return price

    def put(self, symbol: str, price: float, now: int) -> None:
        if symbol in self.cache:
            self.cache.move_to_end(symbol)
        elif len(self.cache) >= self.capacity:
            self.cache.popitem(last=False)   # evict least-recently-used
        self.cache[symbol] = (price, now)

cache = TTLQuoteCache(capacity=2, ttl=10)
cache.put("AAPL", 100, now=0)
cache.put("MSFT", 50, now=1)
print(cache.get("AAPL", now=5))    # 100 -- only 5 time units old
print(cache.get("AAPL", now=15))   # None -- 15 time units old, past the ttl of 10`,
    language: "python",
    complexity: { time: "O(1) per get/put", space: "O(capacity)" },
  },
];
