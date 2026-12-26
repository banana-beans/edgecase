import type { QRQuestion } from "./index";

// ============================================================
// Module 1 -- Data Assembly
// long/wide reshaping, pivot vs pivot_table, melt/stack/unstack,
// dedup policy, concat vs merge, dtype discipline, categoricals,
// memory footprint, MultiIndex basics.
// 13 questions: 3 warmup, 7 core, 3 hard.
// ============================================================

export const dataQuestions: QRQuestion[] = [
  {
    id: "qr-data-20260922-explode-child-fills",
    module: "data",
    title: "explode() for one-to-many child fills",
    difficulty: "core",
    question: `Your execution log has one row per parent order, and a column called fills that holds a Python list of (price, size, ts) tuples -- one entry per CHILD fill that order received throughout the day. You need one row per fill to compute slippage against arrival price. How do you get there, and what do you check afterward?`,
    thinking: `The shape you have is one-to-many nested inside a single cell, and the tool for turning a list-valued column into multiple rows is explode -- it duplicates every OTHER column's value across the new rows and does not touch row order otherwise. Since each cell holds tuples rather than scalars, explode alone leaves you with a column of tuples, so pair it with pulling the tuple apart into separate price, size, ts columns afterward. Before trusting the result, verify the row count: it must equal the sum of each order's fill-list length, not the original order count. Then hunt the two edge cases explode is quietly weird about: a genuinely empty list explodes to a single row with NaN in that cell, not zero rows -- so an unfilled order does not vanish, it becomes a phantom fill unless you filter it out; and a non-list scalar sitting in an otherwise list-typed column (a parsing artifact) explodes to itself, silently, with no error.`,
    answer: `Use df.explode("fills") to turn each order's list of child fills into one row per fill, duplicating the parent order's other columns onto each; then unpack the tuples into separate price, size, and timestamp columns. Verify afterward that the new row count equals the sum of fill-list lengths across orders, not the original order count. Watch two edge cases: an empty fills list explodes to one row of NaN rather than zero rows, so unfilled orders need an explicit filter; and a stray non-list value in the column explodes to itself with no error.`,
    python: `import pandas as pd

orders = pd.DataFrame({
    "order_id": [1, 2, 3],
    "symbol":   ["AAPL", "MSFT", "GOOG"],
    "fills": [
        [(185.60, 400, "09:31:02"), (185.62, 600, "09:31:05")],
        [(370.90, 1000, "09:30:15")],
        [],   # order 3 never filled
    ],
})

n_fills_expected = orders["fills"].map(len).sum()   # 3 -- the true fill count

exploded = orders.explode("fills")
# order 3's empty list becomes ONE row with fills = NaN, not zero rows --
# explode never drops a row outright, it just leaves a hole
print(len(exploded))   # 4, not 3: the phantom empty-list row is still here

# drop the phantom before unpacking, THEN pull the tuple apart
exploded = exploded.dropna(subset=["fills"])
assert len(exploded) == n_fills_expected

fills_df = pd.DataFrame(exploded["fills"].tolist(), columns=["price", "size", "ts"])
fills_df.index = exploded.index
result = pd.concat([exploded.drop(columns="fills"), fills_df], axis=1)`,
    trap: `Computing average fill size or slippage on the exploded frame before dropping the empty-list phantom rows. That NaN row silently participates in any groupby aggregation that skips NaN by default, quietly shrinking the effective denominator for that order's stats without ever raising an error.`,
    followUp: `A parent order's fills list sometimes contains a dict instead of a tuple (schema drift from an upstream API change). What does explode do with a column that mixes list-of-tuples and list-of-dicts across rows, and how would you catch that before it reaches production?`,
  },
  {
    id: "qr-data-01-long-vs-wide",
    module: "data",
    title: "Long vs wide format",
    difficulty: "warmup",
    question: `You load daily closing prices as a table with three columns: date, ticker, close -- one row per ticker per day. Your teammate says "make it wide before you compute returns." What does wide format mean here, and why does each shape exist?`,
    thinking: `First get the two shapes straight. Long format (also called tidy) has one observation per row: date, ticker, close. Wide format has one row per date and one column per ticker, so the table is a date-by-ticker matrix. Ask yourself what operation comes next. Returns, rolling means, and correlations are all per-ticker time-series operations -- in wide format each of those is one vectorized call over the whole matrix, and pandas aligns everything by the shared date index for free. Long format wins when you are storing, appending, or joining: new tickers are just new rows, no schema change, and metadata like sector joins naturally on the ticker column. A working rule: store long, compute wide. Also ask what a missing (date, ticker) pair looks like in each shape -- in long it is an absent row you can miss; in wide it becomes a visible NaN hole.`,
    answer: `Long format is one row per (date, ticker) observation; wide format is a date-indexed matrix with one column per ticker. Wide is for computation: pct_change, rolling stats, and correlations vectorize across all tickers at once with automatic date alignment. Long is for storage and joins: appending data or attaching metadata never changes the schema. Typical workflow: keep the master data long, pivot to wide right before numeric work.`,
    python: `import pandas as pd

# long: one row per observation -- how vendors usually ship data
long = pd.DataFrame({
    "date":   pd.to_datetime(["2024-01-02", "2024-01-02", "2024-01-03", "2024-01-03"]),
    "ticker": ["AAPL", "MSFT", "AAPL", "MSFT"],
    "close":  [185.6, 370.9, 184.2, 373.2],
})

# wide: rows = dates, columns = tickers. This is the compute shape.
wide = long.pivot(index="date", columns="ticker", values="close")

# now per-ticker time-series math is one vectorized call for ALL tickers
rets = wide.pct_change()          # daily simple returns, every ticker at once

# and going back to long is one call too
back_to_long = wide.reset_index().melt(
    id_vars="date", var_name="ticker", value_name="close"
)`,
    trap: `Computing returns while the data is still long, e.g. df["close"].pct_change() on the stacked column. That divides AAPL's close by MSFT's previous row wherever tickers are adjacent -- garbage returns with no error raised. If you must stay long, you need groupby("ticker") first; in wide format the mistake is impossible.`,
    followUp: `Your wide matrix has NaN holes because tickers IPO'd at different times. Which downstream computations silently handle that, and which quietly give you a shorter overlap than you think (hint: corr)?`,
  },
  {
    id: "qr-data-02-melt-wide-to-long",
    module: "data",
    title: "Melt: wide back to long",
    difficulty: "warmup",
    question: `A vendor sends you a spreadsheet where each row is a date and there are 500 columns, one per ticker. You need it in a database table with columns date, ticker, close. How do you reshape it, and what do you check afterwards?`,
    thinking: `This is wide-to-long, the inverse of pivot, and the tool is melt (or stack, which does the same via the index). Before reshaping, ask what is actually in those 500 columns: are they all prices, or did the vendor sneak in a volume or a currency column that will get melted into fake tickers? Then think about what melt does to missing data: a NaN cell in the wide matrix becomes an explicit row with a NaN value in long format. Decide on purpose whether to keep those rows (they record "no observation that day", useful for audit) or drop them (cleaner storage). Finally, sanity-check the row count: it should be roughly n_dates times n_tickers minus the NaN cells you dropped. A reshape that silently loses or invents rows is the classic first-week data bug.`,
    answer: `Use melt: keep date as the identifier column, turn the 500 ticker columns into a ticker column and a close column. Or equivalently set date as the index and call stack. Afterwards verify: column names really were all tickers, the row count matches dates times tickers minus dropped NaNs, dtypes are datetime/string/float, and there is exactly one row per (date, ticker) pair.`,
    python: `import pandas as pd

# wide: dates down the side, one column per ticker
wide = pd.read_csv("closes.csv", parse_dates=["date"])

# melt: date stays as an id column, the 500 ticker columns
# collapse into (ticker, close) pairs
long = wide.melt(id_vars="date", var_name="ticker", value_name="close")

# NaN cells became NaN rows -- decide explicitly what to do with them
long = long.dropna(subset=["close"])   # here: drop non-observations

# sanity checks before this goes anywhere near a database
assert long.duplicated(["date", "ticker"]).sum() == 0   # one row per pair
n_cells = wide.shape[0] * (wide.shape[1] - 1)           # dates x tickers
n_nan = int(wide.drop(columns="date").isna().sum().sum())
assert len(long) == n_cells - n_nan                     # nothing lost/invented`,
    trap: `Forgetting that melt turns every non-id column into rows. If the sheet had a stray column like "currency" or "notes", it becomes a fake ticker named currency with text in the close column -- which then silently forces the whole close column to object dtype.`,
  },
  {
    id: "qr-data-03-concat-vs-merge",
    module: "data",
    title: "concat vs merge",
    difficulty: "warmup",
    question: `You have 2023 prices in one DataFrame and 2024 prices in another, same columns. Separately, you have a table mapping ticker to sector. Which operation combines each pair, and how do you decide between concat and merge in general?`,
    thinking: `Ask one question: am I adding more of the same observations, or am I attaching new attributes to existing observations? More rows of the same schema -- 2023 plus 2024 prices -- is stacking, which is concat along axis 0. New columns keyed by some identifier -- sector for each ticker -- is a relational join, which is merge. The failure modes differ, so the choice matters. Concat's risks are duplicated rows where the two files overlap (did the 2023 file end exactly where 2024 starts?) and silently misaligned or unioned columns if the schemas drift. Merge's risks are key mismatches: tickers in the price file missing from the sector map (rows silently dropped on an inner join, or NaN sector on a left join) and unexpected duplicate keys fanning rows out. Always know your expected row count before and check it after.`,
    answer: `Stacking same-schema data is concat: pd.concat([px23, px24]) adds rows. Attaching attributes by key is merge: prices.merge(sectors, on="ticker", how="left") adds columns. Rule of thumb: concat grows rows with the same columns, merge grows columns using a key. After concat, check for overlap duplicates at the seam; after merge, check for unmatched keys and that the row count did not change.`,
    python: `import pandas as pd

# --- stacking: same schema, more observations -> concat ---
px = pd.concat([px23, px24], ignore_index=True)

# the seam is where bugs live: did both files include Dec 29, 2023?
dupes = px.duplicated(["date", "ticker"]).sum()
assert dupes == 0, "overlapping rows at the year boundary"

# --- attaching attributes: keyed lookup -> merge ---
n_before = len(px)
px = px.merge(sectors, on="ticker", how="left",
              validate="many_to_one")   # each ticker maps to ONE sector row

# left join keeps all price rows; unmatched tickers show up as NaN sector
assert len(px) == n_before             # merge must not fan out rows
missing = px.loc[px["sector"].isna(), "ticker"].unique()
# investigate missing -- do not silently drop them`,
    trap: `Using merge with how="inner" to attach sectors and never noticing that tickers absent from the sector map vanished from your price data entirely. Inner joins delete rows without a warning; default to left joins plus an explicit check of what failed to match.`,
    followUp: `The sector file has two rows for one ticker because it changed sector mid-year. What does validate="many_to_one" do now, and how should sector really be keyed?`,
  },
  {
    id: "qr-data-04-pivot-vs-pivot-table",
    module: "data",
    title: "pivot vs pivot_table",
    difficulty: "core",
    question: `You pivot a vendor file of daily closes from long to wide and pandas raises: "Index contains duplicate entries, cannot reshape". A colleague says just switch pivot to pivot_table, it handles that. Do you take the advice?`,
    thinking: `Understand why the error exists before making it go away. pivot is a pure reshape: it requires exactly one value per (index, column) cell and refuses to guess when there are two. pivot_table is an aggregation: given duplicates it applies a reducer, mean by default, and returns a number for every cell without complaint. So the colleague's advice does not fix your problem -- it hides it. Duplicate (date, ticker) rows in a price file mean something is wrong upstream: the file was double-loaded, two vendor feeds got mixed, or a correction row was appended after the original. Averaging the original and the corrected price produces a value that never traded. First ask: why are there duplicates, which copy is authoritative, and what dedup rule encodes that? Only then reshape -- with pivot, so any future duplicates blow up loudly again.`,
    answer: `No. The error is pivot doing its job: two rows claim the same (date, ticker) cell. pivot_table would silently average them -- if one row is a corrected price, you would get a price that never existed. Right response: inspect the duplicates, decide the policy (e.g. keep the last-loaded correction), drop_duplicates accordingly, then use pivot so duplicates keep failing loudly in the future. pivot_table is for intentional aggregation, not duplicate laundering.`,
    python: `import pandas as pd

# reproduce and INSPECT the duplicates first -- never skip this step
dup_mask = long.duplicated(["date", "ticker"], keep=False)  # keep=False marks all copies
dups = long[dup_mask].sort_values(["ticker", "date"])
# look at them: same price twice (harmless reload) or different (correction)?

# policy: file rows are in load order, later row is the vendor correction
clean = (long
         .drop_duplicates(["date", "ticker"], keep="last")  # keep the correction
         )

# pivot stays strict -- future duplicates will raise again, which we WANT
wide = clean.pivot(index="date", columns="ticker", values="close")

# pivot_table by contrast would have done this silently:
#   wide_bad = long.pivot_table(index="date", columns="ticker",
#                               values="close", aggfunc="mean")
# averaging a fat-fingered 1856.0 with the corrected 185.6 -> nonsense price`,
    trap: `Reaching for pivot_table to silence the duplicate error. It "works" every time and quietly averages contradictory rows -- interviewers use this question specifically to see whether you treat errors as information or as obstacles.`,
    followUp: `The duplicates turn out to be identical rows from a double-load. Does keep="last" vs keep="first" matter now, and what cheap assertion would catch a double-load before pivot ever runs?`,
  },
  {
    id: "qr-data-05-dedup-policy",
    module: "data",
    title: "Deduplication policy",
    difficulty: "core",
    question: `Your daily loader appends vendor files into one price table. Today you discover about 2% of (date, ticker) pairs appear twice, sometimes with different closes. Walk me through how you deduplicate.`,
    thinking: `Resist the urge to type drop_duplicates immediately -- dedup is a policy decision, and the policy depends on why the duplicates exist. Split the duplicates into two buckets. Exact duplicates (every column identical) are almost always re-loaded files; keeping either copy is safe. Conflicting duplicates (same key, different close) mean two sources of truth: vendor corrections, two feeds merged, or a parsing bug. For those, ask which copy is authoritative. If files carry a load timestamp or arrive in order, "latest load wins" implements vendor corrections correctly. If two vendors are mixed, you need a vendor precedence rule instead. Whatever you choose, make it deterministic: sort by the tiebreak column first, because drop_duplicates keep="last" depends on row order. Then measure -- how many conflicts, how large the price gaps -- because a 2% conflict rate with big gaps is an upstream bug, not a cleaning chore.`,
    answer: `First separate exact duplicates from conflicting ones. Exact ones: drop, either copy is fine. Conflicting ones: decide which source is authoritative -- usually latest load timestamp wins, implementing vendor corrections -- then sort by that column and drop_duplicates(keep="last") on (date, ticker). Log the count and size of conflicts; if prices differ materially, escalate upstream rather than just cleaning. And add a uniqueness assertion to the loader so this never accumulates silently again.`,
    python: `import pandas as pd

key = ["date", "ticker"]

# measure before touching anything
dup_all = px.duplicated(key, keep=False)
exact = px.duplicated(keep=False)              # duplicate across ALL columns
conflicting = dup_all & ~exact                 # same key, different payload
n_conf = int(conflicting.sum())
# if conflicts are common or price gaps are large, this is an upstream bug

# deterministic policy: latest load_ts wins (vendor corrections overwrite)
clean = (px
         .sort_values(key + ["load_ts"])       # order defines "last"
         .drop_duplicates(key, keep="last"))

# quantify what the policy threw away, for the audit log
dropped = px.loc[dup_all].groupby(key)["close"].nunique()
n_real_conflicts = int((dropped > 1).sum())

# guardrail so the loader fails fast next time
assert not clean.duplicated(key).any()`,
    trap: `Calling drop_duplicates(subset=["date","ticker"]) without sorting first. keep="first" or "last" then depends on whatever row order the concat happened to produce -- your dataset becomes non-reproducible and changes every time the loader runs in a different order.`,
    followUp: `One vendor restates prices up to a week later. Your backtest ran on the original values, production would use the restated ones. Which price should a point-in-time backtest actually see?`,
  },
  {
    id: "qr-data-06-int-with-nan",
    module: "data",
    title: "Integers with missing values",
    difficulty: "core",
    question: `You load a volume column that should be whole numbers, but df["volume"].dtype comes back float64, and 1000000 prints as 1000000.0. What happened, and what are your options?`,
    thinking: `The cause is a pandas classic: the column has missing values, and the default NumPy int64 dtype has no way to represent NaN -- NaN is a floating-point concept. So pandas silently upcasts the whole column to float64 to make room for the NaN. Ask yourself what actually breaks. Cosmetics aside, float64 has a 53-bit integer mantissa, so volumes are exact up to about 9 quadrillion -- fine for equities. The real dangers are joins (an id column upcast to float can fail to match its int counterpart, and 1234.0 written to a CSV no longer round-trips as an id) and semantics (NaN-contaminated arithmetic). The modern fix is the nullable Int64 extension dtype -- capital I -- which stores integers plus a separate missingness mask, so values stay integers and missing prints as <NA>. Weigh that against the cost: some libraries still expect NumPy dtypes.`,
    answer: `The column contains NaNs, and NumPy int64 cannot hold NaN, so pandas upcast to float64 -- standard behavior, not a parsing bug. Options: accept float64 (exact for integers up to 2^53, fine for volume math); use the nullable Int64 dtype, which keeps true integers with a separate <NA> mask; or fill the missing values and downcast, only if zero genuinely means "no volume". Be strictest with identifier columns, where float formatting breaks joins and round-trips.`,
    python: `import pandas as pd
import numpy as np

# the silent upcast in one line
s = pd.Series([100, 200, None])
# s.dtype -> float64, values 100.0, 200.0, NaN (int64 can't hold NaN)

# option 1: nullable integer dtype -- note the capital I in "Int64"
s_int = pd.Series([100, 200, None], dtype="Int64")
# s_int.dtype -> Int64, prints 100, 200, <NA>; stays integer

# ask for it at load time so the upcast never happens
df = pd.read_csv("prices.csv", dtype={"volume": "Int64", "sid": "Int64"})

# option 2: fill-then-downcast -- ONLY if 0 truly means "did not trade"
vol = df["volume"].fillna(0).astype(np.int64)

# why identifiers deserve the most care:
a = pd.DataFrame({"sid": pd.array([1, 2, None], dtype="Int64")})
b = pd.DataFrame({"sid": [1, 2, 3]})              # plain int64
m = a.merge(b, on="sid")   # works; but if sid had become float64 via CSV
                           # round-trip ("1.0"), the join keys stop matching`,
    trap: `Running fillna(0) on volume just to get ints back. Zero volume is a real market state (halted or simply untraded), so you have destroyed the distinction between "no data" and "traded nothing" -- and any liquidity filter downstream now treats them identically.`,
    followUp: `Same issue, but the column is an integer security id used as a merge key across five tables. What loading discipline prevents the float upcast from ever touching a key column?`,
  },
  {
    id: "qr-data-07-categorical-tickers",
    module: "data",
    title: "Categorical dtype for tickers",
    difficulty: "core",
    question: `Your long-format panel has 3,000 tickers and 10 years of daily rows -- about 7.5 million rows -- and the ticker column alone dominates memory. What dtype change helps, how does it work, and where can it bite you?`,
    thinking: `Ask what the ticker column really is: millions of repetitions of only 3,000 distinct strings. Storing each occurrence as a separate Python string object costs 50+ bytes per row of pointers and object overhead. The categorical dtype exploits the repetition: pandas stores the 3,000 unique strings once, plus a compact integer code per row (int16 suffices for 3,000 categories, 2 bytes instead of 50+). That is roughly an order-of-magnitude saving, and groupby("ticker") gets faster too, because pandas groups on the integer codes. Then think about the sharp edges, because there are real ones: string methods may need care, comparing two categoricals with different category sets raises, concat of frames whose categories differ silently falls back to object dtype (your saving evaporates without an error), and merging on category keys can behave surprisingly. So convert late, or manage a shared category set across frames.`,
    answer: `Convert ticker to categorical: astype("category"). Pandas keeps one copy of each unique string and stores a small integer code per row -- with 3,000 tickers that is about 2 bytes per row instead of 50-plus, roughly 10x smaller, and groupbys speed up because they operate on the codes. Caveats: concatenating frames with mismatched category sets silently degrades back to object dtype, and cross-frame comparisons or merges want identical categories -- so either convert after assembly or share one CategoricalDtype everywhere.`,
    python: `import pandas as pd

# measure first -- deep=True is required to count actual string bytes
before = df["ticker"].memory_usage(deep=True)

df["ticker"] = df["ticker"].astype("category")
after = df["ticker"].memory_usage(deep=True)
# typically ~10x smaller: 3,000 strings stored once + int16 code per row

# groupby now works on integer codes -- faster than string hashing
# observed=True skips categories with no rows (and silences the warning)
daily_mean = df.groupby("ticker", observed=True)["close"].mean()

# THE trap: concat with mismatched categories degrades silently
a = df_2023.copy()
b = df_2024.copy()          # 2024 has new IPO tickers -> different categories
both = pd.concat([a, b])
# both["ticker"].dtype is now object -- saving gone, no warning raised

# fix: one shared dtype built from the union of all tickers
all_tickers = sorted(set(a["ticker"]) | set(b["ticker"]))
shared = pd.CategoricalDtype(categories=all_tickers)
a["ticker"] = a["ticker"].astype(shared)
b["ticker"] = b["ticker"].astype(shared)
both = pd.concat([a, b])    # stays categorical`,
    trap: `Converting each yearly file to categorical independently and then concatenating. The category sets differ (new listings, delistings), so concat silently falls back to object dtype -- the memory win disappears and nothing warns you. Convert after assembly, or share one CategoricalDtype.`,
  },
  {
    id: "qr-data-08-stack-unstack",
    module: "data",
    title: "stack, unstack, and MultiIndex",
    difficulty: "core",
    question: `You have a DataFrame indexed by (date, ticker) -- a MultiIndex -- with columns close and volume. Explain what unstack does here, what stack does, and when you'd reach for them instead of pivot and melt.`,
    thinking: `Picture the MultiIndex as two stacked key columns that have been moved into the row labels. unstack takes the innermost index level (ticker here) and rotates it up into the columns, giving you a wide frame -- and because you have two value columns, the result gets two-level columns: (close, AAPL), (close, MSFT), (volume, AAPL), and so on. stack is the exact inverse: it rotates a column level down into the row index. So stack/unstack are the index-based twins of melt/pivot -- same geometry, different starting point. Reach for them when your data is already MultiIndexed, typically right after a groupby over two keys, because they are then one call with no reset_index round-trip. Ask also what happens to missing combinations: unstack materializes every (date, ticker) cell, so absent pairs surface as NaN -- which is often exactly the visibility you want.`,
    answer: `unstack pivots the inner index level (ticker) into columns, turning the (date, ticker)-indexed frame into a date-indexed wide frame -- with two-level columns since there are two value columns. stack is the inverse, rotating a column level back into the index. They are pivot/melt for data that already lives in a MultiIndex, so they shine right after two-key groupbys. Side effect worth knowing: unstack fills absent (date, ticker) combinations with NaN, making missing data visible.`,
    python: `import pandas as pd

# panel indexed by (date, ticker) -- e.g. what a two-key groupby returns
panel = long.set_index(["date", "ticker"]).sort_index()

# unstack: rotate ticker (innermost level) up into the columns
wide = panel.unstack("ticker")
# columns are now a 2-level MultiIndex: (close, AAPL), (volume, AAPL), ...

# select one field -> plain date x ticker matrix, ready for time-series math
closes = wide["close"]
rets = closes.pct_change()

# stack: the exact inverse -- rotate the ticker column level back down
# future_stack=True is the pandas >= 2.2 engine (old default is deprecated)
restored = wide.stack("ticker", future_stack=True)

# the idiomatic habitat: straight after a two-key groupby
sector_flow = (trades
               .groupby(["date", "sector"])["notional"].sum()  # MultiIndex Series
               .unstack("sector")                              # date x sector matrix
               )`,
    trap: `Forgetting that unstacking a frame with several value columns creates two-level columns. Code that then does wide["AAPL"] raises a KeyError -- you must select the field first, wide["close"]["AAPL"], or grab wide["close"] as the matrix you actually wanted.`,
    followUp: `After unstack, some (date, ticker) cells are NaN because those tickers had not listed yet. rets.mean(axis=1) still returns a number every day -- what is it averaging over, and is that what you want?`,
  },
  {
    id: "qr-data-09-float32-vs-float64",
    module: "data",
    title: "float32 vs float64",
    difficulty: "core",
    question: `To halve memory, a teammate proposes storing your entire research price and returns store in float32 instead of float64. Where is that safe, where is it dangerous, and what would you propose instead?`,
    thinking: `Start from what the dtypes give you: float64 carries about 15-16 significant decimal digits, float32 only about 7. Now walk through where each column's precision actually gets consumed. A single price like 185.63 fits comfortably in 7 digits. The danger is never the stored value -- it is accumulation. Compounding thousands of daily returns, summing millions of P&L cells, computing covariance via sums of squared deviations: each operation grinds away digits, and starting from 7 leaves nothing for the grind. Classic symptom: a long cumprod of float32 returns visibly drifts from the float64 answer, or a variance computed two mathematically equivalent ways disagrees in the third digit. Index-like data has its own trap: a Unix timestamp needs 10 digits, so float32 mangles it outright. The pragmatic split: float32 is a storage and transport format; float64 is the compute format. Store compressed, upcast on load for anything that accumulates.`,
    answer: `float32 halves memory and gives about 7 significant digits -- fine for storing individual prices or returns, and standard in ML feature pipelines. It is dangerous wherever error accumulates: compounding returns over years, large sums, covariance and regression internals, and anything index-like such as timestamps or ids. My proposal: keep float32 as the at-rest format on disk, upcast to float64 at load time for computation, and never let ids or timestamps be floats at all. Memory pressure is usually better solved with categoricals and chunking than by degrading compute precision.`,
    trap: `Benchmarking the dtype change on a spot-check -- individual prices match to 5 decimals, ship it -- without testing the accumulated quantities. The corruption only shows up in long cumprods, covariance matrices, and regression betas, exactly the numbers you rarely eyeball.`,
    followUp: `Your covariance matrix in float32 comes back with a small negative eigenvalue and Cholesky fails. Why does reduced precision produce a non-positive-definite matrix, and what are two fixes?`,
  },
  {
    id: "qr-data-10-memory-footprint",
    module: "data",
    title: "Auditing a DataFrame's memory",
    difficulty: "core",
    question: `A colleague's research notebook dies with an out-of-memory error loading a 2 GB CSV that "should easily fit" in 32 GB of RAM. How do you audit where the memory goes, and what are the standard fixes, in order of impact?`,
    thinking: `First kill the intuition that file size predicts memory: 2 GB on disk routinely becomes 10-20 GB in RAM. Ask where the blow-up comes from. Text is the usual culprit: a CSV field of 6 characters costs 6 bytes on disk but 50-plus bytes as a Python string object in an object-dtype column. Then numbers stored as text with stray characters silently parse to object dtype too, costing both memory and correctness. Then dates left as strings instead of datetime64. The audit tool is memory_usage(deep=True) -- deep matters, because without it pandas reports only the 8-byte pointers for object columns, hilariously understating them. Fix in impact order: repeated strings to categorical (10x on those columns), drop columns you never load (usecols), correct numeric widths, and if it still hurts, chunked processing or a columnar format like Parquet that preserves dtypes. Also remember the loader itself needs transient overhead beyond the final frame.`,
    answer: `Run df.memory_usage(deep=True) -- deep=True is essential, otherwise object columns report pointer size only -- and sort. Almost always object-dtype string columns dominate. Fixes by impact: convert repeated strings (tickers, exchanges) to categorical; load only needed columns with usecols; parse dates to datetime64 and fix numbers that parsed as object; downcast oversized numerics; and for the long term switch storage to Parquet, which stores dtypes and loads column-selectively. If it still does not fit, process in chunks.`,
    python: `import pandas as pd

# --- audit: where does the memory actually go? ---
mem = df.memory_usage(deep=True).sort_values(ascending=False)
# deep=True counts real string bytes; without it an object column of
# 50-char strings reports 8 bytes/row -- pure fiction

# object columns are the usual offenders; list them with their cardinality
obj_cols = df.select_dtypes(include="object").nunique()

# --- fixes, biggest lever first ---
# 1) low-cardinality strings -> categorical (often ~10x on that column)
for col in ["ticker", "exchange", "currency"]:
    df[col] = df[col].astype("category")

# 2) don't load what you don't use, and set dtypes AT read time
df = pd.read_csv(
    "big.csv",
    usecols=["date", "ticker", "close", "volume"],
    dtype={"ticker": "category", "volume": "Int64"},
    parse_dates=["date"],       # datetime64: 8 bytes vs ~60 as string
)

# 3) longer term: columnar storage with dtypes baked in
df.to_parquet("big.parquet")   # later reads: select columns, no re-parsing`,
    trap: `Trusting df.memory_usage() or df.info() without deep=True. Object columns show up as 8 bytes per row -- the pointer, not the string -- so the audit points you at the wrong columns and the real hog looks innocent.`,
  },
  {
    id: "qr-data-11-merge-validation",
    module: "data",
    title: "Merging two vendors safely",
    difficulty: "hard",
    question: `You are combining daily closes from two vendors into one master table: vendor A is your primary, vendor B fills A's gaps and cross-checks. Design the merge. What must you verify before, during, and after?`,
    thinking: `Before writing any join, interrogate the keys. Do the vendors even agree on ticker symbology -- is Berkshire BRK.B in one and BRK-B in the other? Unharmonized symbols cause silent non-matches that look like missing data. Are dates the same convention (trade date vs settlement date)? Is each vendor genuinely unique on (date, ticker)? If not, the merge fans out rows multiplicatively. During the merge, encode your assumptions so violations raise: validate="one_to_one" asserts key uniqueness on both sides, and indicator=True labels each row left_only, right_only, or both -- your coverage map for free. After: reconcile prices where both vendors report, because disagreement beyond a few basis points means a corporate-action or timing difference you must resolve before trusting either. Then implement precedence -- A wins, B fills A's holes -- as an explicit combine step, not as an accident of join order.`,
    answer: `First harmonize symbology and date conventions, and verify each vendor is unique on (date, ticker). Then outer-merge on the harmonized key with validate="one_to_one" so duplicate keys raise, and indicator=True so I can count left-only, right-only, and matched rows. Where both report, compute the price discrepancy and investigate anything beyond tolerance -- usually corporate-action timing. Finally apply precedence explicitly: A's close, filled with B's where A is missing, keeping a source column for audit.`,
    python: `import pandas as pd

key = ["date", "sym"]   # sym = harmonized symbol, mapped BEFORE merging

# pre-flight: each vendor must be unique on the key, or the join fans out
assert not a.duplicated(key).any(), "vendor A has duplicate keys"
assert not b.duplicated(key).any(), "vendor B has duplicate keys"

m = a.merge(
    b, on=key, how="outer",
    suffixes=("_a", "_b"),
    validate="one_to_one",   # raises if uniqueness ever breaks -- cheap insurance
    indicator=True,          # labels each row: left_only / right_only / both
)

coverage = m["_merge"].value_counts()
# large left_only or right_only blocks = symbology mismatch or coverage gap

# reconcile where both vendors report a price
both = m["_merge"] == "both"
rel_gap = (m.loc[both, "close_a"] / m.loc[both, "close_b"] - 1).abs()
suspect = m.loc[both].loc[rel_gap > 0.001]   # >10bp: likely corp-action timing
# investigate suspect before trusting either vendor on those days

# explicit precedence: A wins, B fills A's gaps -- plus an audit trail
m["close"] = m["close_a"].fillna(m["close_b"])
m["source"] = m["close_a"].notna().map({True: "A", False: "B"})`,
    trap: `Merging on raw vendor symbols. BRK.B vs BRK-B, or a ticker reused by a different company after a delisting, produces silent non-matches and even wrong matches -- the merge "succeeds" and the damage surfaces months later. Symbology mapping comes before any join, ideally via a security master with permanent ids.`,
    followUp: `Vendor B marks its prices as split-adjusted, vendor A as unadjusted. Your reconciliation flags every stock that ever split. In which representation should the master table store prices, and where do adjustments belong?`,
  },
  {
    id: "qr-data-12-panel-shape-strategy",
    module: "data",
    title: "Choosing a panel shape strategy",
    difficulty: "hard",
    question: `You are designing the data layer for a small research stack: 5,000 stocks, daily data, prices plus 40 signal columns. Long format, wide format, or one wide matrix per field? Argue for a layout and tell me where it hurts.`,
    thinking: `Refuse to pick a single shape in the abstract -- enumerate the access patterns first. Time-series ops (rolling stats, returns) want date-by-ticker matrices. Cross-sectional ops (daily ranks, z-scores, neutralization) want the same matrices, worked row-wise. Joins with metadata and point-in-time filters want long. Appending a day of data wants whatever appends cheaply. The layout that serves compute best is a dict of wide matrices, one per field: closes, volume, each signal -- every matrix date-by-ticker, all sharing identical indexes. That last clause is the real design decision: pin one master (calendar, universe) pair and force every matrix onto it, so cross-field operations align by construction rather than by accident. The costs, honestly: NaN-heavy matrices when the universe churns (memory waste), schema rigidity (adding a field means building a whole new matrix), metadata does not fit matrices at all, and alignment discipline must be enforced or field-vs-field operations silently misalign. So: store long on disk, serve aligned wide matrices in memory.`,
    answer: `Store long on disk -- one row per (date, ticker), appends and joins are natural, Parquet-friendly. Serve research from a dict of wide date-by-ticker matrices, one per field, all reindexed onto a single master calendar and universe so every cross-field expression aligns by construction. Where it hurts: universe churn makes matrices NaN-heavy; adding fields means rebuilding matrices; metadata stays long forever; and the whole scheme rests on the alignment discipline -- one unaligned matrix quietly corrupts every expression it touches.`,
    trap: `Letting each wide matrix keep its own index -- whatever dates and tickers that field happened to have. Pandas will happily align two differently-indexed matrices in an expression, unioning indexes and injecting NaNs, so signals times prices returns a plausible-looking frame that is quietly wrong at every edge. One master index, asserted everywhere.`,
    followUp: `Your universe is point-in-time: stocks enter and exit the index over the decade. Fixed matrix columns for the union of all members, or ragged per-date universes? What does each choice do to survivorship handling?`,
  },
  {
    id: "qr-data-13-dtype-drift-concat",
    module: "data",
    title: "Silent dtype drift in pipelines",
    difficulty: "hard",
    question: `A daily job concatenates each new day's file onto a growing price table. Months later, someone notices df["close"].dtype is object and everything downstream is slow. Nothing ever raised an error. Reconstruct what likely happened and how to make this fail loudly.`,
    thinking: `Work backwards from the rule: an object-dtype numeric column means at least one non-numeric value got in, and pandas downgraded the whole column rather than lose data. Now think about which single day did it. Candidates: a file where the vendor wrote N/A or a dash for a halted stock's close; a European-formatted file with comma decimals; a header row swallowed as data; a currency symbol; or an empty file that parsed a footer. The insidious part is the mechanics of the drift: concat takes the common denominator of dtypes, so one object-dtype day poisons the entire concatenated column forever after -- and nothing raises, because object dtype is a legal dtype. Comparisons even keep "working" via string ordering. The fix is a schema contract at the boundary: parse each incoming file with explicit dtypes so bad values raise at read time, or validate the frame's dtypes immediately after parsing, before concat. Boundaries fail loudly; interiors then stay clean.`,
    answer: `Some single day's file contained a non-numeric close -- a vendor "N/A", comma decimals, a stray header -- so that day parsed as object, and concat silently downgraded the whole accumulated column, since concat takes the lowest common dtype and object is legal. Fix: enforce a schema at ingestion -- explicit dtype= in read_csv so bad values raise immediately, or a post-parse assertion that every column matches the expected dtype -- and repair the history with to_numeric(errors="coerce") plus inspection of what got coerced.`,
    python: `import pandas as pd
import numpy as np

# --- forensics on the existing table: find the poison rows ---
as_num = pd.to_numeric(df["close"], errors="coerce")  # unparseable -> NaN
bad = df.loc[as_num.isna() & df["close"].notna()]
# inspect bad: "N/A"? "1.234,56"? a repeated header "close"? Now you know
# which day and which vendor quirk started the drift.

# repair, consciously: coerce, then decide what NaN closes mean
df["close"] = as_num

# --- prevention: a schema contract at the ingestion boundary ---
SCHEMA = {"close": "float64", "volume": "Int64", "ticker": "category"}

def load_day(path: str) -> pd.DataFrame:
    day = pd.read_csv(path, dtype=SCHEMA, parse_dates=["date"])
    # dtype= makes a bad value raise HERE, at the file, on the day it arrives
    # -- not months later as mystery slowness
    return day

# belt and braces: assert before every concat; one object day poisons all
def safe_append(table: pd.DataFrame, day: pd.DataFrame) -> pd.DataFrame:
    for col, dt in SCHEMA.items():
        assert str(day[col].dtype) == dt, "schema drift in " + col
    return pd.concat([table, day], ignore_index=True)`,
    trap: `Fixing the symptom with a one-off astype(float) on the accumulated table without finding which values were non-numeric. astype raises on "N/A" -- so people switch to errors="coerce" and silently NaN out rows they never looked at, converting a loud data-quality signal into invisible missing prices.`,
    followUp: `Same pipeline, subtler drift: a day's file is missing the volume column entirely, and concat fills it with NaN, upcasting Int64 -- no error. What does a real schema validation layer check beyond dtypes?`,
  },
  {
    id: "qr-data-20260808-chained-indexing",
    module: "data",
    title: "Chained indexing and SettingWithCopyWarning",
    difficulty: "warmup",
    question: `You clean a price panel with df[df["volume"] == 0]["close"] = np.nan to null out closes on zero-volume days. Pandas raises a SettingWithCopyWarning, and when you check afterward the closes are unchanged. What happened, and how do you fix it?`,
    thinking: `Two square-bracket operations chained together are two separate calls: df[mask] first, then ["close"] = ... on whatever that returned. Pandas cannot promise df[mask] is a view into the original frame -- it is often an intermediate copy -- so the assignment can land on a throwaway object instead of df itself, with no reliable way to know which without inspecting internals. That ambiguity is exactly what the warning flags: your code "worked" by luck before, or silently no-ops now. The fix is not to suppress the warning but to remove the chain: do the row selection and the column write in ONE call, so there is only a single indexing operation and no ambiguity about the target.`,
    answer: `Chained indexing performs two separate operations, and the first one may return a copy rather than a view -- so the assignment can silently miss the original DataFrame. Collapse it into a single .loc call: df.loc[mask, "close"] = value. One operation, one unambiguous target, no warning.`,
    python: `import pandas as pd
import numpy as np

# WRONG: chained indexing -- two separate __getitem__/__setitem__ calls.
# df[mask] may return a copy; the assignment can land on that copy
# and never touch df. Pandas warns because it cannot tell you which.
df[df["volume"] == 0]["close"] = np.nan   # SettingWithCopyWarning, silently ineffective

# RIGHT: a single .loc call -- one operation, unambiguous target.
df.loc[df["volume"] == 0, "close"] = np.nan

# if you genuinely want a separate frame to mutate, say so explicitly
zero_vol = df[df["volume"] == 0].copy()
zero_vol["close"] = np.nan   # fine: zero_vol is intentionally independent`,
    trap: `Silencing the warning with pd.options.mode.chained_assignment = None instead of fixing the chain. That deletes the signal, not the bug -- the assignment can still be a no-op, now with nothing to catch it in code review.`,
    followUp: `You now write df2 = df[df["volume"] == 0]; df2["close"] = np.nan on purpose, intending df2 as an independent frame. Pandas still warns. Why, and what one method call removes the ambiguity?`,
  },
  {
    id: "qr-data-20260809-json-normalize",
    module: "data",
    title: "Flattening nested vendor JSON",
    difficulty: "core",
    question: `A new vendor's REST API returns each day's data as nested JSON: a list of records where each record has a flat date and ticker but the fundamentals are nested three levels deep, e.g. record["financials"]["income_statement"]["revenue"]. You need this as a flat DataFrame with columns like financials.income_statement.revenue for downstream joins. Walk me through building it and what to check.`,
    thinking: `Reach for json_normalize, which flattens nested dicts into dotted column names in one call. But first ask two questions about the payload's shape. Does the nesting depth and key set stay IDENTICAL across every record, or do some records simply omit an optional key -- because json_normalize is forgiving by design, an absent nested key silently produces NaN rather than an error, so schema drift across records is invisible unless you check for it explicitly. Second, is any nested field actually a repeating LIST -- multiple filings, multiple share classes -- rather than a fixed dict? Normalizing without telling json_normalize about that list leaves it as a single opaque Python object sitting in one cell; the DataFrame looks flat in a repr but one column silently holds lists, and every vectorized operation on it either errors confusingly or coerces to string.`,
    answer: `Use pd.json_normalize with sep="." for dotted column names on nested scalar fields, and record_path plus meta for any field that is actually a repeating list, so each list item becomes its own row instead of one opaque cell. Verify afterward: check that the expected columns exist (an optional nested key missing from a record silently becomes NaN, not an error) and that dtypes are clean, since a numeric leaf that is sometimes None, sometimes a number, and sometimes a string ends up object dtype.`,
    python: `import pandas as pd

# raw: list of dicts as returned by the vendor API, one entry per (ticker, date)
raw = [
    {"date": "2026-08-07", "ticker": "AAPL",
     "financials": {"income_statement": {"revenue": 94.9e9, "eps": 1.64}}},
    {"date": "2026-08-07", "ticker": "MSFT",
     "financials": {"income_statement": {"revenue": 62.0e9}}},  # eps missing here
]

# sep="." gives dotted column names matching the nested path -- easy to reason about
flat = pd.json_normalize(raw, sep=".")
# columns: date, ticker, financials.income_statement.revenue, financials.income_statement.eps

# MSFT's missing eps becomes NaN, not a KeyError -- json_normalize is forgiving
# BY DESIGN, so schema drift across records is invisible unless you check for it
expected_cols = {"date", "ticker", "financials.income_statement.revenue",
                  "financials.income_statement.eps"}
assert expected_cols.issubset(flat.columns)

# if a record instead carries a LIST of filings (repeating), record_path
# explodes it into one row per item; meta carries the flat id columns along
raw_multi = [{"ticker": "AAPL", "filings": [{"q": 1, "eps": 1.5}, {"q": 2, "eps": 1.6}]}]
exploded = pd.json_normalize(raw_multi, record_path="filings", meta="ticker", sep=".")
# WITHOUT record_path, "filings" would land as one cell holding a raw Python list --
# looks fine in a repr, breaks every vectorized op that touches it`,
    trap: `Calling json_normalize on the raw payload without record_path when a field is actually a repeating list (multiple filings, multiple share classes). The list survives as a single object in one cell -- the DataFrame looks flat but one column silently holds Python lists, and a merge or a numeric op on it either errors confusingly or coerces the whole column to string.`,
    followUp: `Different tickers in the same batch have the nested revenue key at completely different depths because two vendors were merged upstream into one feed. What is more robust than dot-path column names for reconciling those two schemas?`,
  },
  {
    id: "qr-data-20260811-groupby-transform-vs-apply",
    module: "data",
    title: "GroupBy transform vs apply: the silent shape trap",
    difficulty: "warmup",
    question: `You need to demean a return column within each sector and keep every row aligned to its original position for a later merge. A teammate writes df.groupby(sector)[ret].apply(lambda g: g - g.mean()) and it runs fine today. Why do you ask them to use transform instead, and what could go wrong later if they do not?`,
    thinking: `transform has a contract enforced by pandas: it must return one output value per input row, so pandas can hand you back a Series that is index-aligned to the original frame every time, and it dispatches to fast, vectorized per-group code paths for common reductions. apply has no such contract -- it hands each group's sub-frame to your function and stitches together whatever comes back, inferring the shape from the result. Today the lambda returns a same-length Series per group, so apply happens to behave like transform, just slower because it loops through groups in Python. But apply's behavior is a property of what the function returns, not of what you intended -- change the lambda to something that collapses a group to one number (a legitimate, common edit, like adding a summary stat next to it) and the SAME call silently switches from a row-aligned broadcast to a group-collapsed aggregation, with no error, just a differently shaped and now misaligned result.`,
    answer: `transform enforces a one-output-row-per-input-row contract, so its result always aligns back to the original index, and pandas routes common cases through fast vectorized paths instead of a Python loop over groups. apply infers its output shape from whatever the function returns, so the identical call can silently flip between a row-aligned broadcast and a group-collapsing aggregation depending on a small, unrelated edit inside the lambda -- with no error to flag the change. Use transform whenever the operation is meant to broadcast back to every row; reserve apply for genuinely group-shaped results.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "sector": ["tech", "tech", "fin", "fin"],
    "ret":    [0.02, 0.04, -0.01, 0.03],
})

# RIGHT: transform guarantees row-aligned output, fast vectorized path
df["ret_demeaned"] = df.groupby("sector")["ret"].transform(lambda g: g - g.mean())

# apply happens to look identical today...
df["ret_demeaned_apply"] = df.groupby("sector")["ret"].apply(lambda g: g - g.mean())
# ...but a tiny, plausible edit changes its OUTPUT SHAPE, not just its value:
collapsed = df.groupby("sector")["ret"].apply(lambda g: g.mean())  # one row per GROUP now
# collapsed has a sector-level index, not the original row index --
# merging it back requires a join, not a plain column assignment

# performance: transform uses cython paths for common reductions;
# apply always pays the python-level per-group loop
# %timeit df.groupby("sector")["ret"].transform("mean")          # fast
# %timeit df.groupby("sector")["ret"].apply(lambda g: g.mean())  # much slower`,
    trap: `Assuming a passing test today proves apply is safe here. The bug does not live in the data, it lives in the function body -- a future refactor of the lambda (adding a second summary line, early-returning a scalar for one edge-case group) changes apply's output shape without changing a single line outside the lambda, and the assignment that used to broadcast cleanly now raises or silently reindexes with NaNs.`,
    followUp: `When would apply be the right tool instead of transform? (When the per-group computation genuinely needs multiple columns jointly, like a per-sector regression, or when you deliberately want a group-collapsed result -- transform cannot do either.)`,
  },
  {
    id: "qr-data-20260810-groupby-multi-agg",
    module: "data",
    title: "Flattening MultiIndex columns after groupby.agg",
    difficulty: "warmup",
    question: `You compute daily per-ticker stats with df.groupby("ticker").agg({"close": ["mean", "std"], "volume": "sum"}) and the result's columns come back as a confusing two-level MultiIndex like ("close", "mean"). Downstream code that expects a column named avg_close breaks. What is happening and how do you get flat, readable column names?`,
    thinking: `agg with a dict of lists returns one column level per aggregation function alongside the original field name, because pandas has no way to know you want "close_mean" as a single string -- it hands you the (field, func) pair as a tuple and leaves flattening to you. This is a case where the API optimizes for expressiveness over convenience: multiple stats per field is a common ask, so it defaults to the layout it can build for free, a MultiIndex, rather than guessing a naming convention. Reach for two idiomatic fixes: rename via named aggregation with a tuple of (source column, function), which lets you assign each output column its own flat name inline, or join the tuple levels yourself with an underscore after the fact. Named aggregation is generally the better habit because the flat name is declared at the same place the computation happens, not maintained as a separate renaming step, so it cannot drift out of sync when someone later adds another aggregation.`,
    answer: `agg with a dict of lists produces one MultiIndex column per (field, function) pair since pandas will not guess a flat name for you. Either flatten after the fact by joining the levels with an underscore, or better, use named aggregation -- groupby(...).agg(avg_close=("close", "mean"), ...) -- which declares the flat output name at the point of computation so it cannot drift out of sync later.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "ticker": ["AAPL", "AAPL", "MSFT", "MSFT"],
    "close":  [185.6, 184.2, 370.9, 373.2],
    "volume": [50_000_000, 48_000_000, 22_000_000, 21_000_000],
})

# dict-of-lists agg -> two-level MultiIndex columns: ("close","mean"), etc.
raw = df.groupby("ticker").agg({"close": ["mean", "std"], "volume": "sum"})

# fix 1: flatten after the fact by joining the levels
raw.columns = ["_".join(col).strip("_") for col in raw.columns]

# fix 2 (preferred): named aggregation declares the flat name up front,
# so a renaming step can never drift out of sync with the aggregations
clean = df.groupby("ticker").agg(
    avg_close=("close", "mean"),
    std_close=("close", "std"),
    total_volume=("volume", "sum"),
)`,
    trap: `Indexing the MultiIndex result with raw["close"] and getting back a two-column frame (mean and std both), then feeding that into code expecting a single Series -- the failure surfaces downstream as a confusing shape error, far from where the ambiguous column selection actually happened.`,
    followUp: `You add a custom aggregation passed as a plain Python function instead of a string. What does its column name look like in the MultiIndex, and how does named aggregation handle that case differently?`,
  },
  {
    id: "qr-data-20260812-stable-sort-price-time",
    module: "data",
    title: "Stable sort for price-time priority",
    difficulty: "warmup",
    question: `You're reconstructing a limit order book from a raw trade log that isn't in price order. You need to sort resting orders by price for matching, but orders at the same price must stay in original arrival order (price-time priority). Does sort_values give you that for free, or do you need to do something else?`,
    thinking: `Recall what "stable" means for a sort: ties keep their original relative order instead of being shuffled arbitrarily. pandas' default sort_values kind is quicksort, which is fast but not guaranteed stable -- two orders at the same price can come out in either order, and that ordering is arbitrary, not necessarily wrong-looking, so the bug hides easily. Price-time priority is exactly a stability requirement: the sort key is price, and the IMPLICIT secondary key is arrival order, which is already encoded in the row order of a log that arrived in sequence. A stable sort preserves that secondary key for free; an unstable one silently discards it. The fix costs nothing -- kind="stable" (mergesort under the hood) is still O(n log n).`,
    answer: `pandas' default sort ("quicksort") is not guaranteed stable, so orders tied on price can silently be reordered, breaking time priority. Pass kind="stable" (or "mergesort") to sort_values so ties keep their original relative order -- that original row order already IS the arrival/time-priority order, since the log arrives in sequence. Same O(n log n) cost, correct result.`,
    python: `import pandas as pd

orders = pd.DataFrame({
    "order_id": [101, 102, 103, 104],
    "price":    [100.5, 100.0, 100.5, 100.0],   # two ties at each price level
    # arrival order IS the row order -- no separate timestamp column needed
})

# WRONG: default kind="quicksort" is NOT guaranteed stable -- ties can
# silently swap, corrupting time priority within a price level
unstable = orders.sort_values("price")

# RIGHT: kind="stable" (mergesort under the hood) preserves the original
# row order among ties, which is the arrival/time-priority order
book = orders.sort_values("price", kind="stable")
# within price 100.5: order 101 stays ahead of order 103 (arrived first)
# within price 100.0: order 102 stays ahead of order 104

assert book.query("price == 100.5")["order_id"].tolist() == [101, 103]`,
    trap: `Assuming sort_values is always stable because "that's usually how sorting works." NumPy's default quicksort is not stable and pandas inherits that default; only kind="stable" or "mergesort" guarantees it, and the difference is invisible until two orders tie on price and get silently swapped.`,
  },
  {
    id: "qr-data-20260813-wide-to-long-multi-stub",
    module: "data",
    title: "wide_to_long for multi-horizon columns",
    difficulty: "core",
    question: `A signal file has columns permno, ret_1m, ret_3m, ret_12m, vol_1m, vol_3m, vol_12m -- one row per stock, horizon baked into the column name. You need long format: permno, horizon, ret, vol. melt alone turns every column into its own row and loses the pairing between ret_3m and vol_3m. What do you use instead, and how does it know which columns belong together?`,
    thinking: `Plain melt cannot do this because it has no concept of "these two columns share a horizon" -- it just stacks every value column into one generic column, so ret_3m and vol_3m end up as two unrelated rows instead of two fields of the same observation. What you actually have is TWO stub variables (ret, vol) each varying across the SAME suffix (1m, 3m, 12m), and pandas has a dedicated tool for exactly that shape: wide_to_long. You tell it the stubnames (the prefixes, ret and vol), which column holds the row id (permno), and the pattern of the suffix. It matches every stubname against every suffix, pulls the paired columns onto the same output row, and puts the suffix into a new index level -- so ret_3m and vol_3m land on the identical (permno, 3m) row automatically. The one sharp edge: it is strict about exact stub-plus-suffix matching, so a stray inconsistently named column (ret_ytd with no matching vol_ytd) either gets silently dropped or raises, depending on version -- always diff the input and output column counts.`,
    answer: `Use pd.wide_to_long with stubnames=["ret", "vol"], i=\"permno\", j=\"horizon\", sep="_" and a suffix pattern matching 1m, 3m, 12m. It pairs each stubname with each matching suffix and places both fields of a horizon on the same output row, which melt cannot do since melt has no notion of columns being paired. Always check the row and column counts before and after -- a stub without a matching suffix for one variable gets silently dropped rather than raising.`,
    python: `import pandas as pd

wide = pd.DataFrame({
    "permno": [10001, 10002],
    "ret_1m": [0.02, -0.01], "ret_3m": [0.05, 0.01], "ret_12m": [0.18, 0.04],
    "vol_1m": [0.15, 0.22], "vol_3m": [0.16, 0.21], "vol_12m": [0.19, 0.24],
})

# stubnames = the shared prefixes; j names the new column holding the suffix;
# suffix= restricts matching to exactly these horizon tokens
long = pd.wide_to_long(
    wide, stubnames=["ret", "vol"], i="permno", j="horizon",
    sep="_", suffix="1m|3m|12m",
).reset_index()
# one row per (permno, horizon), with ret and vol correctly paired

# sanity check: no columns silently dropped for lacking a stub partner
n_expected = wide.shape[0] * 3   # 2 permnos x 3 horizons
assert len(long) == n_expected`,
    trap: `Reaching for melt and then trying to re-pair ret and vol afterward with a string-split-and-pivot. It works, but it is exactly what wide_to_long already does in one call -- and the manual version is where an off-by-one in the split silently mismatches a ret row to the wrong vol row.`,
    followUp: `One stock is missing its vol_12m column entirely because that horizon wasn't available yet for a recent IPO. What does wide_to_long do with that row, and is silently dropping it or silently NaN-filling it the behavior you want here?`,
  },
  {
    id: "qr-data-20260814-explode-list-column",
    module: "data",
    title: "Exploding list-valued columns with explode()",
    difficulty: "warmup",
    question: `A positions feed gives you one row per (date, trader) with an "instruments" column holding a Python list of tickers held that day, plus a "notional" column for the trader's total exposure. You need one row per (date, trader, ticker) to join against a per-ticker return series. What's the pandas call, and what's the catch with the notional column afterward?`,
    thinking: `explode() takes a column of list-likes and gives you one row per element, replicating every other column's value across the new rows. That's exactly what you want for instruments, but every scalar column -- including notional -- gets copied unchanged onto each fanned-out row, not divided. So after exploding a 2-instrument row with notional 1,000,000, you get two rows that each say notional=1,000,000, which reads like a per-instrument number but is actually the trader's whole position repeated. Before joining, always check: did the row count multiply the way you expected, and does every duplicated scalar column still mean what its name implies, or does it need dividing (equal-weight split) or dropping to avoid double-counting exposure downstream.`,
    answer: `Use positions.explode("instruments", ignore_index=True) -- it produces one row per list element and duplicates every other column's value onto each new row. The catch: notional doesn't get split across instruments, it's copied verbatim, so post-explode it means "this trader's total notional" repeated on every row, not a per-instrument figure. If you need a per-instrument number, divide it yourself (e.g. by list length) before or after exploding.`,
    python: `import pandas as pd

positions = pd.DataFrame({
    "date": ["2024-06-03", "2024-06-03"],
    "trader": ["A", "B"],
    "instruments": [["AAPL", "MSFT"], ["GOOG"]],
    "notional": [1_000_000, 500_000],
})

exploded = positions.explode("instruments", ignore_index=True)
# notional is COPIED, not split: both AAPL and MSFT rows still say 1,000,000
print(exploded)

# fix, if you actually want a per-instrument figure: divide before exploding
per_instrument = positions.assign(
    notional=positions["notional"] / positions["instruments"].str.len()
).explode("instruments", ignore_index=True)
assert per_instrument["notional"].sum() == positions["notional"].sum()`,
    trap: `Treating the exploded notional as already being per-instrument and summing it across a trader's rows -- that silently multiplies their exposure by however many instruments they held that day.`,
    followUp: `How would you validate the exploded row count matches your expectation before you trust anything downstream of it?`,
  },
  {
    id: "qr-data-20260815-boolean-mask-and-or",
    module: "data",
    title: "Boolean masks: & vs and, and precedence",
    difficulty: "warmup",
    question: `You write df[df["sector"] == "tech" and df["mktcap"] > 1e9] to filter big tech names and pandas raises ValueError: The truth value of a Series is ambiguous. What's actually going wrong, and what's the fix -- including a precedence trap that bites even after you fix the first part?`,
    thinking: `Python's and/or call bool() on each operand to decide which branch to take, and bool() of a Series with more than one element is deliberately undefined -- pandas has no way to collapse a thousand True/False values into one truth value, so it refuses to guess and raises instead of picking something arbitrary. The fix is pandas' elementwise operators, & | ~, which are overloaded to compare Series position by position and return a boolean Series, exactly what filtering needs. But this trades one gotcha for another: in python, & binds TIGHTER than comparison operators like ==, the opposite of and/or's precedence. So df["sector"] == "tech" & df["mktcap"] > 1e9 without parentheses evaluates the & first, between "tech" and a Series -- not the comparison you intended. Every individual comparison needs its own parentheses before combining with &.`,
    answer: `and/or force python to call bool() on each side, and bool() of a multi-element Series is ambiguous by design, so pandas raises rather than silently picking an element. Use the elementwise operators & | ~ instead, which compare position-by-position. The follow-on trap: & binds tighter than ==, so you must parenthesize each comparison: df[(df["sector"] == "tech") & (df["mktcap"] > 1e9)] -- omitting the parens silently changes what gets evaluated first.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "sector": ["tech", "tech", "fin"],
    "mktcap": [2.0e9, 0.5e9, 3.0e9],
})

# WRONG: raises ValueError -- "and" tries to call bool() on a Series
# big_tech = df[df["sector"] == "tech" and df["mktcap"] > 1e9]

# WRONG: no ValueError, but silently wrong -- & binds before ==
# bad = df[df["sector"] == "tech" & df["mktcap"] > 1e9]

# RIGHT: elementwise & with each comparison parenthesized
big_tech = df[(df["sector"] == "tech") & (df["mktcap"] > 1e9)]

# same idea for "or" -> "|", and negation "not" -> "~"
not_tech = df[~(df["sector"] == "tech")]`,
    trap: `Fixing the ValueError by switching to & but forgetting the parentheses. The code stops crashing -- Python happily evaluates "tech" & df["mktcap"], which errors on a string-vs-Series &, or if types align differently just silently produces the wrong mask. A clean run is not proof the filter is correct.`,
    followUp: `You need to combine four conditions and the parenthesized & chain is getting unreadable. What's the more scalable alternative for many conditions -- np.select, or building the mask incrementally with named boolean Series?`,
  },
  {
    id: "qr-data-20260816-multiindex-loc-indexslice",
    module: "data",
    title: "Slicing a MultiIndex safely with pd.IndexSlice",
    difficulty: "core",
    question: `You've pivoted a panel into a DataFrame with a MultiIndex on the columns (level 0 = field, like "close" or "volume"; level 1 = ticker). How do you select every ticker's "close" column at once, and why does df["close", "AAPL"] sometimes work fine while a partial slice across levels breaks?`,
    thinking: `A MultiIndex is really a hierarchy of tuples, and pandas needs it lexsorted at every level to do fast, safe partial slicing -- an unsorted MultiIndex silently falls back to slower paths and can raise UnsortedIndexError the moment you try a partial slice. Plain bracket indexing like df["close", "AAPL"] works because it's a single, fully-specified tuple with no ambiguity. The trouble starts the moment you want to fix one level while slicing across the other -- select the whole "close" level for every ticker, or combine that with a row date range -- because a bare tuple can't express "this exact label here, any value there" cleanly. pd.IndexSlice builds a proper per-level slicer object so .loc reads unambiguously: this label or slice at level 0, that one at level 1, composing correctly with row slicing too. First move on any MultiIndex-column frame: sort_index(axis=1) once, then always slice through .loc with IndexSlice instead of nested bracket chains.`,
    answer: `Sort the MultiIndex columns once with df.sort_index(axis=1) so partial slicing is fast and won't raise UnsortedIndexError, then slice with pd.IndexSlice: df.loc[:, pd.IndexSlice["close", :]] selects the "close" field across every ticker, and composes cleanly with row slicing. Bare tuple indexing like df["close","AAPL"] works for one fully-specified tuple but breaks down the moment you need a partial slice on one level while fixing the other.`,
    python: `import pandas as pd
import numpy as np

dates = pd.date_range("2026-01-01", periods=5, freq="B")
tickers = ["AAPL", "MSFT", "GOOG"]
fields = ["close", "volume"]

cols = pd.MultiIndex.from_product([fields, tickers], names=["field", "ticker"])
rng = np.random.default_rng(0)
df = pd.DataFrame(rng.normal(100, 5, (5, 6)), index=dates, columns=cols)

# sort once -- required for fast, safe partial MultiIndex slicing
df = df.sort_index(axis=1)

idx = pd.IndexSlice
# every ticker's close column, every date
close_all = df.loc[:, idx["close", :]]

# close for AAPL and MSFT only, over the first 3 dates -- composes
# a row slice with a partial column slice in one clean call
subset = df.loc[dates[:3], idx["close", ["AAPL", "MSFT"]]]

# works, but only because the tuple is fully specified -- doesn't
# generalize the moment you need a partial slice on either level
single = df["close", "AAPL"]`,
    trap: `Assuming df.loc[("close", slice(None))] and df.loc[:, ("close", slice(None))] behave the same. The first slices ROWS with a 2-tuple label (usually a KeyError against a single-level row index); the second correctly targets columns. IndexSlice removes this footgun by making the axis and the per-level slices explicit.`,
    followUp: `You need to swap which level is outermost -- ticker first, field second -- for a downstream step. What's the one-line call, and why can it silently produce an unsorted index again? (df.swaplevel(axis=1) then sort_index(axis=1) again -- swaplevel reorders the tuples without re-sorting them.)`,
  },
  {
    id: "qr-data-20260817-concat-keys-vendor-tagging",
    module: "data",
    title: "Tagging vendor origin with pd.concat(keys=...)",
    difficulty: "core",
    question: `You're combining daily bars from two vendors (Bloomberg and a cheaper alt-data provider) into one DataFrame for a reconciliation check. How do you stack them so you can still tell, row by row, which vendor a given observation came from -- without adding a manual "source" column yourself?`,
    thinking: `The naive move is looping over vendors and manually assigning df["source"] = name before concatenating -- it works but it's boilerplate you'll repeat every time you add a feed. pd.concat has a keys parameter built for exactly this: pass a list of labels alongside the list of DataFrames and it prepends a new outer index level carrying that label, one level per input frame, with zero manual column-writing. The result is a MultiIndex on rows (or columns, with axis=1) where level 0 is the vendor tag and the rest is each frame's original index -- so you can .xs() out one vendor's slice, or groupby(level=0) to compare vendors, without ever having typed a source column by hand.`,
    answer: `Pass keys=["bloomberg", "altdata"] to pd.concat alongside the list of DataFrames; it prepends a new outer index level holding that label, so every row carries its vendor tag automatically. Slice one vendor with df.xs("bloomberg", level=0), or compare across vendors with groupby(level=0) -- no manual source column needed, and it generalizes cleanly as more feeds get added.`,
    python: `import pandas as pd
import numpy as np

dates = pd.date_range("2026-01-01", periods=4, freq="B")
bbg = pd.DataFrame({"close": [101.2, 101.5, 100.9, 102.1]}, index=dates)
alt = pd.DataFrame({"close": [101.3, 101.4, 100.8, 102.3]}, index=dates)

# keys= adds a new outer index level -- no manual "source" column needed
combined = pd.concat([bbg, alt], keys=["bloomberg", "altdata"], names=["source", "date"])

# pull one vendor's slice back out
bbg_only = combined.xs("bloomberg", level="source")

# compare vendors' closes side by side, one row per date, one col per vendor
by_vendor = combined["close"].unstack(level="source")
by_vendor["diff"] = by_vendor["bloomberg"] - by_vendor["altdata"]`,
    trap: `Forgetting names= on concat leaves the new level unlabeled, so groupby(level=0) still works but downstream code referencing level="source" by name breaks -- always name the keys level explicitly.`,
    followUp: `Same trick with axis=1 instead of row-wise -- what changes? (It prepends a MultiIndex COLUMN level instead, useful when both vendors report the same dates but you want columns like (bloomberg, close) side by side rather than stacking rows.)`,
  },
  {
    id: "qr-data-20260818-merge-validate-param",
    module: "data",
    title: "merge()'s validate= parameter: catching a silent duplicate-key blowup",
    difficulty: "core",
    question: `You're merging a price panel (one row per ticker per day) against a static reference table that's supposed to have exactly one row per ticker. The merge runs fine, no error, but afterward you notice the row count roughly tripled and P&L numbers are impossible. What likely happened, and how do you make this fail loudly next time instead of silently?`,
    thinking: `pd.merge doesn't care whether your join key is unique on either side by default -- it just does whatever many-to-many cartesian expansion the keys imply. If the reference table secretly has duplicate ticker rows (a stale re-listing, a vendor's ticker recycled across two entities, a header row read in twice), every price row matching that ticker gets multiplied by however many reference rows share the key. Nothing errors: you get a bigger DataFrame with each price duplicated 2x or 3x, and any downstream P&L or notional sum silently inflates by that same factor. The fix that catches this at the source rather than downstream: pass validate=... to merge, e.g. validate="many_to_one" when you expect the right side unique per key. It raises a MergeError immediately if that assumption is violated, instead of letting a silently duplicated frame propagate into a wrong Sharpe ratio three steps later.`,
    answer: `merge() has no obligation to warn you about duplicate keys -- if the reference table has repeated tickers, every matching price row gets multiplied out for each duplicate, silently inflating row count and any downstream sum. Pass validate="many_to_one" (or "one_to_one", "one_to_many" depending on the expected shape) to merge -- pandas checks key uniqueness on the relevant side(s) and raises a MergeError immediately if violated, turning a silent data-quality bug into a loud one at the point of the merge.`,
    python: `import pandas as pd

prices = pd.DataFrame({
    "ticker": ["AAPL", "AAPL", "MSFT", "MSFT"],
    "date": pd.to_datetime(["2026-08-17", "2026-08-18"] * 2),
    "close": [227.1, 228.4, 412.0, 414.5],
})

# bug: a stale re-listing left two reference rows for AAPL
ref = pd.DataFrame({
    "ticker": ["AAPL", "AAPL", "MSFT"],
    "sector": ["Tech", "Tech", "Tech"],
})

# validate= raises instead of silently duplicating every AAPL price row
try:
    merged = prices.merge(ref, on="ticker", validate="many_to_one")
except pd.errors.MergeError as exc:
    print("caught bad reference data before it touched P&L:", exc)

# after dedup, the same merge passes cleanly
ref_clean = ref.drop_duplicates(subset="ticker")
merged = prices.merge(ref_clean, on="ticker", validate="many_to_one")`,
    trap: `Trusting a shape check (len(merged) == len(prices)) to catch this after the fact. It only works if you remember to add it every single merge -- validate= makes the check structural and impossible to forget, and it fires before the bad frame is ever used.`,
    followUp: `What's the equivalent guard when you expect BOTH sides to have unique keys, like joining two reference tables together? (validate="one_to_one" -- raises if either side has duplicate keys.)`,
  },
  {
    id: "qr-data-20260819-combine-first",
    module: "data",
    title: "combine_first vs fillna for patching gaps from a secondary source",
    difficulty: "core",
    question: `You have a primary vendor's price series with occasional missing days, and a secondary vendor's series that covers most of the same gaps but isn't a strict superset. A teammate writes primary.fillna(secondary) to patch the gaps. Does that work, and how is combine_first different?`,
    thinking: `fillna accepts another aligned object and fills NaNs from it, so primary.fillna(secondary) does work for the simple case -- it fills matching NaN cells. But look closely at what it does NOT do: fillna never changes the caller's index. If secondary has a date primary is entirely missing (not NaN, just absent as a row), that date is silently dropped, because fillna only ever fills cells that already exist in primary's own index. combine_first does two things at once: it unions both indexes first, THEN fills primary's gaps from secondary wherever primary is missing -- so dates only present in the secondary source survive too. The question to ask before picking one: does the secondary vendor ever cover a session primary's index doesn't have at all, not just a NaN cell within it? If yes, fillna quietly throws that day away with no error.`,
    answer: `fillna(other) fills NaN cells using aligned values from other, but the output index never grows beyond primary's original index -- any date secondary has that primary lacks entirely just disappears, no warning. combine_first unions both indexes first, then fills primary's gaps from secondary, so dates only present in the secondary source survive too. Use combine_first whenever the secondary vendor might cover sessions off primary's own calendar; fillna is only equivalent when you already know primary's index spans every legitimate day.`,
    python: `import pandas as pd
import numpy as np

# primary has a NaN gap on 08-04 AND is simply missing 08-06 (no row at all)
primary = pd.Series(
    [101.2, np.nan, 103.5],
    index=pd.to_datetime(["2026-08-03", "2026-08-04", "2026-08-05"]),
)
secondary = pd.Series(
    [101.1, 102.0, 103.6, 104.0],
    index=pd.to_datetime(["2026-08-03", "2026-08-04", "2026-08-05", "2026-08-06"]),
)

# fillna: fills the NaN cell, but the output index stays primary's original --
# 2026-08-06 from secondary is dropped, no warning
patched_fillna = primary.fillna(secondary)

# combine_first: unions the indexes FIRST, then fills gaps from secondary --
# 2026-08-06 survives, and 08-04's NaN is patched the same way
patched_combine = primary.combine_first(secondary)

assert len(patched_fillna) == 3      # 08-06 never made it in
assert len(patched_combine) == 4     # 08-06 survived the union`,
    trap: `Assuming fillna(secondary) is "safe" just because it ran without error and filled some NaNs. If secondary has a whole extra trading day primary's index never had -- primary's own vendor missed a session entirely, not merely returned NaN for it -- that day vanishes silently, unlike combine_first which surfaces it by construction.`,
    followUp: `What if you want the opposite priority sometimes -- secondary's value should win over primary's on days you know primary is unreliable? (combine_first always prefers self over other with no exceptions; for selective override by day you need an explicit mask/where, not combine_first's fixed precedence.)`,
  },
  {
    id: "qr-data-20260820-arrow-string-dtype",
    module: "data",
    title: "Arrow-backed strings: string[pyarrow] vs object vs categorical",
    difficulty: "warmup",
    question: `You are loading a table with a free-text trade-note column -- almost every value is unique (broker references, manual override tickets), so it never repeats the way a ticker column does. Profiling shows this object-dtype column dominates memory and string-method runtime. A teammate suggests dtype="string[pyarrow]" rather than converting it to categorical. What does the pyarrow-backed string dtype change under the hood, and why is categorical the wrong tool here specifically?`,
    thinking: `Recall why categorical works so well for tickers: it stores each unique value ONCE plus a small integer code per row, and that only pays off when values repeat heavily. Here almost every note is unique, so the categories dictionary ends up nearly as large as the column itself -- all of categorical's bookkeeping overhead, none of its compression benefit. Object dtype's problem is different: it is an array of pointers to individually heap-allocated Python string objects, each carrying 50-plus bytes of interpreter overhead and scattered across memory with poor cache locality, and every str method loops through them one Python object at a time. A pyarrow-backed string column instead stores all the text in one contiguous columnar buffer with an offsets array marking where each string starts and ends -- the same layout analytic engines use -- so it shrinks memory even when nothing repeats, and vectorized string operations run as compiled Arrow kernels over that buffer instead of a Python-level loop over boxed objects.`,
    answer: `Categorical only helps when values repeat, storing each unique string once plus an integer code per row -- with near-unique free text, the categories dictionary is almost as large as the data, so it buys nothing. pyarrow-backed strings fix a different problem: instead of an array of pointers to separately heap-allocated Python string objects (object dtype), they store all the text in one contiguous columnar buffer with offsets, which is smaller even for unique-heavy columns and lets string methods run as compiled Arrow kernels rather than a Python loop over boxed objects. Use categorical for genuinely repetitive columns, pyarrow strings as the better default for everything else text-like.`,
    python: `import pandas as pd

# high-cardinality, low-repetition text -- a free-text note or unique
# reference, NOT a ticker (tickers repeat heavily over history, so
# categorical wins there -- see the earlier categorical-dtype card;
# this column does not repeat, which is the whole point of this example)
notes = pd.Series(
    ["settled via broker A, ref 88213", "manual override, ticket 4471"] * 500_000
)

obj_mem = notes.astype(object).memory_usage(deep=True)
arrow_mem = notes.astype("string[pyarrow]").memory_usage(deep=True)
cat_mem = notes.astype("category").memory_usage(deep=True)

print(obj_mem, arrow_mem, cat_mem)
# arrow_mem is meaningfully smaller than obj_mem: one contiguous buffer,
# no per-string python object overhead. cat_mem barely helps here since
# almost every value is unique -- the categories dictionary ends up
# nearly the size of the data itself: all cost, no compression benefit

# vectorized string ops run as compiled arrow kernels, not a python loop
# over individual boxed string objects:
flagged = notes.astype("string[pyarrow]").str.contains("override")`,
    trap: `Reflexively converting every object-dtype string column to categorical as a memory fix, without checking cardinality first. On a near-unique column that adds the categories-dictionary overhead on top of the original strings with no compensating win -- check nunique() relative to len() before choosing between categorical and pyarrow-backed strings.`,
    followUp: `Your ticker column DOES repeat heavily (thousands of rows per ticker over a decade). Would you reach for string[pyarrow] there instead of categorical? (No -- categorical's integer-code compression still wins on genuinely repetitive columns; pyarrow strings are the better default specifically for the unique-ish, free-text columns where categorical's dictionary trick doesn't pay off.)`,
  },
  {
    id: "qr-data-20260821-copy-on-write",
    module: "data",
    title: "Copy-on-Write: pandas 2.x changes view vs copy rules",
    difficulty: "core",
    question: `You upgrade a research pipeline to a pandas version with Copy-on-Write enabled by default. A function that used to mutate a slice and have that silently NOT touch the caller's frame still behaves the same way -- but a different old pattern, one that relied on a returned slice sharing memory with its source so a mutation would propagate back, now quietly stops working. What does Copy-on-Write actually change, and what discipline does it reward?`,
    thinking: `Recall the old world: whether df[mask] or df.loc[...] returned a view or a copy was an implementation detail decided by memory layout, which is exactly why SettingWithCopyWarning existed -- pandas could not promise you which one you got, so it warned when it detected a chained mutation on ambiguous ownership. Copy-on-Write resolves the ambiguity by rule rather than by warning: every derived object -- a slice, a filtered subset, a column selection -- starts out SHARING the underlying memory buffer with its parent, but the moment any code writes to either the parent or the derived object, pandas transparently copies the affected block first, so a write can never leak sideways into an object you did not touch. Mechanically this means chained indexing simply cannot silently mutate the original anymore -- it becomes a clean no-op on a copy, which is the correct failure mode, not a silent one -- and code that RELIED on view semantics to propagate a mutation back into a caller's frame breaks, because that reliance was always an accident of memory layout, never a documented contract.`,
    answer: `Copy-on-Write makes every DataFrame derived from another behave as if independent from the moment either object is mutated, by triggering a real copy lazily on the first write rather than deciding view-vs-copy up front from memory layout. Chained indexing no longer risks silently mutating the original -- it deterministically does nothing to the original, matching what .loc-based code already did by best practice. The discipline it rewards: never write code that depends on a returned slice sharing memory with its source; if the caller's frame should change, return the modified frame or mutate the original directly via .loc.`,
    python: `import pandas as pd
pd.set_option("mode.copy_on_write", True)

df = pd.DataFrame({"ticker": ["AAPL", "MSFT"], "close": [190.0, 410.0]})

# a "derived" object shares memory with df until either side is written to
sub = df[df["ticker"] == "AAPL"]

# this write triggers a copy internally -- sub becomes independent, df is
# left completely untouched (no warning needed: the old ambiguity is gone)
sub.loc[:, "close"] = 999.0
print(df.loc[df["ticker"] == "AAPL", "close"].item())   # still 190.0

# the pattern that quietly breaks under CoW: a helper that mutates a slice
# and expects the caller's original frame to see the change
def flag_expensive(frame: pd.DataFrame, cutoff: float) -> None:
    expensive = frame[frame["close"] > cutoff]
    expensive["flag"] = True          # mutates a copy, caller sees nothing

flag_expensive(df, 300.0)
assert "flag" not in df.columns       # the old view-based trick no longer works

# correct pattern: return the modified frame, or mutate via .loc directly
# on the object you actually want changed
df.loc[df["close"] > 300.0, "flag"] = True`,
    trap: `Relying on chained indexing to mutate a caller's frame as a shortcut, verified once on an old pandas version and never revisited. Under Copy-on-Write it degrades from an unreliable warning-emitting bug into a completely silent no-op -- safer for the caller, but code that depended on the old accidental behavior fails with no error message, just data that mysteriously never updated.`,
    followUp: `Does object garbage-collection timing affect whether a later write to df triggers an unnecessary copy? (No -- Copy-on-Write tracks a reference count on the underlying data block, not on Python object lifetime; the block is copied on the first write while any reference to it still exists, so the copy trigger is deterministic and independent of when Python happens to free the derived object.)`,
  },
  {
    id: "qr-data-20260822-low-memory-dtype-guessing",
    module: "data",
    title: "read_csv's chunked dtype guessing (low_memory)",
    difficulty: "warmup",
    question: `You load a 3 GB CSV with pd.read_csv and pandas raises DtypeWarning: Columns (7) have mixed types. You silence it by passing low_memory=False and move on. What was actually happening, and did that fix the problem or hide it?`,
    thinking: `The default low_memory=True parses the file in chunks and infers each column's dtype chunk by chunk, purely to save memory during parsing. If column 7 looks numeric in the early chunks but a later chunk has a stray string in it, pandas already committed to a numeric guess for the earlier chunks and has to reconcile the mismatch -- that reconciliation is exactly the warning, and the column usually still ends up object dtype with genuinely mixed values inside it. low_memory=False reads the whole file before guessing, so pandas makes one consistent inference and the warning goes away -- but that only changes HOW the guess is made, not what data is actually in the file. The messy values are still there, now silently absorbed with no complaint. A warning about data is a data-quality signal, and the fix is to go look at what is actually in that column, not to suppress the mechanism that surfaced it.`,
    answer: `low_memory=True infers dtype chunk by chunk, so a column that looks numeric early and has a stray string later triggers the warning when chunks disagree. low_memory=False reads the whole file first and makes one consistent guess, so the warning disappears -- but the same mixed values are still there, just silently coerced into one dtype (usually object) with no complaint. The real fix is passing explicit dtype= (or loading with dtype=str first to inspect) and finding what the stray values actually are.`,
    python: `import pandas as pd

# small demo: a column that's numeric for a while, then has a stray value
csv_text = "id,volume\\n1,1000\\n2,2000\\n3,N/A\\n4,4000\\n"
from io import StringIO

# default low_memory=True can warn on a real file this size; on a tiny
# demo it will not, but the underlying issue is identical either way
df = pd.read_csv(StringIO(csv_text))
print(df["volume"].dtype)   # object -- "N/A" forced the whole column off numeric

# WRONG instinct: just pass low_memory=False and stop looking
df_quiet = pd.read_csv(StringIO(csv_text), low_memory=False)
print(df_quiet["volume"].dtype)   # still object -- the warning is gone, the bug is not

# RIGHT: find and handle the actual mixed values
bad = pd.to_numeric(df["volume"], errors="coerce").isna() & df["volume"].notna()
print(df.loc[bad])   # inspect "N/A" before deciding to coerce or drop

df["volume"] = pd.to_numeric(df["volume"], errors="coerce")`,
    trap: `Treating low_memory=False as the fix and never looking at column 7 again. The mixed values are now silently coerced into one dtype, and if they were meaningful -- a fat-fingered numeric value formatted as text, a stray unit label -- they corrupt downstream numeric operations with no second warning to catch it.`,
  },
  {
    id: "qr-data-20260823-na-nan-none",
    module: "data",
    title: "pd.NA vs np.nan vs None: three missing-value sentinels",
    difficulty: "warmup",
    question: `A DataFrame column ends up with pd.NA in some rows, np.nan in others (depending on which upstream pipeline touched it), and a stray None slipped in from a raw JSON load. A teammate asks: are these the same missing value under the hood, and does it matter which one shows up in a numeric column?`,
    thinking: `np.nan is a real IEEE-754 float value -- it lives inside a float64 array, propagates through arithmetic (1 + nan is nan), and famously fails self-equality (nan == nan is False), which is exactly why you check isna() instead of ==. pd.NA is pandas' own sentinel built for the newer nullable extension dtypes (Int64, boolean, string) that don't have a native "NaN" the way float64 does -- an integer column can't hold NaN without silently upcasting to float, so Int64 uses pd.NA instead. pd.NA also implements proper three-valued logic: pd.NA == pd.NA returns pd.NA, not True or False, because "is an unknown value equal to another unknown value" genuinely has no answer. None is just a generic Python object with no numeric meaning at all; in an object-dtype column it sits there until something coerces it, and in a numeric-dtype column pandas usually converts it to NaN on the way in. The practical risk: mixing sentinels across a pipeline can leave a column silently object-dtype instead of numeric, which breaks vectorized math with no error, just wrong or NaN results everywhere.`,
    answer: `They're three different objects: np.nan is a float64 NaN that propagates through arithmetic and fails self-equality; pd.NA is pandas' sentinel for nullable extension dtypes (Int64, boolean, string) with three-valued logic where NA == NA is NA, not True; None is a generic Python object that pandas usually coerces to NaN in numeric columns but leaves alone in object columns. Always test with isna()/notna(), never with ==, and check dtype after any operation that could have introduced a stray None or mixed sentinel.`,
    python: `import pandas as pd
import numpy as np

# three sentinels landing in the same conceptual column
s_float = pd.Series([1.0, np.nan, 3.0])             # float64, np.nan
s_nullable = pd.Series([1, pd.NA, 3], dtype="Int64") # nullable Int64, pd.NA
s_object = pd.Series([1, None, 3])                   # plain int column with a hole

print(s_float.dtype, s_nullable.dtype, s_object.dtype)
# float64, Int64, float64 -- None forced an UPCAST to float64 to hold NaN,
# since plain int64 has no missing-value representation at all
# (s_object would stay object dtype if any entry were a non-numeric type)

# self-equality behaves differently -- this is why == for missingness is a bug
print(np.nan == np.nan)   # False
print(pd.NA == pd.NA)     # <NA> -- neither True nor False, three-valued logic

# the only safe check across all three sentinel types
for s in (s_float, s_nullable, s_object):
    print(s.isna().tolist())`,
    trap: `Writing df[df["col"] == np.nan] to filter missing values -- it silently returns zero rows every time, no error, because nan never equals anything including itself. The same instinct with pd.NA is even more insidious: comparisons involving pd.NA propagate NA through boolean masks instead of raising, so a downstream .loc[mask] can silently drop or keep rows in ways that look plausible but aren't what was intended.`,
  },
  {
    id: "qr-data-20260824-frame-equality",
    module: "data",
    title: "Checking two DataFrames for equality: == vs .equals() vs assert_frame_equal",
    difficulty: "warmup",
    question: `You refactor a data-loading pipeline and want to prove the new code produces the exact same price panel as the old one before deleting the old path. A teammate proposes (new_df == old_df).all().all(). Why is that check unreliable here, and what should you use instead?`,
    thinking: `Think about what == actually does cell by cell before trusting the aggregate. Two NaNs never compare equal to each other -- NaN == NaN is False by the IEEE spec -- so any row where both frames legitimately share a missing price makes that whole reduction False even though the frames agree. == also requires identical shape and index to align cleanly; a silently reordered or reindexed frame either misaligns before comparing or raises. And it says nothing about dtype: an int64 column full of 5 next to an Int64 column full of 5 compares equal elementwise while being a real, worth-knowing difference if downstream code branches on dtype. What you actually want is a comparison built for this: DataFrame.equals treats same-position NaNs as equal and checks dtype, or pandas.testing.assert_frame_equal for an assertion with tunable float tolerance.`,
    answer: `(new_df == old_df).all().all() is wrong wherever both frames share a NaN, since NaN never equals NaN, so a perfectly matching row can register as unequal. Use DataFrame.equals(), which treats co-located NaNs as equal and also checks dtype; or, for a test with floating-point tolerance, pandas.testing.assert_frame_equal(a, b, check_dtype=..., rtol=..., atol=...), which gives you a readable diff on failure instead of a single boolean.`,
    python: `import pandas as pd
import numpy as np

old = pd.DataFrame({"close": [185.6, np.nan, 92.1]})
new = pd.DataFrame({"close": [185.6, np.nan, 92.1]})

# WRONG: NaN == NaN is False, so a row both frames agree is missing
# still reads as a mismatch once you .all() the boolean frame
print((new == old).all().all())          # False, even though rows genuinely match

# RIGHT: .equals() treats co-located NaNs as equal AND checks dtype
print(new.equals(old))                   # True

# for a unit test, assert_frame_equal gives a readable diff on failure
# and lets you tolerate float rounding instead of demanding bit-for-bit equality
from pandas.testing import assert_frame_equal
assert_frame_equal(new, old, rtol=1e-8, atol=0.0)`,
    trap: `Trusting a passing (a == b).all().all() as proof two panels are identical purely because the test data set didn't happen to include any missing values -- the moment a future run introduces even one legitimate NaN, the check starts failing on rows that actually match, and the failure looks like a data bug instead of a broken test.`,
    followUp: `assert_frame_equal defaults to checking column order and dtype exactly. What argument would you relax first if the new pipeline is correct but happens to emit columns in a different order or read a column back as float64 instead of Int64?`,
  },
  {
    id: "qr-data-20260825-explode-list-column",
    module: "data",
    title: "Exploding a list-valued column",
    difficulty: "warmup",
    question: `Your feed has one row per (date, ticker) with a "flags" column that's a Python list, like ["late_print", "odd_lot"] -- empty list if nothing was flagged that day. You want one row per (date, ticker, flag) so you can group by flag type and count occurrences. What operation gets you there, and what happens to the rows that had an empty list?`,
    thinking: `Reach for explode(), which is built for exactly this: it takes a list-like column and produces one row per element, replicating every other column's value across the new rows. Before running it, ask what an empty list becomes -- and the answer is not "zero rows." explode() treats an empty list the same way it treats a scalar NaN: it produces exactly one output row with NaN in that column, because dropping the observation entirely would erase the fact that this (date, ticker) pair was checked and found clean, a real and useful state to keep. That matters for what comes right after: a plain groupby("flags") on the exploded frame drops NaN groups by default, so those "checked, no flags" rows quietly vanish from any count unless you ask groupby to keep them. Also check upstream whether "flags" arrived as a real list or as a delimited string like "late_print,odd_lot" that needs a split first.`,
    answer: `Use explode() on the list column -- it fans each row out to one row per list element, copying the other columns along. A row with an empty list does not disappear; explode() turns it into exactly one row with NaN in the flags column, preserving "this pair was checked, nothing was flagged" as its own state. If you then groupby("flags") to count occurrences, remember groupby drops NaN groups by default, so pass dropna=False if you want "no flag" counted as a category too.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "date":   ["2026-08-24", "2026-08-24", "2026-08-25"],
    "ticker": ["AAPL", "MSFT", "AAPL"],
    "flags":  [["late_print", "odd_lot"], [], ["odd_lot"]],
})

# one row per (date, ticker, flag); empty list becomes one NaN row, not zero rows
long = df.explode("flags")
print(len(long))   # 4: 2 + 1 (NaN for MSFT's empty list) + 1

# plain groupby drops the NaN "no flags" rows by default -- silently
# undercounts how many pairs were checked and came back clean
counts_wrong = long.groupby("flags").size()

# dropna=False keeps NaN as its own category
counts_right = long.groupby("flags", dropna=False).size()

# if flags arrived as "late_print,odd_lot" strings instead of real lists,
# split first -- explode only works on actual list-like cells
raw = pd.Series(["late_print,odd_lot", "", "odd_lot"])
as_lists = raw.str.split(",").apply(lambda parts: [p for p in parts if p])`,
    trap: `Assuming rows with an empty list vanish after explode(), then being surprised that groupby("flags").size() undercounts "no flags" pairs. They don't vanish -- they become one NaN row -- but a default groupby silently drops NaN groups, so the undercount happens one step later than where you'd naturally look for it.`,
  },
  {
    id: "qr-data-20260826-sparse-dtype-factor-exposures",
    module: "data",
    title: "Sparse dtypes for mostly-zero factor exposure matrices",
    difficulty: "core",
    question: `You've built a factor-exposure matrix for 3000 stocks against 200 industry/country dummy factors -- each stock loads on exactly one industry and one country, so the matrix is more than 99% zeros. Loading it as a normal float64 DataFrame eats tens of gigabytes and makes every downstream regression slow. What do you do differently, and what's the catch?`,
    thinking: `Recognize that the dense representation stores the same overwhelmingly-zero information over and over: each row of a one-hot industry/country dummy has one 1.0 and hundreds of true zeros, so the real entropy per row is a handful of bits, not 200 floats. pandas' sparse dtype family (SparseArray/SparseDtype), or dropping to scipy.sparse for the regression step, stores only the non-zero positions and values, so memory scales with the number of ACTUAL exposures rather than the theoretical dense shape -- often two to three orders of magnitude smaller here. The catch: sparsity is fragile. Any dense elementwise operation that turns zeros into non-zeros (adding a small constant, most rolling operations) silently densifies the array back to full size, and several pandas/sklearn code paths convert to dense internally without warning -- so you have to verify sparsity survives the actual pipeline end to end, not just the initial load.`,
    answer: `Use a sparse representation -- pandas SparseArray/SparseDtype for storage or scipy.sparse for the regression step -- because a one-hot industry/country dummy matrix is over 99% structural zeros, so memory scales with actual non-zero exposures instead of the full dense shape, often 100x+ smaller. The catch: sparsity is fragile -- any dense elementwise op that turns zeros into non-zeros (adding a constant, most rolling operations) silently densifies the array back to full size, and several pandas/sklearn code paths convert to dense internally without warning, so you have to verify sparsity survives the actual pipeline, not just the initial load.`,
    python: `import numpy as np
import pandas as pd

n_stocks, n_factors = 3000, 200
rng = np.random.default_rng(0)
industry = rng.integers(0, n_factors, n_stocks)

# dense one-hot: n_stocks x n_factors floats, >99% zero
dense = pd.get_dummies(pd.Series(industry), dtype=float)
print("dense memory (MB):", dense.memory_usage(deep=True).sum() / 1e6)

# sparse: same values, only non-zero positions stored
sparse = dense.astype(pd.SparseDtype("float64", fill_value=0.0))
print("sparse memory (MB):", sparse.memory_usage(deep=True).sum() / 1e6)

# danger: an elementwise op that touches every zero destroys sparsity
densified_again = sparse + 1e-9
print("still sparse after +1e-9:",
      isinstance(densified_again.dtypes.iloc[0], pd.SparseDtype))`,
    trap: `Assuming sparsity holds through the whole pipeline once you've converted at load time. A later .fillna(), a broadcasted addition, or passing the frame into a library that doesn't know about SparseDtype densifies it back to full size -- often exactly at the regression step where memory was the whole point of going sparse.`,
    followUp: `Your factor-exposure matrix is sparse, but the covariance matrix you compute from it (via loadings @ factor_cov @ loadings.T) is fully dense even though each individual loadings row is sparse. Why, and does that undermine the memory win?`,
  },
  {
    id: "qr-data-20260827-to-numeric-coerce",
    module: "data",
    title: "to_numeric(errors='coerce') vs astype for a dirty numeric column",
    difficulty: "warmup",
    question: `A vendor's "shares_outstanding" column arrives as strings, and a few rows contain garbage like "N/A" or comma-formatted numbers like "1,234,000". You need it as float64. Why does df["shares_outstanding"].astype(float) blow up, and what's the safer way to coerce it?`,
    thinking: `astype(float) demands every value parse cleanly as a float right now -- one "N/A" or one comma-formatted string and the whole column conversion raises, which is a fine failure mode if you want to catch dirty data but useless if you actually need the column converted. pd.to_numeric(..., errors="coerce") instead tries to parse each value and turns anything it can't parse into NaN rather than raising, so the column always comes back as float64 and you can inspect exactly which rows failed by checking where the result is NaN and the original wasn't already missing. The comma-formatted numbers need one extra step first, since to_numeric doesn't strip thousands separators on its own -- a plain string replace before parsing. The real discipline is never silently accepting the NaNs to_numeric produces without counting them, since a coercion failure on 40% of rows is a pipeline bug, not a data quirk.`,
    answer: `astype(float) requires every entry to parse cleanly and raises on the first one that doesn't, which is unusable on messy vendor data. Use pd.to_numeric(col, errors="coerce"), which converts what it can and turns unparseable entries into NaN instead of raising; strip thousands-separator commas first since to_numeric won't handle that itself. Always count the newly introduced NaNs against the original non-null count -- a large coercion failure rate means a parsing bug, not dirty-but-ignorable data.`,
    python: `import pandas as pd

raw = pd.Series(["1,234,000", "890000", "N/A", "2,000,000", None])

# astype(float) raises immediately on "1,234,000" (comma) and "N/A"
# raw.astype(float)  # ValueError

# strip thousands separators first -- to_numeric doesn't handle commas
cleaned = raw.str.replace(",", "", regex=False)

# errors="coerce": parse what you can, NaN what you can't, never raise
parsed = pd.to_numeric(cleaned, errors="coerce")

# count how many NEW NaNs coercion introduced vs how many were already missing
already_missing = raw.isna().sum()
newly_failed = parsed.isna().sum() - already_missing
print("coercion failures beyond pre-existing NaNs:", newly_failed)  # 1 ("N/A")`,
    trap: `Treating errors="coerce" as a silent cleanup step and moving on without checking how many values it NaN'd out. A schema change upstream -- a new "N/A" sentinel, a currency symbol added to the string -- passes through coerce silently converting every row to NaN, and the pipeline keeps running on an empty column with no error raised anywhere.`,
    followUp: `The same column later starts arriving with a trailing "M" suffix for millions, like "1.2M", from a vendor format change. Does to_numeric(errors="coerce") catch this case, and what would your monitoring need to flag before it silently NaNs out the whole column?`,
  },
  {
    id: "qr-data-20260828-merge-indicator",
    module: "data",
    title: "merge()'s indicator=True: auditing join coverage instead of eyeballing NaNs",
    difficulty: "warmup",
    question: `You're left-merging your daily price panel with a fundamentals table on (ticker, date), and you want to verify that every price row actually found a fundamentals match before trusting the merged frame. What single argument turns that check into something you can groupby, instead of eyeballing NaNs after the fact?`,
    thinking: `Counting NaNs in the merged fundamentals columns after the fact is ambiguous -- a genuinely missing fundamental value (the company just didn't report one) looks identical to a join that silently failed to match at all, for example because one side's date column is a string and the other is a real datetime, so nothing matches and every row is NaN for a completely different reason. pandas' merge(indicator=True) appends a categorical column, conventionally named "_merge", tagging each output row as left_only, right_only, or both, which turns "did the join work" from a guess into a groupby you can run and alert on immediately. It's cheap enough to leave on by default during development and strip before shipping the pipeline.`,
    answer: `Pass indicator=True to merge(). pandas appends a categorical "_merge" column with values left_only, right_only, and both, so groupby("_merge").size() tells you exactly how many rows matched -- catching, for instance, a dtype mismatch that silently zeroes out the whole join, which just counting NaNs in the result can't distinguish from data that's legitimately missing.`,
    python: `import pandas as pd

prices = pd.DataFrame({
    "ticker": ["AAPL", "AAPL", "MSFT"],
    "date": pd.to_datetime(["2026-01-02", "2026-01-03", "2026-01-02"]),
    "close": [190.1, 191.3, 402.5],
})
fundamentals = pd.DataFrame({
    "ticker": ["AAPL", "MSFT"],
    "date": pd.to_datetime(["2026-01-02", "2026-01-05"]),  # MSFT date won't match
    "pe_ratio": [31.2, 34.8],
})

merged = prices.merge(fundamentals, on=["ticker", "date"], how="left", indicator=True)

# groupby the audit column instead of guessing from NaN counts
coverage = merged["_merge"].value_counts()
print(coverage)
# both        1   -> AAPL 2026-01-02 matched
# left_only   2   -> AAPL 2026-01-03 and MSFT 2026-01-02 found no fundamentals row

unmatched = merged.loc[merged["_merge"] == "left_only", ["ticker", "date"]]
print(unmatched)  # exactly which price rows to investigate`,
    trap: `Relying on isna().sum() on the fundamentals columns alone. If a dtype mismatch causes the ENTIRE join to match nothing, every row is left_only and every fundamentals column is NaN -- which looks superficially like "lots of missing fundamentals data" rather than "the join is completely broken," and the fix (cast one side's date column) never gets made because the symptom was misdiagnosed.`,
    followUp: `You need to chain three merges in sequence (prices with fundamentals, then with sector data, then with index membership), and each merge() call with indicator=True wants to reuse the column name "_merge", which collides on the second call. How do you preserve per-merge audit info through the whole chain?`,
  },
  {
    id: "qr-data-20260829-duplicated-keep",
    module: "data",
    title: "duplicated(keep=...): choosing which duplicate row survives",
    difficulty: "warmup",
    question: `Your vendor's daily price file occasionally has two rows for the same (ticker, date) -- a preliminary print and a corrected print a few minutes later, both timestamped in a load_time column. You want to drop the duplicates and keep only the corrected version. What's the one-line fix, and what's the trap if you get the keep argument backwards?`,
    thinking: `pandas.drop_duplicates() defaults to keep="first", which silently keeps whichever row happened to sort first in the file -- not necessarily the economically correct one. The actual intent here is "keep the row with the latest load_time," which means the DataFrame first has to be sorted by load_time (ascending) so that the corrected row lands last for each (ticker, date) group, and then keep="last" picks it. Getting keep="first" instead of keep="last" here doesn't error -- it just silently keeps every preliminary, pre-correction price, which is exactly the kind of bug that only surfaces months later when someone diffs the pipeline's output against the vendor's own corrected history.`,
    answer: `Sort by load_time ascending, then call drop_duplicates(subset=["ticker","date"], keep="last") so the most recently loaded row for each key survives. keep="first" would silently keep the preliminary print instead of the correction -- no error, just a wrong number sitting in the pipeline until someone notices it disagrees with the vendor's own corrected history.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "ticker": ["AAPL", "AAPL", "MSFT"],
    "date": pd.to_datetime(["2026-08-28", "2026-08-28", "2026-08-28"]),
    "close": [190.10, 190.35, 402.50],   # AAPL row 2 is the corrected print
    "load_time": pd.to_datetime([
        "2026-08-28 16:05:00", "2026-08-28 16:22:00", "2026-08-28 16:05:00",
    ]),
})

# sort so the LATEST load for each key ends up last, then keep it
clean = (
    df.sort_values("load_time")
      .drop_duplicates(subset=["ticker", "date"], keep="last")
      .reset_index(drop=True)
)
print(clean[["ticker", "date", "close"]])
# AAPL close is 190.35 -- the correction, not the preliminary 190.10`,
    trap: `Calling drop_duplicates(keep="first") without sorting by load_time first -- since the vendor file's own row order isn't guaranteed to match arrival order, "first" can just as easily mean the preliminary print as the correction, and nothing about the code signals which one you actually got.`,
    followUp: `The vendor sometimes sends three versions of the same row (preliminary, one correction, then a final correction). How would you check, before dropping anything, whether your assumption "later load_time is always more correct" actually holds for this feed?`,
  },
  {
    id: "qr-data-20260830-na-nan-none",
    module: "data",
    title: "pd.NA vs np.nan vs None: three missing-value markers",
    difficulty: "core",
    question: `You're cleaning a mixed-type DataFrame -- a float column, an integer column stored as nullable Int64, and an object column of strings -- and you notice missing values print differently in each: NaN, <NA>, and None. A teammate asks whether these are the same thing and whether df.isna() catches all three. What do you tell them?`,
    thinking: `pandas actually has three missing-value sentinels, and they are not interchangeable under the hood, even though isna() treats them uniformly for you. np.nan is a genuine IEEE-754 float value -- it only really "fits" inside float64 columns, and it has the famous property that nan != nan, so equality checks silently fail where you'd expect them to succeed. None is a plain Python object, sitting in object-dtype columns as an actual sentinel; comparisons work more intuitively (None == None is True) but it can't live in a numeric array without pandas either upcasting the column to object or converting None to NaN. pd.NA is pandas' newer, dtype-agnostic missing marker used by the nullable extension types (Int64, boolean, string) -- it propagates through comparisons as proper three-valued-logic NA rather than silently being False or True, closer to SQL NULL. The practical answer: isna() correctly flags all three, but which one you get depends on the column's dtype, and mixing an operation that assumes float NaN semantics against an Int64 column full of pd.NA can behave unexpectedly.`,
    answer: `They're three distinct missing markers, not synonyms: np.nan is a float64 IEEE value living in float columns, None is a Python object living in object-dtype columns, and pd.NA is pandas' dtype-agnostic marker used by the newer nullable extension types (Int64, boolean, string) with proper three-valued-logic propagation. isna() detects all three uniformly, but which one actually appears in a column depends entirely on that column's dtype, and code that assumes float NaN behavior (like nan != nan) can break silently against a column carrying pd.NA instead.`,
    python: `import pandas as pd
import numpy as np

df = pd.DataFrame({
    "price": [185.6, np.nan, 190.1],        # float64 column -> np.nan
    "shares": pd.array([100, None, 300], dtype="Int64"),  # nullable int -> pd.NA
    "ticker": ["AAPL", None, "MSFT"],       # object column -> None (not upcast)
})

print(df.dtypes.tolist())
print([type(df["price"][1]), type(df["shares"][1]), type(df["ticker"][1])])
# float, pandas NAType, NoneType -- three different sentinel TYPES,
# one for each dtype

# isna() unifies them for detection purposes
print(df.isna().sum())

# but equality semantics differ: float NaN is famously not equal to itself
print(np.nan == np.nan)          # False
print(df["shares"][1] is pd.NA)  # True -- pd.NA is a singleton, safe with "is"

# mixing dtypes with fillna: filling an Int64 column with np.nan
# silently upcasts it to object dtype instead of staying nullable-int
mixed = df["shares"].fillna(np.nan)
print(mixed.dtype)   # object -- not the Int64 you probably wanted`,
    trap: `Using fillna(np.nan) or comparing == np.nan on a nullable Int64 or string column "to be safe." It silently upcasts the column to object dtype rather than raising, so downstream numeric operations degrade in performance and correctness without any warning.`,
    followUp: `Your pipeline reads a CSV with pandas' default settings into a plain int64 column, then a later day's file has a missing value in that same column. What happens to the column's dtype, and would using dtype="Int64" at read time have prevented it? (It upcasts the whole column to float64, exactly like the classic int-with-NaN card -- Int64 at read time keeps it a true nullable integer instead.)`,
  },
  {
    id: "qr-data-20260831-pipe-method-chaining",
    module: "data",
    title: "Method chaining with .pipe() for readable multi-step feature pipelines",
    difficulty: "warmup",
    question: `Your feature pipeline does five sequential steps: filter to a liquid universe, clean outliers, compute a rolling feature, cross-sectionally rank it, then merge in a sector tag. How would you structure that in pandas so a reviewer can read it top to bottom instead of hunting through six reassigned variable names?`,
    thinking: `Wrap each step in a small named function that takes a DataFrame and returns one, then chain them with .pipe() instead of the usual df2 = step_two(df1); df3 = step_three(df2) pattern. The reassignment style is error-prone in a real diff -- insert a new step in the middle and it is easy to forget to bump every reference after it, silently running steps on the wrong intermediate frame. A .pipe() chain reads like a table of contents: each line names the transformation, each function is independently testable and swappable, and reordering steps means moving one line, not renumbering variables. This is purely a readability and maintainability tool -- pandas still executes each step eagerly in order, there's no lazy evaluation or fusion happening.`,
    answer: `Wrap each step in a small named function taking a DataFrame and returning one, then chain them with .pipe(). It reads top-to-bottom like a table of contents, each step is independently testable and swappable, and you avoid the classic bug of forgetting to update a later variable reference after inserting a new step in the middle. It's a readability tool, not a performance one -- pandas still executes each step eagerly.`,
    python: `import pandas as pd

def filter_universe(df: pd.DataFrame) -> pd.DataFrame:
    return df[df["adv_usd"] > 5_000_000]          # liquid names only

def clean_outliers(df: pd.DataFrame) -> pd.DataFrame:
    lo, hi = df["ret"].quantile([0.01, 0.99])
    return df.assign(ret=df["ret"].clip(lo, hi))   # winsorize, don't drop

def add_momentum(df: pd.DataFrame) -> pd.DataFrame:
    df = df.sort_values(["ticker", "date"])
    mom = df.groupby("ticker")["ret"].transform(lambda s: s.rolling(21).sum())
    return df.assign(mom_21d=mom)

def rank_cross_section(df: pd.DataFrame) -> pd.DataFrame:
    return df.assign(mom_rank=df.groupby("date")["mom_21d"].rank(pct=True))

def merge_sector(df: pd.DataFrame, sectors: pd.DataFrame) -> pd.DataFrame:
    return df.merge(sectors, on="ticker", how="left")

raw = pd.DataFrame({
    "date": pd.to_datetime(["2024-01-02"] * 3),
    "ticker": ["AAPL", "MSFT", "TSLA"],
    "adv_usd": [8e6, 9e6, 6e6],
    "ret": [0.01, -0.02, 0.03],
})
sectors = pd.DataFrame({"ticker": ["AAPL", "MSFT", "TSLA"], "sector": ["Tech", "Tech", "Auto"]})

# each step reads left-to-right, top-to-bottom -- a reviewer follows the
# whole pipeline without hunting for reassigned variable names
features = (
    raw
    .pipe(filter_universe)
    .pipe(clean_outliers)
    .pipe(add_momentum)
    .pipe(rank_cross_section)
    .pipe(merge_sector, sectors)
)
print(features)`,
    trap: `Reassigning intermediate variables (df1, df2, df3...) instead of chaining. Insert a new step in the middle and it's easy to forget to bump a later reference to point at the new intermediate frame -- a silent wrong-step-order bug that a .pipe() chain eliminates structurally, since there's only ever one chain to reorder.`,
  },
  {
    id: "qr-data-20260901-query-eval-filters",
    module: "data",
    title: "df.query() and df.eval() for readable, faster filters on a wide panel",
    difficulty: "warmup",
    question: `Your screening code has grown into df[(df["adv_usd"] > 5_000_000) & (df["sector"] == "Tech") & (df["mom_21d"] > 0) & (df["pe"] < 30)] -- four conditions deep and hard to review in a diff. How would you clean this up, and does it change performance on a large panel?`,
    thinking: `Chained boolean masks with & require every comparison wrapped in parentheses because of Python operator precedence, and the result is read left to right as a wall of brackets rather than as a sentence. .query() takes a string expression instead -- comparisons read like plain English (and/or instead of &/|, no parenthesizing every clause), and pandas parses it once rather than building up several intermediate boolean Series in memory. On big frames it can also route through numexpr under the hood, evaluating the whole expression in chunks with less temporary-array overhead than sequential Python-level comparisons. The catch: it is a convenience and (sometimes) a performance tool, not a correctness fix -- a typo inside the query string still fails silently different ways (an unknown column raises, but a swapped operator just filters wrong), so it deserves the same test coverage as the boolean-mask version it replaces. On small frames the string-parsing overhead can make it slower, not faster, so it is chosen for readability first.`,
    answer: `Rewrite the chain as one .query() string: df.query("adv_usd > 5_000_000 and sector == 'Tech' and mom_21d > 0 and pe < 30"). It reads like a sentence, needs no per-clause parentheses, and lets you reference outer variables with an @ prefix instead of interpolating them into the mask. On large frames it can also be faster since pandas can route it through numexpr and avoid building several intermediate boolean arrays -- but that is a bonus, not the main reason to use it; on small frames the string-parsing overhead can make it slightly slower.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "ticker": ["AAPL", "MSFT", "XOM", "TSLA"],
    "adv_usd": [8e6, 9e6, 3e6, 6e6],
    "sector": ["Tech", "Tech", "Energy", "Auto"],
    "mom_21d": [0.02, -0.01, 0.03, 0.05],
    "pe": [28, 32, 12, 45],
})

# the old way: every comparison needs its own parentheses because
# Python's & binds tighter than == and <, unlike "and" in a query string
min_adv = 5_000_000
mask_style = df[
    (df["adv_usd"] > min_adv)
    & (df["sector"] == "Tech")
    & (df["mom_21d"] > 0)
    & (df["pe"] < 30)
]

# @min_adv reaches into the enclosing scope; column names are bare words,
# and/or read naturally, no per-clause parens
query_style = df.query("adv_usd > @min_adv and sector == 'Tech' and mom_21d > 0 and pe < 30")

print(mask_style.equals(query_style))   # True -- same result, easier diff

# eval() is the arithmetic sibling: build a new column from an expression
# string instead of a chain of Series arithmetic, same numexpr routing
df["score"] = df.eval("mom_21d / (pe / 100)")
print(df[["ticker", "score"]])`,
    trap: `Treating .query() as a correctness upgrade rather than a readability one. A column that does not exist raises immediately, but a mistyped operator (say, = instead of ==, or an unquoted string compared to a string column) still fails in its own confusing way rather than being caught structurally -- the expression still needs the same review and tests as the boolean-mask version.`,
  },
  {
    id: "qr-data-20260902-chunked-csv-aggregation",
    module: "data",
    title: "Chunked CSV reads for a file that doesn't fit in memory",
    difficulty: "warmup",
    question: `You're handed a 40GB CSV of tick-level trades that won't fit in memory, and you just need total daily volume per ticker. How do you compute that without loading the whole file at once?`,
    thinking: `Reach for pd.read_csv's chunksize parameter, which turns the file into an iterator of DataFrames instead of one giant load -- each chunk gets aggregated immediately and only the (much smaller) partial totals stay resident, not the raw ticks. The aggregation itself needs to be associative: a groupby-sum works because summing a stream of partial sums equals summing the whole thing at once, so nothing is lost by chunking. Pin down dtypes explicitly (category for ticker, a fixed-width int for volume) before reading, since pandas' default dtype inference can otherwise double memory per chunk by guessing object dtype for numeric columns. If the final aggregated result itself won't fit in memory either, the same streaming idea has to extend one level further, writing partial aggregates to disk instead of an in-memory Series.`,
    answer: `Use pd.read_csv(..., chunksize=N) to stream the file as an iterator of DataFrames, group-and-sum volume by (date, ticker) within each chunk, and accumulate the partial sums into one running Series with .add(fill_value=0) since sum-of-sums equals the total. Specify dtypes up front (category for ticker, int64 for volume) so each chunk's memory footprint is small and predictable, and only usecols the columns actually needed.`,
    python: `import pandas as pd

# fixed dtypes per column keep peak memory per chunk small and predictable --
# without this pandas guesses object dtype for numeric columns, which is much larger
dtypes = {"ticker": "category", "volume": "int64"}

daily_volume = pd.Series(dtype="int64")  # running accumulator, index is (date, ticker)

for chunk in pd.read_csv(
    "ticks.csv", usecols=["date", "ticker", "volume"], dtype=dtypes, chunksize=2_000_000
):
    chunk_totals = chunk.groupby(["date", "ticker"], observed=True)["volume"].sum()
    # add() aligns on the MultiIndex and sums overlapping keys across chunks,
    # filling in zero for keys seen in only one of the two Series
    daily_volume = daily_volume.add(chunk_totals, fill_value=0)

print(daily_volume.head())`,
    trap: `Reading the whole file with pd.read_csv() and calling .groupby() once, because it barely fits in memory today -- it leaves no margin as the file grows, and it's easy to forget the dtype specification once switching to chunksize, which quietly reintroduces the same memory blowup one chunk at a time instead of all at once.`,
  },
  {
    id: "qr-data-20260903-factorize-vs-categorical",
    module: "data",
    title: "factorize() vs Categorical dtype for encoding a high-cardinality ID column",
    difficulty: "warmup",
    question: `You have a trades DataFrame with millions of rows and a cusip column with about 8,000 distinct values. You want a compact integer encoding for a model input, and you're deciding between pd.factorize(df["cusip"]) and just casting the column to a pandas Categorical dtype. What's actually different between them, and which do you reach for?`,
    thinking: `Think about what each one actually returns and where the mapping lives afterward. factorize() is a plain function: it returns a numpy int array of codes plus a separate array of the unique values in order of first appearance -- a one-off conversion, not a live column, and nothing about the mapping sticks around. Casting to Categorical instead attaches the codes and the categories (levels) to the Series itself, memory-shared and consistent every time the column is touched, and groupby/merge recognize and optimize for it. The real distinction is state and reuse: factorize is fine for a single vectorized computation whose mapping is never needed again, but a Categorical column is what should actually live inside the DataFrame when that column gets filtered, grouped, or merged repeatedly, since its codes stay attached and consistent across operations instead of being silently recomputed each time.`,
    answer: `pd.factorize() is a one-shot function returning an integer codes array plus a uniques array -- useful for a quick vectorized encoding you won't need again. Casting to a Categorical dtype instead makes the encoding a persistent property of the Series, with codes and categories stored together and groupby/merge optimized for it. Reach for factorize for a throwaway array; reach for Categorical for any ID column that stays in the DataFrame and gets grouped, filtered, or merged repeatedly.`,
    python: `import pandas as pd

df = pd.DataFrame({"cusip": ["037833100", "594918104", "037833100", "88160R101"]})

# factorize: one-off numpy arrays, the mapping isn't attached to df at all
codes, uniques = pd.factorize(df["cusip"])
print(codes)      # e.g. [0, 1, 0, 2]
print(uniques)    # Index(['037833100', '594918104', '88160R101'])

# Categorical: the encoding becomes a persistent property of the column itself
df["cusip"] = df["cusip"].astype("category")
print(df["cusip"].cat.codes.to_numpy())   # same integer codes, but reusable
print(df["cusip"].cat.categories)          # the levels, stored once on the Series

# groupby recognizes the categorical dtype and skips re-hashing the labels
# on repeated groupings, unlike re-factorizing a plain object column each time
print(df.groupby("cusip", observed=True).size())`,
    trap: `Re-running pd.factorize() inside a loop or on every chunk of a chunked read, expecting the codes to line up across calls. They don't: factorize assigns codes by first-appearance order within whatever slice it's given, so the same cusip can get a different integer code in chunk 2 than it got in chunk 1.`,
    followUp: `How would you keep codes consistent for a value first seen in a later chunk, if a stable global encoding is required? (Fix the categories ahead of time from a known universe -- df["cusip"].astype(pd.CategoricalDtype(categories=known_cusips)) -- so every chunk maps against the same fixed set of levels instead of discovering and reordering them independently.)`,
  },
  {
    id: "qr-data-20260904-nullable-int-dtype",
    module: "data",
    title: "Nullable Int64 dtype vs float64 for an integer column with missing values",
    difficulty: "core",
    question: `You've got a column of share counts (integers) coming from a vendor feed, but some rows are missing because the vendor didn't report that day. Loading it naively into pandas silently turns the column into float64. Why does that happen, what breaks because of it, and how do you keep the column as an integer type?`,
    thinking: `NumPy's int64 array has no bit pattern reserved for missing, so the moment pandas has to hold even one NaN in an otherwise-integer column, it silently upcasts the whole column to float64 -- NaN is a float concept. For share counts that's more than cosmetic: a genuinely large integer count can lose precision once it's forced through float64's 53-bit mantissa, and downstream code that does df["shares"] == 1000000 can quietly fail if the float representation isn't exact. The fix isn't to fill the NaNs -- that changes the data -- it's pandas' nullable Int64 extension dtype, which reserves a separate boolean mask for missingness (pd.NA) instead of encoding it inside the numeric value at all. You pay a modest performance cost since it isn't a raw numpy array anymore, but you keep exact integer semantics with missing data represented honestly.`,
    answer: `float64 upcasting happens because plain numpy int arrays can't represent NaN -- there's no bit pattern for it, so pandas silently widens the whole column to float to hold even one missing value, which risks precision loss on large integers. Use pd.Int64Dtype() (or .astype("Int64")) instead: it's a nullable extension type that stores missingness in a separate mask, keeping exact integer values throughout.`,
    python: `import pandas as pd
import numpy as np

raw = pd.DataFrame({
    "ticker": ["AAPL", "MSFT", "GOOG"],
    "shares_out": [16_500_000_000, np.nan, 12_100_000_000],  # MSFT unreported today
})
print(raw["shares_out"].dtype)          # float64 -- silently upcast to hold the NaN
print(raw["shares_out"].iloc[0])        # 16500000000.0, now float, not int

# nullable Int64 (capital I) keeps missingness in a separate mask,
# not encoded inside the numeric value -- exact integers survive
clean = raw.assign(shares_out=raw["shares_out"].astype("Int64"))
print(clean["shares_out"].dtype)        # Int64
print(clean["shares_out"])              # MSFT prints <NA>, others stay true ints
print(clean["shares_out"].iloc[0] == 16_500_000_000)  # True, exact int comparison`,
    trap: `Calling .fillna(0) or .fillna(-1) on the float column to "fix" the dtype problem before comparing counts -- that silently turns missing data into a real, wrong value (zero shares outstanding) instead of representing it honestly, and any downstream aggregate or ratio computed off it is now wrong in a way that won't raise an error.`,
    followUp: `What happens if you astype("Int64") a column that's already gone through float64 and lost precision on a genuinely huge count? (Nothing recovers it -- the precision loss already happened in the float64 round-trip, so Int64 only prevents the problem going forward; you'd need to reload from the original integer source to fix rows already corrupted.)`,
  },
  {
    id: "qr-data-20260905-multiindex-panel-skeleton",
    module: "data",
    title: "MultiIndex.from_product to build a complete date x ticker panel skeleton",
    difficulty: "core",
    question: `You have a raw trades table that's sparse -- not every ticker has a row on every date, since some names didn't trade or weren't listed yet. Before you can compute rolling features you need a fully-populated (date, ticker) panel where every combination exists, with NaN standing in for genuinely missing data. How do you build that skeleton and merge the raw data onto it?`,
    thinking: `The core idea is separating "the shape the panel should have" from "the data you actually observed." If you build features straight off the sparse table, a rolling window silently operates over whatever rows happen to exist for a ticker, which is not the same window in calendar time as it is for a ticker with denser coverage -- two names' rolling-20 windows would span different amounts of real time. The fix is to construct the full Cartesian product of every date and every ticker you care about with pd.MultiIndex.from_product, then reindex the sparse data onto that index so a true gap becomes an explicit NaN row rather than a skipped one. This makes downstream groupby("ticker").rolling(20) operate over calendar-consistent windows for every name, at the cost of the panel now being genuinely bigger and needing real NaN-handling policy (ffill vs leave-as-missing) instead of silently getting it via omission.`,
    answer: `Build the target shape explicitly with pd.MultiIndex.from_product([dates, tickers]), then .reindex() the sparse data onto it so every (date, ticker) pair exists as a row, with true gaps becoming explicit NaN instead of missing rows. This keeps rolling windows calendar-consistent across tickers with different coverage, at the cost of needing an explicit NaN policy afterward instead of an implicit one.`,
    python: `import pandas as pd
import numpy as np

trades = pd.DataFrame({
    "date": pd.to_datetime(["2026-01-02", "2026-01-02", "2026-01-05"]),
    "ticker": ["AAPL", "MSFT", "AAPL"],   # MSFT has no row on 01-05 -- delisted? no trade? unclear
    "close": [190.1, 410.2, 191.4],
})

all_dates = pd.date_range("2026-01-02", "2026-01-05", freq="B")
all_tickers = ["AAPL", "MSFT"]
full_index = pd.MultiIndex.from_product([all_dates, all_tickers], names=["date", "ticker"])

# reindex, not merge -- this makes the target shape the source of truth,
# and any (date, ticker) pair with no observed row becomes an explicit NaN
panel = (
    trades.set_index(["date", "ticker"])
    .reindex(full_index)
    .reset_index()
)
print(panel)
# MSFT's 01-05 row now exists with close=NaN instead of being silently absent,
# so a rolling window over MSFT sees the true gap rather than a compressed one`,
    trap: `Using pd.merge(full_skeleton, trades, how="left") instead of reindex -- it works too, but it's easy to get the join keys' dtypes subtly mismatched (e.g. the skeleton's dates are datetime64[ns] but trades' dates got parsed as object) and merge silently produces zero matches instead of raising, which looks identical to a correctly-empty panel until you notice every row is NaN.`,
    followUp: `How would you decide whether MSFT's NaN on 01-05 means "no trade" (fine to ffill) versus "not yet listed" (should stay NaN forever)? (Cross-reference against a separate listing/delisting date table -- the panel skeleton itself can't distinguish the two, since both look identical as a missing row.)`,
  },
  {
    id: "qr-data-20260906-explode-multivalue-column",
    module: "data",
    title: "explode() for a column holding multiple delimited values per row",
    difficulty: "warmup",
    question: `A vendor's reference table has one row per ticker with a "sectors" column like "Tech;Semiconductors" for dual-classified names, and you need one row per (ticker, sector) to join cleanly onto a sector-level exposure table. What's the idiomatic pandas way to do this, and what should you check afterward?`,
    thinking: `explode() turns a column of list-likes into one row per element, repeating every other column's value across the new rows -- but it needs an actual Python list in each cell, not a delimited string, so split on the delimiter first (str.split) and THEN explode. Think about the edge cases it handles for free versus the ones it doesn't. A single-value cell like "Financials" splits into a one-element list, which explodes into exactly one row, no special-casing needed. A missing sectors value (NaN) survives explode as one row still holding NaN rather than being dropped, so any downstream inner join on sector naturally excludes it rather than the explode step silently deleting the ticker. What explode does NOT protect you from is junk inside the list itself -- a trailing delimiter like "Tech;" splits into ["Tech", ""], and that empty string explodes into its own row just as validly as a real sector would.`,
    answer: `Split the delimited string into a list column with str.split(";"), then call explode("sectors") to get one row per (ticker, sector), with every other column repeated across the new rows. A missing sectors value survives explode as a single NaN row rather than being dropped. Afterward, check the row count against the delimiter count and strip any empty strings left by a trailing delimiter, which would otherwise explode into junk rows.`,
    python: `import pandas as pd

ref = pd.DataFrame({
    "ticker": ["NVDA", "JPM", "XOM"],
    "sectors": ["Tech;Semiconductors", "Financials", None],   # NVDA dual-tagged, XOM missing
})

# split on the delimiter into an actual list per cell -- explode needs
# list-likes, not a raw delimited string
ref["sectors"] = ref["sectors"].str.split(";")

exploded = ref.explode("sectors", ignore_index=True)
print(exploded)
# NVDA -> two rows (Tech, Semiconductors); JPM -> one row; XOM's NaN survives
# as a single row with sectors=NaN, it is NOT silently dropped

# guard against a trailing delimiter ("Tech;") producing an empty-string sector
exploded["sectors"] = exploded["sectors"].str.strip()
junk = exploded["sectors"] == ""
assert not junk.any(), "empty sector from a trailing delimiter"`,
    trap: `Assuming explode drops rows with a missing (NaN) value in the target column, the way some groupby operations do. It keeps exactly one row per NaN cell instead, so a downstream inner join on sector naturally excludes XOM, but a later row count of "the exploded table" still includes it -- easy to double-drop or miscount if you additionally dropna() without checking why the row is there.`,
  },
  {
    id: "qr-data-20260907-merge-suffix-collision",
    module: "data",
    title: "Merge suffix collisions: spotting silent _x/_y columns from overlapping non-key columns",
    difficulty: "warmup",
    question: `You merge a prices table and a fundamentals table on ["ticker","date"], but both tables also happen to have a "source" column recording which vendor fed that row. After pd.merge(), your code references df["source"] and gets a KeyError. What happened, and how do you handle it?`,
    thinking: `When two DataFrames share a column name that isn't part of the join key, pd.merge doesn't error or silently pick one -- it renames both into source_x and source_y (the default suffixes) so no information is lost. That's actually the safe default: silently keeping one and dropping the other would hide a real question (do the two vendors agree on source?). The KeyError is doing you a favor by forcing you to look. Before merging, explicitly decide: rename the incoming column so it's self-describing, pass suffixes=(...) with meaningful names, or drop the column from one side first if you know you don't need it. The habit worth building is running merge on a schema you've already checked for overlap (via a set intersection of columns minus keys) rather than discovering suffixes reactively from a KeyError in downstream code.`,
    answer: `Overlapping non-key column names get pandas' default suffixes appended (_x, _y) rather than one silently overwriting the other -- that's what turned "source" into "source_x"/"source_y". Fix by explicitly naming the columns before merging, passing a meaningful suffixes=(...) argument, or dropping the column you don't need from one side, and check for name overlaps deliberately (set(df1.columns) & set(df2.columns) minus the join keys) instead of discovering it from a KeyError downstream.`,
    python: `import pandas as pd

prices = pd.DataFrame({
    "ticker": ["AAPL", "MSFT"],
    "date": pd.to_datetime(["2026-01-02", "2026-01-02"]),
    "close": [190.1, 410.2],
    "source": ["vendorA", "vendorA"],   # overlaps with fundamentals' "source" below
})
fundamentals = pd.DataFrame({
    "ticker": ["AAPL", "MSFT"],
    "date": pd.to_datetime(["2026-01-02", "2026-01-02"]),
    "pe_ratio": [28.4, 34.1],
    "source": ["vendorB", "vendorB"],
})

# check for overlapping non-key columns BEFORE merging, rather than
# discovering it reactively from a KeyError on df["source"]
join_keys = {"ticker", "date"}
overlap = (set(prices.columns) & set(fundamentals.columns)) - join_keys
print("overlapping non-key columns:", overlap)   # {'source'}

# name the suffixes explicitly so the result is self-describing
merged = prices.merge(
    fundamentals, on=["ticker", "date"], suffixes=("_price_feed", "_fundamentals_feed")
)
print(merged.columns.tolist())
# ['ticker', 'date', 'close', 'source_price_feed', 'pe_ratio', 'source_fundamentals_feed']`,
    trap: `Assuming a merge that "runs without error" means the columns came through as expected. A silent _x/_y suffix pair doesn't raise -- the KeyError only shows up later, in whatever downstream code assumed the original single column name still existed, which can be several functions away from the actual merge call.`,
    followUp: `What if the overlapping column ("source") should actually be identical on every matched row, and a mismatch would indicate a real data problem? (Merge it in, then explicitly assert (merged["source_price_feed"] == merged["source_fundamentals_feed"]).all() as a data-quality check, rather than just picking one side and discarding the other -- the divergence itself is the signal worth catching, not noise to suppress.)`,
  },
  {
    id: "qr-data-20260908-thousands-separator-currency",
    module: "data",
    title: "Numbers stored as text: thousands separators and currency symbols",
    difficulty: "core",
    question: `A vendor's CSV has a "market_cap" column that looks numeric in Excel but pandas reads it as object dtype: values like "1,234,567.89" and elsewhere a price column with "$45.20". read_csv gives you strings. What causes this, and how do you fix it without silently corrupting values?`,
    thinking: `pandas' C parser tries to infer a numeric dtype per column, but any value containing a character outside digits, a single decimal point, and a leading sign breaks the numeric parse for the WHOLE column, so it falls back to object dtype. A thousands separator comma and a currency symbol are exactly such characters -- and once the column is object, every value is a Python string, so a naive astype(float) on the untouched column raises the moment it hits "$45.20". The fix is not just stripping the two known offenders: reason about what else might be lurking -- parentheses for negative numbers in accounting-style exports, percent signs, or a stray non-breaking space from a copy-paste. Strip known non-numeric noise explicitly, with a stated reason for each removal, then convert with errors="raise" first so anything unexpected surfaces immediately instead of quietly becoming NaN.`,
    answer: `pandas' numeric parser rejects the whole column when even one value has extra characters (commas, currency symbols), so it silently falls back to object dtype -- everything becomes strings. Fix: explicitly strip the known formatting characters (thousands commas, currency symbols, parentheses-as-negative) with str.replace, then convert with pd.to_numeric(errors="raise") first to catch anything unanticipated, rather than errors="coerce" blindly turning surprises into silent NaNs.`,
    python: `import pandas as pd

raw = pd.Series(["1,234,567.89", "$45.20", "(1,200.00)", "98.50"])

# each replacement encodes a REASON, not a blind strip
cleaned = (raw.str.replace(",", "", regex=False)          # thousands separator
              .str.replace("$", "", regex=False)          # currency symbol
              .str.strip())

# accounting-style negatives: (1200.00) means -1200.00
is_negative = cleaned.str.startswith("(") & cleaned.str.endswith(")")
cleaned = cleaned.str.strip("()")

numeric = pd.to_numeric(cleaned, errors="raise")   # raise first -- see what breaks
numeric = numeric.where(~is_negative, -numeric)

print(numeric.tolist())   # [1234567.89, 45.2, -1200.0, 98.5]

# never default straight to errors="coerce" on the first pass -- that
# silently turns "N/A" or a stray unit label into NaN with no audit trail`,
    trap: `Jumping straight to pd.to_numeric(col, errors="coerce") without stripping first. Every value with a currency symbol or comma becomes NaN silently -- the column looks "clean" (no error raised) while quietly losing every real observation that had the formatting quirk, often the majority of rows in a vendor export.`,
    followUp: `The same file has a column where blank cells are represented as the literal string "N/A" in some rows and truly empty in others. How do you make sure both collapse to the same missing-value representation instead of one becoming a string object that isn't recognized as missing?`,
  },
  {
    id: "qr-data-20260909-dtype-downcasting-memory",
    module: "data",
    title: "Downcasting dtypes to shrink a large panel's memory footprint",
    difficulty: "warmup",
    question: `You load a panel of 10 years of daily data for 3,000 tickers -- about 7.5 million rows -- and pandas reports it's using 2.3 GB of RAM, mostly float64 and object columns. Your laptop starts swapping. How do you cut memory usage without changing the values?`,
    thinking: `Think column by column instead of the frame in aggregate: float64 costs 8 bytes/value but plenty of feature columns (z-scores, returns) don't need 15-16 significant digits of precision, so float32's ~7 digits and 4 bytes is enough for research and halves that column's footprint immediately. Any string column with a small number of distinct values (ticker, sector, exchange) is a big win as Categorical dtype -- pandas stores it as integer codes and a small dictionary of the value labels instead of a full Python string object repeated tens of thousands of times per ticker. Integer flag columns (0/1 booleans stored as int64) similarly shrink to int8. Do this AFTER computing, not before: downcasting a computation's INPUT can silently degrade precision inside the calculation itself (accumulated sums in float32 losing bits), so downcast a raw float64 column to float32 for storage only once you've confirmed no downstream step needs the extra precision.`,
    answer: `Go column by column and use the narrowest dtype that still holds the values exactly: float64 to float32 for feature/return columns that don't need double precision, object strings with few distinct values to Categorical (integer codes plus a dictionary instead of a full string per row), and int64 flags to int8/int16. Categorical on a low-cardinality ticker/sector column is usually the single biggest win. Verify with df.memory_usage(deep=True) before and after, and confirm no downstream computation actually needed the dropped precision.`,
    python: `import pandas as pd
import numpy as np

df = pd.DataFrame({
    "ticker": np.random.choice(["AAPL", "MSFT", "GOOG"], size=100_000),
    "date": pd.date_range("2016-01-01", periods=100_000, freq="h"),
    "ret": np.random.randn(100_000),                # float64 by default
    "is_halted": np.random.randint(0, 2, 100_000),   # int64 by default
})

before = df.memory_usage(deep=True).sum() / 1e6
print(f"before: {before:.1f} MB")

# low-cardinality string -> Categorical: codes + dictionary, not N full strings
df["ticker"] = df["ticker"].astype("category")

# feature column doesn't need float64 precision for research
df["ret"] = df["ret"].astype("float32")

# a 0/1 flag never needs 64 bits
df["is_halted"] = df["is_halted"].astype("int8")

after = df.memory_usage(deep=True).sum() / 1e6
print(f"after: {after:.1f} MB")   # substantially smaller, same values`,
    trap: `Downcasting BEFORE running the actual computation, not after -- e.g. loading prices straight into float32 and then summing millions of them, where float32's smaller mantissa accumulates rounding error that float64 wouldn't. Downcast the OUTPUT for storage, not the input to a numerically sensitive calculation, unless you've checked the precision loss doesn't matter.`,
    followUp: `What about a column of returns already stored as float32 that you now need to compound over 10 years with cumprod -- does that change your answer?`,
  },
  {
    id: "qr-data-20260910-explode-nested-fills",
    module: "data",
    title: "Exploding a nested fills column with explode()",
    difficulty: "warmup",
    question: `A vendor's trade blotter has one row per parent order, but each order carries a column "fills" holding a Python list of (price, quantity) tuples for its partial executions -- some orders have one fill, others have a dozen. You need one row per individual fill for slippage analysis. What is the tool, and what should you check before and after?`,
    thinking: `Think about the shape change: one row holding a nested collection, versus one row per collection ELEMENT with everything else copied down. That is exactly what pandas' explode() does -- it takes a column of list-likes and returns one row per list item, replicating every other column across the new rows and preserving the original index so you can always trace a fill back to its parent order. Before exploding, check that the column really holds list-likes on every row: a vendor sometimes writes a bare NaN instead of an empty list for an unfilled order, and explode turns that into a single NaN row rather than zero rows -- occasionally what you want, occasionally not. After exploding, verify the row count: it should equal the sum of each order's own fill count, and the original index should now contain duplicates by design.`,
    answer: `Use DataFrame.explode() on the fills column: it produces one row per list element, copies every other column down, and keeps the original index so each fill still traces back to its parent order. Before exploding, confirm every row genuinely holds a list rather than a NaN standing in for an empty one, and check whether the tuples need unpacking into separate price and quantity columns afterward. After exploding, verify the new row count equals the sum of per-order fill counts.`,
    python: `import pandas as pd

orders = pd.DataFrame({
    "order_id": [1, 2, 3],
    "fills": [[(100.0, 50)], [(101.2, 30), (101.5, 20)], []],
})

# one row per fill, other columns copied down, ORIGINAL index preserved
exploded = orders.explode("fills", ignore_index=False)
# order 3 had an empty list -> explode turns it into ONE row with fills = NaN,
# not zero rows -- decide explicitly whether to keep or drop that
no_fill = exploded["fills"].isna()

# unpack the tuple column into separate price/quantity columns
filled = exploded.loc[~no_fill].copy()
filled[["fill_price", "fill_qty"]] = pd.DataFrame(filled["fills"].tolist(), index=filled.index)

# sanity check: exploded row count (excluding the empty-order placeholder)
# must equal the sum of each order's own fill count
expected = orders["fills"].map(len).sum()
assert len(filled) == expected`,
    trap: `Assuming explode() drops rows for an empty list the way you might expect -- it instead keeps ONE row with the value set to NaN, so a naive row-count check ("more rows than orders") passes even when several orders contributed a phantom placeholder row that then pollutes any groupby or mean computed on the fill-level columns.`,
    followUp: `Two of the nested fills lists actually hold dicts with price and qty keys instead of tuples. What changes in how you unpack them into separate columns compared to the tuple case?`,
  },
  {
    id: "qr-data-20260911-align-arithmetic",
    module: "data",
    title: "align(): controlling how two mismatched panels combine before an arithmetic op",
    difficulty: "core",
    question: `You have a signal matrix (dates x tickers) and a price matrix (dates x tickers) built from different universes -- the signal only covers 800 names, prices cover the full 3,000-name universe, and a few dates differ too. You write signal * prices to compute dollar exposure. What actually happens, and how do you take control of it?`,
    thinking: `pandas arithmetic between two DataFrames auto-aligns on the union of both indexes and both columns before applying the operator -- every ticker or date present in only one operand becomes NaN in the result, because the operator has nothing to combine it with. Silent, no error. That is often fine (a signal-only universe naturally gets NaN exposure outside it) but dangerous when you actually meant to restrict to the intersection. Use align() to make the alignment an explicit, inspectable step instead of an implicit side effect of the operator: signal.align(prices, join="inner") intersects both axes and hands back two conformable frames; join="left" or "right" pins one operand's shape on purpose. The value of align() is separating the RESHAPE decision from the ARITHMETIC -- you can assert on the aligned shape before multiplying, instead of discovering a union-shaped NaN mess after the fact.`,
    answer: `Plain signal * prices auto-aligns on the union of both indexes and both columns, so any ticker or date present in only one operand becomes NaN in the result -- silently, no error. To take control, call signal_a, prices_a = signal.align(prices, join="inner") first, which intersects (or join="left"/"right" to pin one side) both axes and returns two frames guaranteed to line up, so you can inspect and assert on the resulting shape before doing the arithmetic instead of discovering a union-shaped NaN mess afterward.`,
    python: `import pandas as pd

dates = pd.date_range("2024-01-02", periods=3)
signal = pd.DataFrame({"AAPL": [0.5, 0.6, 0.4], "MSFT": [0.1, 0.2, 0.3]}, index=dates)
prices = pd.DataFrame(
    {"AAPL": [185.0, 186.0, 184.0], "MSFT": [370.0, 372.0, 371.0], "GOOG": [140.0, 141.0, 139.0]},
    index=dates,
)

# implicit alignment: union of columns -- GOOG appears with NaN signal
exposure_implicit = signal * prices
# exposure_implicit["GOOG"] is all NaN; nobody explicitly asked for that column

# explicit: intersect both axes BEFORE multiplying, so the shape is a decision
signal_a, prices_a = signal.align(prices, join="inner", axis=1)
exposure = signal_a * prices_a
assert list(exposure.columns) == ["AAPL", "MSFT"]   # GOOG dropped on purpose

# left-align keeps the signal's own universe, filling any price gaps with NaN
signal_a2, prices_a2 = signal.align(prices, join="left", axis=1)`,
    trap: `Calling signal * prices directly on the full universe and treating the resulting NaNs in the non-signal names as "just no exposure." NaN is not zero -- it silently poisons a later .sum(axis=1) unless you are careful, and an inner join shrinking the tradable universe more than intended goes unnoticed until portfolio weights don't sum to what you expect.`,
    followUp: `Your signal and price matrices are aligned correctly on columns but the signal lags prices by one row because of a stale calendar join upstream. Does align() catch that, or only column/index-label mismatches -- and what check would catch a lag that align() cannot see?`,
  },
  {
    id: "qr-data-20260912-copy-on-write",
    module: "data",
    title: "Copy-on-Write: chained assignment now fails silently, not loudly",
    difficulty: "core",
    question: `You upgrade a research pipeline to a pandas version with Copy-on-Write enabled by default, and a line that used to at least raise a SettingWithCopyWarning now runs with no warning at all and simply does not update the DataFrame. What changed under Copy-on-Write, and what discipline does it demand?`,
    thinking: `Under classic pandas semantics, whether a chained assignment silently failed depended on hard-to-predict internal details of whether an intermediate selection happened to share memory with the original -- sometimes it worked by accident, sometimes it warned. Copy-on-Write makes the behavior uniform: every object handed back by indexing is treated as logically independent, so a chained assignment through a temporary can never write back to the original, full stop -- and pandas increasingly does not even warn about it, because under CoW there is no longer any code path where the chain COULD have worked. The ambiguity the old warning flagged is simply gone, replaced by one deterministic, stricter rule. The discipline demanded is unchanged from before: always assign through a single call, df.loc[mask, col] = value. The payoff is that a chained-assignment bug which used to succeed by accident on some pandas version or data shape now fails identically and predictably everywhere, instead of lurking as a landmine.`,
    answer: `Copy-on-Write makes every object returned by indexing behave as an independent copy, so a chained assignment through an intermediate selection can never write back to the original DataFrame -- not sometimes, always -- and pandas increasingly does not warn about it, since there is no longer a code path where it could have worked by accident. The fix is unchanged from before CoW: write through a single .loc call. The upside of the stricter rule is that a chained-assignment bug that used to silently succeed on some pandas versions or data shapes now fails identically and predictably everywhere, instead of surviving as a landmine.`,
    python: `import pandas as pd

pd.options.mode.copy_on_write = True   # the default behavior from pandas 3.0 on

df = pd.DataFrame({"price": [100.0, 101.0, 102.0], "flag": [0, 0, 1]})

# WRONG: two chained operations. Under CoW the intermediate selection
# is always treated as independent, so this NEVER writes back -- and
# pandas often will not even warn, since no code path lets the chain
# work by accident anymore.
df[df["flag"] == 1]["price"] = 0.0
print(df)                       # unchanged: the assignment went nowhere

# RIGHT: a single .loc call is the only form CoW ever lets write through
df.loc[df["flag"] == 1, "price"] = 0.0
print(df)                       # now actually updated

# the fix is identical to pre-CoW pandas -- what changed is that CoW
# makes the failure UNIFORM: no data shape or pandas version lets the
# chained form "accidentally" succeed anymore`,
    trap: `Treating the absence of a SettingWithCopyWarning as proof an assignment worked. Under Copy-on-Write, chained-assignment forms that used to at least warn now often fail completely silently, because pandas no longer needs to guess whether an intermediate object shares memory with the original -- it never does. Verify by checking the DataFrame actually changed, not by checking that nothing was printed.`,
    followUp: `Does Copy-on-Write change anything about the earlier pattern of calling .copy() to deliberately mutate an independent frame? (No -- CoW only removes the ambiguous middle ground where a copy might accidentally share memory with the original; an explicit .copy() was always, and remains, a genuinely independent frame.)`,
  },
  {
    id: "qr-data-20260913-assign-chaining",
    module: "data",
    title: "assign() for building several derived columns in one non-mutating chain",
    difficulty: "warmup",
    question: `You're building a small feature table from a raw prices DataFrame: a daily return column, a rolling volatility column, and a boolean "high_vol" flag, each derived from the one before it. A teammate writes df["ret"] = ...; df["vol"] = ...; df["high_vol"] = ... as three separate mutating lines. What's the assign()-based alternative, and why would you prefer it in a shared research notebook?`,
    thinking: `DataFrame.assign() returns a NEW DataFrame with the given columns added or replaced, rather than mutating the original in place -- and each keyword argument can be a callable that receives the frame AS BUILT SO FAR inside that same call, so a later column can reference an earlier one added in the same chain without a separate assignment line. That matters most for reproducibility in a notebook: three mutating lines mean the original df's identity keeps changing underfoot, so re-running one cell out of order, or interrupting halfway, leaves df in an ambiguous partially-built state that's hard to reason about. A single assign() chain either fully succeeds and produces one new object, or raises and changes nothing -- there's no half-mutated intermediate to accidentally inspect or persist.`,
    answer: `assign() returns a new DataFrame with added columns instead of mutating in place, and each keyword can be a lambda receiving the frame built so far in the same call, so later columns can reference earlier ones inside one chain: df.assign(ret=lambda d: d.close.pct_change(), vol=lambda d: d.ret.rolling(20).std(), high_vol=lambda d: d.vol > d.vol.median()). Prefer it in a shared notebook because there's no partially-mutated original left behind if a cell is re-run or interrupted midway, and the whole derivation reads as one linear pipeline instead of three lines whose execution order matters silently.`,
    python: `import pandas as pd

prices = pd.DataFrame({
    "close": [100.0, 101.5, 99.0, 100.2, 103.0, 101.0, 104.5],
})

# each kwarg is a callable receiving the FRAME-SO-FAR in the chain, so
# "vol" can reference the "ret" column assign() just added above it
features = prices.assign(
    ret=lambda d: d["close"].pct_change(),
    vol=lambda d: d["ret"].rolling(3, min_periods=3).std(),
    high_vol=lambda d: d["vol"] > d["vol"].median(),
)

# prices itself is untouched -- assign() never mutates in place
assert "ret" not in prices.columns
print(features)`,
    trap: `Calling df.assign(...) as a bare statement and expecting df itself to change afterward. It doesn't mutate in place, so a line that calls assign() without capturing (or chaining onward from) its return value silently does nothing -- the computed columns are built, then discarded.`,
    followUp: `Two of your derived columns need to come out of one vectorized numpy call together (e.g. they're the sin and cos of the same rolling angle, computed in a single pass for efficiency). Does assign() force you into two separate, nearly-duplicate lambdas, or is there a cleaner way to hand back a pair of columns from one computation?`,
  },
  {
    id: "qr-data-20260914-np-select-multi-condition",
    module: "data",
    title: "np.select for multi-branch labeling instead of nested np.where",
    difficulty: "warmup",
    question: `You need to label each row of a daily returns panel into one of four buckets -- "big_up" (>2%), "up" (0% to 2%), "down" (-2% to 0%), "big_down" (below -2%) -- based on that day's return. A teammate nests three np.where calls inside each other. What's cleaner, and does it change behavior?`,
    thinking: `Nested np.where three deep evaluates correctly but becomes hard to read past two levels, and mistakes in condition ordering are easy to hide inside a pyramid of parentheses. np.select takes an explicit list of boolean condition arrays and a parallel list of choice arrays (plus a default), evaluated top to bottom with the FIRST matching condition winning per row -- the same first-match-wins semantics as nested np.where, but laid out as a flat, order-visible list. The behavior is identical if the conditions are written correctly; the win is purely readability and correctness-under-review, which matters most exactly when there are three or more branches and a reviewer needs to eyeball threshold order at a glance.`,
    answer: `np.select(conditions, choices, default=...) replaces nested np.where with a flat list of boolean masks and a parallel list of outputs, evaluated top to bottom with first-match-wins -- identical semantics to nested np.where, but the branch order and thresholds are readable in one glance instead of buried three parentheses deep. Prefer it once you have more than two branches.`,
    python: `import numpy as np
import pandas as pd

rets = pd.Series([0.031, 0.008, -0.004, -0.025, 0.0])

conditions = [
    rets > 0.02,
    rets > 0.0,
    rets > -0.02,
]
choices = ["big_up", "up", "down"]

# first TRUE condition per row wins; rows matching none fall to default
labels = np.select(conditions, choices, default="big_down")
print(pd.Series(labels, index=rets.index))
# labels: big_up, up, down, big_down, down -- note 0.0 lands in "down"
# since "rets > 0.0" is False at exactly zero, not >= 0`,
    trap: `Assuming the conditions are mutually exclusive and exhaustive just because the thresholds look tidy around zero. A boundary value like exactly 0.0 only matches whichever condition is written as > vs >=; here it fails "rets > 0.0" and instead matches the next condition "rets > -0.02", landing in "down" rather than some dedicated flat/zero bucket -- easy to miss unless you explicitly test the exact boundary values.`,
    followUp: `What happens if a row's return is NaN -- which bucket does it get, and how would you make missing data an explicit fifth label instead of silently falling into the default bucket?`,
  },
  {
    id: "qr-data-20260915-concat-sort-column-order",
    module: "data",
    title: "pd.concat's sort parameter: column order when schemas don't quite match",
    difficulty: "warmup",
    question: `You are concatenating five years of yearly price files with pd.concat, and one year's file has an extra column ("adj_close") the others don't have. After concat, the columns come out reordered even though you never asked for that, and some downstream code that references columns by position instead of name starts pulling the wrong values. What is going on, and how do you prevent it?`,
    thinking: `When pd.concat stacks frames whose column sets don't already match exactly, it has to reconcile the column indexes across every input. A missing column in a given frame becomes NaN in that frame's rows -- that part is expected. The surprising part is ORDER: pandas can fall back to a sorted union of all column names whenever the columns aren't already identical across inputs, so one file with an accidental extra column silently reshuffles every column's position, not just appends one at the end. Before chasing the sort behavior itself, ask whether you should be relying on column order at all -- something like df.iloc[:, 3] or "the fourth column" is inherently fragile the moment concat, merge, or even a dict comprehension can reorder things. The durable fix has two layers: never index columns positionally when a name is available, and pin an explicit expected column list so schema drift becomes a visible, intentional reorder instead of an invisible one.`,
    answer: `pd.concat, when the frames' columns don't already match, can fall back to sorting the union of column names, so one file with an extra column reorders every column across the whole result, not just appends it. Pass sort=False to keep first-seen order, but the durable fix is to never rely on column position at all -- reindex the final frame onto an explicit column list, so real schema drift shows up as a visible NaN column instead of a silent permutation.`,
    python: `import pandas as pd

y2023 = pd.DataFrame({"date": ["2023-01-03"], "ticker": ["AAPL"], "close": [125.0]})
# 2024's file has an extra column the others lack
y2024 = pd.DataFrame({"date": ["2024-01-02"], "ticker": ["AAPL"],
                       "close": [185.6], "adj_close": [185.6]})

# sort=True alphabetizes the UNION of columns when they don't already
# match -- "adj_close" can land before "close", reshuffling positions
# that any positional-indexing code downstream depends on
reordered = pd.concat([y2023, y2024], ignore_index=True, sort=True)

# sort=False keeps first-seen column order instead of alphabetizing
stable = pd.concat([y2023, y2024], ignore_index=True, sort=False)

# the real fix: never trust column position -- pin an explicit schema
# and reindex onto it, so drift becomes a visible NaN column, not a
# silent permutation
EXPECTED_COLS = ["date", "ticker", "close", "adj_close"]
final = stable.reindex(columns=EXPECTED_COLS)
assert list(final.columns) == EXPECTED_COLS`,
    trap: `Reading columns positionally downstream, e.g. df.iloc[:, 2] for "close". The value at that position depends on however many extra columns any single input file happened to contribute and where pandas ranked them -- a silent schema change upstream corrupts a completely different-looking bug three steps later.`,
    followUp: `Two of your five yearly files also disagree on column NAME for the same field ("close" vs "px_close"). What does concat do with that, and how is it different from the extra-column case?`,
  },
  {
    id: "qr-data-20260916-reindex-fill-value",
    module: "data",
    title: "reindex's fill_value: turning missing rows into fake zeros",
    difficulty: "warmup",
    question: `You reindex a Series of daily trading volume onto a full calendar of dates with df["volume"].reindex(full_dates, fill_value=0) so every date lines up. A teammate reindexes the CLOSE price column the same way. What's the difference, and why is one of these calls dangerous?`,
    thinking: `reindex conforms a Series or frame to a new index, and fill_value decides what goes in the rows that did not exist before. Ask what "missing" actually means for each column. For volume, a date absent from the source usually means no trades happened -- zero is often the semantically correct value, or close to it. For a price, there is no such thing as a zero price; a missing date means you do not know what the security traded at, which is NaN, not zero. Filling a price gap with 0 does not just look wrong, it actively poisons anything downstream: a return computed off that row swings to -100% and back, corrupting a rolling mean, a volatility estimate, or a cumulative product for weeks around the gap. The general rule: fill_value should encode a real fact about the world (no trading -> 0 volume), never stand in for "I don't know" (missing price).`,
    answer: `reindex(fill_value=0) is safe for volume because a missing date plausibly means zero trading activity -- that's a real fact. The same call on close is dangerous: a missing price means unknown, not zero, and a fabricated 0 creates a -100%-then-+inf% return spike that corrupts any rolling stat touching that window. Prices should reindex with the default fill_value=NaN (or omit fill_value entirely) and be handled explicitly afterward, never zero-filled.`,
    python: `import pandas as pd
import numpy as np

full_dates = pd.date_range("2024-01-02", "2024-01-08", freq="B")

volume = pd.Series([1_200_000, 900_000], index=pd.to_datetime(["2024-01-02", "2024-01-04"]))
close = pd.Series([185.6, 187.1], index=pd.to_datetime(["2024-01-02", "2024-01-04"]))

# OK: absence of a volume row plausibly IS zero trading activity
vol_aligned = volume.reindex(full_dates, fill_value=0)

# DANGEROUS: absence of a price row means "unknown", not "zero"
close_bad = close.reindex(full_dates, fill_value=0)   # fabricates a 0.0 price
ret_bad = close_bad.pct_change()
# ret_bad now contains a -100% day followed by a +inf% day -- neither is real

# RIGHT: reindex prices with NaN (the default), decide the gap policy explicitly
close_ok = close.reindex(full_dates)          # missing rows are NaN, not 0
ret_ok = close_ok.pct_change()                # NaN propagates instead of lying

assert vol_aligned.loc["2024-01-03"] == 0
assert pd.isna(close_ok.loc["2024-01-03"])`,
    trap: `Copy-pasting a reindex(fill_value=0) call from a volume pipeline into a price pipeline because "it made the NaNs go away." The fabricated zero price doesn't error anywhere -- it just quietly manufactures a return series with impossible spikes exactly at every gap.`,
    followUp: `Your full_dates calendar includes a date the exchange was closed for an unscheduled event. reindex now creates a real row for a day nothing could have traded. How is that different from the missing-data case, and does fill_value=0 or NaN matter for it?`,
  },
  {
    id: "qr-data-20260917-groupby-named-agg",
    module: "data",
    title: "Named aggregation (pd.NamedAgg) for multiple stats per group in one pass",
    difficulty: "warmup",
    question: `You need, per ticker per day, the mean, max, and count of trade sizes from a tick-level DataFrame, with clean output column names like avg_size, max_size, and n_trades instead of pandas' default multi-level column names. A teammate runs three separate groupby calls and joins the results together. What's the one-pass alternative, and why does it matter beyond just being shorter?`,
    thinking: `A plain groupby().agg(['mean','max','count']) produces a MultiIndex on the columns that you then have to flatten by hand, which is annoying but not the real issue. The real issue with running three SEPARATE groupby calls is that each one groups the data from scratch, and if any of them has different NaN-dropping behavior (count drops NaN, mean drops NaN, but a hand-written aggfunc might not), the resulting group sets can end up subtly different, so joining the three results afterward risks a silent misalignment. Named aggregation via groupby().agg(new_col=('source_col','func')) does everything in ONE grouping pass, with the output columns already flat and human-readable, removing both the redundant work and the risk of joining three not-quite-matching group indexes back together.`,
    answer: `pd.NamedAgg lets you pass keyword-named aggregations straight into groupby().agg(), producing flat, immediately-readable output columns (avg_size, max_size, n_trades) in a single grouping pass, instead of three separate groupby calls joined afterward. Beyond convenience, one pass is cheaper -- no redundant grouping work -- and safer, since separate groupbys with different aggregation functions can silently disagree on which groups even appear if their NaN-handling differs, producing a misaligned join.`,
    python: `import pandas as pd

ticks = pd.DataFrame({
    "date": ["2024-01-02"] * 4 + ["2024-01-03"] * 2,
    "ticker": ["AAPL", "AAPL", "MSFT", "MSFT", "AAPL", "MSFT"],
    "size": [100, 300, 50, None, 200, 150],
})

# one grouping pass, flat column names via NamedAgg -- no MultiIndex to
# flatten afterward, and no risk of three separate group sets disagreeing
summary = ticks.groupby(["date", "ticker"]).agg(
    avg_size=("size", "mean"),
    max_size=("size", "max"),
    n_trades=("size", "count"),   # count excludes NaN, unlike a raw row tally
).reset_index()

print(summary)
# n_trades for AAPL on 2024-01-02 is 2 -- the NaN row isn't counted`,
    trap: `Mixing separate groupby calls that handle missing values differently (one silently drops NaN groups, another keeps them), then joining the three results by hand -- the join can drop or misalign rows for exactly the groups where the NaN handling disagreed, and nothing errors to warn you.`,
    followUp: `How would you add a fourth stat -- the 95th percentile trade size -- using NamedAgg, given that percentile isn't a plain string aggfunc like "mean"?`,
  },
  {
    id: "qr-data-20260918-xs-multiindex",
    module: "data",
    title: "xs() for slicing a MultiIndex without flattening it",
    difficulty: "warmup",
    question: `You have a panel indexed by (date, ticker) with columns close, volume. You want just the rows for ticker AAPL, still indexed by date only. df.loc[(slice(None), "AAPL"), :] works but is clunky and returns a frame that still carries the (date, ticker) MultiIndex. What is the cleaner tool, and what does it do differently?`,
    thinking: `Recognize what you actually want: fix one index level to a single value and drop that level entirely, collapsing the MultiIndex back to a single-level date index. loc with a tuple of slices selects the rows fine but leaves the redundant ticker level sitting in the index, since loc's job is selection, not reshaping. xs (cross-section) is built for exactly this: pass the value to pick and which level it lives in, and by default it drops that level from the result since every remaining row shares the same value on it, so keeping it would be pure redundancy. Also note the axis argument, since the same drop-a-level idea applies to columns when the MultiIndex lives on the column side after an unstack, not just on the row side.`,
    answer: `Use df.xs("AAPL", level="ticker"). Unlike loc, xs drops the selected level from the index by default (drop_level defaults to True) since every remaining row shares the same value on it, so you get back a plain date-indexed frame with no redundant level to strip off by hand. Pass axis=1 to do the same thing on a MultiIndex column set, e.g. right after an unstack.`,
    python: `import pandas as pd

panel = pd.DataFrame({
    "date": pd.to_datetime(["2024-01-02", "2024-01-02", "2024-01-03", "2024-01-03"]),
    "ticker": ["AAPL", "MSFT", "AAPL", "MSFT"],
    "close": [185.6, 370.9, 184.2, 373.2],
}).set_index(["date", "ticker"]).sort_index()

# loc works but leaves the now-redundant ticker level sitting in the index
via_loc = panel.loc[(slice(None), "AAPL"), :]
# via_loc.index is still a MultiIndex with one repeated "AAPL" level

# xs picks the level explicitly and DROPS it -- clean single-level result
aapl = panel.xs("AAPL", level="ticker")
# aapl.index is a plain DatetimeIndex, no redundant ticker column to strip

# same idea on the column side, e.g. right after unstack made a 2-level column MultiIndex
wide = panel.unstack("ticker")              # columns: (close, AAPL), (volume, AAPL), ...
closes = wide.xs("close", axis=1, level=0)  # drops the "close" level, keeps tickers as columns`,
    trap: `Chaining .droplevel() after loc as the default habit instead of reaching for xs. It works, but on the row-selection use case xs is one call that both selects and drops, and using loc plus a manual droplevel is more code saying the same thing less directly -- worth knowing xs exists so you're not reinventing it under time pressure.`,
    followUp: `You need AAPL's close on every date but also want to keep ticker as a column instead of dropping it, since you're about to concat several single-ticker frames back together. What argument to xs keeps the level instead of dropping it?`,
  },
  {
    id: "qr-data-20260919-id-crosswalk",
    module: "data",
    title: "Building an ID crosswalk across ticker, CUSIP, and PERMNO",
    difficulty: "core",
    question: `You're joining three vendor feeds: prices keyed by ticker, fundamentals keyed by CUSIP, and a returns database keyed by PERMNO. None of the three feeds share a common key column. How do you build a research panel from all three without producing silent mismatches?`,
    thinking: `Recognize this isn't a merge problem yet, it's a mapping problem in disguise -- ask what identifier system is actually stable over time before deciding which one to join on. Ticker is the least stable (recycled, changed on rename); CUSIP is more stable but reused rarely; PERMNO (a permanent security id) never changes and is built exactly to survive ticker and name history. So the real first step is building or obtaining a crosswalk table that maps ticker-to-CUSIP-to-PERMNO for every date, since a company's ticker or even CUSIP can differ at different points in its history. Treat the crosswalk itself as point-in-time data: mapping AAPL to today's CUSIP and using it to join a 2015 fundamentals record is exactly the kind of identifier drift that produces confidently wrong joins with no error raised. Merge everything down to PERMNO first, validate the crosswalk join counts, then bring the ticker- and CUSIP-keyed tables together against PERMNO with explicit validate= and indicator= checks.`,
    answer: `Don't join sequentially on whatever key each pair happens to share -- first obtain or build a date-aware ticker/CUSIP/PERMNO crosswalk, since ticker and even CUSIP can change over a company's history while PERMNO does not. Map every feed onto PERMNO using the crosswalk that was valid on each row's own date, then merge feed-to-feed on PERMNO with validate= and indicator=True to catch unmapped or duplicated keys before trusting the panel.`,
    python: `import pandas as pd

# crosswalk itself is point-in-time: a ticker/CUSIP can map to different
# PERMNOs (or vice versa) across history, so it carries validity dates
crosswalk = pd.DataFrame({
    "permno": [10001, 10001, 10002],
    "ticker": ["FB", "META", "AAPL"],           # FB renamed to META in 2022
    "cusip":  ["30303M10", "30303M10", "03783310"],
    "start":  pd.to_datetime(["2012-05-18", "2022-06-09", "1980-12-12"]),
    "end":    pd.to_datetime(["2022-06-08", "2099-12-31", "2099-12-31"]),
})

def map_to_permno(df: pd.DataFrame, key_col: str, date_col: str) -> pd.DataFrame:
    # validity join: pick the crosswalk row whose [start, end) window
    # actually covers this row's own date
    m = df.merge(crosswalk, left_on=key_col, right_on=key_col, how="left")
    valid = (m[date_col] >= m["start"]) & (m[date_col] <= m["end"])
    return m.loc[valid]

fundamentals_mapped = map_to_permno(fundamentals, "cusip", "report_date")
prices_mapped = map_to_permno(prices, "ticker", "date")

# now the actual research join is a stable PERMNO merge, not a
# ticker-to-CUSIP guess -- validate keys are unique per (permno, date)
panel = prices_mapped.merge(
    fundamentals_mapped, on=["permno", "report_date"],
    how="left", validate="many_to_one", indicator=True,
)`,
    trap: `Joining fundamentals to prices by mapping today's ticker to today's CUSIP and using that single static mapping across all history. A renamed or reorganized company silently attaches the wrong decade of fundamentals to the wrong prices, and the row count looks completely normal because the join still finds matches -- just the wrong ones.`,
    followUp: `Two different companies were assigned the same CUSIP eight years apart because the first one was liquidated and CUSIPs get recycled after a dormancy period. What does your crosswalk's [start, end) validity window need to guarantee to prevent that from silently corrupting a merge?`,
  },
  {
    id: "qr-data-20260920-qcut-duplicate-edges",
    module: "data",
    title: "pd.qcut for decile portfolios: what happens when the signal has mass ties at one value",
    difficulty: "warmup",
    question: `You use pd.qcut(df['signal'], 10, labels=False) to bucket stocks into decile portfolios each day. On some dates it raises "Bin edges must be unique" or silently produces buckets with wildly uneven counts. Your signal is a share-buyback yield that's exactly 0.0 for about 40% of the universe on any given day. What's happening, and how do you fix the bucketing?`,
    thinking: `qcut works by trying to find bin edges that put an equal COUNT of observations in each bucket, computed from quantiles of the raw values. When 40% of your values are the identical number 0.0, several adjacent quantile cutoffs land exactly on that repeated value, so qcut either can't produce distinct edges (with duplicates="raise", the default) or, if you pass duplicates="drop", silently collapses several buckets into one -- you asked for 10 equal-count buckets but got fewer, unequal ones, and every zero-buyback stock ends up dumped into whichever single bucket absorbs the tie, not spread evenly. This isn't really a coding bug to patch around blindly; it's a signal-design fact worth noticing -- a signal with a large point mass at one value doesn't have 10 meaningfully distinct deciles' worth of information there, so the fix is either an explicit two-step bucketing (a separate zero/non-zero flag, then qcut only the non-zero tail) or deliberately accepting fewer, uneven buckets rather than being surprised by it.`,
    answer: `qcut sets bin edges from the quantiles of the raw values, and with a 40% point mass at exactly 0.0, several quantile cutoffs collide on that same value, so it either raises on duplicate edges or, with duplicates='drop', silently merges buckets -- the zero-mass stocks all land in one bucket instead of spreading across ten. Fix it explicitly: split off the zero-mass group as its own bucket first, then qcut only the remaining non-zero values into the deciles you actually wanted, rather than letting qcut quietly merge buckets on your behalf.`,
    python: `import pandas as pd
import numpy as np

signal = pd.Series(np.concatenate([np.zeros(400), np.random.rand(600) * 5]))

# naive call: raises "Bin edges must be unique" because ~40% of values
# tie at 0.0, so multiple quantile cutoffs collapse onto the same edge
try:
    pd.qcut(signal, 10, labels=False)
except ValueError as e:
    print("raised:", e)

# duplicates="drop" avoids the crash but silently returns FEWER buckets
# than 10, and every tied-zero stock lands in whichever bucket absorbed
# the collision -- not the 10 equal-count buckets you asked for
collapsed = pd.qcut(signal, 10, labels=False, duplicates="drop")
print("actual bucket count:", collapsed.nunique())  # likely well under 10

# explicit two-step fix: carve out the zero-mass as its own bucket,
# then qcut only the non-zero tail into the deciles you actually want
is_zero = signal.eq(0)
bucket = pd.Series(index=signal.index, dtype="float")
bucket[is_zero] = 0
bucket[~is_zero] = pd.qcut(signal[~is_zero], 9, labels=False) + 1`,
    trap: `Reaching for duplicates="drop" as the default fix without checking what it actually changed. It silently returns fewer, unevenly-sized buckets and merges exactly the observations at the tie point -- fine if that's a deliberate choice, a real bug if downstream code assumes exactly 10 equal-count groups every day.`,
    followUp: `Some days the zero-mass is 5% of the universe, other days it's 60% (buyback announcements cluster around earnings season). Does a fixed "carve out zero, then qcut the rest into 9" rule still make sense across that range, or would you want the bucketing logic itself to adapt to how much mass sits at zero?`,
  },
  {
    id: "qr-data-20260921-cut-vs-qcut-fixed-edges",
    module: "data",
    title: "pd.cut with fixed edges vs pd.qcut: absolute thresholds vs relative population buckets",
    difficulty: "warmup",
    question: `You're bucketing dividend yield into "low/mid/high" tiers for a screening rule using pd.qcut(df['div_yield'], 3, labels=['low','mid','high']), and the boundaries shift every single day even though your investment committee wants a stable, interpretable rule like "high yield means above 4%." What's the mismatch, and how do you fix it?`,
    thinking: `qcut computes bucket edges from the data's own quantiles each time you call it, so by construction it always produces the target COUNT of observations per bucket, not observations above a fixed economic threshold -- today's "high" tier might be anything above 3.1%, tomorrow anything above 4.6%, purely because the cross-section's distribution shifted, not because yields actually got harder to earn. That's the right tool when you want equal-sized groups for a cross-sectional factor (deciles), but wrong when the committee's mental model is a fixed, economically meaningful cutoff. pd.cut takes explicit bin EDGES you supply -- it doesn't look at the data's distribution at all, so "above 4%" means the same thing on every date, at the cost of unequal (and possibly empty) bucket sizes on some days.`,
    answer: `qcut derives bucket edges from the data's own quantiles every call, so it guarantees equal counts per bucket but the percent cutoffs float day to day with the distribution. cut takes fixed edges you specify, so "high yield = above 4%" means the same thing every date, at the cost of uneven bucket sizes. Use qcut for a relative cross-sectional factor, cut when the interpretation needs to be an absolute, stable threshold.`,
    python: `import pandas as pd
import numpy as np

div_yield = pd.Series([0.01, 0.02, 0.035, 0.041, 0.05, 0.06, 0.08], name="div_yield")

# qcut: 3 equal-COUNT buckets -- edges are wherever the data's own
# quantiles happen to fall, shifts every day as the cross-section shifts
qcut_tiers = pd.qcut(div_yield, 3, labels=["low", "mid", "high"])
print(qcut_tiers.tolist())

# cut: fixed, economically meaningful edges supplied explicitly --
# "high" always means > 4%, regardless of how many names land there
edges = [-np.inf, 0.02, 0.04, np.inf]
cut_tiers = pd.cut(div_yield, bins=edges, labels=["low", "mid", "high"])
print(cut_tiers.tolist())

# bucket sizes now vary day to day -- that's the tradeoff, not a bug
print(cut_tiers.value_counts())`,
    trap: `Defaulting to qcut everywhere because it "just works" without picking edges. It silently redefines what "high" means every single day, so a rule that looks stable in code ("top tercile") can be economically inconsistent across time -- exactly what a committee sign-off is trying to avoid.`,
    followUp: `Your fixed cut edges were calibrated on 2015-2020 data. Yields across the whole market have structurally risen since. Does a fixed-edge rule need periodic recalibration, and if so, how do you avoid that recalibration itself becoming a lookahead problem?`,
  },
  {
    id: "qr-data-20260923-pivot-table-multi-aggfunc-margins",
    module: "data",
    title: "pivot_table with a list of aggfuncs and margins=True for a summary panel",
    difficulty: "core",
    question: `You have a long DataFrame of trades with columns desk, symbol, and pnl, and a PM wants one summary table: for each desk-symbol pair, both the total pnl and the trade count, plus a grand total row and column. How do you build that in one call, and what shape does the result actually come back in?`,
    thinking: `The request has two parts bundled together, and pivot_table handles both natively rather than needing two separate groupbys glued together. Passing a LIST to aggfunc, not a single function, produces a MultiIndex on the columns: the top level is the aggfunc name, the second level is the value column, so you get sum and count as sibling column groups rather than two separate tables. margins=True adds an "All" row and an "All" column that are NOT simple averages of the displayed cells -- they are the aggregate recomputed over the full unfiltered slice, so the "All" row for pnl-sum is the true grand total, and for count it's the true total trade count, each computed independently per aggfunc. The trap is expecting a flat column index back; you get a two-level MultiIndex and need .xs or column tuples to pull out just the sum block cleanly.`,
    answer: `Call pivot_table(values="pnl", index="desk", columns="symbol", aggfunc=["sum", "count"], margins=True). Passing a list to aggfunc produces a two-level MultiIndex on the columns -- sum and count as top-level groups, each containing one column per symbol -- and margins=True adds a true grand-total "All" row and column, recomputed from the full data for each aggfunc independently rather than derived by averaging the displayed cells.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "desk":   ["rates", "rates", "credit", "credit", "credit"],
    "symbol": ["UST10Y", "UST2Y", "CDX_IG", "CDX_IG", "CDX_HY"],
    "pnl":    [12000, -3000, 8000, 1500, -4000],
})

summary = pd.pivot_table(
    trades, values="pnl", index="desk", columns="symbol",
    aggfunc=["sum", "count"], margins=True, margins_name="All",
    fill_value=0,
)

# columns are a MultiIndex: (aggfunc, symbol) -- pull just the sum block
sum_block = summary["sum"]
print(sum_block["All"])       # per-desk grand total pnl, plus the overall total

# the "All"/"All" cell is the true portfolio-wide total, not an average of columns
print(summary.loc["All", ("sum", "All")])`,
    trap: `Treating the "All" margin like a simple row or column average. It is always a re-aggregation over the underlying rows for that specific aggfunc, so mixing a mean aggfunc into the same call produces an "All" cell that is the true overall mean, not the mean of the displayed per-group means -- those two numbers coincide only when every group has equal weight.`,
    followUp: `The PM now wants average pnl per trade alongside the sum and count, in the same table. Can aggfunc=["sum", "count", "mean"] just be added to the list, or does the average-of-averages problem show up somewhere in the margins?`,
  },
  {
    id: "qr-data-20260924-loc-iloc-at-iat-scalar-access",
    module: "data",
    title: "loc/iloc vs at/iat: scalar access in a hot loop",
    difficulty: "warmup",
    question: `You're running a stateful simulation in a for-loop over dates and need to read and write single cells of a wide DataFrame of positions thousands of times per run. df.loc[date, ticker] = value works but profiling shows the loop dominates runtime. What's slow about .loc here, and what's the fix that doesn't require restructuring the whole engine?`,
    thinking: `.loc does a lot more than .at: it accepts slices, boolean masks, lists, and DataFrame-diagonal alignment, so every call re-parses what KIND of indexer you passed and validates labels against the index before touching the data -- overhead you pay even for the simplest case of one row-label and one column-label. .at (and .iat for positional) is a narrower API that only supports a single scalar row/column pair, so it skips that dispatch and validation and goes almost straight to the underlying array. For a handful of calls the difference is noise; for a loop firing tens of thousands of times it's the whole runtime. The bigger picture: any Python-level loop over a DataFrame is already fighting pandas' design, so before reaching for .at, ask whether the state update can be vectorized -- .at is the right answer only when a true per-step stateful dependency makes vectorization impossible.`,
    answer: `.loc supports slices, masks, and list indexers, so every call pays for dispatch and label validation you don't need for a single-cell read or write. .at (and .iat positionally) is scalar-only, so it skips that overhead and is meaningfully faster in a tight loop. But the real fix is usually to avoid the Python-level loop altogether -- reach for .at only when the update is genuinely stateful and can't be vectorized.`,
    python: `import pandas as pd

dates = pd.date_range("2024-01-01", periods=5, freq="B")
tickers = ["AAPL", "MSFT", "GOOG"]
positions = pd.DataFrame(0.0, index=dates, columns=tickers)

# .loc: general-purpose indexer -- validates label types, checks for
# slice/list/bool input, before it ever touches the array
positions.loc[dates[0], "AAPL"] = 100.0

# .at: scalar-only, skips that dispatch -- meaningfully faster when
# called thousands of times in a stateful simulation loop
positions.at[dates[1], "AAPL"] = 150.0

# iat is the positional twin of at, for integer row/col indices
positions.iat[2, 0] = 200.0

import timeit
loc_time = timeit.timeit(lambda: positions.loc[dates[0], "AAPL"], number=10000)
at_time = timeit.timeit(lambda: positions.at[dates[0], "AAPL"], number=10000)
print("loc:", round(loc_time, 4), "at:", round(at_time, 4))
# at is typically several times faster per call once you're doing
# this thousands of times in a loop`,
    trap: `Reaching for .at as the fix without asking whether the loop should exist at all. For anything where each step doesn't genuinely depend on the previous one's output, a vectorized numpy assignment array-wide is faster still than even an all-.at loop, so .at is a rescue for a loop that can't be removed, not a first-choice optimization.`,
    followUp: `Your simulation loop needs the previous day's positions to compute today's rebalance size -- a real recurrence, not removable. Beyond .at, what data structure change to the loop body itself (list-of-dicts, numpy arrays, or DataFrame) would you make before touching the pandas API at all?`,
  },
  {
    id: "qr-data-20260925-groupby-nth",
    module: "data",
    title: "groupby().nth() for picking a specific observation per group",
    difficulty: "warmup",
    question: `You have a tick-level trade log with multiple prints per (ticker, date). You need the FIRST print of each day per ticker to use as an opening reference price. A teammate writes df.groupby(["ticker", "date"]).first(). Why might .nth(0) be the more honest tool here than .first(), and what actually differs between them?`,
    thinking: `Read what .first() promises: per column, independently, the first NON-NULL value in the group -- not the first ROW. If one column happens to be null in the group's literal first record but populated in its second, .first() silently stitches together a composite row that never existed in the data: column A from record one, column B from record two. .nth(0) makes a different, narrower promise: it returns the actual Nth row of each group, positionally, with whatever nulls that row genuinely has. For an "opening reference price" feature, you want the real first print exactly as it happened, nulls and all -- not a Frankenstein row assembled from whichever fields happened to be populated across the group's first couple of records. The two functions coincide whenever the first row happens to be fully populated, which is most of the time -- exactly the kind of agreement that lets the bug hide until a sparse column finally causes a divergence.`,
    answer: `.first() returns, independently per column, the first non-null value in the group -- which can silently splice together fields from two different physical rows if the literal first row has a null somewhere. .nth(0) is positional: it returns the group's actual first row, in its entirety, nulls included, exactly as recorded. For "the first print of the day," .nth(0) is the honest tool; .nth() also accepts a list or negative positions (nth(-1) for the last row) without changing that positional guarantee.`,
    python: `import pandas as pd
import numpy as np

trades = pd.DataFrame({
    "ticker": ["AAPL", "AAPL", "AAPL", "MSFT", "MSFT"],
    "date":   ["2026-09-25"] * 5,
    "ts":     ["09:30:01", "09:30:04", "09:30:09", "09:30:02", "09:30:07"],
    "price":  [185.60, 185.62, 185.61, np.nan, 371.20],   # AAPL's true first print has no price yet
    "size":   [np.nan, 400, 600, 1000, 800],               # AAPL's true first print has no size yet
})

# .first(): per-column first NON-NULL value -- a composite, not a real row
first_composite = trades.groupby(["ticker", "date"]).first()
# AAPL row: price comes from record 1 (has no size), size comes from record 2 --
# a row that never actually printed together

# .nth(0): the literal first row per group, nulls included, exactly as recorded
first_positional = trades.groupby(["ticker", "date"]).nth(0)

print(first_composite[["price", "size"]])
print(first_positional[["ticker", "price", "size"]])
# AAPL: composite shows price=185.60, size=400 (never co-occurred);
# positional honestly shows price=185.60, size=NaN -- the true first print`,
    trap: `Assuming .first()/.last() are just convenience aliases for .nth(0)/.nth(-1). They agree whenever every column in the group's boundary row is populated -- which is most of the time -- so the divergence only surfaces the day a sparse column finally causes .first() to assemble a row that never physically existed, and by then it's already fed a downstream join.`,
    followUp: `You actually want the second-to-last print of each day, as a proxy for "just before the closing auction." Does .nth(-2) give you that cleanly, and how does it handle a group with fewer than two rows?`,
  },
  {
    id: "qr-data-20260926-dataframe-compare",
    module: "data",
    title: "DataFrame.compare() for auditing what changed between two loader runs",
    difficulty: "warmup",
    question: `Your daily loader reprocesses the same vendor file and writes a fresh price table. You want to confirm today's rerun matches yesterday's output exactly, and if it does not, see precisely which cells differ and how. What do you reach for besides eyeballing two frames side by side or subtracting them?`,
    thinking: `Subtracting two DataFrames only works for purely numeric columns and collapses everything to a single number per cell, losing the "what was it before, what is it now" pairing you actually want for an audit. .equals() answers a different question -- one boolean for the whole frame -- useful as a fast pass/fail gate but useless for finding the offending cells. compare() is purpose-built for exactly this: given two frames with the SAME shape, columns, and index, it returns a frame restricted to only the cells that differ, with a two-level column pair labeled self and other holding the before/after values side by side, and every equal cell dropped entirely so the output size reflects how much actually changed. Because it requires identical shape and alignment up front, a schema drift between the two runs (a dropped column, a reordered index) surfaces immediately as a hard error rather than a confusing silent mismatch.`,
    answer: `Use df_today.compare(df_yesterday): it returns only the cells that differ, as a frame with paired self/other columns showing the before and after value for each changed cell, and drops every unchanged cell so you see the diff's true size at a glance. It requires both frames to share the same shape, columns, and index, so a schema drift between runs raises immediately instead of silently producing a nonsense comparison. Reserve .equals() for a fast whole-frame boolean gate, and reshape or reindex first if the two frames were never meant to be perfectly aligned.`,
    python: `import pandas as pd

yesterday = pd.DataFrame({
    "ticker": ["AAPL", "MSFT", "GOOG"],
    "close":  [185.60, 370.90, 168.10],
    "volume": [50_000_000, 22_000_000, 18_000_000],
}).set_index("ticker")

today = pd.DataFrame({
    "ticker": ["AAPL", "MSFT", "GOOG"],
    "close":  [185.60, 371.40, 168.10],   # MSFT close changed on rerun
    "volume": [50_000_000, 22_500_000, 18_000_000],  # MSFT volume changed too
}).set_index("ticker")

diff = today.compare(yesterday)
# only the MSFT row survives -- AAPL and GOOG are fully equal, dropped entirely
print(diff)
#         close           volume
#         self    other   self       other
# MSFT   371.40   370.90  22500000   22000000

# a fast pass/fail gate, when you only need a boolean, not the detail
identical = today.equals(yesterday)   # False here

# compare() demands identical shape/columns/index -- a dropped column
# or reindexed frame raises a clear error instead of comparing nonsense
# today.drop(columns="volume").compare(yesterday)  # -> ValueError`,
    trap: `Assuming compare() will align two differently-shaped or differently-indexed frames the way a merge would. It will not -- it requires identical shape and index up front and raises rather than reconciling, so if today's run legitimately added a new ticker or dropped a column, you must reindex or align both frames onto a common shape yourself before compare() is useful.`,
    followUp: `Two float columns differ by 1e-10 due to floating-point rounding in the loader, and compare() flags them as changed. How would you build a tolerance-aware version of this audit instead of a byte-exact one?`,
  },
  {
    id: "qr-data-20260927-groupby-idxmax-top-performer",
    module: "data",
    title: "groupby().idxmax() to find each date's top performer, and the multi-column trap",
    difficulty: "core",
    question: `Given a long panel of date, ticker, and daily return, write a one-liner that returns the ticker with the highest return on each date. Then explain why the naive version breaks the moment you want to pull back more than one column for that winning row.`,
    thinking: `idxmax() on a grouped Series returns the INDEX LABEL of the maximum, not the maximum value itself -- that distinction is the whole trick. Group the return column by date, call idxmax(), and you get back the original row index of each date's best performer; index into the ticker column with that to read off the name. The trap shows up the moment you want more than one field back -- say ticker AND sector for the winner. idxmax() only ever hands you a single index per group, so people reach for .loc with that index array, which works, but a more common mistake is trying grouped_df.apply(lambda g: g.loc[g['ret'].idxmax()]) -- correct, but an explicit Python-level loop over every date that will crawl on a large panel. The vectorized fix is to compute the idxmax index array once, then .loc the ENTIRE row set from it in a single call, turning an apply-per-group operation into one bulk lookup.`,
    answer: `groupby('date')['ret'].idxmax() returns the row index of the top performer per date, not the return value -- index the ticker column (or the whole frame) with those indices to read off names. Grab just one column this way and it is fast and vectorized. Needing several columns for the winning row tempts people into apply(), which re-runs Python per group; instead compute the idxmax index array once and .loc the full frame with it in a single bulk call.`,
    python: `import pandas as pd
import numpy as np

# df: long panel -- date, ticker, ret (one row per date x ticker)

# One column: fast, vectorized, no apply needed.
winner_idx = df.groupby('date')['ret'].idxmax()
top_ticker = df.loc[winner_idx, 'ticker']
top_ticker.index = winner_idx.index   # relabel by date, not the row index

# Several columns for the winning row: still ONE bulk .loc call,
# not a per-group apply -- idxmax gives the index array up front.
winner_rows = df.loc[winner_idx, ['date', 'ticker', 'ret']]

# The slow anti-pattern to avoid entirely:
# df.groupby('date').apply(lambda g: g.loc[g['ret'].idxmax()])
# -- re-invokes Python once per date instead of one array lookup.

# Watch for ties: idxmax silently returns the FIRST max it sees
# per group, so two tickers tied for the day's best return only
# ever surface one winner -- decide if that silent tie-break is
# acceptable or if you need to flag and inspect ties explicitly.
ties = df.groupby('date')['ret'].transform('max').eq(df['ret'])
tie_counts = ties.groupby(df['date']).sum()
multi_winner_dates = tie_counts[tie_counts > 1]`,
    trap: `Calling df['ret'].idxmax() on the whole ungrouped frame when you meant a PER-DATE winner -- that returns a single global row index across the entire panel, silently picking one all-time-best day/ticker pair instead of one winner per date. The grouping has to happen before idxmax, not be bolted on after.`,
    followUp: `You now want each date's top 3 performers, not just 1. Does idxmax() extend to that, and what would you use instead? (No -- idxmax only ever returns one label per group; use groupby('date')['ret'].rank(ascending=False) <= 3, or nlargest per group, to keep the vectorized property at k > 1.)`,
  },
  {
    id: "qr-data-20260928-interleave-trades-quotes",
    module: "data",
    title: "Interleaving trades and quotes into one ordered event stream",
    difficulty: "core",
    question: `Your trades feed and your quotes feed each arrive as separate DataFrames with millisecond timestamps -- trades has (ts, symbol, price, size), quotes has (ts, symbol, bid, ask). To compute quote-based metrics like effective spread at the moment of each trade, you first need a single, correctly time-ordered event stream across both feeds. How do you build it, and what breaks if two events share the exact same timestamp?`,
    thinking: `Combine both frames with concat and a source tag, then sort by timestamp -- but a plain sort only orders by ts, and it says nothing about which of two events sharing the same millisecond came first economically. A quote that posts at the same millisecond a trade prints should usually be treated as having arrived slightly before the trade it's explaining, not after -- otherwise "the spread at trade time" sometimes reads a stale pre-update quote and sometimes a quote that technically hadn't posted yet, depending on which row concat happened to place first. The fix is to make the tie-break explicit: add a priority column encoding your assumption (quotes before trades at equal timestamps), sort by (ts, priority) with a stable sort, and never leave a same-timestamp tie to whatever order the sort algorithm or concat happened to produce.`,
    answer: `Concatenate both frames with a source column, then sort by timestamp using a stable sort so ties fall back to a deliberate secondary key rather than arrival order in the concat call. Add an explicit priority column (e.g. quotes before trades) for events sharing the same millisecond, and sort on (ts, priority) together -- otherwise "the quote in effect at trade time" is a coin flip whenever a quote and a trade share a timestamp.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "ts": pd.to_datetime(["09:30:00.100", "09:30:00.100"]),
    "symbol": ["AAPL", "AAPL"],
    "price": [185.61, 185.62],
    "size": [100, 200],
})
quotes = pd.DataFrame({
    "ts": pd.to_datetime(["09:30:00.100", "09:30:00.150"]),
    "symbol": ["AAPL", "AAPL"],
    "bid": [185.60, 185.61],
    "ask": [185.62, 185.63],
})

trades["source"] = "trade"
quotes["source"] = "quote"
# explicit tie-break priority: a quote posted at the SAME ms as a trade
# must be treated as arriving first, or "effective spread at trade time"
# would sometimes read a quote that hadn't posted yet
trades["priority"] = 1
quotes["priority"] = 0

events = pd.concat([trades, quotes], ignore_index=True)
# stable sort: ties on (ts, priority) keep concat's relative order,
# which we've already made meaningful via the priority column
events = events.sort_values(["ts", "priority"], kind="stable")`,
    trap: `Sorting only by ts with the default quicksort. Two same-timestamp rows (a trade and the quote that set its execution price) can land in either order, so "spread at trade time" sometimes reads the pre-trade quote and sometimes the post-trade quote -- a coin flip baked silently into sort implementation, not economics.`,
    followUp: `Your quotes feed sometimes has two updates at the identical millisecond (a fast requote). Does the priority-column tie-break above resolve that internal quotes-vs-quotes tie correctly, or do you need a second-level sequence number from the feed itself?`,
  },
  {
    id: "qr-data-20260929-groupby-size-vs-count",
    module: "data",
    title: "groupby().size() vs .count(): counting groups vs counting non-null values",
    difficulty: "warmup",
    question: `You group a DataFrame of trade records by ticker and call two different methods to count rows per ticker: one gives you a Series, the other gives a DataFrame with one column per field. Why do df.groupby('ticker').size() and df.groupby('ticker').count() sometimes report different numbers for the same ticker, and when would you reach for each one?`,
    thinking: `Think about what each method is actually counting. size() counts rows -- period -- so it returns one number per group no matter how much missing data sits inside those rows, and it's a Series because there's only one number to report. count() counts non-null values per column, so it returns a DataFrame, and any column with NaNs in a ticker's rows shows a smaller count than the group's row count. Before reaching for either, ask what question you're actually answering: "how many trades hit this ticker today" is a row count, size(); "how many trades have a valid counterparty field" is a per-column completeness check, count(). Conflating them is a classic silent-bug source when a vendor field has partial coverage -- your row totals look right but a downstream ratio computed off count() quietly divides by the wrong denominator.`,
    answer: `size() returns the number of rows per group as a Series, regardless of nulls. count() returns, per column, the number of non-null values per group, as a DataFrame -- so a column with missing data reports fewer than the group's true row count. Use size() to count observations; use count() to audit column-level completeness within each group.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "ticker": ["AAPL", "AAPL", "AAPL", "MSFT", "MSFT"],
    "price": [185.2, 185.4, 185.1, 410.0, 411.2],
    "counterparty": ["GS", None, "MS", "JPM", None],
})

# size(): one number per group, pure row count -- nulls don't matter
row_counts = trades.groupby("ticker").size()
# ticker
# AAPL    3
# MSFT    2

# count(): per-column non-null count per group -- a DataFrame, one
# column per field, because each field can have its own coverage
non_null_counts = trades.groupby("ticker").count()
#        price  counterparty
# ticker
# AAPL       3             2   <- one trade's counterparty is missing
# MSFT       2             1

# the completeness gap, spelled out explicitly instead of eyeballed
coverage = non_null_counts["counterparty"] / row_counts
# ticker
# AAPL    0.666667
# MSFT    0.500000`,
    trap: `Using .count() when you meant row counts, then treating a lower count() number on one column as "fewer trades" when it's actually "this ticker's trades have some nulls in that one field" -- the row count via size() would show the true, larger total.`,
    followUp: `You want the number of distinct counterparties per ticker, not just non-null counterparty entries. What do you reach for now? (df.groupby('ticker')['counterparty'].nunique() -- distinct non-null values per group, different again from both size and count.)`,
  },
  {
    id: "qr-data-20260930-merge-nan-key-drop",
    module: "data",
    title: "A join key containing NaN silently drops rows in an inner merge",
    difficulty: "warmup",
    question: `You maintain a sector-mapping table keyed by ticker and merge it onto today's returns panel with pd.merge(returns, sectors, on="ticker", how="inner"). The reference table has a handful of rows where ticker came back NaN from a broken vendor load. After the merge, your row count is lower than the returns panel's row count, and a few tickers you know exist in both frames are missing from the result. What's actually happening, and how do you defend against it?`,
    thinking: `Ask what an inner merge actually requires: two values in the join key that compare equal. NaN is defined so that NaN == NaN is False, so pandas' merge machinery never matches a NaN key on one side to a NaN key on the other, even though intuitively "both sides are missing" feels like it should count as a match, or at least not silently vanish. That's different from a normal missing-value decision you'd make on purpose -- it's a join-mechanics footgun that fires whenever a key column has any nulls at all, and it produces a smaller-than-expected result with no warning or error. The fix isn't clever merge logic, it's checking BEFORE you merge: assert the join key has no nulls on either side, or explicitly decide what a null key should mean (drop, or route to an "unmapped" bucket) rather than let the merge decide for you by omission.`,
    answer: `pandas merges use equality to match keys, and NaN never equals NaN, so any row with a NaN join key -- on either side -- silently fails to match in an inner merge and disappears from the result with no error. This is a join-mechanics issue, not a missing-data decision made on purpose. Guard against it by asserting the join key has zero nulls before merging, or by explicitly routing null-keyed rows to a handled "unmapped" bucket instead of letting the merge quietly drop them.`,
    python: `import pandas as pd
import numpy as np

returns = pd.DataFrame({
    "ticker": ["AAPL", "MSFT", "TSLA", "NVDA"],
    "ret": [0.012, -0.004, 0.031, 0.018],
})
sectors = pd.DataFrame({
    "ticker": ["AAPL", "MSFT", np.nan, "NVDA"],  # broken vendor row
    "sector": ["tech", "tech", "unknown", "tech"],
})

merged = pd.merge(returns, sectors, on="ticker", how="inner")
# 3 rows, not 4 -- whichever ticker's sector row came back NaN
# silently never matches anything, ever, on either side of the join

# defend against it: assert before merging, don't discover it after
assert sectors["ticker"].notna().all(), "null ticker in sector map -- fix upstream"

# or route null keys explicitly instead of letting merge drop them
bad_keys = sectors[sectors["ticker"].isna()]
clean_sectors = sectors.dropna(subset=["ticker"])
merged_clean = pd.merge(returns, clean_sectors, on="ticker", how="left")
merged_clean["sector"] = merged_clean["sector"].fillna("unmapped")`,
    trap: `Assuming a lower merge row count means the returns panel had rows missing from the sector table, when the actual cause is a null key silently failing to match -- checking whether a "missing" ticker is present in sectors['ticker'].values often comes back True, which is confusing until you realize the JOIN itself, not the data's presence, is what failed.`,
    followUp: `What if you'd used how="outer" instead of "inner"? Does the NaN-key row show up now? (It appears as its own unmatched row -- pandas still keeps a NaN-keyed row from either side in an outer join, it just never merges it with a NaN-keyed row from the other side, so you'd see it but still wouldn't get a correct sector for it.)`,
  },
  {
    id: "qr-data-20261001-merge-validate-many-to-many",
    module: "data",
    title: "merge()'s validate= parameter catches an accidental many-to-many join before it silently inflates row count",
    difficulty: "warmup",
    question: `You join a positions table onto a reference table with pd.merge(positions, ref, on="cusip", how="left") expecting one reference row per position. After a vendor update, the reference table picks up a duplicate cusip (two rows, same identifier, different stale load dates). Your merged DataFrame now has more rows than positions did, and downstream P&L is double-counted. How do you catch this class of bug before it reaches production, rather than after?`,
    thinking: `A left merge you believe is many-to-one silently becomes many-to-many the moment either side has duplicate keys, and pandas will not warn you -- it just fans out every matching combination, so one position row with a duplicated cusip on the reference side becomes two output rows, each looking individually valid. The row-count change is the only symptom, and it's easy to miss if you're not actively comparing input and output row counts on every merge. The fix is to make your assumption about the join an explicit, enforced contract rather than an implicit hope: pd.merge's validate= argument checks the claimed cardinality ("one_to_one", "one_to_many", "many_to_one", "many_to_many") against the actual keys and raises a MergeError immediately if it's violated, turning a silent data-quality bug into a loud, immediate failure at the exact line that caused it.`,
    answer: `Pass validate="many_to_one" (or whichever cardinality you actually intend) to pd.merge -- pandas checks the join keys against that claim and raises a MergeError immediately if either side has unexpected duplicates, instead of silently fanning out rows. This turns an implicit assumption about the join into an enforced contract, catching a duplicated reference-table key at the exact merge call rather than several steps downstream when P&L looks wrong.`,
    python: `import pandas as pd

positions = pd.DataFrame({
    "cusip": ["111111", "222222", "333333"],
    "qty": [100, 200, 150],
})

# vendor update introduced an accidental duplicate cusip
ref = pd.DataFrame({
    "cusip": ["111111", "222222", "222222", "333333"],
    "sector": ["tech", "tech", "tech", "energy"],
    "load_date": ["2026-09-30", "2026-09-29", "2026-09-30", "2026-09-30"],
})

# silent bug: this "succeeds" but fans out the duplicated cusip,
# inflating row count from 3 to 4 with no error anywhere
merged_silent = pd.merge(positions, ref, on="cusip", how="left")
assert len(merged_silent) == 4  # one extra row, double-counts qty downstream

# the fix: declare the cardinality you actually expect and let
# pandas enforce it -- this raises MergeError at the call site
try:
    pd.merge(positions, ref, on="cusip", how="left", validate="many_to_one")
except pd.errors.MergeError as e:
    print("caught bad join:", e)`,
    trap: `Checking "did the merge run without error" instead of "did the merge preserve the row count I expected." A many-to-many fan-out is a perfectly successful merge by pandas' own definition -- it just isn't the join you meant, and nothing short of validate= or an explicit row-count assertion will catch it.`,
    followUp: `What if the duplicate on the reference side is a genuine point-in-time revision (same cusip, two load_dates, both legitimate), not a vendor error? (Then validate="many_to_one" is the wrong contract -- you need to filter to the single correct revision per cusip, e.g. via the latest load_date, before merging, since no cardinality check can distinguish "legitimately two rows" from "erroneously two rows.")`,
  },
  {
    id: "qr-data-20261002-convert-dtypes",
    module: "data",
    title: "convert_dtypes(): one call, several dtype fixes, no guarantees",
    difficulty: "warmup",
    question: `You just loaded a CSV of trade records with read_csv using all default settings. Several numeric columns that should be ints are float64 because of missing values, a boolean-looking column is object dtype holding the strings "True"/"False", and a low-cardinality id column is still generic object. A teammate suggests just calling df.convert_dtypes() and moving on. What does that actually do, and is it safe to blindly apply?`,
    thinking: `convert_dtypes() is pandas trying to guess, per column, the best nullable dtype: int-like columns with NaN become the nullable Int64 extension type instead of float64, genuinely boolean-valued columns become the nullable boolean dtype, and text becomes the newer StringDtype instead of generic object. The appeal is one call fixes several default-dtype annoyances at once. But "guess" is the key word: it infers purely from the values already in that column, not from any schema you intended, so a numeric id column with zero missing values today can end up Int64 while a sibling column that is 99% numeric but has one stray text value stays object -- and that inconsistency is invisible unless you check dtypes explicitly afterward. Treat it as a fast first pass, not a substitute for an explicit schema at the ingestion boundary.`,
    answer: `convert_dtypes() infers, column by column, the best nullable pandas dtype from the data already present: int-with-NaN columns become nullable Int64, true/false-looking columns become nullable boolean, and text becomes StringDtype -- fixing several default-dtype annoyances in one call. It is not a schema: a column with one stray bad value won't convert and stays object, silently, and you only find out by checking dtypes explicitly. Good as a fast first pass over a messy load, not a substitute for declaring dtypes at the read_csv boundary.`,
    python: `import pandas as pd

raw = pd.DataFrame({
    "trade_id": [1, 2, 3, 4],
    "qty":      [100, 200, None, 400],              # missing -> float64 by default
    "is_buy":   ["True", "False", "True", "True"],  # loaded as plain object strings
    "venue":    ["NYSE", "ARCA", "NYSE", "BATS"],
})

conv = raw.convert_dtypes()
print(conv.dtypes)
# trade_id   Int64    (was already clean int64, now nullable)
# qty        Int64    (was float64 -- the NaN no longer forces float)
# is_buy     object   (still object: "True"/"False" are STRINGS, not bools --
#                       convert_dtypes never parses string content, only infers
#                       from dtype-compatible values)
# venue      string   (object -> the newer StringDtype)

# the quiet failure: one bad row keeps a whole column from converting
dirty = pd.DataFrame({"qty": [100, 200, "N/A", 400]})   # one stray string
print(dirty.convert_dtypes().dtypes)   # qty stays object -- no error, no flag`,
    trap: `Assuming is_buy became a real boolean because it looks like one. convert_dtypes only reads dtype-level hints (is this numeric-with-nulls, is this already bool-like) -- it never parses string content, so "True"/"False" strings need an explicit map or astype(bool) after inspection, or they silently stay object and fail any boolean filter downstream.`,
    followUp: `What's the cheap one-line check to confirm convert_dtypes() actually changed what you expected, instead of trusting it ran silently correctly? (Compare df.dtypes before and after, or assert the specific columns you care about hit the dtype you expected -- since a single incompatible value anywhere in a column makes that one column silently stay unconverted.)`,
  },
  {
    id: "qr-data-20261003-align-reindex",
    module: "data",
    title: "DataFrame.align() and the silent reindex when combining frames with different indexes",
    difficulty: "core",
    question: `You have a daily-close Series for 400 tickers and a separate daily-signal Series computed on a slightly different set of names (a few tickers delisted on one side, a couple of extra holidays on the other). You write signal * close directly. What does pandas actually do here, and how do you make sure you know what happened?`,
    thinking: `Arithmetic between two differently-indexed pandas objects is not an error -- it's an implicit outer-join alignment. Pandas unions both indexes first, reindexes each operand onto that union (introducing NaN wherever one side lacks a label), then multiplies elementwise. The subtle part is that the result's index can be LARGER than either input alone, and that happens before you've looked at anything. Recognize that * is really calling align() under the hood with join="outer" by default. Ask what you actually want: an inner join (keep only names and dates both operands cover), a left join pinned to one trusted index, or truly the outer default. Decide explicitly and compare shapes before and after, rather than discovering extra NaN-filled rows several steps downstream.`,
    answer: `Elementwise arithmetic between misaligned pandas objects performs an implicit outer-join alignment first: pandas unions both indexes, reindexes each operand onto that union (NaN wherever one side lacks a label), then multiplies -- so the result's index can be bigger than either input. Call .align() explicitly with the join type you actually want: "inner" to keep only shared labels, "left" to pin to one trusted index. Compare lengths before and after rather than relying on the silent default.`,
    python: `import pandas as pd

close = pd.Series([185.6, 370.9, 96.3], index=["AAPL", "MSFT", "GOOG"])
signal = pd.Series([0.4, -0.2, 0.1, 0.05], index=["AAPL", "MSFT", "TSLA", "GOOG"])
# TSLA is in signal but not close; both share AAPL, MSFT, GOOG

implicit = signal * close
# implicit's index is the UNION {AAPL, MSFT, TSLA, GOOG} -- 4 names, not 3
print(len(implicit), implicit.isna().sum())   # 4, 1 -- TSLA has no close

# be explicit: inner join keeps only names both sides actually cover
sig_i, close_i = signal.align(close, join="inner")
checked = sig_i * close_i
assert len(checked) == len(set(signal.index) & set(close.index))   # 3

# or pin to one trusted index, e.g. the close universe is authoritative
close_l, sig_l = close.align(signal, join="left")
pinned = sig_l * close_l
assert len(pinned) == len(close)   # exactly 3, TSLA never enters the result`,
    trap: `Assuming a NaN in the arithmetic result means "a real missing value in the underlying data" rather than "the union of two indexes produced a combination that never existed." A downstream dropna() then quietly shrinks the sample to the intersection without anyone ever deciding on that intersection on purpose.`,
    followUp: `The signal Series has a duplicate label -- two rows for the same ticker from a vendor-side dupe. What does align() do to the result's length when one operand has duplicate index labels?`,
  },
  {
    id: "qr-data-20261004-kleene-na-boolean-mask",
    module: "data",
    title: "Boolean masks with pd.NA: three-valued Kleene logic, not True/False",
    difficulty: "warmup",
    question: `A trades DataFrame has a nullable "boolean" column is_internal with some pd.NA rows (unmatched counterparty records). You build mask = (df.qty > 0) & (df.is_internal == False) and run df[mask]. What does pandas actually compute when pd.NA meets & or |, and what does indexing with a mask that still contains NA actually do?`,
    thinking: `pd.NA means "unknown," not "missing-treated-as-false." pandas's nullable boolean dtype implements three-valued (Kleene) logic: the unknown value only propagates when it could still swing the answer. True & NA is NA (the other operand could be True or False, so the AND is genuinely undetermined), but False & NA collapses to False (the AND is already False no matter what the unknown side is). Symmetric for OR: True | NA is True, False | NA is NA. The part that actually catches people out is what happens next: using that still-NA-containing mask to index a DataFrame doesn't raise -- pandas quietly treats NA the same as False for selection purposes, exactly as if you'd called mask.fillna(False) yourself, just without telling you that's the decision it made on your behalf.`,
    answer: `pandas's nullable boolean dtype uses three-valued Kleene logic: NA means "unknown," so it only propagates through & / | when the unknown value could still change the result -- True & NA is NA, but False & NA is False since the AND is already decided. Indexing a DataFrame with a mask that still contains NA does not raise -- pandas silently treats NA the same as False and excludes those rows, identical to calling mask.fillna(False) yourself but without any signal that a decision was made for you.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "qty": [100, 50, 200, 75],
    "is_internal": pd.array([False, True, pd.NA, False], dtype="boolean"),
})

mask = (df["qty"] > 0) & (df["is_internal"] == False)
print(mask.tolist())
# [True, False, <NA>, True] -- row 2's unknown is_internal makes the AND unresolved

# no error here -- pandas silently treats the NA row as excluded, same as False
print(df[mask]["qty"].tolist())  # [100, 75] -- row 2 vanished with no warning

# make that choice explicit instead of relying on the silent default
safe_mask = mask.fillna(False)   # unknowns excluded, on purpose this time
print(df[safe_mask]["qty"].tolist())  # [100, 75] -- same result, but now a decision

# the alternative decision -- treat unknown as "keep for review" -- looks identical
# in code shape but changes which rows survive
review_mask = mask.fillna(True)
print(df[review_mask]["qty"].tolist())  # [100, 200, 75]`,
    trap: `Expecting pandas to raise on a mask that still contains NA, the way some other null-handling operations do. It doesn't -- indexing silently resolves NA to "exclude," so a reviewer skimming the code sees df[mask] and has no way to tell, without checking the mask's dtype and values directly, that an unknown-vs-false decision was ever made.`,
    followUp: `If is_internal were plain object dtype holding a mix of True, False, and None instead of the nullable "boolean" dtype, would the same short-circuit-to-False behavior still apply to None & False?`,
  },
  {
    id: "qr-data-20261005-nlargest-vs-sort-head",
    module: "data",
    title: "nlargest/nsmallest vs sort_values().head(): same answer, different cost and tie-breaking",
    difficulty: "warmup",
    question: `A teammate ranks a 3,000-row daily cross-section by a signal column with df.sort_values("score", ascending=False).head(20) to grab the top 20 names. You suggest df.nlargest(20, "score") instead. Is this just a style preference, or does it actually change the result and the cost?`,
    thinking: `Two different things are bundled together here: performance and correctness-of-ties. Performance: sort_values has to fully order all 3,000 rows (O(n log n)) before you throw away everything past row 20, while nlargest only needs a partial selection -- conceptually a bounded heap of size k, costing roughly O(n log k) -- and the gap widens fast as the panel grows and k stays small. Ties matter more than it looks: sort_values's default kind="quicksort" is NOT guaranteed stable, so rows tied on score can come out in an order that isn't simply "original row order," while nlargest's default keep="first" explicitly preserves each tied group's original row order at the cutoff. If you actually want every row tied at the 20th-place score, even past the requested count, neither default gives you that -- you need nlargest's keep="all".`,
    answer: `Both can return the same top-20 set, but they get there differently: sort_values sorts the whole column (O(n log n)) then slices, while nlargest does a partial, heap-based selection in roughly O(n log k), which matters once n is large and k is small. They also handle ties differently -- sort_values's default quicksort isn't guaranteed stable on ties, while nlargest's default keep="first" explicitly preserves original row order among tied scores, and keep="all" returns every tied row at the cutoff even past k.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "ticker": ["A", "B", "C", "D", "E", "F"],
    "score": [5.0, 5.0, 4.0, 5.0, 3.0, 5.0],
})

# sort_values's default kind="quicksort" gives no stability guarantee on ties
sorted_top3 = df.sort_values("score", ascending=False, kind="quicksort").head(3)
print(sorted_top3["ticker"].tolist())

# nlargest's default keep="first" preserves each tied score's original row order
heap_top3 = df.nlargest(3, "score")
print(heap_top3["ticker"].tolist())

# keep="all" returns every row tied at the cutoff, even beyond the requested n=3
print(df.nlargest(3, "score", keep="all")["ticker"].tolist())

# the real payoff shows up at scale: nlargest avoids sorting the whole column
big = pd.DataFrame({"score": range(200_000)})
top20 = big.nlargest(20, "score")   # partial selection, not a full O(n log n) sort`,
    trap: `Assuming sort_values(..., kind="quicksort") preserves original row order on ties the same way a stable sort would -- it doesn't make that guarantee, only kind="mergesort" (or "stable") does. If a downstream process depends on a specific tie-break order, that's an implicit, undocumented dependency on sort_values's default algorithm.`,
    followUp: `If you need the top 20 AND every row tied with the 20th-place score for a fair cutoff in a decile-style bucket, which keep= value do you pass, and what does that do to the returned row count?`,
  },
  {
    id: "qr-data-20261006-merge-validate-param",
    module: "data",
    title: "merge()'s validate param: catching a many-to-many join you didn't intend",
    difficulty: "core",
    question: `You join a trades DataFrame (one row per trade) to a reference table of (ticker, sector) on ticker, expecting a clean many-to-one join -- many trades map to exactly one sector row each. After the merge the trades DataFrame has grown from 10,000 rows to 10,400. What likely happened, and how do you catch this kind of bug before it reaches production, rather than noticing it from a suspicious row count?`,
    thinking: `Merge in pandas doesn't verify the relationship you assume holds between the two keys. "Many-to-one" is an assumption about the data, not something merge enforces by default -- if the reference table actually has duplicate ticker rows (say, a ticker that changed sector mid-year and the table wasn't deduplicated to one row per ticker), every trade for that ticker gets matched against ALL of its duplicate reference rows, silently fanning out into extra rows. A row count that grew by a few hundred out of 10,000 is exactly the kind of change that's easy to miss if you're not specifically checking row counts before and after every merge. The actual guardrail: pass validate="many_to_one" (or whichever relationship you intend) to merge() itself, which raises a MergeError immediately if the reference side has duplicate keys, rather than relying on a human noticing an unexpected row count days or weeks later.`,
    answer: `Likely the reference table has duplicate ticker rows, so each trade matched multiple reference rows and the join silently fanned out past a clean many-to-one match. Row counts before/after a merge are a weak, after-the-fact signal -- the real fix is passing validate="many_to_one" (or the relationship you actually intend) directly to merge(), which raises immediately if the assumption is violated instead of leaving you to notice a few hundred extra rows later.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "trade_id": range(5),
    "ticker": ["AAPL", "MSFT", "AAPL", "GOOG", "MSFT"],
})

# reference table has an accidental duplicate: GOOG appears twice with two
# different sector tags, maybe from a stale mid-year resector that never got cleaned up
sectors = pd.DataFrame({
    "ticker": ["AAPL", "MSFT", "GOOG", "GOOG"],
    "sector": ["Tech", "Tech", "Comm Services", "Tech"],
})

# WRONG: a plain merge silently fans out -- GOOG's one trade becomes two rows
naive = trades.merge(sectors, on="ticker", how="left")
print(len(trades), "->", len(naive))  # 5 -> 6, easy to miss

# RIGHT: validate= raises immediately if the reference side isn't unique per key
try:
    trades.merge(sectors, on="ticker", how="left", validate="many_to_one")
except pd.errors.MergeError as e:
    print("caught:", e)`,
    trap: `Treating a merge's row count as the only signal worth checking, and only after the fact. validate= fails fast at the exact merge call, with the exact offending relationship named in the error, instead of surfacing as a vague downstream discrepancy that could be hours of debugging removed from its actual cause.`,
    followUp: `The reference table's duplicate GOOG rows are a real data issue, not a bug in your join -- the vendor genuinely sent two sector tags for the same ticker. What's the right question to ask before deciding whether to dedupe on first, last, or something else, rather than mechanically picking one?`,
  },
  {
    id: "qr-data-20261007-concat-axis1-misaligned-index",
    module: "data",
    title: "concat(axis=1) aligns on the index, not row position",
    difficulty: "core",
    question: `You're combining two engineered signal matrices for the same universe -- a momentum score DataFrame and a value score DataFrame, each date-indexed -- into one wide feature table with pd.concat([momentum, value], axis=1). The value score lags one day because its vendor publishes after market close. What does concat do here, and what should you check before trusting the result?`,
    thinking: `Axis=1 concat is an outer join on the index, not a positional stack: pandas unions the two DatetimeIndexes and reindexes both frames onto that union, so a date present in one frame but missing in the other becomes a row of NaN in the missing frame's columns -- shapes are forced to agree by invention, not truncation. Since the value feed lags a day, its index sits offset from momentum's, so the union picks up dangling dates at the edges, and any gap or duplicate timestamp in either frame gets silently absorbed the same way instead of raising. Before trusting the result, check two things: did row count exceed either input's own count, and is any column suddenly all-NaN near the edges where the two histories don't overlap. Decide the join on purpose -- inner for shared dates only, or outer with an explicit NaN policy -- rather than letting concat's default choose for you.`,
    answer: `pd.concat(axis=1) unions the two indexes and reindexes both frames onto it, so unmatched dates on either side turn into NaN rows rather than being dropped -- it is an outer join by default, not a stack of equal-length columns. With a one-day lag between feeds, check the row count against each input and scan for all-NaN edges before using the combined table. If you only want overlapping dates, pass join="inner", or reindex both frames onto an explicit master calendar first.`,
    python: `import pandas as pd

momentum = pd.DataFrame(
    {"mom": [0.4, 0.1, -0.2]},
    index=pd.to_datetime(["2026-10-05", "2026-10-06", "2026-10-07"]),
)
# value feed lags one day -- its latest published date is one day behind
value = pd.DataFrame(
    {"val": [1.1, 0.9]},
    index=pd.to_datetime(["2026-10-05", "2026-10-06"]),
)

# default axis=1 concat: OUTER join on the index union, not a positional stack
combined = pd.concat([momentum, value], axis=1)
print(combined)
# 2026-10-07 row exists (from momentum) with val = NaN -- invented, not dropped

# guardrail: row count growing past either input's own count flags a union, not a match
n_in = max(len(momentum), len(value))
if len(combined) > n_in:
    print("index union grew the table -- inspect before trusting it")

# explicit choice 1: only dates BOTH signals actually cover
shared = pd.concat([momentum, value], axis=1, join="inner")

# explicit choice 2: reindex onto one master calendar on purpose,
# so any resulting NaN is a decision, not an accident
master = momentum.index
aligned_value = value.reindex(master)`,
    trap: `Assuming concat with axis=1 behaves like zip -- lining rows up positionally -- because both frames "have the same number of rows most days." It aligns on the INDEX, so two frames of equal length with even slightly different date sets produce silently wrong pairings (or, as here, extra NaN-filled rows), and nothing about the call signature warns you this happened.`,
    followUp: `Instead of two separate frames, you're assembling the feature table from a dict of ten signal frames with slightly different histories. What's the cleaner pattern than ten pairwise concats, and does join order change the result?`,
  },
  {
    id: "qr-data-20261008-pivot-table-dropna-hides-rows",
    module: "data",
    title: "pivot_table's dropna=True default silently drops an all-NaN row or column",
    difficulty: "core",
    question: `You build a sector x date average-return pivot with df.pivot_table(index="date", columns="sector", values="ret"). One sector was newly added to your universe and has no trading data for the first week. A teammate notices that sector's column is just missing from the output entirely, not full of NaN. What setting caused that, and why does it matter?`,
    thinking: `pivot_table's default dropna=True doesn't just drop individual NaN cells -- it drops any row or column of the RESULT that comes back entirely NaN after aggregation. A sector with zero trading names on a given slice of dates produces exactly that: an all-NaN column, which then vanishes from the output shape rather than surviving as a column full of NaN. That's dangerous specifically because it changes the output's SHAPE based on data availability, so a downstream step that reindexes this pivot onto a master sector list will silently get a KeyError or an unexpected extra NaN column depending on direction, and a step that just trusts pivot_table's own columns as "the universe" will quietly treat "no data yet" as "doesn't exist." The fix is either dropna=False to keep the full expected shape, or explicitly reindexing the result's columns against your known universe afterward rather than trusting the pivot's own output as ground truth.`,
    answer: `dropna=True (the default) drops any row or column of the pivoted RESULT that is entirely NaN, not just individual missing cells -- so a sector with no trades yet produces an all-NaN column that disappears from the output shape instead of surviving as NaN. That's a problem because it makes the pivot's shape depend on data availability: anything downstream that trusts pivot_table's own columns as the universe will treat "no data yet" as "doesn't exist." Pass dropna=False to keep the full expected shape, or reindex the result's columns against your known universe explicitly rather than trusting the pivot's own output.`,
    python: `import pandas as pd
import numpy as np

df = pd.DataFrame({
    "date": pd.to_datetime(["2026-10-01", "2026-10-01", "2026-10-02", "2026-10-02"]),
    "sector": ["Tech", "Energy", "Tech", "Energy"],
    # Energy sector has no trades yet (newly added to the universe) -- all NaN
    "ret": [0.01, np.nan, 0.02, np.nan],
})

pivot_default = df.pivot_table(index="date", columns="sector", values="ret")
print(pivot_default.columns.tolist())   # ["Tech"] -- Energy silently dropped

pivot_keep = df.pivot_table(index="date", columns="sector", values="ret", dropna=False)
print(pivot_keep.columns.tolist())      # ["Energy", "Tech"] -- column preserved, full of NaN

# guardrail: compare the pivot's own columns against the EXPECTED universe,
# never trust the pivot's shape as the source of truth for what exists
expected_sectors = sorted(df["sector"].unique())
missing = set(expected_sectors) - set(pivot_default.columns)
if missing:
    print("dropna silently removed:", missing)`,
    trap: `Assuming a pivot_table's output columns ARE the universe for that period, so any code that loops over pivot_default.columns to compute, say, a sector dispersion statistic quietly skips sectors that exist but haven't traded yet -- producing a dispersion number computed over fewer sectors than intended, with no error or warning anywhere.`,
    followUp: `You switch to dropna=False to keep every expected sector column. Now some cells are legitimately NaN (no data) while you also want to represent "this sector traded flat, zero return" as a real zero. How do you keep those two meanings from collapsing into each other downstream?`,
  },
  {
    id: "qr-data-20261009-groupby-resample-multiindex",
    module: "data",
    title: "groupby().resample() on a panel produces an extra index level that breaks a plain reset_index",
    difficulty: "core",
    question: `You have a long panel of trades indexed by a DatetimeIndex, with a "ticker" column, and you want each ticker's daily OHLC bars. You run df.groupby("ticker").resample("1D")["price"].ohlc() and then call .reset_index() to flatten it before merging onto another daily table. The merge comes back with far fewer matching rows than expected. What happened to the index, and how do you fix the merge?`,
    thinking: `groupby().resample() stacks two grouping operations into the result's index: the groupby key becomes the OUTER index level and the resample buckets become the INNER level, producing a MultiIndex of (ticker, date) rather than a single date index. reset_index() does flatten it into columns, but the date level typically has no NAME of its own coming out of this chain, so pandas falls back to a positional placeholder like "level_1" instead of "date" -- it's not that the data is wrong, it's that the join key you assumed existed isn't the column name you think it is. A merge built around a hardcoded "date" column then finds almost nothing to match on, and because the merge itself doesn't error, it looks like a data problem rather than a naming one. Before merging after any resample, always print .columns and .dtypes right after reset_index() instead of trusting the shape by habit.`,
    answer: `groupby().resample() returns a MultiIndex with the groupby key as the outer level and the resample bucket as the inner level, not a single date index. reset_index() flattens both levels into columns, but the date level usually has no name coming out of that chain, so pandas falls back to a placeholder like "level_1" instead of "date" -- a merge key hardcoded to "date" then matches almost nothing, with no error anywhere to flag it. Always inspect .columns and .dtypes right after reset_index(), and explicitly name the index levels before flattening rather than assuming the shape.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "ticker": ["AAPL", "AAPL", "MSFT", "MSFT"],
    "price": [190.0, 191.5, 410.0, 408.0],
}, index=pd.to_datetime(
    ["2026-10-06 09:31", "2026-10-06 15:59",
     "2026-10-06 09:32", "2026-10-06 15:58"]
))

# groupby + resample: ticker becomes the OUTER index level,
# the resample bucket becomes the INNER, unnamed level
bars = trades.groupby("ticker").resample("1D")["price"].ohlc()
print(bars.index.names)   # FrozenList(['ticker', None]) -- date level unnamed

flat = bars.reset_index()
print(flat.columns.tolist())
# ['ticker', 'level_1', 'open', 'high', 'low', 'close'] -- NOT 'date'
# a merge key built assuming a 'date' column finds nothing to join on

# fix: name both levels explicitly before flattening
bars.index = bars.index.set_names(["ticker", "date"])
flat_fixed = bars.reset_index()
print(flat_fixed.columns.tolist())   # ['ticker', 'date', 'open', 'high', 'low', 'close']`,
    trap: `Assuming reset_index() after any resample always produces a column literally named "date". The column name comes from the DatetimeIndex's own .name attribute, which is None by default after a groupby().resample() chain, so pandas falls back to the positional "level_1" placeholder -- a merge key hardcoded to "date" doesn't raise an error, it just finds zero or very few matches and looks like a data problem instead of a naming one.`,
    followUp: `If you instead ran df.set_index("date").groupby("ticker").resample("1D"), does the date level come out named correctly this time, and why does starting from an already-named index change the outcome?`,
  },
  {
    id: "qr-data-20261010-wide-to-long-multiple-stubnames",
    module: "data",
    title: "wide_to_long for multiple prefixed value columns",
    difficulty: "core",
    question: `You receive a quarterly fundamentals file where each ticker has columns revenue_q1, revenue_q2, revenue_q3, revenue_q4, eps_q1, eps_q2, eps_q3, eps_q4 -- one row per ticker, four quarters of two different fields jammed into the column names. You need one row per (ticker, quarter) with separate revenue and eps columns. melt alone turns every one of those 8 columns into its own row, mixing revenue and eps together in one value column. What's the right tool, and how do you set it up?`,
    thinking: `melt treats every non-id column as equivalent, so it can't tell revenue_q1 and eps_q1 belong to the same quarter -- you'd get one undifferentiated value column holding both fields stacked on top of each other, needing a second pass to split them back apart. wide_to_long exists for exactly this shape: columns that share a prefix (the "stubname") followed by a shared suffix. Give it the list of stubnames plus a row identifier and a separator, and it reshapes each stubname into its own value column while using the shared suffix as the new quarter identifier -- one reshape that never conflates the two prefixes, because it groups columns by stubname before it ever touches rows. The gotcha: it needs an explicit id column so it knows which rows belong to the same entity, and the separator between stubname and suffix must match exactly or none of the columns are recognized as belonging to any stubname at all.`,
    answer: `Use pd.wide_to_long, not melt: pass stubnames=["revenue", "eps"], i="ticker" as the row identifier, j="quarter" as the name for the new suffix-derived column, and sep="_q" to match the separator in the column names. It reshapes each stubname into its own output column while using the shared suffix to build the new quarter index, so revenue and eps never get mixed into one undifferentiated value column the way a plain melt would.`,
    python: `import pandas as pd

# vendor shape: one row per ticker, 4 quarters x 2 fields jammed into column names
wide = pd.DataFrame({
    "ticker": ["AAPL", "MSFT"],
    "revenue_q1": [90.0, 52.0], "revenue_q2": [94.0, 56.0],
    "revenue_q3": [89.0, 55.0], "revenue_q4": [96.0, 58.0],
    "eps_q1": [1.5, 2.1], "eps_q2": [1.6, 2.2],
    "eps_q3": [1.4, 2.0], "eps_q4": [1.7, 2.3],
})

# melt would dump revenue_q1 and eps_q1 into ONE undifferentiated value column --
# wide_to_long instead keeps each stubname as its OWN output column
long = pd.wide_to_long(
    wide,
    stubnames=["revenue", "eps"],   # the two fields sharing a prefix pattern
    i="ticker",                      # row identifier -- required, ties rows together
    j="quarter",                     # name for the new column built from the suffix
    sep="_q",                        # separator between stubname and suffix
    # suffix defaults to matching digits, which covers "1".."4" here
).reset_index()

print(long.columns.tolist())
# ['ticker', 'quarter', 'revenue', 'eps']
print(len(long))   # 2 tickers x 4 quarters = 8 rows, revenue and eps stayed separate`,
    trap: `Forgetting that sep defaults to an empty string, so without sep="_q" pandas looks for each stubname immediately followed by its suffix with nothing in between -- "revenue_q1" doesn't match the bare stubname "revenue" at all, and the column is silently left out of the reshape rather than raising an error.`,
    followUp: `One ticker is missing its q4 columns entirely (a ragged panel from a late IPO). What does wide_to_long do with that ticker's row, and is the result still safe to concatenate with a fully-populated ticker's output?`,
  },
  {
    id: "qr-data-20261011-concat-keys-tagging",
    module: "data",
    title: "pd.concat(keys=...) to tag multiple vendor sources without a manual column",
    difficulty: "warmup",
    question: `You're combining daily closes from three vendors (A, B, C) into one DataFrame for a reconciliation study, and you want every row traceable to its source vendor without manually adding a "vendor" column to each frame first. A teammate suggests pd.concat([a, b, c], keys=["A","B","C"]). What does keys= actually do, and what should you check before using it downstream?`,
    thinking: `keys= doesn't add a column at all -- it adds an EXTRA OUTER LEVEL to the result's index, so you get a MultiIndex of (vendor, original_index) rather than a plain column you could groupby directly. That's a real win for provenance (no risk of a "vendor" string typo diverging from reality) but it changes how you interact with the result: selecting one vendor's rows is .xs("A", level=0) or index-based selection, and anything treating the frame as flat (a merge expecting a plain index, a plot reading the index directly) will break until you flatten it back out. Before trusting it downstream, check whether any later step assumes a simple index -- it needs an explicit reset_index() with names supplied, or the new level silently participates as if it were still the original index.`,
    answer: `pd.concat(keys=...) doesn't create a vendor column -- it adds an extra outer level to the index, producing a MultiIndex of (vendor, original_index). That's good for provenance but changes access patterns: pulling one vendor's data needs .xs() or index selection, not a column filter, and any later step assuming a flat index (a merge on date, a plot) needs an explicit reset_index() with names supplied first, or it silently treats the new level as part of the original index.`,
    python: `import pandas as pd

a = pd.DataFrame({"date": pd.to_datetime(["2026-10-09", "2026-10-10"]), "close": [185.0, 186.0]})
b = pd.DataFrame({"date": pd.to_datetime(["2026-10-09", "2026-10-10"]), "close": [185.1, 186.2]})

# keys= adds an OUTER index level -- not a column
combined = pd.concat([a, b], keys=["vendorA", "vendorB"])
print(combined.index.names)   # FrozenList([None, None]) -- unnamed by default

# selecting one vendor's rows: index-based, not a column filter
only_a = combined.xs("vendorA", level=0)

# to merge on date downstream, flatten AND name the levels explicitly
flat = combined.reset_index(level=0, names="vendor")   # pandas>=1.5 names= kwarg
print(flat.columns.tolist())   # ['vendor', 'date', 'close']`,
    trap: `Calling reset_index() with no arguments on the concatenated frame and assuming the new column is named something sensible like "vendor". Without names=, pandas emits "level_0" for the unnamed outer level -- a downstream groupby("vendor") then raises a plain KeyError, not a silent wrong answer, but only because the column literally isn't there.`,
  },
  {
    id: "qr-data-20261012-epoch-timestamp-units",
    module: "data",
    title: "Parsing mixed epoch-timestamp units (seconds vs milliseconds vs nanoseconds)",
    difficulty: "warmup",
    question: `A vendor's tick file has a column called ts that is just a plain integer -- no units documented. Some values look like 1760200800 (10 digits) and some look like 1760200800123 (13 digits). Your teammate wants to run pd.to_datetime(df["ts"]) and move on. What's actually going on, and how do you parse it correctly?`,
    thinking: `Ten digits is the giveaway: a Unix epoch in whole SECONDS lands around 1.76 billion right now, which is exactly ten digits, while the same instant in MILLISECONDS picks up three more digits to land at thirteen. pd.to_datetime with no unit= assumes nanoseconds by default for a bare integer, so blindly calling it on either column gives you a timestamp decades in the past -- not an error, just silently wrong, because every integer is technically a valid nanosecond count. The fix is to pass unit= explicitly matching what you've diagnosed from digit count (s for ten digits, ms for thirteen), and if a single column genuinely mixes both widths, split on digit count first and convert each group separately before recombining. Always sanity-check the result against one known date, not just that it parsed without raising.`,
    answer: `Bare integer timestamps default to nanoseconds in pd.to_datetime, so a plain unix-seconds or unix-ms column parses without error but lands decades off. Ten digits means seconds, thirteen means milliseconds, right now. Diagnose which by digit count, then pass unit="s" or unit="ms" explicitly; if a column mixes both, split by digit count, convert each group with its own unit, and recombine. Sanity-check against one known date before trusting the whole column.`,
    python: `import pandas as pd

raw = pd.Series([1760200800, 1760200800123, 1760200801])
# digit count tells you the unit: 10 digits ~ seconds, 13 digits ~ milliseconds
is_ms = raw.abs() >= 10**12   # cheap width check, avoids assuming one unit for the whole column

parsed = pd.Series(index=raw.index, dtype="datetime64[ns]")
parsed[is_ms] = pd.to_datetime(raw[is_ms], unit="ms")
parsed[~is_ms] = pd.to_datetime(raw[~is_ms], unit="s")

print(parsed)

# WRONG way, silently: pd.to_datetime(raw) with no unit= treats every
# integer as nanoseconds and lands you somewhere in 1970, not today`,
    trap: `Calling pd.to_datetime(df["ts"]) with no unit= and no error being raised -- every integer is a technically valid nanosecond count, so the column parses "successfully" into dates around January 1970, and nothing downstream complains until a join against a real calendar comes up empty.`,
    followUp: `The vendor later adds a third format: a 10-digit integer that's actually seconds since a custom, non-1970 epoch, used by one legacy feed. How would you detect that case without being told about it upfront?`,
  },
  {
    id: "qr-data-20261013-map-dict-missing-key",
    module: "data",
    title: "Series.map with a dict vs a Series: the silent NaN when a key is missing",
    difficulty: "warmup",
    question: `You're mapping a column of three-letter sector codes to full sector names using a Python dict via df["sector_name"] = df["sector_code"].map(sector_dict). A few rows come back NaN. What's happening, and how do you catch it before it ships?`,
    thinking: `map() with a dict (or a Series used as a lookup) does an implicit left join against the dict's keys: any code not present as a key becomes NaN, silently, with no warning or error, exactly like a missing key would behave in a dict-get-with-default-None. This is deliberate dict-like behavior, not a bug, but it means a typo in the mapping ("TEC" vs "TECH"), a sector you haven't added yet, or a new code the vendor introduced all look identical: a quiet NaN. You should never trust a one-off eyeball check; compare the set of codes in your data against the set of keys in your dict, and treat any code present in the data but absent from the dict as something to explicitly handle before merging.`,
    answer: `map() does a dict-style lookup: any value not found as a key becomes NaN with no error, so typos and genuinely new codes both show up identically. Catch it by diffing the set of codes actually in the column against the dict's key set before mapping, not by scanning the output afterward, and decide explicitly what unmapped codes should become (drop, flag, or a fallback).`,
    python: `import pandas as pd

sector_dict = {"TEC": "Technology", "FIN": "Financials", "HLT": "Healthcare"}
codes = pd.Series(["TEC", "FIN", "ENR", "TEC"])  # "ENR" (Energy) isn't in the dict yet

mapped = codes.map(sector_dict)
print(mapped.tolist())  # ['Technology', 'Financials', nan, 'Technology']

# catch unmapped codes BEFORE they silently become NaN downstream
missing_codes = set(codes) - set(sector_dict)
if missing_codes:
    raise ValueError("Unmapped sector codes: " + str(sorted(missing_codes)))`,
    trap: `Confusing map()'s dict-lookup NaN with a "real" missing value already present in the source data. Downstream code that does fillna("Unknown") to patch genuine gaps will quietly also paper over a mapping bug, since both produce the identical NaN.`,
    followUp: `How would you handle the case where sector_dict itself has a key mapped to None on purpose (meaning "known to have no sector"), distinct from a code that's simply missing from the dict?`,
  },
  {
    id: "qr-data-20261014-groupby-filter-drop-groups",
    module: "data",
    title: "groupby().filter(): dropping whole groups that fail a group-level condition",
    difficulty: "core",
    question: `You have a panel of daily trades keyed by ticker, and you want to keep only tickers that traded on at least 200 of the last 252 days -- drop every row for any ticker that doesn't clear that bar, not just the thin days themselves. A teammate writes a mask on individual rows with df["n_trades"] > 0. Why is that the wrong tool, and what should they use instead?`,
    thinking: `A row-level mask can only decide row by row, so it can filter out individual thin days but has no way to express "this whole ticker, across its entire history, doesn't qualify" -- that's a property of the GROUP, not of any single row. What you need is groupby().filter(), which runs a function once per group that returns a single True/False, and keeps or drops every row in that group based on the result. It's easy to confuse with groupby().transform(), which also runs per group but broadcasts a value back to every row's original shape (same length as input) rather than deciding inclusion -- transform can't drop rows at all. Reach for filter() specifically when the decision is "keep this whole group or not," and transform() when you need a per-group statistic attached to every row.`,
    answer: `A row mask can only judge one row at a time, so it can't express a group-level rule like "drop this ticker entirely if it traded fewer than 200 days total." groupby("ticker").filter(func) runs func once per group, where func returns one True/False for the whole group, and keeps or drops every row in that group accordingly. Don't confuse it with transform(), which also runs per group but broadcasts a same-length result back onto every row instead of deciding inclusion.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "ticker": ["AAA"] * 210 + ["BBB"] * 150,
    "date": pd.date_range("2025-01-01", periods=360, freq="D"),
    "n_trades": [1] * 210 + [0] * 150,  # AAA trades every day in its slice, BBB never does
})

# filter() decides INCLUSION per whole group -- func returns one bool per group
active_tickers = trades.groupby("ticker").filter(
    lambda g: g["n_trades"].sum() >= 200
)
print(active_tickers["ticker"].unique())  # ['AAA'] -- BBB's rows are gone entirely

# contrast: transform() broadcasts a per-group stat onto every row, same shape as input
trades["ticker_total_trades"] = trades.groupby("ticker")["n_trades"].transform("sum")
print(trades["ticker_total_trades"].unique())  # [210, 150] -- BBB's rows are still there`,
    trap: `Writing a row-level mask like df[df["n_trades"] > 0] and believing it accomplishes the same thing. It silently drops individual thin days from every ticker -- including good ones -- while leaving a handful of scattered rows behind for a ticker that should have been excluded entirely, rather than removing that ticker's footprint from the panel.`,
    followUp: `filter() calls its function once per group using Python-level loops under the hood, not a vectorized C path. For a panel with 5,000 tickers, how would you reframe this same "keep if total >= 200" rule using transform() plus a boolean mask to avoid that per-group Python overhead?`,
  },
  {
    id: "qr-data-20261015-merge-ordered-sparse-fill",
    module: "data",
    title: "merge_ordered for combining a dense series with a sparse one",
    difficulty: "core",
    question: `You have two data sources for the same instrument: a daily closing-price series from your pricing vendor, and a much sparser quarterly-updated shares-outstanding series. You need one row per trading day with both price and the latest known shares outstanding carried forward, but a plain merge on date drops every day the shares table didn't update. What's the right tool, and what's the gotcha around how far it carries a value forward?`,
    thinking: `A plain inner merge on date keeps only rows where BOTH tables have an exact key match, so a sparse quarterly table wipes out almost the whole calendar. merge_ordered is built for exactly this: it outer-joins on the key, keeps everything sorted, and can forward-fill every non-key column in one call -- convenient when you only have one sparse series to carry forward. The catch is that fill_method applies uniformly to every non-key column, which gets dangerous fast with several sparse series of different staleness tolerances sitting side by side. merge_asof with direction="backward" is the more explicit, safer tool when staleness itself matters, because its tolerance parameter lets you cap how old a carried-forward match is allowed to be before it becomes NaN instead of silently ancient.`,
    answer: `pd.merge_ordered(prices, shares, on="date", fill_method="ffill") outer-joins both series on date, keeps sort order, and forward-fills the sparse column in one call -- but that fill_method applies to every non-key column equally, with no cap on staleness. merge_asof(..., direction="backward", tolerance=...) is the safer choice when you need to bound how old a carried-forward value is allowed to be before it should become NaN instead of quietly stale.`,
    python: `import pandas as pd

prices = pd.DataFrame({
    "date": pd.to_datetime(["2024-01-02", "2024-01-03", "2024-01-04", "2024-01-05"]),
    "close": [185.6, 184.2, 186.0, 187.3],
})
shares = pd.DataFrame({
    "date": pd.to_datetime(["2024-01-02", "2024-01-04"]),
    "shares_out": [15.4e9, 15.3e9],   # only updates when a filing lands
})

# merge_ordered: outer-joins on the key, keeps sort order, THEN can forward-fill
# every non-key column in one call -- fine for one sparse series, risky for several
combined = pd.merge_ordered(prices, shares, on="date", fill_method="ffill")
print(combined)

# merge_asof is the safer tool when staleness itself matters: direction="backward"
# means "use the most recent shares_out AT OR BEFORE this date" -- the PIT-correct
# rule -- and tolerance caps how old that match may be before it drops to NaN
safe = pd.merge_asof(
    prices.sort_values("date"), shares.sort_values("date"),
    on="date", direction="backward", tolerance=pd.Timedelta("95D"),
)
print(safe)`,
    trap: `Reaching for a plain pd.merge on date and being surprised every day the shares table didn't update vanishes from the result. An inner merge on a sparse key silently throws away every row without an exact match -- it doesn't fill gaps, it deletes them.`,
    followUp: `The shares series goes quiet for 400 days (the exchange halts the name, then it delists). What does tolerance=pd.Timedelta("95D") do to those later rows, and why is that resulting NaN far safer than a 400-day-old carried-forward number?`,
  },
  {
    id: "qr-data-20261016-merge-suffixes-duplicate-columns",
    module: "data",
    title: "merge()'s suffixes= parameter: resolving duplicate column names instead of silently getting _x/_y",
    difficulty: "core",
    question: `You merge a primary price table with a secondary vendor's corrective-adjustment table on (ticker, date). Both tables happen to have a "volume" column with different values, and the merge silently produces volume_x and volume_y instead of raising any error. What is actually happening, and how do you make the intent explicit instead of letting pandas guess?`,
    thinking: `pandas' merge() appends default suffixes ("_x", "_y") to any non-key column name that appears in both frames -- this is intentional disambiguation, not an error, so nothing warns you that a collision even happened. The habit that catches this before it becomes a bug: before merging, explicitly inspect the intersection of each frame's columns outside the join keys, so any collision is something you decided about rather than something pandas decided for you. Then pass suffixes=("_primary", "_secondary") (or rename/drop one side's column first) naming WHICH vendor each one is, so a teammate six months later reading volume_primary immediately knows which table it came from, instead of guessing whether _x meant "left" or "first" or something else entirely.`,
    answer: `merge() silently appends its default suffixes, _x and _y, to any overlapping non-key column name -- it's automatic disambiguation, not an error, so a real collision can slip by unnoticed. Check the column intersection outside your join keys before merging, then pass an explicit suffixes=("_primary", "_secondary") naming which vendor is which, so downstream code can't accidentally select the wrong table's volume by an unqualified or mis-remembered column name.`,
    python: `import pandas as pd

primary = pd.DataFrame({
    "ticker": ["AAPL", "MSFT"], "date": ["2026-01-02", "2026-01-02"],
    "volume": [58_000_000, 22_000_000],
})
secondary = pd.DataFrame({
    "ticker": ["AAPL", "MSFT"], "date": ["2026-01-02", "2026-01-02"],
    "volume": [57_900_000, 22_050_000],   # vendor's own (slightly different) count
})

# check BEFORE merging -- which non-key columns actually collide?
join_keys = {"ticker", "date"}
collisions = (set(primary.columns) & set(secondary.columns)) - join_keys
print("colliding columns:", collisions)   # {'volume'}

# name the collision explicitly instead of accepting default _x/_y
merged = primary.merge(
    secondary, on=["ticker", "date"], suffixes=("_primary", "_vendor2"),
)
print(merged.columns.tolist())
# ['ticker', 'date', 'volume_primary', 'volume_vendor2'] -- provenance is unambiguous`,
    trap: `Leaving the default suffixes in place, then a later refactor does df["volume"] and gets a KeyError (only volume_x/volume_y exist) -- or worse, picks volume_y assuming it must be the primary source, when the join order made it the secondary vendor's column instead.`,
    followUp: `You now need to merge three vendor tables pairwise, one after another. How do you keep column provenance unambiguous across a chain of merges, instead of ending up with volume_x_y type names?`,
  },
  {
    id: "qr-data-20261017-explode-list-valued-column",
    module: "data",
    title: "DataFrame.explode() for unnesting a list-valued column",
    difficulty: "warmup",
    question: `A corporate-actions feed gives you one row per announcement, but the affected_tickers column holds a list like ["AAPL", "AAPL.B"] when one announcement covers multiple share classes. You need one row per (announcement, ticker) pair to join against your price table. How do you do this without writing a Python loop?`,
    thinking: `Think of explode() as the inverse of groupby-then-aggregate-into-a-list: it takes one row holding a list (or array-like) in a column and produces one row per list element, copying every other column's value unchanged, while repeating that row's original index for each new row. That repeated index is actually useful -- it tells you which original announcement each exploded row came from, so you can still group back on it later. The trap to watch for: explode() only unnests ONE column at a time, so if you have two parallel list columns that need to line up element-by-element, exploding them separately will produce every combination (a cross product), not the paired rows you want.`,
    answer: `DataFrame.explode("affected_tickers") turns each list element into its own row, duplicating every other column and carrying over the original row's index so you can still trace each exploded row back to its source announcement. For a single list column this is a one-liner; call reset_index(drop=True) afterward if you don't need to trace back to the original row.`,
    python: `import pandas as pd

announcements = pd.DataFrame({
    "date": ["2026-03-01", "2026-03-02"],
    "affected_tickers": [["AAPL", "AAPL.B"], ["MSFT"]],
    "action": ["special_dividend", "buyback"],
})

# explode() unnests the list column: one row per ticker, other columns copied,
# and the original row's index repeats so you can trace back to the source row
exploded = announcements.explode("affected_tickers", ignore_index=False)
exploded = exploded.rename(columns={"affected_tickers": "ticker"})
print(exploded)
#         date  ticker            action
# 0  2026-03-01    AAPL  special_dividend
# 0  2026-03-01  AAPL.B  special_dividend
# 1  2026-03-02    MSFT           buyback

prices = pd.DataFrame({
    "date": ["2026-03-01", "2026-03-01", "2026-03-02"],
    "ticker": ["AAPL", "AAPL.B", "MSFT"],
    "close": [172.5, 171.9, 410.2],
})
priced = exploded.merge(prices, on=["date", "ticker"], how="left")
print(priced[["date", "ticker", "close"]])`,
    trap: `Exploding two parallel list columns separately produces their cross product, not element-wise pairs -- if affected_tickers and allocation_ratios are two lists that must line up by position, zip them into a single list-of-tuples column first, explode that one column, then split the tuple back into two columns.`,
    followUp: `Your affected_tickers list sometimes contains an empty list (an announcement that turned out to affect nobody). What does explode() do with an empty list, and does that silently drop the announcement entirely from your joined output?`,
  },
  {
    id: "qr-data-20261018-crosstab-vs-groupby-unstack",
    module: "data",
    title: "pd.crosstab vs groupby().size().unstack() for a two-way count table",
    difficulty: "warmup",
    question: `You want a quick table of how many trades fall into each (exchange, trade_type) combination, to sanity-check a new SIP feed before building anything on it. What's the fastest way to get that two-way count table in pandas, and is there a difference between reaching for pd.crosstab versus groupby().size().unstack()?`,
    thinking: `For a quick two-way frequency table, pd.crosstab(df.exchange, df.trade_type) and df.groupby(["exchange","trade_type"]).size().unstack(fill_value=0) land on the same numbers, but crosstab is the more direct tool: it's purpose-built for one or two categorical columns and defaults to filling missing combinations with 0, not NaN, so you don't forget a fillna step. groupby().size().unstack() is really a general reshape operation you're repurposing for counting -- more useful once you need more than two dimensions, a non-count aggregation, or want to chain more groupby machinery (named aggregation, custom functions) onto the same pipeline. Reach for crosstab first when the question really is "how many of each combination", and fall back to groupby when you need it to also compute a mean, a custom stat, or combine with other transformations in the same chain. Either way, check margins=True (crosstab) or an explicit sum before trusting the sanity check.`,
    answer: `Both give identical counts. pd.crosstab(a, b) is the more direct tool for a pure two-way count table -- it defaults missing combinations to 0 instead of NaN and supports margins=True for row/column totals in one call. groupby(["a","b"]).size().unstack() is a general reshape you're repurposing for counting; prefer it only when you're about to chain on another aggregation or need more than two grouping dimensions.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "exchange": ["NYSE", "NASDAQ", "NYSE", "ARCA", "NASDAQ", "NYSE"],
    "trade_type": ["regular", "odd_lot", "regular", "regular", "regular", "odd_lot"],
})

# purpose-built for a two-way count table -- fills missing combos with 0,
# and margins=True adds row/column totals in the same call
counts_crosstab = pd.crosstab(trades["exchange"], trades["trade_type"], margins=True)

# the general-purpose equivalent: a groupby reshaped wide. Needs an explicit
# fill_value or missing combinations come back as NaN, not 0
counts_groupby = (
    trades.groupby(["exchange", "trade_type"]).size().unstack(fill_value=0)
)

print(counts_crosstab)
print(counts_groupby)`,
    trap: `Forgetting fill_value=0 on the groupby().unstack() path -- any (exchange, trade_type) combination that never occurred comes back as NaN, not 0, and a later .sum() or comparison against crosstab's output silently disagrees.`,
    followUp: `You need the SAME table but weighted by trade size (shares), not raw counts. Which of the two approaches extends more naturally to that, and what argument or aggregation changes?`,
  },
  {
    id: "qr-data-20261019-combine-first-secondary-vendor",
    module: "data",
    title: "combine_first() to backfill a primary vendor's gaps from a secondary source",
    difficulty: "warmup",
    question: `Two vendors cover the same universe of daily closing prices. Vendor A is your primary feed but has occasional missing days from feed outages; Vendor B is a cheaper backup that's less reliable overall but happens to have data on exactly the days Vendor A is missing. How do you build one "best available" price series that prefers A everywhere A has data, and only falls back to B where A is missing?`,
    thinking: `This is exactly what combine_first was built for: it's a coalesce operation, not a merge -- for each position, it keeps the FIRST series' value if that value is present, and only reaches for the SECOND series' value at positions where the first is NaN. It aligns both inputs on their shared index first, so unlike a plain merge you don't need a join key to think about. The thing to actually verify before trusting the output: combine_first doesn't tell you WHICH source each final value came from, so if you ever need to audit "was this day's price primary or backup," build that provenance flag yourself before combining, not after.`,
    answer: `pandas' combine_first does exactly this: result = vendor_a.combine_first(vendor_b) keeps vendor_a's value at every position where it's non-null, and only takes vendor_b's value where vendor_a is NaN. It aligns on the index automatically, so no explicit join key is needed. The one thing it doesn't give you for free is provenance -- track which days were backfilled with a separate boolean mask computed before combining, since combine_first itself won't label its output by source.`,
    python: `import pandas as pd
import numpy as np

dates = pd.date_range("2026-03-02", periods=5, freq="B")

vendor_a = pd.Series([101.2, np.nan, 103.4, np.nan, 105.0], index=dates, name="price")
vendor_b = pd.Series([101.1, 102.0, 103.5, 104.1, 104.9], index=dates, name="price")

# track provenance BEFORE combining -- combine_first itself won't tell you this
backfilled_from_b = vendor_a.isna()

# coalesce: keep vendor_a wherever present, fall back to vendor_b only where NaN
best_price = vendor_a.combine_first(vendor_b)

print(pd.DataFrame({"price": best_price, "from_backup": backfilled_from_b}))`,
    trap: `combine_first only treats actual NaN as "missing" -- if vendor A sometimes encodes a bad read as a sentinel value (0, -1, or a repeated stale price) instead of a true NaN, combine_first sees a perfectly valid-looking number and never reaches for vendor B at all; sentinel values need to be converted to real NaN first, or combine_first will confidently keep the bad primary value.`,
    followUp: `Vendor B's price for one overlap day is a stale same-as-yesterday repeat rather than a real quote, but Vendor A's is genuinely missing that day. Does combine_first know the difference, and what upstream check would catch this before it ever reaches combine_first?`,
  },
  {
    id: "qr-data-20261020-multiindex-from-product-skeleton",
    module: "data",
    title: "MultiIndex.from_product to build a complete (ticker, date) skeleton before reindexing a sparse panel",
    difficulty: "core",
    question: `You have a ticker-date panel where not every ticker has a row for every date (some tickers listed later, some had trading halts). Before computing rolling features, you want every ticker to have a row for every date in your date range, with NaN where data is missing. A plain df.set_index(["ticker","date"]) doesn't give you that. What's the right tool and the subtle trap in how you'd reindex onto it?`,
    thinking: `reindex requires the full target index handed to it explicitly -- pandas won't invent missing combinations for you. MultiIndex.from_product([tickers, dates]) builds the complete cartesian product of every ticker with every date in one call, independent of what actually exists in your data. Then .reindex(full_index) inserts NaN rows for every combination that didn't exist originally. The trap: this creates a "ticker was always listed, just missing" shape even for a ticker's pre-listing or post-delisting period, where NaN isn't "missing data" but "this combination of ticker and date literally shouldn't exist." If downstream code treats all NaN uniformly, a forward-fill or rolling window can carelessly extend a ticker's last real price into dates after it delisted, manufacturing fake pre/post data for a name that was never actually tradeable then.`,
    answer: `Use pd.MultiIndex.from_product([tickers, dates]) to build the full cartesian grid, then df.set_index(["ticker","date"]).reindex(full_index) to insert NaN for every missing combination. The trap: reindexing this way treats "ticker didn't exist yet" identically to "data temporarily missing," so a careless forward-fill afterward can manufacture fake pre-listing or post-delisting prices. Mask each ticker to its own actual listed-date range before any fill, rather than filling the whole reindexed grid uniformly.`,
    python: `import pandas as pd

panel = pd.DataFrame({
    "ticker": ["AAA", "AAA", "BBB"],
    "date": pd.to_datetime(["2026-01-02", "2026-01-03", "2026-01-03"]),
    "close": [10.1, 10.3, 50.0],   # BBB only listed starting 2026-01-03
})

tickers = panel["ticker"].unique()
dates = pd.date_range("2026-01-02", "2026-01-05", freq="B")

# full cartesian grid -- every ticker paired with every date, regardless of
# whether that combination exists in the source data at all
full_index = pd.MultiIndex.from_product([tickers, dates], names=["ticker", "date"])
reindexed = panel.set_index(["ticker", "date"]).reindex(full_index)

print(reindexed)
# BBB now has NaN rows for 2026-01-02 -- but that's not "missing," BBB simply
# didn't exist yet. A blanket ffill() here would invent a pre-listing price.`,
    trap: `Running .ffill() (or any fill) across the whole reindexed grid without first checking each ticker's real listed-date range -- a blanket fill treats "this combination never existed" identically to "data temporarily missing," quietly inventing pre-listing or post-delisting prices for names that were never tradeable on those dates.`,
    followUp: `A ticker gets delisted mid-sample, then a different company later reuses the exact same ticker symbol. Does a single reindexed (ticker, date) grid even have a way to represent that as two separate instruments, or does it conflate them into one continuous history?`,
  },
  {
    id: "qr-data-20261021-row-boolean-series-nulls-every-column",
    module: "data",
    title: "A row-level boolean Series silently nulls every column, not just the one you meant, in a bare df[mask] = value assignment",
    difficulty: "core",
    question: `You want to null out the price column where it's negative: df[df["price"] < 0] = np.nan. Running this on a DataFrame with columns price, volume, and ticker, you discover volume and ticker got nulled on those same rows too -- including ticker, a string column, turning into NaN. What actually happened, and what's the one-line fix?`,
    thinking: `df["price"] < 0 is a 1-D boolean Series with one True/False per ROW, not a cell-level mask shaped like the whole frame. Indexing a DataFrame with a row-aligned boolean Series and assigning a scalar, df[row_mask] = value, is row SELECTION: it sets every column on the matching rows to that value, the same as df.loc[row_mask, :] = value would. It is only cell-level selection when the condition itself is a 2-D boolean DataFrame the same shape as df, where each column has its own True/False per row. The fix is to scope the assignment down to the one column you actually mean, either with .loc naming both the row condition and the column, or with .where so the column's own Series does the filtering on itself rather than the whole frame.`,
    answer: `df["price"] < 0 is a per-row boolean Series, so df[mask] = np.nan nulls every column on the matching rows -- it's row selection, not cell selection, and nothing in pandas warns you here. To touch only price, scope it with .loc: df.loc[df["price"] < 0, "price"] = np.nan, or df["price"] = df["price"].where(df["price"] >= 0). A genuinely cell-shaped boolean (a full DataFrame of True/False, same shape as df) is what a bare df[mask] = value is actually meant for.`,
    python: `import numpy as np
import pandas as pd

df = pd.DataFrame({
    "price": [10.5, -2.0, 7.25],
    "volume": [1000, 2000, 1500],
    "ticker": ["AAA", "BBB", "CCC"],
})

bad = df.copy()
bad[bad["price"] < 0] = np.nan   # row-boolean Series -> nulls EVERY column
print(bad)
# row 1's volume and ticker are now NaN too -- not what we wanted

good = df.copy()
good.loc[good["price"] < 0, "price"] = np.nan   # scoped to one column
print(good)
# only price is touched; volume and ticker on row 1 survive untouched`,
    trap: `Assuming the scalar comparison df["price"] < 0 somehow "knows" you only meant the price column because that's the column it was built from -- once it's a standalone boolean Series, pandas has no memory of that, and indexing the whole frame with it treats every column identically.`,
    followUp: `If you instead write df.where(df["price"] >= 0), the condition is still a 1-D Series while df is 2-D. Does .where() broadcast that condition per row across every column the same way the bare assignment did, or does it behave differently here?`,
  },
  {
    id: "qr-data-20261022-set-index-verify-integrity",
    module: "data",
    title: "set_index's verify_integrity=True: catching a silent duplicate key before it corrupts a downstream join",
    difficulty: "core",
    question: `You set_index(["ticker", "date"]) on a panel to prepare it for a merge against another panel. If there happen to be two rows with the same (ticker, date) -- say a vendor sent the same print twice -- what happens by default, and how do you make pandas tell you immediately instead of finding out three merges later?`,
    thinking: `By default pandas allows a non-unique index -- set_index silently builds an index with duplicate labels, and nothing errors. The danger shows up downstream: a .loc[] lookup on that key or a merge against another frame will multiply rows for the duplicated key, turning what should be a one-to-one join into one-to-many for just that key, inflating row counts that are easy to miss in a large panel. The fix point to reach for is set_index(..., verify_integrity=True), which makes pandas eagerly check uniqueness and raise immediately at the point the index is built, rather than you discovering row inflation several transformations later with no idea which join caused it. It costs an O(n) uniqueness check at construction time, which is cheap insurance relative to the cost of debugging a silently inflated panel. The broader habit: treat index construction as the place to assert invariants, not the place to assume them.`,
    answer: `By default set_index allows duplicate index labels -- nothing errors, and the duplication only bites later when a .loc lookup or merge against that key fans out into extra rows. Passing verify_integrity=True makes set_index eagerly check uniqueness and raise a ValueError immediately if the key isn't unique, so you catch the duplicate print right where it was introduced instead of three transformations downstream.`,
    python: `import pandas as pd

panel = pd.DataFrame({
    "ticker": ["AAA", "AAA", "BBB"],
    "date": pd.to_datetime(["2026-01-02", "2026-01-02", "2026-01-02"]),
    "close": [10.1, 10.1, 50.0],   # AAA's print got sent twice by the vendor
})

other = pd.DataFrame({
    "ticker": ["AAA", "BBB"],
    "date": pd.to_datetime(["2026-01-02", "2026-01-02"]),
    "volume": [1000, 2000],
})

# silent: the duplicate (AAA, 2026-01-02) key just sits there
dup_indexed = panel.set_index(["ticker", "date"])
print(dup_indexed.index.is_unique)   # False, but nothing stopped you

# merging against it fans the duplicate out into two rows for AAA
merged = other.set_index(["ticker", "date"]).join(dup_indexed)
print(len(merged))   # 3 rows out of a "one row per ticker" join -- AAA doubled

# catching it at the source instead
try:
    panel.set_index(["ticker", "date"], verify_integrity=True)
except ValueError as e:
    print("caught at construction:", e)`,
    trap: `Assuming set_index always requires a unique key because that's how you intend to use it -- pandas makes no such assumption by default, and the duplicate only reveals itself once something does a key-based lookup or join, by which point the row count inflation looks like a data problem somewhere else entirely.`,
    followUp: `If you instead catch this with df.index.is_unique after the fact rather than verify_integrity=True up front, what's the practical difference in when you find out, and why might that matter in a long pipeline?`,
  },
  {
    id: "qr-data-20261023-merge-key-dtype-mismatch",
    module: "data",
    title: "Merging on a key that's int64 on one side and object (string) on the other: a silent empty-result join",
    difficulty: "warmup",
    question: `You merge a trades DataFrame (account_id loaded as int64) against an accounts reference table (account_id loaded from a CSV as a string, dtype object) on "account_id". The merge runs without error and comes back with zero matched rows. What actually happened, and how do you catch this before it reaches production?`,
    thinking: `merge() joins on equality of the key values, and pandas never silently casts one key's dtype to match the other before comparing -- an int64 value of 203 and an object-dtype string "203" are never equal under ==, so every single row fails to match even though the underlying identifiers are "the same" to a human. Nothing raises: pandas has no way to know a zero-row result is wrong, since an inner merge with no matches is a perfectly valid outcome on paper. The habit that catches this before it reaches production is checking both key columns' dtypes right before any merge, not just their values -- a quick df["account_id"].dtype on each side takes one line and would have caught this instantly.`,
    answer: `pandas compares merge keys by value equality with no implicit dtype coercion, so an int64 203 and an object-dtype "203" never match -- the merge silently returns zero rows with no error. Check both sides' key dtypes before merging (not just a few sample values), and cast one side to match the other (usually astype(str) or pd.to_numeric) before the join. merge(..., indicator=True) is a good habit regardless: it would have shown every row as left_only or right_only instead of just a confusingly small result.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "account_id": [203, 204, 205],   # loaded straight from a DB column -- int64
    "notional": [1_000_000, 250_000, 80_000],
})
accounts = pd.DataFrame({
    "account_id": ["203", "204", "205"],   # loaded from CSV -- object (string)
    "desk": ["rates", "equities", "credit"],
})

print(trades["account_id"].dtype, accounts["account_id"].dtype)   # int64 object

bad = trades.merge(accounts, on="account_id")
print(len(bad))   # 0 -- no error, just silently nothing matched

# diagnose with indicator=True before assuming the data itself has no overlap
diag = trades.merge(accounts, on="account_id", how="outer", indicator=True)
print(diag["_merge"].value_counts())   # everything is left_only / right_only

# fix: make the dtypes agree before joining
accounts["account_id"] = accounts["account_id"].astype("int64")
good = trades.merge(accounts, on="account_id")
print(len(good))   # 3 -- now they match`,
    trap: `Seeing a suspiciously small or empty merge result and assuming the underlying datasets just don't overlap much, without first checking whether the key columns even share a dtype -- the data can be perfectly aligned in meaning while being invisible to == purely because of how each source was loaded.`,
    followUp: `What if one side's key is int64 and the other is float64, e.g. 203 vs 203.0 -- does pandas treat those as equal automatically the way it refuses to for int64 vs string, and is that safe to rely on?`,
  },
  {
    id: "qr-data-20261024-leading-zero-id-int64-coercion",
    module: "data",
    title: "pd.read_csv inferring a leading-zero ID column (CUSIP, ticker padding) as int64 silently strips the leading zeros",
    difficulty: "core",
    question: `You load a vendor file with read_csv() where one column holds 9-character CUSIPs like "000957100". After loading, df["cusip"] shows 957100 instead. What happened, and how do you prevent it?`,
    thinking: `pandas type-infers each column independently by checking whether every value in it parses as a number; a CUSIP made entirely of digits passes that test even though it's an identifier, not a quantity, so read_csv happily casts it to int64 and the leading zeros -- which carry no numeric value but are semantically required padding -- are gone the instant the string becomes a number. You can't recover them afterward by zero-padding to a fixed width, because you no longer know the original width without a reference table, and some identifiers (CUSIP check digits) depend on position. Catch this at read time, not after a join against a reference file quietly fails because "957100" != "000957100".`,
    answer: `read_csv infers a column's dtype purely from its values, and a digits-only ID string parses as a valid integer, so int64 wins and the leading zeros are discarded before you ever see them as a string. Fix it at the source with dtype={"cusip": "string"} passed into read_csv, never by zero-padding after the fact -- you can't reliably recover the original width once the information is gone.`,
    python: `import pandas as pd
from io import StringIO

raw = "cusip,price\\n000957100,42.10\\n012345678,10.00\\n"

# WRONG: no dtype hint -- pandas sees all-digit strings and infers int64
bad = pd.read_csv(StringIO(raw))
print(bad["cusip"].tolist())        # [957100, 12345678] -- leading zeros gone, widths now inconsistent

# RIGHT: force the ID column to string dtype at read time, before any numeric inference happens
good = pd.read_csv(StringIO(raw), dtype={"cusip": "string"})
print(good["cusip"].tolist())       # ['000957100', '012345678'] -- original padding preserved

# a join against a reference table keyed on the zero-padded string now matches correctly
ref = pd.DataFrame({"cusip": ["000957100"], "issuer": ["Acme Corp"]}).astype({"cusip": "string"})
print(good.merge(ref, on="cusip", how="left")["issuer"].tolist())`,
    trap: `Trying to fix the problem after loading by zero-padding the int64 column back to a fixed width (str(x).zfill(9)) -- this silently produces the WRONG id whenever the original width varied or a check digit depended on position, instead of the str conversion simply failing loudly.`,
    followUp: `If the file has a billion rows and you can't eyeball every column before loading, how would you programmatically flag columns that look numeric but are actually identifiers, before committing to a dtype map?`,
  },
  {
    id: "qr-data-20261025-concat-sort-reorder",
    module: "data",
    title: "pd.concat()'s sort parameter: silently reordering columns when input frames don't share the same column set",
    difficulty: "core",
    question: `You concat three daily vendor files into one DataFrame with pd.concat(). Each day's file has a mostly-overlapping but not identical set of columns -- one day is missing a column that got added later in the week. A downstream step references columns by position with iloc instead of by name, and after the concat it starts reading the wrong field for some rows. What happened, and how do you prevent it?`,
    thinking: `concat() aligns columns by label, not position, by taking the union of every input frame's columns; whenever the inputs' column sets don't match exactly, pandas has to decide an order for whichever columns aren't present in every frame. The sort parameter (default False) controls whether those non-matching columns get alphabetized or kept in first-seen order, but either way the resulting positions are NOT the same as any single input file's own positions once the column sets diverge. The actual bug isn't really about sort at all -- it's that iloc depends on position, and concat's column order is a function of every input frame's column set combined, not a fixed layout that survives a missing or added column. The fix is to never touch concatenated columns by position; select by label, and assert each day's schema matches an expected column list before concatenating so a drift raises immediately instead of silently reshuffling positions.`,
    answer: `pd.concat() unions each frame's columns and orders them either alphabetically or in first-seen order depending on sort, and that order shifts the moment any input frame's column set differs from the others -- which breaks downstream code that selects by position (iloc) assuming a fixed layout. Fix it by selecting columns by name after any concat, and by asserting each input file's columns match an expected schema before concatenating, so a missing column raises immediately instead of silently reshuffling positions.`,
    python: `import pandas as pd

day1 = pd.DataFrame({"ticker": ["AAPL"], "close": [227.1], "volume": [5_000_000]})
day2 = pd.DataFrame({"ticker": ["AAPL"], "close": [229.5], "volume": [4_800_000]})
# day3's feed added a new field mid-week -- "adv_20d" didn't exist on day1/day2
day3 = pd.DataFrame({"ticker": ["AAPL"], "adv_20d": [4_900_000], "close": [231.0], "volume": [5_100_000]})

panel = pd.concat([day1, day2, day3], ignore_index=True)
print(panel.columns.tolist())
# ['ticker', 'close', 'volume', 'adv_20d'] -- first-seen order (sort=False is the default)

# WRONG: grabbing column 2 happened to be "volume" when all days shared the same columns,
# but that was luck -- mix in a differently-shaped day and position 2 means something else
bad = panel.iloc[:, 2]
print(bad.name)   # still "volume" here, only because this particular panel is well-behaved

# RIGHT: select by label, and fail loudly if an input's schema doesn't match what you expect
expected_cols = {"ticker", "close", "volume"}
for df, name in [(day1, "day1"), (day2, "day2"), (day3, "day3")]:
    missing = expected_cols - set(df.columns)
    if missing:
        print(name, "is missing columns:", missing)   # flags nothing here -- day3 only ADDS a column

good = panel["volume"]`,
    trap: `Assuming that because iloc returned a column with a sensible-looking name on today's run, it will keep pointing at the same field tomorrow -- iloc's position-to-label mapping is only stable when every concatenated input shares an identical column set, which is exactly the thing that's prone to drift as vendor feeds evolve.`,
    followUp: `If you can't easily reindex every vendor file to a fixed schema before concatenating because the "expected" schema itself changes over time, is there a safer default than iloc that still lets you write schema-light code?`,
  },
  {
    id: "qr-data-20261026-universe-diff",
    module: "data",
    title: "Index.difference and symmetric_difference for diagnosing universe membership changes",
    difficulty: "warmup",
    question: `Between last Friday's rebalance and today's, your signal universe is supposed to stay the same unless a name is added or dropped by committee. Before running today's job, you want a quick check: which tickers, if any, appeared or disappeared from the universe list since last Friday?`,
    thinking: `Before writing any join logic, recognize this is a set-difference question, not a merge: you have two unordered collections of labels and want what is in one but not the other, in both directions, since "added" and "dropped" are different failure modes with different downstream consequences -- a dropped name needs its open position liquidated, an added name needs history backfilled before it can get a feature. pandas' Index object already behaves like a set and exposes difference() and symmetric_difference() directly, so there is no need to reach for merge with an indicator column or a manual set() conversion -- that machinery is for when you also need the data attached to each row, not just the labels. Reach for the simplest tool that answers the actual question: do the two label sets match, and if not, exactly how.`,
    answer: `Wrap both universes as pd.Index objects and use set operations directly: idx_new.difference(idx_old) gives tickers added, idx_old.difference(idx_new) gives tickers dropped, and symmetric_difference gives both changes in one call. This is simpler than merging with indicator=True when you only care about which labels changed, not about any data attached to them.`,
    python: `import pandas as pd

universe_fri = pd.Index(["AAPL", "MSFT", "GOOG", "XOM", "JPM"])
universe_today = pd.Index(["AAPL", "MSFT", "GOOG", "CVX", "JPM", "NVDA"])

# added: in today's universe but not Friday's
added = universe_today.difference(universe_fri)
print(sorted(added))          # ['CVX', 'NVDA']

# dropped: in Friday's universe but not today's
dropped = universe_fri.difference(universe_today)
print(sorted(dropped))        # ['XOM']

# both directions in one call -- useful for a single "anything changed?" alert
changed = universe_fri.symmetric_difference(universe_today)
print(sorted(changed))        # ['CVX', 'NVDA', 'XOM']

if len(changed) == 0:
    print("universe unchanged -- safe to reuse yesterday's feature cache")
else:
    print("universe changed:", len(added), "added,", len(dropped), "dropped")`,
    trap: `Converting both lists to Python set() and diffing those -- it gives the right answer but throws away pandas' Index machinery for free: once you have an Index, sorting, deduplicating, and even aligning other Series to it is already built in, so a plain set() diff tends to get reinvented badly a few lines later.`,
    followUp: `If the universe file is actually hierarchical (each ticker tagged with a sector), how would you check not just which tickers changed but whether a whole sector's representation shrank?`,
  },
  {
    id: "qr-data-20261027-merge-validate-cardinality",
    module: "data",
    title: "merge()'s validate= parameter: catching an unexpected one-to-many join before it silently duplicates rows",
    difficulty: "core",
    question: `You join a trades DataFrame to a reference table of security master data on symbol, expecting each trade to match exactly one security row. The merge succeeds and returns a DataFrame -- but it has more rows than the original trades table. What happened, and how would you have caught it before trusting the output?`,
    thinking: `Before running any merge, name the expected cardinality out loud: trades-to-security-master should be many-to-one, many trades per symbol, each matching exactly one reference row. A merge never fails on its own when that assumption breaks; it just returns however many combinations the matching keys produce, so a stale duplicate row in the smaller table silently fans out every trade that shares its key. The output row count is the right post-hoc check, but you would rather fail fast than remember to count every time. pandas' merge has a validate argument that encodes the cardinality assumption directly and raises immediately if it is violated, which beats eyeballing len(result) after the fact and only sometimes catching the bug.`,
    answer: `merge()'s validate parameter lets you declare the expected key relationship -- "one_to_one", "one_to_many", "many_to_one", or "many_to_many" -- and pandas raises a MergeError immediately if the actual data violates it, instead of silently returning a row-inflated result. Here the security master had an accidental duplicate symbol, so an ordinary merge fanned out every matching trade. Passing validate="many_to_one" catches that the moment it happens rather than relying on manually checking len(result) after every join.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "trade_id": [1, 2, 3],
    "symbol": ["AAPL", "AAPL", "MSFT"],
})

# security master SHOULD have one row per symbol, but a stale load
# left a duplicate AAPL row in the reference table
sec_master = pd.DataFrame({
    "symbol": ["AAPL", "AAPL", "MSFT"],
    "sector": ["Tech", "Tech", "Tech"],
    "cusip": ["037833100", "037833199", "594918104"],  # the duplicate's CUSIP is wrong
})

# a plain merge "succeeds" but fans out every AAPL trade across both
# AAPL rows in sec_master -- row count grows from 3 to 4 with no error
merged = trades.merge(sec_master, on="symbol")
print(len(merged))  # 4, not 3

# validate= asserts the expected key cardinality and raises MergeError
# the instant it's violated, instead of letting it fan out silently
try:
    trades.merge(sec_master, on="symbol", validate="many_to_one")
except pd.errors.MergeError as e:
    print("caught:", e)`,
    trap: `Assuming a merge that "runs without error" preserved your row count. A merge never errors on cardinality by default -- it just returns the Cartesian product of matching keys, so a silent duplicate on either side inflates the result without any signal beyond a row count that's easy to forget to check.`,
    followUp: `What's the difference between validate="many_to_one" and validate="one_to_many" here, and which one would you actually want if you're not sure which side might have the duplicate?`,
  },
  {
    id: "qr-data-20261028-map-dict-unmapped-keys-nan",
    module: "data",
    title:
      "Series.map() with a dict turns any key missing from the mapping into NaN; Series.replace() leaves it untouched",
    difficulty: "warmup",
    question: `You're mapping a column of raw exchange codes ("XNYS", "XNAS", "XLON") to human-readable names using a dict and .map(). A new exchange code shows up in a later data pull that isn't in your dict yet. What happens to those rows, and why would .replace() with the same dict have behaved differently?`,
    thinking: `.map() treats the dict purely as a lookup function applied to every value: anything not found as a key gets replaced by NaN, full stop -- there's no implicit "leave it alone" behavior. .replace(), by contrast, is built to substitute only the exact values it's told to replace and pass everything else through unchanged, because it's designed for spot-fixing a few known bad values inside an otherwise-correct column, not for building a full lookup table. The two look interchangeable on a dict where every value is already covered, but the moment the real-world data drifts (a new exchange, ticker, or category you haven't enumerated yet), they diverge badly: .map() quietly nukes the whole row to NaN, which then silently drops out of a groupby or looks like missing data downstream, while .replace() would have at least kept the original unmapped code visible so the gap is obvious. The fix isn't picking .replace() by default -- it's always checking which rows mapped to NaN right after the .map() call and explicitly deciding whether to drop, keep raw, or flag them.`,
    answer: `.map() returns NaN for every value that isn't a key in the dict, since it's a pure lookup with no fallback; .replace() substitutes only the values explicitly listed and passes everything else through untouched. So a new exchange code not yet in your mapping dict becomes silent NaN under .map() but would survive as the original string under .replace(). After any .map() with a dict, check for new NaNs that weren't there pre-map before trusting the result.`,
    python: `import pandas as pd

raw_codes = pd.Series(["XNYS", "XNAS", "XLON", "XHKG"])  # XHKG is new, not yet in the dict
exchange_names = {"XNYS": "NYSE", "XNAS": "NASDAQ", "XLON": "LSE"}

mapped = raw_codes.map(exchange_names)
print(mapped.tolist())
# ['NYSE', 'NASDAQ', 'LSE', nan]  -- XHKG silently became NaN

replaced = raw_codes.replace(exchange_names)
print(replaced.tolist())
# ['NYSE', 'NASDAQ', 'LSE', 'XHKG']  -- unmapped value passes through unchanged

# the safe pattern: map, then immediately audit what just turned into NaN
newly_null = raw_codes[mapped.isna() & raw_codes.notna()]
print(newly_null.unique())
# ['XHKG'] -- surfaces the gap instead of letting it disappear into a NaN-dropping groupby`,
    trap: `Assuming a dict-based .map() that "worked fine in testing" will keep working once new, unenumerated categories show up in live data -- it fails silently (NaN), not loudly, so nothing errors out; it just quietly drops information.`,
    followUp: `If you used Series.map() with a function instead of a dict, and that function raises a KeyError internally for an unexpected input, does the failure mode change -- and which would you actually prefer for a production pipeline?`,
  },
  {
    id: "qr-data-20261029-sample-random-state",
    module: "data",
    title:
      "df.sample() without a fixed random_state makes a 'deterministic' backtest silently non-reproducible across reruns",
    difficulty: "warmup",
    question: `You're asked to pull a random 20% holdout of names from today's universe to sanity-check a feature's distribution, using df.sample(frac=0.2). You rerun the exact same notebook cell an hour later and get a different holdout set. Why, and what's the fix?`,
    thinking: `.sample() without random_state draws from the global RNG, whose state at the moment of the call depends on every other random draw that happened earlier in the session -- so identical code can hand you a different holdout each run, because the "state" it's drawing from isn't actually fixed by your code at all. For research, that's a real problem: you want two runs of the same cells to produce literally the same holdout so you can diff results across code changes and trust that a difference in output reflects a difference in logic, not a difference in luck. Passing a fixed integer random_state makes that one call deterministic regardless of session history. That's necessary but not sufficient -- .sample() draws by row POSITION, so if the DataFrame's own row order isn't stable across loads (an unstable sort, or rows arriving from a parallel/async data pull in whatever order finishes first), the "reproducible" seed still ends up sampling different underlying tickers each time.`,
    answer: `Without random_state, .sample() draws from pandas/numpy's global RNG, whose state depends on every random draw executed earlier in the session, so identical code gives different output run to run. The fix is to pass a fixed integer random_state (or a numpy Generator) so that one call is deterministic regardless of history. That's necessary but not sufficient -- also make sure the DataFrame's row order itself is deterministic before sampling, since sample() draws by position and an unstable upstream ordering will still shuffle your "reproducible" holdout.`,
    python: `import pandas as pd
import numpy as np

universe = pd.DataFrame({"ticker": [f"T{i}" for i in range(100)], "feature": np.arange(100)})

# WRONG: draws from the global RNG state, which depends on every random
# call that happened earlier in the session -- not reproducible across reruns
holdout_a = universe.sample(frac=0.2)
holdout_b = universe.sample(frac=0.2)
print(holdout_a.index.equals(holdout_b.index))
# False -- even back-to-back calls in the SAME run already disagree

# RIGHT: a fixed seed makes this one call deterministic
holdout_c = universe.sample(frac=0.2, random_state=42)
holdout_d = universe.sample(frac=0.2, random_state=42)
print(holdout_c.index.equals(holdout_d.index))
# True

# still not fully safe: sample() draws by POSITION, so sort first if the
# upstream row order itself isn't guaranteed stable across loads
stable_universe = universe.sort_values("ticker").reset_index(drop=True)
holdout_e = stable_universe.sample(frac=0.2, random_state=42)`,
    trap: `Assuming a fixed random_state alone guarantees a reproducible holdout across environments or days -- if the upstream row order isn't also deterministic (e.g., rows arrive in whatever order a database query or parallel load happens to return them), sample()'s positional draw still picks different rows even with the same seed.`,
    followUp: `If you need a holdout that stays the same 20% of tickers every single day even as the universe's membership changes over time, would you still reach for .sample(), or hash each ticker into a bucket instead?`,
  },
  {
    id: "qr-data-20261030-align-join-method-outer-expands-universe",
    module: "data",
    title:
      "DataFrame.align()'s default join='outer' silently widens your universe to the UNION of two panels' tickers",
    difficulty: "core",
    question: `You have a prices panel covering 480 tickers today and a signal panel covering 460 tickers (20 names dropped for thin history). You call prices.align(signal, axis=1) to line up columns before computing signal-weighted returns. How many columns does the result have, and what's sitting in the extra ones?`,
    thinking: `align() exists to make two objects share the exact same index/columns before you do elementwise math on them, and its default join is "outer" -- the union of both label sets -- because that's the safest default for a general-purpose alignment utility that has no idea which side is "the universe." But in a research pipeline, one side is usually authoritative (here, signal's 460 names ARE your tradeable universe for this step) and the other is incidental. Outer-joining against prices' 480 doesn't error or warn; it just hands back two 480-column frames where the 20 names missing from signal are now NaN columns on the signal side. If you then multiply signal * prices.pct_change() and sum, those 20 NaN columns propagate as NaN in a weighted sum only if you're not careful with skipna, or worse, silently zero out if you fillna(0) upstream out of habit -- either way the "480-name portfolio" you think you built is actually trading a universe nobody intended. The fix is to always pass join='inner' (or explicitly decide and state which side defines the universe) rather than trust the default.`,
    answer: `align(axis=1) defaults to join='outer', so the result has the UNION of both columns -- 500 here if the two 20-name gaps don't overlap, or more precisely all tickers present in either frame. The 20 tickers missing from signal become all-NaN columns on the signal side after alignment, not an error, so unless you explicitly join='inner' or check for new NaN columns, you silently trade against a universe that includes names your signal never actually covered.`,
    python: `import pandas as pd
import numpy as np

prices = pd.DataFrame(np.random.randn(5, 4), columns=["A", "B", "C", "D"])
signal = pd.DataFrame(np.random.randn(5, 3), columns=["A", "B", "C"])  # D not covered

# default join='outer' -- union of columns, not intersection
p_aligned, s_aligned = prices.align(signal, axis=1)
print(s_aligned.columns.tolist())      # ['A', 'B', 'C', 'D']
print(s_aligned["D"].isna().all())     # True -- D exists but is pure NaN, not dropped

# the fix: be explicit that signal's coverage DEFINES the tradeable universe
p_safe, s_safe = prices.align(signal, axis=1, join="inner")
print(s_safe.columns.tolist())         # ['A', 'B', 'C'] -- no phantom column`,
    trap: `Trusting align()'s default to "just match things up correctly" the way merge's default inner join often does -- align's default is outer, the opposite assumption, so it adds phantom all-NaN columns instead of dropping uncovered ones.`,
    followUp: `If instead of aligning you'd just done signal.reindex(columns=prices.columns), would that have produced the same silent problem, and does reindex have an equivalent to join='inner' here?`,
  },
  {
    id: "qr-data-20261031-str-accessor-vectorized-nan-handling",
    module: "data",
    title: "The .str accessor vs .apply for string cleaning: who survives a NaN in the column",
    difficulty: "warmup",
    question: `You have a ticker column that's mostly clean strings but has a handful of NaN from unmatched vendor rows. You need to uppercase and strip whitespace from every entry. Why does df['ticker'].apply(lambda x: x.strip().upper()) crash, and what should you write instead?`,
    thinking: `apply hands each element to arbitrary python code with zero awareness of pandas' missing-value conventions -- it will happily call .strip() on a float NaN and blow up with an AttributeError, because NaN is a float, not a string, and floats don't have a .strip method. Vectorized string ops accessed through .str, by contrast, are pandas-aware: every method under the .str namespace (strip, upper, contains, split, etc.) treats NaN as a first-class "unknown," running the operation elementwise over the ones that are real strings and leaving NaN as NaN in the output, exactly like arithmetic ops already do with missing numeric data. This isn't just a convenience -- it's the same "propagate, don't crash" philosophy that makes vectorized code safe to hand a dirty real-world column, where apply's generality is actually a liability you're paying for in both correctness and speed, since .str methods also run in a C-optimized loop rather than a per-row python call.`,
    answer: `apply(lambda x: x.strip().upper()) breaks because NaN is a float with no .strip method, and apply doesn't know or care that NaN means "missing" -- it just calls your function on every value, string or not. df['ticker'].str.strip().str.upper() is the fix: the .str accessor is pandas-aware, so it automatically skips NaN (leaving it as NaN in the result) while applying the real operation to every actual string, and it runs vectorized rather than row by row.`,
    python: `import pandas as pd
import numpy as np

tickers = pd.Series(["  aapl", "MSFT ", np.nan, " googl "])

# apply calls .strip() on the NaN float and crashes
try:
    tickers.apply(lambda x: x.strip().upper())
except AttributeError as e:
    print("apply crashed:", e)

# the .str accessor is pandas-aware: NaN passes through as NaN, no crash
cleaned = tickers.str.strip().str.upper()
print(cleaned.tolist())
# ['AAPL', 'MSFT', nan, 'GOOGL']`,
    trap: `Assuming dropna() upstream makes apply "safe enough" -- that's a workaround, not a fix, and it silently throws away a row you might need to keep for other columns; the real fix is reaching for .str in the first place.`,
    followUp: `If you needed a string operation .str doesn't provide directly, like a custom multi-step parse, how would you keep NaN-safety without giving up vectorization entirely?`,
  },
  {
    id: "qr-data-20261101-parquet-partition-pushdown",
    module: "data",
    title: "Reading a partitioned parquet dataset: column and filter pushdown vs load-then-filter",
    difficulty: "warmup",
    question: `You have five years of daily per-ticker pricing data saved as parquet files partitioned by year and month (e.g. data/year=2024/month=03/part.parquet). You need March 2024's close prices for 20 tickers out of a universe of 3000. A teammate writes pd.read_parquet("data/") and then filters with boolean masks. What's wasteful about that, and how do you fix it?`,
    thinking: `Think about what parquet actually buys you over CSV: columnar storage means a reader can skip columns it doesn't need without touching their bytes on disk, and directory partitioning means a reader can skip whole files whose partition key doesn't match before opening them at all. Loading everything into memory first and THEN filtering with a pandas mask throws both of those away -- you still pay the IO and deserialization cost for 59 months and 2980 tickers you're about to discard. The fix is pushing both filters down to the read call itself: columns= so only the fields you need get deserialized, and filters= (pyarrow's dataset filter pushdown) so only the year=2024/month=3 partition directory is even opened. The ticker subset usually can't be pushed into the partition path since it lives inside the file, but column pruning still shrinks every row group that does get scanned.`,
    answer: `pd.read_parquet("data/") followed by a pandas filter pays the IO and deserialization cost for all five years and all 3000 tickers before throwing nearly all of it away. Push the filters down to the read call instead: pass columns=[...] so only needed fields deserialize, and filters=[("year","==",2024),("month","==",3)] so pyarrow skips opening any partition directory outside that range entirely, never touching those files' bytes.`,
    python: `import pandas as pd

tickers = ["AAPL", "MSFT"]   # 2 of 3000, for illustration

# WASTEFUL: reads every partition (5 years), every column, then filters in pandas --
# pyarrow never got the chance to skip anything before materializing it
full = pd.read_parquet("data/")
result_slow = full[(full["year"] == 2024) & (full["month"] == 3) & full["ticker"].isin(tickers)]

# BETTER: push the partition filter down to the dataset scan itself -- pyarrow
# skips opening files outside year=2024/month=3 before any bytes are read
result_fast = pd.read_parquet(
    "data/",
    columns=["ticker", "date", "close"],                  # column pruning -- skip other columns on disk
    filters=[("year", "==", 2024), ("month", "==", 3)],   # partition pruning -- skip other files
)
result_fast = result_fast[result_fast["ticker"].isin(tickers)]  # ticker filter still happens in memory`,
    trap: `Assuming that because parquet is "already fast", reading the whole dataset and filtering in pandas is fine at this size -- partition pruning and column pruning are opt-in behaviors of the read call, not automatic just because the file format supports them.`,
    followUp: `If the ticker filter also needs to be fast and you query it constantly, would restructuring the partitioning scheme (e.g. partitioning by ticker-bucket as well as date) help, and what's the tradeoff versus the current date-only partitioning?`,
  },
  {
    id: "qr-data-20261102-merge-row-explosion",
    module: "data",
    title:
      "A 'many-to-one' merge becomes many-to-many when the key isn't actually unique on one side, silently multiplying rows",
    difficulty: "warmup",
    question: `You merge a 2M-row trades DataFrame against a 3,000-row reference table of (ticker, sector, country) on "ticker", expecting the row count to stay at 2M since you're just attaching static reference columns. Instead the merged DataFrame has 2.1M rows. What's the most likely cause, and how do you catch it before it happens again?`,
    thinking: `A merge's row count is a function of how many matches each key produces on EACH side, not just "this side has one row per key so it must behave like a lookup." If even a handful of tickers appear twice in the reference table -- maybe a vendor accidentally has both a pre- and post-rename row for a ticker that changed its listed name, or a duplicate row from a bad upstream load -- every trade for that ticker gets joined against BOTH reference rows, turning one trade row into two in the output. This is silent because merge() has no concept of "this side is supposed to be a lookup table with unique keys" unless you tell it so; it just performs the join faithfully as a cartesian product within each matching key group, and a few duplicated keys in a 3,000-row table can easily account for 100K extra rows without looking alarming as a percentage. The fix pandas actually gives you for exactly this is the validate= argument on merge, which raises immediately if your assumption about cardinality doesn't hold, turning a silent data-quality bug into a loud, immediate error at merge time.`,
    answer: `The reference table almost certainly has duplicate rows for at least one ticker, so trades for that ticker get joined against each duplicate and come out twice. merge() has no built-in notion that one side "should" be a unique lookup table unless you tell it -- pass validate="many_to_one" (or whichever cardinality you expect) so pandas raises immediately if the key isn't actually unique on that side, instead of silently inflating your row count.`,
    python: `import pandas as pd

trades = pd.DataFrame({"ticker": ["AAPL", "MSFT", "AAPL"], "qty": [100, 200, 50]})
# a stale duplicate row snuck into the reference table for AAPL
ref = pd.DataFrame({
    "ticker": ["AAPL", "AAPL", "MSFT"],
    "sector": ["Tech", "Tech", "Tech"],
})

# WRONG: looks like a harmless lookup join, but AAPL rows silently double
bad = trades.merge(ref, on="ticker", how="left")
print(len(bad))   # 4, not 3 -- two AAPL trades times two AAPL reference rows

# RIGHT: validate= asserts the expected cardinality and raises if it's violated
try:
    trades.merge(ref, on="ticker", how="left", validate="many_to_one")
except pd.errors.MergeError as e:
    print("caught before it silently corrupted the row count:", type(e).__name__)

# the actual fix: dedup the reference table on its key before relying on it
ref_clean = ref.drop_duplicates(subset=["ticker"])
good = trades.merge(ref_clean, on="ticker", how="left", validate="many_to_one")
print(len(good))   # 3 -- matches the trades row count, as expected`,
    trap: `Sanity-checking a merge by comparing the output row count to the larger input's row count and declaring it fine if they're "close" -- a 5% row inflation from a handful of duplicated keys easily hides inside what looks like a reasonable, expected size.`,
    followUp: `If the reference table's duplicate rows had DIFFERENT sector values for the same ticker (not identical duplicates), would validate="many_to_one" still be the right tool, or would you need a different check to decide which row is actually correct?`,
  },
  {
    id: "qr-data-20261103-concat-duplicate-index-loc",
    module: "data",
    title:
      "pd.concat with ignore_index=False leaves duplicate index labels across frames, and a later .loc[] lookup silently returns multiple rows",
    difficulty: "core",
    question: `You concat three daily DataFrames, each internally indexed 0..N-1 by row, using pd.concat([...], ignore_index=False) because you want to preserve each frame's original row index for debugging. Later, df.loc[5] is supposed to fetch "the 6th row of whichever frame it came from" but instead returns three rows stacked together. What happened, and how do you fix the concat call?`,
    thinking: `concat's ignore_index=False preserves whatever each input frame's index already was, and if every daily frame was built fresh starting at 0, every frame contributes a row labeled 5, 6, 7, etc. The index pandas ends up with isn't unique across the concatenated result, even though it felt harmless because each input piece was internally unique. .loc[] indexing is label-based, not position-based, so .loc[5] matches EVERY row anywhere in the frame whose label is 5, returning all of them rather than erroring, which is exactly why this bug survives code review -- nothing about calling .loc[5] looks wrong on its own. Fix with ignore_index=True to get a fresh, strictly 0..N-1 index for the whole result, or add a key level via the keys= parameter if you actually want the original per-frame index preserved for debugging, accessed deliberately through a MultiIndex rather than a bare .loc[5] that would collide.`,
    answer: `Each input frame had its own 0..N-1 index, and concat with ignore_index=False keeps those original labels, so label 5 appears once per frame in the result -- a non-unique index. .loc[5] is label-based and matches every row with that label, returning all of them instead of one. Fix with ignore_index=True for a fresh unique index, or pd.concat(..., keys=[...]) if you want the original per-frame index preserved, accessed via a MultiIndex instead of a bare integer label.`,
    python: `import pandas as pd

day1 = pd.DataFrame({"price": [10, 11, 12]})   # index 0,1,2
day2 = pd.DataFrame({"price": [20, 21, 22]})   # index 0,1,2 again

# WRONG: each frame's own index survives, so label 1 now appears twice
stacked_bad = pd.concat([day1, day2], ignore_index=False)
print(stacked_bad.loc[1])
# returns a 2-ROW DataFrame, not one row -- label 1 matched in BOTH frames

# RIGHT: ignore_index=True gives a fresh, unique 0..N-1 index
stacked_good = pd.concat([day1, day2], ignore_index=True)
print(stacked_good.loc[1])   # one row, unambiguous

# or, if you deliberately want each frame's original index preserved,
# tag it with a key level instead of leaving labels to collide
stacked_keyed = pd.concat([day1, day2], keys=["day1", "day2"])
print(stacked_keyed.loc[("day2", 1)])   # unambiguous: day2's row labeled 1`,
    trap: `Assuming .loc[label] either returns exactly one row or raises a KeyError -- a non-unique index makes it silently return however many rows share that label, with no error at all, so the bug only surfaces when someone notices the returned shape is wrong.`,
    followUp: `If you instead used .iloc[5] on the same concatenated frame, would that sidestep the problem entirely, and what would you lose by switching to purely positional access everywhere?`,
  },
  {
    id: "qr-data-20261104-assert-frame-equal-check-like",
    module: "data",
    title: "assert_frame_equal's check_like and check_exact: comparing two pipeline runs that should match",
    difficulty: "core",
    question: `You rewrote a data pipeline to be faster and want to confirm it produces the exact same output as the old pipeline on a year of historical data. You call pandas.testing.assert_frame_equal(old_df, new_df) and it raises, even though a manual eyeball of both DataFrames looks identical. What are the two most common reasons assert_frame_equal fails on "equal-looking" DataFrames, and how do you fix the comparison instead of the data?`,
    thinking: `assert_frame_equal is strict by default in two ways that eyeballing never catches: it checks column ORDER and index ORDER by default, so if your new pipeline emits the same columns in a different order (say, because a groupby key moved), a value-identical frame still fails -- check_like=True tells it to sort both the index and columns before comparing, so order doesn't matter, only content. Second, it checks floating-point values for EXACT equality by default, but two pipelines that take different paths to the same number (different sum order, a vectorized op vs a loop, float32 vs float64 intermediates) will differ in the last few bits of precision -- check_exact=False (with an rtol/atol) switches to a tolerance-based comparison, same idea as np.isclose. Before reaching for either flag, isolate WHICH columns actually differ by diffing them one at a time, since blindly loosening the check on an index-order bug would hide a real column-reordering mistake just as easily as a harmless precision difference.`,
    answer: `The two usual culprits are column/index order (assert_frame_equal checks order by default; fix with check_like=True) and floating-point precision drift between two computation paths that land on the same number to 15 decimals but not bit-for-bit (fix with check_exact=False and a tolerance). Diagnose by diffing column contents first so you know which failure mode you're actually suppressing before loosening either check.`,
    python: `import pandas as pd

old = pd.DataFrame({"ret": [0.0123456789, -0.004], "vol": [0.02, 0.015]})
# same values, columns reordered and one float computed via a different path
new = pd.DataFrame({"vol": [0.02, 0.015 + 1e-16], "ret": [0.0123456789, -0.004]})

try:
    pd.testing.assert_frame_equal(old, new)
except AssertionError as e:
    print("strict comparison failed:", str(e).splitlines()[0])

# RIGHT: ignore column order, allow floating-point noise from a different computation path
pd.testing.assert_frame_equal(
    old, new,
    check_like=True,     # sort index and columns before comparing -- order isn't under test
    check_exact=False,   # tolerance-based float comparison instead of bit-for-bit
    rtol=1e-9,
)
print("tolerant comparison passed")`,
    trap: `Reaching straight for check_exact=False the moment the first assert_frame_equal call fails, without first checking whether the real problem is column order or a genuine logic bug -- a tolerance loose enough to hide float noise is also loose enough to hide a real off-by-one computation error.`,
    followUp: `If the old and new pipelines used different dtypes for the same column (float64 vs float32), would check_exact=False alone be enough, or is there a separate dtype check you'd need to relax too?`,
  },
  {
    id: "qr-data-20261105-qcut-duplicate-edges-tied-values",
    module: "data",
    title: "pd.qcut raises on duplicate bin edges when a factor has many tied values",
    difficulty: "warmup",
    question: `You're bucketing a liquidity factor (average daily dollar volume) into deciles with pd.qcut(adv, 10, labels=False) across 3,000 stocks. On most days it works fine, but on days right after a market-wide trading halt, it raises ValueError: Bin edges must be unique. Why does a column of perfectly legitimate values suddenly break qcut, and what's the fix?`,
    thinking: `qcut computes quantile boundaries directly from the data, then cuts at those edges -- and it requires the edges to be strictly increasing, since pandas can't tell two deciles apart if their boundary values are identical. A market-wide halt leaves most names reporting literally zero or near-identical volume for that one measurement, so when zero sits at both the 10th and 30th percentile (dozens of names tied exactly at zero), qcut can't build 10 distinct edges from the data and raises instead of silently producing overlapping bins -- that's the SAFE failure mode, not a nuisance to brute-force around. The two legitimate fixes are duplicates="drop" (merges ties into fewer, wider bins, accepting an uneven bin count that day) or ranking with method="first" before cutting (breaks ties by row order, forcing exactly 10 equal-SIZE bins) -- which one is right depends on whether your downstream construction needs equal-size buckets or can tolerate a day with, say, 7 real buckets because zero volume genuinely isn't meaningful ranking information that day.`,
    answer: `qcut requires its computed quantile boundaries to be strictly distinct, and a market-wide halt leaves dozens of names tied at identical (often zero) volume, colliding several decile boundaries -- raising is the correct, safe behavior, not a bug to suppress. Fix with duplicates="drop" if an uneven bin count that day is acceptable, or rank(method="first") first if downstream construction needs exactly 10 equal-size buckets regardless of ties.`,
    python: `import pandas as pd

adv = pd.Series([0, 0, 0, 0, 5_000_000, 8_000_000, 12_000_000, 20_000_000])

# WRONG (well, correctly failing): four names tied at zero collide across
# multiple decile boundaries, so qcut cannot build unique edges
try:
    pd.qcut(adv, 4, labels=False)
except ValueError as e:
    print("qcut raised:", str(e))

# FIX 1: accept fewer, wider buckets on a tied day
buckets_dropped = pd.qcut(adv, 4, labels=False, duplicates="drop")
print(buckets_dropped.tolist())

# FIX 2: force exactly 4 equal-SIZE buckets by breaking ties on row order first
ranked = adv.rank(method="first")
buckets_ranked = pd.qcut(ranked, 4, labels=False)
print(buckets_ranked.tolist())`,
    trap: `Wrapping the qcut call in a bare try/except that falls back to equal-width pd.cut on any ValueError, without checking whether the day's tie pattern is a one-off halt (fine to drop) or persistent structural zero-volume names that belong in their own "untradeable" bucket, not diluted into decile 1 every single day.`,
    followUp: `If instead of volume ties you had many names tied at IDENTICAL factor scores because a vendor's feed only updates with two-decimal precision, would duplicates="drop" or the rank-based fix be the more honest choice, and why?`,
  },
  {
    id: "qr-data-20261106-rename-many-to-one-duplicate-columns",
    module: "data",
    title: "A many-to-one rename() dict silently creates duplicate column labels",
    difficulty: "core",
    question: `You're normalizing three vendors' column names into one canonical schema. Vendor A's field is px_last, vendor B's is closing_px, vendor C's is last_trade_price -- all three should map to your canonical "close" column. You build the rename dict by hand, but a copy-paste mistake points two DIFFERENT source columns at the same canonical name. What happens when you call df.rename(columns=...), and how do you catch this systematically instead of by accident?`,
    thinking: `Before trusting rename(), ask what pandas actually guarantees: a dict passed to rename(columns=...) is just a relabeling, applied independently key by key. Nothing in rename() checks the output for collisions, so if two different source columns map to the same target name, you silently get two columns sharing the label "close" instead of an error. That is dangerous because every downstream access, df["close"], now returns a DataFrame, not a Series, which breaks arithmetic in a way that is often not an immediate crash. Defend against it the same way you defend against duplicate index values: build the renamed frame, then explicitly assert the duplicated-column count is zero right after the rename, before anything else touches the frame. Catching it there, with a message naming the exact clashing source columns, is far cheaper than debugging it three transforms downstream.`,
    answer: `rename() never checks for output collisions, it just relabels columns independently, so two source columns mapped to the same target name silently produce two columns with an identical label instead of an error. df["close"] then returns a DataFrame, not a Series, breaking downstream math far from the real cause. Guard every rename with an explicit assert on duplicated columns immediately after applying the mapping, and have it report which original columns collided.`,
    python: `import pandas as pd

raw = pd.DataFrame({
    "px_last": [101.2, 98.5],
    "closing_px": [101.2, 98.5],        # same vendor's backup field, same values
    "last_trade_price": [55.0, 56.1],
})

# vendor-to-canonical mapping built by hand -- two source columns were
# mistakenly pointed at the same canonical name
rename_map = {
    "px_last": "close",
    "closing_px": "close",          # BUG: collides with px_last above
    "last_trade_price": "close",    # BUG: collides too
}

renamed = raw.rename(columns=rename_map)
print(renamed.columns.tolist())      # ["close", "close", "close"] -- no error raised
print(type(renamed["close"]))        # DataFrame, not Series -- downstream math breaks

# RIGHT: assert immediately after any rename that no collisions happened
dupes = renamed.columns[renamed.columns.duplicated()].unique().tolist()
if dupes:
    raise ValueError("rename produced duplicate columns: " + str(dupes))`,
    trap: `Catching the resulting bug three steps downstream, where something like df["close"] times df["volume"] raises a confusing "Data must be 1-dimensional" error nowhere near the actual rename call, rather than validating columns right where the rename happens.`,
    followUp: `If instead of pandas raising nothing, two columns ended up named "close" with genuinely DIFFERENT values rather than duplicates of each other, how would you decide which one is actually right before picking one to keep?`,
  },
  {
    id: "qr-data-20261107-dict-of-series-alignment",
    module: "data",
    title: "Constructing a DataFrame from a dict of Series with mismatched indexes silently aligns instead of raising",
    difficulty: "warmup",
    question: `You build a DataFrame like pd.DataFrame({"price": price_series, "volume": volume_series}) where price_series and volume_series come from two different upstream steps. The call succeeds with no error or warning. What exactly did pandas do with the two indexes, and how do you check the result is actually what you wanted?`,
    thinking: `pandas treats each dict value as a Series aligned to a shared index, so constructing a DataFrame this way is implicitly an OUTER join on the two Series' indexes, not a positional zip -- any date that's only in one Series gets a row with NaN in the other column, and any date missing from BOTH indexes you expected to be there simply never appears without complaint. This matters because two upstream steps built on slightly different calendars (one dropped a half-day, one kept an extra stale row) will silently produce a DataFrame with more or fewer rows than either source, and nothing in the constructor call hints that happened. The check is cheap and should be automatic: compare each input's length and index to the constructed frame's length and index before trusting the merge happened the way you assumed.`,
    answer: `pd.DataFrame from a dict of Series performs an outer join on the Series' indexes, not a positional pairing -- a date present in only one Series produces a row with NaN in the other column, and the resulting index is the union, not necessarily either input's original index. Verify by comparing len(result) and result.index against each input Series' own length and index right after construction, rather than assuming row count was preserved.`,
    python: `import pandas as pd

price = pd.Series([100.0, 101.0, 102.0], index=pd.to_datetime(["2026-01-02", "2026-01-05", "2026-01-06"]))
volume = pd.Series([1_000_000, 900_000], index=pd.to_datetime(["2026-01-02", "2026-01-05"]))  # missing 01-06

# dict-of-Series construction aligns on the UNION of both indexes (outer join),
# not a positional zip -- it does not require equal lengths to "work"
df = pd.DataFrame({"price": price, "volume": volume})
print(df)
#             price     volume
# 2026-01-02  100.0  1000000.0
# 2026-01-05  101.0   900000.0
# 2026-01-06  102.0        NaN   <- volume silently NaN, no error raised

# RIGHT: check shape/index parity against each source before trusting the frame
assert len(df) == len(price.index.union(volume.index)), "unexpected row count"
missing_volume = df.index.difference(volume.index)
print("dates with no volume source:", missing_volume.tolist())`,
    trap: `Assuming the two Series must already share an index because the constructor didn't raise -- pandas never validates that assumption for you here, so a silent calendar mismatch between two upstream pipelines surfaces only as scattered NaNs that look like ordinary missing data rather than a structural bug.`,
    followUp: `If you'd built the same two columns with pd.concat([price, volume], axis=1) instead of a dict literal, would the alignment behavior differ at all, or is it exactly the same outer join under a different spelling?`,
  },
  {
    id: "qr-data-20261108-merge-indicator-diagnostics",
    module: "data",
    title: "merge()'s indicator=True column: diagnosing which rows a join actually dropped, not just how many",
    difficulty: "core",
    question: `You merge a daily returns panel against a reference table on (date, ticker) and the result has fewer rows than the left frame. merge() didn't raise or warn. What's the fastest way to find out WHICH rows were dropped and why, without writing a manual anti-join by hand?`,
    thinking: `merge()'s indicator=True parameter adds a "_merge" column labeling every output row as "left_only", "right_only", or "both", which turns a silent row-count mismatch into a filterable diagnostic: filtering to left_only rows hands you back the exact failed left-side rows, with their original columns intact, ready to inspect rather than a bare count. The real value isn't the tally -- value_counts() on that column tells you HOW MANY dropped, but the rows themselves tell you WHY: cross-referencing the dropped rows' key columns against the right table's own key values lets you split "this ticker never appears in the right table at all" from "this ticker is in the right table, just not for this specific date," which point to completely different root causes (a universe gap versus a calendar/date mismatch).`,
    answer: `Re-run the merge with indicator=True and filter the result to _merge == "left_only" -- that reproduces the exact dropped left rows, not just a count. Then split those rows by whether their key (e.g. ticker) appears anywhere in the right table at all: if it never does, the right table is missing that entity entirely; if it does appear but not on that date, the mismatch is calendar- or date-specific, which is a different bug to chase down.`,
    python: `import pandas as pd

returns = pd.DataFrame({
    "date": pd.to_datetime(["2026-01-02", "2026-01-02", "2026-01-05", "2026-01-02"]),
    "ticker": ["AAPL", "MSFT", "AAPL", "GOOG"],
    "ret": [0.01, -0.004, 0.006, 0.02],
})
ref = pd.DataFrame({
    "date": pd.to_datetime(["2026-01-02", "2026-01-05"]),
    "ticker": ["AAPL", "MSFT"],  # MSFT only listed for 01-05, GOOG not listed at all
    "sector": ["Tech", "Tech"],
})

merged = returns.merge(ref, on=["date", "ticker"], how="left", indicator=True)
print(merged["_merge"].value_counts())

dropped = merged[merged["_merge"] == "left_only"]

# split by WHY the row dropped, not just THAT it dropped
missing_ticker_entirely = dropped[~dropped["ticker"].isin(ref["ticker"])]
missing_specific_date = dropped[dropped["ticker"].isin(ref["ticker"])]
print("ticker absent from ref table entirely:", missing_ticker_entirely["ticker"].unique())
print("ticker present but wrong date:\\n", missing_specific_date[["date", "ticker"]])`,
    trap: `Assuming indicator=True only gives you a tally of how many rows fell into each bucket -- the _merge column lives alongside the original row data in the SAME merged DataFrame, so filtering it reproduces the actual failed rows for inspection, not just a summary count to report.`,
    followUp: `If the drop turned out to be a dtype mismatch (date stored as an object/string on one side and datetime64 on the other) rather than a genuinely missing key, would indicator=True have caught it at all, or would every single row land in left_only regardless of whether a "matching" date technically existed on the other side?`,
  },
  {
    id: "qr-data-20261109-dataframe-fingerprint-hash",
    module: "data",
    title: "pd.util.hash_pandas_object: fingerprinting a whole DataFrame to decide whether to invalidate a downstream cache",
    difficulty: "warmup",
    question: `You've just rebuilt a daily price panel from a fresh vendor pull and want to confirm it's identical to yesterday's cached version before deciding whether to invalidate three hours of downstream feature computation. Comparing column by column with == is slow and fiddly with NaNs. What's a fast way to get one comparable fingerprint for an entire DataFrame?`,
    thinking: `Think of this as a caching problem, not a comparison problem: you don't need to know WHICH cells differ to decide whether to recompute everything downstream, you only need one cheap signal that says "something changed" or "nothing changed." pd.util.hash_pandas_object hashes each row of a DataFrame to a 64-bit integer, vectorized across columns, dtype-aware, and NaN-safe, so reducing that array to one number (summing it, say) gives a single fingerprint you can store alongside the cache and compare on the next run in O(n) time, with no NaN-equality edge cases to special-case yourself. It won't tell you WHAT changed if the fingerprints differ -- that's a real limitation if you need a diff -- but as a changed/unchanged gate before an expensive recompute, it's much cheaper than any full comparison.`,
    answer: `Use pd.util.hash_pandas_object(df) to hash every row to an int64, vectorized across all columns, then reduce that array to a single number (e.g. sum it) and store it as the cache's fingerprint. Comparing two fingerprints is O(1) to check; comparing two DataFrames cell-by-cell with NaN-safe logic is not. The tradeoff: it only answers "did anything change," not "what changed" -- you still need a real diff for that.`,
    python: `import pandas as pd
import numpy as np

df_yesterday = pd.DataFrame({
    "date": pd.to_datetime(["2026-01-02", "2026-01-05"]),
    "ticker": ["AAPL", "AAPL"],
    "close": [189.12, np.nan],  # NaN is fine -- hash_pandas_object is NaN-safe
})
df_today = df_yesterday.copy()

# fingerprint each frame: hash every row, then collapse to one number
fp_yesterday = pd.util.hash_pandas_object(df_yesterday, index=False).sum()
fp_today = pd.util.hash_pandas_object(df_today, index=False).sum()
print("unchanged:", fp_yesterday == fp_today)

# mutate one cell and watch the fingerprint move
df_today.loc[1, "ticker"] = "MSFT"
fp_today_changed = pd.util.hash_pandas_object(df_today, index=False).sum()
print("after mutation:", fp_yesterday == fp_today_changed)`,
    trap: `Trusting the fingerprint to tell you WHICH rows changed, not just WHETHER anything changed -- summing the per-row hashes collapses all location information, so use the full per-row hash array, not the sum, if you need to localize a difference rather than just gate a recompute.`,
    followUp: `If df_yesterday and df_today have the same data but a different ROW ORDER, would hash_pandas_object(..., index=False).sum() detect that as a difference, and is that the behavior you actually want for a caching gate?`,
  },
  {
    id: "qr-data-20261110-nullable-float-dtype",
    module: "data",
    title: "pandas' nullable Float64 dtype vs plain float64 for a column with missing values that still needs comparisons, not just arithmetic",
    difficulty: "core",
    question: `Your returns column is plain float64 and already has NaN for missing days -- arithmetic like .mean() and .sum() handles that fine via NaN propagation. A teammate suggests converting it to pandas' nullable "Float64" extension dtype instead. What does that actually buy you that NaN propagation on a regular float64 doesn't?`,
    thinking: `NaN on a regular float64 column is a normal float value that happens to compare as not-equal to everything, including itself -- so df["ret"] == df["ret"] is False exactly where a value is missing, which quietly works for some filters and breaks others, and a row-level boolean mask built from several float64 comparisons can't distinguish "definitely False" from "we don't actually know." The nullable Float64 dtype instead stores missingness as pd.NA, a real missing-value marker with Kleene (three-valued) logic -- comparisons against pd.NA come back as pd.NA, not silently False or True, so a mask correctly flags "unknown" instead of guessing. The real payoff shows up once this column has to interoperate with other nullable-typed columns (nullable Int64, boolean, string) in the same DataFrame -- pd.NA gives one consistent missing-value marker across all of them, instead of float64's NaN, object dtype's None, and nullable dtypes' pd.NA all meaning "missing" in three different, not-quite-compatible ways.`,
    answer: `Plain float64's NaN is a normal float, so comparisons against it (including NaN == NaN) quietly come back False instead of flagging "unknown" -- arithmetic like sum/mean happens to handle that correctly, but boolean masks don't. The nullable Float64 dtype stores missingness as pd.NA with proper three-valued (Kleene) logic, so a comparison against a missing value correctly returns pd.NA instead of a wrong-but-silent False. It also gives one consistent missing-value marker shared with nullable Int64/boolean/string columns in the same DataFrame, instead of three dtype-specific ways of spelling "missing."`,
    python: `import pandas as pd
import numpy as np

# plain float64: NaN is a real float, and NaN == NaN is False -- not "unknown"
plain = pd.Series([1.0, np.nan, 3.0])
print("plain float64, x == x:", (plain == plain).tolist())
# [True, False, True] -- row 1 silently reads as "not equal to itself"

# nullable Float64: missingness is pd.NA, with Kleene logic
nullable = plain.astype("Float64")
print("nullable Float64, x == x:", (nullable == nullable).tolist())
# [True, <NA>, True] -- row 1 correctly reads as "unknown", not False

# the difference matters once this feeds a boolean mask
mask_plain = plain > 2
mask_nullable = nullable > 2
print("plain mask:   ", mask_plain.tolist())     # [False, False, True] -- missing silently treated as "not > 2"
print("nullable mask:", mask_nullable.tolist())  # [False, <NA>, True]  -- missing correctly flagged as unknown`,
    trap: `Assuming the switch is purely cosmetic because .mean() and .sum() give the same answer either way -- the divergence shows up specifically in boolean comparisons and masks, which is exactly the code path (filtering, flagging) where silently-wrong-but-not-crashing is the most expensive kind of bug.`,
    followUp: `If a downstream boolean mask built from a nullable Float64 comparison contains pd.NA values, what happens when you use that mask directly in df[mask] -- does it raise, silently drop those rows, or something else?`,
  },
  {
    id: "qr-data-20261111-merge-suffix-collision",
    module: "data",
    title: "merge()'s default suffixes silently rename a non-key column you never meant to collide",
    difficulty: "core",
    question: `You merge a prices table and a fundamentals table on ["ticker", "date"]. Both tables happen to also have a column called "sector" (one from a pricing vendor's static reference data, one from the fundamentals vendor's own classification). After the merge, your code that reads df["sector"] throws a KeyError. What actually happened, and how do you decide which "sector" column should win?`,
    thinking: `pd.merge() only treats the columns you pass to "on" as join keys -- every other overlapping column name is left alone and silently renamed with the suffixes argument, which defaults to ("_x", "_y"). So "sector" from the left table becomes "sector_x" and from the right becomes "sector_y", and plain "sector" simply doesn't exist afterward -- that's the KeyError, not a merge failure. The real question underneath is a data-governance one, not a syntax one: two vendors' sector taxonomies usually disagree (GICS vs a proprietary scheme), so silently picking one by renaming is actually the safer default -- the dangerous version would be a merge that let one sector column silently overwrite the other without you ever being forced to pick.`,
    answer: `merge() only dedupes the join keys; any other overlapping column, like a non-key "sector" on both sides, gets renamed with suffixes ("sector_x", "sector_y" by default), so plain "sector" no longer exists after the merge -- that's the KeyError. The fix is to pass explicit, meaningful suffixes (or drop/rename one side's column before merging) and then deliberately choose which vendor's sector classification to keep, rather than relying on an accidental default.`,
    python: `import pandas as pd

prices = pd.DataFrame({
    "ticker": ["AAPL", "MSFT"], "date": ["2026-01-02", "2026-01-02"],
    "close": [190.1, 410.3], "sector": ["Information Technology", "Information Technology"],
})
fundamentals = pd.DataFrame({
    "ticker": ["AAPL", "MSFT"], "date": ["2026-01-02", "2026-01-02"],
    "pe": [31.2, 35.7], "sector": ["Technology Hardware", "Software"],  # different taxonomy
})

merged = prices.merge(fundamentals, on=["ticker", "date"], suffixes=("_px_vendor", "_fund_vendor"))
print(merged.columns.tolist())
# ['ticker', 'date', 'close', 'sector_px_vendor', 'pe', 'sector_fund_vendor']
# plain "sector" is gone by design -- you must now pick one explicitly
merged["sector"] = merged["sector_fund_vendor"]  # deliberate choice, not an accident`,
    trap: `"fixing" the KeyError by just grabbing merged["sector_x"] without checking what it actually contains -- the suffix you land on by default encodes which table was "left," not which vendor's classification is more reliable for your use case.`,
    followUp: `If you instead wanted pandas to raise immediately on ANY unexpected overlapping non-key column, rather than silently suffix it, what merge argument would you reach for, and what's the tradeoff of making every merge that strict?`,
  },
  {
    id: "qr-data-20261112-cross-merge-pairs",
    module: "data",
    title: "Cross join: building every ticker pair without a nested loop",
    difficulty: "core",
    question: `You have a list of 500 tickers and need every possible pair for a pairs-trading universe scan (500 choose 2 is about 124,750 pairs). How do you build that pair table in pandas without writing a nested Python loop, and what's the actual vectorized tool for it?`,
    thinking: `Think of this as a Cartesian product, not a join on a shared key -- you want every row of one list paired with every row of the same list, so there is no natural "on" column to give merge. Before reaching for a loop, size the problem: a cross join of n rows against itself produces n squared rows, so 500 tickers gives about 250,000 pairs, which is fine, but the same pattern on a universe of 5,000 names gives 25 million rows and starts to matter for memory. Also decide up front whether you want both orderings of a pair or just one, since that determines whether you need to filter the output after the join, not change how you build it.`,
    answer: `merge(..., how="cross") is the vectorized Cartesian product -- it pairs every row of the left frame with every row of the right frame with no shared key required. Self-merge a tickers frame this way, then filter to ticker_a less-than ticker_b to drop self-pairs and duplicate orderings. It replaces a Python nested loop or itertools.combinations built row by row, and scales as n squared, so sanity-check memory before using it on a universe beyond a few thousand names.`,
    python: `import pandas as pd

tickers = pd.DataFrame({"ticker": ["AAPL", "MSFT", "GOOG", "AMZN"]})

# how="cross" is the vectorized Cartesian product -- every row of the
# left frame paired with every row of the right frame, with no "on"
# key because there is nothing to match on.
pairs = tickers.merge(tickers, how="cross", suffixes=("_a", "_b"))

# a cross join of n rows with itself gives n*n rows, including
# self-pairs (AAPL, AAPL) and both orderings (AAPL, MSFT) and
# (MSFT, AAPL) -- neither is useful for a pairs-trading scan.
pairs = pairs[pairs["ticker_a"] < pairs["ticker_b"]].reset_index(drop=True)

# sanity check: this should match "n choose 2", not n*n
n = len(tickers)
expected = n * (n - 1) // 2
print("pairs built:", len(pairs), "expected:", expected)`,
    trap: `The textbook-wrong answer is a nested Python for loop, or itertools.combinations consumed one pair at a time to build rows -- it works but runs in pure Python, not vectorized pandas, and gets painfully slow past a few thousand names. The subtler version of the same mistake happens even with how="cross": forgetting the self-pair and double-ordering filter, so you silently keep (AAPL, AAPL) and count every real pair twice.`,
    followUp: `How would you cut the output down if you only wanted pairs within the same GICS sector, rather than the full cross-sector product?`,
  },
  {
    id: "qr-data-20261113-int32-id-overflow",
    module: "data",
    title: "Downcasting an int64 order-ID column to int32 to save memory can silently overflow and corrupt the join key",
    difficulty: "core",
    question: `Your order-event table has 400 million rows and an order_id column stored as int64. A teammate suggests downcasting it to int32 to cut the DataFrame's memory footprint in half before a join. Walk me through whether that's safe here, and what you'd check first.`,
    thinking: `Before downcasting any integer identifier, check what the actual VALUES span, not just how many rows there are -- int32 covers roughly plus or minus 2.1 billion, so this is about VALUE RANGE, not row count. If order_id is a sequentially-issued counter from an exchange or OMS that has been running for years across billions of events, it can easily exceed 2.1 billion even with far fewer than 400 million rows in this particular table, because the ID space is shared and monotonically increasing across the whole system's history, not reset per table. Downcasting with astype silently wraps a value that doesn't fit, rather than raising, so an ID of 2.3 billion becomes a negative, wrong number -- and if that corrupted value is the join key, you get a silent, wrong join: either missed matches or, worse, an accidental collision with another real (also wrapped) ID.`,
    answer: `Check the actual max(order_id) against the int32 range (about 2.147 billion) before downcasting any identifier or join key -- row count is irrelevant, only the value range matters. astype(int32) wraps silently rather than raising on overflow, so an out-of-range ID becomes a different, wrong number and can produce both missed and spuriously-matched join rows. If the ID space can plausibly exceed int32, either keep int64 or downcast only non-key columns.`,
    python: `import numpy as np
import pandas as pd

order_id = pd.Series([2_000_000_000, 2_200_000_000, 2_300_000_000], dtype="int64")

# int32 max is about 2.147 billion -- the third value is already over it
print("int32 range:", np.iinfo(np.int32).min, np.iinfo(np.int32).max)
print("max id in this column:", order_id.max())

# astype silently wraps on overflow instead of raising
downcast = order_id.astype("int32")
print(downcast.tolist())
# the 2.3 billion id becomes a large NEGATIVE number -- a different identity
# entirely, which is now the join key used downstream

# the safe check before downcasting any id/key column
safe_to_downcast = (
    order_id.max() <= np.iinfo(np.int32).max
    and order_id.min() >= np.iinfo(np.int32).min
)
print("safe to downcast to int32:", safe_to_downcast)`,
    trap: `Reasoning "this table only has 400 million rows, well under 2.1 billion, so int32 is fine" -- row count has nothing to do with it; the trap is confusing the cardinality of the table with the range of values a shared, system-wide, ever-incrementing ID has actually reached.`,
    followUp: `If the column instead held a per-day sequence number that resets to zero every morning, would int32 be safe, and what would you still want to double check?`,
  },
  {
    id: "qr-data-20261114-value-counts-sanity",
    module: "data",
    title: "value_counts(normalize=True) as a five-second sanity check before trusting a categorical column",
    difficulty: "warmup",
    question: `You're handed a new vendor's equity panel with a "listing_status" column you plan to filter on before building your universe. Before you write a single line of feature code, what's the first thing you check about that column, and how?`,
    thinking: `Before trusting any categorical column as a filter or join key, you want a cheap distributional sanity check, not a schema assumption. Call value_counts with normalize=True to see both the DISTINCT VALUES the column actually takes and what SHARE of rows each one holds -- a vendor's documentation might list four status codes, but the real data might only ever populate two of them, or might hold a stray lowercase variant and a NaN bucket that silently falls out of every filter you write. The normalize argument turns raw counts into fractions of the whole, which is what tells you whether a surprising category is a rounding error (well under 1% of rows) or a real chunk of your universe (15% of rows) you'd otherwise quietly drop. This is a thirty-second check that catches a huge share of "why did my universe shrink" bugs before they propagate.`,
    answer: `Run df["listing_status"].value_counts(normalize=True, dropna=False) first -- it shows every distinct value actually present, including NaN, as a fraction of total rows. That surfaces typos, unexpected casing, undocumented codes, and how much of the panel a NaN or "other" bucket represents, all before you write a single filter against assumed values.`,
    python: `import pandas as pd

panel = pd.DataFrame({
    "ticker": ["AAPL", "MSFT", "GOOG", "XYZ", "ABC"],
    "listing_status": ["Active", "active", "Active", None, "Suspended"],
})

# dropna=False is the key argument here -- without it, a NaN bucket
# (missing status) silently disappears from the summary instead of
# showing up as a share of the total you need to account for
counts = panel["listing_status"].value_counts(normalize=True, dropna=False)
print(counts)
# Active       0.4
# active       0.2   <- inconsistent casing, a distinct category to pandas
# NaN          0.2
# Suspended    0.2

# normalize the casing BEFORE filtering, now that the check caught it
panel["listing_status_clean"] = panel["listing_status"].str.lower()
active_mask = panel["listing_status_clean"] == "active"
print(panel.loc[active_mask, "ticker"].tolist())`,
    trap: `Calling value_counts() without dropna=False and concluding the column is "clean" because every visible bucket looks reasonable -- the default silently excludes NaN from both the counts and the denominator, so a column that's actually 20% missing can look like it only has three tidy categories.`,
    followUp: `If "Active" and "active" turn out to both be valid vendor codes meaning different things (not a casing bug), how would that change your filter?`,
  },
  {
    id: "qr-data-20261115-concat-axis1-duplicate-columns",
    module: "data",
    title: "pd.concat along axis=1 doesn't check for duplicate column names, and selecting that column later no longer returns a Series",
    difficulty: "warmup",
    question: `You pd.concat two DataFrames along axis=1 that happen to both have a column called "price" -- pandas doesn't raise an error. What actually happens to the result, and why is that dangerous?`,
    thinking: `When you concat along axis=1, pandas is just gluing the two frames' columns together side by side after aligning on the index -- it has no concept of a "key" the way merge does, so it never checks whether a column name already exists. You end up with two columns both named "price" sitting next to each other in the same DataFrame. The dangerous part is what happens next: df["price"] no longer returns a Series, it returns a DataFrame with two columns, and code written assuming a Series (like price.shift(1) expecting a 1-D result, or arithmetic that broadcasts elementwise) can fail in a confusing way, or worse, silently produce a wrong shape that only errors several steps downstream.`,
    answer: `concat(axis=1) aligns by index only, never by column name, so duplicate column names are allowed and both columns survive. df["price"] then returns a 2-column DataFrame, not a Series -- any code downstream that assumes a 1-D Series breaks or misbehaves silently. Check for name collisions before concatenating, or rename one side first, the way merge's suffixes parameter forces you to.`,
    python: `import pandas as pd

a = pd.DataFrame({"ticker": ["AAPL", "MSFT"], "price": [190.0, 410.0]})
b = pd.DataFrame({"ticker": ["AAPL", "MSFT"], "price": [191.5, 408.0]})  # same column name, different source

# no error here -- concat(axis=1) only aligns on the INDEX, never checks column names
combined = pd.concat([a, b], axis=1)
print(combined.columns.tolist())  # ['ticker', 'price', 'ticker', 'price']

# this is the silent trap: selecting "price" no longer gives a Series
maybe_series = combined["price"]
print(type(maybe_series))  # DataFrame, not Series

# guard rail: fail loudly before concatenating instead of discovering it downstream
overlap = a.columns.intersection(b.columns)
if len(overlap) > 0:
    raise ValueError("duplicate columns before concat: " + str(list(overlap)))`,
    trap: `Assuming a KeyError or ValueError would show up immediately if something's wrong -- there's no error, just a column selection that returns the wrong type two steps later, which is what makes this so easy to ship.`,
    followUp: `How would you make this a loud failure instead of a silent one, before concatenating two frames you don't fully trust?`,
  },
  {
    id: "qr-data-20261116-vendor-composite-id-regex-extract",
    module: "data",
    title: "Splitting a composite vendor identifier field with str.extract instead of a Python loop",
    difficulty: "core",
    question: `A vendor sends every instrument as one string field like "AAPL US Equity" or "700 HK Equity" -- ticker, then a country/exchange code, then a security type, separated by spaces. You need three clean columns (ticker, exchange, sec_type) out of 5 million rows. How do you do it without a Python-level loop?`,
    thinking: `Before writing anything, notice the field has a fixed, regular structure -- always ticker, then a short code, then a type -- which means it's a job for a vectorized regex, not row-by-row string splitting. Pandas' str accessor methods like extract run a compiled regex across the whole Series in one C-level pass, so the cost is roughly one scan over 5 million strings, not 5 million individual Python function calls. The one wrinkle is that tickers themselves can contain a space (some genuinely do), so you want the regex anchored on the LAST two tokens (exchange, type) rather than the first, otherwise a greedy split silently grabs the wrong piece as the ticker.`,
    answer: `Use Series.str.extract with a regex that captures three named groups, anchored so the exchange code and security type are matched from the end of the string rather than assuming the ticker itself is a single token. That runs as one vectorized pass over the whole Series instead of looping row by row, and extract's capture groups map directly onto new columns in one call.`,
    python: `import pandas as pd

ids = pd.Series(["AAPL US Equity", "700 HK Equity", "BRK A US Equity"])

# anchor on the LAST two tokens (exchange, sec_type) so a multi-word
# ticker like "BRK A" doesn't get split in the wrong place
pattern = r"^(?P<ticker>.+) (?P<exchange>[A-Z]{2}) (?P<sec_type>[A-Za-z]+)$"

parsed = ids.str.extract(pattern)
print(parsed)

# the wrong way: looping with apply forces a Python-level call per row
# instead of one vectorized regex pass over the whole Series, and it
# still has to handle the "BRK A" case by hand
# parsed_slow = ids.apply(lambda s: s.split(" "))`,
    trap: `Splitting on every space with str.split and taking fixed positions -- a ticker that itself contains a space (BRK A, or a share-class suffix) shifts every downstream field over by one, and the bug only shows up on the handful of rows where it happens, not in a quick visual check of the first few rows.`,
    followUp: `How would you validate that every row actually matched the pattern, instead of silently getting NaN in all three columns for the rows that didn't?`,
  },
  {
    id: "qr-data-20261117-values-vs-to-numpy-vs-array",
    module: "data",
    title: "DataFrame.values vs .to_numpy() vs .array: three ways to drop into numpy, and which one silently upcasts",
    difficulty: "core",
    question: `You call .values on a DataFrame that has one nullable integer column and one float column, then feed the result into a numpy function. What actually comes back, and how is that different from .to_numpy() or pulling .array off a single column?`,
    thinking: `A DataFrame is really a collection of per-column arrays, and ".values" has to smash them into ONE 2D array, which only works if numpy can find a single dtype that holds every column. Two plain numeric dtypes just upcast to the wider one, which is usually harmless. But a nullable extension dtype (Int64, holding pd.NA) can't be represented as a numpy float or int at all without losing its missing-value marker, so pandas falls back to dtype=object -- and an object array run through a numpy function either throws a confusing error or silently falls back to slow elementwise Python calls instead of vectorized code. .to_numpy() does the same materialization but lets you say dtype= and na_value= explicitly instead of letting pandas guess. .array skips the 2D cast entirely and hands you that one column's real ExtensionArray, nullability intact.`,
    answer: `.values returns one 2D array and picks a single dtype that can hold every column -- two plain numeric dtypes just upcast, but a nullable Int64 column with pd.NA has no numpy equivalent, so the whole array silently falls back to dtype=object. .to_numpy() does the same materialization but lets you pass dtype= and na_value= explicitly instead of guessing. .array on one column skips the cast altogether and returns that column's own ExtensionArray, the only one of the three that keeps the nullable marker intact.`,
    python: `import pandas as pd
import numpy as np

df = pd.DataFrame({
    "shares": pd.array([100, 250, None], dtype="Int64"),  # nullable int, can hold NA
    "price": [190.1, 410.2, 55.0],
})

# .values forces one homogeneous 2D array -- the nullable Int64 column
# can't be represented as plain float or int with NA intact, so the
# WHOLE array silently falls back to dtype=object
print(df.values.dtype)  # object

# .to_numpy() lets you say what you actually want instead of guessing
clean = df.to_numpy(dtype="float64", na_value=np.nan)
print(clean.dtype)      # float64, NA explicitly mapped to nan

# .array on one column skips the cast and keeps the real dtype
print(df["shares"].array.dtype)  # Int64 -- still nullable, no cast at all`,
    trap: `Assuming .values and .to_numpy() always agree -- for any DataFrame with a nullable extension dtype column, .values can quietly fall back to dtype=object, and a numpy function run on an object array either errors confusingly or does slow Python-level work instead of vectorized code, with no warning either way.`,
    followUp: `If you needed to keep nullable semantics all the way into a numpy array for a downstream model that only accepts plain float64, how would you represent a missing share count without risking it collide with a real value?`,
  },
  {
    id: "qr-data-20261118-cummax-running-high",
    module: "data",
    title: "groupby().cummax() for a per-ticker running high, and why the running max staying NaN-safe doesn't make the rest of the row NaN-safe",
    difficulty: "core",
    question: `You need a "distance from the running high" feature across a panel of (date, ticker) rows. A teammate writes a Python loop tracking each ticker's max-so-far by hand. How do you do this with cummax() instead, and what actually breaks if the panel has rows missing for days a ticker didn't trade?`,
    thinking: `cummax at each row looks back over every prior row in the same group and keeps the largest value seen so far -- exactly a running high, with no loop. The subtlety is that "prior row" means prior ROW, not prior calendar day: cummax only cares about order, not spacing, so a gap in trading history between two rows doesn't confuse it at all. A reindexed panel is a different story. If missing-day rows get plugged in with NaN price, cummax by default skips NaN and just carries the last real max forward, so the running high itself still looks correct. But any OTHER feature computed off that same row's own price column, not the running max, will still be NaN unless you forward-fill price first -- the running max being NaN-safe says nothing about the rest of the row.`,
    answer: `Sort by date within each ticker, then df.groupby("ticker")["price"].cummax() returns, at every row, the largest price seen for that ticker up to and including that row, correctly skipping NaN, with no manual loop needed even across gaps. "Distance from high" is then price / running_max - 1. The gap subtlety is about the price column, not the running max itself: a reindexed panel's missing-day rows have NaN price, and cummax politely carries the prior max forward through them, but ffill-ing price first is still needed for any other feature on that same row that depends on having a real price value.`,
    python: `import pandas as pd
import numpy as np

panel = pd.DataFrame({
    "ticker": ["AAA"] * 5,
    "date": pd.date_range("2026-01-01", periods=5, freq="D"),
    "price": [100.0, 108.0, np.nan, 95.0, 112.0],  # NaN = no trade that day
}).sort_values(["ticker", "date"])

# cummax ignores the NaN row and carries the prior max forward --
# no loop, and a gap in trading doesn't break the running high
panel["running_high"] = panel.groupby("ticker")["price"].cummax()

# "how far off its peak" -- still undefined on the NaN-price row,
# even though running_high itself is perfectly well-defined there
panel["pct_off_high"] = panel["price"] / panel["running_high"] - 1

print(panel[["date", "price", "running_high", "pct_off_high"]])`,
    trap: `Assuming cummax's NaN-tolerance means the whole row is safe to use. The running high carries forward correctly through a gap, but the row's own price is still NaN there, so pct_off_high (or any other feature built straight from price) is NaN too on that row -- cummax being NaN-safe doesn't make the rest of the row NaN-safe.`,
    followUp: `How would you adapt this to a genuine rolling 252-trading-day high instead of an all-time running high, and why can't .rolling(252).max() be dropped in the same way cummax was here on a panel with gaps?`,
  },
  {
    id: "qr-data-20261119-pivot-table-duplicate-aggregation",
    module: "data",
    title: "pivot_table() silently averages duplicate (index, columns) pairs; pivot() refuses instead",
    difficulty: "core",
    question: `You have a trade-level DataFrame with columns date, ticker, and price, with potentially multiple trades printed for the same (date, ticker) pair on busy days. You call df.pivot(index='date', columns='ticker', values='price') and it raises a ValueError about duplicate entries, so you switch to df.pivot_table(index='date', columns='ticker', values='price') instead, and it runs fine. What did pivot_table do differently, and why might that be the wrong fix?`,
    thinking: `pivot() and pivot_table() look interchangeable until you hit duplicate (index, columns) pairs. pivot() enforces that each cell maps to exactly one value, so a collision raises a loud ValueError -- that error IS the useful signal that your data has duplicate rows for one key. pivot_table() has a default aggfunc of mean, so instead of erroring it silently blends every duplicate into one averaged number with no warning at all. Switching tools just to make the error go away treats the symptom, not the cause, and quietly changes what the resulting number even means: an intraday mean of trade prints is rarely what you actually want for something like end-of-day price, where you'd want the last print or a volume-weighted average instead. Use pivot_table deliberately, with an aggfunc you chose on purpose, not as a silent escape hatch from pivot's complaint.`,
    answer: `pivot() raises because it requires one value per (index, columns) cell and found more than one, which is a loud, correct signal that there are duplicate (date, ticker) rows. pivot_table() has a default aggfunc of mean, so it silently averages every duplicate into one number, making the error disappear without fixing the underlying duplication -- and an intraday mean of trade prints is rarely the number you actually want (last price or VWAP usually is). Switch to pivot_table deliberately with an aggfunc you chose, never to make an inconvenient error go away.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "date": ["2026-01-02", "2026-01-02", "2026-01-02", "2026-01-03"],
    "ticker": ["AAPL", "AAPL", "MSFT", "AAPL"],
    "price": [190.0, 192.0, 410.0, 195.0],   # two AAPL prints on Jan 2
})

# pivot() demands a unique (date, ticker) cell -- this raises ValueError,
# which is pivot CORRECTLY telling you the data has duplicate prints
try:
    trades.pivot(index="date", columns="ticker", values="price")
except ValueError as e:
    print("pivot raised:", e)

# pivot_table()'s default aggfunc="mean" hides the duplication by
# silently averaging 190.0 and 192.0 into 191.0 -- no warning at all
quiet_mean = trades.pivot_table(index="date", columns="ticker", values="price")
print(quiet_mean.loc["2026-01-02", "AAPL"])  # 191.0 -- is that the number you wanted?

# decide the aggregation on purpose instead -- e.g. last print of the day
closing = trades.pivot_table(index="date", columns="ticker", values="price", aggfunc="last")
print(closing.loc["2026-01-02", "AAPL"])  # 192.0`,
    trap: `Treating pivot_table as a drop-in replacement for pivot whenever pivot complains, rather than reading the error as a real data-quality flag. The silent mean can be badly wrong for something like a last trade price or open interest, where averaging duplicates changes the quantity's meaning entirely.`,
    followUp: `If the duplicate rows are actually bid and ask quotes mislabeled as both being 'price', would changing aggfunc fix the real problem, or does the data need to be split into two separate columns before any pivot?`,
  },
  {
    id: "qr-data-20261120-unstack-sparse-panel-memory",
    module: "data",
    title: "unstack() on a sparse (date, ticker) panel allocates a dense NaN-filled grid -- and can blow up memory on a universe that grew over time",
    difficulty: "core",
    question: `You have a long-format DataFrame indexed by (date, ticker) with about 8 million real rows -- your universe grew from 200 names in 2010 to 3000 by today, so most (date, ticker) pairs from the early years simply never existed. A teammate calls df['ret'].unstack('ticker') to get a wide date-by-ticker return matrix for a correlation calc, and the process runs out of memory. Why does a reshape of 8 million rows blow up, and what's the fix?`,
    thinking: `unstack() has to produce a RECTANGULAR grid: every date gets a cell for every ticker that appears anywhere in the whole index, even dates where that ticker had no row at all. Those missing combinations don't vanish, they become explicit NaN cells. So the output size isn't bounded by how many real rows you have, it's bounded by (number of distinct dates) times (number of distinct tickers) -- here, roughly (number of trading days since 2010) times 3000, which can be an order of magnitude bigger than the 8 million real observations once you count every early-history NaN for tickers that didn't exist yet. The real rows are sparse; the unstacked grid is dense by construction. Before reaching for unstack on a growing universe, ask whether you actually need the full rectangle (e.g. for a correlation matrix that only needs a common date range anyway) or whether a pivot restricted to a later, denser sub-period, or a sparse-aware structure, gets you the same answer without materializing years of guaranteed-empty cells.`,
    answer: `unstack() must produce a dense rectangle of (all dates) by (all tickers that ever appear), so every combination that was never actually observed still gets materialized as an explicit NaN cell. With a universe that grew from 200 to 3000 names, most of that rectangle in the early years is pure NaN padding for tickers that didn't exist yet, so the output can be far larger than the 8 million real rows. Restrict to a sub-period where the universe is reasonably dense before unstacking, or compute the correlation matrix directly from the long frame (e.g. via pivot on a trimmed date range, or a groupby-based pairwise computation) instead of materializing the full historical rectangle.`,
    python: `import pandas as pd
import numpy as np

# toy version of the shape, not the scale: universe grows over time
rng = np.random.default_rng(0)
early = pd.DataFrame({
    "date": pd.to_datetime(["2010-01-04"] * 2),
    "ticker": ["AAA", "BBB"],
    "ret": rng.normal(0, 0.01, 2),
})
late = pd.DataFrame({
    "date": pd.to_datetime(["2026-01-02"] * 5),
    "ticker": ["AAA", "BBB", "CCC", "DDD", "EEE"],
    "ret": rng.normal(0, 0.01, 5),
})
panel = pd.concat([early, late]).set_index(["date", "ticker"])["ret"]

wide = panel.unstack("ticker")
print(wide.shape)          # (2, 5) -- every date x every ticker ever seen
print(wide.isna().mean().mean())  # a large NaN fraction even in this tiny example

# cheaper for a correlation calc: restrict to dates where the universe
# is actually dense, instead of unstacking the full sparse history
dense_period = panel.loc["2026-01-02":]
corr_input = dense_period.unstack("ticker")
print(corr_input.shape)    # only the recent, fully-populated tickers`,
    trap: `Assuming a reshape "just rearranges the same data" and therefore costs roughly the same memory either way. unstack changes the data's shape class entirely -- from sparse-by-construction (only real observations stored) to dense-by-construction (every combination stored) -- and that distinction, not the row count, is what determines memory use.`,
    followUp: `If you genuinely need the full historical wide matrix (e.g. for a rolling covariance that must cover 2010 onward), what pandas dtype or storage strategy keeps the sparsity instead of paying for every NaN cell?`,
  },
  {
    id: "qr-data-20261121-merge-dtype-mismatch-silent-empty",
    module: "data",
    title: "A merge on mismatched key text (trailing whitespace, different case) can silently return zero matched rows instead of raising",
    difficulty: "warmup",
    question: `You merge a daily prices DataFrame to a reference table on ticker, and the merged result comes back completely empty -- zero rows -- even though printing both tables shows what looks like the exact same tickers. Nothing raises an error. What's the likely cause, and how do you catch this reliably?`,
    thinking: `merge() compares key values for exact equality, not "looks the same when printed." A trailing space, a different case ("AAPL" vs "aapl"), or a stray non-breaking character from a fixed-width upstream file is invisible in a normal print() but makes the strings unequal byte-for-byte, so every row fails to match and the join quietly returns nothing. Because nothing raises, this looks identical on the surface to "these two tables genuinely don't share any tickers," which is a very different (and much more alarming) explanation that you'd investigate completely differently. Before trusting an unexpectedly small or empty merge result, check exact equality directly on a known-overlapping pair of keys, and inspect dtypes and string lengths, not just printed values.`,
    answer: `Almost certainly a whitespace, casing, or encoding mismatch in the key column that's invisible when printed but makes the strings unequal byte-for-byte, so merge's exact-equality comparison matches nothing. Verify by checking key_a == key_b directly on a pair you expect to match, and by comparing len() or repr() of the values -- then normalize both sides (strip, upper-case, re-encode) before joining, rather than concluding the tables simply don't overlap.`,
    python: `import pandas as pd

prices = pd.DataFrame({
    "ticker": ["AAPL", "MSFT", "GOOG"],
    "close": [195.0, 410.0, 175.0],
})
ref = pd.DataFrame({
    "ticker": ["AAPL ", "MSFT ", "GOOG "],   # trailing space from a fixed-width upstream file
    "sector": ["Tech", "Tech", "Tech"],
})

merged = prices.merge(ref, on="ticker", how="inner")
print(len(merged))   # 0 -- looks like "no overlap" at first glance

# the strings ARE different byte-for-byte: trailing whitespace is invisible when printed
print(prices["ticker"].iloc[0] == ref["ticker"].iloc[0])  # False
print(repr(ref["ticker"].iloc[0]))                        # 'AAPL ' -- the space shows up now

# fix: normalize keys before joining
prices["ticker"] = prices["ticker"].str.strip()
ref["ticker"] = ref["ticker"].str.strip()
fixed = prices.merge(ref, on="ticker", how="inner")
print(len(fixed))   # 3`,
    trap: `Concluding from an empty merge that "these two tables just don't share any names" and moving on to a different data source, instead of first verifying exact equality on a pair of keys you believe should match.`,
    followUp: `How would you build a standing pre-merge key audit (e.g. a small assertion or logging step) that catches this class of bug automatically, before it ever reaches a silent empty-looking result downstream?`,
  },
  {
    id: "qr-data-20261122-left-merge-int-to-float",
    module: "data",
    title: "A left merge turning an int64 column into float64 because of introduced NaNs",
    difficulty: "warmup",
    question: `You left-merge a trades DataFrame onto a reference table to pull in a share_count column that was int64 in the reference table. After the merge, share_count is float64, and a couple of values show up as NaN. Nobody touched the dtype on purpose. What happened, and why does it matter downstream?`,
    thinking: `pandas has no native "missing integer." A left merge keeps every row from the left side even when a key has no match on the right, and an unmatched row needs something to put in share_count -- there's no int64 representation of "nothing here," so pandas silently upcasts the whole column to float64 so it can use NaN as the placeholder. This isn't a bug, it's a type-system constraint: NaN is a float, full stop. The real risk is downstream -- code that assumes share_count is always a whole number (comparisons, bitwise ops, formatting as an integer, using it as a groupby key) can now behave oddly or raise, and the float64 upcast can also quietly lose precision for very large integers past 2**53. Check dtypes right after every merge, don't assume they survive.`,
    answer: `A left merge that fails to match some rows has to fill those slots with something, and pandas has no native integer NaN, so it upcasts the whole column to float64 to make room for NaN. It's not a bug -- it's exposing that some rows genuinely didn't match. Fix: check the merge's match rate, and if you need to keep the column as an integer afterward, use pandas' nullable Int64 dtype instead of plain int64, or fillna with a sentinel before casting back down.`,
    python: `import pandas as pd

trades = pd.DataFrame({"ticker": ["AAPL", "MSFT", "ZZZZ"]})
ref = pd.DataFrame({
    "ticker": ["AAPL", "MSFT"],
    "share_count": pd.array([16_000_000_000, 7_400_000_000], dtype="int64"),
})

merged = trades.merge(ref, on="ticker", how="left")
print(merged["share_count"].dtype)         # float64, not int64 -- ZZZZ had no match
print(merged["share_count"].isna().sum())  # 1

# fix: use pandas' nullable Int64 so unmatched rows become pd.NA, not a float upcast
ref["share_count"] = ref["share_count"].astype("Int64")
merged_safe = trades.merge(ref, on="ticker", how="left")
print(merged_safe["share_count"].dtype)        # Int64 -- stays integer-typed
print(merged_safe["share_count"].tolist())     # [16000000000, 7400000000, <NA>]`,
    trap: `Not checking merge output dtypes at all, then being surprised weeks later when an integer comparison or a groupby on share_count behaves strangely only for the handful of rows that came from unmatched keys.`,
    followUp: `What's the actual precision risk of silently living with the float64 upcast here, given float64 can only exactly represent integers up to 2**53?`,
  },
  {
    id: "qr-data-20261124-explode-multi-leg-trade-list",
    module: "data",
    title: "explode() turning a comma-separated multi-leg instrument list into one row per leg, while keeping a stable parent trade_id key",
    difficulty: "warmup",
    question: `You get a trade blotter where one row represents a multi-leg options trade, and the legs are stored as a single comma-separated string like "AAPL_240119_150C,AAPL_240119_150P" in one column. You need one row per leg, each still tagged with its parent trade_id and trade-level fields like trader and timestamp, to compute leg-level P&L. How do you reshape this without a Python for-loop over rows?`,
    thinking: `The key tool is a column of actual Python lists plus DataFrame.explode(), which turns list-like values into one row per element while automatically repeating every other column's value across the new rows. You don't need to manually track which parent row a new row came from -- explode preserves the original index, so trade_id and all trade-level columns are already correctly duplicated for you. Two things to watch: explode needs real list objects, not raw comma strings, so split first with str.split(","); and the result's index has duplicates (one per leg from the same trade), so if downstream code assumes a unique index, pass ignore_index=True or call reset_index() right after.`,
    answer: `Split the comma string into a list with str.split(","), then call DataFrame.explode() on that column -- it expands each list into its own row and automatically repeats every other column's value for that original row, keyed by the preserved original index. Follow with ignore_index=True (or reset_index) if downstream code needs a unique index, since explode otherwise leaves duplicate index values on rows that came from the same parent trade.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "trade_id": [1, 2],
    "trader": ["alice", "bob"],
    "legs": ["AAPL_240119_150C,AAPL_240119_150P", "SPY_240216_480C"],
})

# explode needs list-like values, not raw text -- split first
trades["legs"] = trades["legs"].str.split(",")

# one row per leg; trade_id and trader repeat automatically via the preserved index
legs = trades.explode("legs", ignore_index=True).rename(columns={"legs": "instrument"})
print(legs)
#    trade_id trader       instrument
# 0         1  alice  AAPL_240119_150C
# 1         1  alice  AAPL_240119_150P
# 2         2    bob   SPY_240216_480C`,
    trap: `Looping over rows with iterrows() and manually re-appending the parent's trade_id to a fresh list for each leg -- it works but is slow and easy to get subtly wrong, like forgetting to copy a trade-level column, where explode performs the row duplication correctly by construction.`,
    followUp: `What does explode() do if a few rows in "legs" are already NaN instead of a list, rather than a real multi-element list -- does it drop those rows, or keep one row with a NaN value?`,
  },
  {
    id: "qr-data-20261123-merge-validate-param",
    module: "data",
    title: "merge()'s validate parameter catches a silent duplicate-key join explosion before it corrupts downstream row counts",
    difficulty: "core",
    question: `You merge a daily positions DataFrame with a reference table on ticker, expecting a clean one-to-one match per day. The reference table actually has two rows for one ticker (a stale duplicate from an old data load). After the merge your row count triples for that ticker's dates and every per-day aggregate downstream is now wrong, with no error raised. What would have caught this before it shipped?`,
    thinking: `pandas merge() does exactly what you ask: it matches every row on the left and right side that share key values and returns the Cartesian product of all matches, including duplicates. It doesn't know which side you thought was unique and won't warn you an input violated that assumption -- you verify your own key uniqueness. Before merging, check ref.duplicated(subset=["ticker"]).any(), or just pass validate="one_to_one" (or "many_to_one"/"one_to_many", matching what you actually expect) to merge itself. It raises a MergeError immediately if the key cardinality doesn't match your stated expectation, instead of letting a silent row-count blowup slip downstream where it's much harder to trace back to its source.`,
    answer: `merge() silently returns the Cartesian product of matching keys on both sides, so a duplicate key on the supposedly-unique side multiplies rows with no error. Pass validate="one_to_one" (or the appropriate one_to_many/many_to_one) to merge() -- it raises immediately if the actual key cardinality doesn't match what you expected, catching the bug at the join instead of three analysis steps downstream.`,
    python: `import pandas as pd

positions = pd.DataFrame({
    "date": ["2026-01-02", "2026-01-03"],
    "ticker": ["AAPL", "AAPL"],
    "shares": [100, 100],
})
# a stale duplicate row snuck into the reference table
ref = pd.DataFrame({"ticker": ["AAPL", "AAPL"], "sector": ["Tech", "Tech"]})

# silent: row count triples for AAPL, no error
blown_up = positions.merge(ref, on="ticker", how="left")
print(len(blown_up))  # 4, not 2

# validate catches it immediately instead of three steps downstream
try:
    positions.merge(ref, on="ticker", how="left", validate="many_to_one")
except pd.errors.MergeError as e:
    print("caught:", e)`,
    trap: `Assuming a reference/lookup table is unique on its key just because it's "supposed to be," and only discovering the duplicate when a downstream sum or count looks mysteriously too large.`,
    followUp: `If validate="one_to_one" raises in production on a table that's almost always clean, how would you design the pipeline to fail loudly but not block a legitimate one-off edge case, like a corporate action producing two legitimate rows for one day?`,
  },
  {
    id: "qr-data-20261125-compare-two-vendor-snapshots",
    module: "data",
    title: "DataFrame.compare() for row-level diffing two vendor snapshots of the same table, instead of a manual merge-and-subtract",
    difficulty: "core",
    question: `You receive two CSV snapshots of yesterday's position file from two different vendor feeds that are supposed to represent the same book. You want a quick report of exactly which cells differ between them, not just which rows. What's the cleanest way to do this in pandas, and what has to be true about the two DataFrames first?`,
    thinking: `Two DataFrames you want to diff cell-by-cell need the same shape, the same row index, and the same columns before you can compare them meaningfully -- that's the real prerequisite, not a syntax detail. If the two vendor files aren't already aligned, for example one sorted differently or indexed by row number instead of position ID, you have to set_index on a stable key like account or ticker first, or compare() just lines up garbage against garbage. Once aligned, compare() is the right tool over a manual merge-then-subtract: it returns only the cells that actually differ, side by side as self/other, with everything identical collapsed to NaN, which is exactly the shape of report an operations desk wants -- a short list of discrepancies, not a full reprinted table.`,
    answer: `Set both DataFrames to the same index, a stable key like position ID or ticker rather than row order, and the same column set, then call df1.compare(df2). It returns only the differing cells, shown as self vs other with matching cells as NaN, which is a cleaner audit trail than merging on the key and subtracting every numeric column by hand. It raises if the two frames don't already share identical shape and labels, which is the real prerequisite.`,
    python: `import pandas as pd

vendor_a = pd.DataFrame({
    "position_id": ["P1", "P2", "P3"],
    "shares": [100, 200, 300],
    "price": [50.0, 75.5, 20.0],
}).set_index("position_id")

vendor_b = pd.DataFrame({
    "position_id": ["P2", "P1", "P3"],  # arrives in a different row order
    "shares": [200, 100, 305],          # P3's shares disagree
    "price": [75.5, 50.0, 20.0],
}).set_index("position_id")

# align on the index first -- compare() needs identical row order and labels
vendor_b_aligned = vendor_b.reindex(vendor_a.index)

diff = vendor_a.compare(vendor_b_aligned)
print(diff)
# only P3's "shares" column shows up, as self=300 / other=305 -- everything
# identical collapses to NaN instead of being reprinted`,
    trap: `Calling compare() straight on two freshly-loaded CSVs without checking row order first -- if the index isn't aligned, every row looks like a mismatch even when the underlying data agrees, because compare() matches by position/label, not by searching for the matching row.`,
    followUp: `If the two vendors use slightly different column names for the same field, like shares versus quantity, what has to happen before compare() can even run?`,
  },
  {
    id: "qr-data-20261126-loc-slice-unsorted-index",
    module: "data",
    title: "Slicing a DatetimeIndex with .loc assumes the index is sorted -- an out-of-order append breaks it loudly, not silently",
    difficulty: "warmup",
    question: `You load a vendor's daily price file into a DataFrame indexed by date and run prices.loc['2024-03-01':'2024-03-31'] to pull March. For one ticker the vendor sent a late correction that got appended to the bottom of the file instead of inserted in date order. What actually happens when you range-slice a DatetimeIndex with .loc once it's no longer sorted, and how do you guard against it?`,
    thinking: `The first instinct is that .loc on a datetime index just filters by date, so row order shouldn't matter -- but label-based range slicing relies on the index being sorted to find the slice boundaries directly, the same way you'd binary-search a sorted list. Append one row out of order and the index is no longer monotonic, so pandas can't locate the boundaries the fast way anymore. The good news is this usually fails LOUDLY: a date-range .loc slice on a non-monotonic index typically raises a KeyError rather than guessing and returning the wrong rows. The practical risk isn't silently-wrong output, it's that code which has worked for months suddenly throws in production on the one day a correction lands out of order -- and the tempting "fix" under deadline pressure is to catch the exception rather than fix the actual sortedness problem. The real fix costs one line: sort_index() right after any append or concat, or check index.is_monotonic_increasing before relying on range-based .loc downstream.`,
    answer: `Pandas' .loc range slicing on a DatetimeIndex assumes the index is sorted; it uses that order to find the slice boundaries directly rather than scanning every row. An out-of-order append breaks that assumption, and pandas typically raises a KeyError on the next date-range slice rather than silently returning wrong rows. Guard against it by calling sort_index() immediately after any append or concat, or by asserting index.is_monotonic_increasing before relying on range-based .loc slicing downstream.`,
    python: `import pandas as pd

dates = pd.to_datetime(["2024-03-01", "2024-03-02", "2024-03-03"])
prices = pd.DataFrame({"close": [100.0, 101.0, 99.5]}, index=dates)

# a late correction gets appended to the bottom instead of merged in order
late_fix = pd.DataFrame({"close": [100.5]}, index=pd.to_datetime(["2024-03-01"]))
prices = pd.concat([prices, late_fix])

print(prices.index.is_monotonic_increasing)
# False -- the index no longer increases monotonically

try:
    prices.loc["2024-03-01":"2024-03-03"]
except KeyError as e:
    print("sliced on unsorted index:", e)

# the fix: sort right after any append/concat, before relying on range slicing
prices = prices.sort_index()
print(prices.loc["2024-03-01":"2024-03-03"])`,
    trap: `Catching the KeyError and falling back to manual row-by-row filtering, instead of just sorting the index once -- treating a sortedness bug as an exception-handling problem rather than a data-hygiene one.`,
    followUp: `If the same ticker legitimately has two rows for the same date -- an intraday correction and the original print both kept -- what changes about whether sort_index() alone is enough?`,
  },
  {
    id: "qr-data-20261127-merge-asof-nearest-leakage",
    module: "data",
    title: "merge_asof's direction=\"nearest\" can match a trade to a quote timestamped AFTER the trade, pulling future information into a backtest",
    difficulty: "core",
    question: `You're joining a trade blotter to a quote snapshot table using pd.merge_asof(trades, quotes, on="ts", direction="nearest") to attach the prevailing bid/ask to each trade. For trades that land roughly halfway between two quote updates, what does "nearest" actually pick, and why is that a problem for anything you plan to backtest?`,
    thinking: `Walk through the three direction options concretely. "backward" (the default) only ever looks at rows with quote timestamp less than or equal to the trade timestamp -- the quote that was already posted when the trade happened, which is the only thing a trader could actually have seen. "forward" only looks at timestamps greater than or equal to the trade. "nearest" picks whichever of those two is closer in absolute time, with no regard for which side of the trade it falls on -- so a trade that lands 400ms after one quote update and 380ms before the next quote update gets matched to the next quote, one that did not exist yet when the trade happened. For research questions like "how did the quote look right after each trade" that is fine and intentional. For anything meant to simulate what you could have done at trade time -- computing the spread you crossed, or using the matched quote as a feature -- nearest quietly leaks a small amount of the future into every such row, and because it is driven by whichever side happens to be closer, the leak is not even consistent in direction from row to row, making it hard to spot by eyeballing a handful of examples.`,
    answer: `direction="nearest" matches each trade to whichever quote timestamp is closest in absolute time, regardless of whether that quote was posted before or after the trade -- so roughly half the time it attaches a quote that did not exist yet at the trade's timestamp, leaking a small amount of future information. For anything simulating what was knowable at trade time, such as the spread crossed or a decision-time feature, use direction="backward", which only ever matches quotes already posted by the trade timestamp. nearest is appropriate only for descriptive questions about proximity in time, not for anything meant to replay history causally.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "ts": pd.to_datetime(["2024-03-01 09:30:01.400"]),
    "price": [100.05],
})
quotes = pd.DataFrame({
    "ts": pd.to_datetime([
        "2024-03-01 09:30:01.000",  # posted BEFORE the trade
        "2024-03-01 09:30:01.780",  # posted AFTER the trade
    ]),
    "bid": [100.00, 100.02],
    "ask": [100.08, 100.06],
})

# "nearest" picks whichever quote is closer in time -- here that's the
# 09:30:01.780 quote, which did not exist yet when the trade printed
nearest = pd.merge_asof(trades, quotes, on="ts", direction="nearest")
print(nearest[["ts", "price", "bid", "ask"]])

# "backward" only ever matches a quote already posted at trade time --
# the only quote a real trader could have been reacting to
backward = pd.merge_asof(trades, quotes, on="ts", direction="backward")
print(backward[["ts", "price", "bid", "ask"]])`,
    trap: `Reaching for direction="nearest" by default because it "uses the closest data" and sounds the most accurate, without noticing that accuracy-in-time and causality-in-time are different properties -- the closest quote in time is sometimes the one from the future.`,
    followUp: `If quotes update rapidly and trades are logged with only millisecond precision, can direction="backward" still accidentally match a quote that was really posted after the trade? (Yes -- if the trade's recorded timestamp is itself imprecise or lags the matching engine's true clock, rounding can place a quote's rounded timestamp at or before the trade's rounded timestamp even though the true order was reversed; the precision of BOTH timestamp sources matters, not just the direction parameter.)`,
  },
  {
    id: "qr-data-20261128-series-between-range-filter",
    module: "data",
    title: "Series.between() for a readable range filter -- and its inclusive-boundary default",
    difficulty: "warmup",
    question: `You're filtering a signal panel to keep only rows where a cross-sectional z-score lies strictly between -2 and 2 (to exclude extreme outliers before computing a rank). A teammate writes df[(df["z"] > -2) & (df["z"] < 2)]. Is there a cleaner, equally-correct way to write this, and what's the one parameter you need to get right if you switch to it?`,
    thinking: `Series.between(left, right) is built for exactly this: one call instead of two chained comparisons plus a bitwise-and, and it reads the way you'd say it out loud. The one thing to get right is the inclusive= parameter: pandas defaults between() to inclusive="both", meaning df["z"].between(-2, 2) keeps values exactly equal to -2 or 2, which is NOT the same as the teammate's strict > and < comparisons that exclude the boundary. If you want to match the strict-inequality version exactly, you need inclusive="neither"; if a value sitting exactly at the cutoff is fine to keep, "both" is correct and the strict version was arguably the less natural choice. The bug this invites is swapping between() in as a drop-in replacement for a strict inequality without checking the default, silently including a few boundary rows that used to be excluded.`,
    answer: `Series.between(-2, 2) is the idiomatic one-call replacement for chaining > and < with &, but its default inclusive="both" keeps the boundary values -2 and 2, unlike the strict teammate's version which excludes them. Match it exactly with inclusive="neither"; use the default "both" only if including the exact cutoff is actually what you want.`,
    python: `import pandas as pd

z = pd.Series([-2.5, -2.0, -1.0, 0.0, 1.5, 2.0, 2.5], name="z")

# teammate's version: strictly excludes the boundary values -2 and 2
strict = z[(z > -2) & (z < 2)]

# between() defaults to inclusive="both" -- keeps -2 and 2, NOT equivalent
default_between = z[z.between(-2, 2)]

# match the strict version exactly with inclusive="neither"
matching_between = z[z.between(-2, 2, inclusive="neither")]

print(strict.tolist())             # [-1.0, 0.0, 1.5]
print(default_between.tolist())    # [-2.0, -1.0, 0.0, 1.5, 2.0] -- includes boundary
print(matching_between.tolist())   # [-1.0, 0.0, 1.5] -- matches strict`,
    trap: `Swapping in .between(lo, hi) as a readability improvement over chained strict inequalities without checking that its default inclusive="both" silently changes which boundary rows survive the filter.`,
    followUp: `Does .between() evaluate any faster than the chained comparison for a huge Series, or is it purely a readability convenience? (Purely readability -- internally it still computes the same two elementwise comparisons and ANDs them; vectorized either way, so there's no performance difference, only clarity.)`,
  },
  {
    id: "qr-data-20261129-groupby-agg-transform-apply-shapes",
    module: "data",
    title: "groupby().agg() vs .transform() vs .apply() -- same groupby, three different output shapes",
    difficulty: "core",
    question: `You're computing, for each stock in a panel, that stock's demeaned daily return within its sector (subtract the sector's mean return from each stock's return, same day). A teammate suggests df.groupby("sector")["ret"].agg("mean") and then subtracting. Why doesn't that work directly, and what should you use instead?`,
    thinking: `The key distinction is output shape. agg() collapses each group down to one row per group -- exactly what you want for a summary statistic, but it can't be subtracted elementwise from the original DataFrame because its index is now the group keys (one row per sector), not the original row index (one row per stock-day). transform() is the one built for this: it applies a function per group but broadcasts the result back out to the original index, one value per original row, so groupby("sector")["ret"].transform("mean") gives you, on every row, that row's own sector's mean -- directly subtractable from the original column. apply() is the general-purpose escape hatch: it can return a scalar, a Series, or a DataFrame per group, and pandas tries to infer how to stitch the results back together, which is flexible but slower and occasionally surprising about the resulting shape. For a vectorized per-group broadcast like this, transform() is the right tool; reach for apply() only when the per-group logic can't be expressed as a transform or aggregation.`,
    answer: `agg() returns one row per group, so its result can't align back against the original per-row index for a subtraction. transform() runs the same per-group computation but broadcasts the result back to the original shape, one value per row -- so groupby("sector")["ret"].transform("mean") gives every stock-day its own sector's mean, ready to subtract directly. Use apply() only when the per-group logic genuinely can't be expressed as an aggregation or transform.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "sector": ["tech", "tech", "tech", "energy", "energy"],
    "ticker": ["AAPL", "MSFT", "GOOG", "XOM", "CVX"],
    "ret": [0.02, 0.01, 0.03, -0.01, 0.00],
})

# agg() collapses to one row per group -- index is now sector labels,
# can't subtract this directly from df["ret"] (shape mismatch)
sector_mean_agg = df.groupby("sector")["ret"].agg("mean")
print(sector_mean_agg)   # 2 rows: tech, energy

# transform() runs the same computation but broadcasts back to the
# original index -- one value per row, aligned for elementwise subtraction
sector_mean_bcast = df.groupby("sector")["ret"].transform("mean")
df["demeaned_ret"] = df["ret"] - sector_mean_bcast

print(df[["sector", "ticker", "ret", "demeaned_ret"]])`,
    trap: `Trying to subtract the agg() result directly from the original column (df["ret"] - df.groupby("sector")["ret"].agg("mean")) -- pandas will try to align on index/sector labels and either raise or silently produce NaNs everywhere, since the aggregated result's index is the group keys, not the original row index.`,
    followUp: `If you need the per-group mean AND a separate per-group rank in the same pass, would you call transform() twice, or is there a more efficient way? (You can call transform() once per statistic needed -- each call is its own group-by pass internally, so two different per-group broadcasts, like mean and rank, generally do mean two transform() calls; there's no single call that returns multiple differently-shaped broadcasts at once, though you can chain assignment of both onto the DataFrame in sequence.)`,
  },
  {
    id: "qr-data-20261130-incremental-parquet-append-vs-read-concat",
    module: "data",
    title: "Appending a new day's data to a growing dataset: partitioned writes vs read-everything-and-concat",
    difficulty: "core",
    question: `Every evening your pipeline reads the entire historical parquet file, concatenates today's new rows, and rewrites the whole file to disk. It works, but it's gotten slow. What's wrong with this approach, and how would you fix it?`,
    thinking: `The problem is that the cost of a daily update scales with the TOTAL size of the dataset, not with the size of the new data -- reading, holding in memory, and rewriting ten years of history just to add one day's rows is O(total history) work for O(1) new information, so the job gets linearly slower every single day forever, even though nothing about today's update got harder. The fix is to stop treating "the dataset" as one monolithic file that must be fully rewritten, and instead partition it (by date, or date and ticker) so that appending new data means writing ONE new small partition, touching zero bytes of old history. This is exactly what a partitioned parquet dataset (one file or folder per day, read back with a single read_parquet call over the whole directory) gives you for free. The underlying principle -- separate "what changed" from "what already existed," and make the cost of an update proportional to the former, not the latter -- is a general one: the same reasoning is why you'd never recompute a cumulative sum from scratch on every new tick either.`,
    answer: `Rewriting the whole file costs O(total history) every day for O(1) new data, so the job gets slower forever as history accumulates. Partition the dataset on disk, by date (and optionally by ticker), so each day writes exactly one new, small partition file and touches none of the old ones. Reading back the full history is still one read_parquet call over the partitioned directory -- pandas/pyarrow transparently stitches the partitions together -- but writing a day's update becomes O(new rows), not O(all rows).`,
    python: `import pandas as pd
from pathlib import Path

root = Path("market_data")  # one subfolder per trading day on disk

def append_day(day: str, day_df: pd.DataFrame) -> None:
    # write ONLY today's rows, into their own partition -- O(new rows),
    # never touches any previously written day's file
    partition_dir = root / ("date=" + day)
    partition_dir.mkdir(parents=True, exist_ok=True)
    day_df.to_parquet(partition_dir / "data.parquet", index=False)

def read_history() -> pd.DataFrame:
    # pyarrow stitches every date= partition back into one frame;
    # readers who only need a date range can push that filter down
    # to the partition level instead of loading everything
    return pd.read_parquet(root)

# contrast with the slow pattern this replaces:
#   full_history = pd.read_parquet("one_big_file.parquet")
#   full_history = pd.concat([full_history, todays_rows])
#   full_history.to_parquet("one_big_file.parquet")   # rewrites everything`,
    trap: `Partitioning by ticker alone (not date) when most queries ask for "all tickers on date X" -- that layout forces the reader to open every ticker's file and filter, which is just as slow as one big file for date-range queries; partition on the dimension your reads actually filter on, which for a daily-update pipeline is almost always date first.`,
    followUp: `What happens if a vendor sends a LATE correction to a date you already wrote a partition for three weeks ago? (You rewrite just that one partition, not the whole dataset -- the cost is still proportional to the one day that changed, not to the full history, which is the whole point of partitioning; this is also why you'd keep partitions reasonably granular rather than one partition per year.)`,
  },
  {
    id: "qr-data-20261201-transpose-upcasts-dtypes",
    module: "data",
    title: "DataFrame.T silently upcasts every column to one shared dtype",
    difficulty: "core",
    question: `You transpose a small DataFrame that has an int64 column, a float64 column, and a bool column -- just to eyeball a few rows as columns in a notebook. Afterward every value prints as a float, and a column that used to be True/False now shows 1.0/0.0. What happened, and why should you be careful with .T on a mixed-dtype frame?`,
    thinking: `A DataFrame isn't one 2-D block of memory with per-cell types -- it's a column-oriented structure where each column can have its own dtype because each column is backed by its own array. Transposing turns what used to be columns into rows, but a row, unlike a column, has to be a single homogeneous array if the result is still going to be a well-typed 2-D structure -- there's no such thing as "a row with mixed dtypes" in that representation. So pandas has to pick ONE dtype that can hold every original column's values without losing information, which means it upcasts along the usual hierarchy: bool and int64 both fit inside float64, so everything becomes float64, and True/False become 1.0/0.0. If even one original column were a string, the common dtype would go all the way to object, and even your numeric columns would come back out as string-ish Python objects after the round trip. The deeper point: dtype is a per-column property, not a per-value property, so any operation that reshapes columns into rows (T, stack(), building a numpy array with .to_numpy() across mixed dtypes) forces a single common dtype and is lossy for anything other than a frame that was already homogeneous.`,
    answer: `.T has to produce a single 2-D array, and that array can only have one dtype, so pandas upcasts every original column to the narrowest common type that can represent them all -- bool and int64 both fit inside float64, so the whole frame becomes float64 and booleans turn into 1.0/0.0. This is a general rule, not specific to transpose: any operation that collapses differently-typed columns into one axis (.to_numpy() on a mixed frame, np.array(df)) does the same upcast, and if a string column is involved the common dtype falls all the way to object.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "ticker_id": pd.array([1, 2, 3], dtype="int64"),
    "price": pd.array([101.5, 42.25, 7.8], dtype="float64"),
    "is_active": pd.array([True, False, True], dtype="bool"),
})
print(df.dtypes)
# ticker_id      int64
# price        float64
# is_active       bool

transposed = df.T
print(transposed.dtypes)  # every row of the ORIGINAL frame -> one dtype: float64
# 0    float64
# 1    float64
# 2    float64
print(transposed)
#            0     1    2
# ticker_id  1.0   2.0  3.0
# price    101.5  42.25 7.8
# is_active  1.0   0.0  1.0   <-- booleans silently became floats

# the safe way to inspect a few rows "sideways" without losing dtype info:
# look at df.dtypes and df.head() separately, or use df.sample(3).to_dict("records")
print(df.head(3).to_dict(orient="records"))
# keeps each field's native python type instead of forcing one shared dtype`,
    trap: `Assuming .T is a free, lossless reshape because "it's the same data, just rotated" -- it's only lossless when every column already shared one dtype; on a mixed-dtype frame it silently upcasts, and transposing back (.T.T) does NOT recover the original per-column dtypes, since the information about what each column used to be was already discarded on the first transpose.`,
    followUp: `Would calling df.to_numpy() directly (without transposing) have the same upcasting problem? (Yes, for the same underlying reason -- a single numpy array has one dtype for the whole array, so collapsing a mixed-dtype DataFrame into one ndarray forces the same common-dtype promotion; df.values and df.to_numpy() hit the identical issue, which is why pandas keeps per-column block storage internally instead of one ndarray.)`,
  },
  {
    id: "qr-data-20261202-coerce-datetime-errors",
    module: "data",
    title: "to_datetime's errors='coerce' silently hides which rows failed to parse",
    difficulty: "warmup",
    question: `You're parsing a vendor's trade_date column with pd.to_datetime(df["trade_date"]) and it raises ValueError on one malformed row out of two million. What's the quickest way to find out which rows are bad without just switching to errors="coerce" and moving on, and why is blindly coercing risky?`,
    thinking: `errors="coerce" turns any unparseable value into NaT (pandas' null timestamp) without telling you which rows or how many -- it fixes the crash but hides the problem, and a single bad row quietly becomes a bad TIMESTAMP that participates in every downstream join, sort, and groupby like it's just "missing," masking whatever upstream parsing bug produced it in the first place. Before reaching for coerce as a permanent fix, you want visibility: parse into a new column and explicitly find rows that were non-null in the original string column but became null after coercion. Only treat "coerce" as an acceptable permanent choice once you've confirmed the bad rows are genuinely corrupt and that dropping or flagging them, with a logged count, is an acceptable outcome -- visibility first, cleanup second, never both silently in one line.`,
    answer: `Don't jump to errors="coerce" as the fix -- parse into a NEW column with errors="coerce", then compare it against the original: any row where the original string is non-null but the parsed timestamp is NaT is a genuinely bad row, giving you its index and original value to inspect. Only after confirming how many rows are affected and why, decide whether to drop, fix, or flag them, and log the count so the failure doesn't disappear silently.`,
    python: `import pandas as pd

df = pd.DataFrame({"trade_date": ["2026-01-05", "2026-01-06", "not-a-date", "2026-01-08"]})

# coerce into a separate column first -- never overwrite the raw field blind
parsed = pd.to_datetime(df["trade_date"], errors="coerce")

# a bad row is one that had a real string but parsed to NaT
bad_mask = df["trade_date"].notna() & parsed.isna()
bad_rows = df.loc[bad_mask]

print("bad row count:", bad_mask.sum())
print(bad_rows)

# only now, with visibility into exactly what broke, decide the fix --
# here we keep the parsed column and flag the rest for manual review
df["trade_date_parsed"] = parsed
df["needs_review"] = bad_mask`,
    trap: `Running pd.to_datetime(..., errors="coerce") directly over the original column and reassigning it in place -- you get a clean-looking datetime column with no exception, but the bad row's original value is now gone forever, replaced by NaT, with no record of what it used to say or how many rows this happened to.`,
    followUp: `If pd.to_datetime silently parsed a bad row to the WRONG date instead of raising or returning NaT (e.g. a transposed day/month that's still a valid calendar date), would the bad_mask check above catch it? (No -- that check only flags values that fail to parse at all; a value that's technically parseable but means something different than intended produces neither an exception nor a NaT, so this class of error needs a separate sanity check, like validating against an expected date range or a known reporting calendar, not a coercion-based null check.)`,
  },
  {
    id: "qr-data-20261203-whitespace-case-join-key-silent-miss",
    module: "data",
    title: "Joining on a string ticker key with stray whitespace or inconsistent case silently drops matches to NaN, no error anywhere",
    difficulty: "core",
    question: `Your trades table has a "ticker" column typed into a live order-management system -- some values arrive as "AAPL", others as "aapl" or "MSFT " with a trailing space, depending on which upstream desk entered them. You left-join this table against a clean reference table of sector classifications on "ticker". No error, no warning -- but a chunk of rows come back with sector equal to NaN. What's actually happening, and how do you fix it?`,
    thinking: `A string join key is compared for EXACT equality -- "AAPL", "aapl", and "MSFT " (trailing space) are three different strings to merge(), even though a human reading the column instantly sees they mean the same two securities. This isn't a bug in merge() at all: it matched every byte-for-byte identical key correctly, and a left join is specifically designed to keep every left row regardless of match, filling NaN on the right side instead of raising when nothing lines up. That design choice is exactly what makes this dangerous -- there is no exception anywhere in the stack pointing at the problem, just a result that looks like ordinary missing data. The fix is to normalize the join key on BOTH sides before joining, not after: strip whitespace and standardize case, then explicitly verify by checking whether the count of newly-NaN rows actually drops to zero, rather than assuming a clean-looking merge call means a clean join.`,
    answer: `A string join key must match byte-for-byte, so "AAPL", "aapl", and "MSFT " (trailing space) are three distinct keys to merge() even though they're the same security -- the left join silently fills NaN for every row whose intent didn't survive as an exact string match, and nothing errors because that's exactly what a left join with no match is supposed to do. Fix it by normalizing the key on both sides before joining with .str.strip().str.upper() (or equivalent), then confirm by checking that the count of NaN right-side rows actually drops to zero afterward.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "ticker": ["AAPL", "MSFT ", "NVDA", "aapl"],
    "qty": [500, -200, 300, 150],
})
ref = pd.DataFrame({
    "ticker": ["AAPL", "MSFT", "NVDA"],
    "sector": ["Tech", "Tech", "Tech"],
})

# looks completely fine -- no error, no warning
merged = pd.merge(trades, ref, on="ticker", how="left")
print(merged)
print("unmatched rows:", merged["sector"].isna().sum())  # 2, hiding in plain sight

# normalize the join key on BOTH sides before merging, not after
clean_key = trades["ticker"].str.strip().str.upper()
merged_fixed = pd.merge(trades.assign(ticker=clean_key), ref, on="ticker", how="left")
print(merged_fixed)
print("unmatched rows after cleanup:", merged_fixed["sector"].isna().sum())  # 0`,
    trap: `Assuming a left join's zero-error, zero-warning behavior means the join "worked". A left join is specifically designed to tolerate unmatched rows by filling NaN, so the absence of any error is not evidence the keys actually matched correctly -- always check the count of newly-NaN right-side columns against zero, especially right after an upstream system change, not just that the row count didn't shrink.`,
    followUp: `What if the reference table itself has two rows for "AAPL" -- an old listing and a current one -- once you've cleaned up casing and whitespace? (Now you've traded a silent miss for a silent many-to-one row explosion; pass validate="many_to_one" to merge() so a duplicate key on the reference side raises immediately instead of quietly duplicating trade rows.)`,
  },
  {
    id: "qr-data-20261204-groupby-dropna-silent-group-drop",
    module: "data",
    title: "groupby()'s dropna=True default silently discards NaN group keys",
    difficulty: "core",
    question: `You're computing mean daily return by sector for a universe that includes a few newly-listed names whose sector field hasn't been backfilled yet -- it's NaN. After running df.groupby("sector")["ret"].mean(), the row counts don't add up: the sum of group sizes is less than len(df). What happened, and how do you fix it?`,
    thinking: `groupby's default behavior is to treat a missing group key as "not assignable to any group" and drop those rows before aggregation ever runs -- not fold them into their own group, not raise, just quietly exclude them. That's a reasonable default when NaN really means "doesn't belong to any category," but it's dangerous when NaN actually means "not yet classified," because the rows don't disappear from your downstream universe, only from this one summary -- so a sector-mean report, a coverage check, and a portfolio weight calc can each see a different row count from the same DataFrame without any of them erroring. Before trusting any groupby output, compare its total row count (or the sum of .size()) against len(df), and separately decide whether an unclassified name should get its own explicit "Unknown" bucket rather than vanishing.`,
    answer: `By default, groupby drops every row whose group key is NaN before aggregating, so newly-listed names with no sector yet simply disappear from the sector-mean output with no warning. Pass dropna=False to groupby to keep them as their own explicit NaN group, or better, fillna a sentinel like "Unknown" first so the missing-sector names surface as a visible bucket instead of a silent gap.`,
    python: `import pandas as pd
import numpy as np

df = pd.DataFrame({
    "ticker": ["AAPL", "MSFT", "NEWCO", "NEWCO2"],
    "sector": ["Tech", "Tech", np.nan, np.nan],   # NEWCO* not backfilled yet
    "ret":    [0.01, 0.02, 0.03, -0.01],
})

grouped = df.groupby("sector")["ret"].mean()
print(grouped.index.tolist())  # ["Tech"] -- two rows vanished, no warning

n_covered = df.groupby("sector").size().sum()
print(n_covered, len(df))      # 2 != 4 -- the mismatch that should trip an alarm

# keep the NaN rows as their own visible group instead of losing them
fixed = df.groupby("sector", dropna=False)["ret"].mean()
print(fixed)                   # "Tech" and NaN now both show up`,
    trap: `Checking that groupby() didn't raise, or that the resulting Series "looks reasonable," is not a correctness check -- the dropped rows leave no trace in the output at all. The only reliable check is comparing a row count or .size().sum() against len(df) before trusting any groupby summary on a column that can be missing.`,
    followUp: `What if the NaN sector rows should actually be imputed from a different field, like SIC code, rather than labeled "Unknown"? (Then the fix isn't dropna=False at all -- it's filling the sector column with a real value BEFORE the groupby, so the imputed names get correctly folded into their true sector's mean instead of sitting in their own bucket.)`,
  },
  {
    id: "qr-data-20261205-groupby-as-index-false-merge-back",
    module: "data",
    title: "groupby(as_index=False) vs the default: why one merges back cleanly and the other throws a KeyError",
    difficulty: "core",
    question: `You write df.groupby("sector")["ret"].mean() in one notebook cell and df.groupby("sector", as_index=False)["ret"].mean() in another, then try to merge one of them back onto df on "sector". One merge works cleanly and the other throws a KeyError on "sector". What's actually different between the two outputs, and which one do you want for a merge-back?`,
    thinking: `as_index controls whether the group key becomes the result's index or stays a plain column, and that single choice ripples into everything you do with the result afterward. With the default as_index=True, the output is indexed by sector -- there's no "sector" column anymore, so merging on it by name fails until you reset_index() or merge on the index directly. With as_index=False, pandas hands back an ordinary table with sector as a regular column, ready to merge straight back onto the original frame. The values and row count are identical either way; this is purely a reshaping choice, not a computation difference. The interview wants you to default to as_index=True mentally (that's what a bare .mean() gives you) and treat as_index=False as "give me back a flat table for this specific next step," not a setting to apply reflexively everywhere.`,
    answer: `as_index=True (the default) makes the group key the INDEX of the result, not a column, so merging on "sector" by name fails until you call reset_index(). as_index=False keeps the group key as a plain column from the start, which is what you want right before merging the aggregate back onto the original frame.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "ticker": ["AAPL", "MSFT", "XOM", "CVX"],
    "sector": ["Tech", "Tech", "Energy", "Energy"],
    "ret": [0.01, 0.02, -0.01, 0.00],
})

# default as_index=True: "sector" becomes the INDEX, not a column
by_sector = df.groupby("sector")["ret"].mean()
print(by_sector.index.name)  # "sector" -- it's an index, not a column

# there is no "sector" COLUMN here, so this merge fails
try:
    df.merge(by_sector, on="sector")
except KeyError as e:
    print("KeyError:", e)

# as_index=False keeps "sector" as a plain column, ready to merge back
by_sector_flat = df.groupby("sector", as_index=False)["ret"].mean()
merged = df.merge(by_sector_flat, on="sector", suffixes=("", "_sector_mean"))
print(merged)`,
    trap: `Reaching for as_index=False reflexively on every groupby "just in case," instead of matching it to what comes next. A result you're about to .plot() or feed into another .groupby() often wants the index form, and converting every call to as_index=False just makes later reshaping (.unstack(), .reindex()) more awkward, not less.`,
    followUp: `Does reset_index() after a default groupby give exactly the same thing as as_index=False? (Almost -- reset_index() inserts the key as a column too, but as_index=False skips building the index in the first place, which matters on a very large number of groups, and the two can differ slightly in column order when grouping by multiple keys.)`,
  },
  {
    id: "qr-data-20261206-timestamp-nanosecond-overflow",
    module: "data",
    title: "pd.to_datetime raises OutOfBoundsDatetime on a perfectly valid date outside roughly 1677-2262",
    difficulty: "core",
    question: `You're loading a vendor file of company founding dates -- some going back to the 1700s -- into a DataFrame column, then calling pd.to_datetime() on it. For a handful of rows the call raises OutOfBoundsDatetime, even though the string is a perfectly valid calendar date like "1788-01-01". What's actually going on, and how do you fix it without just dropping those rows?`,
    thinking: `pandas's default Timestamp stores time as a single int64 count of nanoseconds since 1970-01-01, and an int64 can only count so high -- that fixes the representable range to roughly 1677-09-21 through 2262-04-11, regardless of how obviously valid the calendar date itself is. "1788-01-01" is a real date, but it's about 180 years before the ns-resolution counter's left edge, so the default parser has nowhere to put it and raises rather than silently wrapping around or truncating. The fix isn't to avoid datetime dtypes for old dates -- pandas 2.x supports coarser resolutions (seconds, milliseconds) for datetime64, and the same int64 counter at SECOND resolution spans roughly plus or minus 292 billion years, comfortably covering any real calendar date. Parsing directly into that coarser resolution sidesteps the overflow entirely, rather than catching the exception and discarding the row.`,
    answer: `pd.to_datetime defaults to nanosecond-resolution int64 timestamps, which can only represent roughly 1677-09-21 through 2262-04-11 -- a date like 1788-01-01 is valid on the calendar but falls outside that counter's range, so parsing raises rather than silently corrupting it. Fix it by parsing into a coarser resolution dtype, like datetime64[s], whose same int64 counter spans roughly plus or minus 292 billion years and easily covers any real date, instead of catching the exception and dropping the row.`,
    python: `import numpy as np
import pandas as pd

df = pd.DataFrame({"founded": ["1788-01-01", "1992-05-14", "2015-03-20"]})

# default to_datetime assumes nanosecond resolution -- an int64 count of
# ns since 1970, which can only span roughly 1677-09-21 to 2262-04-11
try:
    pd.to_datetime(df["founded"])
except pd.errors.OutOfBoundsDatetime as e:
    print("OutOfBoundsDatetime:", str(e)[:60])

# fix: parse at SECOND resolution instead, where the same int64 counter
# spans roughly +/- 292 billion years -- plenty for any real calendar date
df["founded_fixed"] = np.array(df["founded"], dtype="datetime64[s]")
print(df["founded_fixed"].dt.year.tolist())`,
    trap: `Wrapping the parse in a try/except and falling back to errors="coerce". That turns the out-of-range row into NaT, which looks like ordinary missing data -- it hides that the date was perfectly valid and representable, just not at the default nanosecond resolution.`,
    followUp: `What about the other direction -- a bond maturing in the year 2300? (Same overflow, opposite edge -- the nanosecond range ends 2262-04-11, so a 2300 maturity date needs the identical coarser-resolution fix, or storing it as a plain Python date/object column if you never need vectorized datetime arithmetic on it.)`,
  },
  {
    id: "qr-data-20261208-per-source-na-values-before-concat",
    module: "data",
    title: "Per-vendor na_values mapping in read_csv before concatenating, not a blanket fillna after",
    difficulty: "hard",
    question: `You're assembling a daily close-price panel from three vendor files. Vendor A marks missing data with an empty string, vendor B uses the numeric sentinel -999, and vendor C writes the literal text "NULL". You read all three with plain pd.read_csv, concat them, then run df.isna().sum() and most of the "missing" values don't show up as NaN at all. What went wrong, and how do you fix it?`,
    thinking: `Before touching read_csv, ask what "missing" actually looks like in each source file, because pandas' default NaN detection only catches a fixed list of strings and blank fields -- nothing more. Vendor B's -999 is a perfectly valid-looking float to pandas, so it loads as a real number and will corrupt any mean, rolling window, or z-score that touches it, often more dangerously than a visible NaN would because nothing errors. Vendor C's "NULL" string may or may not get caught depending on the default na_values list. The fix has to happen per-source, at read time, before concatenation -- pass each vendor its own na_values list in read_csv so every file arrives already correctly NaN'd. Cleaning after concatenation is too late: once the frames are stacked you've lost which row came from which vendor, so you can no longer tell whether a NaN-shaped value is vendor B's -999 or vendor C's NULL without re-deriving provenance you already had for free at read time.`,
    answer: `pandas' default read_csv only recognizes a fixed list of missing-value strings -- it has no way to know vendor B's numeric sentinel -999 means "missing," so it loads as a real float and silently pollutes any mean or rolling calculation that touches it. Fix it per-source at read time: pass each vendor's own na_values list (e.g. na_values=["-999"] for B, na_values=["NULL"] for C) in its own read_csv call, before concatenating. Cleaning after concat is too late -- you've already lost which row came from which vendor, so you can't tell a real NaN from a disguised sentinel.`,
    python: `import pandas as pd

# each vendor has its own missing-data convention -- none of these
# are in pandas' default na_values list except the blank string
vendor_a = pd.read_csv("vendor_a.csv")                        # blank -> NaN by default already
vendor_b = pd.read_csv("vendor_b.csv", na_values=["-999"])    # numeric sentinel
vendor_c = pd.read_csv("vendor_c.csv", na_values=["NULL"])    # literal text sentinel

for name, df in [("A", vendor_a), ("B", vendor_b), ("C", vendor_c)]:
    df["source"] = name  # keep provenance in case a sentinel needs re-checking later

panel = pd.concat([vendor_a, vendor_b, vendor_c], ignore_index=True)

# sanity check: -999 should be completely gone, not just "rare"
assert not (panel["close"] == -999).any()
print(panel.isna().sum())`,
    trap: `Running df.replace(-999, pd.NA) on the already-concatenated panel. It looks like it fixes the same problem, but if -999 happens to be a real (if implausible) price somewhere, or a fourth vendor later uses -999 as a legitimate code for something unrelated, a blanket global replace has no idea which rows it should actually touch -- per-source handling at read time does.`,
    followUp: `What if two vendors use the SAME sentinel value but it means different things (vendor D also uses -999, but only for "not yet reported" rather than "bad tick")? (Then a single shared na_values value isn't safe either -- you'd need a vendor-specific flag column alongside the sentinel to disambiguate before converting anything to NaN.)`,
  },
  {
    id: "qr-data-20261209-groupby-nth-vs-first-last",
    module: "data",
    title: "groupby().first() can stitch together a row that never existed; groupby().nth(0) can't",
    difficulty: "core",
    question: `You want each stock's FIRST print of the day (the opening-auction trade) as a feature row. You write df.groupby(["ticker", "date"]).first(), but for a handful of names the "first" row it returns has a price of NaN even though trade_count on that same row is a normal positive number. Those two values look like they came from different trades. What's actually happening, and how does .nth(0) differ?`,
    thinking: `groupby().first() doesn't hand you back one real, original row -- for EACH column independently, it scans down the group and returns the first non-null value it finds in that column. If the price column happens to be NaN on the very first row but trade_count isn't, first() quietly returns price from a later row and trade_count from the earlier one, stitching together a column-by-column composite that never existed as an actual trade. groupby().nth(0) instead returns the literal row sitting at position 0 in each group, exactly as recorded -- NaN price included, if that's genuinely what the first row says. The fix isn't "first() is buggy," it's recognizing these are two different questions: first() means "first non-null value per column," nth() means "the actual Nth row." For a point-in-time feature, you almost always want the real row.`,
    answer: `groupby().first() computes the first NON-NULL value independently per column, so the "first" row it returns can be assembled from values that belong to different original rows the moment any column has an early NaN. groupby().nth(0) returns the actual row sitting at position 0 in each group, as one consistent record, NaN and all. When "the real Nth row" is the intent -- which it almost always is for a PIT-style feature -- use nth(), not first()/last().`,
    python: `import pandas as pd
import numpy as np

df = pd.DataFrame({
    "ticker":      ["AAPL", "AAPL", "AAPL", "MSFT", "MSFT"],
    "date":        ["2026-01-02"] * 3 + ["2026-01-02"] * 2,
    "price":       [np.nan, 150.2, 150.5, 310.1, 310.4],
    "trade_count": [0, 12, 8, 5, 9],
})

# first(): first NON-NULL value PER COLUMN -- can stitch across rows
first_per_col = df.groupby(["ticker", "date"]).first()
print(first_per_col.loc["AAPL"])
# price comes from row index 1 (150.2); trade_count comes from row index 0 (0) --
# those two values never actually co-occurred in the same original trade

# nth(0): the actual row at position 0, NaN price included
actual_first_row = df.groupby(["ticker", "date"]).nth(0)
print(actual_first_row[actual_first_row["ticker"] == "AAPL"])`,
    trap: `Assuming .first() obviously means "the first row" because that's the plain-English reading of the word. It only equals nth(0) when there happen to be no NaNs anywhere in the group -- the moment one column has an early gap, the two diverge silently, with no warning from pandas either way.`,
    followUp: `Does .last() have the mirror-image version of this problem? (Yes -- .last() returns the last NON-NULL value per column, so a trailing NaN in one column but not another produces the same kind of column-stitched composite at the end of the group instead of the beginning.)`,
  },
  {
    id: "qr-data-20261210-merge-duplicate-keys-row-explosion",
    module: "data",
    title: "Merging on a key that isn't actually unique on one side silently multiplies rows -- check cardinality before trusting the join",
    difficulty: "core",
    question: `You merge a daily price panel (one row per ticker-date) against a reference table of sector mappings on "ticker" alone. After the merge, your row count jumps from 500,000 to over 2 million, and several price rows now appear duplicated 4-5 times. What happened, and how do you prevent it before the merge even runs?`,
    thinking: `When you merge, pandas matches every row in the left table to EVERY row in the right table that shares that key -- a cartesian product on duplicates, not an error, a completely well-defined operation that only ever surprises you when you forgot one side had repeats. The sector table apparently kept multiple rows per ticker, maybe a history of ticker reassignments, or duplicate rows from a bad upstream join. You can't spot this from the output, since merge raises no warning by default -- the right instinct is to verify key uniqueness BEFORE merging, not after noticing row counts look wrong: check reference_table["ticker"].is_unique, and fail loudly with validate="one_to_many" (or stricter) inside merge() itself, rather than silently accepting whatever cardinality the data happens to have that day.`,
    answer: `merge() matches every left row to every right row sharing the key, so if the right table has duplicate tickers, each left row gets copied once per duplicate -- a cartesian product on the repeated key, not a bug in merge itself. Before merging, check df["ticker"].is_unique on whichever side should be unique, or pass validate="one_to_many" (or "one_to_one") to merge(), which raises MergeError immediately instead of silently producing a row-inflated result.`,
    python: `import pandas as pd

prices = pd.DataFrame({
    "ticker": ["AAPL", "AAPL", "MSFT"],
    "date": ["2026-01-02", "2026-01-03", "2026-01-02"],
    "close": [150.1, 151.2, 310.5],
})

# sector table has an accidental duplicate row for AAPL (e.g. a stale
# reassignment record that was never cleaned up)
sectors = pd.DataFrame({
    "ticker": ["AAPL", "AAPL", "MSFT"],
    "sector": ["Tech", "Tech", "Tech"],
})

merged = prices.merge(sectors, on="ticker")
print(len(prices), "->", len(merged))  # 3 -> 4: AAPL rows got doubled

# catch it before it happens: fail loudly instead of silently inflating rows
try:
    prices.merge(sectors, on="ticker", validate="many_to_one")
except pd.errors.MergeError as e:
    print("MergeError:", str(e)[:70])`,
    trap: `Assuming a sudden row-count jump will always be obvious because the resulting number looks wrong. On a less dramatic duplication (say 1.001x instead of 4x) it's completely invisible without an explicit uniqueness check.`,
    followUp: `Does drop_duplicates() on the reference table before merging always fix this safely? (Only if the duplicate rows are true duplicates with identical sector values. If two rows share a ticker but disagree on sector -- a genuine reassignment history -- drop_duplicates() just deletes information and silently keeps an arbitrary one, which still needs separate point-in-time handling, not a blanket row drop.)`,
  },
  {
    id: "qr-data-20261211-groupby-apply-group-keys",
    module: "data",
    title: "groupby()'s group_keys parameter decides whether apply() stacks an extra group-label index level onto your result -- and the wrong setting breaks a clean reset_index() back onto the original rows",
    difficulty: "core",
    question: `You write a feature pipeline that does panel.groupby("ticker").apply(my_func) and then calls .reset_index() expecting one row per (ticker, date) just like the input. Depending on what my_func returns, you sometimes end up with an extra "ticker" level stacked on top of the index you already have inside each group, and reset_index() produces a different, wrong-looking column layout. What's actually controlling this, and how do you make the output shape predictable?`,
    thinking: `When apply() runs your function once per group, what it does with the return value depends partly on group_keys, a groupby() argument you may never have set explicitly and that defaults to True. With group_keys=True, pandas prepends the group's key as an extra outer index level whenever your function's return value doesn't already look like it was produced by a straightforward transform -- which is exactly the ambiguous case when my_func returns something re-indexed on dates that already existed per-group. The fix isn't to special-case reset_index() after the fact; it's to make the aggregation's shape unambiguous up front -- pass group_keys=False when you want the output's index to stay exactly as my_func produced it with no extra level, or switch to transform() when the output should already re-align one-to-one with the input rows, which never adds a group-key level at all.`,
    answer: `By default, groupby(group_keys=True).apply() prepends the group's key as an extra outer index level whenever your function's return value isn't unambiguously a plain transform -- it depends on exactly what shape my_func returns, which is why sometimes it shows up and sometimes it doesn't. Pass group_keys=False to keep the index exactly as your function produced it, or use .transform() instead of .apply() when you want a guaranteed one-row-per-input-row result that never gets an extra index level at all.`,
    python: `import pandas as pd

panel = pd.DataFrame({
    "ticker": ["AAPL", "AAPL", "MSFT", "MSFT"],
    "date": pd.to_datetime(["2026-01-02", "2026-01-03"] * 2),
    "price": [150.0, 151.0, 310.0, 308.0],
}).set_index("date")

def pct_from_first(group: pd.DataFrame) -> pd.Series:
    return group["price"] / group["price"].iloc[0] - 1

# default group_keys=True stacks "ticker" on top of the date index
default_result = panel.groupby("ticker", group_keys=True).apply(pct_from_first)
print(default_result.index.names)  # ['ticker', 'date']

# group_keys=False keeps the index exactly as pct_from_first produced it
flat_result = panel.groupby("ticker", group_keys=False).apply(pct_from_first)
print(flat_result.index.names)  # ['date'] -- no extra level

# transform() is the one-row-per-input-row tool: never adds a group-key level
transform_result = panel.groupby("ticker")["price"].transform(
    lambda s: s / s.iloc[0] - 1
)
print(transform_result.index.names)  # ['date']`,
    trap: `Assuming the extra index level is a pandas version quirk or a bug in your function, and "fixing" it with a hardcoded .droplevel(0) that happens to work on today's pandas version but breaks the moment the function's return shape changes.`,
    followUp: `If my_func returns a single scalar per group instead of a Series, does group_keys still matter? (No -- for a true reduction returning one value per group, apply()'s result is just indexed by the group keys directly; group_keys only affects the ambiguous case where the return value looks like it could be re-aligned to the original rows.)`,
  },
  {
    id: "qr-data-20261212-map-dict-vs-replace-unmapped",
    module: "data",
    title: "Series.map() with a dict silently turns any key it doesn't recognize into NaN, while .replace() leaves unmapped values untouched",
    difficulty: "warmup",
    question: `You're translating a column of raw ticker symbols into GICS sector codes using a dict you built from a reference table: df['sector'] = df['ticker'].map(sector_dict). Some rows come back NaN even though the ticker column itself has no missing values. What's going on, and how would .replace() behave differently on the exact same dict?`,
    thinking: `.map(dict) treats the dict as a complete lookup table, not a set of substitution rules -- it is designed to answer "what does this key correspond to," so any key that isn't present in the dict becomes NaN by design, with no error raised. .replace(dict) has a different contract: it only swaps values that match a key it recognizes and passes every other value straight through unchanged, which is the behavior you'd want for patching a handful of known-bad entries rather than doing a full lookup. The NaNs you're seeing are not evidence that the ticker column has missing values -- they're evidence that your sector reference table is missing those specific tickers (a newly-listed name, a merger, a coverage gap). Before touching the ticker column, you should isolate exactly which tickers produced NaN and check them against your reference table.`,
    answer: `.map(dict) performs a full lookup -- any key absent from the dict becomes NaN by design, because map assumes the dict is a complete mapping, not a patch. .replace(dict) only substitutes values it recognizes and leaves everything else untouched. The NaNs here mean specific tickers are missing from the sector dict, not that the ticker column has missing values -- run df.loc[df['sector'].isna(), 'ticker'].unique() to see exactly which ones before assuming the source data is dirty.`,
    python: `import pandas as pd

df = pd.DataFrame({"ticker": ["AAPL", "MSFT", "ZZZZ", "GOOG"]})
sector_dict = {"AAPL": "Tech", "MSFT": "Tech", "GOOG": "Comm Services"}
# ZZZZ has no entry in sector_dict

mapped = df["ticker"].map(sector_dict)
print(mapped.tolist())
# ['Tech', 'Tech', nan, 'Comm Services'] -- ZZZZ becomes NaN, a full lookup

replaced = df["ticker"].replace(sector_dict)
print(replaced.tolist())
# ['Tech', 'Tech', 'ZZZZ', 'Comm Services'] -- ZZZZ passes through unchanged

# find exactly which tickers are missing from the reference table
missing = df.loc[mapped.isna(), "ticker"].unique()
print("tickers missing from sector_dict:", missing.tolist())
# ['ZZZZ']`,
    trap: `Assuming a NaN after .map() means the source column had missing values, and going looking for a bug in the ticker column itself instead of checking which keys are absent from the reference dict.`,
    followUp: `How would you make map() leave unmapped values as the original ticker instead of NaN? (map() itself has no "pass through" option; either use .replace() instead, or chain .fillna(df['ticker']) onto the map() result to backfill the original value wherever the lookup failed.)`,
  },
  {
    id: "qr-data-20261213-concat-in-loop-quadratic-and-duplicate-index",
    module: "data",
    title: "Calling pd.concat() inside a per-day loop to build a historical panel is quadratic, and the leftover per-day index makes the result silently carry duplicate index values",
    difficulty: "warmup",
    question: `You're assembling five years of daily data into one panel by looping over dates, loading each day's DataFrame, and doing panel = pd.concat([panel, day_df]) at every iteration. It technically works but takes minutes to run and something's off: panel.loc[some_date] sometimes returns multiple rows you didn't expect. What are the two separate problems here, and how would you fix the loop?`,
    thinking: `pd.concat() always allocates a brand-new combined array and copies every existing row into it -- it never grows an array in place. Calling it once per day means the first day's rows get re-copied on every single subsequent iteration, so total work scales as 1+2+3+...+n, which is O(n^2) in the number of days, not O(n). Separately, each day_df likely still carries its own default RangeIndex (0, 1, 2, ...) from however it was built, and concat() just stacks those indexes end to end rather than renumbering them -- so index value 0 appears once per day in the final panel. That's exactly why panel.loc[0] (or any accidental positional-looking lookup) returns one row per day instead of one row total. The fix for both: collect each day's DataFrame into a plain python list, and call pd.concat() exactly once at the end with ignore_index=True (if the per-day index carries no information) or after confirming each day_df is indexed by something meaningful like date.`,
    answer: `Two bugs in one pattern. Performance: concat() copies the whole accumulated array every call, so concatenating inside a loop is O(n^2) total work instead of O(n) -- collect DataFrames in a list and concat() once outside the loop. Correctness: each day_df likely has its own default RangeIndex starting at 0, and concat() stacks indexes as-is without renumbering, so the final panel has the value 0 repeated once per day -- pass ignore_index=True (or set a meaningful index like date before concatenating) to avoid duplicate index labels silently fanning out any .loc[] lookup.`,
    python: `import pandas as pd
import numpy as np

dates = pd.bdate_range("2021-01-04", periods=4)

# the slow + buggy pattern: concat inside the loop, default RangeIndex kept
panel_bad = pd.DataFrame()
for d in dates:
    day_df = pd.DataFrame({"px": np.random.rand(3)})  # default index 0,1,2 every day
    panel_bad = pd.concat([panel_bad, day_df])  # re-copies everything, every time

print(panel_bad.index.tolist())
# [0, 1, 2, 0, 1, 2, 0, 1, 2, 0, 1, 2] -- index value 0 appears 4 times
print(len(panel_bad.loc[0]))  # 4 rows back from a lookup that looks like "one row"

# the fix: build a list first, concat once, and give it a real index
frames = []
for d in dates:
    day_df = pd.DataFrame({"px": np.random.rand(3)})
    day_df.index = pd.MultiIndex.from_product([[d], day_df.index], names=["date", "row"])
    frames.append(day_df)

panel_good = pd.concat(frames)  # single O(n) copy, not n copies
print(panel_good.loc[dates[0]])  # exactly 3 rows, unambiguous`,
    trap: `Treating the quadratic slowdown as the only issue and "fixing" it by just moving pd.concat() outside the loop without also addressing the duplicated per-day index -- the lookups stay silently wrong even after the speed problem is gone.`,
    followUp: `Does the same concat-in-a-loop performance trap apply to a python list's .append() inside a loop? (No -- list.append() is amortized O(1) because lists over-allocate capacity; the O(n^2) behavior is specific to concat()/DataFrame construction re-copying the full underlying array buffer on every call, which is why "accumulate in a list, build the DataFrame once" is the standard fix.)`,
  },
  {
    id: "qr-data-20261214-np-where-mixed-dtype-upcast",
    module: "data",
    title: "np.where() mixing a numeric branch with a string branch silently upcasts the whole result column to object dtype",
    difficulty: "warmup",
    question: `You're building a trade_flag column: df['flag'] = np.where(df['notional'] > 1_000_000, 1, 'small') -- intending a cheap numeric flag you can later sum. Downstream, df['flag'].sum() throws a TypeError. What happened, and what's the fix?`,
    thinking: `np.where builds one numpy array from two possible values per row, and a numpy array must have one single dtype for its whole buffer -- it can't hold an int in some slots and a string in others the way a Python list can. Because one branch is a string, numpy has to pick a dtype that can represent BOTH an int and a string, and the only dtype that does that without lossy conversion is a generic object dtype, so a value like 1 survives as a plain Python int object sitting inside an object array, not as a numpy numeric type. That's why .sum() fails: there is no vectorized numeric sum over an object array that's secretly mixing ints and strings -- summing tries to add an int to a string somewhere along the way and raises. The fix is to never let the two branches carry different types in the first place -- pick ONE type up front, either two numeric codes or two strings, and use np.where purely for the comparison logic.`,
    answer: `np.where needs both branches to share one array dtype, and the only common type for an int and a string is Python object -- so the "numeric" value is stored as a plain Python int inside an object array, not a numpy int type, and summing an object column that also contains strings tries to add an int to a string and raises TypeError. Fix: keep both branches the same type, e.g. np.where(cond, 1, 0) for a numeric flag, or np.where(cond, "large", "small") for a label -- never mix the two.`,
    python: `import numpy as np
import pandas as pd

df = pd.DataFrame({"notional": [2_000_000, 50_000, 5_000_000]})

# WRONG: one branch is int, the other is str -- forces object dtype
df["flag_bad"] = np.where(df["notional"] > 1_000_000, 1, "small")
print(df["flag_bad"].dtype)          # object, not int64
try:
    df["flag_bad"].sum()
except TypeError as e:
    print("sum failed:", e)          # can't add int + str

# RIGHT: keep both branches numeric
df["flag_good"] = np.where(df["notional"] > 1_000_000, 1, 0)
print(df["flag_good"].dtype)         # int64
print(df["flag_good"].sum())         # 2 -- a real vectorized sum`,
    trap: `Catching the TypeError at the .sum() call and assuming the bug is in how the sum is computed, instead of checking .dtype right after building the column -- the object dtype is visible immediately if you look, long before anything tries to aggregate it.`,
    followUp: `Would np.where(cond, 1, np.nan) have the same problem? (No -- int and float are both numeric, so numpy picks float64 for the whole array, with 1 stored as 1.0; it silently upcasts the "1" branch to a float, which is usually fine but worth noticing if you specifically wanted an integer column.)`,
  },
  {
    id: "qr-data-20261215-multiindex-lexsort-partial-loc",
    module: "data",
    title: "A MultiIndex that isn't lexsorted makes partial .loc indexing silently slow or outright raise UnsortedIndexError",
    difficulty: "core",
    question: `You set_index(['date', 'ticker']) on a panel and then try df.loc['2026-06-15'] to grab one day's cross-section. On some days this raises UnsortedIndexError; on others it works but a profiler shows it's way slower than a plain boolean filter would be. What's going on, and how do you fix it for good?`,
    thinking: `pandas needs a MultiIndex sorted lexicographically by its levels to bisect into it for fast partial-label slicing -- it narrows down level 0, then level 1, the way you'd flip to a chapter then a page in an alphabetized book. If you built the index from data that wasn't already sorted by (date, ticker), the index object knows it isn't monotonic, and either refuses certain slice shapes outright with UnsortedIndexError, or silently falls back to a linear scan across every row instead of bisecting. The fix isn't to catch the error -- it's to sort the index ONCE, right after you build it, not re-sort on every query. Checking df.index.is_monotonic_increasing up front tells you whether you're safe before you ever hit a slow query or a stack trace in production.`,
    answer: `pandas needs a MultiIndex sorted by its levels to bisect into it for partial-label slicing; an unsorted one either raises UnsortedIndexError or silently degrades to a slow linear scan. Fix: call df.sort_index() once right after set_index(), not per query, and check df.index.is_monotonic_increasing if you want to confirm it's safe before relying on fast .loc slicing.`,
    python: `import pandas as pd

dates = ["2026-06-16", "2026-06-15", "2026-06-15"]  # built out of order on purpose
tickers = ["AAPL", "MSFT", "AAPL"]
df = pd.DataFrame({"date": dates, "ticker": tickers, "px": [1.0, 2.0, 3.0]})
df = df.set_index(["date", "ticker"])

print(df.index.is_monotonic_increasing)  # False -- not lexsorted yet

# WRONG habit: slice before sorting -- can raise or silently scan linearly
try:
    df.loc["2026-06-15"]
except Exception as e:
    print("slice failed:", type(e).__name__)

# RIGHT: sort once, right after building the index
df = df.sort_index()
print(df.index.is_monotonic_increasing)  # True
print(df.loc["2026-06-15"])              # fast bisect, no exception`,
    trap: `Fixing the immediate UnsortedIndexError by wrapping the .loc call in a try/except instead of sorting the index -- the except branch hides the bug, but the slow linear-scan fallback is still there on every query that doesn't happen to raise.`,
    followUp: `Does sort_index() need to be called again after you append new rows later? (Yes -- appending breaks monotonicity again immediately; either re-sort after each batch append, or build the appended rows into a frame that's already sorted and merge the two sorted frames together.)`,
  },
  {
    id: "qr-data-20261216-wide-to-long-multi-metric-reshape",
    module: "data",
    title: "Reshaping a wide panel where each column name encodes BOTH a ticker and a field (AAPL_open, AAPL_close, MSFT_open, ...) needs a melt plus a column-name split, not a single wide_to_long call",
    difficulty: "warmup",
    question: `A vendor hands you a daily CSV where each row is one date and the columns are named like AAPL_open, AAPL_close, MSFT_open, MSFT_close -- one pair per ticker. You need a tidy long frame with columns date, ticker, open, close to feed the rest of your pipeline. How do you reshape it without writing a per-ticker loop?`,
    thinking: `This is a doubly-wide layout -- each column name actually encodes two things, a ticker AND a field, jammed together with an underscore. pd.wide_to_long handles the common case directly if you can express columns as a stub (the field) followed by a suffix (the ticker), but here the ticker comes first, so it's cleaner to melt everything into one long column of column-names, split that name on the LAST underscore into ticker and field, then pivot field back out into its own columns. Reach for wide_to_long when the pattern is stub+suffix; reach for melt+split+pivot when two identifiers are concatenated in an order wide_to_long doesn't expect. Either way the goal is the same: one row per (date, ticker), with field names as columns, not buried inside column names.`,
    answer: `Melt the frame to get one row per (date, original_column), split each column name on the last underscore into ticker and field with str.rsplit, then pivot_table (or set_index plus unstack) to move field back into separate open/close columns. This avoids a per-ticker loop and generalizes to however many tickers and fields the vendor sends.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "date": ["2026-06-01", "2026-06-02"],
    "AAPL_open": [100.0, 101.0],
    "AAPL_close": [102.0, 103.0],
    "MSFT_open": [50.0, 51.0],
    "MSFT_close": [52.0, 53.0],
})

long_df = df.melt(id_vars="date", var_name="col", value_name="value")

# split "AAPL_open" -> ticker="AAPL", field="open" on the LAST underscore,
# since a ticker itself could in principle contain one
split = long_df["col"].str.rsplit("_", n=1, expand=True)
long_df["ticker"] = split[0]
long_df["field"] = split[1]

tidy = long_df.pivot_table(index=["date", "ticker"], columns="field", values="value").reset_index()
print(tidy)`,
    trap: `Splitting the column name on the FIRST underscore instead of the last -- fine for simple tickers, but silently wrong the moment a ticker or field name itself contains an underscore.`,
    followUp: `What if some tickers only have an open column, no close, that day? (pivot_table leaves that cell NaN automatically; just make sure downstream code treats a missing field as "not yet reported" rather than as a reshape bug.)`,
  },
  {
    id: "qr-data-20261217-filter-like-regex-column-select",
    module: "data",
    title: "DataFrame.filter(like=/regex=) for selecting a column family by name pattern",
    difficulty: "warmup",
    question: `Your panel has 200 columns from several feature families: mom_1m, mom_3m, mom_6m, vol_20d, vol_60d, and more, with new windows added upstream every so often. You want every momentum column to build a composite, without hand-maintaining a list. What's the idiomatic way to grab them?`,
    thinking: `A list comprehension checking "mom" in col works, but pandas already ships this as df.filter(), which selects by column NAME pattern -- despite the name, it has nothing to do with filtering rows. filter(like=...) does a plain substring search, which is forgiving but exactly the problem: a column like momentum_flag that merely contains the same letters sneaks in too. filter(regex=...) runs re.search against each name, so anchoring with ^mom_ gets you the exact family and nothing else. Either way, the real habit to build is printing the matched column list once before trusting it in a pipeline, since a silent miss (zero columns matched) is just as costly as a silent false positive and filter() raises on neither.`,
    answer: `df.filter(like="mom_") substring-matches column names and returns just those columns; df.filter(regex="^mom_") is the precise version when a bare substring would also catch unrelated columns. Print the matched column list once to confirm it caught exactly the intended family, since filter() returns an empty result rather than raising when nothing matches.`,
    python: `import numpy as np
import pandas as pd

cols = ["mom_1m", "mom_3m", "mom_6m", "vol_20d", "vol_60d", "momentum_flag"]
df = pd.DataFrame(np.random.randn(5, len(cols)), columns=cols)

# substring match -- fast, but "momentum_flag" sneaks in too
loose = df.filter(like="mom")
print(loose.columns.tolist())  # mom_1m, mom_3m, mom_6m, momentum_flag

# regex anchored to the exact prefix: nothing extra matches
precise = df.filter(regex="^mom_")
print(precise.columns.tolist())  # mom_1m, mom_3m, mom_6m

composite = precise.mean(axis=1)`,
    trap: `Trusting df.filter(like="mom") to mean "the momentum family" without checking what it actually returned -- a substring match catches any column name containing those letters anywhere, and filter() never raises on a false positive or an empty match.`,
    followUp: `Does filter() work along the index instead of columns? (Yes -- pass axis=0 for a row-label substring or regex match using the same like=/regex= arguments.)`,
  },
  {
    id: "qr-data-20261218-json-normalize-nested-fundamentals",
    module: "data",
    title: "Flattening nested vendor JSON fundamentals (financials.income_statement.revenue-style keys) with json_normalize instead of hand-written recursion",
    difficulty: "core",
    question: `A fundamentals vendor returns one JSON object per company, with fields nested several levels deep -- something like a ticker at the top, then a financials key holding an income_statement dict and a balance_sheet dict, each holding line items. You get a list of these objects, one per company, and need a single flat DataFrame with one row per company. What's the right pandas tool, and what should you check before trusting the result?`,
    thinking: `This is exactly what pd.json_normalize exists for -- it walks nested dicts and produces one flat column per leaf value, joining the path with a separator (a dot by default), and it accepts a whole list of these objects directly, no manual recursive walk needed. If a nested field is itself a list of records (say, a list of quarterly line items instead of a single annual dict), record_path explodes that list into rows while meta carries the sibling top-level fields (ticker, as-of date) along with each exploded row. The real risk isn't the mechanics, it's schema drift: vendor JSON for different companies is rarely perfectly uniform, so one company missing a balance_sheet key entirely doesn't raise -- it just produces NaN for every column under that path for that row. Always print and diff the resulting column set against what you expected before trusting the shape.`,
    answer: `pd.json_normalize(records) flattens nested dicts into dot-joined columns and handles a list of such objects directly. For a nested list-of-records field, pass record_path to explode it and meta to carry sibling top-level fields through. The real hazard is schema drift across records -- a missing nested key for one company silently becomes NaN rather than an error, so diff the resulting column set against what you expect instead of assuming the shape held.`,
    python: `import pandas as pd

records = [
    {
        "ticker": "AAPL",
        "financials": {
            "income_statement": {"revenue": 394328, "cogs": 223546},
            "balance_sheet": {"total_assets": 364980},
        },
    },
    {
        "ticker": "SMALLCO",
        "financials": {
            "income_statement": {"revenue": 1200, "cogs": 900},
            # balance_sheet missing entirely for this vendor row
        },
    },
]

flat = pd.json_normalize(records, sep=".")
print(flat.columns.tolist())
# ['ticker', 'financials.income_statement.revenue',
#  'financials.income_statement.cogs', 'financials.balance_sheet.total_assets']

# SMALLCO's missing balance_sheet becomes NaN, not an error -- check coverage
# before assuming every column is populated for every row
missing_by_col = flat.isna().sum()
print(missing_by_col[missing_by_col > 0])`,
    trap: `Writing a custom recursive flatten() function to walk the nested dict by hand -- json_normalize already does this, is tested against edge cases (lists, mixed depth), and the hand-rolled version tends to break silently the first time a vendor's nesting depth varies row to row.`,
    followUp: `What if one company's blob nests a list of quarterly entries under financials, but another company's blob has only a flat annual dict at that same key? (record_path expects that path to resolve the same way for every record, so a genuinely mixed schema needs splitting into per-schema subsets, normalizing each separately, then concatenating -- not one normalize call over the whole mixed list.)`,
  },
  {
    id: "qr-data-20261219-concat-dict-multiindex-ticker",
    module: "data",
    title: "pd.concat on a dict of per-symbol DataFrames builds a clean ticker MultiIndex in one call, instead of looping and assigning a ticker column by hand",
    difficulty: "core",
    question: `You've read one CSV per symbol into a dict of DataFrames, keyed by ticker, each with a date index and the same columns (open, close, volume). A teammate builds the combined panel with a for loop: for each ticker, assign df["ticker"] = ticker, then pd.concat the list and reset_index. What's a cleaner way to do this, and what does it buy you beyond fewer lines?`,
    thinking: `Notice that pd.concat already accepts a dict directly, not just a list -- and when you pass a dict, the dict's keys become an extra index level automatically, with the keys= argument's sibling, names=, letting you label that new level ("ticker") instead of leaving it as an anonymous level 0. That gets you the exact same (ticker, date) MultiIndex the hand-rolled loop was building, but without ever materializing a plain ticker column or relying on every per-symbol frame happening to share a column order. The real win isn't brevity, it's correctness under drift: the dict-of-frames form still works cleanly if one symbol's frame is missing a column (it becomes NaN in the aligned result) or has extra columns (they're preserved, aligned by name) -- a manual loop that assigns a ticker column and concatenates has no such built-in column alignment, it just trusts every frame to already match.`,
    answer: `pd.concat(dict_of_frames, names=["ticker"]) does this in one call: concat already accepts a dict, uses its keys as a new outer index level, and names= labels that level directly, giving the same (ticker, date) MultiIndex a manual loop-and-assign-a-column approach builds by hand. Beyond brevity, concat aligns columns by name across the dict's frames automatically, so a symbol with a missing or extra column doesn't silently misalign -- a hand-rolled loop has no such guarantee unless you add it yourself.`,
    python: `import pandas as pd

per_symbol = {
    "AAPL": pd.DataFrame(
        {"close": [190.1, 191.4]},
        index=pd.to_datetime(["2026-01-02", "2026-01-05"]),
    ),
    "MSFT": pd.DataFrame(
        {"close": [402.3, 404.0], "volume": [21_000_000, 19_500_000]},
        index=pd.to_datetime(["2026-01-02", "2026-01-05"]),
    ),
}

# keys become the outer index level; names= labels both levels at once
panel = pd.concat(per_symbol, names=["ticker", "date"])
print(panel)
#                        close      volume
# ticker date
# AAPL   2026-01-02     190.1         NaN   <- MSFT-only column aligned in as NaN
#        2026-01-05     191.4         NaN
# MSFT   2026-01-02     402.3  21000000.0
#        2026-01-05     404.0  19500000.0

# sorted lexicographically so partial .loc on the outer level works
panel = panel.sort_index()
print(panel.loc["AAPL"])`,
    trap: `Looping over the dict, assigning df["ticker"] = ticker inside the loop, then pd.concat(list_of_frames, ignore_index=True). It works until one symbol's frame has a column the others don't -- concat on a plain list still aligns columns by name, so that part is fine, but ignore_index=True throws away the date index entirely, leaving you to reconstruct a usable (ticker, date) key from scratch after the fact.`,
    followUp: `The per-symbol frames don't all cover the same date range -- AAPL starts trading data in 2015, a recent IPO only has 2024 onward. Does pd.concat(dict, names=[...]) handle that correctly, and what does the resulting panel look like for the dates the IPO doesn't have? (Yes -- each frame keeps its own date index, so the combined MultiIndex simply has no rows for dates a given ticker didn't contribute; it's a union of each frame's own index, not a cross-product that would need backfilling with NaN rows.)`,
  },
  {
    id: "qr-data-20261220-wide-to-long-depth-levels",
    module: "data",
    title: "Order book snapshots arrive as wide bid1/ask1/bid2/ask2-style columns per depth level -- pd.wide_to_long reshapes that into a tidy (symbol, level) panel in one call, instead of a manual loop building long frames level by level",
    difficulty: "core",
    question: `A market data vendor gives you one row per symbol per snapshot, with a separate pair of columns for each depth level -- bid1, ask1, bid2, ask2, bid3, ask3, and so on. You need a tidy long-format frame with one row per (symbol, level) and real "bid"/"ask" columns, to compute per-level features like a depth-weighted mid price. What's the built-in pandas tool for this reshape, and what do you need to set up first?`,
    thinking: `Think about what shape you're starting from: wide, with the level number baked directly into the column name rather than into a value. That's exactly the pattern pd.wide_to_long is built for -- it needs a stubname (the constant prefix, here "bid" and "ask"), an i= identifier column that stays fixed per group (symbol), and a j= name for the level suffix it peels off into a real column. The gotcha is that it matches suffixes positionally against the stub prefix, so naming has to line up exactly -- a column like bid_1 instead of bid1, or levels numbered 0 when you expected 1, won't raise an error, it'll just leave that stub's values NaN wherever the match fails. Always check the resulting row count and null counts before trusting the reshape.`,
    answer: `pd.wide_to_long(df, stubnames=["bid", "ask"], i="symbol", j="level") pivots the depth-level suffix out of the column names into a real "level" column, giving one row per (symbol, level) in a single call. It depends on an exact match between the stub prefix and the numeric suffix pattern -- a naming mismatch doesn't error, it silently leaves that stub NaN for the unmatched rows, so always check the output's shape and non-null counts before trusting it.`,
    python: `import pandas as pd

depth = pd.DataFrame({
    "symbol": ["AAPL", "MSFT"],
    "bid1": [189.50, 402.10], "ask1": [189.52, 402.14],
    "bid2": [189.48, 402.05], "ask2": [189.55, 402.20],
})

# stubnames = constant prefixes; i = id column that stays fixed per group;
# j = name given to the peeled-off numeric suffix (the depth level)
long = pd.wide_to_long(depth, stubnames=["bid", "ask"], i="symbol", j="level")
long = long.reset_index().sort_values(["symbol", "level"])
print(long)
#   symbol  level     bid     ask
# 0   AAPL      1  189.50  189.52
# 2   AAPL      2  189.48  189.55
# 1   MSFT      1  402.10  402.14
# 3   MSFT      2  402.05  402.20

# sanity check before trusting it: rows should equal symbols * distinct levels
assert len(long) == long["symbol"].nunique() * long["level"].nunique()`,
    trap: `Assuming a mismatch between the stub prefix and the actual column suffix pattern raises an error -- it doesn't. A vendor naming columns bid_lvl1 instead of bid1, or numbering levels 0-indexed when you pass j starting at 1, silently returns NaN for whatever it couldn't match, which looks like missing market data rather than a reshape bug unless you check coverage first.`,
    followUp: `What if one symbol in the panel only quotes 3 depth levels while another quotes 10? (It still works -- the shallower symbol's rows for levels 4 through 10 come back as NaN rather than being dropped, since the reshape is defined by the union of every level found across all stub columns in the wide frame, not computed separately per symbol.)`,
  },
  {
    id: "qr-data-20261221-concat-join-inner-outer-column-alignment",
    module: "data",
    title: "pd.concat's join parameter: inner vs outer when combining frames with mismatched column sets",
    difficulty: "core",
    question: `You're stacking five vendors' daily holdings snapshots with pd.concat(), but vendor C's frame is missing a few metadata columns the others have. What does pd.concat do with those missing columns by default, and how do you force it to only keep columns common to every frame?`,
    thinking: `Think about what concat actually has to decide when the column sets don't match: take the union (every column that appears anywhere) or the intersection (only columns every frame has). The join parameter controls exactly that -- the default, join="outer", takes the union and fills NaN wherever a given frame didn't have that column; join="inner" takes the intersection and silently drops any column that isn't common to all inputs. Neither option raises on a mismatch, which matters: a typo in one vendor's column name (holdigns vs holdings) looks identical to a genuinely missing column from concat's point of view, so outer quietly creates two near-duplicate columns instead of one, and inner quietly drops both. If schema consistency actually matters, check column sets explicitly before concatenating rather than trusting either join mode to catch the mistake for you.`,
    answer: `The default join="outer" takes the union of columns across all frames, filling NaN wherever a given frame didn't have one. Pass join="inner" to take the intersection instead, keeping only columns present in every frame and silently dropping the rest. Neither mode raises on a mismatch, so a typo that creates a near-duplicate column name looks the same to concat as a genuinely missing column -- worth checking column sets explicitly first if that distinction matters.`,
    python: `import pandas as pd

vendor_a = pd.DataFrame({"ticker": ["AAPL"], "shares": [100], "sector": ["Tech"]})
vendor_b = pd.DataFrame({"ticker": ["MSFT"], "shares": [50], "sector": ["Tech"]})
vendor_c = pd.DataFrame({"ticker": ["GOOG"], "shares": [25]})  # missing "sector"

# default join="outer": union of columns, NaN where a frame didn't have one
stacked_outer = pd.concat([vendor_a, vendor_b, vendor_c], ignore_index=True)
print(stacked_outer["sector"].isna().sum())  # 1 -- GOOG's row

# join="inner": intersection of columns only, extra columns silently dropped
stacked_inner = pd.concat([vendor_a, vendor_b, vendor_c], join="inner", ignore_index=True)
print(stacked_inner.columns.tolist())  # ['ticker', 'shares'] -- 'sector' is gone entirely

# guard against a typo creating a near-duplicate column instead of a true gap
col_sets = [set(vendor_a.columns), set(vendor_b.columns), set(vendor_c.columns)]
all_cols = set.union(*col_sets)
for i, cols in enumerate(col_sets):
    missing = all_cols - cols
    if missing:
        print("vendor index", i, "is missing:", missing)`,
    trap: `Assuming pd.concat raises on mismatched columns the way a strict schema check would -- it never does. A column-name typo in one vendor's feed produces a near-duplicate column under outer join (two columns that should have been one, each half-full of NaN) rather than an error, and the same typo under inner join just silently vanishes along with the "real" column it should have matched.`,
    followUp: `What if you want the outer union but also want to be alerted the moment a frame contributes a column no other frame has (catching exactly that typo case)? Compute the symmetric difference of column sets across all frames and raise before concatenating, rather than trusting concat's join behavior to surface the mismatch for you.`,
  },
  {
    id: "qr-data-20261222-interpolate-time-vs-linear-irregular-index",
    module: "data",
    title: "DataFrame.interpolate(method=\"time\") vs the default \"linear\" on an irregularly-spaced index",
    difficulty: "core",
    question: `You've got a daily price series with a few random gap days missing -- not NaN rows, the rows just don't exist, so some gaps between surviving rows are 1 day and others are 4 or 5 days. You want to fill the missing values smoothly without reindexing onto a full calendar first. What's wrong with just calling interpolate() with its default settings, and what should you pass instead?`,
    thinking: `The default interpolate() method is "linear", which fills by ROW POSITION, not by elapsed time -- it has no idea some gaps between your surviving rows span 1 day and others span 5. That's harmless if every gap happens to be the same length, but the moment gap lengths vary, a value sitting one row from each of its neighbors gets split exactly in half regardless of whether those neighbors are actually 2 days apart or 10. method="time" instead reads the DatetimeIndex's real timestamps and weights the fill by actual elapsed time between known points, so a point much closer in time to one neighbor lands much closer to that neighbor's value. Reach for method="time" any time your DatetimeIndex isn't guaranteed uniformly spaced -- which a reindexed-then-gapped real-world panel almost never is.`,
    answer: `interpolate()'s default method="linear" fills by row position, implicitly assuming every row sits equally spaced in time -- wrong once gaps between surviving rows vary in length. method="time" instead uses the DatetimeIndex's actual spacing, so a point sitting much closer in time to one known neighbor gets weighted toward that neighbor's value instead of split evenly by row count. Use method="time" whenever the index isn't guaranteed uniform.`,
    python: `import pandas as pd

# irregular DatetimeIndex -- gaps aren't uniform: 1 day, then 4 days, then 1 day
idx = pd.to_datetime(["2026-01-01", "2026-01-02", "2026-01-06", "2026-01-07"])
prices = pd.Series([100.0, 102.0, None, 110.0], index=idx)

# default: fills by ROW POSITION -- Jan 6 sits "halfway" between its two
# known neighbors purely because it's one row from each, ignoring that
# Jan 2 -> Jan 6 is actually 4 days while Jan 6 -> Jan 7 is only 1 day
linear_fill = prices.interpolate(method="linear")
print(linear_fill.loc["2026-01-06"])  # 106.0 -- splits evenly by row count

# method="time" uses the index's real spacing: Jan 6 is 4/5 of the way
# from Jan 2 to Jan 7 in elapsed days, so it lands much closer to 110
time_fill = prices.interpolate(method="time")
print(time_fill.loc["2026-01-06"])  # 108.4 -- weighted by actual elapsed days`,
    trap: `Using default linear interpolation on a series with uneven gaps quietly computes the wrong fill values -- no error, just numbers that would be correct if every gap were the same length, which they aren't.`,
    followUp: `What if you first reindex onto a perfectly uniform calendar (freq="D", no further gaps) before interpolating? Then linear and time give identical results, since equal row spacing IS equal time spacing on a uniform grid -- the distinction only bites once gap lengths genuinely vary.`,
  },
  {
    id: "qr-data-20261223-decimal128-dtype-cash-ledger",
    module: "data",
    title: "pandas 2.x's pyarrow-backed decimal128 dtype vs float64 for a cash ledger that needs to reconcile to the exact penny",
    difficulty: "core",
    question: `You're building a cash ledger DataFrame -- fees, dividend credits, interest accruals -- with millions of rows, stored as float64. Finance complains the daily total doesn't reconcile to the penny against the custodian's statement, even though every individual row looks correct to two decimal places. What's actually going wrong, and how does pandas 2.x let you fix it at the dtype level?`,
    thinking: `Remember that binary floating point can't represent most decimal fractions exactly -- 0.1 in float64 is really a repeating binary fraction rounded to the nearest representable value, off by a tiny amount. One row's error is invisible at 2-decimal display precision, but summing millions of rows accumulates that tiny per-row error into a visible, nonzero drift at the total. This isn't a bug you can round away after the fact, since the error is already baked into each stored value before you ever sum anything. pandas 2.x built on pyarrow adds a true fixed-point decimal128 extension dtype, which stores values as scaled integers rather than binary fractions, so arithmetic on it has zero representation error -- at the cost of being slower than float64 and not dropping cleanly into most numpy-based code. The catch: decimal128 only buys you exactness if the values enter the column already decimal (parsed from strings or ints) -- casting an already-computed float64 column to decimal128 afterward just freezes in whatever rounding error float64 already introduced.`,
    answer: `float64 can't exactly represent most decimal fractions, so summing millions of cash flows accumulates a tiny per-row rounding error into a visible, nonzero drift at the total -- rounding the display afterward doesn't fix it, since the error is already in the stored values. pandas 2.x's pyarrow-backed decimal128 dtype (pd.ArrowDtype(pa.decimal128(precision, scale))) stores values as scaled integers instead of binary fractions, giving exact arithmetic, but only if the values enter as decimal from the start -- casting an already-imprecise float64 column to decimal128 just locks in the error that's already there.`,
    python: `import pandas as pd
import pyarrow as pa

# float64 can't exactly represent most decimal fractions -- summing
# millions of them accumulates visible rounding drift
fees_float = pd.Series([0.1] * 10_000_000, dtype="float64")
print(fees_float.sum())
# 1000000.0000001408 -- not exact, pure binary float drift

# pandas 2.x + pyarrow decimal128: build FROM STRINGS (or integers),
# never from an already-imprecise float, to stay exact end to end
fees_exact = pd.Series(
    ["0.10"] * 10_000_000,
    dtype=pd.ArrowDtype(pa.decimal128(18, 2)),
)
print(fees_exact.sum())
# 1000000.00 -- exact: stored as scaled integers, no binary conversion

# casting the already-drifted float column afterward does NOT fix it --
# it just freezes whatever error float64 already baked in
too_late = fees_float.astype(pd.ArrowDtype(pa.decimal128(18, 2)))
print(too_late.sum())
# still carries the float drift, rounded into decimal form`,
    trap: `Assuming round(total, 2) on a float64 sum "fixes" the reconciliation gap. Rounding only changes the DISPLAYED number -- the underlying stored error is still there, and feeding that rounded float back into further arithmetic (another sum, another join) lets the drift re-accumulate exactly as before.`,
    followUp: `Why not just store cents as int64 instead of reaching for decimal128 at all? It works and is faster, but it's a convention that lives only in your code's head -- decimal128 generalizes to arbitrary precision and scale and round-trips cleanly through Arrow-based systems like Parquet or a different language's dataframe library, without every consumer needing to independently know "this int64 column secretly means cents."`,
  },
  {
    id: "qr-data-20261224-accounting-parens-negative",
    module: "data",
    title: "Accounting-format negative numbers in parentheses silently parse as strings, not negative floats",
    difficulty: "core",
    question: `An Excel-exported vendor file has a column of P&L figures where negative numbers are written in accounting format, like (1,234.56) instead of -1234.56. You load it with pd.read_csv and the column comes back as dtype object instead of float64. What's happening, and how do you fix it without a python loop?`,
    thinking: `pandas' numeric type inference is strictly regex/format-based: it recognizes digits, a single leading minus sign, and decimal points, but parentheses and thousands commas are not part of that grammar, so the whole column falls back to a generic object dtype full of strings. The real risk isn't just the dtype -- it's that if you don't fully understand the convention, you might strip commas and parentheses but forget the minus sign, turning every negative figure into a same-magnitude POSITIVE float, which is worse than leaving it as a string because it looks completely plausible and passes any null check. Think of the fix as two separate string transforms before conversion: strip the thousands separator, and detect "wrapped in parentheses" as the negative-sign signal, flipping sign explicitly. Vectorize with the .str accessor so you never write a per-row loop.`,
    answer: `pandas' numeric parser only understands digits, one leading minus, and a decimal point -- commas and parentheses aren't part of that grammar, so the whole column loads as object/string dtype. Fix it vectorized: strip the thousands commas, detect values wrapped in parentheses as the negative sign, strip the parens, then multiply those rows by -1 before casting to float. Never strip the parentheses without separately flipping the sign -- that silently turns every loss into a same-size gain.`,
    python: `import pandas as pd

raw = pd.Series(["1,234.56", "(2,500.00)", "300.10", "(45.00)"])

# detect "wrapped in parens" BEFORE stripping anything -- this is the
# only signal that the original number was negative
is_negative = raw.str.startswith("(") & raw.str.endswith(")")

# strip thousands separators and the parens themselves, left with a
# clean digits-and-decimal string pandas' numeric parser understands
cleaned = (
    raw.str.replace(",", "", regex=False)
       .str.strip("()")
)

numeric = pd.to_numeric(cleaned)
numeric = numeric.where(~is_negative, -numeric)  # flip sign where parens said so

print(numeric.tolist())
# [1234.56, -2500.0, 300.1, -45.0]`,
    trap: `Using str.replace to strip "(" and ")" and then casting straight to float. The parentheses vanish, the string becomes a clean positive number, pd.to_numeric succeeds with no error or warning -- and every negative figure in the column is now silently wrong by a factor of -1, with nothing in the dtype or the row count to flag it.`,
    followUp: `What if the same file also uses a trailing "CR"/"DR" suffix convention instead of parentheses on a different column? Same two-step pattern -- detect the sign-indicating suffix first, strip it, then apply the sign -- but you'd want a quick value_counts() on whatever suffixes actually appear before trusting your regex covers all of them, since a vendor file can mix conventions across columns without warning.`,
  },
  {
    id: "qr-data-20261225-merge-ordered-sparse-series",
    module: "data",
    title: "pd.merge_ordered with fill_method ffill merges two sparse, irregularly-timestamped series without first reindexing either one to a shared calendar",
    difficulty: "hard",
    question: `You have two irregularly-sampled series for the same day: a trade tape (timestamp, price) that fires every few seconds, and a quote tape (timestamp, mid) that fires on its own, unrelated schedule, with gaps where nothing updated. You want one combined frame with the latest-known mid attached to every trade timestamp, interleaving both sets of timestamps in order. What pandas call does this in one step, and what does fill_method actually do there?`,
    thinking: `Think about what reindexing would cost you first: building a shared calendar and reindexing both series onto it means picking a grid resolution, and any resolution finer than the data invents timestamps nothing actually happened at, while any resolution coarser than the data throws information away. What you actually want is to keep every timestamp either series produced, interleaved in sorted order, which is a sorted outer merge on the timestamp column. pd.merge_ordered does exactly that: an outer join by default, sorted by the key, with an optional fill_method that forward-fills NaN gaps created by rows that came from only one side. Set fill_method to ffill and the mid column's gaps at trade-only timestamps are carried forward from the last known quote. Before trusting it, check both series are already sorted by timestamp (merge_ordered assumes that) and recognize that ffill will also happily fill through the start of day before the first quote arrives, producing a misleadingly carried-forward value where really there's just "no quote yet."`,
    answer: `pd.merge_ordered(trades, quotes, on="timestamp", fill_method="ffill") outer-joins on the timestamp column, keeps every timestamp from both sides in sorted order, and forward-fills the mid column across the gaps created where only the trade tape had a row. It avoids inventing a synthetic time grid the way reindexing to a shared calendar would. The catch: fill_method only fills NaN that already exist after the merge, so a quote outage mid-day silently reads as "last known mid," and any trade before the very first quote still shows NaN since there's nothing to forward-fill from yet.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "timestamp": [1, 3, 4, 7, 9],
    "price": [100.1, 100.3, 100.2, 100.5, 100.6],
})
quotes = pd.DataFrame({
    "timestamp": [2, 5, 8],
    "mid": [100.15, 100.25, 100.55],
})

# outer join on timestamp, sorted, with the mid column carried forward
# through gaps -- no shared time grid has to be invented first
combined = pd.merge_ordered(trades, quotes, on="timestamp", fill_method="ffill")
print(combined)
#    timestamp  price     mid
# 0          1  100.1     NaN   <- before first quote, nothing to ffill from
# 1          2    NaN  100.15
# 2          3  100.3  100.15
# 3          4  100.2  100.15
# 4          5    NaN  100.25
# 5          7  100.5  100.25
# 6          8    NaN  100.55
# 7          9  100.6  100.55

# the trade-only rows now carry the correct "latest known mid" --
# but row 0's NaN is a real gap, not a bug
first_valid_mid = combined["mid"].first_valid_index()`,
    trap: `Assuming fill_method set to ffill means "every trade row now has a mid." Any trade timestamped before the session's first quote still has NaN mid, and if you don't check for that before using the column downstream, your first few rows silently compute price minus NaN rather than erroring.`,
    followUp: `How would you extend this to three tapes (trades, quotes, and a third feed like order-book depth) that all need to land on the same merged, forward-filled timeline?`,
  },
  {
    id: "qr-data-20261226-combine-first-primary-backup-feed",
    module: "data",
    title: "Merging a primary and backup price feed with combine_first -- it's not commutative, and here's why order matters",
    difficulty: "core",
    question: `You have two DataFrames of daily closing prices for the same universe: one from your primary vendor (has some missing days) and one from a backup vendor (less reliable, but dense). You want one combined frame that prefers primary wherever it exists, falling back to backup only where primary is NaN. Walk me through doing this in one pandas call, and what breaks if you get the argument order backwards.`,
    thinking: `Think about what "prefer A, fall back to B" encodes: for every cell, keep A unless A is NaN, in which case take B's value. That's precisely what DataFrame.combine_first does -- primary.combine_first(backup) -- and it additionally unions the index and columns of both frames, so a row or column backup has that primary never saw still shows up in the result. The operation is NOT commutative: primary.combine_first(backup) and backup.combine_first(primary) give different answers everywhere both have differing non-null values, since whichever frame you call it ON wins ties. Before trusting the result, check both frames are aligned on the same index dtype and column labels -- a silent dtype mismatch, like one frame's dates stored as strings, makes combine_first treat every row as non-overlapping and you get a frame that is the union of both with almost nothing actually combined.`,
    answer: `primary.combine_first(backup) keeps every non-null value from primary and fills gaps from backup, cell by cell, while also unioning both frames' index and columns. It is not commutative -- calling it on backup instead swaps which source wins wherever both have differing non-null values -- so argument order itself encodes the priority rule, and reversing it silently lets the less reliable feed win disagreements.`,
    python: `import pandas as pd
import numpy as np

primary = pd.DataFrame(
    {"AAPL": [100.0, np.nan, 102.0], "MSFT": [50.0, 51.0, np.nan]},
    index=pd.to_datetime(["2026-01-02", "2026-01-03", "2026-01-04"]),
)
backup = pd.DataFrame(
    {"AAPL": [99.8, 100.5, 102.1], "MSFT": [49.9, 51.2, 52.0]},
    index=pd.to_datetime(["2026-01-02", "2026-01-03", "2026-01-04"]),
)

# keep every non-null primary value; fill primary's gaps from backup --
# this is NOT the same as backup.combine_first(primary), which would
# instead keep backup's value wherever the two disagree
combined = primary.combine_first(backup)
print(combined)
#              AAPL  MSFT
# 2026-01-02  100.0  50.0   <- both from primary, no gap
# 2026-01-03  100.5  51.0   <- AAPL filled from backup, MSFT from primary
# 2026-01-04  102.0  52.0   <- AAPL from primary, MSFT filled from backup

# sanity check: which cells actually came from backup?
filled_from_backup = primary.isna() & backup.notna()
print(filled_from_backup)`,
    trap: `Assuming fillna(backup_df) and combine_first(backup) are interchangeable. They agree cell-by-cell on overlapping labels, but fillna with a DataFrame only fills where the index and columns already align exactly and never introduces new rows or columns, while combine_first unions them -- so a date backup has that primary's frame doesn't even contain as a row silently disappears under fillna and silently appears under combine_first.`,
    followUp: `How would you extend this to three ranked feeds -- primary, secondary, tertiary -- instead of two?`,
  },
];
