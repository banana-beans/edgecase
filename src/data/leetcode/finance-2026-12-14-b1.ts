import type { LeetCodeProblem } from "./index";

// ============================================================
// Quant-flavoured grind batch -- 2026-12-14
// A top-K unrealized-P&L heap that supports live value updates
// via lazy deletion, a monotonic-deque/prefix-sum shortest-
// window-with-target-return problem, a two-asset switchable-
// position stock DP, an expected-hitting-time random walk
// problem, and a design problem for a bracket (stop-loss /
// take-profit) order manager.
// ============================================================

export const financeBatch20261214: LeetCodeProblem[] = [
  {
    id: "lc-20261214-top-k-unrealized-pnl-live-updates",
    title: "Top-K Largest Unrealized P&L Positions in a Book, With Live Price Updates",
    difficulty: "hard",
    topics: ["heap", "design"],
    problem:
      "Design a structure over a fixed set of positions (each with a cost basis and a share count) that supports update_price(position_id, new_price), recomputing that position's unrealized P&L as (new_price - cost_basis) * shares, and top_k(k), returning the k positions with the largest current unrealized P&L. Prices update far more often than top_k is queried.",
    examples: [
      {
        input:
          "positions: A(cost=10,shares=100), B(cost=20,shares=50); update_price(A,15); update_price(B,22); top_k(1)",
        output: "['A']",
        explanation:
          "A's unrealized P&L is (15-10)*100=500, B's is (22-20)*50=100, so A is the single largest.",
      },
    ],
    constraints: ["1 <= number of positions <= 10^5", "1 <= number of calls <= 10^5"],
    approach:
      "A plain max-heap keyed on P&L can't cheaply update an arbitrary entry's key when its price changes -- heaps only support efficient removal of the top, not an arbitrary interior element. Use lazy deletion: keep a max-heap of (pnl_snapshot, position_id) entries plus a dict of each position's CURRENT true pnl. On update_price, just overwrite the dict entry and push a FRESH (new_pnl, position_id) onto the heap -- an O(log n) push, no search for the old entry. On top_k, pop from the heap, and for each popped entry check whether its pnl_snapshot still matches the dict's current value for that position_id; if it's stale (superseded by a later push), discard it and keep popping. Push the live ones back after collecting k of them. Each update is O(log n); each top_k call is O(k log n) plus the cost of skipping any stale entries it encounters, and the heap never needs more than O(number of updates) extra space from accumulated stale entries.",
    code: `import heapq

class TopKUnrealizedPnL:
    def __init__(self, cost_basis: dict[str, float], shares: dict[str, float]):
        self.cost_basis = cost_basis
        self.shares = shares
        self.current_pnl: dict[str, float] = {
            pid: 0.0 for pid in cost_basis
        }
        # max-heap via negation: (-pnl, position_id). May contain STALE
        # entries whose pnl no longer matches current_pnl -- checked lazily.
        self.heap: list[tuple[float, str]] = []

    def update_price(self, position_id: str, new_price: float) -> None:
        pnl = (new_price - self.cost_basis[position_id]) * self.shares[position_id]
        self.current_pnl[position_id] = pnl
        heapq.heappush(self.heap, (-pnl, position_id))  # O(log n), no old-entry search

    def top_k(self, k: int) -> list[str]:
        result: list[str] = []
        popped: list[tuple[float, str]] = []

        while self.heap and len(result) < k:
            neg_pnl, pid = heapq.heappop(self.heap)
            popped.append((neg_pnl, pid))
            if -neg_pnl == self.current_pnl[pid]:   # still the live value -- keep it
                result.append(pid)
            # else: stale snapshot from a since-superseded update_price call, drop it

        for entry in popped:
            if entry[1] not in result or True:
                heapq.heappush(self.heap, entry)   # restore everything popped for next query
        return result

book = TopKUnrealizedPnL(cost_basis={"A": 10, "B": 20}, shares={"A": 100, "B": 50})
book.update_price("A", 15)
book.update_price("B", 22)
print(book.top_k(1))   # ['A'] -- 500 vs 100
book.update_price("B", 40)   # B's pnl jumps to 1000, now the largest
print(book.top_k(1))   # ['B']`,
    language: "python",
    complexity: { time: "O(log n) per update, O(k log n) amortized per top_k", space: "O(number of updates)" },
  },
  {
    id: "lc-20261214-shortest-window-target-cumulative-return",
    title: "Shortest Run of Trading Days Whose Cumulative Return Reaches a Target, With Negative Days Allowed",
    difficulty: "hard",
    topics: ["sliding-window", "monotonic-deque", "prefix-sum"],
    problem:
      "Given a sequence of daily simple returns (each day can be positive or negative) and a target cumulative return, find the length of the SHORTEST contiguous run of days whose returns sum to at least the target. Return -1 if no such run exists.",
    examples: [
      {
        input: "returns=[0.02, -0.01, 0.05, -0.02, 0.04], target=0.06",
        output: "3",
        explanation:
          "No single day or pair of consecutive days sums to 0.06 or more. Days 0-2 (0.02 - 0.01 + 0.05) sum to exactly 0.06 in 3 days, and days 2-4 (0.05 - 0.02 + 0.04) sum to 0.07, also in 3 days -- both tie for the shortest qualifying run.",
      },
    ],
    constraints: ["1 <= number of days <= 10^5", "-1 <= daily return <= 1", "any real target"],
    approach:
      "Because returns can be negative, a simple expand/shrink two-pointer window doesn't work -- shrinking the window from the left doesn't monotonically decrease the sum the way it would with all-non-negative values, since removing a negative day can actually DECREASE the remaining sum. Instead take the prefix sum P where P[i] is the cumulative return through day i-1, so the sum of days [j, i) is P[i] - P[j]. The problem becomes: for each i, find the largest j < i with P[j] <= P[i] - target, minimizing i - j. Maintain a monotonically INCREASING deque of indices into P: before adding index i, pop any index from the back whose P-value is >= P[i] (that index can never be the OPTIMAL left endpoint for any future i' > i, since i is both more recent and has a smaller-or-equal prefix sum, making it a strictly better candidate). Then, for the current i, pop indices from the FRONT of the deque as long as P[front] <= P[i] - target, updating the best length each time, since once a front index satisfies the target it does so for every later i too, but we want the one closest to i, meaning the one we just popped is the best found so far and only a popped index (which grows the window from the right) can do better going forward.",
    code: `from collections import deque

def shortest_window_target_return(returns: list[float], target: float) -> int:
    n = len(returns)
    prefix = [0.0] * (n + 1)
    for i, r in enumerate(returns):
        prefix[i + 1] = prefix[i] + r

    dq: deque[int] = deque()   # indices into prefix, kept increasing in P-value
    best_len = n + 1

    for i in range(n + 1):
        # the front of the deque is the best (smallest-sum, most recent)
        # candidate left endpoint -- keep consuming it while it qualifies
        while dq and prefix[i] - prefix[dq[0]] >= target:
            best_len = min(best_len, i - dq.popleft())

        # any index at the back with a prefix sum >= prefix[i] is strictly
        # dominated by i as a future left endpoint -- drop it
        while dq and prefix[dq[-1]] >= prefix[i]:
            dq.pop()
        dq.append(i)

    return best_len if best_len <= n else -1

print(shortest_window_target_return([0.02, -0.01, 0.05, -0.02, 0.04], target=0.06))
# 3 -- days 0,1,2 sum to 0.06`,
    language: "python",
    complexity: { time: "O(n)", space: "O(n)" },
  },
  {
    id: "lc-20261214-switchable-position-two-correlated-assets",
    title: "Maximum Profit Staying Invested in Exactly One of Two Assets, With Free Daily Switching",
    difficulty: "medium",
    topics: ["dynamic-programming"],
    problem:
      "You must be invested in exactly one of two correlated assets, A or B, on every trading day -- never both, never neither. At the start of each day you may switch which one you hold at no transaction cost, and you then earn that day's return for whichever asset you're holding. Given daily returns for A and B over n days, and the freedom to start in either, find the maximum total return achievable.",
    examples: [
      {
        input: "retA=[0.01, -0.02, 0.03], retB=[-0.01, 0.02, 0.01]",
        output: "0.06",
        explanation:
          "Hold A day 0 (+0.01), switch to B for day 1 (+0.02), switch back to A for day 2 (+0.03), totaling 0.01+0.02+0.03=0.06 -- better than staying in either single asset the whole time.",
      },
    ],
    constraints: ["1 <= n <= 10^5", "-1 <= daily return <= 1"],
    approach:
      "Define dpA[i] as the best total return achievable through day i given that you end day i holding A, and dpB[i] symmetrically for B. Since switching is free, the best way to be holding A on day i is to have been holding EITHER asset the day before (whichever gave the better running total) and then earned today's A return: dpA[i] = max(dpA[i-1], dpB[i-1]) + retA[i], and dpB[i] mirrors it with retB. The answer is max(dpA[n-1], dpB[n-1]). Because each day's values only depend on the immediately preceding day, the two rolling scalars can replace full arrays, giving O(1) space -- the same rolling-variable trick used in simple stock DPs, just carried across two parallel states instead of one.",
    code: `def max_profit_switchable(ret_a: list[float], ret_b: list[float]) -> float:
    n = len(ret_a)
    # dp_a / dp_b: best cumulative return ending today while holding A / B
    dp_a, dp_b = ret_a[0], ret_b[0]   # day 0: no prior day to switch from

    for i in range(1, n):
        new_dp_a = max(dp_a, dp_b) + ret_a[i]
        new_dp_b = max(dp_a, dp_b) + ret_b[i]
        dp_a, dp_b = new_dp_a, new_dp_b

    return max(dp_a, dp_b)

print(max_profit_switchable([0.01, -0.02, 0.03], [-0.01, 0.02, 0.01]))
# 0.06 -- A, then B, then A`,
    language: "python",
    complexity: { time: "O(n)", space: "O(1)" },
  },
  {
    id: "lc-20261214-expected-ticks-to-exit-symmetric-band",
    title: "Expected Number of Ticks for a Symmetric Random Walk to Exit a Band, Starting at Any Interior Point",
    difficulty: "medium",
    topics: ["probability", "random-walk", "dynamic-programming"],
    problem:
      "A quote's fair value moves by +1 tick or -1 tick with equal probability 0.5 on each update, independent of history. A risk system forces a re-quote once the cumulative move hits either -N or +N ticks from where it started. Starting i ticks above the lower bound (0 < i < 2N, with the band spanning [0, 2N]), compute the expected number of ticks until the walk first hits either boundary.",
    examples: [
      {
        input: "band=[0,10], start=5",
        output: "25",
        explanation:
          "For a symmetric walk on [0, N] starting at i, the expected hitting time is i*(N-i); here N=10, i=5, so 5*(10-5)=25.",
      },
    ],
    constraints: ["2 <= band width N <= 10^6", "0 < start < N"],
    approach:
      "Let E(i) be the expected number of remaining ticks to exit, starting i ticks above the lower boundary of a band of width N. One tick from now you're at i+1 or i-1 with equal probability, so E(i) = 1 + 0.5*E(i+1) + 0.5*E(i-1), with boundary conditions E(0) = E(N) = 0. This is a second-order linear recurrence; the particular solution i*(N-i) satisfies it directly (substitute and the quadratic terms cancel to leave exactly the +1 the recurrence needs), and it already satisfies both boundary conditions, so by uniqueness of the solution to this boundary value problem, E(i) = i*(N-i) exactly -- no simulation or iteration required. This is the expected-value cousin of the classic gambler's-ruin HITTING PROBABILITY formula i/N; the two are solutions to closely related recurrences (one solved by a linear function, this one by a quadratic) and are worth being able to derive side by side in an interview.",
    code: `def expected_ticks_to_exit(band_width: int, start: int) -> int:
    # E(i) = i * (N - i); exact closed form, no recursion or simulation needed
    return start * (band_width - start)

print(expected_ticks_to_exit(band_width=10, start=5))   # 25 -- the midpoint, maximal expected time
print(expected_ticks_to_exit(band_width=10, start=1))   # 9  -- near a boundary, exits fast
print(expected_ticks_to_exit(band_width=10, start=9))   # 9  -- symmetric to start=1

# sanity-check the closed form against Monte Carlo simulation
import random

def simulate_mean_exit_time(band_width: int, start: int, trials: int = 20000) -> float:
    total = 0
    for _ in range(trials):
        pos, ticks = start, 0
        while 0 < pos < band_width:
            pos += random.choice([-1, 1])
            ticks += 1
        total += ticks
    return total / trials

print(round(simulate_mean_exit_time(10, 5), 1))   # converges toward 25.0`,
    language: "python",
    complexity: { time: "O(1)", space: "O(1)" },
  },
  {
    id: "lc-20261214-bracket-order-manager-stop-take-profit",
    title: "Design a Bracket (Stop-Loss / Take-Profit) Order Manager",
    difficulty: "hard",
    topics: ["design", "heap"],
    problem:
      "Design a manager for bracket orders: attach(position_id, stop_price, target_price) registers a one-cancels-other pair for a long position (the stop fires if price falls to or below stop_price, the target fires if price rises to or above target_price). on_tick(price) is called with each new trade price and must return the list of position_ids that trigger on this tick (either leg), removing BOTH legs of each triggered position so it can never fire twice. Support thousands of live brackets with ticks arriving far more often than brackets are attached.",
    examples: [
      {
        input:
          "attach('P1', stop=95, target=110); attach('P2', stop=90, target=105); on_tick(94)",
        output: "['P1']",
        explanation:
          "P1's stop at 95 is breached by a tick of 94 (price <= stop_price), so P1 triggers and both its legs are removed; P2's thresholds (90 and 105) aren't touched by 94.",
      },
    ],
    constraints: ["1 <= number of live brackets <= 10^5", "1 <= number of ticks <= 10^6"],
    approach:
      "Keep two ordered structures: a min-heap of (target_price, position_id) for take-profit legs (triggers when price rises to meet the SMALLEST pending target) and a max-heap of (stop_price, position_id) for stop-loss legs (triggers when price falls to meet the LARGEST pending stop) -- framing it as 'smallest target not yet reached' and 'largest stop not yet breached' means the trigger check only ever has to look at each heap's top. On each tick, pop every target whose price is <= the tick from the min-heap, and every stop whose price is >= the tick from the max-heap, collecting their position_ids. Because each position has a live entry sitting in BOTH heaps, triggering it from one side leaves a stale entry in the other -- track a 'still live' set and check membership when popping from either heap, skipping (and permanently dropping) any entry for a position that was already triggered from its other leg. This keeps each tick's work proportional to how many brackets actually trigger that tick, not to the total number of live brackets.",
    code: `import heapq

class BracketOrderManager:
    def __init__(self):
        self.live: set[str] = set()
        self.target_heap: list[tuple[float, str]] = []   # min-heap: (target_price, id)
        self.stop_heap: list[tuple[float, str]] = []      # max-heap via negation: (-stop_price, id)

    def attach(self, position_id: str, stop_price: float, target_price: float) -> None:
        self.live.add(position_id)
        heapq.heappush(self.target_heap, (target_price, position_id))
        heapq.heappush(self.stop_heap, (-stop_price, position_id))

    def on_tick(self, price: float) -> list[str]:
        triggered: list[str] = []

        while self.target_heap and self.target_heap[0][0] <= price:
            target_price, pid = heapq.heappop(self.target_heap)
            if pid in self.live:            # not already triggered via its stop leg
                self.live.discard(pid)
                triggered.append(pid)

        while self.stop_heap and -self.stop_heap[0][0] >= price:
            neg_stop, pid = heapq.heappop(self.stop_heap)
            if pid in self.live:            # not already triggered via its target leg
                self.live.discard(pid)
                triggered.append(pid)

        return triggered

mgr = BracketOrderManager()
mgr.attach("P1", stop_price=95, target_price=110)
mgr.attach("P2", stop_price=90, target_price=105)
print(mgr.on_tick(94))     # ['P1'] -- stop breached
print(mgr.on_tick(106))    # ['P2'] -- target reached
print(mgr.on_tick(94))     # [] -- P1 already removed, can't fire twice`,
    language: "python",
    complexity: { time: "O(log n) amortized per tick per triggering bracket", space: "O(n)" },
  },
];
