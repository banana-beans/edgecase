import type { QRQuestion } from "./index";

// ============================================================
// M5 -- Point-in-Time Discipline: merge_asof mechanics,
// availability vs effective dates, restatements, universe
// reconstruction, lookahead detection, and the classic traps
// (bfill, centered rolling, full-sample z-score).
// 13 questions: 3 warmup / 7 core / 3 hard.
// ============================================================

export const pitQuestions: QRQuestion[] = [
  {
    id: "qr-pit-20260922-buyback-shares-outstanding",
    module: "pit",
    title: "Point-in-time shares outstanding for market-cap weights",
    difficulty: "hard",
    question: `A company announces a large buyback on March 1st and completes it by April 15th, retiring 8% of its shares. Your security master table has one row per ticker with a "shares_outstanding" field that gets overwritten every time the vendor refreshes it. You use that field to compute market-cap weights for a backtest running from 2015 to today. What is wrong, and how should the table be structured instead?`,
    thinking: `Ask the same question this whole module keeps asking: what did a live trader actually know on a given historical date? An overwrite-in-place shares_outstanding field answers "what is true right now", and every time you query it for ANY historical date, you get today's post-buyback share count -- not the count that applied in January before the buyback, and not the count on each date as it changed through the buyback's completion. Market-cap weight is price times shares outstanding, so a backtest computing 2015 weights with today's (lower, post-buyback) share count silently understates that company's 2015 market cap, which misweights every cross-sectional computation touching market cap: cap-weighted portfolio construction, size-neutralization, cap-based universe filters. This is exactly the same disease as the restatement card earlier in this module, just for a balance-sheet quantity instead of an earnings number -- and it is easy to miss because shares outstanding does not look like a "reported" figure the way EPS does, so it is tempting to treat it as a stable reference fact rather than a time-varying, revisable one. The fix is identical in shape to the vintage-data fix: an append-only table of (ticker, effective_date, shares_outstanding) rows, joined with an as-of merge on the historical date being computed, never a single mutable field.`,
    answer: `The overwrite-in-place field always returns TODAY's share count for every historical query, so a 2015 backtest computes that company's 2015 market cap using shares outstanding from after the 2026 buyback -- systematically understating its historical market cap and misweighting every computation that touches cap: portfolio weights, size-neutralization, cap-based universe filters. This is the same class of bug as un-vintaged fundamentals, just for a balance-sheet field that does not look like a "reported number" and so is easy to treat as a stable fact. Fix: store shares_outstanding as an append-only (ticker, effective_date, value) table and as-of join it onto each historical date, never read it from a single mutable field.`,
    python: `import pandas as pd

# WRONG: one mutable row per ticker, silently overwritten on every refresh
sec_master_bad = pd.DataFrame({
    "ticker": ["XYZ"], "shares_outstanding": [92_000_000],   # today's count only
})
# ANY historical join against this returns the SAME post-buyback count,
# whether you ask for 2015 weights or last week's

# RIGHT: append-only history, one row per change in share count
shares_hist = pd.DataFrame({
    "ticker":        ["XYZ", "XYZ", "XYZ"],
    "effective_date": pd.to_datetime(["2010-01-01", "2026-03-01", "2026-04-15"]),
    "shares_outstanding": [100_000_000, 100_000_000, 92_000_000],
    # row 2: buyback ANNOUNCED (no share change yet); row 3: buyback COMPLETED
})

prices = pd.DataFrame({
    "ticker": ["XYZ", "XYZ"],
    "date":   pd.to_datetime(["2015-06-15", "2026-06-15"]),
    "close":  [50.0, 80.0],
})

shares_hist = shares_hist.sort_values("effective_date")
prices = prices.sort_values("date")

panel = pd.merge_asof(
    prices, shares_hist,
    left_on="date", right_on="effective_date",
    by="ticker", direction="backward",   # last known share count AT that date
)
panel["market_cap"] = panel["close"] * panel["shares_outstanding"]
# 2015 row correctly uses 100,000,000 shares; 2026 row correctly uses 92,000,000`,
    trap: `Assuming the fix is complete once you add an effective_date column, without checking WHICH date the vendor actually stamps it with. Some vendors date a buyback's share-count change by the completion date, others by the announcement date, and a few by the next scheduled filing date regardless of when shares actually retired -- silently joining on the wrong one reintroduces a smaller version of the exact bug the table redesign was meant to fix.`,
    followUp: `The same company also did a secondary stock offering in 2018, increasing shares outstanding. Does an as-of join handle an INCREASE in shares the same way it handles a buyback's decrease, or does one of the two directions need something extra?`,
  },
  {
    id: "qr-pit-01-what-is-lookahead",
    module: "pit",
    title: "What lookahead bias does",
    difficulty: "warmup",
    question: `What is lookahead bias, and why does it INFLATE backtest performance rather than just adding noise?`,
    thinking: `Define it precisely first: lookahead bias means a simulated decision at time t uses information that was not actually available at time t. Then ask the key question -- why does this bias results UP instead of just making them random? Because future information is correlated with future returns. If your feature accidentally contains Tuesday's price and you use it to "predict" Tuesday's return, you are not adding random noise -- you are adding the answer key. Even tiny leaks compound: a signal that peeks one day ahead at a fraction of the data can double a Sharpe ratio, because genuine predictive edges in markets are tiny (correlations of 0.02-0.05), so even a weak echo of the future dwarfs them. That is why point-in-time (PIT) discipline -- reconstructing exactly what was knowable at each timestamp -- is the foundation the whole research stack sits on.`,
    answer: `Lookahead bias is using information in a simulated decision that was not available at decision time. It inflates rather than randomizes results because future data is correlated with the returns you are scoring against -- you are grading yourself with the answer key in hand. Since real edges are tiny, even a small leak dominates them, which is why impossibly high backtest Sharpes are the classic symptom.`,
    trap: `Saying "it adds noise to the backtest". Noise would be forgivable -- it averages out. Lookahead is a systematic upward bias, and it is worst exactly where it is hardest to see: subtle leaks through preprocessing steps rather than obvious ones through the signal itself.`,
    followUp: `Name three places lookahead can enter WITHOUT the signal formula referencing the future. (Full-sample normalization, backward-filled missing data, and a universe defined by today's index membership -- all covered later in this module.)`,
  },
  {
    id: "qr-pit-02-availability-vs-effective",
    module: "pit",
    title: "Availability date vs effective date",
    difficulty: "warmup",
    question: `A company's Q4 earnings cover the quarter ending December 31 but are announced on February 15. Which date do you use when joining earnings onto your daily price panel, and what are these two dates called?`,
    thinking: `Every piece of data has two timestamps and you must never confuse them. The EFFECTIVE date (or period end) is what the data is ABOUT -- December 31, the last day of the quarter being reported. The AVAILABILITY date (announcement or filing date) is when the market could first KNOW it -- February 15. For trading simulations the only date that matters for alignment is availability: on January 20 you did not know Q4 earnings, so a backtest that uses them on January 20 is trading on information from the future. Joining on the effective date is the single most common source of lookahead in fundamental strategies, and it flatters exactly the strategies that look best in interviews -- earnings-based signals appear to "predict" the announcement move because they already contain it. If the vendor only supplies effective dates, you must impose a conservative reporting lag yourself.`,
    answer: `Join on February 15, the availability date -- the first moment the market knew the numbers. December 31 is the effective date, describing what period the data covers, and joining on it lets the backtest trade six weeks before the information existed. Rule: effective date describes the data, availability date aligns the data.`,
    python: `import pandas as pd

# earnings: one row per (ticker, fiscal quarter), with BOTH dates.
#   period_end  = effective date (what the data is about)
#   ann_date    = availability date (when the market learned it)
# prices: daily panel with (date, ticker).

# merge_asof: for each price row, grab the most recent earnings
# row whose ann_date is AT OR BEFORE the price date. Both frames
# must be sorted by the 'on' key -- merge_asof requires it.
earnings = earnings.sort_values('ann_date')
prices = prices.sort_values('date')

panel = pd.merge_asof(
    prices,
    earnings[['ann_date', 'ticker', 'eps']],
    left_on='date',
    right_on='ann_date',   # availability date -- NEVER period_end
    by='ticker',           # match within each ticker separately
    direction='backward',  # only look into the past
)

# Result: on Jan 20 the row carries Q3 eps (announced last
# fall). Q4 eps first appears on Feb 15 -- exactly like live.`,
    trap: `Joining on period_end "because that is the date column the vendor put first". Vendors routinely ship fundamentals keyed by fiscal period; the availability date may be a secondary column or missing entirely. If it is missing, you must add a conservative lag -- not shrug and use period end.`,
    followUp: `The announcement hits at 4:30pm on February 15, after the close. Is February 15 still the right availability date for a close-to-close backtest? (No -- first tradable close is February 16; timestamp granularity matters.)`,
  },
  {
    id: "qr-pit-03-merge-asof-direction",
    module: "pit",
    title: "merge_asof direction",
    difficulty: "warmup",
    question: `pd.merge_asof has direction equal to backward, forward, or nearest. Explain what each does and which one is the only PIT-safe choice for joining data onto a trading timeline.`,
    thinking: `Picture standing on a trading date and reaching for the reference table. Backward: take the most recent reference row at or before your date -- "the last thing I knew". Forward: take the next row at or after your date -- reaching into the future. Nearest: whichever is closer in time, which half the time is the future. For point-in-time joins only backward mimics reality, because at decision time you can only possess what has already been published. Then ask when the others are legitimately useful, because the interviewer will: forward and nearest are fine for LABELING, not for features -- e.g. attaching the next earnings announcement to each date so you can study returns leading INTO events, where the future reference is the thing being predicted, not an input. The danger zone is using forward or nearest to fill feature columns: silent, severe lookahead.`,
    answer: `Backward picks the latest reference row at or before each left-hand timestamp -- the last known value, which is what a live system would have. Forward picks the next row at or after, and nearest picks the closer of the two -- both can pull future rows. For features, backward is the only PIT-safe direction. Forward and nearest are only defensible for building labels or event studies where the future row is the target, not an input.`,
    python: `import pandas as pd

# trades: decision timestamps. quotes: reference data updates.
trades = trades.sort_values('ts')
quotes = quotes.sort_values('ts')

# PIT-safe: last known quote at or before each trade time.
safe = pd.merge_asof(trades, quotes, on='ts',
                     direction='backward')

# LOOKAHEAD if used as a feature: grabs the NEXT quote,
# which did not exist yet at decision time.
leaky = pd.merge_asof(trades, quotes, on='ts',
                      direction='forward')

# Half-lookahead: whichever side is closer. Still leaky.
also_leaky = pd.merge_asof(trades, quotes, on='ts',
                           direction='nearest')

# Legitimate 'forward' use -- as a LABEL: time until the next
# earnings announcement, a thing you are predicting toward.
next_ann = pd.merge_asof(trades, anns, on='ts',
                         direction='forward')
next_ann['days_to_ann'] = (next_ann['ann_ts']
                           - next_ann['ts']).dt.days`,
    trap: `Note the boundary: backward includes rows with EXACTLY equal timestamps (allow_exact_matches=True by default). If your reference row is stamped at the same instant as the decision but was actually published milliseconds later -- or after the close of that stamp date -- an exact match is itself a leak. Set allow_exact_matches=False when equality means "not yet knowable".`,
  },
  {
    id: "qr-pit-04-merge-asof-tolerance-by",
    module: "pit",
    title: "merge_asof by-groups and tolerance",
    difficulty: "core",
    question: `You merge_asof quarterly fundamentals onto daily prices for 3000 tickers. Why do you need the by argument, and what problem does tolerance solve?`,
    thinking: `Two independent failure modes. Without by='ticker', merge_asof matches on time alone across the ENTIRE reference table -- so Apple's Monday row can pick up Zoom's fundamentals if Zoom filed more recently. The join runs without error and the output looks plausible, which is what makes it lethal; by performs the as-of match within each ticker separately. Tolerance addresses staleness: backward-asof reaches indefinitely far into the past, so a ticker that stopped filing two years ago (delisting, halt, data gap) still carries its last known fundamentals forward forever. Your "value" signal is then ranking live companies against ghosts of stale data. tolerance=pd.Timedelta('135D') says: if the last filing is older than ~4.5 months (one quarter plus a filing lag), return NaN instead -- and NaN is the truthful answer, because a live system would flag that data as stale too.`,
    answer: `by='ticker' scopes the as-of match within each ticker; without it the join silently matches across companies on time alone. tolerance caps how stale a match may be -- backward-asof otherwise carries a last-known value forward forever, so dead or halted names keep years-old fundamentals. A tolerance of about one reporting period plus filing lag turns overly stale data into NaN, which is what a live system would tell you.`,
    python: `import pandas as pd

# fund: (ann_date, ticker, book_value) -- one row per filing.
# px:   (date, ticker, close) -- daily panel.
# merge_asof demands sorting by the time key on both sides.
fund = fund.sort_values('ann_date')
px = px.sort_values('date')

panel = pd.merge_asof(
    px,
    fund,
    left_on='date',
    right_on='ann_date',
    by='ticker',                      # match within ticker
    direction='backward',             # only the past
    tolerance=pd.Timedelta('135D'),   # ~1 quarter + filing lag
)
# Rows whose latest filing is >135 days old get NaN book_value
# instead of a zombie value -- rank them out, do not trade them.

# Diagnostics you should actually run:
staleness = (panel['date'] - panel['ann_date']).dt.days
# 1) how stale is the typical matched filing?
med_stale = staleness.median()
# 2) what fraction of rows failed the tolerance (NaN)?
miss_rate = panel['book_value'].isna().mean()
# A spike in miss_rate flags a feed outage BEFORE it becomes
# a mystery in the backtest.`,
    trap: `Forgetting that with by-groups the sort requirement is on the time key overall, and an unsorted frame raises -- but a subtler bug does not: duplicate ann_date rows per ticker (amended filings same day) make the match arbitrary among duplicates. Deduplicate deliberately, keeping the row a live system would have kept.`,
    followUp: `Why is 135 days a reasonable tolerance for quarterly US fundamentals but wrong for annual-only international filers? (Their gap between filings is ~12 months plus lag -- tolerance must match the reporting cadence of the data.)`,
  },
  {
    id: "qr-pit-05-restatements",
    module: "pit",
    title: "Restatements and first-reported data",
    difficulty: "core",
    question: `A company reports Q4 EPS of 2.10 in February, then restates it to 1.40 in June. Your vendor's current database shows 1.40 for Q4. What is wrong with backtesting on that, and how should the data be structured?`,
    thinking: `Ask what a trader in March actually knew: 2.10. The restated 1.40 did not exist until June. A "current" database silently overwrites history with the corrected value, so a backtest run today feeds March-you a number June-you learned -- lookahead through data revision rather than through timestamps. This is insidiously selective, too: restatements are more common when something went wrong at the company, so the corrections are correlated with future bad returns. Backtesting on corrected data means your signal quietly sidesteps disasters it could never have seen coming -- inflating performance exactly on the names where real money would have been lost. The fix is vintage (also called point-in-time or snapshot) data: every value carries the date it was PUBLISHED, restatements append new rows instead of overwriting, and the as-of join picks whichever row was the latest published as of the simulation date.`,
    answer: `The current database has been retroactively corrected -- a March simulation would see June's restated 1.40, which is lookahead via revision. Worse, restatements correlate with trouble, so corrected data lets the backtest dodge blowups it could not have dodged live. You need vintage data: each (ticker, period) keeps every published version with its publication date, and an as-of join on publication date reproduces exactly what was known when.`,
    python: `import pandas as pd

# vintages: append-only fact table. NOTHING is ever overwritten.
#   ticker, period_end, pub_date, eps
# The restatement is simply a second row for the same period:
#   AAA  2025-12-31  2026-02-15  2.10   <- first-reported
#   AAA  2025-12-31  2026-06-10  1.40   <- restatement

def eps_asof(vintages, asof_date):
    # What did the market believe about each period on asof_date?
    # 1) drop rows published after the as-of date (unknowable)
    known = vintages[vintages['pub_date'] <= asof_date]
    # 2) among the remaining versions of each period, keep the
    #    most recently published one -- the belief at the time
    known = known.sort_values('pub_date')
    latest = known.groupby(['ticker', 'period_end']).tail(1)
    return latest

# March sim date -> returns 2.10 (only version then published).
mar = eps_asof(vintages, pd.Timestamp('2026-03-15'))
# July sim date -> returns 1.40 (restatement now known).
jul = eps_asof(vintages, pd.Timestamp('2026-07-15'))

# Vendors sell this as 'point-in-time fundamentals'; if all
# you have is a current snapshot, no lag hack fully fixes it.`,
    trap: `"Just use first-reported values everywhere." Closer to honest, but wrong in the other direction: after June, live traders DID know 1.40, and a simulation running through autumn should use it. The correct rule is not first-reported, it is latest-known-as-of-each-date.`,
    followUp: `Same machinery, different field: analyst estimate revisions arrive continuously. What does the vintage table look like there, and what new signal falls out of it for free? (Revision momentum -- the CHANGES in beliefs are themselves a classic signal.)`,
  },
  {
    id: "qr-pit-06-universe-reconstruction",
    module: "pit",
    title: "As-of-then universe reconstruction",
    difficulty: "core",
    question: `You backtest a strategy from 2010 using today's S&P 500 members as the universe. Why is the result inflated, and how do you build the universe correctly?`,
    thinking: `Ask what "today's members" secretly conditions on. A company is in the index today because it survived and grew -- so backtesting on today's list means your 2010 universe already excludes everything that later went bankrupt, was delisted, or shrank, and includes 2010-era small caps that you only know matter because they later won (you would be buying Nvidia in 2010 because 2026-you knows how that movie ends). This is survivorship bias plus its mirror image, inclusion bias, and both push returns up -- classic studies put the flattery at several percent per year. The fix is reconstructing the universe as-of-then: a membership table of (ticker, add_date, drop_date) intervals, from which you derive who was actually in the index on each historical date. Every downstream step -- ranks, z-scores, neutralization -- must run on that day's true member set, because cross-sectional statistics change when the roster changes.`,
    answer: `Using today's members conditions on survival and success that was unknowable in 2010 -- dead companies are excluded and future winners pre-included, inflating returns materially. Correct approach: maintain membership intervals (add date, drop date) and reconstruct each date's actual roster, so every cross-sectional computation runs on the stocks a 2010 trader could really have held -- including the ones that later went to zero.`,
    python: `import pandas as pd
import numpy as np

# members: one row per membership spell:
#   ticker, add_date, drop_date (NaT = still a member today)
# dates: DatetimeIndex of backtest days.

# Open-ended spells: treat NaT as 'far future' for comparisons.
drop = members['drop_date'].fillna(pd.Timestamp('2262-01-01'))

# Build a boolean panel: was ticker t a member on date d?
# Vectorized via numpy broadcasting -- no date loop.
d = dates.values[:, None]                  # (n_dates, 1)
add = members['add_date'].values[None, :]  # (1, n_spells)
drp = drop.values[None, :]
in_spell = (d >= add) & (d < drp)          # (n_dates, n_spells)

univ = pd.DataFrame(in_spell, index=dates,
                    columns=members['ticker'].values)
# Same ticker can have multiple spells (dropped, re-added):
# a ticker is in the universe if ANY of its spells covers d.
univ = univ.T.groupby(level=0).any().T

# Enforce it everywhere downstream: mask before ranking, so
# per-date stats use only that day's true roster.
sig_in_univ = sig.where(univ)
ranks = sig_in_univ.rank(axis=1, pct=True)`,
    trap: `Fixing the universe but leaving the PRICE data survivorship-biased -- a vendor file that only contains currently listed tickers has already deleted the bankruptcies. The universe table and the return data must both include the dead.`,
    followUp: `Index adds and drops are announced days before they take effect. For a strategy trading the announcement, which date belongs in your membership table? (Both -- announcement date is the information event, effective date is when index funds must trade. Same availability-vs-effective split as fundamentals.)`,
  },
  {
    id: "qr-pit-07-bfill-trap",
    module: "pit",
    title: "The bfill trap",
    difficulty: "core",
    question: `A teammate fills missing values in a feature panel with df.bfill() because "it fills the gaps and the backtest improves". Explain what bfill does on a time axis and why the improvement is fake.`,
    thinking: `Spell out the mechanics: bfill (backward fill) propagates the NEXT valid observation backward in time -- a gap on Tuesday gets filled with Thursday's value. On a time-indexed feature, that plants future data in past rows by construction. Then reason about why the backtest "improves": the filled value is not just future data, it is future data that correlates with returns over exactly the gap period -- if the feature is price-linked, Tuesday now partially knows where things stood on Thursday. The tell in their own sentence is "the backtest improved": a pure data-cleaning step has no business improving performance, and any preprocessing change that does should be treated as a lookahead alarm until proven otherwise. The honest direction is ffill (forward fill) -- carrying the LAST KNOWN value forward, which is what a live system genuinely has -- with a staleness limit so dead names do not carry ghosts forever.`,
    answer: `bfill copies the next future observation backward into the gap -- Tuesday's hole is filled with Thursday's value, which is textbook lookahead on any time axis. The backtest improves precisely BECAUSE information leaked, and that improvement is the red flag: cleaning steps should not add alpha. Use ffill, which carries the last known value forward like a live system would, with a limit so values cannot go stale indefinitely.`,
    python: `import pandas as pd
import numpy as np

# feat: wide feature panel, index = dates ascending,
# columns = tickers, with gaps (NaN) from data outages.

# WRONG: pulls FUTURE values backward into the gap.
leaky = feat.bfill()

# RIGHT: carry the last KNOWN value forward, and cap staleness
# so a name that stopped updating goes NaN after 5 days
# instead of trading on fossils.
safe = feat.ffill(limit=5)

# Prove the leak to your teammate mechanically: truncate the
# data at a cutoff and compare the 'past' after each fill.
cut = feat.index[len(feat) // 2]
full_fill = feat.bfill()
trunc_fill = feat.loc[:cut].bfill()
# Rows at/before the cutoff DIFFER -> the fill used the future.
leak_rows = (full_fill.loc[:cut]
             .ne(trunc_fill)
             .any(axis=1)
             .sum())

# Same test on ffill: past rows identical -> no leak.
same = feat.ffill(limit=5).loc[:cut].equals(
    feat.loc[:cut].ffill(limit=5))   # True`,
    trap: `Believing ffill is unconditionally safe. Forward-filling is PIT-honest but can still be WRONG: filling a delisted stock's price forward for months creates phantom tradability. ffill needs a limit and a delisting mask -- honest direction, bounded staleness.`,
    followUp: `interpolate() also looks innocent. Which interpolation methods leak and why? (Linear interpolation between the previous and NEXT point uses the future endpoint -- it is bfill wearing a suit.)`,
  },
  {
    id: "qr-pit-08-rolling-center-trap",
    module: "pit",
    title: "The rolling center=True trap",
    difficulty: "core",
    question: `Someone smooths a signal with rolling(21, center=True).mean() and the strategy's Sharpe doubles. What happened?`,
    thinking: `Unpack what center=True changes: instead of the window ENDING at row t (21 past days), the window is CENTERED on t -- 10 days of past, today, and 10 days of FUTURE. The smoothed value at each date is now an average that includes ten days of prices that had not happened yet. Then reason about why this particular leak is so flattering for a trading signal: a centered moving average turns each point into a preview of the local trend -- the smoothed series peaks and troughs roughly WITH the raw series rather than lagging it, so a strategy trading its slope appears to catch turning points with impossible timing. Doubling the Sharpe from a "smoothing tweak" is exactly the cleaning-step-adds-alpha alarm again. Centered windows are legitimate tools -- for offline visualization, seasonal decomposition, or labeling historical regimes -- anywhere output does not feed a time-t decision.`,
    answer: `center=True shifts the window to straddle each date -- with a 21-day window, ten of the averaged observations are in the future. The smoothed signal effectively previews the local trend, so trades appear to anticipate turning points they were actually told about. It is fine for plots and offline analysis, never for features. Trailing windows only: rolling(21) with the default center=False.`,
    python: `import pandas as pd
import numpy as np

# sig: raw daily signal, index ascending dates.

# WRONG for features: window spans t-10 .. t+10.
smooth_leaky = sig.rolling(21, center=True).mean()

# RIGHT: trailing window, spans t-20 .. t. Lags, but honest.
smooth_safe = sig.rolling(21, min_periods=15).mean()

# If the trailing lag genuinely hurts, the honest upgrade is
# heavier recent weighting -- NOT a peek at the future:
smooth_ewm = sig.ewm(halflife=5, min_periods=15).mean()

# Mechanical proof of the leak (truncation test again):
cut = sig.index[len(sig) // 2]
a = sig.rolling(21, center=True).mean().loc[:cut]
b = sig.loc[:cut].rolling(21, center=True).mean()
n_changed = a.ne(b).sum()   # >0: past output depends on future
# The last 10 pre-cutoff rows differ -- exactly the half-window
# of future data each centered value consumes.

c = sig.rolling(21).mean().loc[:cut]
d = sig.loc[:cut].rolling(21).mean()
assert c.equals(d)          # trailing window: past is stable`,
    trap: `The same bug hides in scipy filters and signal-processing helpers: savgol_filter, zero-phase filtfilt, and most 'smoothing' utilities are centered or two-pass by design. Anything advertised as zero-lag on historical data is telling you it reads the future.`,
    followUp: `Why does the truncation test flag exactly the last 10 rows before the cutoff? (Each centered value needs 10 future rows; the final 10 rows lose part of their forward half when you truncate -- the leak radius equals the forward half-window.)`,
  },
  {
    id: "qr-pit-09-full-sample-zscore-trap",
    module: "pit",
    title: "The full-sample z-score trap",
    difficulty: "core",
    question: `A researcher normalizes a time-series feature as x minus x.mean() over x.std(), computed over the whole 15-year sample, before backtesting. What is the leak, and what should they do instead?`,
    thinking: `The formula looks static and harmless -- that is what makes this the most common leak in quant code. Ask what the 2011 rows are being divided by: a standard deviation computed from 2011 THROUGH 2025. The 2011 backtest decisions depend on volatility that had not happened yet. Then reason about how the damage manifests: it is subtle, not catastrophic, which makes it worse. Full-sample stats tell early rows where the eventual center and scale of the distribution will be -- if the feature trends over the sample, early z-scores are systematically signed by future knowledge, and threshold-based rules ("trade when z exceeds 2") fire with calibration no live system could have had. The honest alternatives, in order of preference: expanding-window stats (each row normalized by its own past only), rolling-window stats (bounded memory), or per-date cross-sectional stats, which use only today's rows and are inherently PIT-safe.`,
    answer: `Full-sample mean and std let every early row see the future's distribution -- 2011 values are scaled by 2025 volatility. Thresholded rules then fire with impossibly good calibration. Replace with expanding statistics (each row sees only its own past, plus a min_periods burn-in), a rolling window if you want bounded memory, or cross-sectional per-date normalization which cannot leak by construction. In live trading you could not compute the full-sample version -- that is the litmus test.`,
    python: `import pandas as pd
import numpy as np

# x: daily time-series feature, index ascending.

# WRONG: mean/std summarize the ENTIRE sample, including the
# future relative to every early row.
z_leaky = (x - x.mean()) / x.std()

# RIGHT (expanding): row t is normalized by stats of rows <= t.
m = x.expanding(min_periods=252).mean()
s = x.expanding(min_periods=252).std()
z_exp = (x - m) / s
# NOTE: even this has a subtle off-by-one -- stats INCLUDE row
# t itself. For strict discipline, shift the stats by one day:
z_strict = (x - m.shift(1)) / s.shift(1)

# RIGHT (rolling): recent-regime scale, bounded memory.
z_roll = (x - x.rolling(756, min_periods=252).mean()) / (
    x.rolling(756, min_periods=252).std())

# The litmus test, mechanized: recompute on truncated data and
# compare the shared history. Leaky version changes; expanding
# version does not.
cut = x.index[len(x) // 2]
assert not (x - x.mean()).loc[:cut].equals(
    (x.loc[:cut] - x.loc[:cut].mean()))
assert z_exp.loc[:cut].equals(
    ((x - m) / s).loc[:cut])`,
    trap: `The same crime with different aliases: fitting sklearn's StandardScaler, a PCA, or ANY model on the full sample before backtesting. If a fitted object's parameters depend on all rows, every transformed row inherits the future. Fit on the past, apply forward -- always.`,
    followUp: `Cross-sectional per-date z-scores were called inherently safe. Why exactly? (They aggregate over stocks WITHIN one date, never over time -- there is no future row in the computation to leak from.)`,
  },
  {
    id: "qr-pit-10-reporting-lag",
    module: "pit",
    title: "Imposing a reporting lag",
    difficulty: "core",
    question: `Your fundamentals vendor provides only fiscal period end dates -- no announcement dates. You cannot buy better data this week. How do you make this usable with minimal lookahead risk?`,
    thinking: `The principled answer is "get PIT data", but interviewers ask this precisely because real desks face it. The engineering question becomes: what availability date can I IMPUTE such that I am almost never early? Reason from filing regulation and empirics: US quarterly filings are due 40-45 days after period end depending on company size, annuals up to 90; most companies announce earlier than the deadline, but you must cover the slow tail. So impose a conservative lag -- period end plus, say, 75 calendar days for quarterly data -- and treat that as the availability date in your merge_asof. Being conservative costs you a few weeks of signal freshness on fast filers (a mild, honest performance haircut); being aggressive risks lookahead (a dishonest performance boost). The asymmetry decides it: always err stale. And flag the residual risk: restatements are still invisible with this data, and no lag fixes that.`,
    answer: `Impute availability as period end plus a conservative lag calibrated to filing deadlines -- around 75 calendar days for US quarterly data covers the slow tail -- and use that imputed date in the as-of join. You sacrifice signal freshness on fast filers, which biases results DOWN slightly; the alternative biases them UP dishonestly. State the limitation openly: restatement lookahead remains, since a current-snapshot vendor has already overwritten history.`,
    python: `import pandas as pd

# fund: (ticker, period_end, book_value) -- NO announcement date.

# Impose a conservative availability date. 75 calendar days
# covers nearly all US quarterly filers (deadline 40-45 days,
# plus stragglers and amended filings).
fund = fund.copy()
fund['avail_date'] = fund['period_end'] + pd.Timedelta(days=75)

# Then the standard PIT join, keyed on the IMPUTED date.
fund = fund.sort_values('avail_date')
px = px.sort_values('date')
panel = pd.merge_asof(
    px, fund,
    left_on='date', right_on='avail_date',
    by='ticker', direction='backward',
    tolerance=pd.Timedelta('200D'),
)

# Sensitivity analysis -- the professional touch: rerun the
# backtest at lags of 45, 60, 75, 90 days. If performance
# degrades sharply as the lag grows, the strategy was living
# off the earliest (least certain) part of the window -- treat
# results near the deadline boundary with suspicion.
for lag in [45, 60, 75, 90]:
    pass  # rebuild avail_date with each lag and re-run`,
    trap: `Using a short "average" lag like 30 days because most companies report by then. PIT discipline is about the worst case, not the average: the 20% of companies still unreported at day 30 are disproportionately the troubled ones (late filings correlate with bad news), so an average lag leaks exactly the most damaging information.`,
    followUp: `Performance falls a lot between the 45- and 75-day lag runs. What are the two competing explanations, and how do you tell them apart? (Real earnings-drift alpha that decays fast, versus lookahead at the short lag. Check whether the extra P&L concentrates in late-filing names -- alpha from firms that had not filed yet is lookahead.)`,
  },
  {
    id: "qr-pit-11-mechanical-lookahead-detection",
    module: "pit",
    title: "Mechanical lookahead detection",
    difficulty: "hard",
    question: `Design an automated test that catches lookahead in a feature pipeline you did not write -- treat the pipeline as a black box.`,
    thinking: `Start from the definition and turn it into an invariant you can assert: if outputs at time t depend only on inputs at or before t, then CHANGING inputs after t must leave outputs at or before t bit-for-bit unchanged. That property is checkable without reading a line of the pipeline's code. Construct the test: run the pipeline on the full input; pick a cutoff date; perturb strictly-future rows -- scramble them, scale them by 10, or simply truncate them away entirely; rerun; compare outputs at or before the cutoff with exact equality (NaN positions included). Any difference is a proof, not a suspicion -- perturbation of the future reached the past, and the offending columns tell you where to dig. Sweep several cutoffs, because leaks with a finite radius (a centered window leaks only half a window back) can slip past a single unlucky cutoff. This is a property-based test: pin the invariant, not the implementation, and put it in CI so refits and refactors cannot silently reintroduce a leak.`,
    answer: `Assert the causality invariant directly: perturb or truncate all input rows after a cutoff, rerun the pipeline, and require outputs at or before the cutoff to be exactly identical to the full-sample run. Any difference proves future data reached the past, and the differing columns localize the leak. Sweep multiple cutoffs to catch finite-radius leaks like centered windows, and run it in CI on every pipeline change.`,
    python: `import pandas as pd
import numpy as np

def lookahead_audit(pipeline, raw, cutoffs, seed=0):
    # pipeline: function raw_df -> feature_df (both date-indexed)
    # Invariant: rows <= cutoff of the output must not depend
    # on rows > cutoff of the input.
    rng = np.random.default_rng(seed)
    base = pipeline(raw)
    failures = []
    for cut in cutoffs:
        fut = raw.index > cut
        # Perturbation 1: scramble the future violently.
        pert = raw.copy()
        noise = rng.standard_normal(pert.loc[fut].shape)
        pert.loc[fut] = pert.loc[fut] * 3 + noise * 10
        # Perturbation 2: remove the future entirely.
        trunc = raw.loc[~fut]
        for variant in (pipeline(pert), pipeline(trunc)):
            got = variant.loc[:cut]
            want = base.loc[:cut].reindex_like(got)
            # exact equality, NaNs matching NaNs -- no tolerance:
            # ANY drift means the future touched the past.
            same = got.eq(want) | (got.isna() & want.isna())
            if not same.all().all():
                bad_cols = same.all()
                failures.append((cut, list(
                    bad_cols[~bad_cols].index)))
    return failures   # empty list = audit passed

# Sweep cutoffs so half-window leaks cannot dodge the test.
# cuts = raw.index[::len(raw) // 8][1:-1]
# assert lookahead_audit(build_features, raw, cuts) == []`,
    trap: `Comparing with a loose numerical tolerance "to avoid float noise". A deterministic pipeline given identical past inputs produces identical past outputs -- there is no legitimate float noise across the runs. Tolerance is exactly the crack a small leak hides in.`,
    followUp: `The audit passes on the feature pipeline, yet the backtest is still leaky. Name two leak locations this test cannot see. (Downstream of features: the trade-execution alignment, and upstream of the raw table: a vendor file already contaminated -- e.g. survivorship-filtered or restated in place.)`,
  },
  {
    id: "qr-pit-12-sharpe-too-good",
    module: "pit",
    title: "Sharpe 3.1 -- what do you check first?",
    difficulty: "hard",
    question: `A new hire shows you a daily equity long-short backtest with a Sharpe of 3.1 on a simple price-based signal. What do you check, in what order, and why that order?`,
    thinking: `Start from the prior: simple signals on liquid equities do not produce a 3+ Sharpe -- competition has arbitraged that away, so the probability this is a bug vastly exceeds the probability it is alpha. Order your checks by yield per minute. First, the signal-to-return alignment: is the return being predicted strictly after the feature is knowable, with a trade lag? The off-by-one there is the single most common cause and takes minutes to check -- correlate the signal with the CONTEMPORANEOUS return; if that correlation is large, the smoking gun is found. Second, run the mechanical truncation audit over the whole pipeline -- catches bfill, centered windows, full-sample stats in one shot. Third, PIT-ness of the data itself: universe as-of-then, availability dating, restatements. Fourth, only after causality is clean: costs, shorting feasibility, and whether the P&L concentrates in illiquid names or a handful of days. The discipline being tested is that you sequence from cheapest-and-likeliest to slowest checks, and that your prior is skepticism.`,
    answer: `Prior first: 3+ Sharpe from a simple signal is almost certainly a bug, so hunt lookahead before admiring returns. Order: one, feature-return alignment and trade lag -- test by correlating the signal against same-day returns, which should be near zero; two, the mechanical truncation audit across the pipeline; three, data PIT-ness -- as-of-then universe, availability dates, restatements; four, realism -- costs, borrow, liquidity, and P&L concentration. Cheapest, highest-yield checks first.`,
    trap: `Jumping straight to "did you include transaction costs?" Costs might drag a Sharpe from 3.1 to 2.4 -- they cannot explain 3.1 existing. Reaching for the cost knob first signals you have not internalized how loudly a 3+ Sharpe screams lookahead.`,
    followUp: `Alignment is clean and the audit passes, yet Sharpe is still 2.8 -- and the P&L is concentrated in stocks under 50 million dollars of market cap. What is the story now? (Not lookahead but capacity fiction: microcap "alpha" that costs and market impact make untradable. The backtest is honest and worthless.)`,
  },
  {
    id: "qr-pit-13-timestamp-semantics",
    module: "pit",
    title: "What does the date on a row mean?",
    difficulty: "hard",
    question: `You are handed a new vendor dataset with a single date column and asked to add it to the research database. What questions do you ask before a single join is written, and how should the table be stored?`,
    thinking: `The deepest PIT habit is refusing to trust a bare date column. For every field, ask: when was this value KNOWABLE? A single date is ambiguous among at least four meanings -- the period the value describes (effective), the moment it was measured, the moment it was published (availability), and the moment your vendor's pipeline actually delivered the file to you. Only the last two bound what a live strategy could have used, and the vendor-delivery timestamp is the truly honest one: an "announcement date" is worthless if the vendor's feed materialized it three days later. So interrogate the vendor: is the history point-in-time or restated in place? Are rows revised, and are revisions new rows or overwrites? What is the collection lag distribution? Is the historical universe survivorship-filtered? Then store defensively: append-only, every row carrying both effective and availability timestamps plus your own ingestion timestamp, so any as-of question is answerable later. Data lacking a defensible availability date gets one imputed conservatively -- and documented.`,
    answer: `Establish what the date column MEANS: effective period, measurement time, publication time, or delivery time -- and insist on knowing when each field was knowable, since only publication and delivery bound live usability. Interrogate for in-place restatements, revision policy, collection lag, and survivorship filtering. Store append-only with three timestamps per row -- effective, availability, and your own ingestion time -- and impute a conservative documented availability date for anything that lacks one.`,
    trap: `Accepting "the date column is the date" and joining on it. Vendors overwhelmingly key rows by effective date because it looks cleaner -- and a backtest joined on effective dates is quietly reading filings weeks early. The absence of an availability column IS the finding; escalate it, do not paper over it.`,
    followUp: `Why record your own ingestion timestamp when the vendor already supplies a publication date? (Because the vendor's history can claim publication dates for rows their feed delivered late -- your ingestion log is the only availability record no one can rewrite.)`,
  },
  {
    id: "qr-pit-20260808-fiscal-quarter-misalignment",
    module: "pit",
    title: "Fiscal quarter misalignment in PIT joins",
    difficulty: "hard",
    question: `You join point-in-time fundamentals onto a daily price panel across a universe where companies use different fiscal year ends -- most report calendar quarters, but a chunk of retailers and some tech names run fiscal years ending in January or June. Your merge_asof by ticker, on report date, looks timing-correct. What can still go wrong, and how would you catch it?`,
    thinking: `The as-of merge is solving TIMING correctness -- it only uses what was knowable by each date -- but that is a different problem from CONTENT comparability. Two companies can each report their most recent quarter as of the same calendar date while describing entirely different economic periods: a calendar-aligned company's Q4 covers October through December, while a January-fiscal-year retailer's Q4 covers November through January, capturing the holiday season under a different label entirely. Any cross-sectional feature that compares "latest quarter" figures across names -- margin trends, quarter-over-quarter growth, sector z-scores -- is silently mixing periods with different seasonality and different economic content, even though every join individually respected point-in-time discipline. The standard fix is normalizing to trailing-twelve-months figures before any cross-sectional comparison, so every company's number covers the same rolling twelve months regardless of where its fiscal quarters fall.`,
    answer: `PIT-correct timing does not imply PIT-comparable content. Companies with offset fiscal years report quarters covering different calendar periods under the same label, so cross-sectional comparisons of "latest quarter" figures quietly mix seasons -- a January-fiscal retailer's Q4 includes the holiday season that a calendar-aligned peer's Q4 does not. Catch it by checking each company's fiscal year-end explicitly, and fix it by comparing trailing-twelve-month figures instead of labeled quarters, so every comparison spans the same rolling window regardless of fiscal calendar.`,
    trap: `Treating the vendor's "fiscal quarter number" (Q1, Q2, Q3, Q4) as a directly comparable label across companies. The label is an accounting convention, not a calendar guarantee -- two companies' Q4 can differ by up to three months of coverage, and nothing in the join itself will flag the mismatch.`,
    followUp: `How would you design the fundamentals table's schema so this comparison is correct by construction -- rather than relying on every downstream researcher remembering to convert to trailing-twelve-months themselves?`,
  },
  {
    id: "qr-pit-20260809-kfold-cv-leakage",
    module: "pit",
    title: "K-fold cross-validation leaks the future",
    difficulty: "hard",
    question: `A researcher trains a return-prediction model with scikit-learn's KFold(n_splits=5, shuffle=True) on five years of daily cross-sectional data, reports a strong out-of-fold R-squared, and wants to ship it. What is wrong with that validation, specifically, and what should replace it?`,
    thinking: `Work through what shuffle=True does to time-ordered data: it randomly scatters rows into five folds regardless of date, so when fold 3 is held out as "test", folds 1, 2, 4, and 5 -- which contain dates both before AND after fold 3's dates -- are used to fit the model. The model predicting fold 3 was trained partly on data from the future relative to fold 3's own timestamps. For financial features this is a serious leak: adjacent-in-time observations are autocorrelated, and features are often built from rolling windows that already smear information across nearby dates, so a model can partially recognize a test row because a near-identical row from three days later sat in its training fold. The reported R-squared is real, just measuring something closer to interpolation than genuine forecasting. The fix is a time-respecting split: walk-forward folds where training only uses data strictly before the test fold's start, plus a purge gap around the boundary sized to the longest feature lookback, so no rolling-window feature straddles the seam.`,
    answer: `shuffle=True scatters dates across folds, so each fold's training set contains future data relative to that fold's own test dates -- a random-shuffle split silently mixes in the exact lookahead the point-in-time discipline elsewhere in this module exists to prevent. Replace it with time-ordered walk-forward folds, training only on data strictly before each test period, plus a purge or embargo gap sized to the longest rolling-window feature so no feature straddles the train/test boundary. The reported R-squared under shuffled K-fold is measuring interpolation, not forecasting skill.`,
    python: `import numpy as np
import pandas as pd
from sklearn.model_selection import KFold

# df: long panel sorted by date, with a rolling-window feature already built
# (e.g. a 21-day rolling feature -- its longest lookback sets the purge width)

# WRONG: shuffled folds ignore time entirely
kf_bad = KFold(n_splits=5, shuffle=True, random_state=0)
# fold i's train set includes rows dated AFTER fold i's test rows --
# the model sees the future relative to what it is being scored on

# RIGHT: walk-forward, time-ordered, with a purge gap around each boundary
def walk_forward_splits(dates, n_folds=5, purge_days=21):
    unique_dates = np.sort(dates.unique())
    fold_edges = np.array_split(unique_dates, n_folds)
    for i in range(1, n_folds):
        test_start = fold_edges[i][0]
        train_end = test_start - pd.Timedelta(days=purge_days)  # purge/embargo
        train_mask = dates < train_end
        test_mask = (dates >= fold_edges[i][0]) & (dates <= fold_edges[i][-1])
        yield train_mask, test_mask

for train_mask, test_mask in walk_forward_splits(df["date"], purge_days=21):
    # fit on df[train_mask], score on df[test_mask] -- train is strictly
    # earlier than test, with a 21-day gap matching the feature's lookback
    pass`,
    trap: `Believing the leak is fixed just by sorting the DataFrame before calling KFold without shuffling. Sequential KFold without shuffle IS time-ordered fold-to-fold, but testing fold 2 still trains on folds 1, 3, 4, 5 -- folds 3 through 5 are still future data relative to fold 2. Only walk-forward, where train is always strictly before test, closes the leak completely.`,
    followUp: `You add the purge gap but the model's live performance still disappoints. What is the difference between purging on calendar days versus purging on the number of overlapping observations, and which one actually matches how your rolling features were built?`,
  },
  {
    id: "qr-pit-20260810-survivorship-membership",
    module: "pit",
    title: "Reconstructing point-in-time index membership",
    difficulty: "hard",
    question: `You are backtesting a strategy on "the Russell 2000" over 15 years, but the only membership list you have is today's constituent list. You use it for the whole backtest. What bias does that introduce, how large is it typically, and how do you fix it properly?`,
    thinking: `Name the mechanism precisely: today's constituent list only contains names that survived to today, by construction -- every company that was in the index at some point but has since been delisted, acquired, or dropped for poor performance is simply absent from your universe for the ENTIRE backtest, including the years when it genuinely was a member and genuinely tradeable. Since deletions from small-cap indices skew heavily toward distressed or failing companies, and additions skew toward companies that recently did well, using today's list systematically removes the worst historical outcomes and silently biases every metric optimistic -- inflating returns and understating volatility and drawdown, largest exactly where it is most tempting to backtest carelessly: small caps and long histories, where the literature finds the bias can be several percentage points of ANNUAL return. The fix is a point-in-time constituents file: for every historical date, the set of tickers actually members on that date, sourced from an index provider's historical file or reconstructed from addition and deletion announcements, with the daily backtest universe drawn from that file rather than one static list.`,
    answer: `Using today's constituent list for the whole history drops every name that was once in the index but has since delisted or been removed -- and removals skew toward failures, so you systematically excise the worst historical outcomes from every year of the backtest, not just recent ones. This survivorship bias inflates returns and understates volatility and drawdown, and in small-cap, long-history backtests the literature finds it can be several percentage points of ANNUAL return, not negligible. Fix it with a true point-in-time constituents file -- membership as of each historical date -- and drive the daily universe from that, never from one static list.`,
    python: `import pandas as pd

# WRONG: one static universe for the entire multi-year backtest
current_members = {"AAPL", "MSFT", "NVDA"}   # today's list only
# every name that delisted or was removed in year 3 of 15 is invisible
# for the WHOLE backtest, including the years it genuinely traded

# RIGHT: a point-in-time membership table, one row per (date, ticker)
# sourced from the index provider's historical additions/deletions file
pit_members = pd.DataFrame({
    "date":   pd.to_datetime(["2015-01-01", "2015-01-01", "2020-06-15"]),
    "ticker": ["ENRN", "AAPL", "AAPL"],   # a since-delisted name shows up
    "action": ["member", "member", "member"],
})

def universe_on(date, members):
    # true universe as of DATE -- pulls in names later removed, drops
    # names not yet added, exactly as a live trader would have seen it
    asof = members[members["date"] <= date]
    return set(asof.groupby("ticker").tail(1)
               .query("action == 'member'")["ticker"])

# each day's backtest universe comes from THIS, never from one fixed set
u_2015 = universe_on(pd.Timestamp("2015-06-01"), pit_members)`,
    trap: `Believing the bias is fixed just by including delisted-stock PRICE data (delisting returns) while still filtering the universe with today's membership list. Price coverage and membership coverage are separate problems -- a stock can have full historical prices in your database and still never enter the backtest at all if the universe filter itself is drawn from today's list.`,
    followUp: `Your point-in-time membership file has additions and deletions dated by ANNOUNCEMENT date, but index funds only trade the change on the EFFECTIVE date days later. Does that gap matter for your research backtest the way it matters for an index-tracking fund?`,
  },
  {
    id: "qr-pit-20260811-split-adjustment-lookahead",
    module: "pit",
    title: "The adjusted-price-level leak around a pending split",
    difficulty: "hard",
    question: `A stock announces a 4-for-1 split on June 1st, effective June 20th. Your vendor's price file is fully back-adjusted through all of history and refreshed nightly, so by the time you pull it for research, June 10th already shows a price divided by four. You are backtesting a decision made on June 10th, ten days before the split takes effect. What lookahead risk does that carry, given that the split ratio itself was already public knowledge on June 10th?`,
    thinking: `First rule out the wrong diagnosis: the split RATIO is not the leak here, since it was announced on June 1st and is genuinely public by June 10th -- correctly back-adjusting RETURNS computed across the ex-date is exactly the right thing to do, and it changes nothing about what was knowable. The actual leak is about price LEVEL, not ratio: on June 10th, the stock was still trading, quotable, and executable at its PRE-split price -- call it 200 dollars -- because the split had not taken effect yet. A fully-adjusted file shows that same June 10th row as 50 dollars, the POST-split level, because the file was built by scaling all of history down once the split occurred. Any feature or execution rule that depends on the actual dollar level a trader would have seen that day -- a minimum-price screen, a whole-share position sizer, a dollar-volume liquidity filter, joining against an options chain keyed by strike price -- computed from the adjusted file is silently evaluated against a price that did not exist in the market on June 10th. A "price under 100 dollars" screen that should have excluded this 200-dollar stock on June 10th wrongly includes it, because the adjusted file already shows 50. The fix is keeping two series and using each for its own purpose: the adjusted series strictly for computing returns across corporate actions, and an as-traded, unadjusted series for anything that depends on the actual quoted level or executable share count on a given historical date.`,
    answer: `The split ratio being announced in advance is not the problem -- back-adjusting returns across the ex-date using that ratio is correct. The leak is that the adjusted file also silently rewrites the PRICE LEVEL for dates before the split took effect, so June 10th shows the post-split 50 dollars even though the stock was actually quotable and tradable at 200 dollars that day. Any level-dependent logic -- minimum-price screens, whole-share position sizing, dollar-volume caps, options-strike joins -- computed from the adjusted file is evaluated against a price nobody could have traded at on that date. Keep two series: adjusted strictly for returns, as-traded for anything that depends on the real historical quoted level.`,
    trap: `Believing you are safe because "the ratio was already public, so nothing was leaked". That reasoning is correct for returns and wrong for level-dependent decisions -- the information that leaked is not the ratio, it is the FUTURE PRICE LEVEL substituted into a date when the market had not yet applied it, and no amount of the ratio being public fixes a rule that filters or sizes on dollar price.`,
    followUp: `A separate stock trades down to 4 dollars and gets delisted for falling below a minimum-price listing requirement, then the exchange later applies a reverse-split adjustment to its historical file. Does the same as-traded-versus-adjusted distinction matter for a minimum-price delisting screen applied to its history? (Yes -- a reverse-split-adjusted file can retroactively show a healthy price on dates when the stock was actually trading below the delisting threshold, hiding the real listing risk that existed at the time.)`,
  },
  {
    id: "qr-pit-20260812-earnings-timing-bmo-amc",
    module: "pit",
    title: "Earnings timing: BMO vs AMC and same-day misattribution",
    difficulty: "hard",
    question: `You're building an earnings-surprise feature: actual EPS minus consensus estimate, joined to that day's return to check if the market reacted as expected. Backtested IC looks great, but a colleague points out you may be misattributing the reaction. What's the issue, and how do you fix the join?`,
    thinking: `Ask when the news actually hit relative to the trading session. Some companies report before market open (BMO), others after market close (AMC), and a vendor's "report date" column usually doesn't say which. For a BMO report, that day's session is genuinely the first chance the market has to react, so joining surprise to that day's close-to-close return is correct. For an AMC report, the market was already closed when the news landed -- the real reaction happens on the NEXT trading day. Join every surprise to same-day return regardless of timing, and every AMC observation gets paired with a return that occurred before the news existed: not lookahead in the classic sense, but the same kind of damage -- it measures the wrong relationship, diluting or even inverting the true IC once AMC rows are a meaningful share of the sample.`,
    answer: `Vendor report dates usually don't distinguish before-market-open from after-market-close releases, but the correct reaction window depends on it: BMO news is priced into that same day's session, while AMC news isn't priced in until the NEXT trading day. Joining every surprise to same-day return silently misattributes all the AMC observations to a return that predates the news, diluting -- or, if AMC is the majority, inverting -- the measured IC. Fix: get or infer the BMO/AMC flag and shift AMC rows forward one trading day before joining to returns.`,
    python: `import numpy as np
import pandas as pd

earnings = pd.DataFrame({
    "ticker": tickers, "report_date": report_dates,
    "surprise": eps_actual - eps_estimate,
    "timing": timings,   # "BMO" or "AMC", from the vendor or inferred
})

trading_days = pd.DatetimeIndex(sorted(returns["date"].unique()))
report_dates_idx = pd.DatetimeIndex(earnings["report_date"])

# BMO: today's session reacts, so reaction_date == report_date
# AMC: market was closed, so the reaction is the NEXT trading day after it
next_idx = trading_days.searchsorted(report_dates_idx, side="right")
next_trading_day = trading_days[next_idx]

is_bmo = (earnings["timing"] == "BMO").to_numpy()
earnings["reaction_date"] = np.where(is_bmo, report_dates_idx, next_trading_day)

# join surprise to the return on the CORRECT reaction date, not report_date
merged = earnings.merge(
    returns.rename(columns={"date": "reaction_date"}),
    on=["ticker", "reaction_date"], how="left",
)

ic = merged.groupby("reaction_date").apply(
    lambda d: d["surprise"].corr(d["ret"], method="spearman")
)`,
    trap: `Assuming report_date already IS the reaction date because "that's the date the vendor gave me." For AMC reporters -- often the majority in some datasets -- that silently compares the surprise to a return window that closed before the earnings call even started, which is not lookahead in the classic sense but is just as damaging: it measures the wrong relationship entirely.`,
    followUp: `A report_date with no BMO/AMC flag at all -- how would you infer timing purely from price and volume data around the report date, without ever seeing the actual release time?`,
  },
  {
    id: "qr-pit-20260813-ipo-lockup-universe-entry",
    module: "pit",
    title: "IPO lockups and when a new listing enters the universe",
    difficulty: "hard",
    question: `A stock IPOs and you have clean daily prices from day one. Your universe-construction rule includes any stock with valid price and volume data. The stock enters your backtest immediately and your momentum signal trades it within the first month, well before the standard 180-day IPO lockup expires. What's wrong with including it that early, and how do you fix the universe rule?`,
    thinking: `Ask what "valid price and volume data" actually tells you versus what it does not. It confirms the stock trades and prints real prices -- it says nothing about the SUPPLY of shares actually available to trade. During the lockup period, insiders, founders, and early investors are contractually barred from selling, so the float, the shares genuinely available, is a small fraction of shares outstanding; volume and price action during this window can be thin, noisy, and driven by a narrow set of participants rather than broad price discovery. Then the lockup expires, typically 180 days after IPO, and a large supply of previously-locked shares can hit the market at once -- a well-documented pattern of abnormal negative returns around that specific date, driven by supply mechanics, not new information. Two distinct problems live in that window: signals computed on early post-IPO data are measuring a different, thinner microstructure regime than the one your strategy is calibrated for, and a backtest that includes the lockup-expiration date itself risks attributing a mechanical supply shock to whatever signal happened to be active that day. The practical universe fix is a minimum-listing-age filter, most simply excluding a stock until some number of trading days past its IPO date, calibrated to at least clear the thinnest early trading and ideally the lockup expiration.`,
    answer: `Passing a valid-price-and-volume filter says nothing about float -- during the lockup, most shares outstanding are contractually unsellable, so early trading reflects a thin, narrow-participation microstructure rather than the regime your signal is calibrated for. Worse, lockup expiration itself (commonly 180 days post-IPO) is associated with abnormal negative returns from the sheer supply of newly-sellable shares hitting the market, a mechanical event a backtest can misattribute to whatever signal was active that day. Fix: add a minimum-listing-age filter to universe construction -- exclude a stock for some number of trading days after its IPO date, long enough to clear both the thinnest early trading and the lockup expiration.`,
    python: `import pandas as pd

# ipo_dates: Series of IPO date per permno; px: long panel with date, permno
MIN_LISTING_AGE_DAYS = 200   # clears the standard ~180-day lockup with margin

listing_age = (
    px[["date", "permno"]]
    .merge(ipo_dates.rename("ipo_date"), on="permno", how="left")
    .assign(age=lambda d: (d["date"] - d["ipo_date"]).dt.days)
)

# universe membership now requires BOTH valid data AND enough listing history --
# a stock with perfect prices from day one is still excluded until it clears this
eligible = (listing_age["age"] >= MIN_LISTING_AGE_DAYS) | listing_age["ipo_date"].isna()

universe_by_date = (
    listing_age.loc[eligible]
    .groupby("date")["permno"]
    .apply(set)
)

# sanity check: no stock should appear in the universe before its own
# minimum-age threshold -- catches an off-by-one in the join above
violations = listing_age.loc[eligible & (listing_age["age"] < MIN_LISTING_AGE_DAYS)]
assert violations.empty`,
    trap: `Treating "the data looks clean" as sufficient evidence a stock is tradeable. Clean prices and nonzero volume are necessary but not sufficient -- they say nothing about float, borrow availability for shorting, or the mechanical supply event sitting on the calendar 180 days out, all of which a pure data-quality filter is blind to.`,
    followUp: `Your momentum signal's IC, measured across the whole universe, looks slightly better when you include recent IPOs than when you exclude them with the age filter. Should that observation make you reconsider the filter, or does it tell you something else about where that extra IC is coming from?`,
  },
  {
    id: "qr-pit-20260814-eod-close-intraday-join",
    module: "pit",
    title: "Joining EOD close against intraday alt-data timestamps",
    difficulty: "hard",
    question: `You're joining a daily close-price table against an alternative-data feed that arrives at various times during the trading session (news sentiment, say). Your close table stores one row per (ticker, date) with no time component. You backward-asof-join alt data to the nearest prior close. A sentiment score that arrived at 2pm on trading day T gets matched to T's own close price. Is that a leak, and why?`,
    thinking: `Yes -- and it's subtle because the join mechanics look right: direction="backward" is correct for "never look into the future." The bug is in what the close timestamp represents. A close price doesn't exist until the session ends, typically 4pm or later, but a date-only timestamp like "2024-06-03" gets treated by merge_asof as midnight at the start of that date. So a 2pm sentiment row compares as "after" a midnight stamp for the same date, and the join hands it a close that in reality is still hours from existing. Fix: store the actual print timestamp, not just the date, on every EOD field -- then backward-asof correctly falls back to the previous day's close instead.`,
    answer: `Yes, it's a lookahead leak. The join logic (direction="backward") is right, but the close's timestamp is stored as a bare date, which pandas treats as midnight -- so a 2pm alt-data row compares as arriving after that "timestamp" even though the actual closing print is still hours away. Fix by storing the real print time (e.g. 20:00 UTC) on the close row; backward-asof then correctly matches the 2pm row to the prior day's close instead.`,
    python: `import pandas as pd

# the close actually PRINTS at 20:00 UTC, but a naive pipeline stores it
# truncated to just the session date -- losing the print time entirely
close_full = pd.DataFrame({
    "asOf": pd.to_datetime(["2024-06-03 20:00", "2024-06-04 20:00"]),
    "ticker": ["AAPL", "AAPL"],
    "close": [190.0, 192.0],
}).sort_values("asOf")
close_dateonly = close_full.assign(asOf=close_full["asOf"].dt.normalize())  # truncated

alt = pd.DataFrame({
    "ts": pd.to_datetime(["2024-06-03 14:30"]),   # arrives mid-session, before the print
    "ticker": ["AAPL"],
    "sentiment": [0.4],
})

# WRONG: date-truncated close's midnight timestamp is <= 14:30 same day,
# so backward-asof hands the alt row a close that hasn't printed yet -- lookahead
leaky = pd.merge_asof(alt, close_dateonly, left_on="ts", right_on="asOf",
                       by="ticker", direction="backward")
print("leaky close seen at 14:30:", leaky["close"].iloc[0])   # 190.0 -- wrong, not printed yet

# RIGHT: keep the real print timestamp; backward-asof correctly finds nothing yet
clean = pd.merge_asof(alt, close_full, left_on="ts", right_on="asOf",
                       by="ticker", direction="backward")
print("clean close seen at 14:30:", clean["close"].iloc[0])   # NaN -- correct`,
    trap: `Assuming direction="backward" alone makes a merge_asof leak-proof. The direction only controls which side of a correctly-ordered timestamp you match; if the timestamp itself doesn't reflect when the data was actually knowable, backward-asof will happily hand you the future.`,
    followUp: `How would this same bug show up if you were joining quarterly fundamentals (reported with a fiscal period end date) against daily prices?`,
  },
  {
    id: "qr-pit-20260815-analyst-estimate-revisions",
    module: "pit",
    title: "Point-in-time discipline for analyst estimate revisions",
    difficulty: "hard",
    question: `You're building a consensus-EPS feature from a vendor table of (estimate_date, analyst_id, ticker, fiscal_period, eps_estimate) -- one row every time any analyst issues or revises an estimate. You need "the consensus (average) next-quarter EPS estimate as of date d" for every d in your backtest, with no lookahead. Walk me through building it, and name the classic mistake.`,
    thinking: `Consensus as of date d is not "the average of estimates dated d" -- most analysts don't revise on any given day, so that would silently drop everyone who last spoke up a week ago. What you actually want, per analyst, is their most recently issued estimate that is still valid as of d -- an as-of hold, exactly the same shape as a merge_asof but applied per analyst -- and then average those held values across all analysts who are still "live" as of d. The classic bug is computing consensus only from estimates that changed on day d: that makes the average move based on who happened to revise that day rather than reflecting the true blended view of every covering analyst, and it understates the number of contributing analysts. The second sharp edge is coverage decay: an analyst who quietly stopped covering the name two years ago still has an old row sitting in the table -- with a naive forward-fill you'd keep including their frozen, stale number forever, so you need an explicit staleness cutoff or a coverage-end signal.`,
    answer: `Per analyst, forward-fill their latest estimate forward through time (an as-of hold, not a rolling average of that day's revisions), then average across analysts still within a staleness window as of date d. The classic mistake is averaging only same-day revisions, which makes consensus swing based on who happened to update rather than reflecting all covering analysts' current views. Apply a cutoff (e.g. drop estimates older than about 90 days) so an analyst who stopped covering the name doesn't silently keep contributing a frozen number indefinitely.`,
    python: `import pandas as pd

raw = pd.DataFrame({
    "estimate_date": pd.to_datetime(["2026-01-05", "2026-02-10", "2026-01-20"]),
    "analyst_id":    ["A1", "A1", "A2"],
    "eps_estimate":  [2.10, 2.15, 2.05],
})

daily = pd.date_range(raw["estimate_date"].min(), "2026-03-01", freq="D")

# per analyst: hold the latest estimate forward -- an as-of fill, not a mean
wide = (raw.pivot(index="estimate_date", columns="analyst_id", values="eps_estimate")
           .reindex(daily)
           .ffill(limit=90))          # staleness cutoff: drop coverage after 90 stale days

# consensus = mean across analysts STILL live that day, ignoring dropped coverage
consensus = wide.mean(axis=1, skipna=True)
n_contributors = wide.notna().sum(axis=1)   # sanity-check: coverage shouldn't collapse to 1`,
    trap: `Grouping the raw table by estimate_date and averaging same-day rows to build the daily series. On days with zero revisions the consensus goes missing entirely, and even on active days it excludes every analyst who isn't revising that particular day -- both understate true coverage breadth.`,
    followUp: `A single analyst is a wild outlier on one estimate (a fat-finger 20.00 instead of 2.00). Should the consensus feature use a mean or a median across analysts, and how does that choice change the lookahead-safety of your as-of hold?`,
  },
  {
    id: "qr-pit-20260816-data-latency-production-mismatch",
    module: "pit",
    title: "Matching your backtest's data latency to production",
    difficulty: "warmup",
    question: `Your backtest uses end-of-day vendor files that land in your S3 bucket at 6pm ET, fully adjusted and cleaned, and assumes you can trade at that day's close. In production the same vendor's live feed for that day's close isn't available until 7:30pm, after most crossing networks have shut for the day. Is this a point-in-time bug, and how do you fix the backtest?`,
    thinking: `This is the same lookahead category as every other PIT bug in this module, wearing an operational-latency costume instead of a data-revision one: the backtest assumes a piece of information -- today's official close -- is actionable at a moment it, in fact, is not actionable in production. The fix follows the usual template: identify the TRUE availability timestamp, not the value's nominal as-of timestamp but when it was actually usable to place a trade, and shift your simulated decision point to match it. Concretely here, if the real close isn't tradeable-against until 7:30pm, the backtest should either execute at the next session's open instead of same-day close, or use whatever earlier, genuinely available price you'd realistically trade against. The tell that this bug exists at all is a mismatch between what a research file contains and what a trading system can act on -- always ask the operations question, not just the data question, before trusting any close-of-day price as a fill.`,
    answer: `Yes -- it's a lookahead bug: the backtest trades against a price it wouldn't actually have access to in time. Fix it by shifting the simulated execution point to match the real availability latency -- execute at the next session's open instead of same-day close, or use an earlier, genuinely tradeable price. The general rule: model the true "available and actionable" timestamp for every input, not its nominal as-of timestamp.`,
    trap: `Fixing this by re-timestamping the historical data to 7:30pm and leaving the rest of the backtest logic ("execute at the close price") unchanged. The backtest still trades AT the official close price, just with a later label -- the actual executable price at 7:30pm, after most venues have closed, may be materially different from or unavailable relative to that reported close.`,
    followUp: `How would you detect this class of bug systematically across a whole research codebase, rather than catching it one signal at a time? (Compare backtested Sharpe on a signal known to use only genuinely real-time inputs against the same signal built from the research-convenient EOD files; a persistent, unexplained gap between the two is often exactly this latency leak.)`,
  },
  {
    id: "qr-pit-20260817-macro-data-vintages",
    module: "pit",
    title: "Macro data vintages: using the originally-published GDP print, not the revised one",
    difficulty: "hard",
    question: `Your signal uses quarterly US GDP growth as a macro feature. The vendor feed you're pulling from gives you the LATEST revised GDP figure for every historical quarter. Why is that a lookahead problem even though GDP itself is dated correctly, and how do you fix it?`,
    thinking: `GDP, like most macro series, gets revised multiple times after its first release -- an advance estimate, then a second and third estimate, then annual and sometimes benchmark revisions years later, and the number can move meaningfully between vintages. A standard vendor feed typically overwrites history with the latest revision, so when you pull "Q2 2024 GDP" today you get the number as currently understood, not the number that was actually publicly known back when Q2 2024 GDP was first reported in mid-2024. Even though the row is correctly dated to Q2 2024, using that revised figure to build a signal you'd have traded on the day it was released is lookahead -- you're conditioning on information that didn't exist yet at that point in time. The fix is a real-time or "vintage" data source (ALFRED, the real-time archive alongside FRED, is the standard example) that lets you pull the value AS IT WAS PUBLISHED as of any given as-of date, and merge_asof that against your own historical dates using the release date, not the reference period end date, as the join key.`,
    answer: `The GDP row is dated correctly to its reference quarter, but a feed that overwrites history with the latest revision hands you information you couldn't have had on the day it was actually released -- classic lookahead even though the date label looks fine. Fix it with a real-time vintage source (like ALFRED alongside FRED) that returns the value as originally published, and join using the release date as the as-of key, not the reference-period date.`,
    python: `import pandas as pd

# vintage_data: each row is one (reference_quarter, release_date, value_as_published)
# combination -- a proper real-time archive keeps EVERY revision, not just the latest
vintages = pd.DataFrame({
    "reference_quarter": pd.to_datetime(["2024-04-01", "2024-04-01", "2024-04-01"]),
    "release_date": pd.to_datetime(["2024-07-25", "2024-08-29", "2024-09-26"]),
    "gdp_growth": [2.8, 3.0, 3.0],  # advance, second, third estimate -- moved on revision
})

trading_dates = pd.DataFrame({"date": pd.date_range("2024-07-01", "2024-10-01", freq="B")})

# as-of join keyed on RELEASE date -- each trading day gets whatever
# vintage was actually public knowledge on that day, never a future revision
merged = pd.merge_asof(
    trading_dates.sort_values("date"),
    vintages.sort_values("release_date"),
    left_on="date", right_on="release_date", direction="backward",
)`,
    trap: `Assuming a reporting LAG (like shifting by 30 days) fixes this the way it does for earnings. A fixed lag doesn't help because the problem isn't timing, it's which VALUE you're using -- you need the actual historical vintage value, not just a delayed copy of today's revised number.`,
    followUp: `What if you don't have access to a real-time vintage archive for a series you need? (Approximate by lagging conservatively past the typical revision-settling window and accept the feature is noisier and less precise than a true vintage feed, or drop the series if the revision magnitude is large relative to its signal.)`,
  },
  {
    id: "qr-pit-20260818-index-reconstitution",
    module: "pit",
    title: "Index reconstitution: announcement date vs effective date",
    difficulty: "hard",
    question: `S&P Dow Jones announces on a Thursday after the close that a stock will be added to the S&P 500, effective the following Monday. Your backtest includes the stock in the S&P 500 universe starting Thursday's close instead of Monday's. What bias does this introduce, and why is it worse than it sounds?`,
    thinking: `This is a lookahead bias that's easy to miss because both dates are "real" and both live in your reference data -- the mistake is picking the wrong one as the universe-membership cutoff, not inventing a fake date. Index additions are well known to run up in price BETWEEN the announcement and the effective date, because index funds and closet indexers have to buy in size and the whole market front-runs that mechanical flow. If your universe flags the stock as an S&P 500 member starting at the announcement, any index-relative feature you compute over that window (its beta to the index, its correlation to index members, a value or momentum rank against the S&P universe) picks up return behavior that's a direct consequence of information the model wasn't supposed to have yet -- the announcement itself. A live process couldn't have traded the stock as an S&P 500 constituent, or benchmarked it as one, until Monday's effective date, so any earlier inclusion manufactures performance out of a period where you're conditioning on future public information about future flows.`,
    answer: `Flagging membership from the announcement date instead of the effective date lets the backtest "see" the stock as an index member during exactly the window when it's getting a mechanical, well-documented run-up from anticipatory index-fund buying -- a real, known effect (the index-inclusion premium), not noise. The universe-membership timestamp needs to be the effective date, matching what a live process could actually trade against; treating the announcement date as the cutoff manufactures returns off public information the model shouldn't be conditioning on yet.`,
    python: `import pandas as pd

announce_date = pd.Timestamp("2026-08-20")   # Thursday, after close
effective_date = pd.Timestamp("2026-08-24")  # following Monday

dates = pd.date_range("2026-08-18", "2026-08-26", freq="B")

# correct: membership starts at the EFFECTIVE date, not the announcement
is_member = pd.Series(dates >= effective_date, index=dates, name="is_sp500_member")

# the wrong version a lookahead bug would produce, shown for contrast
is_member_wrong = pd.Series(dates >= announce_date, index=dates)

drift_days = int((is_member != is_member_wrong).sum())
print(f"{drift_days} days mislabeled as index members under the wrong cutoff")`,
    trap: `Assuming this only matters for index-tracking strategies. It also silently pollutes any cross-sectional feature that conditions on "is this an S&P 500 name" -- sector-neutral or index-relative z-scores computed over the announcement-to-effective window get contaminated by the same anticipatory flow.`,
    followUp: `What if your reference data vendor only gives you ONE membership date field and you can't tell whether it's announcement or effective? (Treat it as suspect and cross-check against a second source or the index provider's own press release archive -- silently trusting an unlabeled date field here is exactly how this bias sneaks into production.)`,
  },
  {
    id: "qr-pit-20260819-allow-exact-matches",
    module: "pit",
    title: "merge_asof's allow_exact_matches: same-timestamp data isn't always available yet",
    difficulty: "core",
    question: `You join intraday trade signals to the most recent news-sentiment score using pd.merge_asof(trades, sentiment, on="ts", direction="backward"). Both feeds are occasionally stamped with the identical timestamp because your ingestion layer rounds to the nearest second. Is a sentiment row with the same timestamp as a trade row safe to use for that trade?`,
    thinking: `merge_asof with direction="backward" and its default allow_exact_matches=True treats a right-row timestamped exactly equal to the left row as eligible -- "at or before" includes "at." That's correct when the equal timestamps genuinely represent the same instant of availability, e.g. two exchange-official timestamps. But here the equality is an artifact of ROUNDING to the nearest second, not evidence the sentiment score was actually published before the trade -- the news pipeline could easily have finished 400ms AFTER the trade's true sub-second timestamp, with rounding just happening to collide them onto the same second. Allowing that tie is a live PIT-violating leak dressed up as a coincidence of clock granularity. Fix: preserve finer-grained timestamps before the join so genuine ties become rare, or, if rounding is unavoidable, set allow_exact_matches=False so a tie never counts as available, forcing the join to fall back to the last row strictly before -- conservative, but never wrong in the leaking direction.`,
    answer: `Not necessarily. allow_exact_matches=True (the default) treats a tie as "available at or before," correct only if the identical timestamp reflects genuine simultaneous availability. Here the tie is a rounding artifact -- the sentiment score's true computation time is unknown and could easily be after the trade's true sub-second timestamp. Two fixes: preserve full-precision timestamps before the join so exact ties become rare and meaningful, or set allow_exact_matches=False so any tie falls back to the last row strictly before it -- conservative but never leaks.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "ts": pd.to_datetime(["2026-08-19 09:30:01", "2026-08-19 09:30:05"]),
    "trade_id": [1, 2],
})
sentiment = pd.DataFrame({
    "ts": pd.to_datetime(["2026-08-19 09:30:01", "2026-08-19 09:30:04"]),
    "score": [0.42, 0.55],
})
# both timestamps got rounded to the nearest second upstream -- the 09:30:01
# tie could really be sentiment-after-trade at sub-second resolution

# default: the tie at 09:30:01 counts as "available" -- may leak
leaky = pd.merge_asof(trades, sentiment, on="ts", direction="backward")

# conservative: a tie never counts as available; falls back to the prior row
safe = pd.merge_asof(
    trades, sentiment, on="ts", direction="backward", allow_exact_matches=False,
)
# trade_id 1 now gets NaN (nothing strictly before it) instead of a score
# that might not have existed yet -- an honest gap beats a maybe-leaked value`,
    trap: `Assuming allow_exact_matches only matters for genuinely simultaneous, well-defined events (two prints from the same exchange feed with identical official timestamps). Whenever either side's timestamp went through rounding, truncation, or batching upstream, an exact match stops being evidence of true ordering and becomes evidence of coincidental bucketing -- the default's permissiveness quietly inherits whatever precision was lost earlier in the pipeline.`,
    followUp: `You switch to allow_exact_matches=False and sentiment coverage drops noticeably, since genuine same-second events get excluded along with the coincidental ones. What's a better long-term fix than living with the conservative-but-lossy setting? (Fix it upstream -- preserve sub-second or monotonic sequence-number timestamps through ingestion instead of rounding, so ties become rare and, when they occur, are actually meaningful simultaneity rather than a granularity artifact.)`,
  },
  {
    id: "qr-pit-20260820-macro-data-revisions",
    module: "pit",
    title: "First-print vs revised macro data (non-farm payrolls)",
    difficulty: "hard",
    question: `You backtest a strategy that trades off the monthly US non-farm payrolls number, joined onto your daily panel by the release date. Your vendor's database stores only the CURRENT (most revised) value for each reference month, not what was originally reported. Why is this a point-in-time violation even though you correctly used the release date for the join, and how large is the problem typically?`,
    thinking: `Separate the two axes explicitly, because getting the date right while getting the VALUE wrong is exactly the trap here. You can nail the availability-vs-effective-date discipline from earlier in this module -- joining on release date, not reference month -- and still leak the future, because the number itself gets revised in subsequent releases (and sometimes for years, via annual benchmark revisions) as more complete survey data comes in. So a "January payrolls" figure sitting in a current-snapshot database is not the number the market actually saw on the January release date -- it is a later, more accurate estimate substituted into that date's row. This is exactly the earnings-restatement problem generalized to macro data, and it is often worse in relative magnitude for payrolls specifically: the initial print is famously noisy, routinely revised by 50,000 or more jobs across the following two releases -- large enough, relative to the number's typical market-moving surprise versus consensus, to flip the sign of what a live trader's signal would have read on the actual release date.`,
    answer: `The join is date-correct (release date, not reference month) but value-incorrect: current vendor databases typically store the latest-revised figure, not what was actually released that day, and payrolls revisions are large relative to typical market-moving surprises -- routine revisions of 50,000-plus jobs across the following two releases can flip the sign of "actual versus consensus" a live trader would have seen. This is the fundamentals-restatement problem generalized to macro data: you need a vintage (real-time) macro dataset such as ALFRED, which stores every historically-released vintage of each series, and join on release date using the vintage that existed as of that date -- never today's fully-revised value.`,
    python: `import pandas as pd

# vintages: append-only, one row per (reference_month, release_date, value).
# every time payrolls for a given month gets revised, a NEW row is added
# with a new release_date -- nothing is ever overwritten (same discipline
# as the earnings-restatement fundamentals table earlier in this module)
vintages = pd.DataFrame({
    "reference_month": pd.to_datetime(["2026-01-31"] * 3),
    "release_date": pd.to_datetime(["2026-02-06", "2026-03-06", "2026-04-03"]),
    "payrolls_change": [180_000, 210_000, 225_000],   # revised UP twice
})

def payrolls_asof(vintages, asof_date):
    known = vintages[vintages["release_date"] <= asof_date]
    return known.sort_values("release_date").groupby("reference_month").tail(1)

# a strategy trading on Feb 6 saw 180,000 -- NOT the 225,000 a current
# snapshot database would hand it if joined on release_date alone
feb6_view = payrolls_asof(vintages, pd.Timestamp("2026-02-06"))
today_view = payrolls_asof(vintages, pd.Timestamp("2026-08-20"))`,
    trap: `Assuming the release-date join alone is sufficient PIT discipline because "the timing is right". Timing correctness and value correctness are independent failure modes -- you can pass every check in the earlier "what does the date on a row mean" card and still be trading on a number that did not exist yet, because the row's DATE was right but its VALUE was silently overwritten by history.`,
    followUp: `Your vintage database only goes back 5 years, but you want to backtest 20 years of history. What is the defensible way to proceed for the older years where no vintage data exists, and what caveat must accompany any results from that period? (Use the current fully-revised value as a documented approximation for the pre-vintage years while flagging that period's results as carrying unknown-but-likely-positive lookahead bias, and cross-check whether the strategy's edge concentrates in the un-vintaged era versus the vintage-verified era -- concentration in the old data is a specific red flag, not proof of a larger real edge.)`,
  },
  {
    id: "qr-pit-20260821-cached-feature-lookahead",
    module: "pit",
    title: "The cached-feature lookahead: memoizing a rolling feature over full history",
    difficulty: "hard",
    question: `To speed up your walk-forward research loop, an engineer precomputes every rolling feature ONCE over the entire 15-year history and saves it to a parquet file that every fold then reads from. The features themselves use only trailing windows -- rolling(252).mean(), properly shift()-ed. Each individual fold's train/test split still looks correct. Is the cached file actually point-in-time safe, and if not, where exactly does the leak enter?`,
    thinking: `Separate two different questions that look like the same question. Is each row of the cached feature computed only from data at or before its own date? Yes, by construction, since the rolling window and shift are both correctly trailing. But that is not the same claim as: was the feature-building PROCESS itself blind to the future when it ran? It was not -- the engineer's precompute step touched the entire 15 years of raw data in one pass before any fold's training window even begins, which matters the moment any step in that pipeline uses information beyond a single row's own trailing window. The classic way this bites: if the rolling feature construction includes any full-panel step upstream -- dropping tickers whose full-history feature coverage was "too sparse to bother with", say, or fitting a scaler once on the whole file -- that decision was made using information about how each ticker behaves for its ENTIRE life, including years after some folds' test periods. A ticker's inclusion or exclusion in an early fold should be decidable using only information available through that fold's own cutoff, and a single upfront precompute pass has no fold boundaries to respect. The rolling math per row can be flawless while the file it's baked into is not reproducible by any point-in-time system, because a live system builds the cache incrementally and never gets to see which tickers turn out sparse before they've had the chance to be dense.`,
    answer: `Row-level correctness -- each value using only its own trailing window -- is necessary but not sufficient for point-in-time safety in a cached, precomputed file. The risk is in decisions made ACROSS the whole file during the one-time build, not within any single row's formula. The classic leak: any full-history filtering or fitting step upstream of the per-row rolling math -- dropping tickers with sparse full-history coverage, fitting a scaler once on the entire panel -- uses information from years after an early fold's cutoff to decide what that early fold even gets to see. The fix is either rebuilding the cache incrementally per fold, or auditing every step of the precompute pipeline for full-panel operations and replacing each with a fold-respecting equivalent, then re-running the mechanical truncation audit on the CACHE ITSELF, not just the per-row formula.`,
    python: `import pandas as pd

# leaky precompute: individually correct rolling math, wrapped in a
# full-panel filtering step that uses the ENTIRE 15-year history
def build_feature_cache_leaky(panel: pd.DataFrame) -> pd.DataFrame:
    # "drop tickers with too little history" -- decided using each ticker's
    # FULL LIFETIME coverage, years beyond any early fold's cutoff
    coverage = panel.groupby("ticker")["close"].count()
    keep = coverage[coverage > 500].index          # an early fold doesn't yet
    panel = panel[panel["ticker"].isin(keep)]       # know this ticker will thrive

    panel = panel.sort_values(["ticker", "date"])
    panel["mom"] = (panel.groupby("ticker")["close"]
                    .transform(lambda s: s.pct_change(252).shift(1)))  # row-level: fine
    return panel

# safe precompute: any filtering decision must itself be made per fold,
# using only data available as of that fold's own cutoff -- so the cache
# stores raw rolling features for EVERY ticker ever seen, and universe
# membership is applied downstream, per fold, not baked in
def build_feature_cache_safe(panel: pd.DataFrame) -> pd.DataFrame:
    panel = panel.sort_values(["ticker", "date"])
    panel["mom"] = (panel.groupby("ticker")["close"]
                    .transform(lambda s: s.pct_change(252).shift(1)))
    return panel   # no full-history filtering baked in anywhere

def universe_as_of(cache: pd.DataFrame, cutoff: pd.Timestamp) -> set:
    seen_so_far = cache[cache["date"] <= cutoff]
    coverage = seen_so_far.groupby("ticker")["mom"].count()
    return set(coverage[coverage > 200].index)   # decided using ONLY the past`,
    trap: `Treating the mechanical truncation audit from the earlier lookahead-detection card as sufficient because it was run once on the per-row feature function and passed. That audit proves the rolling math is trailing-only; it does not prove the cached file built around that math is fold-safe, because a one-time precompute-and-cache step is exactly the kind of full-panel operation that sits invisibly upstream or downstream of the function actually being tested.`,
    followUp: `The team decides the fix is simplest as "just rebuild the cache fresh for every fold, from only the data available as of that fold's cutoff." What does that do to the original performance motivation for caching, and is there a middle ground? (It mostly defeats the speed purpose, since each fold now re-reads and re-computes from scratch; a middle ground is caching the raw per-row rolling features -- which ARE safe, since each row's formula is trailing-only -- while forcing every full-panel decision, like universe filtering or scaler fitting, to run fresh per fold on top of the safe cache, isolating the expensive-but-safe part from the cheap-but-leaky part.)`,
  },
  {
    id: "qr-pit-20260822-differential-reporting-lag",
    module: "pit",
    title: "Differential reporting lag across market cap: one fixed lag is itself a look-ahead problem",
    difficulty: "hard",
    question: `Your point-in-time pipeline applies a fixed 90-day lag to fundamentals before they enter the universe, a common conservative buffer for the SEC's 10-K filing deadline. A large-cap tech company actually reports 30 days after quarter-end; a small-cap reports 89 days after quarter-end, right at its deadline. What's wrong with using the fixed 90-day lag for both, and what does that do to a fundamentals-based strategy's backtest?`,
    thinking: `A single fixed lag is calibrated to the slowest legal filer in the universe -- small and micro caps get up to 90 days under SEC rules, large accelerated filers must report within 60, and many large caps report well before their own deadline. Applying that lag uniformly does not create look-ahead for the fast reporters, look-ahead would need a lag too SHORT, not too long. It does the opposite: large-cap fundamentals that were genuinely public on day 30 don't enter your point-in-time dataset until day 90, so the model is needlessly starved of real, legitimately available information for 60 extra days. That biases the backtest toward whatever fundamentals were true two months later than they needed to be, understating how fast a fundamentals strategy could actually react and understating its achievable Sharpe. The fix is joining on each filing's actual report date, which point-in-time datasets like Compustat/WRDS carry directly, rather than an assumed calendar offset from quarter-end -- with only a small residual buffer left for vendor ingestion lag, not the whole spread between filer types.`,
    answer: `A fixed 90-day lag is calibrated to the slowest legal filer, so for a large cap that actually reports in 30 days it doesn't create look-ahead -- look-ahead would need too SHORT a lag. It does the opposite: it withholds real, already-public information for 60 extra days, understating how quickly a fundamentals strategy could have reacted and biasing backtest timing and Sharpe downward for exactly the names that report fastest. The fix is to join fundamentals on each filing's actual report date rather than quarter-end plus an assumed offset, keeping only a small residual buffer for vendor-ingestion lag.`,
    python: `import pandas as pd

# fundamentals: one row per company per quarter, with the field a
# point-in-time vendor actually provides: the real filing date
fundamentals = pd.DataFrame({
    "ticker": ["BIGTECH", "SMALLCAP"],
    "quarter_end": pd.to_datetime(["2026-06-30", "2026-06-30"]),
    "filed_date": pd.to_datetime(["2026-07-30", "2026-09-27"]),  # 30 vs 89 days
    "eps": [2.10, 0.15],
})

# WRONG: one fixed lag applied to everyone, calibrated to the slowest filer
fixed_lag = fundamentals.assign(
    available_date=fundamentals["quarter_end"] + pd.Timedelta(days=90)
)
# BIGTECH's eps is treated as unavailable until day 90, even though it
# was public on day 30 -- needless information starvation, not safety

# RIGHT: join on the actual filing date, plus a small ingestion buffer
ingestion_buffer = pd.Timedelta(days=1)   # vendor processing/latency only
pit_correct = fundamentals.assign(
    available_date=fundamentals["filed_date"] + ingestion_buffer
)

print(fixed_lag[["ticker", "available_date"]])
print(pit_correct[["ticker", "available_date"]])
# BIGTECH becomes available 59 days earlier under the correct join --
# real information the fixed-lag version was needlessly discarding`,
    trap: `Assuming a conservative, long fixed lag can only ever be "safe" because it can't leak the future. It genuinely can't leak, but it silently degrades backtest realism in the opposite direction, and a review that only ever checks for look-ahead (a lag too short) misses this failure mode of an undifferentiated lag that's too long entirely.`,
  },
  {
    id: "qr-pit-20260823-ttm-restatement-propagation",
    module: "pit",
    title: "A single restated quarter propagates through a trailing-twelve-month feature",
    difficulty: "hard",
    question: `You compute trailing-twelve-month (TTM) revenue as the sum of the last four reported quarters. Three quarters later, the company restates one of those four quarters' revenue. Should your point-in-time TTM series for all the historical dates that included the original quarter now be revised to reflect the restated value?`,
    thinking: `Separate two different questions that get conflated: "what is the best current estimate of TTM revenue as of today" versus "what did the model actually know on some historical date in the past." For point-in-time backtest correctness, only the second question matters, and the answer is no -- a historical TTM value computed on a date before the restatement happened must keep using the ORIGINAL, never-revised quarterly figure that was genuinely available at that time, even though it's since been proven wrong. Retroactively swapping in the restated number injects information into the past that did not exist yet, which is look-ahead bias exactly as much as revising a single quarter's raw figure would be -- a derived multi-quarter feature is not somehow exempt just because it's a sum rather than a single reported line. The correct architecture carries a vintage axis (when a figure was released or revised) fully separate from the period axis (which quarter it describes), and reconstructs each historical TTM value using only vintages that existed as of that date -- while a SEPARATE "current-vintage" TTM series, freely using every restatement, is legitimate for today's live valuation work, just not for anything measuring what a historical strategy could have known.`,
    answer: `No -- historical TTM values from before the restatement must keep the original quarterly figure that was actually available then, even though it was later proven wrong. Revising a past TTM sum to use a not-yet-existent restated number is look-ahead bias, just applied to a derived multi-quarter feature instead of a single reported line; a sum of point-in-time inputs is not exempt from point-in-time discipline. The fix is a vintage-axis architecture (when a number was released or revised, kept separate from which period it describes) that reconstructs each historical date's TTM using only vintages that existed as of that date, while a separate current-vintage TTM series can freely use every restatement for today's live analysis.`,
    python: `import pandas as pd

# vintage table: each row is one PRINT of a quarter's revenue, tagged
# with the date it became known -- the same quarter can appear twice
vintages = pd.DataFrame({
    "quarter_end": pd.to_datetime(["2025-03-31", "2025-06-30", "2025-06-30",
                                     "2025-09-30", "2025-12-31"]),
    "release_date": pd.to_datetime(["2025-04-29", "2025-07-30", "2026-03-01",  # Q2 original, then restated
                                      "2025-10-29", "2026-01-28"]),
    "revenue": [90.0, 100.0, 92.0, 105.0, 110.0],   # Q2'25 restated 100 -> 92, on 2026-03-01
})

def ttm_as_of(as_of: pd.Timestamp, quarters_needed: list) -> float:
    # for each quarter, take the LATEST vintage released on or before as_of --
    # never a vintage released after the as_of date being reconstructed
    total = 0.0
    for q in quarters_needed:
        known = vintages[(vintages["quarter_end"] == q) & (vintages["release_date"] <= as_of)]
        total += known.sort_values("release_date")["revenue"].iloc[-1]
    return total

fy2025_quarters = pd.to_datetime(["2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31"])

# reconstructing TTM as of a date BEFORE the Q2'25 restatement: must use 100.0
print(ttm_as_of(pd.Timestamp("2026-02-01"), fy2025_quarters))   # 405.0 -- original 100.0
# reconstructing TTM as of TODAY: correctly uses the restated 92.0
print(ttm_as_of(pd.Timestamp("2026-08-23"), fy2025_quarters))   # 397.0 -- restated 92.0`,
    trap: `Storing fundamentals as a single mutable "current value per quarter" table that gets overwritten in place whenever a restatement arrives. That destroys the original print entirely, so any historical TTM value recomputed later has no choice but to use the restated number -- the look-ahead isn't a logic bug at that point, it's baked into the data model itself, and no query-time fix can recover information the ETL step already discarded.`,
  },
  {
    id: "qr-pit-20260824-purged-walk-forward-label-leakage",
    module: "pit",
    title: "Purging a walk-forward split when the label horizon crosses the cutoff",
    difficulty: "hard",
    question: `You're training a model to predict 20-day forward returns, walk-forward style: fit on everything up to date T, test on everything after T. A row dated T minus 5 needs prices through T plus 15 to compute its label, which is after the fit cutoff -- but you included it in training anyway since its FEATURE date is safely before T. What went wrong, and how do you fix the split boundary?`,
    thinking: `The feature date being before the cutoff feels safe, but that's checking the wrong timestamp. The LABEL for that row was computed using prices through T+15 -- information that doesn't exist yet as of T -- so a chunk of your "training" set near the boundary secretly encodes what happens just after the cutoff you're claiming to test out-of-sample on. This is a purging problem, not a plain-cutoff problem, the core idea behind purged walk-forward / purged k-fold splits: every row has an EVENT SPAN, not just a point in time -- here, row_date through row_date plus 20 -- and the correct rule is to drop from training any row whose event span overlaps the test period at all, not just rows whose row_date is literally after the cutoff. Concretely with a 20-day label and test starting at T+1, you must purge roughly the last 20 days of training data before T. An additional embargo just after the boundary is standard practice too, guarding against features that themselves look backward across it.`,
    answer: `The bug is that the label's horizon extends past the row's own date, so rows near the cutoff have labels computed using information from after that cutoff -- a look-ahead hidden entirely inside label construction, invisible if you only check feature dates. The fix is purging: drop every training row whose full label window (row_date to row_date+20 here) overlaps the test period, not merely rows whose date comes after the cutoff -- concretely, drop roughly the last 20 days of training before the boundary. Many practitioners also add a short embargo just after the boundary, in case features themselves look backward across it too.`,
    python: `import pandas as pd

def purged_train_mask(dates: pd.DatetimeIndex, cutoff: pd.Timestamp, label_horizon_days: int) -> pd.Series:
    # a row is safe for training only if its ENTIRE label window
    # (row_date -> row_date + horizon) resolves before the test period starts
    label_end = dates + pd.Timedelta(days=label_horizon_days)
    return label_end < cutoff   # strictly before, not just row_date < cutoff

dates = pd.date_range("2026-01-01", periods=60, freq="D")
cutoff = pd.Timestamp("2026-02-15")   # test starts the day after this

naive_train = dates < cutoff                              # WRONG: checks only feature date
purged_train = purged_train_mask(dates, cutoff, 20)        # RIGHT: checks the label's span

# the rows dropped by purging but kept by the naive mask are exactly the
# ones whose 20-day-forward label secretly reaches into the test period
leaking_rows = dates[naive_train & ~purged_train]`,
    trap: `Purging only by feature date and treating a plain date cutoff as automatically safe, whenever any label has a forward-looking horizon longer than zero. The leak is invisible in a feature-only audit because the feature values themselves are perfectly legitimate as-of their date -- it's the label, computed later in the pipeline, that quietly reaches past the cutoff.`,
    followUp: `Your features also include a 10-day trailing rolling average. Does the training set need an embargo on the OTHER side of the cutoff too, and why would a rolling feature computed near the boundary matter for a model tested strictly after it?`,
  },
  {
    id: "qr-pit-20260825-partial-bar-lookahead",
    module: "pit",
    title: "Computing a feature off a bar that hasn't closed yet",
    difficulty: "hard",
    question: `Your research backtest computes a 5-minute momentum feature using each 5-minute bar's close, then trades at the START of the next bar. In production, the live system computes the "current 5-minute bar's close" using whatever the last print is AT THE MOMENT the trading decision fires -- which is partway through that bar, not after it closes. What's the mismatch, and why does the backtest look better than production as a result?`,
    thinking: `Notice that the backtest and the live system are silently answering two different questions with the same variable name. In the backtest, "this bar's close" means the price after the full five minutes of information has arrived -- genuinely final, genuinely knowable only once the bar is over. In production, if the decision fires two minutes into the bar, "current bar's close" is being read off a bar that is still accumulating trades -- it's really "the last print so far," a moving target that will keep changing for three more minutes, not the settled value the backtest trained and tested against. That's a subtle look-ahead in the opposite direction from the usual kind: the backtest isn't cheating by seeing a future timestamp, it's implicitly assuming a full bar's worth of information is available exactly when it isn't yet in real time, so backtested performance embeds an unrealistic latency advantage relative to what production can ever actually deliver. The fix is to make the backtest use the SAME rule as production: the feature at decision time T should only ever be built from a bar that fully closed strictly before T, with an explicit propagation lag for when that closed bar's data actually becomes available to the strategy.`,
    answer: `The backtest computes each bar's close after that bar has fully finished, but the live system reads "current bar's close" mid-bar, off an incomplete, still-changing print -- so live decisions are made with strictly less information than the backtest assumed was available at that same relative moment. That's a look-ahead baked into the backtest's timing model, not its data: it implicitly assumes full-bar information arrives instantly at bar-close, which production can never match. Fix by defining the feature at decision time T as using only the most recently fully closed bar strictly before T, with an explicit data-availability lag matching how quickly a closed bar's data actually reaches the live strategy.`,
    python: `import pandas as pd

bars = pd.DataFrame({
    "bar_start": pd.date_range("2026-08-25 09:30", periods=6, freq="5min"),
    "close": [100.0, 100.4, 100.9, 100.6, 101.1, 101.3],
})
bars["bar_end"] = bars["bar_start"] + pd.Timedelta(minutes=5)

def feature_at(decision_time: pd.Timestamp) -> float:
    # RIGHT: only bars that fully closed strictly before decision_time
    # are eligible -- matches what production can actually see
    closed = bars[bars["bar_end"] <= decision_time]
    if closed.empty:
        return float("nan")
    return closed["close"].iloc[-1]

# WRONG (what a naive backtest does implicitly): decision fires 2 minutes
# into a bar, but the backtest just grabs that bar's FINAL close anyway --
# information that in production wouldn't exist for 3 more minutes
decision_time = pd.Timestamp("2026-08-25 09:47")   # 2 min into the 09:45 bar
wrong_feature = bars.loc[bars["bar_start"] <= decision_time, "close"].iloc[-1]
right_feature = feature_at(decision_time)

print("backtest-style (leaks the still-forming bar):", wrong_feature)
print("production-honest (last fully closed bar):   ", right_feature)`,
    trap: `Believing this can't be lookahead because you never touched a future timestamp -- the bar's own label is still in the past relative to the decision time. The leak isn't in the timestamp, it's in the VALUE: the "close" field for the current, still-forming bar keeps changing until the bar actually ends, so reading it mid-bar means reading information that, at that clock moment, doesn't exist yet.`,
    followUp: `Your data vendor also has its own propagation lag -- a bar that closes at 9:45:00 doesn't actually land in your database until 9:45:03. How do you fold that into feature_at, and what happens to a strategy's backtested Sharpe once you do?`,
  },
  {
    id: "qr-pit-20260826-split-announced-not-effective",
    module: "pit",
    title: "A split is announced but not yet effective: when do prices actually need adjusting?",
    difficulty: "hard",
    question: `A company announces a 2-for-1 stock split on March 1st, with the split becoming effective (shares actually double, price actually halves) on March 15th. Your PIT pipeline is building a feature as of March 10th. Does the March 10th row need any split adjustment yet, and what breaks if you get the timing wrong in either direction?`,
    thinking: `Separate two different things: the split ADJUSTMENT FACTOR that makes a historical series continuous, versus what an as-of-March-10th observer actually knew. As of March 10th the split hasn't happened yet -- the stock is still trading at its pre-split price and share count, so the raw, unadjusted price on March 10th IS the correct point-in-time value; there's nothing to adjust yet because the economic event hasn't occurred. The subtlety runs the other direction: once March 15th arrives and you back-adjust all prior history for return continuity, that backward adjustment must not leak into what a March 10th snapshot would have shown a real observer -- your point-in-time store needs to reproduce the as-originally-reported price for that date even after you've adjusted everything for the continuous-series view. Getting this backwards either way breaks something: adjusting early fabricates a price cut that hasn't happened; never reconstructing the as-reported view corrupts any backtest claiming to simulate a live strategy.`,
    answer: `As of March 10th, nothing needs adjusting yet -- the split hasn't occurred, so the raw pre-split price IS the correct point-in-time value a live observer would have seen. The adjustment factor only needs to be applied retroactively to history once the split becomes effective on March 15th, to keep the return series continuous. The subtlety: your point-in-time database needs to reproduce the as-originally-reported price for a March 10th snapshot even after March 15th has passed and everything has been back-adjusted for the continuous-series view -- conflating "the adjustment that makes a chart look continuous today" with "what was actually knowable on a past date" corrupts a live-simulation backtest in either direction.`,
    python: `import pandas as pd

raw = pd.DataFrame({
    "date": pd.date_range("2024-03-08", periods=10),
    "price": [100.0] * 7 + [50.0] * 3,   # halves starting the effective date
})
raw["is_post_split"] = raw["date"] >= pd.Timestamp("2024-03-15")

# adjustment factor is 0.5 for every date BEFORE the effective date, so the
# backward-adjusted series is continuous across the split
raw["adj_factor"] = raw["is_post_split"].map({False: 0.5, True: 1.0})
raw["price_adjusted_for_charting"] = raw["price"] * raw["adj_factor"]

# but a live-as-of-March-10 snapshot must show the UNADJUSTED price --
# that's what a strategy running that day actually observed
as_of_mar10 = raw.loc[raw["date"] == "2024-03-10", "price"].iloc[0]
print("adjusted-for-charting view:", raw["price_adjusted_for_charting"].tolist())
print("what was truly known live on 2024-03-10:", as_of_mar10)  # 100.0, not 50.0`,
    trap: `Applying the split adjustment factor to the announcement date instead of the effective date, which fabricates a price change on a day the price didn't actually move -- or the opposite error, storing only the backward-adjusted series and losing the ability to reconstruct what was truly knowable point-in-time, which silently corrupts any backtest claiming to simulate a live strategy rather than produce a clean chart.`,
    followUp: `Your data vendor's "adjusted close" field is already back-adjusted for all known splits as of today, with no way to recover the as-originally-reported value. What does that limit you from doing correctly, and how would you work around it?`,
  },
  {
    id: "qr-pit-20260827-edgar-acceptance-timestamp",
    module: "pit",
    title: "SEC EDGAR's acceptance timestamp vs the filing's cover-page date",
    difficulty: "hard",
    question: `You're building a point-in-time feature off 10-Q filings and your vendor gives you a "filing_date" column. A company's 10-Q for the quarter ended June 30 has a filing_date of August 5 in your data. Is August 5 actually when that data first became available to someone trading live, and what specifically would you check?`,
    thinking: `Separate the several distinct timestamps that can all reasonably be called "the filing date" and realize your vendor's field might be any of them. The 10-Q's cover page carries the period-end date (June 30), which tells you nothing about disclosure timing. Companies sometimes also state an intended filing date in their own metadata that can differ from when the filing actually posted. What actually matters for point-in-time correctness is the moment the document became publicly retrievable -- and SEC EDGAR distinguishes this precisely: every filing has an acceptance datetime, timestamped to the second, recorded in EDGAR's own header when the filing was accepted into the public system, versus a plain filing date that's just a calendar day with no intraday resolution. A filing accepted at 4:45pm ET is functionally same-day-close information for anyone trading that day, but one accepted at 6:15am the next calendar day should NOT be treated as available on the prior close even if a vendor field rounds it to a nearby date. If your vendor's "filing_date" is a rounded calendar day with no intraday timestamp, you can't tell which side of a trading-day boundary an evening filing actually falls on -- exactly the kind of one-day-early leak a PIT audit needs to catch.`,
    answer: `A vendor's single "filing_date" column often collapses several distinct timestamps -- the filing's period-end cover date, a company-stated intended date, and EDGAR's own second-resolution acceptance datetime -- and only the acceptance datetime tells you when the document actually became publicly retrievable. Pull EDGAR's acceptance timestamp directly rather than trusting a rounded calendar-day field; a filing accepted at 6:15am the next day must not be marked available on the prior close, which a date-only field can't distinguish from a 4:45pm same-day filing.`,
    trap: `Trusting a vendor's "filing_date" field as sufficiently precise just because it's a real date that roughly matches when the filing was made. Rounding an evening or after-hours acceptance timestamp to its calendar date silently manufactures a same-day information advantage the market didn't actually have, and this class of leak is invisible unless you specifically go pull EDGAR's own second-level acceptance timestamp to check.`,
    followUp: `Two 10-Qs for different companies are both accepted by EDGAR at 4:02pm ET, two minutes after the 4:00pm market close. Is that data available to a strategy trading the SAME day's close, the NEXT day's open, or somewhere in between -- and what does your PIT join need to encode to get this right systematically across thousands of filings rather than case by case?`,
  },
  {
    id: "qr-pit-20260828-10ka-amendment-restatement",
    module: "pit",
    title: "A silent 10-K/A amendment restating prior fundamentals eighteen months later",
    difficulty: "hard",
    question: `A company files a 10-K, then eighteen months later quietly files a 10-K/A (an amendment) restating two lines of the prior-year balance sheet -- no press release, and most vendor feeds don't flag it. Your point-in-time fundamentals pipeline keys off (ticker, fiscal_period, filing_date) and keeps the latest filing per period. What breaks, and how do you catch it?`,
    thinking: `"Keep the latest filing per period" is actually the right rule in principle -- once a restated figure exists, that IS the authoritative number, and you should eventually use it. The danger is entirely about WHEN it becomes available: if a vendor feed overwrites the field in place instead of preserving the 10-K/A's own filing_date as a new dated row, your as-of join reads the restated number as if it were known back at the original 10-K's filing date, eighteen months earlier than reality -- a silent lookahead that's invisible unless you specifically go looking for it, because nothing about the pipeline errors out. The fix is structural: store every filing as its own row with its own filing_date rather than overwriting a field, gate strictly on filing_date in the as-of join, and periodically diff two vendor snapshots pulled months apart for the same (ticker, period) to catch amendments the feed itself doesn't flag.`,
    answer: `The danger isn't using the restated number -- you should, once it genuinely exists -- it's a vendor feed that overwrites the field in place without preserving the 10-K/A's own filing_date, so your as-of join thinks the corrected figure was known eighteen months earlier than it actually was: a silent restatement leak. Store every filing as its own dated row rather than overwriting, gate strictly on filing_date in the join, and periodically diff two vendor snapshots pulled months apart for the same (ticker, fiscal_period) to catch amendments the feed doesn't explicitly flag.`,
    trap: `Trusting that "no amendment flag in the feed" means no amendment happened. Many vendors only flag a subset of restatement types -- for instance a material restatement requiring an 8-K Item 4.02 disclosure -- while a routine 10-K/A cleanup of two balance-sheet lines updates the underlying field with no flag at all.`,
    followUp: `Your backtest's Sharpe improves noticeably when you switch a feature built off this balance-sheet line from "value known at original filing date" to "latest known value, however dated." What does that improvement most likely tell you, and would you trust it?`,
  },
  {
    id: "qr-pit-20260829-short-interest-lag",
    module: "pit",
    title: "Short interest data's settlement-date vs publish-date reporting lag",
    difficulty: "core",
    question: `FINRA short interest data is reported for settlement dates roughly twice a month, but the actual numbers aren't published until about a week and a half after each settlement date. Your pipeline joins short interest to price data by settlement date. What's wrong with that, and how do you fix it for a backtest?`,
    thinking: `The settlement date describes WHEN the position existed, not when anyone outside FINRA could have known about it -- so joining strictly on settlement date silently assumes you had same-day knowledge of a number that in reality trickles out roughly a week and a half later. This is the same availability-date-vs-effective-date pattern that shows up with fundamentals and macro data: the fix is never to change WHICH number you use (the settlement-date figure is still the right one, eventually), it's to gate WHEN it becomes usable, by joining on the actual publish date via merge_asof rather than the settlement date the figure describes.`,
    answer: `Settlement date tells you what the position was, not when the outside world learned about it -- the actual publish date lags roughly a week and a half behind. A strict join on settlement date silently backdates that knowledge into the pipeline about 10 days earlier than reality. Fix it by joining on publish date with merge_asof(direction="backward"), keeping the settlement-date value attached to the row but gating availability on when it was actually released.`,
    python: `import pandas as pd

short_interest = pd.DataFrame({
    "ticker": ["GME", "GME"],
    "settlement_date": pd.to_datetime(["2026-08-14", "2026-08-31"]),
    "publish_date": pd.to_datetime(["2026-08-25", "2026-09-11"]),  # ~10-11 days later
    "short_interest_shares": [45_000_000, 41_000_000],
})
prices = pd.DataFrame({
    "ticker": ["GME"] * 3,
    "date": pd.to_datetime(["2026-08-20", "2026-08-27", "2026-09-05"]),
    "close": [22.10, 21.80, 23.05],
})

# gate on PUBLISH date, not settlement date -- that's the date the number
# actually became knowable to anyone outside FINRA
joined = pd.merge_asof(
    prices.sort_values("date"),
    short_interest.sort_values("publish_date").rename(columns={"publish_date": "date"}),
    on="date",
    by="ticker",
    direction="backward",
)
print(joined[["date", "close", "short_interest_shares"]])
# 2026-08-20's row shows NaN -- correctly, since NO short interest figure
# had been published yet as of that date`,
    trap: `Renaming settlement_date to date and joining on that directly. It reads as correct because the resulting frame has a plausible-looking short interest number attached to every price row, but every value is available roughly 10 days earlier in the backtest than it was in reality -- a lookahead that's invisible unless you specifically check publish_date against your join key.`,
    followUp: `A signal built off short-interest-to-float ratio backtests with a strong Sharpe using the settlement-date join. Does switching to the publish-date join change the ECONOMIC content of the signal, or only its timing -- and would you expect the Sharpe to survive the fix?`,
  },
  {
    id: "qr-pit-20260830-bar-labeling-convention",
    module: "pit",
    title: "Bar timestamp convention: does a 9:31 bar start or end at 9:31?",
    difficulty: "hard",
    question: `You're building a minute-bar momentum feature and your vendor's 1-minute OHLCV file has a row timestamped 09:31:00. Before writing a single line of feature code, what do you need to establish about that timestamp, and what breaks if you assume wrong?`,
    thinking: `A minute bar aggregates trades over an interval, so its single timestamp is necessarily a LABEL for that interval, and vendors are inconsistent about which end they use -- some stamp a bar with the time it OPENED (so 09:31:00 covers trades from 09:31:00 to 09:31:59, and is available only once that minute has fully elapsed), others stamp it with the time it CLOSED (so 09:31:00 covers 09:30:00 to 09:30:59, and was actually available a full minute earlier than the label suggests). Get this backwards and you get a PIT violation with a very specific shape: if you assume open-labeled but the vendor uses close-labeled, every feature "as of" a bar's timestamp is actually using data one full bar late relative to what you assumed -- which sounds conservative, so it rarely trips a lookahead audit, and instead just quietly costs you freshness. Get it backwards the OTHER way (assuming close-labeled when it's actually open-labeled) and you have real lookahead: you believe a bar's information was available at its timestamp when actually it wasn't available until 59 seconds later, exactly enough to leak the bar's own close price into a same-timestamp decision. The only way to know for certain is to check vendor documentation and verify empirically against a known scheduled event.`,
    answer: `The single timestamp on an aggregated bar is a label for an interval, and vendors differ on whether it marks the interval's start or end -- get it backwards in the lookahead direction (assuming a close-labeled bar is open-labeled) and you leak up to 59 seconds of that bar's own future into decisions timestamped at its start; get it backwards the other way and you're simply a bar late without realizing it, which won't trip an audit but costs real freshness. Confirm the convention from vendor documentation and verify it empirically against a known scheduled event before writing any feature code against the timestamp.`,
    python: `import pandas as pd

# a 1-minute bar file -- is 08:30:00 the bar's START or its END?
bars = pd.DataFrame({
    "ts": pd.to_datetime(["2026-08-14 08:29:00", "2026-08-14 08:30:00", "2026-08-14 08:31:00"]),
    "close": [190.10, 190.35, 191.80],
})

# empirical check: an 8:30 AM scheduled economic release should show up
# in whichever bar's price move first reflects it.
#
# if OPEN-labeled: the 08:30:00 bar covers 08:30:00-08:30:59 and shows
# the reaction; a feature "as of 08:30:00" is NOT yet safe to use until
# the NEXT bar (08:31:00) arrives.
#
# if CLOSE-labeled: the 08:30:00 bar covers 08:29:00-08:29:59, so it
# PRE-DATES the release; a feature "as of 08:30:00" using this bar is
# safely pre-release, and the release only shows up in the 08:31:00 bar.

# whichever convention is confirmed, encode it explicitly rather than
# relying on downstream code to remember:
BAR_LABEL_IS_OPEN = True   # set from vendor docs + empirical check

def bar_available_at(ts: pd.Timestamp) -> pd.Timestamp:
    # the timestamp at which this bar's data is actually knowable
    return ts + pd.Timedelta(minutes=1) if BAR_LABEL_IS_OPEN else ts

bars["available_at"] = bars["ts"].apply(bar_available_at)
print(bars)`,
    trap: `Assuming the convention is the same across every data source you use. It's common to have daily EOD data that's close-labeled and intraday data from a different vendor that's open-labeled, feeding the same research pipeline -- a PIT join treating both the same way is safe for one and leaky for the other, silently.`,
    followUp: `You confirm bars are open-labeled, so a 09:31:00 bar isn't fully known until 09:32:00. Does that mean your feature should be timestamped as available at 09:32:00, or is there an even more conservative choice given vendor delivery latency on top of the bar's own close? (09:32:00 is the bar's true close, but real feeds also have delivery latency after that -- the vendor's own SLA or observed delivery lag should be added on top, the same availability-vs-effective-date discipline as fundamentals, just at a much shorter timescale.)`,
  },
  {
    id: "qr-pit-20260831-stale-sector-classification",
    module: "pit",
    title: "Using a stock's current sector instead of its sector at the time, in a backtest",
    difficulty: "core",
    question: `Your feature engineering demeans each stock's factor score by its GICS sector average before ranking. You join sector from a static reference table keyed only by ticker -- today's sector, not the sector as of each historical date. A company reclassified from Industrials to Information Technology last year is now demeaned against Tech in 2019 too. Is this a lookahead bug, and does it matter?`,
    thinking: `Yes, and it's easy to miss because sector feels like static reference data rather than a "signal." Sector membership changes over time through GICS reclassifications, so demeaning a 2019 row against today's sector uses information that wasn't true back then and puts the stock in the wrong peer group for that whole earlier period. The size of the damage depends on how different the two sector averages were during the affected years -- it could be a rounding error or a real, direction-changing bias in the neutralized feature. The fix is the same discipline used everywhere else in point-in-time work: a sector-history table keyed by (ticker, effective_date), joined with merge_asof or an interval join, not a plain ticker-keyed lookup. Sector isn't special just because it changes rarely.`,
    answer: `Yes, it's a lookahead bug even though it feels like static reference data rather than a "signal." Sector membership changes over time (GICS reclassifications), so demeaning historical dates against today's sector uses information that wasn't true back then and puts the stock in the wrong peer group for those years. Fix by joining a point-in-time sector-history table on (ticker, effective_date) with merge_asof, not a static ticker-to-sector lookup -- sector needs the same as-of discipline as fundamentals or index membership.`,
    python: `import pandas as pd

# point-in-time sector history: one row per (ticker, effective_date)
sector_history = pd.DataFrame({
    "ticker": ["ACME", "ACME"],
    "effective_date": pd.to_datetime(["2010-01-01", "2023-06-15"]),
    "sector": ["Industrials", "Information Technology"],
}).sort_values("effective_date")

features = pd.DataFrame({
    "ticker": ["ACME", "ACME"],
    "date": pd.to_datetime(["2019-03-01", "2024-01-01"]),
    "score": [0.5, 0.5],
}).sort_values("date")

# as-of join: for each feature date, take the sector EFFECTIVE on or
# before that date -- not whatever sector is true today
correct = pd.merge_asof(
    features, sector_history, left_on="date", right_on="effective_date", by="ticker"
)
print(correct[["date", "sector"]])
# 2019 row -> Industrials (correct for the period); 2024 row -> Info Tech

# the bug: a static ticker -> sector lookup silently applies TODAY's
# sector to every historical date
static_lookup = sector_history.groupby("ticker").last()
wrong = features.merge(static_lookup["sector"], on="ticker")
print(wrong[["date", "sector"]])
# both rows -> Information Technology, including the 2019 row`,
    trap: `Assuming sector is "basically static" and therefore safe to join with a plain merge on ticker. Reclassifications are rarer than earnings restatements but not rare enough to ignore, and the bug is invisible in code review since the join itself looks completely normal.`,
  },
  {
    id: "qr-pit-20260901-model-versioning-pit",
    module: "pit",
    title: "Point-in-time model versioning: making sure a periodically retrained model only ever used data available at that time",
    difficulty: "hard",
    question: `Your team retrains a signal-generating ML model every month on a trailing window of data. When you backtest the resulting strategy, do you need to worry about lookahead beyond just lagging the input features correctly?`,
    thinking: `Lagging the input features handles one leak, but there's a second, easier-to-miss one: which MODEL was actually in use on any given day. If the backtest re-trains the model once at the start using the full historical dataset and then applies that single model retroactively across the whole backtest period, every early prediction is being made by a model that, in reality, had not been trained yet -- it has implicitly seen years of future data through its own parameters, even if every individual feature going into a prediction was properly lagged. The correct point-in-time discipline is to reconstruct the exact sequence of models that would have existed historically: train model_1 on data through month 1, use ONLY that model to generate predictions for month 2, then retrain to get model_2 using data through month 2, use it for month 3, and so on -- a walk-forward retraining loop, not a single fit-once-apply-everywhere backtest. This matters more the more the underlying relationship between features and returns drifts over time, since a model trained on the full future-inclusive sample can look artificially stable and effective purely because it "knew" about regime shifts before they happened.`,
    answer: `Yes -- feature lagging alone isn't enough. If the model itself is fit once on the full historical sample and then applied retroactively across the whole backtest, every early prediction comes from a model that implicitly saw years of future data through its trained parameters, even with perfectly lagged features. The backtest needs to walk forward: train on data through month t, predict with that frozen model for month t+1 only, then retrain before month t+2, replaying the exact sequence of models that would have actually existed historically.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
months = pd.date_range("2018-01-31", periods=48, freq="ME")
panel = pd.DataFrame({
    "date": months,
    "feature": rng.normal(size=len(months)),
})
panel["fwd_ret"] = 0.02 * panel["feature"] + rng.normal(0, 0.05, len(months))

def fit_model(train: pd.DataFrame) -> float:
    # placeholder "model": OLS slope of fwd_ret on feature over the trailing window
    x, y = train["feature"].to_numpy(), train["fwd_ret"].to_numpy()
    return float(np.dot(x, y) / np.dot(x, x))

MIN_TRAIN_MONTHS = 12
preds = []
for i in range(MIN_TRAIN_MONTHS, len(panel)):
    train_window = panel.iloc[max(0, i - 24):i]          # trailing window, data through month i-1
    model_slope = fit_model(train_window)                 # frozen model, trained on the past only
    next_row = panel.iloc[i]
    pred = model_slope * next_row["feature"]
    preds.append({"date": next_row["date"], "pred": pred, "actual": next_row["fwd_ret"]})

walk_forward = pd.DataFrame(preds)
print(walk_forward.head())

# WRONG comparison for intuition only -- fitting once on everything and
# applying it retroactively leaks every future month into every early prediction
leaky_slope = fit_model(panel)
print("single leaky model slope vs walk-forward slopes vary:", leaky_slope)`,
    trap: `Caching one "current" model object and reusing it across the entire backtest for speed, rather than storing a timestamped model per retraining date. It quietly turns a walk-forward validation into a single train/test split dressed up as a rolling backtest, and the Sharpe ratio it reports is not achievable in live trading.`,
    followUp: `Your walk-forward retraining loop takes hours to run because it refits a heavy model every single month. Is there a shortcut that doesn't reintroduce the leak? (Retrain less frequently than you predict -- e.g. refit quarterly but still only ever apply each frozen model to genuinely future months relative to its training cutoff -- rather than retraining on every prediction date; the point-in-time discipline is about the model's training cutoff staying in the past, not about the retraining cadence matching the prediction cadence.)`,
  },
  {
    id: "qr-pit-20260902-groupby-apply-sort-order",
    module: "pit",
    title: "groupby().apply() reordering rows: a silent PIT-corruption bug",
    difficulty: "hard",
    question: `Your feature pipeline does df.groupby('ticker').apply(compute_rolling_feature) and the output looks fine per-ticker, but when you re-merge it back onto the master panel by position, some rows end up with the wrong date's feature value. What happened?`,
    thinking: `groupby().apply() concatenates each group's result back together in the order pandas visits the groups -- by default that's sorted group-key order, not the row order the data arrived in. If a downstream step reattaches the result to the original frame positionally (df['feat'] = result.values), assuming row i of the result still corresponds to row i of df, it silently pairs one ticker's computed feature with a completely different ticker's row whenever the sort reordered things. This isn't a crash and isn't even a shape mismatch, so it can survive code review and unit tests that only check the output's shape or dtype. The fix is to never trust positional alignment across a groupby-apply boundary: keep (or restore) an explicit key -- ticker and date -- on the output, and merge back on that key rather than assigning by position.`,
    answer: `groupby-apply concatenates group results in group-key order, which can differ from the DataFrame's original row order, so assigning the result's .values back onto the original frame by position silently pairs the wrong ticker's feature with the wrong row. Always merge the result back on an explicit key (ticker, date) rather than relying on positional alignment surviving the groupby boundary.`,
    python: `import pandas as pd

df = pd.DataFrame({
    "ticker": ["B", "B", "A", "A"],
    "date": pd.to_datetime(["2026-09-01", "2026-09-02", "2026-09-01", "2026-09-02"]),
    "price": [50.0, 51.0, 100.0, 101.0],
})

def rolling_feature(g: pd.DataFrame) -> pd.DataFrame:
    g = g.copy()
    g["mom_feat"] = g["price"].pct_change()
    return g[["date", "mom_feat"]]

# groupby().apply() concatenates each group's result in GROUP-KEY order (A
# before B), not the original row order (B, B, A, A) -- reattaching by raw
# position instead of by key silently swaps which ticker gets which value
feat = df.groupby("ticker", group_keys=True).apply(rolling_feature)
print(feat)   # index is (ticker, original row position) -- A comes first

feat = feat.reset_index(level=0).reset_index(drop=True)   # ticker + date + mom_feat as plain columns

# WRONG: df["mom_feat"] = feat["mom_feat"].values  <- assumes row i of feat
# matches row i of df; here it silently gives B's row A's momentum value
# RIGHT: merge back on the explicit key columns, never on position
df = df.merge(feat, on=["ticker", "date"], how="left")
print(df)`,
    trap: `Assigning .values from a groupby-apply result straight onto the original frame's column. It "works" (no error, no shape mismatch) while silently misaligning feature values across tickers -- exactly the kind of PIT bug that doesn't show up until live or paper trading diverges from backtest.`,
    followUp: `If the bug doesn't crash and doesn't even show up as a shape mismatch, how would you actually catch it in a test? (Construct a case where group-key order and original row order are guaranteed to differ, then assert that merging back on the key produces the exact same result as the naive positional assignment. If they match, positional alignment happened to be safe by coincidence; if they diverge, the test catches exactly this bug before it ever reaches a backtest.)`,
  },
  {
    id: "qr-pit-20260903-identifier-remapping",
    module: "pit",
    title: "Point-in-time identifier mapping: tickers and CIKs that change over time",
    difficulty: "core",
    question: `You're joining a fundamentals table keyed by CIK (the SEC's permanent filer ID) to a price table keyed by ticker, over a 15-year history. A single company can have multiple tickers over that window -- a ticker change, a delisting and relisting, or a ticker getting recycled years later to a completely different company. A naive join on ticker alone produces some clearly wrong matches. What's going on, and what's the right way to key this join?`,
    thinking: `Ticker is not a stable, unique identifier over a long window -- it's a mutable, recyclable label, so joining fundamentals to prices on ticker alone implicitly assumes today's ticker-to-company mapping held for the entire history. That silently splices two unrelated companies together whenever a ticker gets recycled, and silently drops or misattributes history whenever a company changed its own ticker. The fix is keying the join on a stable, time-invariant identifier -- CIK, or a vendor's permanent ID -- and maintaining a separate, dated ticker-to-permanent-ID mapping table with effective date ranges, so each price row's ticker resolves to the correct permanent ID as of that specific date before joining to fundamentals, rather than assuming one fixed ticker mapping applies across the whole history. This is the identifier-side version of point-in-time discipline: just as a feature needs the data that was actually available on a given date, a join key needs to reflect the mapping that was actually true on that date, not the mapping that happens to be true today.`,
    answer: `Ticker is a mutable, recyclable label, not a stable identifier -- joining on it over a long history implicitly assumes today's ticker-to-company mapping held throughout, which silently merges two unrelated companies when a ticker is recycled and misattributes history when a company changes its own ticker. Key the join on a permanent identifier like CIK instead, using a dated ticker-to-CIK mapping table with effective date ranges, so each price row's ticker resolves to the company that actually held it on that date, not as of today.`,
    python: `import pandas as pd

# dated mapping: which CIK a ticker actually pointed to, over which window --
# ticker "ABC" is recycled here: two different CIKs, non-overlapping date ranges
ticker_map = pd.DataFrame({
    "ticker": ["ABC", "ABC"],
    "cik": ["0000111", "0000222"],
    "start": pd.to_datetime(["2010-01-01", "2019-06-01"]),
    "end": pd.to_datetime(["2019-05-31", "2030-01-01"]),
})

prices = pd.DataFrame({
    "ticker": ["ABC", "ABC"],
    "date": pd.to_datetime(["2015-03-10", "2021-07-20"]),
    "close": [50.0, 12.0],
})

# resolve each price row's ticker to the CIK actually valid on its own date --
# a plain merge on ticker alone would collapse both rows onto whichever CIK
# happens to be listed, silently splicing two unrelated companies' histories
resolved = prices.merge(ticker_map, on="ticker", how="left")
resolved = resolved[(resolved["date"] >= resolved["start"]) & (resolved["date"] <= resolved["end"])]

print(resolved[["ticker", "date", "close", "cik"]])
# 2015 row resolves to CIK 0000111, 2021 row resolves to CIK 0000222 --
# now safe to join onward to fundamentals keyed by cik`,
    trap: `Assuming a ticker-to-company mapping pulled from a current reference table (like today's exchange listing file) is safe to apply retroactively across the whole history. It's correct only for the present day, and using it to join historical prices to fundamentals silently corrupts every row from a period where the mapping was different.`,
    followUp: `What breaks if the mapping table is kept but the date-range filter is dropped, just taking the most recent CIK for each ticker? (Every historical price row for a recycled ticker gets attributed to whichever company currently owns that ticker, silently merging two unrelated companies' full histories together -- exactly the bug this fix exists to prevent, reintroduced one step later.)`,
  },
  {
    id: "qr-pit-20260904-lookahead-full-sample-zscore",
    module: "pit",
    title: "Look-ahead bias from z-scoring with the full-sample mean and std",
    difficulty: "warmup",
    question: `You're backtesting a strategy that trades a z-scored version of a feature. To compute the z-score, you use (feature - feature.mean()) / feature.std() where mean() and std() are taken over the entire historical sample, once, at the start of the backtest. What's wrong with that, and what should you do instead?`,
    thinking: `The mean and std computed over the whole sample necessarily include data from every date, including dates in the future relative to whichever day you're generating a signal for. On day 100 of a 1000-day backtest, that full-sample std already "knows" about a volatility spike that happens on day 800 -- information no live trader could have had. This isn't a subtle effect either: it can materially shift the scale of every z-score in the backtest, making the strategy's historical performance look different, often better, than what it could have achieved with only information available at each point in time. The fix is an expanding or fixed rolling window that only uses data up to and including that day, recomputed fresh at every date rather than fit once.`,
    answer: `Using the full-sample mean/std leaks future information into every day's z-score -- day 100's score is computed with statistics that include day 800's data, which a live trader couldn't have known. Use an expanding window (or a fixed rolling lookback) that only incorporates data up to and including the current day, recomputed at each point in time.`,
    python: `import pandas as pd
import numpy as np

rng = np.random.default_rng(0)
feature = pd.Series(rng.normal(0, 1, 1000))
feature.iloc[800:] *= 5   # a regime shift late in the sample

# WRONG: full-sample stats used at every date -- day 100's score is
# computed using information from day 800, which hadn't happened yet
z_leaky = (feature - feature.mean()) / feature.std()

# RIGHT: expanding window only ever uses data up to and including "today"
expanding_mean = feature.expanding(min_periods=20).mean()
expanding_std = feature.expanding(min_periods=20).std()
z_pit = (feature - expanding_mean) / expanding_std

print(z_leaky.iloc[100], z_pit.iloc[100])   # meaningfully different values`,
    trap: `Assuming this only matters for return-predicting features and not for risk or classification features -- any statistic computed once over the full sample and then applied backward in time leaks information, regardless of what the feature is used for downstream.`,
  },
  {
    id: "qr-pit-20260905-13f-disclosure-lag",
    module: "pit",
    title: "13F filing lag: institutional holdings disclosed 45 days after quarter end",
    difficulty: "hard",
    question: `You want a feature tracking hedge fund crowding -- how many 13F-reporting institutions hold a stock, and how concentrated their positions are, as of each quarter end. The SEC's 13F filings report holdings as of quarter-end, but institutions have up to 45 calendar days after quarter end to actually file. How do you build this feature without lookahead?`,
    thinking: `The as-of date on a 13F (e.g. December 31) is not when the data becomes public -- filings trickle in over the following 45 days, and different institutions file on different days within that window, so there's no single "release date" for the quarter the way there is for a single macro print. If you naively join "Q4 holdings" onto every trading day starting January 1, you're using data that, in real time, mostly didn't exist yet -- most large filers file close to the deadline in mid-February, so a January feature value already reflects institutions that hadn't disclosed anything yet. The correct construction tracks each individual filing's own actual filing timestamp (SEC EDGAR's acceptance datetime, not the reporting period) and builds the crowding metric incrementally: on any given day, only include filings whose acceptance timestamp is on or before that day, so the "number of institutions holding" feature is monotonically non-decreasing through the disclosure window as filings actually arrive, rather than jumping instantly and fully to its final value on day one of the new quarter.`,
    answer: `Use each 13F filing's actual SEC EDGAR acceptance timestamp, not the quarter-end reporting date, to control when a given institution's holding enters the feature. Build the crowding metric incrementally as filings trickle in over the 45-day window -- on any given day, include only filings accepted on or before that day -- rather than joining the full quarter's holdings onto every day of the following quarter, which would use data before most institutions had actually disclosed it.`,
    python: `import pandas as pd

filings = pd.DataFrame({
    "ticker": ["AAPL", "AAPL", "AAPL", "MSFT"],
    "institution": ["FundA", "FundB", "FundC", "FundD"],
    "quarter_end": pd.to_datetime(["2026-03-31"] * 4),
    "accepted_at": pd.to_datetime(
        ["2026-04-10", "2026-05-01", "2026-05-14", "2026-04-20"]  # trickles in over 45 days
    ),
    "shares_held": [1_000_000, 500_000, 250_000, 300_000],
})

def crowding_as_of(as_of_date: pd.Timestamp) -> pd.Series:
    # only filings ACCEPTED on or before as_of_date are visible on that date --
    # the quarter_end label plays no role in what's actually knowable
    known = filings[filings["accepted_at"] <= as_of_date]
    return known.groupby("ticker")["institution"].nunique()

print(crowding_as_of(pd.Timestamp("2026-04-15")))   # AAPL: 1 (only FundA filed so far)
print(crowding_as_of(pd.Timestamp("2026-05-10")))   # AAPL: 2 (FundA, FundB)
print(crowding_as_of(pd.Timestamp("2026-06-01")))   # AAPL: 3 (all three eventually filed)`,
    trap: `Joining "Q1 2026 13F holdings" onto every trading day in Q2 2026 as if the full quarter's data were available starting April 1 -- on April 1 essentially none of the 45-day filing window has elapsed, so the feature would already reflect institutions that, in real time, hadn't disclosed anything for another six weeks.`,
    followUp: `Some institutions amend a prior 13F months later (a 13F/A). How does that interact with this feature? (Same discipline as any restatement: the amendment's own acceptance timestamp is when the corrected number becomes knowable, so a backtest replaying that historical date should still use the original, un-amended figure -- using the corrected number early is lookahead even though it's "more accurate.")`,
  },
  {
    id: "qr-pit-20260906-earnings-announcement-timing",
    module: "pit",
    title: "Earnings announcement timing: BMO/AMC and same-day lookahead",
    difficulty: "hard",
    question: `Your fundamentals vendor tags each earnings report with just a date, e.g. 2026-07-22, no time. You build a feature that trades off the earnings surprise on that date's close. Some companies report before market open (BMO) that day, others after market close (AMC) that same calendar date. What's the point-in-time bug, and how do you fix it?`,
    thinking: `A single calendar date collapses two very different information timelines into one label. A BMO report is public before that day's trading session even starts, so trading its surprise at that day's close is fine, even generous -- the whole session already had the news. An AMC report isn't public until after that day's session has already ended, so treating it identically -- trading off it at that same day's close -- uses information the market did not have yet during that session; the earliest legitimate close to trade off is the NEXT day's. Silently assuming everyone is BMO, or blending both under one date label with a single fixed timing rule, creates same-day lookahead specifically on every AMC name, which is close to half the reports in any broad universe -- not an edge case but a systematic bug baked into whichever half of the calendar you get wrong. The fix needs the BMO/AMC flag itself, which most fundamentals feeds carry as a separate field for exactly this reason, and where it's missing, defaulting to AMC is the conservative assumption rather than assuming BMO for every report.`,
    answer: `A bare earnings date hides whether the report was public before or after that day's session -- BMO reports are tradeable at that day's close, but AMC reports aren't public until after that day's session ends, so a feature treating both alike creates same-day lookahead on every AMC name, close to half the universe. Fix: join the vendor's BMO/AMC flag and use the report's own date for BMO names but the NEXT trading date for AMC names as the earliest date the surprise is tradeable; default to AMC when the flag is missing, since that's the conservative assumption.`,
    python: `import pandas as pd

earnings = pd.DataFrame({
    "ticker": ["AAPL", "MSFT", "SHELLCO"],
    "report_date": pd.to_datetime(["2026-07-22", "2026-07-22", "2026-07-22"]),
    "timing": ["BMO", "AMC", None],   # None: vendor didn't tag it -- treat conservatively
    "surprise": [0.03, -0.02, 0.05],
})

trading_days = pd.bdate_range("2026-07-20", "2026-07-27")

def earliest_tradeable_date(report_date: pd.Timestamp, timing) -> pd.Timestamp:
    # BMO: public before the session opens, that day's close already has the news.
    # AMC or unknown (conservative default): that session already happened
    # without this news, so it isn't tradeable until the NEXT session.
    if timing == "BMO":
        return report_date
    next_days = trading_days[trading_days > report_date]
    return next_days[0]

earnings["tradeable_from"] = earnings.apply(
    lambda r: earliest_tradeable_date(r["report_date"], r["timing"]), axis=1
)
print(earnings[["ticker", "report_date", "timing", "tradeable_from"]])
# AAPL (BMO): tradeable same day, 07-22
# MSFT and SHELLCO (AMC / unknown): tradeable only from 07-23 onward`,
    trap: `Assuming a missing timing flag means BMO because that's a common convention in some vendor feeds, or letting "no flag" quietly default to a same-day join. Guessing BMO for an untagged AMC report reintroduces exactly the lookahead the flag exists to prevent, on precisely the reports where you have the least metadata to catch it.`,
    followUp: `A company amends its report date itself weeks later (a rare but real occurrence with restated financials). Does that change which date you use here? (No -- same discipline as any restatement: the ORIGINAL report's tradeable_from date is what a live strategy would have used at the time, so a backtest replaying that historical date should stick with it even though the record now shows a different, corrected report_date.)`,
  },
  {
    id: "qr-pit-20260907-merge-asof-missing-tolerance",
    module: "pit",
    title: "merge_asof without a tolerance: matching a feature to data that's stale by months",
    difficulty: "hard",
    question: `You use pd.merge_asof(prices, fundamentals, on="date", by="ticker", direction="backward") to attach the most recent known fundamentals to each daily price row. It runs without error and every row gets a value -- no NaNs at all. Is that a good sign, and what should you check before trusting it?`,
    thinking: `No NaNs is not automatically good news here -- it can mean the opposite of what it looks like. merge_asof's backward direction with no tolerance set will happily match a price row to a fundamentals row from arbitrarily far in the past, as long as SOME earlier row exists for that ticker, even if the company hasn't reported anything in a year (a distressed name that stopped filing, or a fundamentals feed with a gap). A well-behaved match and a badly-stale match look identical in the output -- both are just "a value, no NaN" -- so the absence of NaNs actively hides the problem instead of revealing it. The fix is setting an explicit tolerance (e.g. pd.Timedelta("100D") to allow for a normal quarterly-plus-lag reporting cadence) so a genuinely stale match becomes an explicit NaN instead of a silently ancient number, and then separately checking the actual staleness distribution (date minus the matched fundamentals' own date) rather than only checking for nulls.`,
    answer: `No NaNs from merge_asof(direction="backward") without a tolerance is not reassurance -- it means every row matched SOME earlier fundamentals row, however old, since there's no cutoff stopping an arbitrarily stale match. Set an explicit tolerance (e.g. pd.Timedelta("100D") for roughly a quarter plus normal reporting lag) so a match older than that becomes NaN instead of a silently ancient value, and separately compute and inspect the actual match-age distribution rather than treating "no NaNs" as validation.`,
    python: `import pandas as pd

prices = pd.DataFrame({
    "ticker": ["ZOMBIECO"] * 3,
    "date": pd.to_datetime(["2026-01-05", "2026-06-15", "2026-09-01"]),
    "close": [4.10, 3.85, 3.40],
})
# this company stopped filing after Q1 -- no fundamentals rows after March
fundamentals = pd.DataFrame({
    "ticker": ["ZOMBIECO"],
    "date": pd.to_datetime(["2026-01-02"]),
    "pe_ratio": [11.2],
})

# WRONG: no tolerance -- every price row matches the same January fundamentals
# row, even the one from September, 8 months later, with no NaN to flag it
no_tol = pd.merge_asof(prices, fundamentals, on="date", by="ticker", direction="backward")
print(no_tol[["date", "pe_ratio"]])   # every row has a value, none of them NaN

# RIGHT: cap how stale a match can be before it's treated as missing
capped = pd.merge_asof(
    prices, fundamentals, on="date", by="ticker", direction="backward",
    tolerance=pd.Timedelta("100D"),
)
print(capped[["date", "pe_ratio"]])   # September row is now NaN, correctly flagged as stale

# separately: always check the actual match age, not just null counts
matched_age = (no_tol["date"] - fundamentals["date"].iloc[0]).dt.days
print("match age in days:", matched_age.tolist())   # [3, 164, 242] -- the real signal`,
    trap: `Treating "merge_asof ran and produced zero NaNs" as a passing data-quality check. Backward-direction merge_asof with no tolerance CANNOT produce a NaN from staleness alone -- it only produces NaN when there's no earlier row at all -- so a clean-looking output is exactly what a silently-stale join also looks like.`,
    followUp: `How would you pick the right tolerance value for a universe with mixed reporting cadences (some quarterly, some semi-annual internationally)? (Don't use one global tolerance -- compute it per-ticker or per-market from that name's own historical reporting gap distribution, since a semi-annual filer's normal cadence would get flagged as false-stale under a tolerance tuned for quarterly reporters.)`,
  },
  {
    id: "qr-pit-20260908-point-in-time-index-weights",
    module: "pit",
    title: "Point-in-time index weights, not just membership",
    difficulty: "hard",
    question: `You backtest a strategy that goes long the top-weighted names in an index and rebalances quarterly using a point-in-time membership file -- so you correctly know WHO was in the index on each historical date. But you assign weights using each stock's CURRENT (as of your data pull) index weight, held fixed between rebalances. What's leaking, and why doesn't fixing membership alone fix it?`,
    thinking: `Membership and weight are two different facts about an index, knowable at different times and changing on different schedules -- membership changes only at scheduled reconstitutions (plus occasional emergency replacements), but a market-cap-weighted index's per-name WEIGHT drifts continuously as prices move and updates with corporate actions like buybacks, resetting at each periodic rebalance. Using today's weight file means a stock that has since grown from a 2% index weight to an 8% weight (because its price quintupled after the historical date you're simulating) gets treated in your 2015 backtest as already an 8% position -- sizing a simulated trade using information about relative size that did not exist yet. That is functionally identical to the membership-based lookahead this module spends most of its time on, just one level more granular. Point-in-time discipline has to apply to every FIELD that varies over time, not just the yes/no membership flag.`,
    answer: `Membership answers "was this stock in the index on this date" -- a coarser, less frequently changing fact than the stock's actual WEIGHT within the index, which drifts continuously with price and reconstitutes on its own schedule. Fixing membership catches the "wrong universe" leak but not the "wrong sizing" leak: using today's weight file means a stock's current outsized weight (grown from years of price appreciation since the historical date) silently sizes a position in a backtest year when that weight did not exist yet. Point-in-time discipline must cover every time-varying field, not just the binary in/out flag.`,
    python: `import pandas as pd

# WRONG: membership is point-in-time, but weight comes from TODAY's file
members_2015 = {"AAPL", "XOM", "GE"}          # correctly reconstructed for 2015
current_weights = {"AAPL": 0.08, "XOM": 0.02, "GE": 0.01}   # as of TODAY's pull

# AAPL's weight in 2015 was nowhere near 8% -- that weight reflects a
# decade of subsequent price appreciation the 2015 simulation never saw
naive_2015_weights = {t: current_weights[t] for t in members_2015}

# RIGHT: weights must come from a point-in-time index-weight history,
# reconstructed the same way membership is -- one row per (date, ticker, weight)
pit_weight_history = pd.DataFrame({
    "date":   pd.to_datetime(["2015-03-31", "2015-03-31", "2015-03-31"]),
    "ticker": ["AAPL", "XOM", "GE"],
    "weight": [0.031, 0.025, 0.012],   # what each name's weight ACTUALLY was then
})

def weights_on(date, history):
    asof = history[history["date"] <= date]
    latest = asof.sort_values("date").groupby("ticker").tail(1)
    return dict(zip(latest["ticker"], latest["weight"]))

real_2015_weights = weights_on(pd.Timestamp("2015-06-01"), pit_weight_history)
print(real_2015_weights)`,
    trap: `Assuming that because you already built a point-in-time MEMBERSHIP table, you have solved the point-in-time problem for this strategy. Membership and weight are separate data feeds with separate update schedules, and a vendor selling one does not necessarily sell the other with the same historical depth -- checking "do I have PIT membership" and stopping there leaves the weight-level leak completely unexamined.`,
    followUp: `Your index-weight history only goes back 5 years, but your membership history goes back 20. For the 15 years without weight history, is equal-weighting within the point-in-time membership set a defensible fallback, or does it change what strategy you're actually testing?`,
  },
  {
    id: "qr-pit-20260909-restated-fundamentals-vintage",
    module: "pit",
    title: "Restated fundamentals: using the first-reported number instead of the later-revised one",
    difficulty: "hard",
    question: `Your fundamentals vendor gives you a single "net_income" value per company per quarter -- whatever the LATEST value is when you query the database today. You backtest a signal using this value as of each quarter's original filing date. The backtest looks great. What's wrong with this setup, and what should the data look like instead?`,
    thinking: `Companies restate financials all the time -- correcting accounting errors, reclassifying items, or simply revising preliminary numbers once the audit finalizes -- and a vendor that stores "current truth" overwrites the original filed value with the restated one. If you back-date that FINAL, restated value to the ORIGINAL filing date, your backtest is trading on information that literally did not exist yet on that date (using 2024's restated 2022 earnings as if it were known in 2022), a lookahead bias exactly as serious as using tomorrow's price today, just harder to spot because the timestamp on the row looks period-correct. The fix is a vendor feed with explicit VINTAGES -- every value tagged with both a period (what quarter it describes) and a knowledge date (when that specific value became known) -- so a backtest can ask "what was net_income for Q2 2022, as best known on August 1 2022" and get the ORIGINAL filed number, applied only from its own actual knowledge date forward.`,
    answer: `A single "latest value per period" field silently bakes in every future restatement, so a backtest joining it to the original filing date is trading on numbers that weren't known yet -- a lookahead bias that inflates backtested performance invisibly. Fix: use a point-in-time fundamentals feed with (period, as_of_date, value) vintages, and join on "the value as known as of the decision date," not the current or original value alone -- so the backtest replays exactly what an analyst pulling data on that date would have seen, un-restated errors included.`,
    python: `import pandas as pd

# vintages: same period, MULTIPLE knowledge dates -- the restatement
# is a NEW row with a later as_of_date, not an overwrite of the old one
vintages = pd.DataFrame({
    "period": ["2022Q2", "2022Q2", "2022Q3"],
    "as_of_date": pd.to_datetime(["2022-08-01", "2023-03-15", "2022-11-01"]),
    "net_income": [120.0, 95.0, 130.0],   # Q2 later restated down
})

decision_date = pd.Timestamp("2022-09-01")   # backtest is deciding "today"

# for each period, take the LATEST vintage whose as_of_date is still
# <= decision_date -- the value known at that point in time, no later
known_asof = (
    vintages[vintages["as_of_date"] <= decision_date]
    .sort_values("as_of_date")
    .groupby("period", as_index=False)
    .last()
)
print(known_asof)   # Q2 shows 120.0 (original), NOT 95.0 -- restatement is future`,
    trap: `Believing a vendor's timestamp column labeled "report_date" or "period_end" is a safe PIT field. Both describe WHAT the number is about, not WHEN that specific value became knowable -- a table with only those two columns has already thrown away the vintage history needed to avoid this bias, and no amount of careful joining on them recovers it.`,
    followUp: `Your live trading system, unlike the backtest, only ever sees the CURRENT vendor snapshot with no vintage history available in real time. How do you make sure the backtest's PIT discipline doesn't overstate performance relative to what the live system can actually achieve?`,
  },
  {
    id: "qr-pit-20260910-shares-outstanding-lookahead",
    module: "pit",
    title: "Market cap computed with today's shares outstanding",
    difficulty: "hard",
    question: `You need historical market cap to build a size factor: market_cap = price times shares_outstanding. Your data provider gives you one shares_outstanding number per ticker -- the CURRENT value -- and you multiply it against the entire historical price series to save a join. Six months later a stock did a large buyback that cut its share count by 15%. What did that shortcut do to your historical size factor, and how do you fix it?`,
    thinking: `Recognize that shares outstanding is exactly the kind of quantity that changes over time for real economic reasons -- buybacks, secondary offerings, employee equity issuance -- and multiplying a SINGLE current value across the whole price history is a full point-in-time violation dressed up as a convenience. Before the buyback, the true market cap was price times the OLD, larger share count; using today's smaller share count retroactively shrinks every historical market cap by the same 15%, understating the stock's true historical size the whole way back. That is not just a magnitude error -- it can flip which size bucket (small-cap versus mid-cap) the stock falls into on historical dates, silently changing which names were in your investable universe on days that have nothing to do with the buyback. The fix is the same PIT machinery you would use for any fundamental: a shares-outstanding history keyed by effective date, as-of joined onto the price panel, so each historical price is multiplied by the share count that was ACTUALLY outstanding on that date, not the share count as it stands today.`,
    answer: `A single current shares-outstanding number applied to the whole price history is a lookahead bug: it retroactively imposes today's post-buyback share count on dates when the true count was higher, understating historical market cap and potentially misclassifying the stock's historical size bucket on dates unrelated to the buyback. Fix it with a shares-outstanding history keyed by effective date, as-of joined (merge_asof, backward direction) onto the price panel, so each date's market cap uses the share count that was genuinely outstanding then.`,
    python: `import pandas as pd

# shares: one row per CHANGE in shares outstanding, with the date it took effect
shares_hist = pd.DataFrame({
    "eff_date": pd.to_datetime(["2020-01-01", "2026-09-01"]),
    "shares_out": [500_000_000, 425_000_000],   # buyback cuts the count on 2026-09-01
})

px = pd.DataFrame({
    "date": pd.to_datetime(["2026-08-15", "2026-09-05"]),
    "close": [40.0, 41.0],
})

# WRONG: multiply the whole history by the CURRENT (post-buyback) count
wrong_mcap = px["close"] * shares_hist["shares_out"].iloc[-1]

# RIGHT: as-of join so each date gets the share count outstanding THEN
px = px.sort_values("date")
shares_hist = shares_hist.sort_values("eff_date")
joined = pd.merge_asof(px, shares_hist, left_on="date", right_on="eff_date", direction="backward")
joined["mcap"] = joined["close"] * joined["shares_out"]

print(joined[["date", "shares_out", "mcap"]])
# the 2026-08-15 row correctly uses the PRE-buyback share count -- the
# naive version above would have understated it by the buyback's 15%`,
    trap: `Believing this only matters for large, one-off buybacks. Smaller, continuous changes -- routine employee stock issuance, at-the-market secondary offerings -- drift the true share count gradually all year, so even without one dramatic event, a single static shares-outstanding number decays in accuracy the further back in history you apply it.`,
    followUp: `Your size factor is used to build small-cap versus large-cap deciles every month. If you fixed the lookahead for market cap but the SECTOR classification file has the same single-current-value problem, which historical months are most at risk of universe misclassification, and how would you find them?`,
  },
  {
    id: "qr-pit-20260911-asof-vs-ingestion-timestamp",
    module: "pit",
    title: "The knowledge-date vs ingestion-timestamp trap in vendor 'as of' fields",
    difficulty: "hard",
    question: `A vendor's fundamentals feed has a column called as_of_date that you've been using as the point-in-time cutoff for merge_asof. During a data audit you discover that for about 15% of rows, as_of_date is actually the date the vendor's system loaded the record into their database -- sometimes days after the filing was genuinely public -- not the date the information became knowable to the market. What's the risk, and how do you investigate and fix it?`,
    thinking: `The whole discipline of point-in-time data rests on one column meaning one specific thing: the earliest date a real participant could have known the value. A field literally named as_of_date sounds like it satisfies that by definition, which is exactly why this bug is dangerous -- it passes every naive review, the column name itself provides false confidence. But vendors build pipelines for their own operational reasons, and "as of" quietly drifts to mean "as of when we processed it" rather than "as of when it was true and knowable." The direction of the error matters: an as_of_date LATER than true public availability is actually the safe direction -- overconservative, wasted information, not lookahead. The dangerous direction is the opposite, any row where the vendor's timestamp runs EARLIER than genuine availability, which leaks the future. So investigate as a reconciliation: cross-check a sample against an independently verifiable public timestamp (e.g. SEC EDGAR's acceptance time for a 10-K) and specifically hunt for that leaking direction, not just for any disagreement.`,
    answer: `The risk is asymmetric: an as_of_date that runs LATE (loaded well after public availability) is merely overconservative -- wasted information, not lookahead. An as_of_date that runs EARLY relative to true public availability is the dangerous direction, because it leaks the future into the backtest. Investigate by cross-checking a sample of as_of_date values against an independent, provably public timestamp -- SEC EDGAR's acceptance time for filings, exchange announcement timestamps for corporate actions -- and specifically look for rows where the vendor's date precedes that independent source. Where a field can't be independently verified, pad the vendor's date by a conservative buffer rather than trusting it at face value.`,
    python: `import pandas as pd

vendor = pd.DataFrame({
    "ticker": ["AAPL", "MSFT", "GOOG"],
    "as_of_date": pd.to_datetime(["2024-11-01", "2024-11-04", "2024-11-02"]),
    "revenue": [94.9e9, 62.0e9, 88.3e9],
})
# an independently-sourced, provably-public timestamp for the same filings
# (e.g. pulled separately from SEC EDGAR's acceptance datetime)
truth = pd.DataFrame({
    "ticker": ["AAPL", "MSFT", "GOOG"],
    "public_date": pd.to_datetime(["2024-11-01", "2024-11-06", "2024-11-01"]),
})

check = vendor.merge(truth, on="ticker")
check["lag_days"] = (check["public_date"] - check["as_of_date"]).dt.days
# lag_days > 0: vendor's as_of_date is EARLIER than truth -- this leaks
#   the future into a PIT backtest; the dangerous direction
# lag_days <= 0: vendor's as_of_date is AT OR AFTER truth -- overconservative,
#   safe but wasteful, not a correctness bug

leaking = check.loc[check["lag_days"] > 0]
# only THESE rows need a fix -- e.g. replacing as_of_date with public_date,
# or adding a buffer large enough to cover the observed leakage`,
    trap: `Treating every mismatch between as_of_date and the true public date as equally bad and "fixing" all of them by shifting every row forward by the average discrepancy. That needlessly discards good information on the late-loaded 85%, and if the average buffer isn't large enough to cover the worst individual case it still leaves unquantified leakage among the true positives -- you want the MAX observed leakage among the verified leaking rows, applied where verification found a problem, not a blanket average shift.`,
    followUp: `You can only afford to independently verify 200 of 50,000 rows for this audit. How would you pick which 200 to sample to maximize your chance of finding the dangerous early-leaking rows, rather than sampling uniformly at random?`,
  },
  {
    id: "qr-pit-20260912-retroactive-backfill",
    module: "pit",
    title: "The retroactively-backfilled field",
    difficulty: "hard",
    question: `Your alt-data vendor adds an ESG controversy score to their product in 2024 and, as a value-add, backfills scores for every company back to 2015 using their CURRENT scoring methodology, each one carrying a clean as-of date matching its historical period. You want to use this score in a backtest starting 2016. Why isn't "the vendor gave me point-in-time dates back to 2015" the same as the data being point-in-time-safe, and how do you handle it?`,
    thinking: `Separate two different senses of "point in time" this scenario conflates. The vendor is telling you WHEN each score is dated -- which period it describes -- and that sounds like exactly the availability information PIT discipline demands. But the score's CONTENT was computed using a methodology, a model, and possibly information that did not exist or was not public back in 2016. A backfilled score is a snapshot of what 2024's model would say about 2016, not what was knowable and computable in 2016 -- so even with an impeccable-looking as-of date attached, the values themselves encode lookahead through the SCORING METHODOLOGY rather than through the timestamp. This is a subtler cousin of the restatement problem: a restatement revises one NUMBER, something you can flag by comparing versions; a backfilled model revises the FUNCTION that produced every number in one uniform pass, so nothing in the data looks discontinuous or suspicious -- there is no jump to detect. The practical response: ask the vendor explicitly whether historical values were computed live, using only the methodology and information available at the time, or backfilled with a current model applied to old inputs; treat anything backfilled as usable only from the date the vendor actually started PRODUCING it, not from the date it claims to describe, unless they can document precisely what a live version would have used at each historical date.`,
    answer: `A backfilled score's as-of date tells you what PERIOD it describes, but its VALUE was computed using a methodology and possibly information that only existed once the vendor built the product -- so it encodes lookahead through the scoring function itself, not through a timestamp problem an as-of join can catch. Unlike a restatement, which revises individual numbers you can flag by comparing versions, a uniform methodology backfill leaves no discontinuity to detect. Treat backfilled history as usable only from the vendor's actual production date, not its claimed coverage start, unless they can document precisely what a live-computed version would have used at each historical date.`,
    python: `import pandas as pd

# a vintage-style table making the distinction explicit: WHEN each row was
# actually produced, versus what period it claims to describe
scores = pd.DataFrame({
    "ticker": ["AAPL", "AAPL", "AAPL"],
    "period_end": pd.to_datetime(["2016-12-31", "2020-12-31", "2024-12-31"]),
    "production_date": pd.to_datetime(["2024-03-01", "2024-03-01", "2024-03-15"]),
    "methodology_version": ["v3_2024", "v3_2024", "v3_2024"],   # SAME model, every row
    "score": [62, 58, 71],
})

# WRONG: joining on period_end as if it were a genuine availability date --
# the vendor's clean-looking historical dating hides that every value was
# computed with 2024's model, not what was knowable in the stated period
naive_asof = scores.rename(columns={"period_end": "as_of"})

# RIGHT: the true earliest date any of this was actually knowable is the
# PRODUCTION date, since a uniform-methodology backfill carries no history
# before the vendor built the model at all
scores["true_availability"] = scores["production_date"]
usable_from_2016_backtest = scores[scores["true_availability"] <= pd.Timestamp("2016-01-01")]
print(len(usable_from_2016_backtest))   # 0 -- none of this is usable in a 2016 backtest`,
    trap: `Trusting a vendor's "point-in-time" or "PIT-ready" marketing label at face value. It typically promises correct AS-OF DATING of values, which is necessary but not sufficient -- it says nothing about whether the values themselves were computed live or reconstructed after the fact with hindsight, and only asking the vendor directly, or checking their methodology changelog for a backfill disclosure, reveals which.`,
    followUp: `The vendor later confirms scores from 2021 onward WERE computed live at the time, with only 2015-2020 backfilled. What would you actually look for in the data itself -- not just the vendor's word -- to corroborate that claimed split?`,
  },
  {
    id: "qr-pit-20260913-vendor-history-vs-access-date",
    module: "pit",
    title: "Backtesting an alt-data signal further back than your desk ever had live access to it",
    difficulty: "warmup",
    question: `A satellite-imagery vendor sells you a signal with a backfilled history starting in 2015, but your firm didn't actually subscribe until 2021. You backtest the signal from 2015 and get a great Sharpe. What's the point-in-time problem here, separate from any row-level lookahead bias inside the data itself?`,
    thinking: `Separate two different issues quants tend to conflate. Row-level lookahead is about whether any given historical row used information that wasn't knowable as of its own timestamp -- and this backfill can pass that test perfectly, if the vendor genuinely reconstructed 2015-2020 imagery with no restatement. This is a coarser, different problem: even a perfectly PIT-clean backfill doesn't mean your FIRM could have traded on it back then, because the subscription, the data pipeline, and possibly the vendor's whole business didn't exist yet. A backtest over that period estimates the signal's intrinsic alpha in principle, not what your desk could have realized -- and it's worth discounting further, since backfilled histories from young vendors are disproportionately the ones that happened to look good in hindsight; you rarely see a vendor market a backfill for a signal that didn't pan out.`,
    answer: `Even a perfectly point-in-time-correct backfill only tells you what the signal could have earned in principle -- it doesn't tell you what your desk could have captured, since the subscription, pipeline, and vendor coverage itself didn't exist before 2021. Treat pre-2021 history as an out-of-sample estimate of the signal's raw alpha at best, discount it for the fact that backfilled histories from young vendors are disproportionately the ones that happened to look good in hindsight, and weight the live-tracked (2021-onward) Sharpe far more heavily for capital allocation.`,
    python: `import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
dates = pd.date_range("2015-01-01", "2024-12-31", freq="B")
backfilled = dates < "2021-01-01"

# a stylized fact: backfilled/reconstructed history for a young
# alt-data vendor tends to look better than what live tracking delivers
ret = np.where(
    backfilled,
    rng.normal(0.0006, 0.01, len(dates)),   # backfilled period: inflated
    rng.normal(0.0002, 0.01, len(dates)),   # live-tracked period: honest
)
returns = pd.Series(ret, index=dates)

def ann_sharpe(r: pd.Series) -> float:
    return r.mean() / r.std() * np.sqrt(252)

print(round(ann_sharpe(returns[backfilled]), 2))    # looks great
print(round(ann_sharpe(returns[~backfilled]), 2)) # what you could ACTUALLY have captured`,
    trap: `Accepting a vendor's assurance that "the backfill used the same methodology, no lookahead" as sufficient. That only rules out row-level lookahead -- it says nothing about selection bias in which vendors and which signals get backfilled and marketed to you in the first place, and that selection bias survives even a perfectly PIT-clean backfill.`,
    followUp: `Your ops team says the real constraint is a data LICENSE date, not a technical one -- you could have processed the raw imagery yourself from 2015 if you'd known to look for it. Does that change how much weight you give the backfilled period?`,
  },
  {
    id: "qr-pit-20260914-merge-asof-duplicate-timestamp-tiebreak",
    module: "pit",
    title: "merge_asof with duplicate timestamps on the right side: which row wins?",
    difficulty: "hard",
    question: `You're merge_asof-ing minute bars (left) against a news-sentiment feed (right) keyed by ticker, matching each bar to the most recent sentiment score. Two sentiment records for the same ticker share the exact same timestamp -- your vendor sometimes emits a correction record at the identical published time as the original. Which one does merge_asof attach to your bar, and is that even deterministic?`,
    thinking: `merge_asof requires both keys to be pre-sorted, and when the right side has duplicate timestamps within a by-group, its behavior comes down to how it resolves "the most recent match at or before the left timestamp" when multiple right rows tie exactly -- pandas' implementation takes the LAST row among the tied duplicates as they appear in the (sorted) right frame, not any inherent ordering of which record was "truly" most recent from a real-world knowledge-time perspective. That's dangerous specifically when the correction and the original aren't sorted in a meaningful order relative to each other -- with a stable sort on timestamp alone, ties keep their original relative order from before sorting, which is your INGESTION order, not necessarily "correction supersedes original." The fix isn't a merge_asof parameter, it's making the tie-break decision explicit before the join: dedupe or rank the right table's duplicate timestamps by an unambiguous field (a revision number, or a controlled ingestion sequence) so the join operates on an already-unambiguous right table.`,
    answer: `merge_asof resolves an exact-timestamp tie on the right side by taking the last matching row in the (stably) sorted right frame -- which reflects your pre-sort ingestion order, not a guarantee that the correction record wins over the original, or vice versa. Don't rely on that as a tie-break rule: before the join, explicitly dedupe or rank the right table's duplicate timestamps by an unambiguous field (a revision number, or an ingestion sequence you control) so which record "wins" is a deliberate choice, not an artifact of merge_asof's internal sort stability.`,
    python: `import pandas as pd

bars = pd.DataFrame({
    "ticker": ["AAPL"],
    "ts": pd.to_datetime(["2026-09-14 09:31:00"]),
})

sentiment = pd.DataFrame({
    "ticker": ["AAPL", "AAPL"],
    "ts": pd.to_datetime(["2026-09-14 09:30:00", "2026-09-14 09:30:00"]),
    "revision": [1, 2],          # 2 is the correction, published at the SAME timestamp
    "score": [0.10, -0.35],      # original vs corrected sentiment score
})

# make the tie-break explicit BEFORE the join: keep the highest
# revision per (ticker, ts) so duplicates never reach merge_asof
sentiment_clean = (
    sentiment.sort_values(["ticker", "ts", "revision"])
    .drop_duplicates(subset=["ticker", "ts"], keep="last")
)

merged = pd.merge_asof(
    bars.sort_values("ts"),
    sentiment_clean.sort_values("ts"),
    on="ts",
    by="ticker",
    direction="backward",
)
print(merged[["ticker", "ts", "revision", "score"]])`,
    trap: `Testing merge_asof's tie-break once, seeing it happen to pick the row you wanted, and concluding that's its documented behavior. It's an artifact of sort stability and row order at call time, not a documented guarantee about correction-vs-original semantics -- a differently-ordered upstream feed pull can silently flip which duplicate wins.`,
    followUp: `What if the correction arrives with a LATER timestamp than the original, as vendors more commonly do -- does that change how you'd want direction and tolerance set, versus this same-timestamp case?`,
  },
  {
    id: "qr-pit-20260915-feed-timestamp-vs-receipt-timestamp",
    module: "pit",
    title: "Feed timestamp vs receipt timestamp: when could you actually have seen this row?",
    difficulty: "hard",
    question: `An alt-data vendor's file has an "event_time" column marking when something happened (say, a satellite image was captured), but your backtest joins on event_time as if that were also when the data became available to you. Production only receives the processed file, with a "delivered_at" timestamp, hours or days later. Your backtest looks great; production has never matched it. Diagnose the bug and fix the join.`,
    thinking: `Separate, explicitly, three different moments a PIT-aware pipeline must never conflate: when the underlying event happened, when the vendor finished processing and could deliver it, and when your own system actually ingested and made it queryable. A backtest that joins on event_time is implicitly assuming the third moment equals the first -- zero-latency, ideal-world availability -- which is never true for any pipeline with real processing time, and the gap is often large and variable for alt-data specifically (satellite processing, NLP extraction, human review) compared to the near-instant availability of exchange prices. The fix is mechanical once you see it: every point-in-time join must key off the LATEST column that represents genuine availability -- delivered_at here, not event_time -- and if your own ingestion adds further lag, use your own ingestion timestamp instead, because production will see the data exactly at your ingestion moment, never earlier.`,
    answer: `The backtest is joining on event_time, effectively assuming you could observe the data the instant the event occurred -- but you can only ever act on data at your own delivered_at or ingestion timestamp, whichever is later, and for alt-data vendors that processing lag can be hours to days and is often variable, not constant. Fix the merge_asof (or equivalent join) to key off delivered_at, not event_time, and if your own pipeline adds further ingestion lag beyond that, use your own receipt timestamp instead -- production will never see the row earlier than that, no matter what date is printed on it.`,
    python: `import pandas as pd

signal = pd.DataFrame({
    "event_time":   pd.to_datetime(["2024-03-01 08:00", "2024-03-02 09:00"]),
    "delivered_at": pd.to_datetime(["2024-03-02 14:00", "2024-03-04 10:00"]),  # real lag
    "ticker": ["AAPL", "AAPL"],
    "signal_val": [0.8, -0.3],
})
prices = pd.DataFrame({
    "date": pd.to_datetime(["2024-03-01", "2024-03-02", "2024-03-03", "2024-03-04"]),
    "ticker": ["AAPL"] * 4,
    "close": [180.0, 181.0, 182.0, 183.0],
})

# WRONG: joining on event_time pretends you saw the signal the moment
# it happened -- a 1-2 day lookahead that never shows up in a backtest
wrong = pd.merge_asof(
    prices.sort_values("date"), signal.sort_values("event_time"),
    left_on="date", right_on="event_time", by="ticker", direction="backward",
)

# RIGHT: key off the timestamp you could ACTUALLY have seen the row at
right = pd.merge_asof(
    prices.sort_values("date"), signal.sort_values("delivered_at"),
    left_on="date", right_on="delivered_at", by="ticker", direction="backward",
)
# on 2024-03-01 and 03-02, "right" correctly has no signal yet --
# "wrong" already sees the 03-01 signal on 03-01 itself`,
    trap: `Trusting whichever timestamp column happens to be indexed or sorted in the vendor's file, without asking what that column actually measures. Vendors optimize their schema for their own internal use (event_time is what THEY care about), not for your point-in-time correctness, so the "obvious" timestamp to join on is frequently the wrong one.`,
    followUp: `Your own ingestion pipeline batches files and only loads them once a day at 6am UTC, regardless of delivered_at. What timestamp should the backtest actually use now, and does it change if the pipeline occasionally fails and catches up late?`,
  },
  {
    id: "qr-pit-20260916-universe-exclusion-lookahead",
    module: "pit",
    title: "Excluding a stock because it later went bankrupt is a lookahead bias in universe construction",
    difficulty: "hard",
    question: `A colleague builds their backtest universe by taking today's list of currently-listed S&P 500 constituents and pulling ten years of history for exactly those names, reasoning "I already handle survivorship bias by including delisted returns for names that dropped out." Is that enough? Where's the remaining bias?`,
    thinking: `Separate two different survivorship problems that get conflated. Including delisted RETURNS for names that were once in the index but later dropped out fixes one bias: you're not silently deleting their bad performance from the historical record. But this colleague's universe SELECTION rule -- start from today's constituent list and back-fill history -- has a second, subtler problem: it only includes names that survived (in some form) to today at all. A stock that entered the S&P 500 in 2016 and went fully bankrupt and was removed in 2019 never appears in today's constituent list, so it never enters this universe in the first place, at any date, even though on any day between 2016 and 2019 it was a perfectly real, tradeable, in-universe stock. You've used information from the FUTURE (whether the company still exists today) to decide whether to include it in the PAST universe -- that's lookahead bias in universe construction, distinct from and not fixed by handling delisted returns correctly for the names you did happen to include.`,
    answer: `Including delisted returns only fixes survivorship in the return series for names your universe selection happened to include -- it doesn't fix survivorship in the SELECTION itself. Building the universe by starting from today's constituent list and backfilling history silently drops any stock that was genuinely in the index at some past date but no longer exists in any form today (full bankruptcy, acquired then the acquirer also delisted, etc.), because membership in today's list is being used to decide inclusion in the past. The fix is point-in-time index membership: reconstruct which stocks were actually constituents on each historical date, independent of what exists today.`,
    trap: `Believing "I use delisted returns, so survivorship is handled" is a complete fix. It's necessary but not sufficient -- it corrects the returns of names you included, but does nothing about names that should have been included and were never even considered because they don't exist to be discovered by today's list.`,
    followUp: `You now have point-in-time constituent data going back ten years, sourced from index provider files. What's a cheap sanity check to confirm this data is itself free of the same lookahead problem -- i.e., that a given historical snapshot wasn't retroactively edited using later knowledge?`,
  },
  {
    id: "qr-pit-20260917-fx-rate-pit",
    module: "pit",
    title: "Point-in-time FX conversion: the rate you'd have actually had, not the rate today",
    difficulty: "core",
    question: `You're converting a basket of European stock prices, quoted in EUR, into USD for a global backtest, using a single EUR/USD rate pulled from each trading day's 4pm close. Your PM points out that your signal actually fires and trades at 9:35am New York time, well before the European close and well before the day's FX fixing. What's the lookahead risk here, and how do you fix it?`,
    thinking: `This is the same point-in-time discipline the module keeps coming back to -- availability date versus effective date -- just applied to a currency conversion instead of a fundamental or a price. Using the day's 4pm FX close to convert a price you already acted on at 9:35am bakes the ENTIRE day's FX move, including hours of information from after your decision, into that decision. It's especially dangerous around FX-moving macro events, where the intraday move can be large. The fix mirrors merge_asof discipline elsewhere in the module: join your decision timestamp against a continuously-updated intraday FX series using a backward-looking as-of match, so the rate applied is the rate that genuinely existed at that moment, not one from later the same day. Note this is specifically about the DECISION-time rate -- the rate used later to compute realized settlement P&L is legitimately allowed to be a later timestamp, since that's a different question with a different correct answer.`,
    answer: `Using the day's 4pm FX close to convert a price and make a trading decision at 9:35am bakes the entire day's FX move -- information from hours after your decision timestamp -- into that decision, the same lookahead violation as using next-quarter fundamentals to trade today, just hidden inside a currency conversion. Fix it by merge_asof-joining against a continuously-updated intraday FX series with a backward direction, so the rate applied at 9:35am is the rate that was actually observable at 9:35am, never a same-day rate from later in the session.`,
    python: `import pandas as pd

# intraday EUR/USD ticks -- what was ACTUALLY known at any given moment
fx_ticks = pd.DataFrame({
    "ts": pd.to_datetime(["2024-03-01 08:00", "2024-03-01 09:00",
                           "2024-03-01 09:30", "2024-03-01 16:00"]),
    "eurusd": [1.0820, 1.0825, 1.0830, 1.0865],   # rate drifts up through the day
})

decisions = pd.DataFrame({
    "ts": pd.to_datetime(["2024-03-01 09:35"]),
    "price_eur": [42.50],
})

# WRONG: joining to the 4pm close uses a rate from 6.5 hours in the future
wrong = pd.merge_asof(decisions, fx_ticks, on="ts", direction="forward")

# RIGHT: backward as-of match finds the most recent FX tick at or before
# the decision timestamp -- the rate you actually had in hand
right = pd.merge_asof(decisions, fx_ticks, on="ts", direction="backward")

print(wrong[["ts", "eurusd"]])    # picks up the 16:00 rate -- lookahead
print(right[["ts", "eurusd"]])    # picks up the 09:30 rate -- point-in-time correct`,
    trap: `Assuming a single daily FX rate is "close enough" because currency moves are small relative to equity moves on an average day -- exactly the days with a large FX move, like an unexpected central bank decision, are the days a same-day-close FX rate injects the most lookahead into your point-in-time price series.`,
    followUp: `Your FX rate is legitimately allowed to be later than the decision timestamp for one thing: computing realized dollar P&L once a trade actually settles. Why is that a different use case with a different correct timestamp than the one you use for the trading decision itself?`,
  },
  {
    id: "qr-pit-20260918-split-adjustment-lookahead",
    module: "pit",
    title: "Split-adjusting historical prices with a factor not known until the split occurs",
    difficulty: "hard",
    question: `Your price database stores split-adjusted prices, recomputed nightly: whenever a split happens, the entire historical price series for that ticker gets multiplied by the new adjustment factor so today's prices and 5-year-old prices stay comparable. You backtest a strategy using this database naively over history. Where exactly does lookahead bias sneak in, and does it matter for a strategy that only trades on returns, not price levels?`,
    thinking: `Separate two different things a backtest might read: price LEVELS at a point in time, and RETURNS computed from consecutive split-adjusted prices. Split-adjusted return series are actually fine and standard -- a 2-for-1 split multiplies the day-of-split price and every day before it by the same 0.5 factor, so the pct_change across the split date is unaffected, and returns computed purely within the adjusted series match what actually happened economically. The lookahead lives specifically in price LEVELS: if your strategy conditions a decision on the raw price level itself -- a signal like "price below $10" or a position-sizing rule using share count times price -- then a backtest running on TODAY's adjustment factor is using a price level that didn't exist yet, since on that historical date the true observable price was still the pre-split level. A stock trading at 20 dollars that later did a 2-for-1 split shows up in your nightly-adjusted table as 10 dollars for that whole historical period, even though nobody could have seen 10 dollars back then.`,
    answer: `Return-based logic is generally safe: a split multiplies the entire history by a constant factor, so day-over-day returns computed from adjusted prices equal the returns that actually happened, split date included. The lookahead hides in anything that touches the LEVEL of a split-adjusted historical price -- a price-level signal, share-count-based sizing, or a dollar threshold -- because a nightly-recomputed table shows you a price level, like 10 dollars after a later 2-for-1 split, that no one could have observed on that historical date, when the true traded price was still 20 dollars.`,
    python: `import pandas as pd

# raw = what actually traded on each date, at the time
raw = pd.Series([20.0, 20.5, 21.0], index=pd.to_datetime(["2020-01-02", "2020-01-03", "2020-01-06"]))

# nightly-adjusted table AFTER a later 2-for-1 split: entire history halved
adjustment_factor = 0.5
adjusted = raw * adjustment_factor
print(adjusted)   # shows 10.0, 10.25, 10.5 -- prices nobody observed back then

# RETURNS survive the adjustment unchanged -- safe to use historically
rets_raw = raw.pct_change()
rets_adjusted = adjusted.pct_change()
print((rets_raw - rets_adjusted).abs().max())   # ~0, both agree

# a PRICE-LEVEL rule is where the lookahead bites:
# "buy if price < 15" using the adjusted table fires on 2020-01-02 (10.0 < 15)
# but on the actual date, the stock traded at 20.0 -- that signal never existed`,
    trap: `Assuming split adjustment is a purely cosmetic convenience with no backtest implications, because "returns are what matter." That's true right up until a signal, a position sizing rule, or a strategy universe filter touches a raw price level rather than a return, at which point the nightly-adjusted table quietly rewrites history you never actually saw.`,
    followUp: `Same issue but for a different corporate action: your dividend-adjusted total-return price series also gets nightly-recomputed for the full history whenever a new dividend posts. Does the same "returns fine, levels not" split apply, or does something else break?`,
  },
  {
    id: "qr-pit-20260919-series-asof",
    module: "pit",
    title: "Series.asof: the same PIT footgun as merge_asof, better disguised",
    difficulty: "hard",
    question: `A teammate writes a quick point-in-time lookup with s.asof(some_date) on a Series of quarterly book values indexed by report date, instead of setting up a full merge_asof. It runs and returns a value. Is this safe to use in a backtest, and what would make it silently wrong?`,
    thinking: `Series.asof and merge_asof solve the same underlying problem -- find the most recent known value at or before a given date -- but asof is easy to reach for as a shortcut precisely because it looks so innocent, and that's exactly where its PIT footgun hides. asof's index value IS treated as the moment the value became known, with no separate concept of a reporting lag; it will happily return a book-value row indexed by REPORT date, when what you actually knew as of that date was only available after some filing lag. It's the identical availability-date-vs-effective-date bug you'd catch immediately in a naive merge_asof call, just harder to spot because there's no tolerance= or by= parameter forcing you to think about it -- the API's simplicity hides the assumption instead of surfacing it. It's also easy to misuse across multiple series by ticker, since plain Series.asof has no group-by concept at all, unlike merge_asof's by= parameter.`,
    answer: `Series.asof does the same "most recent value at or before this date" lookup as merge_asof, so it inherits the exact same point-in-time risk: if the Series is indexed by report date rather than the date the value actually became public, asof will hand back data before you could have known it. Its extra danger is that asof has no by= grouping and no tolerance=, so it's easy to use across a multi-ticker Series by accident and easy to forget to build in a reporting lag -- merge_asof's more verbose signature at least forces you to confront both.`,
    python: `import pandas as pd

book_value = pd.Series(
    [42.1, 44.3, 46.0],
    index=pd.to_datetime(["2026-03-31", "2026-06-30", "2026-09-30"]),  # REPORT date
    name="book_value",
)

query_date = pd.Timestamp("2026-07-05")

# looks innocent, is WRONG for a backtest: treats report date as
# knowledge date, ignoring the real-world filing lag
naive = book_value.asof(query_date)   # returns 44.3 -- but was Q2 filed by 7/5?

# correct: shift the index to the date the value was actually DISCLOSED
# before doing any as-of lookup -- filing lag varies but ~45 days is typical
disclosed_index = book_value.index + pd.Timedelta(days=45)
book_value_pit = pd.Series(book_value.values, index=disclosed_index)

correct = book_value_pit.asof(query_date)   # now returns 42.1 (Q1's value) --
# Q2's number was not yet public as of 2026-07-05

assert naive != correct   # the naive lookup used data that didn't exist yet`,
    trap: `Using Series.asof on a Series that's actually stacked across multiple tickers with a shared date-like index (e.g. after a careless reset_index), where the lookup can return the most recent value for the WRONG ticker if the index isn't uniquely sorted per name -- merge_asof's by= parameter exists specifically to prevent this, and plain asof has no equivalent safeguard.`,
    followUp: `You fix the reporting lag with a flat 45-day shift for every company. Large caps typically file faster than small caps. What does using one global lag constant do to your point-in-time accuracy across the market-cap spectrum, and how would you get a per-company lag instead?`,
  },
  {
    id: "qr-pit-20260920-restated-fundamentals",
    module: "pit",
    title: "Using restated fundamentals instead of the originally reported figures",
    difficulty: "hard",
    question: `Your fundamentals vendor gives you a single "revenue" column per (ticker, fiscal_quarter), but that value has actually been overwritten three times as the company issued restatements over the following two years. You build a backtest that joins today's static fundamentals table to historical prices by fiscal_quarter. What's wrong with that, and what does the vendor table need to look like instead?`,
    thinking: `Notice that fiscal_quarter identifies WHICH period the number describes, but says nothing about WHEN that number was known or in what form -- a single overwritten column collapses three different points in time (original filing, first restatement, second restatement) into one value, and a static join grabs whatever the vendor's database holds today, which is the final, most-revised figure. Joining that to a historical price date means your backtest "knew" a restated number before the restatement happened, exactly the same lookahead shape as using a stock's current CUSIP to join old fundamentals. The fix is structural: the fundamentals table needs both a period (what quarter this describes) and a separate knowledge date (when this particular version became available), so a proper PIT join uses merge_asof on the knowledge date, not the period, always picking the version that existed as of the backtest date -- which for most of history is the original, not-yet-restated figure.`,
    answer: `A single overwritten revenue column only holds the latest, most-restated value, so joining it by fiscal_quarter to historical prices leaks numbers the market couldn't have known yet -- lookahead bias. The vendor table needs a separate knowledge_date (when each version became public) alongside the fiscal period, so every restatement is its own row; the backtest then merge_asofs on knowledge_date, which for most of history returns the original, not-yet-restated figure, matching what an analyst actually had at the time.`,
    python: `import pandas as pd

# each restatement is its own row: same fiscal period, different
# knowledge_date (when THAT version became public) and value
fundamentals = pd.DataFrame({
    "ticker": ["AAPL"] * 3,
    "fiscal_quarter": ["2024Q1"] * 3,
    "knowledge_date": pd.to_datetime(["2024-05-02", "2024-08-15", "2025-02-10"]),
    "revenue": [90753, 90753, 91402],   # second entry unchanged, third restated
    "version": ["original", "10-Q amendment", "10-K restatement"],
}).sort_values("knowledge_date")

prices = prices.sort_values("date")

# merge_asof on knowledge_date, not fiscal_quarter -- each price date
# gets whichever version of the number actually existed by then
pit = pd.merge_asof(
    prices, fundamentals,
    left_on="date", right_on="knowledge_date",
    by="ticker", direction="backward",
)
# a price on 2024-06-01 gets the ORIGINAL 90753 print, not the restated
# 91402 value that wouldn't exist for another eight months`,
    trap: `Assuming "the vendor's number is the vendor's number" and not asking whether the column represents the original filing or the latest restated value. Restatements are common enough (revenue recognition changes, M&A reclassifications, outright accounting errors) that a static fundamentals join silently mixes lookahead into a meaningful fraction of historical rows, not just a rare edge case.`,
    followUp: `A restatement three years later revises 2021 revenue down by 15% after an accounting issue was discovered. Your point-in-time join correctly uses the original, un-restated number for backtest dates before the discovery -- but should your current live signal, computed today, use the original or the restated 2021 figure as a training input?`,
  },
  {
    id: "qr-pit-20260921-float-shares-lookahead",
    module: "pit",
    title: "Free-float share data arriving weeks late: a lookahead in your cap-weighted universe cutoff",
    difficulty: "hard",
    question: `You compute free-float-adjusted market cap for a cap-weighted universe using the free-float percentage from your vendor's CURRENT snapshot, applied across your whole backtest history. A company did a large secondary offering in 2019 that meaningfully changed its free float, and you're now getting suspiciously good backtest performance around trades sized off that stock's float in the years before 2019. What's wrong, and how do you fix it?`,
    thinking: `This is the same lookahead pattern as using today's sector classification or today's shares outstanding for history, just one hop removed: free float isn't a static company attribute, it's a snapshot that changes with secondaries, buybacks, and insider lockup expirations, and a vendor's "current" field only tells you the LATEST value, with no guarantee it reflects what was true at each historical date. Using a single float percentage across all of history means every trade sized before 2019 is sized using float information that literally did not exist yet -- if the secondary increased float, your pre-2019 backtest is systematically overstating how much liquidity and cap-weight that name should have had, inflating position sizes and capacity estimates for trades that couldn't have actually been sized that way live. The fix is a proper point-in-time float history keyed by effective date, not a single current value, joined with merge_asof so each historical date only sees the float percentage that was actually known and in effect at that time.`,
    answer: `A vendor's "current" free-float field is a single snapshot, not a history -- applying it across all of history means pre-2019 trades get sized using a float percentage that didn't exist until the 2019 secondary changed it, a straightforward lookahead into position sizing and capacity. Fix it by sourcing a point-in-time float history keyed by effective date and joining it with merge_asof so each historical date only sees the float value that was actually in effect then.`,
    python: `import pandas as pd

prices = pd.DataFrame({
    "date": pd.to_datetime(["2018-06-01", "2019-08-01", "2020-01-01"]),
    "shares_out": [100_000_000, 100_000_000, 100_000_000],
})

# point-in-time float history: the 2019 secondary is only effective
# from its actual date forward, not retroactively applied to 2018
float_history = pd.DataFrame({
    "effective_date": pd.to_datetime(["2015-01-01", "2019-07-15"]),
    "float_pct": [0.55, 0.72],   # secondary raised free float
}).sort_values("effective_date")

pit = pd.merge_asof(
    prices.sort_values("date"), float_history,
    left_on="date", right_on="effective_date", direction="backward",
)
pit["free_float_shares"] = pit["shares_out"] * pit["float_pct"]
print(pit[["date", "float_pct", "free_float_shares"]])
# 2018-06-01 correctly gets 0.55, not the post-secondary 0.72`,
    trap: `Treating "free float percentage" as a slow-moving constant not worth point-in-time tracking, the way you might for sector classification. It changes at discrete corporate-action dates (secondaries, buybacks, lockup expirations) just like shares outstanding does, and a single current value silently overstates or understates historical liquidity and cap-weight.`,
    followUp: `Your float history has gaps -- some companies only get a float update from the vendor once a year, not on the actual corporate action date. How does using an annual snapshot as your effective date differ from using the true corporate-action date, and which one does merge_asof direction='backward' actually protect you against?`,
  },
  {
    id: "qr-pit-20260923-daily-snapshot-vendor-intraday-backtest",
    module: "pit",
    title: "A vendor that only snapshots once a day, joined into an intraday backtest",
    difficulty: "hard",
    question: `Your fundamentals vendor publishes one snapshot per data field per calendar day, timestamped at some fixed batch time like 06:00 UTC. You're building an intraday strategy that trades every 30 minutes and wants that day's fundamentals feature at each bar. What's wrong with just forward-filling the daily snapshot across all of that day's intraday bars, and what does "point-in-time" even mean when the source data itself is coarser than your trading frequency?`,
    thinking: `The subtlety is that PIT correctness has two separate axes here, and coarse source data only removes your freedom on one of them. Within a single calendar day, once the 06:00 UTC snapshot has landed, every intraday bar from then until the next day's snapshot legitimately sees the same value -- forward-filling is correct there, not a shortcut, because nothing newer exists yet. The actual bug shows up at the FIRST bar of the day, if that bar's timestamp is before the vendor's batch time in the same timezone: an 04:00 UTC premarket bar joined against "today's" 06:00 UTC snapshot is using data that, as of that bar, has not been published yet -- you'd need YESTERDAY's snapshot for any bar before the batch cutoff, not today's. So the join key can't just be calendar date; it has to be a proper merge_asof on the full timestamp, direction backward, comparing against the snapshot's actual publish timestamp, not its "as-of" date label.`,
    answer: `Forward-filling within a day is fine once the snapshot has actually been published -- the coarse frequency isn't itself the bug. The bug is joining by calendar date instead of by actual publish timestamp: any intraday bar earlier in the day than the vendor's batch time (e.g. a premarket bar before a 06:00 UTC snapshot) must still see YESTERDAY's snapshot, not today's, because today's hasn't landed yet. Use merge_asof with direction="backward" on the true publish timestamp, not the snapshot's as-of date label, so early-day bars correctly fall back to the prior day's value.`,
    python: `import pandas as pd

# fundamentals: one row per day, but tagged with its TRUE publish timestamp
fundamentals = pd.DataFrame({
    "publish_ts": pd.to_datetime(["2026-03-02 06:00", "2026-03-03 06:00"]),
    "book_value": [42.0, 43.5],
}).sort_values("publish_ts")

# intraday bars: note the first bar of 03-03 is PREMARKET, before that day's snapshot
bars = pd.DataFrame({
    "bar_ts": pd.to_datetime([
        "2026-03-02 14:30", "2026-03-02 20:00",
        "2026-03-03 04:00",   # premarket -- before the 06:00 batch
        "2026-03-03 14:30",
    ]),
})

joined = pd.merge_asof(
    bars.sort_values("bar_ts"), fundamentals,
    left_on="bar_ts", right_on="publish_ts", direction="backward",
)
print(joined)
# the 03-03 04:00 bar correctly gets book_value=42.0 (still 03-02's snapshot) --
# a naive date-based join would have wrongly given it 43.5`,
    trap: `Joining on bar_ts.dt.date == fundamentals date instead of a proper merge_asof on real timestamps. It silently hands every bar on a calendar day the SAME value, including bars that occurred before that day's batch actually ran -- a look-ahead that's invisible unless you specifically inspect the premarket bars.`,
    followUp: `The vendor occasionally reruns its batch mid-morning to correct an error from the 06:00 run, republishing a revised value with a new timestamp later the same day. Does your merge_asof setup automatically pick up that correction for bars after the rerun, and is picking it up even the right behavior for a backtest trying to simulate what you'd have known live?`,
  },
  {
    id: "qr-pit-20260924-credit-rating-action-timestamp",
    module: "pit",
    title: "Point-in-time credit ratings: press-release timestamp vs effective timestamp",
    difficulty: "warmup",
    question: `Your credit desk ingests a ratings-history file where each row has a rating, an effective_date, and the bond's CUSIP. You join this to your position history by effective_date to flag any downgrade that happened while you held the position. Backtests show suspiciously good timing on avoiding downgrades right before they happen. What's the likely point-in-time bug?`,
    thinking: `Rating agencies sometimes announce an action publicly on one date but assign it an effective_date that is backdated to when the underlying trigger occurred, or forward-dated to a scheduled implementation date. Either way, effective_date is the agency's own bookkeeping date for the rating, not the timestamp at which the market -- and your desk -- actually learned about it. If you join by effective_date, any row where effective_date precedes the actual announcement timestamp hands your backtest information before it was public, which is exactly why the model looks unrealistically good at dodging downgrades: it isn't predicting them, it's seeing them slightly early. The fix is the same PIT discipline as fundamentals: join on the announcement or publish timestamp, whatever field marks when the information became public, never the agency's own effective_date, unless you've separately confirmed the two always coincide for this feed.`,
    answer: `effective_date is the rating agency's own bookkeeping date for when the action applies, not when it became public -- agencies routinely backdate or forward-date actions relative to their announcement. Joining on effective_date can hand the backtest a downgrade before anyone could have known about it. Join on the actual announcement or publish timestamp instead, and treat effective_date as descriptive metadata, not a safe join key.`,
    python: `import pandas as pd

ratings = pd.DataFrame({
    "cusip": ["037833100", "037833100"],
    "effective_date": pd.to_datetime(["2024-01-10", "2024-02-05"]),
    "announced_at": pd.to_datetime(["2024-01-22", "2024-02-05"]),
    "rating": ["BBB+", "BBB"],
})
# note row 0: effective_date is 12 days before announced_at -- the
# agency backdated the action to when the trigger event occurred

positions = pd.DataFrame({
    "cusip": ["037833100"], "asof_date": pd.to_datetime(["2024-01-15"]),
})

# wrong: joining on effective_date leaks the Jan 22 downgrade into a
# Jan 15 snapshot, a week before it was actually public
wrong = pd.merge_asof(
    positions.sort_values("asof_date"), ratings.sort_values("effective_date"),
    left_on="asof_date", right_on="effective_date", by="cusip",
)

# right: join on the timestamp the information actually became public
right = pd.merge_asof(
    positions.sort_values("asof_date"), ratings.sort_values("announced_at"),
    left_on="asof_date", right_on="announced_at", by="cusip",
)
print(wrong[["asof_date", "rating"]])
print(right[["asof_date", "rating"]])`,
    trap: `Assuming effective_date and announced_at always coincide because they usually do. The dangerous cases are the rare backdated ones, which are exactly invisible in casual spot-checks and exactly what inflates a backtest's apparent skill at dodging downgrades.`,
    followUp: `Your vendor doesn't provide an announced_at field at all, only effective_date. How would you bound the potential lookahead, for example by cross-referencing a news-headline timestamp feed, rather than trusting the file as-is?`,
  },
  {
    id: "qr-pit-20260925-options-chain-survivorship",
    module: "pit",
    title: "Survivorship bias in an options chain snapshot",
    difficulty: "hard",
    question: `You're building a backtest of a covered-call strategy and pull "the AAPL options chain" from your vendor's database for every historical date in your sample, using their live chain endpoint with a date parameter. What's wrong with that data source for a backtest, and how does the failure mode resemble equity survivorship bias but with a wrinkle specific to options?`,
    thinking: `Start from the equity analogy: survivorship bias is a CURRENT snapshot silently omitting anything no longer relevant to today. The options wrinkle is that "no longer relevant to today" is not a rare tail event the way bankruptcy is for equities -- it is the GUARANTEED fate of every single option contract, since every contract expires by design. A live chain endpoint's job is to answer "what strikes and expiries exist right now," and if that same endpoint is queried with a historical date parameter without a genuinely separate expired-contracts data path behind it, there is a real risk it just returns today's live chain regardless of the date argument, or returns sparse-to-nothing for anything that expired years ago. Unlike equity survivorship, which quietly deletes a minority of names, this failure mode is the DEFAULT outcome for essentially the entire historical universe unless the vendor explicitly sells a true historical/expired-contracts product -- so the first question isn't "how do I correct for the bias," it's "does this data source even have the capability to answer a point-in-time query at all."`,
    answer: `Same underlying mechanism as equity survivorship -- a current snapshot silently omits what's no longer relevant today -- but with a wrinkle unique to options: EVERY contract expires by design, so "no longer listed" isn't a rare tail case affecting a few bankrupt names, it's the guaranteed fate of the entire historical chain. A live chain endpoint queried with a past date will often either return today's chain regardless of the date argument, or return sparse-to-nothing, unless the vendor sells a genuinely separate historical/expired-contracts product. Verify that product exists and is actually being queried before trusting any historical options backtest.`,
    python: `import pandas as pd

# simulate the two kinds of vendor endpoint a backtest might accidentally call
LIVE_CHAIN = {"strike": [170, 175, 180], "expiry": ["2026-10-16"] * 3}  # today's chain only

def live_chain_endpoint(as_of_date: str) -> pd.DataFrame:
    # DANGEROUS: accepts a date argument but silently ignores it --
    # many vendor "reference data" APIs behave exactly like this
    return pd.DataFrame(LIVE_CHAIN)

def historical_chain_endpoint(as_of_date: str) -> pd.DataFrame:
    # a genuinely point-in-time product: returns the chain that actually
    # existed as of that date, expired contracts included
    archive = {
        "2024-03-15": {"strike": [140, 145, 150], "expiry": ["2024-04-19"] * 3},
        "2025-06-20": {"strike": [160, 165, 170], "expiry": ["2025-07-18"] * 3},
    }
    return pd.DataFrame(archive.get(as_of_date, {"strike": [], "expiry": []}))

# the bug: querying a live endpoint with a stale date returns a
# PLAUSIBLE-LOOKING result that is silently wrong, not an obvious error
wrong = live_chain_endpoint("2024-03-15")
right = historical_chain_endpoint("2024-03-15")
print(wrong)    # today's strikes -- nothing about them existed in March 2024
print(right)    # the actual March 2024 chain, since expired`,
    trap: `Passing an as_of_date parameter into what is actually a live reference-data query and getting back a non-empty, plausible-looking chain. Many vendor endpoints accept a date argument in their signature without genuinely honoring it for historical lookups, and a plausible wrong answer is far more dangerous here than an obvious empty one -- an empty result at least forces you to investigate.`,
    followUp: `Even with a true historical options database, what does "point-in-time" mean for an option's IMPLIED VOLATILITY field specifically -- is a vendor's historical IV recomputed with today's pricing methodology, or preserved exactly as originally published on that date?`,
  },
  {
    id: "qr-pit-20260926-label-crosses-split",
    module: "pit",
    title: "A forward-return label that spans a stock split",
    difficulty: "hard",
    question: `You're building a 20-day forward-return label for a supervised model: label(t) = price(t+20) / price(t) - 1. One ticker announces and executes a 2-for-1 split partway through that 20-day window. If the pipeline computes the label off the raw, unadjusted price series, what does it produce, and how do you actually fix it?`,
    thinking: `Work out the mechanics first: a 2-for-1 split roughly halves the raw price overnight with zero economic content, so price(t+20)/price(t) on unadjusted prices manufactures a label near -50 percent for a stock that may have done nothing unusual at all -- a fabricated outlier the model will dutifully try to learn from. The instinctive fix, "just use split-adjusted prices," is not quite enough on its own, because this module's whole theme applies here too: the adjustment factor for a FUTURE split is only knowable once the split is announced, so a label constructed as of date t must use whichever adjusted series was actually point-in-time-correct as of t, and it must apply the SAME adjustment factor consistently across the entire t to t+20 window, not patch it in only from the event date forward. The clean way to get this right by construction is to label off a properly maintained back-adjusted total-return series, where every historical price is re-scaled whenever a new corporate action is applied, rather than trying to special-case individual label windows after the fact.`,
    answer: `Off raw unadjusted prices, the label fabricates a return near the negative of the split ratio's effect (roughly -50 percent for a 2-for-1) with zero real economic content behind it. The fix is to compute the label from a properly back-adjusted total-return price series, where the split factor is applied consistently across the WHOLE t-to-t+20 window rather than patched in only after the event -- and to make sure that adjustment was genuinely knowable as of the label's construction date, not silently derived from information only available later.`,
    python: `import pandas as pd

# raw prices: a 2-for-1 split lands on day 10 of a 20-day label window
raw = pd.Series(
    [100.0 + i * 0.3 for i in range(10)] + [(100.0 + 9 * 0.3) / 2 + i * 0.15 for i in range(11)],
    index=pd.date_range("2026-09-01", periods=21, freq="B"),
)

# WRONG: label off raw prices -- the split alone manufactures ~ -50%
label_wrong = raw.iloc[20] / raw.iloc[0] - 1

# RIGHT: back-adjust the WHOLE series by the split factor before labeling,
# so the split cancels out and only the real price drift remains
split_factor = 2.0
split_day = 10
adjusted = raw.copy()
adjusted.iloc[:split_day] = adjusted.iloc[:split_day] / split_factor

label_right = adjusted.iloc[20] / adjusted.iloc[0] - 1

print(round(label_wrong, 4))   # near -0.50 -- almost entirely the split, not real return
print(round(label_right, 4))   # the genuine drift, split effect removed`,
    trap: `Special-casing the label to simply drop or null out any window that crosses a known split event, rather than fixing the adjustment. That silently removes exactly the stocks doing well enough to warrant a split from the training set -- trading one bias (a fabricated -50 percent outlier) for a different, quieter one (systematic exclusion of split-eligible winners).`,
    followUp: `The same mechanics apply to a large special dividend landing inside the label window, just with smaller typical magnitude. Does your total-return adjustment pipeline already handle that case, or does it only correct for splits?`,
  },
  {
    id: "qr-pit-20260927-universe-filter-todays-close",
    module: "pit",
    title: "Building today's tradable universe from today's own close is a lookahead",
    difficulty: "warmup",
    question: `Your universe filter keeps any stock with market cap above 500 million dollars, computed as today's closing price times shares outstanding, and applies that filter to decide which names are eligible to trade TODAY. What is wrong with using today's own close for that decision, and what should the filter use instead?`,
    thinking: `Ask when you would actually be running this filter in live trading: before the market opens, to decide today's tradable universe -- and at that moment, today's closing price does not exist yet, it is roughly seven hours in the future. A backtest that computes today's cap filter from today's own close is quietly assuming knowledge of the full day's price action before the day's trades are placed, which is lookahead bias in its most basic form, just dressed up as a universe-construction step rather than a signal. The fix is mechanical once you see it: the eligibility decision for trading on day t must be based on information available strictly before day t's session starts, so use day t-1's close (yesterday's, the last fully-realized price) to compute market cap and decide membership, then apply that membership to trades executed on day t. It is the exact same shift(1) discipline you apply to a return-predicting feature, just applied to a universe filter instead of a signal.`,
    answer: `Today's own closing price is not known until after today's trading session ends, so filtering today's tradable universe by today's close is lookahead bias -- you are using information from the future relative to the moment the trade decision is made. Compute market cap (and any other filter based on price) using the PRIOR trading day's close, shift(1) style, then apply that as today's eligibility list. The same rule applies to any other same-day price-derived filter, not just market cap.`,
    python: `import pandas as pd

# px: wide close-price panel, date index x ticker.
# shares: wide shares-outstanding panel, same shape.

market_cap = px * shares

# WRONG: filters today's universe using today's own close, which
# isn't actually known until after today's session ends.
wrong_universe = market_cap.ge(500e6)

# RIGHT: shift the market cap forward by one day before applying
# it as today's eligibility mask -- today's tradable universe is
# decided from YESTERDAY's fully-realized close.
eligible_today = market_cap.shift(1).ge(500e6)

# Sanity check worth running on any universe filter: the mask
# used to decide trading on date t must be constructible using
# only data with a timestamp strictly before date t's session.
first_bad_date = eligible_today.index[
    eligible_today.ne(market_cap.ge(500e6)).any(axis=1)
].min()
# a large or frequent mismatch between the shifted and unshifted
# masks is a quick way to see how much the lookahead bug actually
# changes membership -- not just a theoretical concern`,
    trap: `Believing this only matters at the boundary (names hovering right around 500 million) and is therefore a minor rounding issue. It is not bounded that way: on a day with a broad market selloff, using today's own close can flip MANY names below the cap threshold simultaneously in a way the backtest then "knows about" before the trading day it's supposedly deciding for even started -- correlated across the whole universe, not an isolated edge case.`,
    followUp: `Your PM asks why this matters if the filter is only reconstituted monthly rather than checked daily. Does a monthly cadence make the lookahead bug disappear? (No -- it only reduces how OFTEN the bug can bite; on each reconstitution date the same today's-close-vs-yesterday's-close error still applies, it just happens twelve times a year instead of daily.)`,
  },
  {
    id: "qr-pit-20260928-weekend-batch-delay",
    module: "pit",
    title: "Vendor weekend batch jobs: Friday's fundamentals not visible until Monday",
    difficulty: "hard",
    question: `Your fundamentals vendor runs its ingestion batch job only on weekday mornings. A company reports earnings after Friday's close. The vendor's row has knowledge_date = Friday (the date the filing became public), but the row doesn't actually land in your database until Monday morning's batch run -- Saturday and Sunday, nothing updates. Your PIT join uses merge_asof on knowledge_date. What's wrong with that, and how do you fix it?`,
    thinking: `The PIT contract you actually need is "what would a live system running on this exact date have been able to see," and that depends on when the row was AVAILABLE in your own database, not when the underlying fact became true in the world. knowledge_date (Friday) answers the second question -- it's the economic truth date. merge_asof-ing on it silently assumes your database updated continuously, letting a backtest tick dated Saturday or Sunday "see" Friday's earnings, even though a real live system, waiting on Monday's batch, would have shown nothing those two days. The fix is to key the PIT join on a genuinely separate field: an ingestion or load timestamp recorded at the moment the row was WRITTEN, not the fact date -- and if the vendor doesn't supply one, you stamp it yourself at ingestion time and never backfill it to match knowledge_date after the fact.`,
    answer: `knowledge_date records when the fact became true in the world, but the backtest needs when the row became visible in your own system -- and those differ by up to two days here because of the weekend batch gap. merge_asof on knowledge_date lets a Saturday or Sunday backtest date see Friday's earnings that a real live system, waiting on Monday's batch, could not have seen yet. Fix: PIT-join on an ingestion/load timestamp stamped at write time, never the vendor's knowledge_date, and never backfill that timestamp retroactively.`,
    python: `import pandas as pd

# vendor's fact-date field: when the filing became public
earnings = pd.DataFrame({
    "ticker": ["AAPL"],
    "knowledge_date": pd.to_datetime(["2026-09-25"]),  # Friday
    "eps": [1.64],
})
# the vendor batch only runs weekday mornings -- row is WRITTEN Monday,
# even though the fact became true on Friday
earnings["ingested_at"] = pd.to_datetime(["2026-09-28 06:00"])  # Monday AM

signals = pd.DataFrame({
    "ticker": ["AAPL"],
    "asof": pd.to_datetime(["2026-09-27 09:30"]),  # Sunday -- weekend backtest tick
})

# WRONG: merge_asof on knowledge_date lets Sunday "see" Friday's earnings --
# a real live system had nothing in its database that weekend
wrong = pd.merge_asof(
    signals.sort_values("asof"), earnings.sort_values("knowledge_date"),
    left_on="asof", right_on="knowledge_date", by="ticker",
)

# RIGHT: merge_asof on ingested_at -- the row genuinely wasn't there until Monday
right = pd.merge_asof(
    signals.sort_values("asof"), earnings.sort_values("ingested_at"),
    left_on="asof", right_on="ingested_at", by="ticker",
)
# right's eps is NaN for the Sunday tick -- correctly, nothing was visible yet`,
    trap: `Assuming knowledge_date is already a PIT-safe field because it sounds like one. It answers "when did this become true," not "when could my system have known it" -- and the gap between those two questions is exactly where weekend and holiday batch delays live, invisible until you specifically test a backtest date that falls in that gap.`,
    followUp: `Your vendor later switches to a real-time streaming feed with sub-second ingestion. Does the knowledge_date vs ingested_at distinction still matter, or does it collapse once ingestion is effectively instant?`,
  },
  {
    id: "qr-pit-20260929-timezone-earnings-misdate",
    module: "pit",
    title: "Timezone mismatch: an ET-timestamped earnings feed joined against a UTC backtest clock misdates the event by a day",
    difficulty: "core",
    question: `Your earnings-announcement feed timestamps releases in US Eastern time, but your backtest engine's master clock and all your price data run in UTC. A company reports after the close at 4:05pm ET on a Tuesday. Your pipeline naively treats the feed's date string as if it were already a UTC calendar date. What goes wrong, and on which days does it actually bite?`,
    thinking: `4:05pm ET is 8:05pm or 9:05pm UTC depending on the time of year (EST is UTC-5, EDT is UTC-4), so the earnings event still falls on the same UTC calendar date as the ET date here -- this particular example looks safe. The real danger is a release timestamped early or very late in the ET day: a pre-market release at 7:00am ET is 11:00am or 12:00pm UTC, still same day, but a release timestamped close to midnight ET (rare, but some late-reporting names do it) can cross into the next UTC day entirely. The general failure mode is treating a naive local-time date string as if it were already normalized: any pipeline doing string/date comparison instead of actual timezone-aware datetime arithmetic will get the event-to-trading-day mapping wrong exactly on the handful of releases that straddle a UTC midnight boundary -- and those are disproportionately likely to be the ones your BMO/AMC-timing logic most needs to get right.`,
    answer: `Comparing a naive ET date string to a UTC calendar date silently assumes the two timezones share a midnight boundary, which they don't -- a release close to ET midnight can fall on a different UTC calendar date than its ET date suggests. Always convert the feed's timestamp to a real tz-aware datetime, tz_convert it to whatever timezone your backtest clock uses, and derive the calendar date and BMO/AMC bucket from that converted value, never from the vendor's raw date string.`,
    python: `import pandas as pd

earnings = pd.DataFrame({
    "company": ["ACME", "GLOBEX"],
    # vendor gives naive local ET timestamps as strings
    "release_ts_et": ["2026-03-10 16:05:00", "2026-03-10 23:40:00"],
})

# WRONG: treating the date substring as if it's already the UTC date
# naive_utc_date = earnings["release_ts_et"].str[:10]

# RIGHT: localize to ET explicitly, then convert to the backtest's UTC clock
ts_et = pd.to_datetime(earnings["release_ts_et"]).dt.tz_localize(
    "America/New_York"
)
ts_utc = ts_et.dt.tz_convert("UTC")

earnings["utc_date"] = ts_utc.dt.date
earnings["et_date"] = ts_et.dt.date
# GLOBEX's 23:40 ET print (in EDT, UTC-4) becomes 2026-03-11 03:40 UTC --
# a different calendar date than its ET date, exactly the boundary case
# a naive string-date pipeline would silently get wrong
crosses_midnight = earnings["utc_date"] != earnings["et_date"]`,
    trap: `Slicing the first 10 characters of a timestamp string as "the date" instead of doing real timezone conversion -- works for the vast majority of releases that fall safely mid-day in both zones, and then silently misdates the rare late-ET or early-ET print that crosses the UTC midnight boundary.`,
  },
  {
    id: "qr-pit-20260930-vendor-history-endpoint-restated",
    module: "pit",
    title: "A vendor's 'historical' API endpoint silently serves today's restated values, not what was knowable on that date",
    difficulty: "hard",
    question: `Your fundamentals vendor exposes a REST endpoint get_history(ticker, as_of_date) that you call to pull point-in-time data for backtesting. You assume it returns the values that were known as of that historical date. A research teammate notices a backtested trading rule performs suspiciously well right after earnings restatements. What's the likely failure, and how do you verify it?`,
    thinking: `The endpoint's name promises point-in-time behavior, but "as_of_date" is ambiguous between two very different things: "give me the value that was true and known on that date" versus "give me the value FOR that reporting period, using whatever the vendor's database currently holds" -- many vendor APIs implement the second even when the parameter name suggests the first, because maintaining true bitemporal history (value and knowledge-date both preserved across every revision) is expensive and most consumers never notice the difference. If the vendor silently serves the latest restated number for a historical as_of_date, a backtest querying "what was known in March 2025" actually gets a number that wasn't finalized until a restatement months later -- classic lookahead, and it's invisible unless you specifically test a name and date that you know underwent a later restatement. Verification means picking a known restated field/date pair and checking whether the API's returned value matches the originally reported number or the corrected one.`,
    answer: `An endpoint named as_of_date often still serves the vendor's current, latest-revised value for that reporting period rather than a true snapshot of what was knowable on that date -- true point-in-time serving requires the vendor to preserve every historical revision alongside its own knowledge-date, which many APIs don't actually implement despite the parameter name. Verify by picking a field and date you know was later restated, and checking whether the response matches the original figure or the corrected one; if it matches the corrected figure, the endpoint is not safe for backtesting and you need either a true bitemporal vendor product or your own point-in-time snapshot store built by archiving each day's pull.`,
    python: `import pandas as pd

# simulating what a naive vendor API vs a true PIT store each return
# for a field that was restated after its original publication
original_report = {"period": "2025-Q1", "eps": 1.42, "reported_on": "2025-04-15"}
restated_report = {"period": "2025-Q1", "eps": 1.31, "reported_on": "2025-11-02"}

def naive_vendor_api(period: str, as_of_date: str) -> float:
    # BUG: ignores as_of_date entirely, always serves the latest
    # revision it has on file for the period -- exactly why this
    # function name is misleading
    return restated_report["eps"]

def pit_snapshot_store(period: str, as_of_date: str, archive: list) -> float:
    # a real PIT store: only consider revisions whose reported_on
    # is <= as_of_date, then take the most recent of THOSE
    visible = [r for r in archive if r["reported_on"] <= as_of_date]
    return max(visible, key=lambda r: r["reported_on"])["eps"] if visible else None

archive = [original_report, restated_report]

wrong = naive_vendor_api("2025-Q1", as_of_date="2025-06-01")     # 1.31 -- leaked
right = pit_snapshot_store("2025-Q1", as_of_date="2025-06-01", archive=archive)
# 1.42 -- correctly the only value that existed as of June 2025`,
    trap: `Trusting a parameter literally named as_of_date to mean what it sounds like it means. The only reliable check is testing a known-restated field/date pair against the archived original -- a clean backtest with no restated fields in its universe will never expose this bug, which is exactly why it survives into production undetected.`,
  },
  {
    id: "qr-pit-20261001-merge-asof-tolerance-too-wide",
    module: "pit",
    title: "A merge_asof tolerance window set too wide lets a late-arriving but PIT-labeled record leak forward",
    difficulty: "hard",
    question: `You join analyst estimate revisions onto a daily returns panel with pd.merge_asof(returns, revisions, on="date", by="ticker", direction="backward", tolerance=pd.Timedelta("10D")). The revisions table's "date" column is correctly the record's own as-of/effective date, so you believe this is a safe point-in-time join. A backtest using this joined estimate shows an implausibly strong signal. What's the actual failure mode, and is it a timestamp problem or something else?`,
    thinking: `merge_asof with direction="backward" is the right PIT primitive -- for each returns row it finds the most recent revision whose date is less than or equal to that row's date, which is exactly "the latest thing knowable by then." The timestamp itself isn't lying. The problem is the tolerance window: 10 days means a revision dated up to 10 days before a given return date is eligible to match it, and if a vendor's revision records get written to the table with some delay relative to their own as-of date (a common real-world case -- the record claims it was "effective" on day T but didn't actually land in your database until day T+10), a wide tolerance window happily matches it to return dates in between, where that information wasn't actually sitting in your database yet, only in the real world. The as-of date and the vendor's own actual delivery/database-arrival timestamp are two different things, and merge_asof's tolerance only ever reasons about the former -- it has no way to know about the latter unless you separately track and join against it.`,
    answer: `merge_asof's backward direction is correct PIT logic on the as-of date column, but the tolerance window only bounds how far back the AS-OF date can be -- it says nothing about when the record actually arrived in your database. If a vendor backdates revisions (writes a record with as-of date T but delivers it to you on T+10), a tolerance wide enough to span that delay will match the revision to return dates where it genuinely wasn't knowable yet. The fix is to additionally filter or merge on the record's actual ingestion/arrival timestamp, not just its claimed as-of date, and keep the tolerance window tied to a bound you've verified against real vendor delivery lag.`,
    python: `import pandas as pd

returns = pd.DataFrame({
    "ticker": ["AAPL"] * 4,
    "date": pd.to_datetime(["2026-03-01", "2026-03-05", "2026-03-08", "2026-03-12"]),
})

# vendor BACKDATES this revision: as-of date is Mar 2, but it
# wasn't actually written to the database until Mar 11 -- a 9-day
# real delivery lag the "date" column alone doesn't reveal
revisions = pd.DataFrame({
    "ticker": ["AAPL"],
    "date": pd.to_datetime(["2026-03-02"]),       # claimed as-of date
    "db_arrival": pd.to_datetime(["2026-03-11"]),  # when it actually landed
    "estimate": [4.75],
})

# naive merge_asof: tolerance of 10 days matches this revision to
# the Mar 5 and Mar 8 return rows -- but the record didn't exist in
# the database yet on either of those dates. Pure lookahead.
naive = pd.merge_asof(
    returns, revisions, on="date", by="ticker",
    direction="backward", tolerance=pd.Timedelta("10D"),
)

# correct PIT join: a record is only visible on return dates that
# are ALSO on/after its own db_arrival timestamp -- filter per-row
revisions_for_join = revisions.rename(columns={"date": "asof_date"})
safe_rows = []
for _, r in returns.iterrows():
    visible = revisions_for_join[revisions_for_join["db_arrival"] <= r["date"]]
    safe_rows.append(visible["estimate"].iloc[-1] if len(visible) else None)
returns["estimate_safe"] = safe_rows
# only the Mar 12 row (after Mar 11 arrival) actually gets the estimate`,
    trap: `Treating "the join column is correctly named as the record's as-of date" as sufficient proof the join is point-in-time safe. The as-of date governs WHAT the record claims to be true as of, not WHEN you actually learned it -- those only coincide if the vendor has zero delivery lag, which you should verify, not assume.`,
    followUp: `How would you even detect this kind of backdating in a vendor feed without them documenting it? (Compare each record's claimed as-of date against the timestamp of the file or API response batch it arrived in, across your historical archive of raw pulls -- a consistent multi-day gap between as-of date and archive-batch date is the signature, and it's invisible if you only ever keep the latest snapshot rather than archiving every pull.)`,
  },
  {
    id: "qr-pit-20261002-vol-surface-knowledge-timestamp",
    module: "pit",
    title: "A same-day implied vol surface can still be a lookahead if it hasn't landed yet",
    difficulty: "hard",
    question: `You're backtesting an options-based signal that uses the implied volatility surface (IV by strike and expiry) as an input feature. Your vendor provides one vol surface snapshot per day, taken at the 4pm market close. Your signal computation pulls the surface dated to the SAME trading day it fires on, reasoning "it's the day's close, so it's available." Is that actually point-in-time safe, and what's the subtlety?`,
    thinking: `The question that matters is not "what date is this surface labeled" but "at what wall-clock time does this snapshot become knowable to you, and does your signal fire before or after that." A 4pm-close vol surface is a real, tradable observation of that moment -- but it only exists, and is only available to pull, at or after 4pm. If your signal fires intraday, or even fires "that day" in a daily backtest that implicitly assumes decisions happen sometime during the session, using the SAME day's 4pm surface silently assumes you could see the day's own closing vol surface before or during that same day's trading, which you could not have, live. The subtlety compounds for anything derived from the surface: vendor processing/QA time to build an arbitrage-free, smoothed surface after the raw quotes land typically adds hours, so even the same day's post-close surface might not actually be delivered to you until well into the evening or the next morning.`,
    answer: `Not necessarily safe, even though the label date matches. A 4pm-close surface only exists at or after 4pm, so a signal meant to fire intraday or "during" that trading day cannot legitimately see that day's own close-of-day surface -- that's a same-day lookahead disguised by matching labels. The fix mirrors any other PIT join: track the real knowledge timestamp (when the processed surface actually lands, including any vendor compute/QA lag after the raw 4pm quotes), and merge_asof against that timestamp, falling back to the PRIOR day's surface for anything firing before the current day's surface is genuinely available.`,
    python: `import pandas as pd

# vol surfaces: "date" is the snapshot's own as-of date, but "available_ts"
# is when it actually landed in your system -- these are NOT the same instant
surfaces = pd.DataFrame({
    "date":         pd.to_datetime(["2026-03-02", "2026-03-03", "2026-03-04"]),
    "available_ts": pd.to_datetime([
        "2026-03-02 21:15", "2026-03-03 21:30", "2026-03-04 21:05",
    ]),  # vendor QA/compute lag after the 4pm close -- lands that evening
    "atm_iv_30d": [0.22, 0.24, 0.23],
}).sort_values("available_ts")

signals = pd.DataFrame({
    "signal_ts": pd.to_datetime(["2026-03-03 09:35", "2026-03-04 15:50"]),
}).sort_values("signal_ts")

# merge_asof on the REAL knowledge timestamp, not the label date --
# this correctly falls back to the PRIOR day's surface for anything
# firing before today's own surface has actually landed
pit_safe = pd.merge_asof(
    signals, surfaces, left_on="signal_ts", right_on="available_ts",
    direction="backward",
)
# the 09:35 signal on Mar 3 only ever sees Mar 2's surface (landed 21:15
# the prior evening) -- Mar 3's own surface hasn't landed yet`,
    trap: `Joining on the label date alone (date == date) instead of the real knowledge timestamp. It looks correct because the dates "match," but it silently assumes same-day availability of an end-of-day snapshot -- exactly the kind of lookahead that won't show up in a naive backtest, only in a live-vs-backtest performance gap months later.`,
    followUp: `Your vendor later starts delivering a revised, cleaned-up version of each day's surface a week after the fact, used for their own historical archive. What's the risk of accidentally training or scoring against that revised archive instead of the originally-delivered, same-week surfaces? (The revised archive bakes in corrections only knowable a week later, so scoring historical dates against it is the same restated-data lookahead as using revised fundamentals instead of first-reported ones -- always backtest against what was originally delivered, not a later-cleaned archive.)`,
  },
  {
    id: "qr-pit-20261003-fiscal-period-end-vs-filing-date",
    module: "pit",
    title: "Fiscal period end date vs filing date: the classic fundamentals lookahead",
    difficulty: "warmup",
    question: `You're joining quarterly revenue onto daily prices using the fiscal quarter's period-end date as the join key -- e.g. Q2 revenue gets the key 2026-06-30. What's wrong with that for a point-in-time backtest, and what should the join key be instead?`,
    thinking: `Ask the one question that defines point-in-time correctness: on 2026-06-30, did anyone in the market actually know Q2 revenue yet? No -- the quarter had just closed; the company hasn't even finished its own books, let alone filed. Companies typically report results three to six weeks after a quarter ends, so a strategy joined on period-end date is handed Q2's revenue as if it were knowable on the very last day of Q2, weeks before the real announcement. That's a lookahead bias by construction, not an edge case -- it happens on every single row of fundamentals data, which is exactly why it's one of the most common first mistakes: period-end date is the natural, obvious column sitting right there in the vendor file. The correct join key is the actual announcement or filing timestamp -- when the number was PUBLISHED, not the period it describes.`,
    answer: `Period-end date describes what the number is ABOUT, not when anyone could have known it -- revenue is typically not reported until three to six weeks after the quarter closes. Joining on period-end date hands the backtest every quarter's results weeks before they were actually announced, a systematic lookahead on every row of fundamentals data. Fix: join on the actual filing/announcement timestamp (when the number became public), keeping period-end date only as a descriptive label, never as the knowledge timestamp.`,
    python: `import pandas as pd

fundamentals = pd.DataFrame({
    "ticker": ["AAPL", "AAPL"],
    "period_end": pd.to_datetime(["2026-03-31", "2026-06-30"]),   # what the quarter IS
    "filed_at":   pd.to_datetime(["2026-05-01", "2026-07-30"]),   # when it went public
    "revenue": [94.9e9, 96.2e9],
})

prices = pd.DataFrame({
    "ticker": ["AAPL"] * 3,
    "date": pd.to_datetime(["2026-06-30", "2026-07-15", "2026-08-01"]),
    "close": [195.0, 198.0, 201.0],
})

# RIGHT: merge_asof on filed_at -- "latest fundamentals KNOWN as of this date"
right = pd.merge_asof(
    prices.sort_values("date"),
    fundamentals.sort_values("filed_at").rename(columns={"filed_at": "date"}),
    on="date", by="ticker", direction="backward",
)
print(right[["date", "revenue"]])
# 2026-06-30 AND 2026-07-15 correctly see only Q1's revenue --
# Q2's number hasn't been filed yet as of either of those dates

# WRONG (for contrast): a merge_asof keyed on period_end instead of filed_at
# would still hand 2026-07-15 "the latest period that has ended," i.e. Q2 --
# mechanically careful code, semantically the wrong timestamp entirely
wrong_key = pd.merge_asof(
    prices.sort_values("date"),
    fundamentals.sort_values("period_end").rename(columns={"period_end": "date"}),
    on="date", by="ticker", direction="backward",
)
print(wrong_key[["date", "revenue"]])   # Q2 revenue leaks in from 2026-06-30 onward`,
    trap: `Assuming merge_asof alone fixes everything regardless of which date column you feed it. merge_asof only enforces "no row from the future relative to the join key" -- if the key itself is period_end rather than filed_at, you get correctly-mechanically-executed lookahead, which is worse than an obvious bug because the code looks careful.`,
    followUp: `The vendor also ships a "most recently revised" revenue figure for each quarter, updated whenever the company restates. Should a backtest ever use the revised figure, and if it must choose one revenue number per (ticker, as-of-date) pair, which one?`,
  },
  {
    id: "qr-pit-20261004-options-open-interest-reporting-lag",
    module: "pit",
    title: "Options open interest is reported end-of-day T but not available until T+1 morning",
    difficulty: "core",
    question: `You're adding an options open-interest feature (total outstanding contracts per strike) to a signal, joining it onto the underlying's daily bar using the same calendar date. The open-interest number for date T reflects contracts outstanding at the close of day T. Why is a same-date join still a lookahead, and when does that number actually become available to you?`,
    thinking: `Open interest is a settlement-level figure: the exchange (and the OCC for US-listed options) computes it from that day's clearing activity, which only finalizes after the close, and vendors typically don't publish day-T's figure until the morning of T+1. The date stamped on the row ("as of" T) describes what the number measures, not when you could have had it -- exactly the availability-date-vs-effective-date distinction that trips up a lot of PIT joins, just showing up here in an options-specific feed instead of fundamentals. If your backtest joins day-T open interest onto a signal computed using only day-T price data and trades at day-T's close, you've used a number that, in live trading, would not exist yet at that moment.`,
    answer: `Open interest stamped "as of" day T is computed from that day's settlement activity and isn't published by the exchange or OCC until the morning of T+1, so joining it onto day-T's own bar for a same-day signal is a lookahead -- you're using a number that wasn't actually available until the next trading session. Shift the open-interest series forward one day (or merge_asof against its actual publish timestamp) before joining it to any same-day feature.`,
    python: `import pandas as pd

# open_interest's index is the AS-OF date (what it measures), not when it was published
open_interest = pd.Series(
    [48000, 51200, 49800, 53000],
    index=pd.date_range("2026-10-01", periods=4, freq="B"),
    name="open_interest",
)
underlying_close = pd.Series(
    [102.3, 103.1, 101.8, 104.0],
    index=pd.date_range("2026-10-01", periods=4, freq="B"),
    name="close",
)

# WRONG: same-date join pairs day-T open interest with a day-T signal --
# not actually published until T+1 morning
wrong = pd.concat([underlying_close, open_interest], axis=1)

# RIGHT: shift the open-interest series forward one trading day before joining
available_next_day = open_interest.shift(1)
available_next_day.name = "open_interest_available"
correct = pd.concat([underlying_close, available_next_day], axis=1)
print(correct)
# today's close is now only ever paired with YESTERDAY's open interest, which was actually known`,
    trap: `Treating the "date" column on a vendor's options feed as a publish timestamp just because every other feed you've joined uses a date that way. Open interest, like most settlement-derived figures, is dated by what it describes, not by when you could see it.`,
    followUp: `Does the same lag apply to intraday options volume, or is that closer to real-time?`,
  },
  {
    id: "qr-pit-20261005-etl-batch-load-timestamp-overwrite",
    module: "pit",
    title: "A nightly batch ETL job overwrites each record's true arrival time with one shared load timestamp",
    difficulty: "hard",
    question: `Your fundamentals vendor delivers data throughout the day as filings get processed, but your ETL pipeline runs once nightly and stamps every single row it ingests that night with the same load_timestamp (the batch job's run time). You then merge_asof using load_timestamp as the availability column. What's wrong with this, and in which direction does the error run?`,
    thinking: `merge_asof's entire correctness argument rests on the join key genuinely representing "the moment this row became knowable" -- if that's true, backward-matching can never pull in a row from after your decision time. A single shared load_timestamp breaks that assumption in a specific, non-symmetric way: every record that actually became available earlier in the day (say, a filing processed at 9am) gets stamped with the batch's much later run time (say, 11pm), which makes the row look like it arrived later than it actually did. That's the SAFE direction for a backward-asof join -- you're being overly conservative, excluding a row you could have legitimately used -- but it's a silent understatement of your true information set, not a lookahead. The dangerous direction shows up for any record backfilled or corrected under an EARLIER batch timestamp than when it was truly knowable: the shared stamp then UNDERSTATES latency and can leak a correction forward as if it were available earlier than it really was -- a genuine lookahead.`,
    answer: `Collapsing every record's true arrival time to one shared load_timestamp breaks merge_asof's core assumption that the join key means "knowable as of here." If the batch stamp is always later than each record's true availability, you're being conservative (you lose some legitimately usable early-arriving data, but you never leak the future) -- annoying, not dangerous. The real danger is the reverse case: any record backfilled or corrected under an EARLIER batch timestamp than when it was truly knowable creates a genuine lookahead, since merge_asof will treat it as available earlier than it really was. Fix: propagate each record's own vendor-side timestamp through the pipeline, not the ETL job's run time.`,
    python: `import pandas as pd

# vendor's TRUE per-record availability times, spread through the day
true_available = pd.Series(
    pd.to_datetime(["2026-10-04 09:15", "2026-10-04 14:40", "2026-10-04 19:05"]),
    index=["rec1", "rec2", "rec3"],
)

# the ETL job stamps everything it processes with ONE shared batch run time
batch_load_timestamp = pd.Timestamp("2026-10-04 23:00")
load_stamped = pd.Series(batch_load_timestamp, index=true_available.index)

decision_time = pd.Timestamp("2026-10-04 15:00")

# using the shared load_timestamp: every record looks "not yet available" at 15:00,
# even rec1 and rec2, which genuinely were -- conservative, not a leak, but understates
# the information you actually had
print(load_stamped <= decision_time)

# using the TRUE per-record timestamp: correctly shows rec1 and rec2 were available,
# rec3 was not
print(true_available <= decision_time)`,
    trap: `Assuming a single pipeline-level timestamp is "conservative and therefore safe" in every case. It's only safe when the shared stamp is guaranteed to be LATER than every record's true availability; a backfilled correction processed under an earlier batch run breaks that guarantee and turns the same pattern into a genuine lookahead.`,
    followUp: `Your vendor starts sending intraday incremental updates instead of one nightly batch, but the updates still only carry a batch-run id, not a true per-record timestamp. What's the minimum additional piece of metadata you'd need from the vendor to make merge_asof safe again?`,
  },
  {
    id: "qr-pit-20261006-earnings-bmo-amc-timing-ambiguity",
    module: "pit",
    title: "Earnings 'reported on date T' hides whether it was before the open or after the close -- and that decides which day's return it explains",
    difficulty: "core",
    question: `Your earnings calendar feed has one column, report_date, with no time attached. A company reports on report_date = 2026-10-15. If you align the earnings-day return as the close-to-close return ENDING on report_date, you get a strategy test that looks noisy and unprofitable around earnings -- flip to the close-to-close return STARTING on report_date and the same event suddenly shows a strong, consistent reaction. What's going on, and which one is actually point-in-time correct?`,
    thinking: `A single undated-time report_date column conflates two very different real-world events: reporting before market open (BMO), where the market has the whole regular session on report_date to react, versus reporting after market close (AMC), where the market can't react until the NEXT trading day's session. If a company you're testing predominantly reports AMC and you align its reaction to the close-to-close return ENDING on report_date, you're measuring the period before anyone could have known the news -- pure noise, since report_date's own session closed before the news dropped. The correct return window depends on knowing which of BMO or AMC actually happened, not on picking one fixed convention and applying it to every company's every report blindly; a feed that only gives you a date, with no BMO/AMC flag or exact timestamp, is PIT-incomplete for this exact reason, and silently defaulting to one convention will make real reactions on half your sample look like noise.`,
    answer: `A bare report_date hides whether earnings came out before the open (BMO, market reacts same day) or after the close (AMC, market can't react until the next session) -- picking one fixed return-window convention for every report conflates two different real timelines and can make genuine AMC reactions on report_date look like noise if you're measuring the wrong day's return. The correct window depends on knowing BMO vs AMC per report; a feed with only a date and no BMO/AMC flag or exact timestamp is missing exactly the information needed to align reactions correctly.`,
    python: `import pandas as pd

reports = pd.DataFrame({
    "ticker": ["A", "B"],
    "report_date": pd.to_datetime(["2026-10-15", "2026-10-15"]),
    "timing": ["BMO", "AMC"],   # the missing piece a bare date doesn't give you
})
closes = pd.Series(
    {pd.Timestamp("2026-10-14"): 100.0, pd.Timestamp("2026-10-15"): 103.0,
     pd.Timestamp("2026-10-16"): 101.0},
)

def reaction_window(report_date: pd.Timestamp, timing: str) -> tuple:
    if timing == "BMO":
        # market has the WHOLE session on report_date to react
        return (report_date - pd.Timedelta(days=1), report_date)
    # AMC: can't react until the NEXT session
    return (report_date, report_date + pd.Timedelta(days=1))

for _, row in reports.iterrows():
    start, end = reaction_window(row["report_date"], row["timing"])
    ret = closes[end] / closes[start] - 1
    print(row["ticker"], row["timing"], f"{ret:.3%}")
# same report_date, same price series, OPPOSITE correct return window`,
    trap: `Picking one fixed convention (always close-to-close ending on report_date, say) because it's simpler to code, and concluding the earnings reaction "just isn't very predictable" from a sample that's secretly a 50/50 mix of correctly-aligned and completely-misaligned windows.`,
    followUp: `Your vendor adds a BMO/AMC flag, but you discover it's sometimes wrong -- a handful of companies the feed tags AMC that actually reported BMO, confirmed against the actual intraday timestamp of the news release. How would you detect which rows are likely mislabeled using only price data, without an exact news timestamp for every report?`,
  },
  {
    id: "qr-pit-20261007-date-only-timestamp-implicit-midnight",
    module: "pit",
    title: "A date-only fundamentals field secretly means midnight",
    difficulty: "warmup",
    question: `Your fundamentals vendor gives each quarterly filing a single column, report_date, with no time component -- e.g. 2026-07-15. You join it to daily prices with merge_asof(prices, fundamentals, on="date", by="ticker"). What hidden assumption does that join make about WHEN on 2026-07-15 the filing became knowable, and why does it matter?`,
    thinking: `A bare date, once parsed, becomes a Timestamp at 00:00:00 -- the first instant of that day -- regardless of when the filing actually posted. merge_asof then treats "available as of 2026-07-15" as "available from midnight on," the most generous reading possible: it lets that day's own price action see fundamentals a company might not have filed until after the close. The bias always runs one direction -- toward data looking MORE available than it was, never less -- which is exactly the kind of one-sided error that inflates a backtest without looking like a bug. The fix isn't a cleverer join, it's finding the real intraday timestamp (an EDGAR acceptance time, a press-release stamp) and encoding it, or, conservatively, shifting every date-only field forward one full day before joining so same-day fundamentals never touch same-day price.`,
    answer: `Parsing a date-only field makes it midnight of that day, so merge_asof treats the filing as knowable from the very start of 2026-07-15 -- letting that day's price action see fundamentals that may not have actually posted until after the close. The error is one-sided: it only ever makes data look more available than it was, which quietly inflates backtest performance. Either source the real intraday timestamp (EDGAR acceptance time, press-release stamp) or, conservatively, shift date-only fields forward one full day before joining so same-day fundamentals never touch same-day price.`,
    python: `import pandas as pd

fundamentals = pd.DataFrame({
    "ticker": ["ACME"],
    "report_date": pd.to_datetime(["2026-07-15"]),   # date-only -- vendor gives no time
    "eps": [1.42],
})
prices = pd.DataFrame({
    "ticker": ["ACME", "ACME"],
    "date": pd.to_datetime(["2026-07-15", "2026-07-16"]),
    "close": [50.0, 52.0],
})

# parsed report_date is 2026-07-15 00:00:00 -- midnight, the FIRST instant
print(fundamentals["report_date"].iloc[0])

# naive join: lets 2026-07-15's own close use the eps filed that same day,
# even if the filing actually posted at 4:30pm after the market closed
naive = pd.merge_asof(
    prices.sort_values("date"), fundamentals.sort_values("report_date"),
    left_on="date", right_on="report_date", by="ticker",
)

# conservative fix: nothing from a date-only field is usable until the NEXT day
fundamentals_safe = fundamentals.copy()
fundamentals_safe["report_date"] = fundamentals_safe["report_date"] + pd.Timedelta(days=1)
safe = pd.merge_asof(
    prices.sort_values("date"), fundamentals_safe.sort_values("report_date"),
    left_on="date", right_on="report_date", by="ticker",
)
# now 2026-07-15's close sees no eps yet; 2026-07-16's does
print(safe)`,
    trap: `Treating a passing "no lookahead" unit test as proof the join is safe, when the test only checks that data from report_date+1 onward isn't used BEFORE report_date -- it doesn't know the filing might have posted mid-afternoon, not at midnight, so it can't catch the same-day leak at all.`,
    followUp: `You get access to the actual intraday filing timestamp and find most 10-Qs post after 4pm ET, but a few post before the open. How would you set a single reporting-lag rule that's safe for both without needing a per-filing timestamp lookup everywhere downstream?`,
  },
  {
    id: "qr-pit-20261008-merge-asof-allow-exact-matches",
    module: "pit",
    title: "merge_asof's allow_exact_matches: same-timestamp data is not always fair game",
    difficulty: "core",
    question: `You join daily prices to fundamentals with merge_asof(prices, fundamentals, on="date", by="ticker", direction="backward") -- the default allow_exact_matches=True. Your fundamentals feed stamps each filing with its publication DATE only, which is sometimes the same calendar date as the price row you're joining it to. Is that exact-date match always safe, and what does allow_exact_matches actually control?`,
    thinking: `allow_exact_matches controls whether a row where the join keys are EXACTLY equal counts as a valid match, independent of what time of day that date actually represents. With direction="backward" and the default allow_exact_matches=True, a fundamentals row stamped 2026-10-08 is treated as available to a price row ALSO stamped 2026-10-08 -- fine if the filing posted before market open, but a same-day lookahead if it posted after close, which is exactly the date-only-timestamp problem surfacing through a different knob than the one you'd normally think to check. Setting allow_exact_matches=False forces the match to come from a STRICTLY earlier date, which is the conservative-but-safe choice when you lack an intraday timestamp to disambiguate -- it trades a guaranteed one-day-stale join for eliminating the possibility of a same-day leak outright.`,
    answer: `allow_exact_matches decides whether a row whose join key exactly equals the other side's key counts as a valid match, with no awareness of what time of day that date actually represents. With date-only timestamps and direction="backward", the default True lets same-calendar-date fundamentals feed into that same day's price row -- a same-day lookahead if the filing actually posted after that day's close. Setting allow_exact_matches=False is the conservative fix when you lack an intraday timestamp: it forces the match to a strictly earlier date, guaranteeing no same-day leak at the cost of being at least one day stale.`,
    python: `import pandas as pd

fundamentals = pd.DataFrame({
    "ticker": ["ACME"],
    "date": pd.to_datetime(["2026-10-08"]),   # filing actually posted after close this day
    "eps": [1.10],
})
prices = pd.DataFrame({
    "ticker": ["ACME", "ACME"],
    "date": pd.to_datetime(["2026-10-08", "2026-10-09"]),
    "close": [50.0, 51.0],
})

# default allow_exact_matches=True: same-date row counts as a valid backward match
leaky = pd.merge_asof(
    prices.sort_values("date"), fundamentals.sort_values("date"),
    on="date", by="ticker", direction="backward",
)
print(leaky)   # 2026-10-08's own close sees that day's own eps -- possible lookahead

# conservative: require a STRICTLY earlier fundamentals date
safe = pd.merge_asof(
    prices.sort_values("date"), fundamentals.sort_values("date"),
    on="date", by="ticker", direction="backward", allow_exact_matches=False,
)
print(safe)   # 2026-10-08 sees no eps yet; 2026-10-09 is the first row that does`,
    trap: `Assuming direction="backward" alone is the safety mechanism, since "backward" sounds like it already avoids looking forward in time. It does avoid looking at FUTURE rows, but a same-date row isn't future -- it's exactly the ambiguous case that allow_exact_matches is the one actually deciding.`,
    followUp: `If fundamentals instead carried a real intraday timestamp (so you could tell exactly which filings posted pre-open vs post-close on their report date), would you still want allow_exact_matches=False as a blanket rule, or could you safely use True for the pre-open subset?`,
  },
  {
    id: "qr-pit-20261009-fomc-minutes-release-lag",
    module: "pit",
    title: "FOMC minutes are dated by the meeting they describe, not by when they were actually published three weeks later",
    difficulty: "warmup",
    question: `You're building a feature from the tone of FOMC meeting minutes -- say, a simple hawkish/dovish word count -- and your vendor's data table has one column: "meeting_date." You join this feature onto your daily backtest using meeting_date as the timestamp. What's the lookahead here, and how big is the gap?`,
    thinking: `Separate what the document is ABOUT from when the market could actually read it, the same availability-vs-effective-date split that applies to earnings and other scheduled disclosures. The FOMC meeting happens on, say, October 9th, but the minutes from that meeting are a detailed record compiled afterward and only released roughly three weeks later, on a separate, pre-scheduled date -- the meeting date is purely descriptive of WHICH meeting the minutes cover, not a timestamp of availability. A vendor table with only "meeting_date" as its single date column is implicitly handing you the effective date and nothing else, so joining on it backtests a three-week lookahead on every single FOMC cycle: your hawkish/dovish feature would be computed and traded on October 9th using the content of a document that, in reality, nobody could read until roughly October 30th. The fix is the same as anywhere else in this module -- find or derive the true publish timestamp (the Fed publishes a fixed release calendar well in advance) and join on THAT, treating "meeting_date" as metadata describing the event, never as the knowability timestamp.`,
    answer: `The meeting_date column tells you which meeting the minutes describe, not when the market could read them -- FOMC minutes are released roughly three weeks after the meeting itself, on their own separate, pre-announced schedule. Joining a sentiment feature on meeting_date backtests a three-week lookahead every single cycle: the feature would be "known" and traded on the meeting date when it was actually unknowable until the later release date. Join on the true publish timestamp instead, available from the Fed's own release calendar, and treat meeting_date as descriptive metadata only.`,
    python: `import pandas as pd

minutes = pd.DataFrame({
    "meeting_date": pd.to_datetime(["2026-09-17", "2026-10-29"]),
    "hawkish_score": [0.62, 0.71],
})

# the Fed publishes release dates for minutes well in advance --
# roughly three weeks after each meeting, on a fixed schedule
minutes["publish_date"] = minutes["meeting_date"] + pd.Timedelta(days=21)
print(minutes)

daily_index = pd.date_range("2026-09-01", "2026-11-10", freq="D")
backtest = pd.DataFrame(index=daily_index)

# WRONG: join on meeting_date -- the feature appears three weeks early
wrong = backtest.join(
    minutes.set_index("meeting_date")["hawkish_score"], how="left"
).ffill()

# RIGHT: join on publish_date, the date the market actually saw it
right = backtest.join(
    minutes.set_index("publish_date")["hawkish_score"], how="left"
).ffill()

print("Sept 20 sees it already (wrong):", wrong.loc["2026-09-20"].item())
print("Sept 20 correctly still NaN (right):", right.loc["2026-09-20"].isna().item())`,
    trap: `Assuming a vendor's single date column is automatically the availability date because "it's the only date they gave you." A single-date table is the single most common silent lookahead source in this module precisely because the absence of a second, explicit availability column doesn't raise any error -- the join just works, using the wrong date, and the backtest looks great because hawkish language that preceded a known subsequent rate move "predicts" it suspiciously well.`,
    followUp: `The Fed also releases a post-meeting statement on the SAME day as the meeting, unlike the minutes. Does that mean a sentiment feature built from the statement text is PIT-safe to join on meeting_date, with no adjustment needed?`,
  },
  {
    id: "qr-pit-20261010-timestamp-precision-mismatch",
    module: "pit",
    title: "merge_asof across mismatched timestamp precision: second-level vs millisecond-level feeds",
    difficulty: "hard",
    question: `You're joining a news-sentiment feed, timestamped to the second, onto a tick feed timestamped to the millisecond, using merge_asof with direction="backward" to attach "most recent sentiment as of this tick." Two sentiment stories and a tick all land in the same wall-clock second. Walk through what merge_asof actually does here and where the point-in-time risk is.`,
    thinking: `merge_asof compares the raw numeric timestamp values it's given, not "the same second" in any human sense -- if the sentiment feed has been truncated to whole seconds (14:30:05.000) while the tick feed carries true millisecond precision (14:30:05.900), the sentiment event sorts as if it happened at the exact start of that second, i.e. before every tick timestamped later within it. That's a real point-in-time risk running the OPPOSITE direction from the usual lookahead worry: it can make a story look available earlier than it truly was, backward-filling it onto ticks that may actually have preceded the real event. Ask whether the second-level timestamp is a true publish time or just the vendor's reporting resolution -- if it's the latter, you genuinely don't know whether the event preceded or followed ticks within that same second, and merge_asof's backward match will confidently hand you a specific, falsely precise answer.`,
    answer: `merge_asof matches on the raw timestamp values, so a second-truncated sentiment timestamp (14:30:05.000) sorts as earlier than any millisecond tick later in that same second (14:30:05.900), even if the real event happened at 14:30:05.950. That silently lets information look available before it truly was -- a lookahead hiding inside coarser timestamp resolution rather than a schema bug. Fix: require a deliberate buffer before trusting a same-second match, or push for higher-resolution timestamps upstream; never trust a backward match at face value when the two sides' precisions differ by orders of magnitude.`,
    python: `import pandas as pd

ticks = pd.DataFrame({
    "ts": pd.to_datetime(["2026-10-10 14:30:05.100", "2026-10-10 14:30:05.900"]),
    "price": [100.00, 100.05],
})

# vendor only reports sentiment to whole-second resolution -- the TRUE
# event time inside that second is unknown to us
sentiment = pd.DataFrame({
    "ts": pd.to_datetime(["2026-10-10 14:30:05.000"]),
    "score": [0.8],
})

naive = pd.merge_asof(ticks, sentiment, on="ts", direction="backward")
print(naive["score"].tolist())
# [0.8, 0.8] -- BOTH ticks matched, including the one at .100, even though
# the real story could have broken anywhere in that same second, maybe
# after the .100 tick already printed

# defensive fix: require the match be at least one full second old, since
# that's the vendor's actual resolution -- anything closer is unknowable
buffered_ts = ticks["ts"] - pd.Timedelta(seconds=1)
safe = pd.merge_asof(
    ticks.assign(cutoff=buffered_ts), sentiment,
    left_on="cutoff", right_on="ts", direction="backward", suffixes=("", "_sent"),
)
print(safe["score"].tolist())
# [NaN, NaN] -- correctly refuses to claim same-second information was known`,
    trap: `Assuming merge_asof's direction="backward" is inherently "safe" against lookahead because it only looks at or before the match time -- it's safe relative to its OWN timestamp values, but if those values overstate how early the data was knowable, the safety is illusory.`,
    followUp: `The vendor later upgrades to millisecond timestamps, but two years of your backtested history are stuck at second-level. How would you quantify how much of the measured edge from that older period might be this artifact rather than real signal?`,
  },
  {
    id: "qr-pit-20261011-ma-deal-completion-fundamentals-lag",
    module: "pit",
    title: "M&A deal completion date vs when the target's fundamentals actually update in your data",
    difficulty: "warmup",
    question: `Company X announces it's acquiring Company Y, and the deal officially closes (completion date) three months later. Your fundamentals table switches Y's parent/ownership flag to X on the completion date, but Y's own standalone revenue and earnings rows keep appearing in your data, unchanged, for two more quarters after that, because the combined entity's first consolidated filing hasn't happened yet. If a feature depends on "is this a standalone reporting company," what's the PIT risk here, and what should the feature actually check?`,
    thinking: `Separate three distinct dates that a careless feature might conflate: the deal ANNOUNCEMENT date, the legal COMPLETION date (ownership changes hands), and the date the combined entity's financial reporting actually reflects the merger (often a quarter or two later, since consolidating two sets of books takes time). A feature that flips on "parent changed" at completion and expects fundamentals to simultaneously stop or merge is making an assumption about reporting lag that doesn't hold -- the standalone-looking rows after completion aren't stale data by mistake, they're the genuine point-in-time state: Y's standalone financials were real and reported, even though Y was legally owned by X during that period. The PIT-correct feature should check "what financial reporting entity's numbers actually existed as of this date" rather than "who legally owns whom as of this date," since those two questions have different answers for a window of a quarter or two after almost every acquisition.`,
    answer: `Legal ownership (completion date) and financial reporting consolidation (often a quarter or two later) are different events with different dates, and a feature checking "is this standalone" needs to ask which one it actually depends on. The standalone-looking rows after completion aren't a data bug -- they're the genuine point-in-time reporting state, since consolidating two companies' books takes time. Build the feature around what reporting entity's numbers actually existed as of each date, not around the legal ownership flag, or it will either discard real usable data or wrongly expect consolidated figures that don't exist yet.`,
    python: `import pandas as pd

events = pd.DataFrame({
    "event": ["announcement", "completion", "first_consolidated_filing"],
    "date": pd.to_datetime(["2026-04-01", "2026-07-01", "2026-10-15"]),
})
print(events)

# Y's standalone fundamentals rows are genuinely point-in-time correct
# for any date BEFORE the consolidated filing, even after legal completion
fundamentals_y = pd.DataFrame({
    "report_date": pd.to_datetime(["2026-06-30", "2026-09-30"]),
    "revenue": [120.0, 118.0],   # still standalone Y numbers, both AFTER completion
})

consolidation_date = events.loc[events["event"] == "first_consolidated_filing", "date"].item()

# WRONG: a feature that treats ownership-change as reporting-change
# would have dropped Y's 2026-09-30 row entirely, losing real PIT data
still_standalone = fundamentals_y["report_date"] < consolidation_date
print(fundamentals_y[still_standalone])   # both rows are legitimately usable`,
    trap: `Writing the feature as "if ownership changed, treat as consolidated" immediately at the completion date. That silently discards genuinely available standalone data for the gap quarter(s), or worse, has downstream code look for a consolidated row that doesn't exist yet and backfill something that was never actually reported.`,
  },
  {
    id: "qr-pit-20261012-backfilled-field-todays-definition",
    module: "pit",
    title: "A vendor backfills a brand-new field using today's methodology, then stamps it onto past report dates",
    difficulty: "hard",
    question: `Your fundamentals vendor emails you: starting this quarter, they're adding a new field, adjusted_ebitda, and as a courtesy they've backfilled it for the last 10 years of history using their current methodology. You join it onto your existing point-in-time fundamentals table by report date like everything else. What's wrong with treating this backfilled history as point-in-time?`,
    thinking: `Every other field in your PIT table has an availability date because it was actually published and captured at that moment in history -- this one wasn't. The vendor computed it using TODAY's methodology and TODAY's restated inputs, then stamped it onto historical report dates it never actually existed on; no analyst or trading desk could have known this number ten years ago because it did not exist ten years ago. Joining it in next to genuinely point-in-time fields under the same report-date key makes it visually indistinguishable from data that really was knowable at the time, so any backtest using it is quietly handed a decade of future-methodology foresight dressed up as history. The fix isn't to throw the field away -- it's useful for research -- but to tag it with its TRUE availability date, the quarter the vendor actually published it, and keep it out of any PIT-joined feature set that claims to reconstruct what was knowable at each historical date.`,
    answer: `The backfilled values were computed with today's methodology and stamped onto past report dates they never existed on -- nobody could have known this field ten years ago because it didn't exist. Joining it on report date next to genuinely point-in-time fields disguises decade-old foresight as history. Tag it with its real availability date, the quarter the vendor actually published it, and keep the backfilled portion out of any feature set claiming to be point-in-time, even though it's fine to use for non-PIT research.`,
    python: `import pandas as pd

fundamentals = pd.DataFrame({
    "report_date": pd.to_datetime(["2016-09-30", "2021-09-30", "2026-09-30"]),
    "adjusted_ebitda": [120.0, 210.0, 340.0],   # all computed with TODAY's methodology
})

# the field's TRUE availability date is when the vendor actually published it,
# not the historical report_date it was retroactively attached to
fundamentals["available_date"] = pd.Timestamp("2026-10-12")   # this quarter, for every row

# a genuinely point-in-time field, by contrast, has a real per-row availability date
fundamentals["net_income_available_date"] = fundamentals["report_date"] + pd.Timedelta(days=45)

# a PIT-safe merge_asof must use each field's OWN availability date --
# never report_date -- or adjusted_ebitda leaks a decade of hindsight
is_pit_safe_for_backtest = fundamentals["available_date"] <= fundamentals["report_date"]
print(is_pit_safe_for_backtest)   # all False -- none of this history was knowable at the time`,
    trap: `Assuming a field is point-in-time simply because it sits in your PIT-structured fundamentals table with a report_date, without checking whether it was actually published near that report_date or dumped in wholesale as a backfill.`,
    followUp: `The vendor backfills a SECOND field the same way, but this one is a straightforward recombination of fields you already had correctly PIT-tagged (e.g. ebitda = revenue - opex, both already correct). Is it safe to treat that derived field as PIT after all, and why might your answer differ from the adjusted_ebitda case?`,
  },
  {
    id: "qr-pit-20261013-irregular-latency-altdata-lag",
    module: "pit",
    title: "Point-in-time lag for alt-data with irregular arrival latency, not a fixed T+1",
    difficulty: "core",
    question: `You have a satellite-imagery signal (estimated retail foot traffic per store) where the vendor's processing pipeline takes anywhere from 2 to 11 days after the image date to deliver a value, depending on cloud cover and processing backlog. Your PIT framework assumes a fixed lag per field. How do you handle this signal correctly?`,
    thinking: `A fixed-lag assumption (shift by N days) is really a statement that the field's availability date is a deterministic function of its observation date, which is true for most fundamentals (quarterly report, filed X days later, every time) but false here by construction -- the lag itself is a random variable correlated with conditions you may not observe until after the fact. The right fix isn't to pick a conservative worst-case lag (11 days) for every row, because that throws away real, legitimately-available information on the days delivery was fast; it's to use the vendor's actual delivery/ingestion timestamp as the per-row availability date in a merge_asof, rather than a lag computed from the image date. That makes PIT correctness per-record instead of per-field, matching how the data actually arrived, and it also correctly produces no value at all for a backtest date before any delivery timestamp exists, which a fixed shift would otherwise fill in too early.`,
    answer: `Treat the vendor's own ingestion/delivery timestamp as this field's availability date and merge_asof against that, per record, instead of applying one fixed shift to every row from the image date. A fixed worst-case lag either wastes real early availability on fast-processed images or, if too short, leaks data that hadn't arrived yet on slow ones. Per-row availability dates make PIT correctness match how the vendor actually delivered the data.`,
    python: `import pandas as pd

imagery = pd.DataFrame({
    "image_date": pd.to_datetime(["2026-10-01", "2026-10-02", "2026-10-03"]),
    "delivered_at": pd.to_datetime(["2026-10-03", "2026-10-13", "2026-10-06"]),  # 2, 11, 3 day lags
    "foot_traffic_z": [0.4, -0.2, 0.9],
})
backtest_dates = pd.DataFrame({"asof": pd.to_datetime(["2026-10-05", "2026-10-07", "2026-10-13"])})

# merge on the VENDOR's own delivery timestamp -- not a fixed shift off image_date
pit_merged = pd.merge_asof(
    backtest_dates.sort_values("asof"),
    imagery.sort_values("delivered_at"),
    left_on="asof",
    right_on="delivered_at",
    direction="backward",
)
print(pit_merged)  # 2026-10-05 only sees the fast (2-day) image; the slow 11-day one isn't visible until 10-13`,
    trap: `Applying a single fixed shift (e.g. always lag by 5 days, "the average case") to the whole field. On fast-delivery days it needlessly discards already-available signal; on slow-delivery days it leaks a value that genuinely hadn't arrived yet -- and the second failure is the dangerous one, since it inflates backtested performance with information you never actually had.`,
    followUp: `The vendor occasionally REVISES an already-delivered image's estimate days later after reprocessing with a better cloud-removal model. Does your merge_asof-on-delivery-timestamp approach already handle that correctly, or does it need something more?`,
  },
  {
    id: "qr-pit-20261014-feature-store-cache-collision",
    module: "pit",
    title: "A feature store's cache key collision serves yesterday's point-in-time snapshot for today's query",
    difficulty: "hard",
    question: `Your firm's feature store caches expensive point-in-time feature computations keyed by (ticker, feature_name, as_of_date) so a backtest re-run doesn't recompute everything from scratch. One day a researcher notices a feature's value for a given as_of_date silently changed between two runs a week apart, even though no new data should have arrived for that historical date. How could a cache even produce a DIFFERENT answer for the same point-in-time key, and what does that imply about trusting the cache at all?`,
    thinking: `A cache keyed on (ticker, feature_name, as_of_date) is implicitly promising that the inputs available "as of" that date are fixed forever -- but that's only true if the underlying source data is genuinely immutable once ingested, and in practice it often isn't: a vendor restatement, a bug-fixed re-ingestion, or a corrected corporate-action adjustment can all retroactively change what "as of 2024-03-01" means in the source tables without changing the cache key at all. If the cache doesn't version its key on a snapshot or data-vintage ID -- just the logical as_of_date -- then a stale cached value and a freshly recomputed one can legitimately disagree, and worse, you can't tell from the cache alone which one reflects which vintage of the underlying data. The deeper implication is that a PIT cache is only as trustworthy as the immutability of what it caches; the fix is to key on (ticker, feature_name, as_of_date, source_data_vintage) or to invalidate and recompute whenever upstream data changes, rather than treating the as_of_date alone as a stable enough identity.`,
    answer: `The cache key only captures the logical as_of_date, not which vintage of the underlying source data was used to compute it -- so if a vendor restates or re-ingests historical data after the fact, a fresh computation for that same as_of_date can legitimately produce a different answer than what's cached, with nothing in the key able to tell you which run used which data. That means a PIT cache is only trustworthy if the underlying source tables are truly immutable; the fix is to add a data-vintage or snapshot ID to the cache key, or to explicitly invalidate cached entries whenever the source they were built from changes.`,
    trap: `Assuming that because a value is "point-in-time" by construction, it must also be immutable and safe to cache indefinitely. Point-in-time describes what the computation was ALLOWED to see at the time; it says nothing about whether the source data feeding that computation is itself stable, and those are two separate guarantees that are easy to conflate.`,
    followUp: `Two researchers on different days got genuinely different backtest results for the exact same strategy and date range, purely because of this caching behavior. How would you even detect that this was the cause, after the fact, if neither run's logs recorded a data-vintage identifier?`,
  },
  {
    id: "qr-pit-20261015-merge-asof-by-key-time-varying-sector",
    module: "pit",
    title: "merge_asof's by= key whose own mapping changes over time",
    difficulty: "hard",
    question: `You compute a sector-neutral feature with merge_asof(..., by="sector") to join each stock's return onto its sector's same-day benchmark return, where "sector" comes from a static ticker-to-sector lookup table you built once at the start of the project. Six months into a 10-year backtest, a stock gets reclassified into a different sector. What breaks, and why doesn't merge_asof's by= parameter catch it?`,
    thinking: `merge_asof's by= parameter only performs an exact match on whatever value you hand it per row, looking for a same-key benchmark row at or before the same date -- it has no concept that the key ITSELF should vary over time. A static lookup table tags every historical row for that ticker with today's sector, so the join dutifully sends ten years of history to the wrong sector benchmark for however long the stock spent in its old sector; this isn't a bug inside merge_asof, it's a point-in-time bug upstream in the mapping you fed it. The fix is to make sector a time-varying field in its own right: join it onto each return row via its own as-of date first, against a sector-history table keyed by ticker and effective_date, producing a date-stamped sector column -- only then is "sector" a safe by= key for the actual sector-neutral merge.`,
    answer: `by= only enforces an exact match on the key's current value per row; it has no idea the key should have a history of its own. A static ticker-to-sector lookup silently tags old rows with today's sector, sending years of history to the wrong benchmark. The fix is to first join a time-varying sector-history table onto each row with its own merge_asof keyed by ticker and effective date, producing a date-stamped sector column, before that becomes a safe by= key for the sector-neutral join.`,
    python: `import pandas as pd

# WRONG: sector_lookup is a single static snapshot -- "today's" sector for every date
sector_lookup = pd.DataFrame({"ticker": ["XYZ"], "sector": ["Technology"]})  # reclassified from Industrials in 2024
returns = pd.DataFrame({
    "date": pd.to_datetime(["2019-06-01", "2024-07-01"]),
    "ticker": ["XYZ", "XYZ"],
    "ret": [0.01, -0.02],
})
wrong = returns.merge(sector_lookup, on="ticker")
print(wrong)  # BOTH rows tagged "Technology" -- the 2019 row should say "Industrials"

# RIGHT: sector itself needs its own effective-date history, joined point-in-time
sector_history = pd.DataFrame({
    "ticker": ["XYZ", "XYZ"],
    "effective_date": pd.to_datetime(["2015-01-01", "2024-03-15"]),
    "sector": ["Industrials", "Technology"],
})
pit_sector = pd.merge_asof(
    returns.sort_values("date"), sector_history.sort_values("effective_date"),
    left_on="date", right_on="effective_date", by="ticker", direction="backward",
)
print(pit_sector[["date", "ticker", "sector"]])
# 2019 row correctly gets "Industrials"; 2024 row gets "Technology"
# only NOW is "sector" a safe by= key for the actual sector-neutral merge_asof`,
    trap: `Treating merge_asof's by= parameter as if it does the point-in-time work for you on whatever column you hand it. by= only enforces an exact match on the key's CURRENT value per row; a static lookup table becomes the PIT bug even though the merge_asof call itself is written correctly.`,
    followUp: `Your sector_history table might itself have an unflagged restatement -- a provider reclassifies 2019's sector retroactively, in today's table, with no record of what it said back when you'd actually have queried it in 2019. How is that the exact same problem one level up, and what would you need to store to fix it?`,
  },
  {
    id: "qr-pit-20261016-merge-asof-direction-nearest-lookahead",
    module: "pit",
    title: "merge_asof's direction= parameter: 'nearest' silently reaches into the future",
    difficulty: "core",
    question: `A teammate's feature pipeline uses pd.merge_asof(prices, fundamentals, on="date", direction="nearest") to attach the closest available fundamentals snapshot to each price date, reasoning that "nearest" just means the best match. What's wrong with that choice for a point-in-time pipeline, and what should it use instead?`,
    thinking: `direction="backward" (the default) only ever matches rows with a timestamp less than or equal to the left key's timestamp -- that constraint IS the entire point-in-time guarantee, nothing more. direction="nearest" instead picks whichever side, before or after, is numerically closer in time, with no concept of causality at all. On any price date where the NEXT fundamentals release happens to land sooner after that date than the LAST release was before it, nearest will attach a value that did not exist yet as of that price date -- a genuine lookahead bug, just one dressed up as "better interpolation accuracy" rather than an obvious bug. The reframe that catches this: point-in-time matching is not an interpolation problem to be solved for numerical closeness, it's an availability constraint, and "nearest" optimizes for the wrong objective entirely.`,
    answer: `direction="backward" only matches rows with a timestamp at or before the left key -- that restriction is exactly the point-in-time guarantee. direction="nearest" instead matches whichever side is numerically closer in time, with no causality constraint, so it will happily attach a fundamentals snapshot published AFTER the price date whenever that snapshot happens to be the closer one -- a real lookahead bug disguised as better interpolation. Use direction="backward" for any causally-constrained join, and reserve "nearest" strictly for non-tradeable, purely descriptive matching.`,
    python: `import pandas as pd

prices = pd.DataFrame({"date": pd.to_datetime(["2026-03-28"])})
fundamentals = pd.DataFrame({
    "date": pd.to_datetime(["2026-02-15", "2026-03-30"]),   # last-before vs next-after
    "eps": [1.10, 1.25],
})

backward = pd.merge_asof(prices, fundamentals, on="date", direction="backward")
nearest = pd.merge_asof(prices, fundamentals, on="date", direction="nearest")

print("backward (PIT-correct):", backward["eps"].iloc[0])   # 1.10 -- only info available on 3/28
print("nearest (lookahead bug):", nearest["eps"].iloc[0])   # 1.25 -- published 2 days LATER
# "nearest" picked Mar 30's EPS because it's numerically 2 days away vs Feb 15's 41 days,
# even though Mar 30's number didn't exist yet as of the Mar 28 price date`,
    trap: `Reading "nearest" as a harmless interpolation convenience because it sounds like it just picks the closest, most relevant row -- there is no causality check in its definition at all, so it reaches forward in time exactly whenever that happens to be numerically closer, with no warning.`,
    followUp: `Switching to direction="backward" fixes this one case, but what tolerance= value (if any) would you add, and what does leaving it unset risk if the fundamentals feed ever has a multi-quarter reporting gap?`,
  },
  {
    id: "qr-pit-20261017-first-print-vs-revised-macro-data",
    module: "pit",
    title: "Nonfarm payrolls get revised twice after the first print -- using today's 'final' number is a lookahead",
    difficulty: "core",
    question: `Your macro signal reacts to the US nonfarm payrolls number on its release date. Your data vendor's history table stores only one value per month: the most recently revised figure. Why does backtesting against that one column overstate the signal's real historical performance, and what do you actually need instead?`,
    thinking: `Nonfarm payrolls (and most headline macro series) get revised twice after their initial release -- once the following month, once the month after that -- and sometimes take big benchmark revisions annually. A vendor's default history table typically stores only the latest known value for each historical month, continuously overwritten as revisions land, because that's the "best estimate of the truth" for most non-trading uses. For a point-in-time backtest, though, that stored value is not what the market saw on the actual release date -- it's a blend of what the market saw PLUS up to two future rounds of information the market didn't have yet. A signal that reacts to "payrolls beat/miss" using the heavily-revised number looks like it's trading on a cleaner, truer signal than it actually had access to historically, which inflates backtested performance versus what was tradeable in real time. The fix is a vintage-aware (ALFRED-style) data source that stores the FIRST print as it was originally released, separately from later revisions, so your point-in-time join picks up exactly what was knowable on that date -- not what later became known.`,
    answer: `Revisions mean the "final" stored number reflects information released months after the original date -- backtesting against it tests a signal on data that was never actually available on that date, overstating historical performance. You need a vintage-aware source, like FRED's ALFRED archive, that preserves the as-originally-released first print separately from later revisions, so a point-in-time join picks up only what was knowable at the time.`,
    python: `import pandas as pd

# ALFRED-style vintage data: each row is what was KNOWN as of a given vintage_date,
# for a given reference month -- NOT a single continuously-revised column
vintages = pd.DataFrame({
    "reference_month": ["2026-01", "2026-01", "2026-01"],
    "vintage_date": pd.to_datetime(["2026-02-06", "2026-03-06", "2026-04-03"]),
    "payrolls_change": [180_000, 165_000, 158_000],   # first print, then 2 revisions
})

signal_date = pd.Timestamp("2026-02-06")   # the day the January number was first released

# point-in-time lookup: the value known AS OF the signal date, not the final value
known_as_of = (
    vintages[vintages["vintage_date"] <= signal_date]
    .sort_values("vintage_date")
    .iloc[-1]["payrolls_change"]
)
print(known_as_of)
# 180000 -- the first print, not the 158000 the series eventually settled on`,
    trap: `Even a vendor table helpfully labeled with a "release_date" column is often still storing the latest-revised value under that date, not the originally-released value -- always check whether the vendor stores vintages (multiple values per reference period) or just overwrites in place, because the column name alone won't tell you.`,
    followUp: `January payrolls' SECOND revision lands on the same calendar day as February's FIRST print. How does that same-day collision affect a merge_asof join keyed only on vintage_date?`,
  },
  {
    id: "qr-pit-20261018-form4-insider-filing-lag",
    module: "pit",
    title: "Form 4 insider filings: transaction date vs SEC filing date, and the disclosure lag between them",
    difficulty: "core",
    question: `You build a signal off insider buying: an executive purchasing shares of their own company. Your data has both a "transaction_date" (when the exec actually bought) and a "filing_date" (when the SEC received the Form 4). Which one do you join your backtest on, and why would using the wrong one overstate the signal's live performance?`,
    thinking: `A Form 4 discloses an insider transaction, but insiders don't have to report it the same day -- under current SEC rules they generally have 2 business days after the transaction to file, and historically (pre-2003) the lag could be weeks. transaction_date tells you WHEN the economic event happened; filing_date tells you when the information became PUBLICLY KNOWABLE. A backtest is only honest if it reacts on or after the date the information was actually available to a trader -- which is filing_date (or more precisely, the SEC's acceptance timestamp on that filing), never transaction_date. Joining on transaction_date effectively assumes you had a 2-business-day head start on every single insider trade, which is exactly the kind of small, boring-looking lookahead that doesn't look like a bug in the code at all -- the columns are both legitimately named and both real dates in the data -- it's purely a matter of picking the wrong one of two equally well-formed date columns.`,
    answer: `Join on filing_date (ideally the SEC's exact acceptance timestamp), never transaction_date -- transaction_date is when the insider traded, filing_date is when that information became public. Reacting on transaction_date assumes you had roughly a 2-business-day head start on every single trade, which silently inflates backtested performance without looking like a bug, since both columns are legitimate, correctly-named dates in the data; the mistake is purely picking the wrong one.`,
    python: `import pandas as pd

form4 = pd.DataFrame({
    "insider": ["CEO_A", "CFO_B"],
    "transaction_date": pd.to_datetime(["2026-02-10", "2026-02-11"]),
    "filing_date": pd.to_datetime(["2026-02-12", "2026-02-18"]),  # note: 1 vs 5 days
})

signal_as_of = pd.Timestamp("2026-02-13")

# WRONG: transaction_date makes both filings look "knowable" by 2/13 --
# but CFO_B's filing hadn't actually been submitted yet at that point
known_by_transaction_date = form4[form4["transaction_date"] <= signal_as_of]

# CORRECT: filing_date reflects what was actually public as of 2/13
known_by_filing_date = form4[form4["filing_date"] <= signal_as_of]

print(len(known_by_transaction_date), len(known_by_filing_date))
# 2 vs 1 -- the transaction-date join wrongly includes a filing that, as of
# 2/13, the market genuinely did not yet know about`,
    trap: `Treating transaction_date as "the real event date" and reflexively joining on it, the way you would for a trade fill -- for a DISCLOSURE-based signal, the only date that matters for a backtest is when the disclosure itself became public, not when the underlying event occurred.`,
    followUp: `The filing_date column itself is populated from when your vendor ingested the filing, which can lag the SEC's own acceptance timestamp by up to a day in their pipeline. Does that make vendor filing_date safe to use directly, or do you need the SEC's own timestamp instead?`,
  },
  {
    id: "qr-pit-20261019-index-addition-announcement-vs-effective-date",
    module: "pit",
    title: "Index addition announcement date vs effective date: which one flips a membership flag",
    difficulty: "core",
    question: `A stock is announced as being added to the S&P 500 after market close on a Thursday, with the addition taking effect before market open the following Monday. You're building a point-in-time feature "is this name currently an S&P 500 member" for a signal that uses index membership. Which date do you use to flip that flag, and what breaks if you get it wrong?`,
    thinking: `There are two genuinely different dates here, and conflating them is the same category of mistake as the Form 4 transaction-date-versus-filing-date trap: the announcement date is when the information became public (index-addition announcements often move the stock immediately, since index funds have to buy), while the effective date is when the stock mechanically becomes a constituent for index-replication purposes. A feature meant to capture "is this currently a constituent" should flip on the effective date, since that's the factual membership state. But if your signal is trying to capture the price impact OF the announcement -- anticipatory buying pressure before passive funds have to rebalance -- you'd want the announcement date instead, because that's when the causal event actually happened. Using the effective date for a signal that's supposed to measure reaction to the announcement moves your signal date LATER than when the move already happened, making the opportunity look like it starts after the market has already priced it in.`,
    answer: `Two different dates serve two different purposes, and conflating them breaks the feature in opposite directions depending on which you need: the announcement date is when the information became public and the price impact typically happens, while the effective date is when the stock mechanically becomes a constituent. A pure membership flag should use the effective date; a signal trying to capture the announcement's price impact needs the announcement date, since the effective date there would place the signal after the move already happened.`,
    python: `import pandas as pd

index_changes = pd.DataFrame({
    "ticker": ["NEWCO"],
    "announcement_date": pd.to_datetime(["2026-04-02"]),  # Thursday after close
    "effective_date": pd.to_datetime(["2026-04-06"]),      # following Monday
})

check_date = pd.Timestamp("2026-04-03")  # the Friday in between

# membership flag: should be True only from the EFFECTIVE date onward
is_member_on_effective = (index_changes["effective_date"] <= check_date).any()
is_member_on_announcement = (index_changes["announcement_date"] <= check_date).any()

print(is_member_on_effective, is_member_on_announcement)
# False, True -- on this Friday, the stock has been ANNOUNCED but is not yet
# mechanically a constituent; a membership flag using announcement_date
# would be wrong for three calendar days`,
    trap: `Assuming "effective date" is always the safer, more conservative choice for any index-related feature -- it's right for a pure membership flag, but it's the LATE date for a signal trying to capture the announcement's own price impact, where using it instead of announcement_date pushes the signal to fire after the move has already happened.`,
    followUp: `Passive index funds don't all rebalance exactly on the effective date -- some trade into the new constituent gradually over the surrounding days to reduce their own market impact. Does that spread-out rebalancing activity change which single date is "the" right one to use, or does it mean no single date fully captures the flow?`,
  },
  {
    id: "qr-pit-20261020-earnings-bmo-amc-reaction-day",
    module: "pit",
    title: "Earnings before-market-open vs after-market-close: which trading session is actually the first reaction day",
    difficulty: "core",
    question: `A company reports earnings "before market open" (BMO) on Tuesday. Another reports "after market close" (AMC) on Tuesday. You're building a signal that reacts to the earnings surprise on the next available trading session. Why can't you treat both companies' "reaction day" the same way just because they both reported on the same calendar date?`,
    thinking: `The entire point of "reaction day" is which trading session the information was first available to trade on -- and BMO versus AMC earnings land on opposite sides of Tuesday's regular session. A BMO report on Tuesday is public before Tuesday's open, so Tuesday itself is the first tradeable reaction session. An AMC report on Tuesday is released after Tuesday's close, so the market can't react until Wednesday's open -- Tuesday's own session already happened before the news existed. Treating "reported Tuesday" as a single rule either gives the AMC company a day's head start it didn't have (a lookahead) or costs the BMO company a day's lag it didn't need. This is conceptually the same category of bug as the Form 4 filing-date issue -- picking the wrong one of two legitimately-dated events -- except here the BMO/AMC flag itself is what has to shift which session counts as day zero.`,
    answer: `BMO and AMC reports land on opposite sides of the same calendar day's trading session, so they need different reaction-day rules even though they share a report date. A BMO report's information is available before that day's open, so that same day is the first tradeable session. An AMC report's information doesn't exist until after that day's close, so the first tradeable session is the NEXT trading day. Using the report date alone, without branching on the BMO/AMC flag, either gives the AMC name a lookahead day it didn't have or costs the BMO name a day it didn't need to lose.`,
    python: `import pandas as pd

earnings = pd.DataFrame({
    "ticker": ["AAA", "BBB"],
    "report_date": pd.to_datetime(["2026-04-14", "2026-04-14"]),
    "timing": ["BMO", "AMC"],   # before market open vs after market close
})

trading_days = pd.bdate_range("2026-04-13", "2026-04-17")

def first_reaction_day(report_date, timing, calendar):
    if timing == "BMO":
        # info is public before this day's open -- this session IS the reaction day
        return report_date if report_date in calendar else calendar[calendar.searchsorted(report_date)]
    # AMC: info doesn't exist until after this day's close -- reaction starts NEXT session
    pos = calendar.searchsorted(report_date, side="right")
    return calendar[pos]

earnings["reaction_day"] = earnings.apply(
    lambda row: first_reaction_day(row["report_date"], row["timing"], trading_days), axis=1
)
print(earnings[["ticker", "timing", "reaction_day"]])
# AAA (BMO) reacts on 2026-04-14 itself; BBB (AMC) doesn't react until 2026-04-15`,
    trap: `Assuming a single "report_date" column is enough to assign a reaction day and ignoring the BMO/AMC flag entirely -- the two reports look identically dated in the raw data, so this bug is invisible unless you specifically check the timing field.`,
    followUp: `A third company reports earnings intraday, during market hours, with no BMO/AMC label at all. Does your reaction-day logic need a third case, and what's the safest default if you can't determine the exact release time?`,
  },
  {
    id: "qr-pit-20261021-merge-asof-tolerance-unit-mismatch",
    module: "pit",
    title: "merge_asof's tolerance argument in the wrong time unit silently drops valid matches instead of raising",
    difficulty: "core",
    question: `You use pd.merge_asof to attach the most recent fundamentals snapshot onto a daily price panel, with tolerance=pd.Timedelta(90) to allow fundamentals up to roughly a quarter old. After running it, most rows that should clearly have a recent match within 90 days come back NaN. What's wrong?`,
    thinking: `pd.Timedelta(90) with no unit defaults to 90 NANOSECONDS, not 90 days, so the tolerance window is effectively zero -- only rows with an exact nanosecond-level timestamp match survive, and every otherwise-valid match within a real 90 days gets silently dropped as "outside tolerance" instead of erroring. This is dangerous specifically because merge_asof never raises when tolerance excludes a row; it just fills NaN for the right-side columns, which looks identical to a genuine data gap or sparse coverage. The fix is to be explicit about units: pd.Timedelta(days=90) or pd.Timedelta("90D"). The broader habit: whenever a bare number goes into a timedelta-like argument, check the library's default unit against your intent, because the failure here isn't a crash -- it's a quiet, entirely plausible-looking wrong answer.`,
    answer: `pd.Timedelta(90) defaults to 90 nanoseconds, not 90 days, so the tolerance window is effectively zero and only an exact nanosecond-level timestamp match survives. merge_asof doesn't error when a match falls outside tolerance -- it fills NaN, which looks identical to a genuine data gap. Fix it by being explicit: pd.Timedelta(days=90) or pd.Timedelta("90D").`,
    python: `import pandas as pd

prices = pd.DataFrame({
    "date": pd.to_datetime(["2026-03-01", "2026-06-15"]),
    "ticker": ["AAA", "AAA"],
})
fundamentals = pd.DataFrame({
    "date": pd.to_datetime(["2026-01-15"]),
    "ticker": ["AAA"],
    "book_value": [500.0],
})

buggy = pd.merge_asof(
    prices, fundamentals, on="date", by="ticker",
    tolerance=pd.Timedelta(90),   # 90 NANOSECONDS -- almost always excludes everything
)
print(buggy["book_value"].tolist())
# [nan, nan] -- looks like "no fundamentals coverage," but it's a unit bug

fixed = pd.merge_asof(
    prices, fundamentals, on="date", by="ticker",
    tolerance=pd.Timedelta(days=90),
)
print(fixed["book_value"].tolist())
# [500.0, nan] -- March 1 is within 90 real days of the Jan 15 snapshot; June isn't`,
    trap: `Seeing the resulting NaNs and concluding "this ticker just has sparse fundamentals coverage" rather than checking the tolerance argument itself -- the bug produces a plausible-looking sparsity pattern, not an error, so it's easy to accept at face value.`,
    followUp: `Your fundamentals timestamps are dates normalized to midnight, and your price panel's timestamps are also midnight-normalized. If a fundamentals report and a price bar land on the EXACT same calendar day, does merge_asof's direction="backward" default correctly avoid using data that wasn't actually public yet that morning?`,
  },
  {
    id: "qr-pit-20261022-naive-less-equal-join-instead-of-merge-asof",
    module: "pit",
    title: "A feature-store join using '<=' instead of merge_asof silently returns ALL historical rows instead of the latest one",
    difficulty: "hard",
    question: `Someone wrote a point-in-time fundamentals join as a merge on ticker plus a filter data['report_date'] <= price['date'], intending to grab the most recently available fundamental for each price date. What actually comes out of that, and why is it so much worse than just "a bit slow"?`,
    thinking: `merge() on ticker alone is a plain key join -- it doesn't know anything about ordering or "closest," so pandas performs the full cartesian join across every (price row, fundamental row) pair that shares a ticker, and only afterward applies the report_date <= date filter. For a stock with, say, 40 quarterly fundamentals over ten years of daily prices, that's 40 matching rows surviving the filter for every single price date, not the one most-recent fundamental you wanted -- your "point-in-time join" just silently turned one row per price date into dozens, and nothing errors because a filtered many-to-many join is a completely valid pandas operation, just not the one you meant. If you don't immediately deduplicate down to the max matching report_date per price date, every downstream aggregation is averaging across stale and current fundamentals simultaneously. merge_asof exists specifically to avoid ever materializing that cartesian explosion: it walks both frames in sorted order and picks exactly one match per left row directly, in O(n log n) instead of materializing O(n*m) rows first and filtering after.`,
    answer: `A plain merge on ticker plus a "<=" filter builds the full cartesian product of every price row against every fundamental row sharing that ticker, then filters -- so instead of one fundamental per price date you get every fundamental ever reported before that date, all surviving as separate rows. Nothing errors, since a many-to-many join with a valid filter is legal pandas, but every downstream aggregation then silently blends stale and current fundamentals together. merge_asof avoids materializing that explosion at all by picking exactly one nearest match per row directly.`,
    python: `import pandas as pd

prices = pd.DataFrame({
    "ticker": ["AAA"] * 3,
    "date": pd.to_datetime(["2026-01-15", "2026-02-15", "2026-03-15"]),
})

fundamentals = pd.DataFrame({
    "ticker": ["AAA"] * 3,
    "report_date": pd.to_datetime(["2025-12-01", "2026-01-01", "2026-02-01"]),
    "book_value": [10.0, 10.5, 11.0],
})

# the naive version: merge on ticker, THEN filter -- builds the cartesian product first
naive = prices.merge(fundamentals, on="ticker")
naive = naive[naive["report_date"] <= naive["date"]]
print(len(naive))   # 6 rows out of 3 price dates -- every date pulled in multiple past reports

# merge_asof: exactly one row per price date, the most recent report at or before it
correct = pd.merge_asof(
    prices.sort_values("date"),
    fundamentals.sort_values("report_date"),
    left_on="date", right_on="report_date", by="ticker", direction="backward",
)
print(len(correct))   # 3 rows -- exactly one fundamental snapshot per price date`,
    trap: `Noticing the row count exploded and "fixing" it with a groupby().last() or a plain sort-and-dedup after the fact, which happens to produce the right answer on small toy data but still ran the full cartesian join to get there -- on a real panel with thousands of tickers and years of quarterly history, that intermediate frame can be too large to even build, well before you get the chance to deduplicate it.`,
    followUp: `If a ticker has two fundamentals reports with the exact same report_date -- a same-day restatement -- does merge_asof's direction='backward' tell you which of the two it picks, or do you need something else to make that deterministic?`,
  },
  {
    id: "qr-pit-20261023-transcript-availability-lag-vs-event-timestamp",
    module: "pit",
    title: "An earnings call's event timestamp is known immediately, but the transcript text your NLP feature actually reads isn't available until hours later",
    difficulty: "core",
    question: `Your data vendor timestamps each earnings call transcript with the call's START time, e.g. 2026-10-23 08:00 ET. The call runs an hour, and transcription plus QA means the actual transcript text isn't posted to your feed until 11:30 ET the same day. If you build a same-day sentiment feature and join it to prices using the call's start timestamp, what's the point-in-time violation, and what timestamp should you actually use instead?`,
    thinking: `PIT discipline is always about what you could have KNOWN and WHEN, not about when the underlying event happened -- those are two different timestamps the moment any processing pipeline sits between the event and your feature. Here, 08:00 is the event timestamp; 11:30 is the availability timestamp, which is the one that actually matters for a backtest. Joining sentiment to the day's open using 08:00 lets your backtest react to a sentiment score 3.5 hours before any real system could have computed it, letting it trade against the 9:30 open on information that, in reality, hadn't landed yet. The general rule for any text or alt-data feature with a processing pipeline: always use the LATER of (event time, ingestion/processing time) as the usable-from timestamp, and check your vendor's schema for a dedicated "available" or "processed" field rather than assuming the one field literally called "timestamp" is the right one to join on.`,
    answer: `The call's 08:00 start time is the event timestamp; the transcript's 11:30 posting time is the availability timestamp, and PIT joins must use the latter -- the later of event time and processing time, not just the event time. Joining sentiment on the 08:00 field lets a backtest react to information 3.5 hours before any real system could have had it, misattributing the morning's price action to a signal that wasn't actually computable yet. Always check whether a vendor's schema has a separate "available" or "processed" timestamp distinct from the event timestamp, and merge_asof on that one.`,
    python: `import pandas as pd

calls = pd.DataFrame({
    "ticker": ["AAA"],
    "event_ts": pd.to_datetime(["2026-10-23 08:00"]),          # when the call started
    "available_ts": pd.to_datetime(["2026-10-23 11:30"]),      # when the transcript was actually postable
    "sentiment": [0.62],
})

bars = pd.DataFrame({
    "ticker": ["AAA", "AAA"],
    "bar_ts": pd.to_datetime(["2026-10-23 09:30", "2026-10-23 12:00"]),
})

# WRONG: joins on the event timestamp -- the 9:30 open bar sees sentiment
# that, in reality, nobody could have computed until 11:30
wrong = pd.merge_asof(
    bars.sort_values("bar_ts"), calls.sort_values("event_ts"),
    left_on="bar_ts", right_on="event_ts", by="ticker", direction="backward",
)
print(wrong[["bar_ts", "sentiment"]])   # 9:30 bar already has sentiment -- a lookahead

# RIGHT: join on the availability timestamp instead
right = pd.merge_asof(
    bars.sort_values("bar_ts"), calls.sort_values("available_ts"),
    left_on="bar_ts", right_on="available_ts", by="ticker", direction="backward",
)
print(right[["bar_ts", "sentiment"]])   # 9:30 bar correctly has no sentiment yet; 12:00 bar does`,
    trap: `Joining on whichever column is literally named "timestamp" in the vendor's schema without checking whether a separate processing or availability timestamp exists -- the field most obviously named for the join is often the wrong one for any data that goes through a pipeline between happening and being usable.`,
    followUp: `If the vendor later backfills a correction to the transcript -- fixing a transcription error two days afterward -- does that create a second PIT issue for a feature value that was already computed and locked into your historical feature store?`,
  },
  {
    id: "qr-pit-20261024-full-day-vwap-snapshotted-eod-joined-intraday",
    module: "pit",
    title: "A full-session VWAP computed once at end-of-day and joined back onto that morning's intraday bars is a lookahead, even though the join timestamp looks intraday",
    difficulty: "hard",
    question: `A vendor sends one row per symbol per day with a "vwap" field and an intraday-looking timestamp of, say, 10:00am. You join it onto your 10:00am bars thinking it's a point-in-time intraday VWAP. What's actually in that field, and what breaks if you trade on it?`,
    thinking: `Volume-weighted average price is, by definition, computed over some window of trades -- and plenty of vendor feeds compute it over the FULL regular session (9:30 to 4:00) but stamp the row with an arbitrary or "convenience" intraday timestamp rather than the window's own true end. If you treat that timestamp as an availability time and join it onto your 10am bar, your feature at 10am secretly contains trades from 3:45pm that haven't happened yet in backtest time. The giveaway is usually that the vwap value is suspiciously STABLE across every intraday timestamp for the same symbol-day -- a true point-in-time VWAP recomputed fresh at each intraday timestamp should visibly evolve bar to bar as new trades arrive; a full-day number joined to multiple timestamps looks identical, or near-identical, at every one of them.`,
    answer: `The vendor's "vwap" is computed over the entire session and the intraday timestamp on the row is just metadata, not an availability time -- so joining it onto a 10am bar leaks the full day's trading, including the afternoon, into a feature your strategy would only have had the first half-hour of data for. Diagnose it by checking whether the value actually changes across timestamps for the same symbol-day: a true point-in-time VWAP moves bar to bar, a full-day number stamped repeatedly does not.`,
    python: `import pandas as pd

# vendor feed: same vwap value repeated at every intraday timestamp for AAA on this day --
# the tell that it's one full-day number, not a running point-in-time calculation
feed = pd.DataFrame({
    "symbol": ["AAA"] * 4,
    "ts": pd.to_datetime(["2026-10-24 10:00", "2026-10-24 11:30", "2026-10-24 13:00", "2026-10-24 15:30"]),
    "vwap": [187.42, 187.42, 187.42, 187.42],   # identical every time -- full-session number, not live
})

# diagnostic: does the value change across the day for the same name?
is_suspiciously_static = feed.groupby("symbol")["vwap"].nunique().eq(1)
print(is_suspiciously_static)   # True for AAA -- strong evidence it's a full-day figure, not PIT

# fix: compute your OWN running VWAP from raw trades up to each bar's own close -- never trust
# a vendor field whose window isn't explicitly documented to end at that timestamp
trades = pd.DataFrame({
    "ts": pd.to_datetime(["2026-10-24 09:31", "2026-10-24 09:45", "2026-10-24 10:00"]),
    "price": [187.10, 187.30, 187.50],
    "size": [500, 300, 200],
})
cum_dollar = (trades["price"] * trades["size"]).cumsum()
cum_size = trades["size"].cumsum()
running_vwap = cum_dollar / cum_size   # a genuinely point-in-time VWAP, usable mid-session
print(running_vwap.round(2).tolist())`,
    trap: `Trusting a vendor field's intraday-looking timestamp as proof it's an intraday, point-in-time calculation -- a timestamp only tells you when the ROW arrived or was written, never what WINDOW the value inside it was computed over.`,
    followUp: `If the vendor documentation genuinely doesn't say what window a field covers, what's a reliable way to reverse-engineer it from the data itself, beyond checking whether the value changes across timestamps?`,
  },
  {
    id: "qr-pit-20261025-series-asof-vs-merge-asof",
    module: "pit",
    title: "Series.asof() vs merge_asof(): when a simple as-of lookup is enough, and when it silently isn't",
    difficulty: "warmup",
    question: `You need the most recently available value of a slowly-updating reference series (say, a risk-free rate) as of each date in your daily panel. A teammate writes a one-liner using Series.asof() instead of reaching for merge_asof(). When is that a fine shortcut, and when does it quietly break?`,
    thinking: `Series.asof() is genuinely just a convenience wrapper that does a backward-looking as-of lookup against a Series' own index for a scalar or array of query dates -- the same logic as merge_asof's default direction="backward", for the single-key, single-series case. It's fine when you have one reference series and one set of lookup dates with no grouping needed. Where it quietly breaks: asof() has no by= equivalent, so it can't do a grouped as-of lookup per ticker or account, and it has no tolerance= parameter, so it will always return SOME past value even if that value is a year stale. The moment you need either grouping or a staleness cutoff, it stops being a shortcut and becomes a silent lookahead-adjacent risk -- not lookahead exactly, but "treating ancient data as current" risk.`,
    answer: `Series.asof() is a fine shortcut for a single reference series against a single set of lookup dates with no grouping needed -- it's the same backward-looking logic as merge_asof's default direction. It breaks down the moment you need a per-group lookup (no by= parameter) or a staleness limit (no tolerance=), since it will happily return an arbitrarily old value rather than NaN, silently treating ancient data as current.`,
    python: `import pandas as pd

rf_rate = pd.Series(
    [0.045, 0.047, 0.046],
    index=pd.to_datetime(["2026-01-15", "2026-03-01", "2026-09-10"]),
)
query_dates = pd.to_datetime(["2026-02-01", "2026-06-01", "2027-01-01"])

# fine for the single-series, no-grouping, no-staleness-limit case
looked_up = rf_rate.asof(query_dates)
print(looked_up.tolist())
# [0.045, 0.047, 0.046] -- the LAST query date gets a rate published 4 months earlier,
# with no warning that it's stale, because asof() has no tolerance parameter

# merge_asof reproduces the same lookup but can ALSO enforce a staleness cutoff
panel = pd.DataFrame({"date": query_dates})
rf_frame = rf_rate.rename("rf_rate").rename_axis("date").reset_index()

merged = pd.merge_asof(
    panel, rf_frame, on="date",
    tolerance=pd.Timedelta(days=90),   # refuse a match older than 90 days
)
print(merged)
# the 2027-01-01 row now comes back NaN instead of silently reusing September's rate`,
    trap: `Trusting that asof() "found a value" as proof the value is still relevant -- unlike merge_asof with a tolerance, asof() has no concept of a match being too stale to use, so a reference series that stopped updating months ago will still return its last value with total confidence.`,
    followUp: `If you need a per-ticker as-of lookup (a different reference value per name, not one shared series), does groupby().apply(lambda g: g.asof(...)) get you there safely, or does it reintroduce its own ordering/index pitfalls?`,
  },
  {
    id: "qr-pit-20261026-overwritten-snapshot",
    module: "pit",
    title: "A vendor overwriting its factor-exposure file in place destroys point-in-time reproducibility",
    difficulty: "hard",
    question: `A factor-exposure vendor refreshes its file every night, overwriting the same path in place rather than writing a new dated file. Three months ago you ran a backtest pulling from that path and got a Sharpe of 1.4. You try to reproduce the exact same run today and get a different number. What's the likely cause, and how do you prevent it going forward?`,
    thinking: `The question to ask immediately is: when you pulled the file three months ago, did you also save a copy of exactly what you pulled, or only a reference to where you pulled it from? If the vendor overwrites the same file path every night, "the file at that path" is not a stable historical artifact -- it is a rolling snapshot of the vendor's current best exposures as of whenever you happen to read it, and the vendor has every incentive to quietly restate, re-run their own model, or fix a bug in that file over time. Pulling it again today gives you today's version of what the vendor believes exposures looked like three months ago, which is a different thing from what you actually trained on three months ago. This is a point-in-time problem one level removed from the usual "use the data you'd have had on that date" discipline -- here even your own past backtest's exact inputs are gone unless you captured them yourself. The fix is to version every ingested snapshot by ingestion date on your own side, immutably, regardless of what the vendor does upstream.`,
    answer: `The vendor file is a rolling overwrite, not a versioned history, so re-pulling it today gives you the vendor's current restated view of three-months-ago exposures, not the actual numbers your backtest trained on back then -- those are gone unless you archived your own copy. Going forward, snapshot every ingested file to immutable, dated storage on ingestion the moment you pull it, so a backtest's exact historical inputs are always reproducible from your own archive, independent of whether the vendor's file changes or disappears later.`,
    python: `import pandas as pd
from pathlib import Path
from datetime import date

def ingest_vendor_snapshot(vendor_df: pd.DataFrame, archive_root: Path, as_of: date) -> Path:
    # WRONG pattern (not shown): overwriting one shared path like archive_root / "exposures.csv"
    # every night -- that destroys the ability to ever reproduce a past run's exact inputs.

    # RIGHT: write an immutable, dated copy the moment you ingest, before any downstream
    # code touches it. The vendor's own file can change or vanish later; this copy won't.
    snapshot_path = archive_root / ("exposures_" + as_of.isoformat() + ".parquet")
    if snapshot_path.exists():
        raise FileExistsError("refusing to overwrite an existing immutable snapshot")
    vendor_df.to_parquet(snapshot_path)
    return snapshot_path

# a backtest should always read from the archive, keyed by the as-of date it needs,
# never from whatever the vendor's live path happens to contain today
def load_snapshot_for_backtest(archive_root: Path, as_of: date) -> pd.DataFrame:
    path = archive_root / ("exposures_" + as_of.isoformat() + ".parquet")
    return pd.read_parquet(path)`,
    trap: `Assuming that because the vendor's data is "point-in-time" in the sense of reflecting what was knowable on a given date, it is also reproducible -- those are different guarantees, and a vendor can satisfy the first while completely failing the second by restating its own file in place.`,
    followUp: `If you discover this three months into live trading, not just backtesting, what does the absence of an immutable snapshot mean for your ability to audit which exact numbers a live trading decision was based on?`,
  },
  {
    id: "qr-pit-20261027-fiscal-period-end-vs-filing-date",
    module: "pit",
    title: "Using a 10-Q's fiscal period-end date instead of its actual filing date as the point-in-time timestamp introduces 30-45 days of lookahead",
    difficulty: "core",
    question: `You're building a point-in-time fundamentals table from quarterly filings. The data has a "period_end" column (e.g., 2024-03-31 for Q1) and a "filed_date" column (e.g., 2024-05-08, when the 10-Q actually hit EDGAR). Which one should control when a feature built from that filing becomes usable in a backtest, and what breaks if you pick wrong?`,
    thinking: `The fiscal period-end date tells you what period the numbers describe, not when anyone could have known them -- a backtest needs the latter. Using period_end as your as-of timestamp means your simulated strategy "knows" Q1 earnings on March 31st, the last day of the quarter, when the filing doesn't actually become public for another five to six weeks. That gap is pure lookahead: free information the live strategy never had. It's a dangerous bug precisely because it isn't an edge case -- it inflates EVERY fundamentals-based feature's backtested performance by a roughly constant amount, compounding across a multi-year backtest into a Sharpe ratio that won't survive going live. The fix: always timestamp PIT fundamentals using filed_date, and join against that column with merge_asof, never period_end.`,
    answer: `Use filed_date, not period_end -- period_end only describes what period the numbers cover, while filed_date is when that information actually became public. Timestamping by period_end lets your backtest "see" a quarter's fundamentals on the last day of that quarter, five to six weeks before the filing existed, which is a systematic lookahead that inflates every fundamentals-based feature's backtested performance by roughly the same amount across the whole history.`,
    python: `import pandas as pd

filings = pd.DataFrame({
    "ticker":     ["AAPL", "AAPL"],
    "period_end": pd.to_datetime(["2024-03-31", "2024-06-30"]),
    "filed_date": pd.to_datetime(["2024-05-08", "2024-08-02"]),  # actual EDGAR date
    "eps":        [1.53, 1.40],
})
prices = pd.DataFrame({
    "ticker": ["AAPL"] * 3,
    "date":   pd.to_datetime(["2024-04-15", "2024-05-10", "2024-07-01"]),
})

# WRONG: joining as-of period_end tells the April 15th row about Q1 EPS,
# six weeks before the 10-Q was actually filed -- a lookahead bug
wrong = pd.merge_asof(prices, filings, left_on="date", right_on="period_end", by="ticker")

# RIGHT: joining as-of filed_date only lets a row see a filing that was
# ALREADY public by that date -- April 15th correctly sees no EPS yet
right = pd.merge_asof(prices, filings, left_on="date", right_on="filed_date", by="ticker")
print(right[["date", "eps"]])
# April 15th: NaN (Q1 10-Q not filed yet) -- May 10th: 1.53 -- July 1st: 1.53 (Q2 not filed yet)`,
    trap: `Assuming filed_date in a vendor feed is itself PIT-clean -- some vendors backfill filed_date retroactively when they reprocess historical data, or use a "data available in our system" timestamp that lags the real EDGAR filing by days. Always spot-check a few samples against SEC EDGAR's own filing index.`,
    followUp: `A company issues a RESTATEMENT of a prior quarter's numbers eighteen months later. How should that restated filing's timestamp be handled in your PIT table without destroying the original quarter's PIT record?`,
  },
  {
    id: "qr-pit-20261028-exdividend-record-date-vs-trade-date-entitlement",
    module: "pit",
    title:
      "Whether a backtested trade is entitled to a dividend depends on the EX-DIVIDEND date against the TRADE date, not the settlement date -- getting this backwards silently credits or strips dividends on the wrong side of a trade",
    difficulty: "hard",
    question: `Your backtest buys a stock the day before its ex-dividend date and sells it three days later. Does that trade earn the dividend? What point-in-time timestamp actually governs the answer, and where do backtests typically get this wrong?`,
    thinking: `The entitlement rule is about the TRADE date relative to the ex-dividend date, not about settlement mechanics: if you own the stock (i.e. you bought it) on the last trading day BEFORE the ex-dividend date, you're entitled to the dividend, even though your trade hasn't settled yet (settlement is T+1 or T+2 depending on the market, purely an operational lag for the cash and shares to actually move). Buying ON or AFTER the ex-dividend date means the seller keeps the dividend, which is exactly why the stock's price mechanically drops by roughly the dividend amount on the ex-date itself -- the dividend has been "detached" from the share. Where backtests typically get this backwards is conflating "did I hold a position through the ex-date, timestamp-wise" with "did settlement complete before the record date," a totally different, later date used only for the company's own bookkeeping of who to mail the check to -- the record date does NOT determine entitlement for someone who just traded the stock; the ex-date, set by the exchange specifically to sit before the record date by enough days to account for settlement lag, is the one that matters for a trader. A price series that's already total-return adjusted has already baked the dividend into historical prices as of the ex-date, so re-adding dividend cash flows on top of an adjusted series double-counts the dividend entirely -- another classic way this goes wrong.`,
    answer: `Entitlement is governed by the ex-dividend date compared to your trade date, not settlement or record date: buying strictly before the ex-date and holding through it earns the dividend; buying on or after it does not, because the price already dropped by roughly the dividend amount on the ex-date. Settlement date (T+1/T+2) is irrelevant to entitlement -- it's purely operational lag for the cash and shares to move. The most common backtest bug is double-counting: adding a dividend cash flow on top of a price series that's already total-return (dividend-adjusted), which credits the same dividend twice.`,
    python: `import pandas as pd

trades = pd.DataFrame({
    "trade_date": pd.to_datetime(["2026-03-10", "2026-03-15"]),
    "side": ["buy", "sell"],
})
ex_div_date = pd.Timestamp("2026-03-12")

# entitlement rule: held a position strictly BEFORE the ex-date -- settlement
# date never enters this comparison at all
bought_before_ex = (trades.loc[trades["side"] == "buy", "trade_date"] < ex_div_date).all()
print(bought_before_ex)
# True -- bought on 3/10, ex-date is 3/12, so this trade IS entitled to the dividend

# the classic double-count bug: check whether the price series you're using is
# already total-return BEFORE adding a separate dividend cash flow on top of it
def is_total_return_adjusted(raw_close: float, adjusted_close: float) -> bool:
    # a total-return series shows a visible downward jump at the ex-date that
    # a raw price series won't -- comparing the two around ex_div_date reveals it
    return abs(raw_close - adjusted_close) > 0.01

print(is_total_return_adjusted(raw_close=100.00, adjusted_close=99.50))
# True -- this series is already dividend-adjusted; adding dividend cash separately double-counts`,
    trap: `Using settlement date (T+1/T+2) or the company's record date as the entitlement cutoff instead of the ex-dividend date -- both are real dates that appear in corporate-action data feeds, which makes it easy to reach for the wrong one and get a plausible-looking but wrong answer.`,
    followUp: `If the backtest instead holds positions through a stock BUYBACK announcement rather than a dividend, is there an analogous "entitlement date" concept, or does a buyback affect every shareholder identically regardless of when they traded?`,
  },
  {
    id: "qr-pit-20261029-staggered-filing-dates-same-fiscal-quarter",
    module: "pit",
    title:
      "Grouping a fundamentals panel by fiscal-period-end alone, without also respecting each company's own filing date, mixes information sets that were never actually simultaneously knowable",
    difficulty: "core",
    question: `You build a cross-sectional value factor "as of" each fiscal quarter-end, using every company's Q1 EPS for that quarter. Company A files its 10-Q eleven days after quarter-end; Company B, in a different industry, files six weeks later. Why is grouping strictly by fiscal-period-end -- rather than by filing date -- a point-in-time problem, even though every number used truly belongs to "Q1"?`,
    thinking: `"Fiscal period end" labels what the numbers describe; "filing date" labels when that information actually became public and tradeable on -- a PIT-correct research design must key on the second axis, not the first, because a backtest simulates what you could have known and acted on at a given moment, not what the numbers conceptually describe. Filtering fiscal_period_end == "2026-03-31" and treating that whole cross-section as available "as of" quarter-end implicitly assumes Company A's Q1 numbers (filed day 11) and Company B's Q1 numbers (filed day 42) were both knowable on the same date, when anyone trading Company B on day 11 literally could not have seen those Q1 numbers yet -- they'd still be looking at Company B's PRIOR quarter. This single-date-per-quarter simplification is a lookahead concentrated exactly in the slowest-reporting names, since it uses their numbers before those numbers existed in the real world. The fix is a merge_asof keyed on each company's own filing date, so a slow filer correctly keeps showing its prior quarter's fundamentals until its own, later, actual filing date arrives.`,
    answer: `Fiscal-period-end describes what the numbers are about; filing date describes when they actually became public, and only the second one determines what was truly knowable at a given point in calendar time. Treating every company's "Q1" cross-section as simultaneously available as of quarter-end gives a fast filer and a slow filer the same effective information date, which means the backtest uses the slow filer's Q1 numbers before they existed in the real world -- a lookahead concentrated in exactly the slowest-reporting names. The fix is a merge_asof on each company's own filing date, so a company keeps showing its prior quarter's fundamentals until its own later filing actually lands.`,
    python: `import pandas as pd

fundamentals = pd.DataFrame({
    "ticker": ["A", "A", "B", "B"],
    "fiscal_period_end": pd.to_datetime(
        ["2026-03-31", "2025-12-31", "2026-03-31", "2025-12-31"]
    ),
    "filed_date": pd.to_datetime(
        ["2026-04-11", "2026-01-15", "2026-05-12", "2026-02-10"]
    ),
    "eps": [1.10, 0.95, 2.40, 2.10],
})

as_of = pd.Timestamp("2026-04-20")

# WRONG: filter by fiscal period alone -- assumes both companies' Q1 numbers
# were equally knowable on the same single date
wrong = fundamentals[fundamentals["fiscal_period_end"] == "2026-03-31"]
print(wrong[["ticker", "eps"]])
# B's Q1 (filed May 12) is included even though 2026-04-20 is still BEFORE that filing

# RIGHT: as-of join on filing date -- each ticker shows whatever was its
# most recently FILED number as of the backtest date, not its latest fiscal period
right = pd.merge_asof(
    pd.DataFrame({"ticker": ["A", "B"], "as_of": [as_of, as_of]}).sort_values("as_of"),
    fundamentals.sort_values("filed_date"),
    left_on="as_of", right_on="filed_date", by="ticker",
)
print(right[["ticker", "eps", "filed_date"]])
# A correctly shows its Q1 EPS (filed 4/11, before 4/20)
# B correctly STILL shows its prior-quarter EPS 2.10 -- Q1 (filed 5/12) hasn't happened yet`,
    trap: `Assuming that because every number used is "real" (no vendor restatement, no fabricated data), the panel must be point-in-time clean -- a panel can use entirely accurate numbers and still be a lookahead, purely from grouping by the wrong date axis.`,
    followUp: `If you instead keyed the join on fiscal-period-end but added a UNIFORM lag (e.g., "assume every company reports 45 days after quarter-end") to approximate the real filing date without storing it explicitly, would that fix the bug, make it worse for fast filers, or just move the bias around?`,
  },
  {
    id: "qr-pit-20261030-shift-across-ticker-boundary-without-groupby",
    module: "pit",
    title:
      "A panel-wide .shift(1) leaks another ticker's value as 'yesterday' at every ticker boundary if the frame isn't grouped first",
    difficulty: "warmup",
    question: `You have a long panel with columns (date, ticker, close), sorted by date then ticker, and you write df["prev_close"] = df["close"].shift(1) to build a lagged feature. For most rows this is fine. At specific rows it's not just wrong, it's a point-in-time violation. Which rows, and why is this a PIT bug and not just an off-by-one?`,
    thinking: `shift(1) is a purely positional operation -- it has no idea what a "ticker" is, it just moves every value down one row in whatever order the frame happens to be in. Sorted by (date, ticker), the row immediately above the FIRST row of ticker B's data is the LAST row of ticker A's data for that same date. So "prev_close" for ticker B's first observation each day is actually ticker A's close from the SAME day, not B's own close from yesterday. This is worse than a generic bug because it's specifically a look-sideways violation of point-in-time discipline: you're handing the model information from a different, unrelated entity's same-day observation disguised as "yesterday's price," which is both wrong and, because it's correlated with same-day market-wide moves, exactly the kind of leak that makes a backtest look better than it should without being an obvious lookahead into the FUTURE. The fix is trivial once you see it: group by ticker before shifting, so the operation only ever looks backward within one entity's own timeline, with a real NaN at each entity's true first row rather than a borrowed value from its neighbor.`,
    answer: `Every ticker's FIRST row in the sorted panel gets corrupted: shift(1) is purely positional, so it pulls whatever value sits one row above regardless of which ticker that belongs to, and at a ticker boundary that's a different company's same-day close, not yesterday's. It's a point-in-time bug, not just an off-by-one, because it leaks a same-day cross-sectional value in as if it were a lagged time-series value -- correlated with market-wide moves in a way that can inflate backtest performance. Fix by shifting within groupby("ticker") so each entity's timeline is lagged independently and its true first row is NaN.`,
    python: `import pandas as pd

panel = pd.DataFrame({
    "ticker": ["A", "A", "B", "B"],
    "date": ["2026-01-02", "2026-01-05", "2026-01-02", "2026-01-05"],
    "close": [100.0, 101.0, 50.0, 49.5],
})

# WRONG: positional shift ignores ticker boundaries entirely
panel["prev_close_bad"] = panel["close"].shift(1)
print(panel[["ticker", "date", "close", "prev_close_bad"]])
# B's first row (2026-01-02) shows prev_close_bad = 101.0 -- that's A's
# SAME-DAY close, not B's own prior value; a same-day cross-ticker leak

# RIGHT: shift within each ticker's own timeline
panel["prev_close"] = panel.groupby("ticker")["close"].shift(1)
print(panel[["ticker", "date", "close", "prev_close"]])
# B's first row is correctly NaN -- there is no "yesterday" for B yet`,
    trap: `Testing a panel-wide shift on a single ticker's slice during development, where it looks perfectly correct, and only hitting the boundary bug once the full multi-ticker panel is assembled -- by then it's easy to mistake the resulting NaN-free "clean" first rows as a sign the pipeline is working, when a correct version would show NaN there instead.`,
    followUp: `If the panel were instead sorted by (ticker, date) rather than (date, ticker), would the plain .shift(1) bug disappear entirely, or would a different, subtler version of the same mistake still be possible?`,
  },
  {
    id: "qr-pit-20261031-benchmark-index-level-restated-after-constituent-price-fix",
    module: "pit",
    title: "A benchmark provider restates yesterday's index level after correcting one constituent's price",
    difficulty: "core",
    question: `You compute daily active return as your portfolio's return minus the benchmark index's return, pulled fresh each morning from the index provider's API. Three weeks later you notice last month's active-return numbers in your tearsheet have quietly changed from what you reported in real time, even though you never touched your own portfolio data. What's going on, and what does it mean for any backtest that re-pulls benchmark levels on demand?`,
    thinking: `Index providers aren't immune to the same restatement problem as single-stock vendors -- if one constituent's closing price gets corrected (a bad print, a late dividend adjustment, a data error) after the index level for that day was already published, the provider recalculates and republishes a revised historical index level, exactly like a company restating a prior quarter's earnings. If your pipeline re-pulls "the index level as of date X" every time it runs rather than storing the value AS IT WAS reported on date X, you get a moving target: today's backtest run uses today's (possibly revised) index history, not the index history you'd actually have seen if you'd been trading live on that date. This is the same point-in-time discipline you'd apply to a single stock's restated fundamentals, just one level up -- the benchmark itself needs a knowledge-date stamp, not just the constituents feeding into it.`,
    answer: `A benchmark provider corrected one constituent's price after first publishing an index level, then republished a revised historical index value for that day -- the same kind of restatement a single stock's fundamentals go through, just rolled up into the index. If your pipeline re-pulls "the index level as of date X" on demand rather than storing the AS-REPORTED value from date X, every backtest re-run silently uses revised history instead of what was actually knowable at the time, corrupting point-in-time comparisons exactly like using restated fundamentals would.`,
    python: `import pandas as pd

# what you SAW in real time on each date (first-published index level)
first_published = pd.Series(
    {"2026-10-01": 4500.0, "2026-10-02": 4512.3, "2026-10-03": 4498.7}
)

# what the provider's API returns TODAY, after a later correction to 10-02
revised_today = pd.Series(
    {"2026-10-01": 4500.0, "2026-10-02": 4509.1, "2026-10-03": 4498.7}
)

# a backtest that re-pulls "as of" levels on every run silently picks up the revision
active_return_realtime = first_published.pct_change()
active_return_rerun = revised_today.pct_change()
print(active_return_realtime.loc["2026-10-02":])
print(active_return_rerun.loc["2026-10-02":])
# the 10-02 return differs between the two -- only the FIRST series matches what you actually traded against

# the fix: snapshot and store the index level the day it's first published, don't re-fetch it later
snapshot_store = {}
snapshot_store["2026-10-02"] = first_published["2026-10-02"]`,
    trap: `Assuming an index level, unlike a single stock's fundamentals, is "just arithmetic on public prices" and therefore immune to restatement -- the arithmetic is simple, but the inputs to it get corrected after the fact just like any other vendor data.`,
    followUp: `If you can't get the provider to give you historical as-reported snapshots, how would you reconstruct an approximation of what the index level looked like in real time using only data you store yourself going forward?`,
  },
  {
    id: "qr-pit-20261101-merger-arb-deal-terms-amended",
    module: "pit",
    title: "Merger-arb deal terms amended mid-deal: using today's final terms is a lookahead",
    difficulty: "hard",
    question: `You're backtesting a merger-arbitrage strategy that trades the spread between a target's price and the deal consideration (cash and/or acquirer shares per target share). Your deal database stores one row per deal with the FINAL, completed terms. Many deals get amended mid-process -- a bump in the cash component, a changed exchange ratio, a collar renegotiated under a financing shortfall. What's wrong with joining your spread calculation against that one-row-per-deal table, and how do you fix it?`,
    thinking: `The spread you'd actually have traded on any given day is a function of the terms that were PUBLICLY KNOWN on that day, not the terms that eventually closed -- so a one-row "final terms" table is itself a point-in-time violation, structurally identical to using a company's final restated earnings instead of what was first reported, just dressed in M&A language. Before an amendment, the market was pricing the ORIGINAL consideration plus deal-break risk, and your spread calculation needs to match that or you'll compute a spread that was never actually observable: too wide if the final terms turned out better than original, too narrow if terms got cut. The fix mirrors every other PIT fix in this module: store deal terms as a TIME SERIES keyed by effective date, and merge_asof your daily spread calculation against the terms in effect on or before that trading day, never against the deal's eventual final state.`,
    answer: `A single "final terms" row is itself a lookahead -- the market before an amendment was pricing the original consideration, not what the deal eventually settled at, so computing the spread against final terms produces a spread that was never actually tradeable on those earlier days. Store deal terms as a dated time series (one row per amendment, keyed by its effective date) and merge_asof your daily spread calculation against the terms in effect on or before that date, exactly like any other point-in-time fundamentals join.`,
    python: `import pandas as pd

# one row per amendment, not one row per deal -- the PIT-correct shape
deal_terms = pd.DataFrame({
    "deal_id": ["D1", "D1"],
    "effective_date": pd.to_datetime(["2024-01-05", "2024-03-18"]),
    "cash_per_share": [40.00, 44.00],   # bumped mid-deal
}).sort_values("effective_date")

target_prices = pd.DataFrame({
    "deal_id": ["D1", "D1", "D1"],
    "date": pd.to_datetime(["2024-01-10", "2024-02-20", "2024-04-01"]),
    "target_close": [38.50, 39.10, 43.80],
})

# merge_asof: each price row gets the terms EFFECTIVE AS OF that date, never later ones
spread_df = pd.merge_asof(
    target_prices.sort_values("date"),
    deal_terms,
    left_on="date", right_on="effective_date",
    by="deal_id", direction="backward",   # only terms known on or before this date
)
spread_df["spread"] = spread_df["cash_per_share"] - spread_df["target_close"]
print(spread_df)
# Jan 10 and Feb 20 price against the original $40 terms; only Apr 1 sees the $44 bump`,
    trap: `Joining on deal_id alone against a "current state" deals table (common when the deal database is a live operational system, not a research-friendly history) -- every historical date silently inherits whatever the LATEST terms happen to be today, retroactively rewriting the spread for every day before every amendment.`,
    followUp: `A deal can also be terminated, with the target's price then reverting toward its standalone value and no consideration at all. How would you represent "no deal" in this same terms time series so the spread calculation doesn't just silently produce garbage after a break?`,
  },
  {
    id: "qr-pit-20261102-merge-asof-no-tolerance-stale-match",
    module: "pit",
    title: "merge_asof without a tolerance happily matches a fundamentals row from months ago when nothing recent exists",
    difficulty: "hard",
    question: `You join daily prices to the most recent quarterly fundamentals using pd.merge_asof(prices, fundamentals, on="date", by="ticker", direction="backward") -- the standard point-in-time pattern. For a ticker that stopped filing (went private mid-process, or a data feed broke) six months ago, every day after that silently matches against that same six-month-old fundamentals row instead of getting a clear gap. Is this a bug in merge_asof, and how do you catch it?`,
    thinking: `merge_asof's "backward" direction is specifically built to find the most recent prior row with no concept of how recent is still reasonable -- by design it walks arbitrarily far back in time to find a match rather than ever return no match, because that's exactly the behavior the point-in-time join pattern wants when fundamentals genuinely update infrequently (a quarterly filing is supposed to stay "current" for about 90 days). The problem only shows up when the staleness becomes pathological, and nothing about the join itself distinguishes "this is a normal 70-day-old quarterly filing, still the right PIT value" from "this is a 180-day-old filing because the real update never arrived." merge_asof actually has a parameter built exactly for this: tolerance, which caps how far back a match is allowed to reach before it's treated as no match (NaN) instead. Without setting it explicitly, the default behavior is unbounded, so every join silently accepts whatever staleness exists, however extreme, as if it were still valid current information.`,
    answer: `It's not a bug in merge_asof -- it's working as designed, walking back as far as needed to find a match, with no built-in sense of "too stale to use." The fix is the tolerance parameter: pass a pd.Timedelta cap (e.g. 100 days, a bit more than one quarter) so a match older than that becomes NaN instead of silently reused, surfacing broken or stale feeds as missing data you have to handle, rather than quietly feeding a six-month-old number into today's signal as if it were current.`,
    python: `import pandas as pd

fundamentals = pd.DataFrame({
    "ticker": ["XYZ", "XYZ"],
    "date": pd.to_datetime(["2026-01-15", "2026-04-20"]),
    "book_value": [12.0, 12.5],
})
# XYZ's feed breaks after April -- no more filings ever arrive
prices = pd.DataFrame({
    "ticker": ["XYZ", "XYZ"],
    "date": pd.to_datetime(["2026-05-01", "2026-11-01"]),   # six months past the last filing
    "close": [40.0, 41.0],
})

# WRONG: unbounded backward match -- November silently reuses April's fundamentals
no_tolerance = pd.merge_asof(
    prices.sort_values("date"), fundamentals.sort_values("date"),
    on="date", by="ticker", direction="backward",
)
print(no_tolerance["book_value"].tolist())   # [12.5, 12.5] -- Nov "matched" a 6-month-stale row

# RIGHT: cap how far back a match may reach
with_tolerance = pd.merge_asof(
    prices.sort_values("date"), fundamentals.sort_values("date"),
    on="date", by="ticker", direction="backward",
    tolerance=pd.Timedelta(days=100),
)
print(with_tolerance["book_value"].tolist())   # [12.5, nan] -- Nov correctly flagged as stale/missing`,
    trap: `Setting direction="backward" and treating that alone as "the point-in-time-correct join" -- direction controls which side of the timeline a match is allowed to come from, not how far away it may be; those are two independent decisions and only the second one guards against pathological staleness.`,
    followUp: `If you set tolerance to exactly 92 days (one quarter plus a couple days' filing lag) and a company legitimately files a few days late one quarter, would you rather have that one match silently drop to NaN, or would you build in a different kind of buffer -- and what's the tradeoff?`,
  },
  {
    id: "qr-pit-20261103-8k-same-day-filing-time",
    module: "pit",
    title:
      "An 8-K filed at 3:55pm is same-day material news your 2pm backtest trade couldn't have seen -- a date-only PIT timestamp hides the intraday ordering that decides whether it's a lookahead",
    difficulty: "core",
    question: `A company files an 8-K (a disclosure of a material event, timestamped by the SEC to the minute) on a given trading day. Your fundamentals/event feed only stores the filing's DATE, not the time, and your PIT discipline treats any event dated day T as "known as of day T." Does that correctly avoid lookahead for every trade your backtest might simulate on day T?`,
    thinking: `Date-only PIT discipline implicitly assumes a filing is known for the entire day it's dated, but a filing is only actually known from the moment it's filed onward within that day -- an 8-K that hits the SEC's EDGAR feed at 3:55pm is public knowledge for the last five minutes of the session, not the whole day, so a backtest simulating a trade at, say, 10am on day T using that 8-K's information is using news five and a half hours before it existed, a genuine lookahead that a date-only timestamp completely hides. This matters specifically for any strategy that trades at multiple points within a day or reacts to events same-day, since the error is invisible at daily granularity -- the date is technically correct, just imprecise in exactly the dimension that decides causality. The fix is carrying the actual filing timestamp (SEC EDGAR exposes it) through the pipeline and only treating the event as known from that specific minute forward, not from midnight of its filing date.`,
    answer: `No -- date-only PIT discipline treats an event as known for the ENTIRE day it's dated, but a same-day filing is only actually known from its actual filing time onward, so any earlier-in-the-day simulated trade using it is a genuine, hidden lookahead that daily granularity can't reveal. Carry the actual filing timestamp (available from SEC EDGAR) through the pipeline and gate the event's usability by that specific time, not by midnight of its date, for any strategy that trades intraday or reacts same-day.`,
    python: `import pandas as pd

# the 8-K's TRUE availability time, not just its date
filing_timestamp = pd.Timestamp("2026-11-03 15:55:00")

simulated_trades = pd.DataFrame({
    "trade_time": pd.to_datetime([
        "2026-11-03 10:00:00",   # before the filing existed
        "2026-11-03 16:05:00",   # after the filing existed
    ]),
})

# WRONG: date-only PIT check treats the whole day as "post-filing"
filing_date = filing_timestamp.normalize()
simulated_trades["date_only_available"] = simulated_trades["trade_time"].dt.normalize() >= filing_date
print(simulated_trades["date_only_available"].tolist())   # [True, True] -- the 10am trade wrongly sees it

# RIGHT: gate by the actual filing timestamp, not its date
simulated_trades["actually_available"] = simulated_trades["trade_time"] >= filing_timestamp
print(simulated_trades["actually_available"].tolist())    # [False, True] -- correctly excludes the 10am trade`,
    trap: `Treating "we store the filing date, which is technically correct" as sufficient PIT discipline -- correctness of the date doesn't imply correctness of the implied availability WINDOW, and the two only coincide for a strategy that never trades until after the close.`,
    followUp: `If your backtest only ever rebalances once a day at the close, does the date-only timestamp's lookahead risk disappear entirely, or is there still a narrow case where it matters?`,
  },
  {
    id: "qr-pit-20261104-wall-clock-now-in-backtest",
    module: "pit",
    title: "datetime.now() inside a backtest's feature pipeline",
    difficulty: "warmup",
    question: `A teammate's feature function computes "days until next FOMC meeting" by calling datetime.now() to get "today" and comparing it against a hardcoded meeting calendar. It works fine in a notebook. When you plug it into a historical backtest looping over 2020-2024, every single day gets the SAME feature value. What's wrong, and why is this a point-in-time bug specifically, not just an ordinary logic bug?`,
    thinking: `datetime.now() returns the actual wall-clock time on the machine running the code, which inside a backtest is always "right now, while the backtest script happens to be executing" -- it has no idea the simulation is supposed to be pretending it's March 2021 on this iteration of the loop. The function should instead take the simulated "as-of" date as an explicit argument (the date of the row currently being processed) and compute the days-until-next-meeting relative to THAT. This is a point-in-time bug rather than a generic logic bug because the symptom is specifically about WHICH date the computation thinks is "now" -- the same category of mistake as using full-sample statistics or a restated fundamental, where code that's perfectly correct in isolation silently breaks the backtest's claim to only use information available as of each historical date. A feature that's constant across the whole backtest is actually a relatively LUCKY version of this bug, since it's obvious something's wrong; a subtler version (say, a function that defaults to today's date only when an argument is omitted, and gets omitted in one code path but not another) could inject real wall-clock-dependent noise that's much harder to notice.`,
    answer: `datetime.now() returns the real current wall-clock time, not the backtest's simulated "as-of" date for whatever historical row is being processed -- so every iteration gets the same (wrong) answer. Any time-dependent feature in a backtest must take the simulated as-of date as an explicit parameter, driven by the loop's own clock, never by querying the system clock. It's a point-in-time bug, not just a logic bug, because the failure mode is specifically about which date the code believes is "now," the same family of mistake as using restated fundamentals or full-sample statistics.`,
    python: `from datetime import date, datetime

fomc_dates = [date(2021, 3, 17), date(2021, 4, 28), date(2021, 6, 16)]

# WRONG: "today" is whatever day you happen to run this script, every single time
def days_to_next_fomc_wrong() -> int:
    today = datetime.now().date()
    upcoming = [d for d in fomc_dates if d >= today]
    return (min(upcoming) - today).days if upcoming else -1

# RIGHT: the simulated as-of date is an explicit input, driven by the backtest loop
def days_to_next_fomc(as_of: date) -> int:
    upcoming = [d for d in fomc_dates if d >= as_of]
    return (min(upcoming) - as_of).days if upcoming else -1

for sim_date in [date(2021, 3, 1), date(2021, 3, 20), date(2021, 6, 1)]:
    print(sim_date, "->", days_to_next_fomc(sim_date))
# 2021-03-01 -> 16, 2021-03-20 -> 39, 2021-06-01 -> 15 -- correctly varies with the simulated date`,
    trap: `Testing the function once in a notebook on "today" and seeing a sensible-looking number, which gives false confidence -- the bug is invisible until you actually run it across multiple historical dates and notice the output never changes.`,
    followUp: `If the function instead defaulted to datetime.now() only when as_of is omitted (def days_to_next_fomc(as_of=None): as_of = as_of or datetime.now().date()), would that make the bug easier or harder to catch in a code review, compared to always requiring the argument?`,
  },
  {
    id: "qr-pit-20261105-spinoff-universe-membership-timing",
    module: "pit",
    title: "A spin-off's new entity must enter the point-in-time universe on its first trading day, not before -- and the price history being clean doesn't guarantee the universe logic is",
    difficulty: "hard",
    question: `Parent company A spins off subsidiary C, which starts trading independently on day T. You're backtesting a strategy that would have wanted to hold C starting from T. Your point-in-time universe construction builds each day's eligible universe from a master reference table that already lists C, built using current, fully up-to-date reference data. What's the lookahead risk here, and how do you fix the universe construction itself, separately from fixing C's price history?`,
    thinking: `The trap is subtle because it isn't about C's price data at all -- you might have C's prices perfectly point-in-time correct, zero rows before T -- the bug lives one layer up, in how the UNIVERSE LIST ITSELF gets built. If your reference table is a single, current snapshot of "all securities that exist today, including earliest trading date," querying "every security with a listing date on or before day D" correctly shows C as listed by T, but if universe ELIGIBILITY also implicitly leans on other current-day facts about C -- current index membership, current sector classification, a "has 20 days of trading history" filter computed from today's complete history -- you can let information only knowable AFTER T leak into the eligibility decision FOR T, or wrongly exclude C for 20 days after T when a live backtest would need to decide on C starting exactly on T. The fix is building each historical day's universe from a true point-in-time snapshot -- what was actually known and true as of that day -- rather than filtering today's complete, current reference table backward by a listing date alone.`,
    answer: `The risk isn't primarily in C's price rows -- those can be cleanly PIT -- it's in whether universe ELIGIBILITY logic uses facts about C only knowable after T (current index membership, a "20 days of history" filter computed from today's complete history) to decide C's eligibility ON day T. Fix by building each historical day's universe from a true point-in-time snapshot of what was known and true as of that day, not by filtering today's complete, current reference table backward by listing date alone.`,
    python: `import pandas as pd

spinoff_date = pd.Timestamp("2026-11-05")

# WRONG: eligibility uses CURRENT index membership and CURRENT trading-history
# length, both only knowable well after the spinoff date itself
universe_today_snapshot = pd.DataFrame({
    "ticker": ["C"],
    "listing_date": [spinoff_date],
    "in_benchmark_index_today": [True],          # true now, was NOT true on day T
    "days_of_history_today": [250],               # computed using ALL history since T
})
naive_eligible_on_day_t = (
    universe_today_snapshot["listing_date"] <= spinoff_date
) & universe_today_snapshot["in_benchmark_index_today"]
print(naive_eligible_on_day_t.tolist())   # [True] -- but using facts unknown on day T

# RIGHT: eligibility built from a vintage snapshot of what was true ON day T
vintage_snapshot_on_day_t = pd.DataFrame({
    "ticker": ["C"],
    "listing_date": [spinoff_date],
    "in_benchmark_index_as_of_t": [False],   # index inclusion took weeks to catch up
    "days_of_history_as_of_t": [0],           # genuinely zero days old on T itself
})
pit_eligible_on_day_t = vintage_snapshot_on_day_t["listing_date"] <= spinoff_date
print(pit_eligible_on_day_t.tolist())   # [True] -- correctly eligible to trade, on its own merits`,
    trap: `Assuming "I got the price history right, no rows before T" fully solves point-in-time correctness for a spin-off -- universe membership (whether C was even considered eligible on day T) is a separate PIT problem from the price series, and it's the one a current-snapshot reference table gets wrong first.`,
    followUp: `If your strategy only trades names currently in a specific benchmark index, and C wasn't added to that index until three months after the spinoff, should your backtest treat C as unavailable or available-but-ineligible during that gap, and does that distinction matter for a universe-level IC calculation?`,
  },
  {
    id: "qr-pit-20261106-fiscal-year-end-change-quarter-gap",
    module: "pit",
    title: "A company changes its fiscal year-end mid-stream, and a PIT join keyed on fiscal quarter number silently skips or duplicates a quarter",
    difficulty: "core",
    question: `Your fundamentals database keys each filing by (ticker, fiscal_year, fiscal_quarter) and joins it onto a trading calendar using the filing's availability date, which you believe is fully point-in-time safe. One company changed its fiscal year-end from January 31 to December 31 a few years ago, filing a short "stub" transition period instead of a normal quarter. What breaks in your PIT pipeline, and how do you detect it?`,
    thinking: `Ask what fiscal year and quarter actually encode. Those fields describe a company's own accounting calendar, which is company-specific and can change: a fiscal year-end shift means the company files a short transition period that fits neither a normal quarter nor a normal year. A pipeline assuming exactly four quarters tile every year either drops the stub, breaking a trailing-twelve-month sum that expects four contiguous quarters, or miscounts the year boundary so a later quarter double-counts. This is not a timing bug, your availability-date discipline can still be correct, it is a schema bug: the (year, quarter) identity stops uniquely addressing calendar time for this company for a brief window. Detect it by checking, per ticker, that consecutive filings' period-end dates advance by roughly three months; a jump clearly off that cadence flags a fiscal-year-end change needing special handling.`,
    answer: `Fiscal year and quarter describe a company's own accounting calendar, and a fiscal year-end change produces a stub period that does not fit the normal quarterly grid. A pipeline assuming four even quarters per year either drops the stub, breaking trailing-twelve-month sums, or miscounts quarter numbering across the boundary. This is a schema problem, not a timing one. Detect it by checking that consecutive filings' period-end dates advance by roughly three months; a gap clearly off that cadence flags a fiscal-year-end change needing explicit stub-period handling.`,
    python: `import pandas as pd

filings = pd.DataFrame({
    "ticker": ["ACME"] * 5,
    "period_end": pd.to_datetime([
        "2025-01-31", "2025-04-30", "2025-07-31",   # normal quarters, Jan fiscal year-end
        "2025-09-30",                                 # stub: only 2 months, new Dec fiscal year-end
        "2025-12-31",                                 # first normal quarter on the new calendar
    ]),
    "fiscal_quarter": [1, 2, 3, 4, 1],   # vendor relabels post-change quarters starting back at 1
})

# detect the fiscal-year-end change from the DATA, not the label:
# a healthy quarterly cadence advances period_end by about 3 months each row
gap_days = filings.groupby("ticker")["period_end"].diff().dt.days
normal_quarter = gap_days.between(80, 100)   # roughly 3 months, both ends included

filings["is_stub_period"] = gap_days.notna() & ~normal_quarter
print(filings[["period_end", "fiscal_quarter", "is_stub_period"]])
# the 2-month stub row (Sep 30) is flagged -- treat it as its own period
# in any TTM sum, not as a dropped or double-counted "quarter 4"`,
    trap: `Trusting the vendor's fiscal_quarter label across the transition, assuming the quarter numbering itself is a reliable, continuously-incrementing key -- vendors routinely restart quarter numbering at 1 after a fiscal year-end change, which silently collides with an unrelated normal "quarter 1" from the OLD calendar if you join or group purely on the label instead of the actual period_end date.`,
    followUp: `Your TTM revenue feature sums the last 4 filings by period_end instead of by fiscal_quarter label specifically to sidestep this bug. Does summing the last 4 filings by date automatically produce a true trailing-twelve-month figure across a fiscal year-end change, or does the stub period's shorter length still need separate handling?`,
  },
  {
    id: "qr-pit-20261107-buyback-share-count-timing",
    module: "pit",
    title: "Using an announced buyback's size to reduce shares outstanding immediately, instead of waiting for shares to actually be retired, overstates EPS and understates market cap before the repurchase has happened",
    difficulty: "hard",
    question: `A company announces a $2B buyback authorization. Your fundamentals pipeline updates its shares-outstanding field on the announcement date, reducing it by the authorization size divided by the current price, so that EPS and market-cap features reflect the "expected" post-buyback share count right away. What's wrong with that from a point-in-time standpoint, and what should the feature actually use?`,
    thinking: `A buyback AUTHORIZATION is a board-approved ceiling on how much the company MAY repurchase, not a commitment to actually execute it on any schedule -- companies routinely authorize buybacks they execute slowly, partially, or not at all, and the real share count only falls as shares are actually retired, which shows up with a lag in quarterly filings well after any individual repurchase. Reducing shares outstanding on the announcement date is a lookahead in the strict sense: it assumes information that doesn't exist yet (the actual pace and completion of execution) and dates a change to a point in time before it's knowable, which will make EPS and market-cap-based features look better than any contemporaneous observer could have known. The point-in-time-correct approach uses the shares-outstanding figure as reported in each filing, updated only as of that filing's date, with execution progress tracked separately rather than inferred from the announcement.`,
    answer: `An authorization is a ceiling on what the company MAY buy back, not a record of shares actually retired, so reducing shares outstanding on the announcement date assumes an execution outcome that isn't known yet -- a textbook lookahead. The point-in-time-correct feature uses shares outstanding as actually reported in each subsequent filing (where retired shares show up with their real lag), not a value inferred from the authorization's dollar size and the announcement-date price.`,
    python: `import pandas as pd

# what the filings actually report -- shares outstanding only drops
# gradually, over several quarters, as repurchases are actually executed
filings = pd.DataFrame({
    "report_date": pd.to_datetime(["2026-01-15", "2026-04-15", "2026-07-15", "2026-10-15"]),
    "shares_outstanding": [500_000_000, 500_000_000, 485_000_000, 468_000_000],
})

authorization_usd = 2_000_000_000
price_on_announcement = 80.0

# WRONG: immediately subtract the full authorization's implied share count
# on the announcement date, as if execution were instant and certain
wrong_shares_after = 500_000_000 - authorization_usd / price_on_announcement
print("wrong (as-of announcement):", wrong_shares_after)   # ~475M, same day as the news

# RIGHT: use merge_asof so any query date gets the shares count from the
# most recent FILING, not an inference from an unexecuted authorization
query_dates = pd.DataFrame({"date": pd.to_datetime(["2026-02-05", "2026-05-01", "2026-08-01"])})
right = pd.merge_asof(query_dates.sort_values("date"), filings,
                       left_on="date", right_on="report_date", direction="backward")
print(right)
# on 2026-02-05, right still shows 500M -- correctly reflecting that
# nothing had actually been retired yet, despite the announcement`,
    trap: `Treating "the buyback was announced" and "the buyback happened" as close enough for a monthly-rebalanced strategy, reasoning that the error washes out over a few quarters -- the overstated EPS and understated share count persist for exactly the window where the market is also reacting to the announcement itself, which is precisely when a market-cap or EPS-based signal is most likely to trade on the distortion.`,
    followUp: `Some companies announce buybacks but suspend them within the same quarter (for a pending acquisition, a credit downgrade, etc.) without ever retiring a single share. How would your pipeline need to change to avoid baking in an assumption that every announced authorization eventually gets executed at all?`,
  },
  {
    id: "qr-pit-20261108-index-addition-announcement-vs-effective-date",
    module: "pit",
    title: "An index addition announced after today's close but effective several trading days later: using the EFFECTIVE date as your 'in the index' timestamp throws away the days the predictive signal was actually live",
    difficulty: "core",
    question: `You're building a feature that flags stocks about to receive passive index-fund buying pressure. Your data has both an ANNOUNCED date and an EFFECTIVE date for every index addition, several trading days apart. You timestamp the feature using the EFFECTIVE date, reasoning that's when the flow actually happens. What's point-in-time wrong with that choice, and which date should you actually use?`,
    thinking: `The feature is meant to predict the PRICE REACTION to anticipated passive buying, and in modern markets that reaction happens heavily in the days BETWEEN announcement and effective date, as index arbitrageurs and funds front-run the known future flow -- by the effective date itself, much of the move has often already happened. Tagging the feature as "known" on the effective date means your backtest only sees the predictive information on the day the mechanical flow executes, missing the entire window where a real trader would already have been acting on public knowledge of the upcoming addition. The point-in-time-correct timestamp is the announcement date, because that's the moment the information entered the market and became tradeable -- not the moment the mechanical rebalance itself occurred.`,
    answer: `Use the announcement date, not the effective date. The announcement is when the information became public and tradeable, so a feature timestamped there captures the real reaction window, while timestamping at the effective date throws away the days when the predictive signal was actually live and silently assumes the entire price reaction happens on the day the flow mechanically executes.`,
    python: `import pandas as pd

additions = pd.DataFrame({
    "ticker": ["XYZ"],
    "announced": pd.to_datetime(["2026-02-10"]),
    "effective": pd.to_datetime(["2026-02-19"]),  # 7 trading days later
})

# WRONG: timestamping the feature as of the EFFECTIVE date misses the
# days where the market was already pricing in the known future flow
wrong = additions.assign(pit_date=additions["effective"])

# RIGHT: the information became public (and tradeable) on the announce date
right = additions.assign(pit_date=additions["announced"])

print(wrong[["ticker", "pit_date"]])
print(right[["ticker", "pit_date"]])
# a backtest joining a price panel to this feature using "pit_date" as the
# as-of key sees the flag up to 7 trading days earlier under "right"`,
    trap: `Believing the effective date is "more conservative" and therefore safer -- conservatism about WHEN you assume you'd act is a different axis from point-in-time correctness about WHEN information was public; a later date doesn't remove lookahead, it just removes real signal and gives a false sense of caution.`,
    followUp: `If your vendor's "announced" timestamp is itself sometimes backfilled or corrected days after the fact, how would you verify it's safe to use as a PIT timestamp rather than just assuming the field name means what it says?`,
  },
  {
    id: "qr-pit-20261109-shift-row-position-vs-calendar-gap",
    module: "pit",
    title: "shift(1) lags by row POSITION, not calendar time -- a halt with no placeholder rows silently changes the lag length right after the gap",
    difficulty: "core",
    question: `You lag a daily feature by one trading day with feature.shift(1) so today's row only sees yesterday's value. The ticker was halted for two full trading days last month, and your panel simply has no rows for those two halted dates. On the row right after the halt, does shift(1) return the value from one trading day before, or something else -- and why does that matter for point-in-time correctness?`,
    thinking: `shift(1) moves values by ROW POSITION in whatever index the Series actually has, not by a fixed amount of calendar or trading time -- it has no awareness of dates at all, it just hands row i the value that lived at row i-1. If the halted dates were never rows in the panel to begin with (common when a feed simply omits non-trading rows rather than inserting explicit NaN placeholders), the row immediately after the halt is positionally adjacent to the row immediately BEFORE the halt, so shift(1) quietly returns the value from before the two-day gap -- actually two trading days ago, not one. This isn't a lookahead -- it's not leaking the future -- but it silently changes what "yesterday's feature" means exactly on rows following any gap, corrupting any analysis assuming a uniform one-day lag. The fix: reindex onto a complete calendar first (inserting explicit NaN rows for the halt) so shift(1) and a true one-trading-day lag always coincide.`,
    answer: `shift(1) lags by row POSITION, not calendar time, so if the halted dates aren't rows in the panel at all, the row right after the halt is positionally next to the row right before it -- shift(1) silently returns the value from two trading days back, not one, exactly on the rows following any gap. Reindex onto a complete trading calendar first (so the halt appears as explicit NaN rows) before lagging, so shift(1) always means a true one-trading-day lag.`,
    python: `import pandas as pd

# feed simply OMITS the two halted dates -- no rows for them at all
sparse_idx = pd.to_datetime(["2026-02-02", "2026-02-03", "2026-02-06"])  # halt: 02-04, 02-05
feature = pd.Series([10.0, 11.0, 12.0], index=sparse_idx)

# WRONG: shift(1) on the sparse index lags by ROW POSITION --
# 02-06's "lag" comes from 02-03, silently skipping over the 2-day halt
lagged_sparse = feature.shift(1)

# RIGHT: reindex onto the FULL trading calendar first, so the halt
# shows up as explicit NaN rows and shift(1) means a true 1-day lag
full_idx = pd.bdate_range("2026-02-02", "2026-02-06")
lagged_correct = feature.reindex(full_idx).shift(1)

print(pd.DataFrame({"sparse_lag": lagged_sparse}))
print(pd.DataFrame({"full_calendar_lag": lagged_correct}))
# on 2026-02-06: sparse_lag = 11.0 (from TWO trading days back);
# full_calendar_lag = NaN (correctly reflects there's no 1-day-ago value to use)`,
    trap: `Assuming this is a lookahead bug because it's a PIT question -- it isn't; the value returned is still strictly from the past, just from FURTHER in the past than intended. The real damage is a silent definitional inconsistency (some rows get a true 1-day lag, rows after a gap get a 2-day lag), not a leak of future information.`,
    followUp: `If you instead ffill the full-calendar version's feature column before shifting (filling the halt gap with the last known value rather than leaving it NaN), does that fix the "wrong lag length" problem, or does it just trade one bias for another?`,
  },
  {
    id: "qr-pit-20261110-out-of-order-arrival-replay-mismatch",
    module: "pit",
    title: "A feature built with merge_asof assumes data arrives in timestamp order -- what happens when live out-of-order network arrivals silently diverge it from the backtest replay",
    difficulty: "core",
    question: `Your backtest computes a feature with merge_asof(direction="backward"), joining each price bar to the most recent fundamentals row available by timestamp, and it replays perfectly against history. In production, the same feature sometimes comes out different for the same nominal timestamp. You find that fundamentals updates occasionally arrive at your system a few hundred milliseconds OUT of timestamp order, due to network jitter across redundant lines. Why does that break the match with the backtest, and what's the fix?`,
    thinking: `merge_asof's "most recent available as of this timestamp" logic implicitly assumes the table it's searching is both sorted by timestamp AND that timestamp accurately reflects when the data was actually usable -- your backtest, built from a historical file, naturally satisfies both, because by the time you're replaying history every record is already sitting there in order. Production doesn't get that guarantee for free: a message STAMPED with an earlier timestamp can physically ARRIVE at your system after a message stamped later, because of network jitter, and if your live join logic uses "latest row by stamped timestamp currently in the table" rather than "latest row that had actually arrived by a given wall-clock moment," it can briefly serve a value your backtest, which has no concept of arrival order, never had to reason about. The fix isn't a smarter merge_asof call -- it's recognizing that the backtest needs its OWN notion of arrival latency (or a conservative worst-case delay buffer) baked in, so what counts as "available as of timestamp T" matches what production can actually guarantee, not what the stamped timestamp alone implies.`,
    answer: `merge_asof matches on the STAMPED timestamp and implicitly assumes that's also the order data became usable -- true in a replayed historical file, not guaranteed live, where network jitter can make an earlier-stamped message arrive after a later one. The backtest and production are then silently using two different definitions of "available as of T." The fix is making the backtest model actual arrival latency (a receipt timestamp, or a conservative delay buffer) instead of trusting the stamped timestamp alone, so both environments agree on what was really knowable at T.`,
    python: `import pandas as pd

# stamped timestamps vs actual arrival timestamps (arrival jitter reorders them)
fundamentals = pd.DataFrame({
    "stamped_ts": pd.to_datetime(["09:30:00.000", "09:30:00.400", "09:30:00.800"]),
    "arrival_ts": pd.to_datetime(["09:30:00.050", "09:30:00.900", "09:30:00.750"]),  # row 2 arrives BEFORE row 1's stamp passes
    "value": [10.0, 11.0, 12.0],
})
bar_time = pd.Timestamp("09:30:00.850")

# WRONG: merge_asof on stamped_ts assumes it equals availability -- backtest-only assumption
by_stamp = fundamentals[fundamentals["stamped_ts"] <= bar_time]["value"].iloc[-1]
print("value picked using stamped timestamp (backtest logic):", by_stamp)

# RIGHT: filter by when the row had ACTUALLY arrived, matching what production can see
by_arrival = fundamentals[fundamentals["arrival_ts"] <= bar_time]["value"]
print("value actually available in production by this bar time:", by_arrival.iloc[-1] if len(by_arrival) else None)
# the two can disagree -- the backtest needs to key off arrival latency, not the stamp alone`,
    trap: `Treating this as a data-quality bug to fix at the source (demanding the feed arrive in order) -- out-of-order arrival across redundant lines is a normal, permanent property of real network delivery, not a defect to eliminate; the fix belongs in the backtest's assumptions, not in a demand that production somehow guarantee ordering it structurally can't.`,
    followUp: `If you added a fixed, conservative arrival-latency buffer to the backtest (e.g., always treat fundamentals as available 1 second after their stamped timestamp) instead of modeling arrival order explicitly, would that fully close the gap with production, or only reduce how often it shows up?`,
  },
  {
    id: "qr-pit-20261111-10ka-restatement-backfill-lookahead",
    module: "pit",
    title: "A 10-K/A restates last year's earnings months later -- backfilling the corrected number into the original filing date is a textbook lookahead, even though it's the 'more accurate' number",
    difficulty: "hard",
    question: `A company originally reported Q2 EPS of $1.20. Five months later it files a 10-K/A (an amended annual report) that restates that same quarter's EPS to $0.95, correcting an accounting error. Your fundamentals table only has one row per (ticker, fiscal quarter) and a teammate updates that row in place with the restated $0.95 value, since "it's the correct number." What breaks if you backtest a feature built on this fundamentals table?`,
    thinking: `The instinct to use the "more accurate" number feels like it should be strictly better, but point-in-time discipline isn't about which number is true -- it's about which number was KNOWABLE at each moment in time. On the original filing date, every trader in the market saw $1.20, not $0.95; a strategy backtested as if it saw $0.95 on that date is trading on information that didn't exist yet, a lookahead every bit as real as peeking at tomorrow's close. The restatement is itself a separate, dateable EVENT -- it has its own filing date five months later, and THAT'S when $0.95 first became knowable. The fix is a key design pattern: never overwrite a fact in place, store both the originally-reported value with its original timestamp AND the restated value with the restatement's own timestamp, and let a PIT merge pick whichever was true "as of" the query date -- updating the original row in place destroys the information needed to reconstruct the un-restated view.`,
    answer: `Updating the row in place erases the fact that $1.20 was the only number anyone could see for five months -- a backtest that joins on this table sees $0.95 retroactively, which is a lookahead exactly as real as peeking at future price data, just dressed up as a correction. The fix is to never overwrite in place: store the restatement as a new row with its OWN filing date, so a point-in-time query as of any date before the restatement correctly returns the original $1.20, and only returns $0.95 once that later date has actually passed.`,
    python: `import pandas as pd

# two rows for the SAME fiscal quarter, each stamped with when it became knowable
fundamentals = pd.DataFrame([
    {"ticker": "XYZ", "fiscal_q": "2025Q2", "eps": 1.20, "filed_on": "2025-07-20", "kind": "original"},
    {"ticker": "XYZ", "fiscal_q": "2025Q2", "eps": 0.95, "filed_on": "2025-12-15", "kind": "restatement"},
])
fundamentals["filed_on"] = pd.to_datetime(fundamentals["filed_on"])

def eps_as_of(query_date: pd.Timestamp) -> float:
    # PIT rule: the most recent row whose filing date is <= the query date
    knowable = fundamentals.loc[fundamentals["filed_on"] <= query_date]
    return knowable.sort_values("filed_on").iloc[-1]["eps"] if len(knowable) else float("nan")

print("EPS as of 2025-08-01 (before restatement):", eps_as_of(pd.Timestamp("2025-08-01")))  # 1.20
print("EPS as of 2026-01-01 (after restatement): ", eps_as_of(pd.Timestamp("2026-01-01")))  # 0.95
# overwriting the row in place would have returned 0.95 for BOTH queries -- a silent lookahead on the first one`,
    trap: `Thinking this only matters for intentional accounting fraud restatements -- routine, boring restatements (a reclassification, a tax adjustment) are far more common and just as capable of leaking future information into a backtest if the fundamentals table doesn't preserve the originally-reported value.`,
    followUp: `If your fundamentals vendor only ever gives you the LATEST value for each fiscal quarter, with no history of what was originally reported, how would you even detect that this lookahead exists in your backtest, let alone fix it?`,
  },
  {
    id: "qr-pit-20261112-delisting-return-truncation",
    module: "pit",
    title: "Delisting returns: why dropping a stock at its last traded price understates losses",
    difficulty: "hard",
    question: `Your backtest's price history simply ends on the day a stock is delisted -- you compute that day's return from the last available close and then drop the ticker from the panel. What's the hidden bias here, and how would you fix it point-in-time?`,
    thinking: `A stock gets delisted for one of two very different reasons, and treating them the same is where the bias hides: most delistings are failures (bankruptcy, falling below exchange listing requirements), while a smaller share are acquisitions. For a failure, the "last quoted close" on a major exchange is almost never the real exit value -- shares often keep trading over-the-counter at pennies before being wiped out entirely in liquidation, so using that last close as if it were a tradeable exit price understates the true loss, sometimes by an enormous amount. Just dropping the row afterward compounds it: the loss tail gets truncated rather than realized, which survivorship-biases every portfolio statistic computed on that history upward -- Sharpe, max drawdown, win rate, all of it. Point-in-time correctness means using whatever documented delisting-return convention your data actually provides (vendors like CRSP publish one), and -- this is the subtle second half -- applying it only from the date that number was actually knowable, not assuming you knew the eventual outcome earlier than you did.`,
    answer: `Dropping the ticker at its last quoted close silently assumes the investor exited at a tradeable price with full size, but most delistings are failures: the real exit value is often far lower, since post-delisting OTC prices keep crashing or the equity is wiped out in bankruptcy. Truncating the loss there and simply removing the row survivorship-biases every statistic computed on the backtest upward. The fix is to apply a documented delisting-return convention (e.g. CRSP's delisting return field, or a conservative near-total loss for a bankruptcy versus the announced terms for an acquisition) -- and only from the date that number actually became known, not assumed with hindsight.`,
    python: `import pandas as pd

# A name gets delisted after a halt; the data feed's last printed close is 6.10.
last_close = 6.10
next_quoted_close = None  # no further trades on the listed exchange

# Vendor's delisting-event record: the TRUE exit value, published late.
delisting_return = -0.97                   # what shareholders actually recovered
known_as_of = pd.Timestamp("2026-03-15")   # date this number first became knowable

def naive_exit_return():
    # WRONG, but common: no next quote -> silently treat the exit as flat (0%)
    return 0.0 if next_quoted_close is None else (next_quoted_close / last_close - 1)

def pit_exit_return(query_date: pd.Timestamp):
    # RIGHT: use the real delisting return, but ONLY once it is actually known;
    # before that date it is genuinely unknowable, so return NaN, not a guess
    if query_date >= known_as_of:
        return delisting_return
    return float("nan")

print("naive truncated return (common bug):", naive_exit_return())
# -> 0.0, which silently erases a -97% loss from the backtest's P&L

print("PIT return queried while still pending:", pit_exit_return(pd.Timestamp("2026-01-10")))
# -> NaN -- correctly refuses to assume an outcome that wasn't knowable yet

print("PIT return queried after it resolved:  ", pit_exit_return(pd.Timestamp("2026-04-01")))
# -> -0.97, applied only from the date it was actually published`,
    trap: `Two opposite-looking "fixes" that are both still biased: setting the final return to zero (erases the loss, same truncation bias) or using the last quoted price as if it were a real exit (equally fictional); and separately, simply dropping delisted names from history entirely is the classic textbook survivorship bias, since failures silently vanish instead of dragging down the record. A sneakier trap is overcorrecting -- treating the eventual, now-known outcome as if it had been knowable earlier than it actually was, which just swaps a truncation bias for a brand-new lookahead bias.`,
    followUp: `If you had to include a name whose bankruptcy proceeding is still ongoing at your backtest's as-of date -- final recovery unknown -- how would you handle it point-in-time without either dropping it (survivorship bias) or assuming a number you don't yet know (lookahead bias)?`,
  },
  {
    id: "qr-pit-20261113-shift-negative-one-label-vs-feature",
    module: "pit",
    title: "shift(-1) deliberately builds a forward-return label -- the same call left on a feature column is the classic injected lookahead bug",
    difficulty: "warmup",
    question: `Code review: someone wrote returns.shift(-1) to build tomorrow's return as today's label. Is that correct, and what would make the exact same line of code a serious bug somewhere else in the pipeline?`,
    thinking: `shift(-1) pulls a value from one row AHEAD into the current row, so for a LABEL -- the thing you're trying to predict -- that's exactly right: today's features should be paired with tomorrow's outcome, and shift(-1) on the return series is the standard, correct way to build that target column. The same operation on a FEATURE column is a completely different story: a feature is supposed to represent only information available as of today, so pulling tomorrow's value into today's feature column is a textbook lookahead bug, just spelled identically. This is exactly the kind of mistake that survives a quick code review, because shift(-1) looks locally correct in isolation -- the bug only shows up when you ask "is this column a label or a feature," not whether this specific line of code is safe to write at all.`,
    answer: `shift(-1) on a return series to build tomorrow's outcome as today's label is correct -- labels are supposed to look forward. The same call on a feature column is a lookahead bug, because a feature must only use information available as of today, and pulling tomorrow's value in is exactly what shift(-1) does. The line of code is identical either way, so the review question is always "is this a label or a feature," never "is shift(-1) itself safe."`,
    trap: `Approving shift(-1) wherever it appears because "that's the standard way to look one step ahead," without first checking which TYPE of column it's being applied to -- the direction of the shift says nothing about whether it's being used correctly; only the column's role (label vs feature) does.`,
    followUp: `If a feature is itself derived from a rolling calculation that includes a centered window, how would you check for this same class of bug without manually re-deriving each column's definition?`,
  },
  {
    id: "qr-pit-20261114-forward-adv-liquidity-lookahead",
    module: "pit",
    title: "Filtering your universe by average daily volume over a CENTERED window is a liquidity lookahead, not just an approximation",
    difficulty: "core",
    question: `Your backtest restricts the tradable universe each month to names with average daily dollar volume above $5 million. You compute that average using a trailing-and-leading 252-day window centered on the rebalance date, since it "gives a more stable liquidity estimate." What's wrong with that, and what would you check?`,
    thinking: `Any statistic computed over a window that includes days AFTER the rebalance date has, by definition, used information you could not have had at the time -- liquidity filters are not exempt from point-in-time discipline just because they feel like a data-quality step rather than a signal. A centered window is the giveaway: centering by construction uses future days to balance the past days, so a name that WILL become liquid months from now (say, after an index addition or a successful product launch) gets included in today's universe even though it was illiquid and arguably untradeable in size on the rebalance date itself. The practical damage is survivorship-adjacent: your backtest systematically favors names on a forward-improving liquidity trajectory, inflating both the size of fills you assume you could get and the number of names you let the strategy touch, in exactly the stocks that turned out to do well enough to become liquid.`,
    answer: `Any liquidity window that extends past the rebalance date is a lookahead, centered windows included -- it lets a future volume increase (from an index add, a rally, a product launch) make a name eligible today when it wasn't actually liquid yet. Use a trailing-only window (e.g. the prior 60 or 252 trading days) ending at or before the rebalance date, and re-run the backtest to see how much of the apparent edge depended on the forward-looking version.`,
    python: `import pandas as pd

dollar_vol = pd.Series(
    [1e6, 1.2e6, 1.1e6, 6e6, 7e6, 8e6],  # jumps up later, e.g. after an index add
    index=pd.date_range("2026-01-01", periods=6, freq="D"),
)

# WRONG: centered window pulls in future days to "stabilize" the estimate --
# this is the lookahead, dressed up as a data-quality improvement
centered_adv = dollar_vol.rolling(window=4, center=True, min_periods=1).mean()

# RIGHT: trailing-only window, nothing after the rebalance date enters it
trailing_adv = dollar_vol.rolling(window=4, min_periods=1).mean()

check_date = dollar_vol.index[2]  # before the volume jump
print("centered (leaks the future jump):", centered_adv.loc[check_date])
print("trailing (point-in-time correct):", trailing_adv.loc[check_date])`,
    trap: `Believing a liquidity filter is somehow exempt from PIT discipline because it "isn't the alpha signal" -- any computation that determines what the backtest is ALLOWED to trade is just as capable of leaking the future as the signal itself, and liquidity filters are a common place this slips through because they look like plumbing, not research.`,
    followUp: `If you switch to a trailing-only window and the backtest's Sharpe drops meaningfully, what would that tell you about where the original edge was actually coming from?`,
  },
  {
    id: "qr-pit-20261115-merge-asof-tolerance",
    module: "pit",
    title: "merge_asof with no tolerance will happily match today's price to a filing that's years stale once a company stops reporting",
    difficulty: "warmup",
    question: `You merge_asof a daily price panel against a quarterly fundamentals table (most recent filing as of each date) to build a value signal. The company goes dark -- stops filing, maybe pre-bankruptcy -- but you keep merging forward anyway. What happens to the fundamentals your signal sees on day 500 after the last real filing, and how do you stop it?`,
    thinking: `merge_asof's whole point is "find the most recent row at or before this timestamp," but by default it has no concept of "too long ago to still be valid" -- it will happily pair today's price with a filing from three years ago if that's the last one that exists, because three-years-ago is still technically the most recent match. For fundamentals, a stale value isn't just imprecise, it's actively wrong: book value, shares outstanding, and leverage all drift over years, especially for a company heading toward distress. You want the merge to return NaN once the gap exceeds what you'd consider a valid filing cadence, not silently hand you ancient numbers as if they were current.`,
    answer: `Pass a tolerance (e.g. pd.Timedelta(days=400) to allow one missed quarter but not more) to merge_asof so a match farther back than that returns NaN instead of silently reusing a stale filing. Without it, merge_asof's backward-matching default will match against the single most recent row no matter how old it is, which is exactly wrong for a company that's gone dark.`,
    python: `import pandas as pd

prices = pd.DataFrame({
    "date": pd.to_datetime(["2024-01-15", "2025-06-10", "2026-11-15"]),
    "ticker": ["ACME", "ACME", "ACME"],
    "price": [12.0, 3.5, 0.40],  # delisting-track stock
})
fundamentals = pd.DataFrame({
    "filing_date": pd.to_datetime(["2023-12-01"]),  # last filing before going dark
    "ticker": ["ACME"],
    "book_value_per_share": [8.0],
})

# WRONG default: no tolerance, so even the 2026 row matches the 2023 filing
no_tolerance = pd.merge_asof(prices, fundamentals, left_on="date", right_on="filing_date", by="ticker")
print(no_tolerance[["date", "book_value_per_share"]])

# RIGHT: cap how far back a match can reach -- beyond roughly one missed
# quarter, treat the fundamental as unknown rather than stale-but-present
with_tolerance = pd.merge_asof(
    prices, fundamentals, left_on="date", right_on="filing_date", by="ticker",
    tolerance=pd.Timedelta(days=400),
)
print(with_tolerance[["date", "book_value_per_share"]])
# the 2026 row is now NaN -- correctly "we don't know," not "we'll
# pretend the 2023 number still applies"`,
    trap: `Treating merge_asof's lack of an error or warning as confirmation the merge "worked" -- it always returns a match if any prior row exists at all, so a stale join looks identical to a fresh one in the output shape, and only the dates (or a missing tolerance check) reveal the problem.`,
    followUp: `How would you pick the tolerance window for a company that files semi-annually in one market and quarterly in another?`,
  },
  {
    id: "qr-pit-20261116-calendar-day-lag-shrinks-across-weekend",
    module: "pit",
    title: "Imposing a point-in-time reporting lag in calendar days instead of trading days silently shrinks across a weekend",
    difficulty: "warmup",
    question: `Your pipeline imposes a fixed "2-day lag" on earnings data to be conservative about when a number was actually knowable: available_date = report_date + 2 days. A company reports on a Friday. When does your pipeline say the data becomes available, and is that actually a safe point-in-time assumption?`,
    thinking: `A fixed lag expressed in calendar days doesn't know what a weekend is, so Friday's report_date plus 2 calendar days lands on Sunday -- and your backtest almost certainly doesn't trade on Sunday, so the data effectively becomes available at Monday's open regardless, which happens to work out fine here almost by accident. The real danger shows up when the lag is small and the report lands later in the week: a Thursday report plus a 1-day calendar lag lands on Friday, a real trading day, giving the feature only one calendar day of cushion instead of the full trading day of cushion you intended, and a report that lands right before a holiday can see that cushion shrink to zero trading days while the calendar-day math looks completely unchanged. The fix is to express the lag in trading days against a real exchange calendar, not a flat number of calendar days, so the safety margin means the same thing no matter which day of the week the report lands on.`,
    answer: `A calendar-day lag doesn't account for weekends or holidays, so the same nominal "2-day lag" can mean anywhere from zero to several actual trading days of cushion depending on which day of the week the report lands. Compute the lag in trading days against the real exchange calendar instead, so the safety margin is consistent regardless of where the report date falls.`,
    python: `import pandas as pd
import numpy as np

report_dates = pd.to_datetime(["2026-11-12", "2026-11-13"])  # Thu, Fri

# WRONG: a flat calendar-day lag ignores weekends entirely
calendar_lag_available = report_dates + pd.Timedelta(days=2)
print("calendar-day lag:", calendar_lag_available.tolist())
# Thursday -> Saturday (not even a trading day); Friday -> Sunday

# RIGHT: lag measured in trading days (a real exchange calendar would
# also exclude holidays, not just weekends, same idea extended further)
trading_lag_available = np.busday_offset(
    report_dates.values.astype("datetime64[D]"), offsets=2, roll="forward"
)
print("trading-day lag:", trading_lag_available)
# both land on an actual trading day, with a consistent two-trading-day cushion`,
    trap: `Checking the lag logic on a handful of mid-week report dates where calendar days and trading days happen to agree, and concluding the pipeline is correct -- the bug only shows up for reports near a weekend or holiday, exactly the dates a quick spot check is least likely to include.`,
    followUp: `If the lag needs to be "2 trading days, but at least 1 calendar day" to handle a same-week edge case, how would you express that against a real exchange calendar?`,
  },
  {
    id: "qr-pit-20261117-mismatched-staleness-join",
    module: "pit",
    title: "Joining two point-in-time series with different reporting lags at the same date hides that one of them is always staler",
    difficulty: "hard",
    question: `You build a "days to cover" short-squeeze feature by dividing short interest by average daily volume, both stamped as of the same date in your panel. Short interest is reported biweekly with a multi-day settlement lag; ADV is a trailing average you compute fresh every day. What's wrong with joining them "as of the same date", and how do you fix it?`,
    thinking: `Think about what "as of date X" actually promises for each leg. For ADV it genuinely means "known using only data through X", since you compute it yourself causally. For short interest, the value stamped with date X is the SETTLEMENT date of the count, not the date it became public -- by the time it's actually published, several trading days have passed, so the number is already old news relative to X. Joining both series on date X and calling the combined feature "as of X" overstates how fresh the short-interest half really is: it's a stale numerator paired with a fresh denominator, which is still a lookahead on the numerator even though the denominator is handled correctly. The fix is the same one you'd apply to any other PIT join -- merge_asof the short-interest series on the date it was actually KNOWABLE (its publish/filing date), not its settlement date, so the combined feature's true "as of" date is bounded by whichever leg is staler.`,
    answer: `ADV is causally fresh because you compute it yourself through today, but short interest's settlement-date timestamp isn't when it became knowable -- it's published days after settlement. Joining both on "date X" silently treats the stale short-interest number as if it were as fresh as the ADV, which is itself a lookahead on the numerator. Fix it by merge_asof-ing short interest on its actual publish date, not its settlement date, so the combined feature's point-in-time date is correctly bounded by the staler of the two legs.`,
    python: `import pandas as pd

# short interest: settlement date vs the later date it was actually published
short_interest = pd.DataFrame({
    "settlement_date": pd.to_datetime(["2026-10-15", "2026-10-31"]),
    "publish_date": pd.to_datetime(["2026-10-24", "2026-11-09"]),  # ~9 day lag
    "shares_short": [5_000_000, 6_200_000],
})

daily = pd.DataFrame({"date": pd.date_range("2026-10-20", "2026-11-12", freq="B")})
daily["adv_20d"] = 1_200_000  # computed causally elsewhere, already PIT-safe

# WRONG (not shown): joining on settlement_date treats short interest
# as fresh as it was SETTLED, not as fresh as it was actually knowable.
# RIGHT: merge_asof on publish_date, so a date before publish_date still
# only sees the PRIOR short-interest print
daily = pd.merge_asof(
    daily, short_interest.sort_values("publish_date"),
    left_on="date", right_on="publish_date", direction="backward",
)
daily["days_to_cover"] = daily["shares_short"] / daily["adv_20d"]
print(daily[["date", "shares_short", "days_to_cover"]].head(6))`,
    trap: `Checking PIT discipline leg-by-leg and concluding the feature is safe because "the ADV part is fine" -- a combined feature is only as point-in-time-correct as its stalest input, and a correctly-lagged denominator can't rescue a mis-timestamped numerator.`,
    followUp: `If short interest is published biweekly but you need a daily feature, how do you fill the gap between prints without it looking like the number updates every day?`,
  },
  {
    id: "qr-pit-20261118-segment-reclassification-restatement",
    module: "pit",
    title: "A company reorganizes its reporting segments, and the vendor retroactively reclassifies old quarters into the new structure -- the historical number you pull today isn't what a quant saw at the time",
    difficulty: "warmup",
    question: `A retailer used to report "North America" and "International" segments. Starting this quarter, it reports "E-commerce" and "Stores" instead, and your fundamentals vendor helpfully reclassifies the prior three years of quarterly segment revenue into the new E-commerce/Stores split so your historical panel stays "consistent." Why is pulling that reclassified history for a backtest starting two years ago still a point-in-time violation, even though the filing date and fiscal period on each row look completely unchanged?`,
    thinking: `Separate what changed from what didn't. The filing date and fiscal period are genuinely untouched, which is exactly why this bug is easy to miss -- every timestamp-based PIT check you'd normally run passes cleanly. What actually changed is the CONTENT of historical rows, computed using information (the new segment definitions, and often internal allocation rules management only decided on this quarter) that did not exist at the time those quarters were originally reported. A quant running a live backtest two years ago never saw an E-commerce number for that period at all, only the old North America/International split; whatever insight a model would have needed to extract from segment mix back then had to come from the ORIGINAL categories, not a mapping invented later. This is the same disease as a 10-K/A restatement, just hiding behind a reclassification label instead of a restatement label -- easy to wave off as "just relabeling" without noticing that allocating revenue between the new buckets required judgment calls that are themselves an artifact of today.`,
    answer: `It's a lookahead because the CONTENT of the historical rows changed using a segment definition and allocation methodology that didn't exist at the time -- a quant backtesting two years ago could only have seen the old North America/International split, never an E-commerce/Stores number for that period. The filing date and fiscal period staying unchanged is exactly what makes this easy to miss, since it passes every date-based PIT check while still smuggling in information from the present. The fix is to keep the originally-reported segment structure for any date before the reorganization, and only switch to the new structure going forward, even though that leaves a structural break in the historical feature rather than a clean, continuous panel.`,
    trap: `Treating "the vendor gave every row a consistent, clean segment taxonomy" as a data-quality improvement rather than a PIT risk. Vendors reclassify for exactly this reason -- comparability -- which is genuinely useful for research done TODAY looking backward, but is precisely the property that makes it unsafe to feed into a backtest simulating what was knowable at the time.`,
    followUp: `If your signal genuinely needs a comparable segment history across the reorganization, say tracking E-commerce revenue growth specifically, is there any way to use the reclassified data safely, or does the backtest have to accept the structural break?`,
  },
  {
    id: "qr-pit-20261119-earnings-time-of-day",
    module: "pit",
    title: "Knowing the earnings announcement DATE isn't enough -- you also need to know whether it hit before or after market close",
    difficulty: "warmup",
    question: `A company reports earnings on Tuesday, but your vendor's "announcement date" field just says "2026-03-10" with no time. If the report actually came out at 7am (pre-market) versus 4:30pm (after the close), does that change which day's return you should attribute the earnings reaction to?`,
    thinking: `A bare calendar date collapses two very different real-world timings into one field. A 7am pre-market release means the 9:30 open already reflects it, so that SAME day's full session return is a legitimate same-day reaction -- fine to use in a same-day feature or event study. A 4:30pm after-close release means the market shut for the day without seeing it, so the earliest tradable reaction is the NEXT day's open; crediting the reaction to the report date's own close would be lookahead, scoring a decision against news that only existed after that candle had already printed. When a vendor gives only a bare date with no time flag, default to the conservative assumption -- after-close, next-day reaction -- since assuming same-day availability that wasn't real is the dangerous direction; assuming after-close when it was actually pre-market only costs a missed day of reaction, not a lookahead bug.`,
    answer: `Yes -- a pre-market release means that same day's session already reflects it, so Tuesday's return is a legitimate same-day reaction; an after-close release means the market hasn't seen it yet when it closes, so the earliest valid reaction is Wednesday's open, and crediting it to Tuesday would be lookahead. A bare date with no time field is ambiguous and dangerous: when unsure, default to the conservative assumption (after-close, next-day reaction) rather than risk assuming same-day availability that wasn't real.`,
    python: `import pandas as pd

earnings = pd.DataFrame({
    "ticker": ["AAA", "BBB"],
    "report_date": pd.to_datetime(["2026-03-10", "2026-03-10"]),
    "release_time": ["07:00", "16:30"],   # pre-market vs after-close
})

# parse the time string into minutes-since-midnight, vectorized -- no apply()
hhmm = earnings["release_time"].str.split(":", expand=True).astype(int)
minutes_since_midnight = hhmm[0] * 60 + hhmm[1]

is_premarket = minutes_since_midnight < (9 * 60 + 30)  # before the 9:30 open

# pre-market -> same session already reflects it
# after-close -> earliest reaction is the NEXT session (ignoring weekends/holidays here)
earnings["first_reaction_day"] = earnings["report_date"] + pd.to_timedelta(
    (~is_premarket).astype(int), unit="D"
)
print(earnings[["ticker", "release_time", "first_reaction_day"]])
# AAA (07:00, pre-market) reacts same day 3/10
# BBB (16:30, after-close) reacts next day 3/11`,
    trap: `Assuming the vendor's single "announcement date" field already encodes this correctly. Many vendors default to stamping the date the filing was submitted, or the calendar date in a press release, with no reliable before/after-market flag at all -- you may have to infer it from a separate timestamp field or a secondary intraday price-reaction check.`,
    followUp: `What if the release timestamp is ambiguous between the company's local timezone and UTC, and the company is headquartered in a timezone that crosses market open/close in a way that could flip the before/after classification?`,
  },
  {
    id: "qr-pit-20261120-back-adjusted-futures-roll-lookahead",
    module: "pit",
    title: "A back-adjusted continuous futures series rewrites its ENTIRE history on every roll, so a PIT snapshot taken before the latest roll doesn't match what a live backtest actually saw that day",
    difficulty: "hard",
    question: `Your vendor provides a "continuous" futures price series built by back-adjustment: every time the front-month contract rolls, the entire historical series is shifted by the price gap between the old and new contract, so there's no artificial jump at the roll date. You pull this series fresh today and use it to backtest a strategy over the last five years. What's the point-in-time problem, even though every individual price point is a real, accurately-recorded number?`,
    thinking: `Back-adjustment is a deliberate, useful trick: it removes the pure rollover price gap (new contract minus old contract at the roll) that has nothing to do with the underlying market actually moving, so trend and momentum signals don't see a fake jump every expiry. But the mechanism that makes it useful is exactly what breaks point-in-time integrity -- every roll event adds a new adjustment factor and that factor gets applied retroactively to the WHOLE history behind it, not just going forward. So the value your database holds today for, say, March 2022 is not the value a live strategy running on March 2022 would have seen; it has since been shifted by every roll adjustment that happened between then and today. Pulling "historical" data fresh today for a backtest silently uses information (all the roll gaps that occurred after each historical date) that wasn't knowable on that date. The individual numbers aren't wrong or fabricated, they're just not what was actually observable in real time, which is the same core failure mode as a restated fundamental, just mechanically different.`,
    answer: `Back-adjustment works by retroactively shifting the ENTIRE historical series by each new roll's price gap, so every pull of "today's" continuous series silently incorporates every roll adjustment made after each historical date -- the March 2022 value in today's pull is not the value a live strategy would have seen on that date. This is lookahead through the adjustment mechanism itself, not through any individual price being wrong. The fix is the same discipline as any other point-in-time problem: store (or reconstruct) the series as it stood AS OF each historical date, either by keeping dated vintages of the continuous series or by reconstructing unadjusted front-month prices and rolling them forward only using roll adjustments that had actually occurred by that date.`,
    python: `import pandas as pd

# unadjusted front-month prices across two contracts, with a roll gap
contract_a = pd.Series([100.0, 101.0, 102.0], index=pd.date_range("2026-01-01", periods=3))
contract_b = pd.Series([106.0, 107.0, 108.0], index=pd.date_range("2026-01-04", periods=3))
# the roll gap on 2026-01-04 is 106.0 - 102.0 = 4.0, pure contract-switch noise

roll_date = pd.Timestamp("2026-01-04")
roll_gap = contract_b.iloc[0] - contract_a.iloc[-1]

# back-adjustment AS SEEN TODAY: shift everything before the roll by the gap
adjusted_today = pd.concat([contract_a + roll_gap, contract_b])
print(adjusted_today)
# 2026-01-01 now reads 104.0 -- but a live strategy on 2026-01-01 only ever
# saw contract_a's raw 100.0, since the roll (and its gap) hadn't happened yet

# a point-in-time-correct reconstruction for a backtest dated 2026-01-01
# must use only roll adjustments known BY that date -- here, none yet
pit_as_of_jan1 = contract_a  # no roll has occurred yet as of this date
print(pit_as_of_jan1)`,
    trap: `Assuming back-adjustment is safe because "every number is a real, correctly-computed price." The individual prices ARE real -- the lookahead is in which adjustment factors were applied to them, not in the prices themselves, which is why this bug survives even careful validation that checks prices against the exchange's own tape.`,
    followUp: `An alternative to back-adjustment is a ratio (percentage) adjustment instead of an additive one. Does switching to ratio adjustment fix this point-in-time problem, or does it have exactly the same retroactive-rewrite issue in a different form?`,
  },
  {
    id: "qr-pit-20261121-overnight-settlement-iv-join",
    module: "pit",
    title: "A vendor's end-of-day implied vol, backed out of the official settlement price, isn't actually knowable until after the close -- same date, still lookahead",
    difficulty: "hard",
    question: `You join a daily options "EOD implied vol" field to equity close-level features on the same calendar date -- no off-by-one in the dates at all -- and a same-day short-vol feature backtests unrealistically well. What's the actual lookahead here, and how do you fix it?`,
    thinking: `Every PIT bug you've seen so far has been about picking the wrong DATE. This one shows the same date can still hide a timing problem, because a date is a 24-hour bucket, not a single instant. A listed option's settlement price (the one vendors back out implied vol from) is typically finalized by the exchange or clearinghouse through a process that completes after the regular 4pm close, not at the close itself -- sometimes close to market close, sometimes meaningfully later in the evening. So "today's EOD IV" genuinely did not exist at the moment a same-day, close-based trading decision would have been made; it only existed a few hours later that same calendar date. A backtest that uses it alongside a decision notionally made "at the close" is quietly assuming information from after that moment. The fix isn't about which date to join on -- it's about sequencing within the date: either lag the IV field to the next session for same-day-close decisions, or source a genuinely pre-close intraday IV snapshot.`,
    answer: `The date is correct, but the TIME of day isn't: the settlement price options IV is derived from typically finalizes after the 4pm close, so that day's EOD IV wasn't actually knowable at the moment a same-day close-based decision would be made -- it's a few-hours lookahead hiding inside a single, correctly-dated row. Fix by lagging the IV field to the next trading day for any rule that trades at today's close, or by using a genuine pre-close intraday IV snapshot if the strategy truly needs same-day information.`,
    python: `import pandas as pd

opt = pd.DataFrame({
    "date": pd.to_datetime(["2026-04-01", "2026-04-02"]),
    "eod_iv": [0.28, 0.31],
    # settlement (and the IV backed out of it) isn't finalized until after the close
    "iv_available_time": pd.to_datetime(["2026-04-01 18:30", "2026-04-02 18:45"]),
})
equity_close = pd.DataFrame({
    "date": pd.to_datetime(["2026-04-01", "2026-04-02"]),
    "close": [101.2, 99.8],
    "decision_time": pd.to_datetime(["2026-04-01 16:00", "2026-04-02 16:00"]),
})

merged = equity_close.merge(opt, on="date")
usable_same_day = merged["iv_available_time"] <= merged["decision_time"]
print(usable_same_day.tolist())   # [False, False] -- same date, not yet known at the close

# fix: lag the IV field by one trading day for any same-day-close decision rule
merged["safe_iv"] = merged["eod_iv"].shift(1)
print(merged[["date", "eod_iv", "safe_iv"]])`,
    trap: `Checking only that the join key's DATE has no off-by-one and concluding there's no lookahead -- within-day sequencing (what was known at the specific moment a decision was made) matters just as much as which calendar day a value is dated.`,
    followUp: `Would the same issue apply to a feature built from the VIX settlement price used to cash-settle VIX futures and options on their expiration date?`,
  },
  {
    id: "qr-pit-20261122-scheduled-vs-actual-release-time",
    module: "pit",
    title: "Backtesting on a macro release's SCHEDULED time instead of its actual publish timestamp is its own small lookahead",
    difficulty: "core",
    question: `You're backtesting a strategy that reacts to scheduled economic releases -- say, nonfarm payrolls, always announced at 8:30am ET. Your event calendar stores the scheduled release time, and you use that as the point-in-time timestamp for merge_asof. Is this safe, and if not, what's the actual risk?`,
    thinking: `The scheduled time is usually extremely close to the actual release time for a mature, well-covered release like NFP, so this often looks fine in aggregate backtest statistics. But "usually close" isn't "always exactly right": releases occasionally get delayed by minutes due to technical issues, and -- more importantly for anything with real latency sensitivity -- the exact moment the number becomes available to you depends on your specific data vendor's feed latency on top of the official release time, which varies release to release and vendor to vendor. Using the scheduled time as if it were the knowable time assumes zero latency and zero delay variance, which is itself a lookahead relative to what you could have actually traded on. The size of the bias scales with how latency-sensitive the strategy is: for a daily-rebalance strategy it's probably immaterial, for anything holding for minutes around the release it can be the entire edge.`,
    answer: `Scheduled time is a good approximation but not the same as the actual knowable timestamp -- vendor feed latency and occasional release delays mean the true availability time is scheduled time plus some lag that varies. For a slow strategy this bias is negligible; for anything that trades on the release itself, it's a real lookahead that can inflate backtested edge specifically on the horizon the strategy cares about most. Use the vendor's actual receipt timestamp when you have it, and otherwise pad the scheduled time by a conservative latency buffer.`,
    python: `import pandas as pd

# event calendar only has the SCHEDULED time
events = pd.DataFrame({
    "release": ["NFP"],
    "scheduled_time": pd.to_datetime(["2026-03-06 08:30:00"]),
})

# reality: your vendor's feed didn't actually deliver the number until a bit later,
# and that lag isn't fixed -- it varies release to release
actual_receipt_lag_seconds = 2.4
events["knowable_time"] = events["scheduled_time"] + pd.to_timedelta(
    actual_receipt_lag_seconds, unit="s"
)

ticks = pd.DataFrame({
    "ts": pd.to_datetime(["2026-03-06 08:30:01", "2026-03-06 08:30:03"]),
    "price": [100.0, 100.5],
})

# using scheduled_time directly would let the backtest "trade" on the 08:30:01 tick,
# a tick that happened BEFORE the number was actually knowable at 08:30:02.4
safe = pd.merge_asof(
    ticks, events, left_on="ts", right_on="knowable_time", direction="backward"
)
print(safe[["ts", "release"]])`,
    trap: `Treating "the release is scheduled and essentially always on time" as equivalent to "the scheduled timestamp is the correct point-in-time knowable timestamp," which silently removes exactly the few seconds of latency that any genuinely latency-sensitive strategy is actually trying to compete on.`,
    followUp: `How would you even estimate a realistic feed-latency distribution to pad with, if your vendor doesn't give you receipt timestamps directly?`,
  },
  {
    id: "qr-pit-20261123-macro-release-first-print-vs-revised",
    module: "pit",
    title: "A macro data vendor's history shows the FINAL revised GDP number at each historical date -- not the first print that was actually knowable at the time",
    difficulty: "core",
    question: `You're building a feature off quarterly GDP growth and pull a vendor's historical GDP series to backtest against. Months later, you realize your backtested feature could never have been computed with the numbers you actually used. What went wrong, and is this really a point-in-time violation if the final number is "more accurate"?`,
    thinking: `Government statistical releases get revised, often more than once, as more complete source data comes in -- the GDP number a vendor shows for "Q1 2024" today is usually the final, fully-revised figure, not the initial advance estimate that was the only number anyone actually had on the release date. If your backtest used the final revised number at the date of the ORIGINAL release, you're using information nobody possessed yet -- it's lookahead, full stop, regardless of how much more accurate the final number turns out to be. "More accurate" is irrelevant to point-in-time correctness; what matters is what was knowable on that date. You need a vendor series that preserves vintages -- the value AS FIRST REPORTED on each release date, plus (separately, if you want it) the revision history for a different kind of feature entirely.`,
    answer: `Standard vendor series usually store the final, fully-revised figure under the original release date, not the number that was actually published that day -- using it is lookahead even though it's "more accurate," because point-in-time correctness is about what was knowable then, not what was true in hindsight. You need a vintage-aware ("real-time") data series that preserves the first-reported value per release date; the revision itself can be a separate, deliberately-lagged feature if you want to use it at all.`,
    python: `import pandas as pd

# WRONG: this vendor series stores the FINAL revised value under the
# ORIGINAL release date -- using it in a backtest as of that date is lookahead
final_series = pd.DataFrame({
    "release_date": ["2024-04-25", "2024-04-25", "2024-04-25"],
    "gdp_growth": [1.6, 1.6, 1.6],   # this is the fully-revised number, always
})

# RIGHT: a vintage ("real-time") series keyed by (release_date, vintage)
# preserves what was actually published on each date
vintage_series = pd.DataFrame({
    "release_date": ["2024-04-25", "2024-05-30", "2024-06-27"],
    "vintage": ["advance", "second", "third"],
    "gdp_growth": [1.6, 1.3, 1.4],  # advance estimate differed from later revisions
})

# a backtest as of 2024-04-25 may ONLY use the "advance" row
as_known_then = vintage_series[vintage_series["vintage"] == "advance"]`,
    trap: `Treating "the vendor's number is more accurate now" as a defense against a lookahead finding -- accuracy and point-in-time knowability are two completely separate axes, and only the second one matters for backtest validity.`,
    followUp: `If you wanted to build a feature off the SIZE of a GDP revision itself (first print vs. final), when is that feature actually available for use, given the final number isn't known until much later?`,
  },
  {
    id: "qr-pit-20261124-index-reconstitution-announcement-vs-effective-date",
    module: "pit",
    title: "An index addition is announced days before it takes effect -- trading on the announcement date instead of the effective date is its own lookahead/timing bug",
    difficulty: "core",
    question: `S&P tells the market a stock will be added to the S&P 500 several trading days before the change actually takes effect, specifically so index funds can accumulate the position in advance. If your backtest buys the stock on the announcement date because that's "when you learned about it," is that a fair point-in-time assumption, or does it still introduce a bug?`,
    thinking: `This is actually the one case where trading on the announcement date IS legitimately point-in-time -- the announcement itself is public, knowable information on that date, so using it isn't lookahead in the usual sense. The real bug is subtler and about market mechanics, not information timing: you know the same thing every index fund and every other strategy chasing the reconstitution trade also knows, at the same moment, and a predictable multi-day wave of forced buying between announcement and effective date moves the price well before the effective date arrives. A backtest that buys at the announcement-date closing price and assumes it actually gets that price is implicitly assuming no market impact and no competition for the trade, when in practice the price has already run by the time you'd execute. The point-in-time question here isn't "did I know this in time," it's "did my fill-price assumption account for everyone else knowing it too."`,
    answer: `Using the announcement date is correctly point-in-time -- it's public information on that date, not lookahead. The bug is a market-impact and crowding assumption: the announcement triggers predictable multi-day forced buying from every index-tracking fund before the effective date, which moves the price well before you'd actually be able to execute, so assuming you get the announcement-day close is unrealistic. Model the expected price drift and execution cost over the announcement-to-effective window instead of treating the trade as free.`,
    python: `import pandas as pd

# toy illustration: price drifts up over the announcement-to-effective window
# because every index fund is buying the same name at the same time
dates = pd.date_range("2026-03-01", periods=6, freq="D")
announce_idx, effective_idx = 0, 4
price = pd.Series([100.0, 101.5, 103.0, 104.2, 105.0, 105.1], index=dates)

naive_fill = price.iloc[announce_idx]  # assumes you trade right at the announcement price
realistic_fill = price.iloc[announce_idx + 1 : effective_idx + 1].mean()  # drift priced in

print(f"naive assumed cost basis: {naive_fill}")
print(f"realistic cost basis after crowding drift: {realistic_fill:.2f}")
# the gap between these two numbers is the mispriced edge the naive backtest invents`,
    trap: `Treating "the announcement date is public information" as the end of the point-in-time analysis, and missing that the real issue -- everyone trading the same predictable flow at once -- is a market-impact problem a clean information-timing argument doesn't address.`,
    followUp: `How would you estimate the realistic execution cost for this trade without actually having traded the flow historically yourself?`,
  },
  {
    id: "qr-pit-20261125-form4-transaction-date-vs-filing-date",
    module: "pit",
    title: "SEC Form 4 insider-trading filings carry a transaction date and a separate filing date that can lag it by up to two business days -- only one of them gates when your signal could actually have known about the trade",
    difficulty: "core",
    question: `You're building an insider-buying signal from SEC Form 4 filings, the forms company insiders must submit disclosing their own trades. Each filing has a transaction_date, when the insider actually bought or sold, and a filing_date, when the form was submitted to the public EDGAR system. Which date should your backtest use to decide when this information entered your point-in-time universe, and why does it matter?`,
    thinking: `This is the same availability-date-versus-event-date question you'd ask about any other data source, just hidden inside a filing most people think of as the data point itself rather than a disclosure with its own lag. The transaction date just records when the insider traded -- that fact is private until disclosed, and insiders are given up to two business days to actually file. A backtest that triggers off transaction_date is implicitly assuming your signal knew about the purchase before the public, and often before the insider's own compliance department, did. The only date that reflects what the market could actually act on is filing_date, or more precisely EDGAR's public acceptance timestamp if you have access to it.`,
    answer: `Use filing_date, or more precisely EDGAR's public acceptance timestamp, never transaction_date. The transaction date just records when the insider traded -- it's private until disclosed, and the reporting rule gives them up to two business days to file. A backtest that triggers off transaction_date assumes your signal knew about the purchase before the public did, which is a lookahead exactly as serious as any other availability-date mistake, just disguised inside a filing people tend to treat as a single timestamped fact rather than a disclosure with its own reporting lag.`,
    python: `import pandas as pd

filings = pd.DataFrame({
    "insider": ["CFO_A", "CEO_B"],
    "transaction_date": pd.to_datetime(["2026-03-02", "2026-03-05"]),  # Monday, Thursday
    "filing_date": pd.to_datetime(["2026-03-04", "2026-03-06"]),       # up to 2 biz days later
})

# wrong: treats the trade itself as the moment the signal could have known
naive_signal_date = filings["transaction_date"]

# correct: the signal can only act once the filing is actually public
pit_signal_date = filings["filing_date"]

filings["reporting_lag_days"] = (filings["filing_date"] - filings["transaction_date"]).dt.days
print(filings[["insider", "transaction_date", "filing_date", "reporting_lag_days"]])
# a backtest keyed off transaction_date effectively trades up to 2 days before anyone else could know`,
    trap: `Assuming the date field closest in name to the underlying event, transaction_date, is automatically the right point-in-time anchor, when the actual question is always when the information became knowable to you, not when the thing it describes happened.`,
    followUp: `Amended Form 4s exist too, correcting an earlier filing -- if an amendment changes the reported share count weeks later, should your point-in-time feature use the original filing's number or the corrected one?`,
  },
  {
    id: "qr-pit-20261126-mutable-snapshot-vs-append-only-log",
    module: "pit",
    title: "Slicing df.loc[:as_of_date] on a nightly-refreshed table isn't point-in-time safe if old rows get silently overwritten in place",
    difficulty: "hard",
    question: `Your backtest pulls fundamentals with df.loc[:as_of_date] on a DataFrame you refresh nightly from the vendor's API, trusting that slicing up to as_of_date gives you a point-in-time-correct view. A teammate points out this isn't actually point-in-time safe. Why not, and what's the fix?`,
    thinking: `Slicing by date only protects you if the ROWS themselves never change after they're written -- but a nightly refresh that calls the vendor's current API and overwrites your local table doesn't just add new rows, it can silently REWRITE old ones, because the vendor itself restates fundamentals (a 10-K/A amendment, a corrected EPS figure) and their API only serves today's current belief about history, not what it believed on any given past date. So df.loc[:as_of_date] slices the DATE correctly, but the value sitting at that date might be last night's restated number, not what was actually knowable on as_of_date -- the slice operation is fine, the underlying table just silently lost its point-in-time history the moment you overwrote it in place. The fix is architectural, not a smarter slice: store every vendor pull as its own immutable, timestamped record, keyed by both the data's own date AND the ingestion timestamp, and for query date D, select the row with the latest ingestion timestamp that is still <= D, instead of whatever value happens to be on disk today.`,
    answer: `Slicing by date only gives a point-in-time-correct view if the underlying values never change after being written. A nightly refresh that overwrites rows in place destroys that -- it silently replaces old values with the vendor's latest restated numbers, so df.loc[:as_of_date] returns today's current belief about that date, not what was actually knowable then. The fix is to store every pull as an immutable, timestamped record (an append-only table keyed by both the reported date and the ingestion timestamp) and, for a query date D, select the latest ingestion-timestamped row that is still <= D.`,
    python: `import pandas as pd

# WRONG: overwriting rows in place destroys point-in-time history
history = pd.DataFrame({"fiscal_date": ["2024-03-31"], "eps": [1.10]})
# ... six months later, the vendor restates the same fiscal_date's EPS
history.loc[history["fiscal_date"] == "2024-03-31", "eps"] = 1.15
# any query for fiscal_date 2024-03-31 now sees 1.15, even for an as_of_date
# back when only 1.10 had ever been reported -- the correction leaked backward

# RIGHT: append-only log, one immutable row per (fiscal_date, ingested_at)
log = pd.DataFrame({
    "fiscal_date": ["2024-03-31", "2024-03-31"],
    "ingested_at": pd.to_datetime(["2024-04-15", "2024-09-20"]),
    "eps": [1.10, 1.15],
})

def eps_as_known_on(as_of_date: str, fiscal_date: str) -> float:
    as_of = pd.Timestamp(as_of_date)
    rows = log[(log["fiscal_date"] == fiscal_date) & (log["ingested_at"] <= as_of)]
    return rows.sort_values("ingested_at")["eps"].iloc[-1]

print(eps_as_known_on("2024-05-01", "2024-03-31"))  # 1.10 -- restatement not out yet
print(eps_as_known_on("2024-10-01", "2024-03-31"))  # 1.15 -- after the restatement`,
    trap: `Assuming "I slice by date, so I'm point-in-time safe" without asking whether the table being sliced is itself immutable -- the slicing logic can be perfectly correct while the data underneath it quietly loses its history every night.`,
    followUp: `If storage cost makes keeping every historical snapshot impractical, what's the minimum you need to keep to stay point-in-time correct without storing a full daily copy of the whole table forever?`,
  },
  {
    id: "qr-pit-20261127-futures-roll-contango-pit",
    module: "pit",
    title: "A continuous futures series built by naively splicing front-month contracts bakes a price-level jump into the seam, on top of any real roll yield",
    difficulty: "core",
    question: `You build a "continuous" crude oil futures series by, on each contract's expiry, switching to whichever contract is now front-month and just concatenating prices -- no adjustment at the seam. The resulting series shows a strange, persistent downward drift over years even though spot oil didn't fall nearly that much. A teammate says "that's just contango." Is that the right diagnosis, and what does it mean for any PIT-sensitive signal built on this series?`,
    thinking: `Separate two different things that both get called "contango-related" but behave very differently for point-in-time correctness. First, the real, known-in-advance economic structure: when the futures curve is in contango, each successive contract trades at a premium to the one behind it, and rolling from an expiring contract to the next one systematically buys at a higher price -- across years that compounds into a real, persistent return drag that's a legitimate feature of holding a long futures position, not a PIT bug. Second, the splicing-mechanics bug your teammate's "that's just contango" answer glosses over: concatenating raw, unadjusted prices across the roll date creates a price-level discontinuity -- the series jumps by whatever the price gap between the two contracts happened to be at that exact moment -- and if that jump isn't back-adjusted the way a stock split is, any feature computed as a raw price change straddling a roll date mixes a genuine return with a pure instrument-switching artifact that has nothing to do with the market moving. Back-adjust the historical prices at each roll, shifting the whole history before the roll by the contract gap exactly like a stock split adjustment, so the adjusted series reflects a real, roll-yield-inclusive P&L path, and keep the raw, unadjusted price for anything that genuinely needs to know the literal traded price on a given historical date, such as margin or settlement calculations.`,
    answer: `Two distinct things are both loosely called "contango issues" here. The slow downward drift from persistently rolling into a higher-priced next contract is real, economically meaningful roll cost -- not a bug, and not a PIT issue, since a position holder genuinely experiences it. The separate, genuine PIT bug is splicing raw unadjusted prices across the roll date: that creates a price-level jump purely from switching instruments, unrelated to any market move, and any raw price-change feature spanning a roll date will mix that artifact into its signal. Fix by back-adjusting the historical series at each roll, the same way a stock split gets adjusted, and keep the raw unadjusted price series separately for anything that needs the literal traded price on a historical date.`,
    python: `import pandas as pd

# two contracts' overlapping prices around a roll date
front = pd.Series([80.0, 81.0, 82.0], index=pd.date_range("2024-03-18", periods=3))
next_contract = pd.Series([82.6, 83.5, 84.0], index=pd.date_range("2024-03-20", periods=3))

# WRONG: naive concat creates a price jump from 82.0 straight to 83.5 --
# that 1.5 gap is purely the instrument switch, not a market move
naive = pd.concat([front[:"2024-03-19"], next_contract["2024-03-21":]])
print(naive.pct_change().round(4).to_numpy())

# RIGHT: back-adjust the history BEFORE the roll by the gap observed
# AT the roll, so the adjusted series has no artificial jump
roll_gap = next_contract.iloc[0] - front.iloc[-1]   # 82.6 - 82.0 = 0.6
adjusted_front = front + roll_gap
adjusted = pd.concat([adjusted_front[:"2024-03-19"], next_contract["2024-03-21":]])
print(adjusted.pct_change().round(4).to_numpy())`,
    trap: `Fixing the splicing artifact by back-adjusting prices, then concluding the roll-yield drag itself was also "just a bug" that's now gone. The adjustment removes the fake instrument-switch jump; it does not remove the real, economically genuine cost of persistently rolling into a more expensive contract in a contango market -- that drag correctly survives in the adjusted series.`,
    followUp: `If the curve flips from contango to backwardation partway through your history, does the back-adjustment logic need to change, or does the same mechanism handle both regimes automatically? (The same mechanism handles both -- back-adjusting by whatever gap is actually observed at each roll works whether that gap is positive or negative; backwardation just means the adjustment runs the other direction, adding a boost to history instead of a drag, with no special-casing required.)`,
  },
  {
    id: "qr-pit-20261128-full-sample-cointegration-hedge-ratio-leakage",
    module: "pit",
    title: "A pairs-trade hedge ratio estimated once over the full history is a static look-ahead baked into every early trade",
    difficulty: "core",
    question: `You're backtesting a pairs-trading strategy on two cointegrated stocks. You estimate the hedge ratio once with a regression over the entire five-year history, then use that fixed ratio to build the spread and trade a trailing z-score of it every day going forward. The trailing z-score itself only uses trailing data. Is the backtest point-in-time safe, and if not, where's the leak?`,
    thinking: `Separate the two quantities that go into the trade: the z-score's own trailing window is fine, that part genuinely only looks backward from each date. But the hedge ratio itself was estimated using the WHOLE five years, including years of future data relative to any early trading day in the backtest -- so on day 50 of a 1250-day history, you're trading a spread built from a ratio that could only have been known after seeing years of data that hadn't happened yet. A live trader on day 50 would have had to estimate the hedge ratio from only the data available up to day 50, which would almost certainly be a noisier, different ratio than the one calculated with the benefit of five years of hindsight -- and a hedge ratio estimated with more data is mechanically more stable and closer to the two stocks' true long-run relationship, which can make the spread look more cleanly mean-reverting in a backtest than it would have looked live. The fix is the same shape as every other PIT fix in this module: re-estimate the hedge ratio on a rolling or expanding window using only data up to each trading date, not once over the full sample.`,
    answer: `The trailing z-score is fine, but the hedge ratio was estimated using the full five-year sample, including years of future data relative to early trading days in the backtest -- a live trader on day 50 could never have had a ratio estimated with five years of hindsight. That full-sample ratio is mechanically more stable than what you could have known in real time, which can make the spread look more reliably mean-reverting than it genuinely would have traded. Fix by re-estimating the hedge ratio on a rolling or expanding window using only data available as of each date, the same discipline applied to every other input in the backtest.`,
    python: `import numpy as np

rng = np.random.default_rng(0)
n = 1250
common_factor = np.cumsum(rng.normal(0, 1, n))
stock_a = common_factor + rng.normal(0, 0.5, n)
stock_b = 0.8 * common_factor + rng.normal(0, 0.5, n)

# WRONG: one hedge ratio, fit on the WHOLE history, used from day one onward
full_sample_beta = np.polyfit(stock_b, stock_a, 1)[0]

# RIGHT: expanding-window beta, using only data available as of each date --
# the early-history estimate is noisier, exactly as it would have been live
betas = np.full(n, np.nan)
for t in range(60, n):          # need a minimum history before estimating at all
    betas[t] = np.polyfit(stock_b[:t], stock_a[:t], 1)[0]

print("full-sample beta (leaky):   ", round(full_sample_beta, 3))
print("expanding beta at day 100:  ", round(betas[100], 3))
print("expanding beta at day 1200: ", round(betas[1200], 3))
# the expanding estimate converges toward the full-sample number only late --
# early trading days in the backtest never actually had access to that number`,
    trap: `Assuming the leak is fixed because the trading RULE (enter when z-score crosses a threshold) only uses trailing data -- a rule can be perfectly trailing-only while one of its upstream static inputs, like a hedge ratio or a correlation threshold, was estimated with the whole sample.`,
    followUp: `If re-estimating the hedge ratio on every rolling window makes the spread and its z-score noisier and less obviously profitable, is that evidence the new backtest is wrong, or evidence the original one was leaking? (Evidence the original was leaking -- a noisier, less obviously profitable result from a correctly-specified point-in-time backtest is the expected, honest outcome; a cleaner result from the full-sample version was partly an artifact of using information that wasn't actually available at trade time.)`,
  },
  {
    id: "qr-pit-20261129-confirmed-vs-estimated-earnings-date-leakage",
    module: "pit",
    title: "A vendor's earnings-calendar history shows the CONFIRMED announcement date, not the ESTIMATED date that was actually knowable before the company confirmed it",
    difficulty: "hard",
    question: `You're building a pre-earnings-drift feature that enters a position n days before a company's earnings announcement, using a vendor's earnings calendar table. The backtest looks great. What's a common point-in-time flaw with this setup, specifically around the announcement date field itself?`,
    thinking: `Earnings dates aren't fixed years in advance -- most companies only confirm the exact date a few weeks (sometimes just days) before reporting; before that, data vendors carry an ESTIMATED date based on the prior year's pattern, which frequently shifts. If the vendor's historical table has been overwritten in place to show the final CONFIRMED date for every past quarter, your backtest is trading as if it always knew the exact, now-confirmed date well in advance -- when in live trading, on that same day n periods before the actual confirmed date, you'd only have had the vendor's earlier, less precise ESTIMATE, which could easily have pointed to a different date entirely. This is the same point-in-time discipline issue as other PIT bugs in this module, but it's easy to miss specifically here because "earnings date" feels like a fixed, knowable fact about a company rather than a forecast that updates over time -- the mistake is treating a field that behaves like a revised time series (estimated, then confirmed) as if it were a static attribute.`,
    answer: `Earnings dates are often only ESTIMATES until a company confirms them a few weeks out; a vendor's historical table frequently stores the final confirmed date for all past quarters, overwritten in place. A backtest that reads "days until earnings" from that field is unknowingly using information -- the exact confirmed date -- that wasn't actually available that far in advance live. The fix is to snapshot the vendor's as-of-that-date estimate (or an append-only log of date revisions) rather than reading the latest, fully-confirmed value.`,
    python: `import pandas as pd

# vendor's table AS STORED TODAY: shows the final confirmed earnings date
# for every historical quarter, as if it had always been known
earnings_confirmed_table = pd.DataFrame({
    "quarter": ["Q1", "Q2", "Q3"],
    "confirmed_date": pd.to_datetime(["2024-04-25", "2024-07-26", "2024-10-24"]),
})

# what a vendor's as-of-the-day feed actually showed 30 days before each
# quarter's eventual confirmed date -- still just an estimate, often off
# by several days from what later got confirmed
estimated_30d_prior = pd.to_datetime(["2024-04-22", "2024-07-30", "2024-10-18"])

naive_days_to_earnings = (earnings_confirmed_table["confirmed_date"]
                           - pd.Timestamp("2024-04-01")).dt.days
# this uses the FINAL confirmed date even on a day when only the earlier,
# less accurate estimate was actually knowable

print(pd.DataFrame({
    "quarter": earnings_confirmed_table["quarter"],
    "confirmed_date": earnings_confirmed_table["confirmed_date"].dt.date,
    "estimate_knowable_30d_prior": estimated_30d_prior.date,
}))
# the gap between the two columns is exactly the point-in-time leak --
# a feature keyed off "confirmed_date" alone can't reconstruct what was
# actually knowable on any given historical day`,
    trap: `Assuming this only matters for a tiny handful of outlier companies that reschedule earnings dramatically -- estimate-to-confirmed drift of a few days is routine and widespread across most names, so a "days until earnings" feature built on the confirmed field is systematically, not occasionally, leaking a few days of foresight across the whole universe.`,
    followUp: `How would you build this feature correctly without an append-only log of date revisions already on hand? (Approximate it conservatively using the prior year's confirmed date plus a buffer, since that's closer to what a live estimate would have looked like, and treat the feature's precision as inherently noisier than the confirmed-date version -- the honest, degraded version is the correct benchmark, not a reason to fall back to the leaky one.)`,
  },
  {
    id: "qr-pit-20261130-form-13d-13g-disclosure-lag",
    module: "pit",
    title: "Form 13D/13G beneficial ownership filings: a 10- or 45-day disclosure lag between crossing the threshold and the filing going public",
    difficulty: "core",
    question: `You build a feature off SEC Form 13D/13G filings -- a signal flags when an investor's reported ownership stake crosses 5% of a company. You timestamp the feature using the date the filer's stake ACTUALLY crossed 5%, which is stated inside the filing itself. What's wrong with that choice?`,
    thinking: `A Form 13D or 13G discloses that an investor crossed the 5% ownership threshold, but it is filed AFTER the fact, with a lag the SEC itself grants: an activist-intent 13D has up to 10 days to file after crossing the threshold, while a passive 13G filer can have as long as 45 days after quarter-end, depending on filer type -- either way, the market, and your backtest, could not have known about the crossing on the date the filing says it happened, only once the filing actually posted to EDGAR. Timestamping the feature with the "as of" date written inside the document instead of the filing's own public availability date is the exact same class of error as using a 10-Q's fiscal period-end date instead of its filing date -- the content's own internal "as of" date is never the right point-in-time stamp; only "when could the public actually have read this" is.`,
    answer: `The filing's internal "crossed 5% on this date" is not when the public could know it -- the filer has a lag (up to 10 days for an activist 13D, up to 45 days after quarter-end for a passive 13G) before the filing is actually made public on EDGAR. Timestamp the feature using the filing's EDGAR acceptance date, not the ownership-crossing date written inside it, the same discipline as any other filing-vs-event-date gap.`,
    python: `import pandas as pd

filings = pd.DataFrame({
    "filer": ["Fund A", "Fund B"],
    "crossed_5pct_date": pd.to_datetime(["2026-03-01", "2026-03-10"]),
    "edgar_filed_date": pd.to_datetime(["2026-03-11", "2026-04-24"]),  # 10d / 45d lag
})

# WRONG: using the date written inside the filing -- not public knowledge yet
filings["wrong_pit_date"] = filings["crossed_5pct_date"]

# RIGHT: a signal built on this filing can only act once it's actually public
filings["correct_pit_date"] = filings["edgar_filed_date"]

filings["lag_days"] = (filings["edgar_filed_date"] - filings["crossed_5pct_date"]).dt.days
print(filings[["filer", "crossed_5pct_date", "edgar_filed_date", "lag_days"]])`,
    trap: `Assuming every 13D/13G carries the same lag -- an activist 13D's 10-day window is much tighter than a passive institution's 13G, which can run to 45 days after quarter-end, so a single hardcoded lag assumption applied to both filing types either overstates the activist case's leakage risk or badly understates the passive case's.`,
    followUp: `Does an AMENDED 13D/A filing (reporting a change in an already-disclosed position) carry the same disclosure timeline as the original? (Amendments generally must be filed "promptly" after a material change, which is less precisely defined than the original 10-day window -- in practice this means the same PIT discipline applies, use the amendment's own EDGAR filing date, but the lag itself is less predictable and worth flagging as noisier in the feature.)`,
  },
  {
    id: "qr-pit-20261201-updated-at-column-not-knowledge-date",
    module: "pit",
    title: "A database updated_at column reflects the last touch by ANY process, not when you actually learned the fact",
    difficulty: "hard",
    question: `Your fundamentals table has an updated_at timestamp column, and your pipeline uses it as the point-in-time "as of" date -- the moment you could have known each value. A backtest built this way looks suspiciously good. What's the likely bug?`,
    thinking: `updated_at usually means "the last time any write touched this row," and that's a much broader category of event than "the moment this specific fact became knowable." A nightly ETL job doing routine maintenance -- re-running a schema migration, backfilling a new column for old rows, deduplicating, or simply re-writing the table during a vendor re-sync -- bumps updated_at on rows whose actual underlying fact (say, last quarter's reported revenue) was knowable months earlier. If that incidental re-touch happens to land right before a profitable period in your backtest, you've accidentally let the row's timestamp drift close to "now," making old information look like it just became available -- a lookahead bias that's invisible unless you specifically ask "what does this timestamp actually measure." The fix is to track knowledge explicitly: a dedicated first_seen_at or as_of field set once, at ingestion, and never touched again by later unrelated writes, so that the PIT timestamp always means exactly one thing -- when this specific value was first knowable -- rather than "whenever this row was last written for any reason."`,
    answer: `updated_at typically tracks the last write to a row for ANY reason -- a migration, a backfill, a routine re-sync -- not specifically when that row's fact became knowable. Using it as the PIT cutoff risks silently importing lookahead bias whenever a row gets incidentally re-touched well after its real knowledge date. The fix is a dedicated, write-once first_seen_at (or as_of) field set at ingestion time and never updated by unrelated downstream writes, so the timestamp means exactly "when could we have known this," nothing else.`,
    python: `import pandas as pd

rows = pd.DataFrame({
    "ticker": ["AAA", "AAA", "BBB"],
    "fiscal_quarter_end": pd.to_datetime(["2023-12-31", "2024-03-31", "2023-12-31"]),
    "revenue": [120.0, 135.0, 88.0],
    # updated_at got bumped for ALL rows by an unrelated schema migration on 2024-06-01,
    # even though AAA's Q4 2023 number was actually knowable back in Feb 2024
    "updated_at": pd.to_datetime(["2024-06-01", "2024-06-01", "2024-02-10"]),
    # first_seen_at was set once, at original ingestion, and never touched again
    "first_seen_at": pd.to_datetime(["2024-02-08", "2024-05-09", "2024-02-10"]),
})

as_of = pd.Timestamp("2024-03-01")

# WRONG: using updated_at drops AAA's Q4 2023 row entirely (looks "not yet known"),
# even though it genuinely was knowable by March 1st
wrong = rows[rows["updated_at"] <= as_of]
print(wrong["ticker"].tolist())  # ["BBB"] -- AAA's real Q4 number silently excluded

# RIGHT: first_seen_at correctly includes it
right = rows[rows["first_seen_at"] <= as_of]
print(right["ticker"].tolist())  # ["AAA", "BBB"]`,
    trap: `Assuming any timestamp column that sounds like it means "when this became available" actually measures that -- always check what event in the ETL pipeline sets or updates that column; a column can be named plausibly and still measure the wrong thing.`,
    followUp: `How would you catch this bug without access to the ETL source code? (Look for suspicious correlation between updated_at values and unrelated infrastructure events -- large batches of otherwise-unrelated rows all getting the identical updated_at timestamp on the same day is the signature of a bulk operation like a migration or re-sync, not of thousands of unrelated facts genuinely becoming knowable at the exact same instant.)`,
  },
  {
    id: "qr-pit-20261202-multiday-closure-breaks-fixed-lag",
    module: "pit",
    title: "A fixed N-trading-day reporting lag silently miscounts across an unscheduled multi-day market closure",
    difficulty: "core",
    question: `You impose a fixed 2-trading-day reporting lag on a fundamentals feed (data reported on day T becomes usable on T+2 trading days). During a multi-day unscheduled market closure -- say, several consecutive days the exchange was shut for a weather emergency -- what breaks about this fixed lag, and how do you catch it?`,
    thinking: `A fixed N-trading-day lag is only as correct as your definition of "trading day" -- if your trading-day calendar was built from a standard holiday calendar library and doesn't know about an unscheduled, one-off closure, it will count days as "trading days" that the market was actually shut for, understating the true lag by exactly the number of closure days it doesn't know about. The report that was supposedly usable "2 trading days later" might actually still be ahead of when trading resumed and the market could have reacted to it. The general lesson: a reporting-lag calculation is only as trustworthy as the calendar it's counting against, and any gap between your calendar's notion of "trading day" and the market's actual, sometimes-unscheduled calendar silently corrupts the lag, exactly during the rare events (crises, closures) that also tend to be the periods a backtest cares most about getting right.`,
    answer: `The fixed lag is only correct if your trading-day calendar matches the market's ACTUAL calendar, including unscheduled closures -- if your calendar library doesn't know about a weather-emergency shutdown, it keeps counting those closed days as trading days, miscounting the true lag by exactly that many days. Catch it by cross-checking your trading-day calendar against a maintained, exchange-specific calendar library or vendor-confirmed closure list, especially around known crisis periods.`,
    python: `import pandas as pd
from pandas.tseries.offsets import CustomBusinessDay
from pandas.tseries.holiday import USFederalHolidayCalendar

# generic calendar: has no idea about an unscheduled multi-day closure
generic_bday = CustomBusinessDay(calendar=USFederalHolidayCalendar())

# corrected calendar: the unscheduled closure dates added explicitly
closure_dates = ["2012-10-29", "2012-10-30"]  # example emergency closure
corrected_bday = CustomBusinessDay(
    calendar=USFederalHolidayCalendar(),
    holidays=closure_dates,
)

report_date = pd.Timestamp("2012-10-26")

# "2 trading days later" computed on each calendar -- they disagree
generic_available = report_date + 2 * generic_bday
corrected_available = report_date + 2 * corrected_bday

print("generic calendar says usable from:  ", generic_available.date())
print("corrected calendar says usable from:", corrected_available.date())
# the generic calendar undercounts the lag by exactly the closure days`,
    trap: `Assuming a generic business-day calendar (just skipping weekends and standard federal holidays) is a safe enough approximation for reporting-lag math most of the time -- it is, right up until a genuine market-wide unscheduled closure happens, which is precisely the kind of rare, high-stakes period a careful PIT backtest most needs to get right.`,
  },
  {
    id: "qr-pit-20261203-purge-gap-must-cover-label-horizon-too",
    module: "pit",
    title: "A walk-forward purge gap sized only to the feature lookback still leaks -- the forward-return LABEL needs its own embargo",
    difficulty: "hard",
    question: `Your walk-forward split correctly purges a gap before each test fold sized to your longest feature's lookback window, so no feature straddles the train/test boundary. Your model's target, though, is a 10-trading-day-forward return. Is the feature-sized purge gap enough to make this split point-in-time safe, or is there a second leak hiding in the label itself?`,
    thinking: `A purge gap sized to the feature lookback protects against one direction of leakage: a feature that looks BACKWARD from a training row shouldn't be built from data that falls inside the test period. But the forward-return label looks the OPPOSITE direction -- a training row dated 3 days before the test period starts, with a 10-day-forward label, has its target computed using prices up to 7 days INTO the test period. Training on that row means the model has effectively seen outcomes from inside the window it's later evaluated against, even though neither the row's date nor its feature values fall inside the test period at all. The purge needs to run in both directions: back from the test start by the longest feature lookback (protects features), AND forward from the test start by the label horizon, applied as an embargo on the END of the training window (protects against the label itself reading into the future you're testing on).`,
    answer: `No -- the feature-lookback purge only protects against features reading backward into the test period; it says nothing about the label, which reads FORWARD. A training row dated just before the test period starts, with a 10-day-forward return as its target, has that target computed from prices extending days into the test window itself, so the model effectively trains on outcomes from inside the period it's later scored against. The training window needs an additional embargo at its end sized to the label horizon, not just the purge gap sized to the feature lookback -- the two protect against leaks in opposite directions and neither one substitutes for the other.`,
    python: `import pandas as pd

dates = pd.date_range("2026-01-01", periods=30, freq="B")
df = pd.DataFrame({"date": dates, "feature": range(30)})

test_start = dates[20]
feature_lookback_days = 5
label_horizon_days = 10

# WRONG: purge only accounts for the feature's backward-looking lookback
train_end_feature_only = test_start - pd.tseries.offsets.BDay(feature_lookback_days)
train_wrong = df[df["date"] <= train_end_feature_only]

# RIGHT: also embargo training rows whose forward label window would
# extend into (or past) the test period -- purge by BOTH horizons
train_end_with_label_embargo = test_start - pd.tseries.offsets.BDay(
    feature_lookback_days + label_horizon_days
)
train_right = df[df["date"] <= train_end_with_label_embargo]

print("test starts:                          ", test_start.date())
print("feature-only purge keeps rows through:", train_wrong["date"].max().date())
print("label-aware embargo keeps rows through:", train_right["date"].max().date())
# the gap between the two is exactly the label horizon -- those extra
# rows have a 10-day-forward label that already reads into the test set`,
    trap: `Sizing the purge gap to "the longest lookback in the pipeline" and treating that as a single number covering every leak path -- a feature's lookback and a label's forward horizon are leaks in opposite temporal directions, and a purge gap large enough for one can be far too small (or simply pointed the wrong way) for the other.`,
    followUp: `If you're predicting a 10-day-forward return but your embargo only accounts for 5 days because that's what the feature lookback happened to be, how would this bug actually show up in practice -- a crash, a wrong number, or something subtler? (Subtler and worse: nothing crashes, the backtest runs fine, and the model's walk-forward validation score comes back BETTER than its true live performance will be, because the last few training rows near each fold boundary are quietly informative about outcomes the test fold is supposed to be blind to.)`,
  },
  {
    id: "qr-pit-20261204-form-8k-furnished-vs-filed-disclosure-timing",
    module: "pit",
    title: "Form 8-K material events: 'filed' items have a 4-business-day deadline, 'furnished' items effectively don't",
    difficulty: "hard",
    question: `You're building a point-in-time event feature off SEC Form 8-K filings -- things like executive departures, material agreements, and earnings press releases. You impose a flat "must be public by close of filing day" rule and move on. What's the specific timing gap this misses, and which item types does it bite hardest?`,
    thinking: `Form 8-K isn't one uniform disclosure obligation -- the SEC splits its items into "filed" and "furnished" categories, and they carry genuinely different legal deadlines. Most items (an executive change, a material agreement) are FILED, with a hard 4-business-day clock from the triggering event. But the earnings press release item and Regulation FD disclosures are FURNISHED, not filed -- furnished items aren't subject to the same strict timeliness requirement, and companies sometimes furnish a thin earnings-related 8-K on the announcement date and then file a second, fuller 8-K with the actual results days later as an exhibit. If your PIT feature just checks "is there an 8-K dated on or before today" without distinguishing which item and sub-document actually carries the informative content, you can end up keying off a furnished placeholder that said very little, or waiting on a later-filed exhibit that was never the real market-moving disclosure.`,
    answer: `8-Ks split into "filed" items (4-business-day deadline, e.g. executive changes, material agreements) and "furnished" items (no hard timeliness deadline, mainly earnings press releases and Reg FD disclosures). A flat same-day rule works for most filed items but can misfire for furnished ones: sometimes the substantive numbers land in a later, separately-filed exhibit rather than the furnished release itself, so the feature needs to key off the SEC's own acceptance timestamp on whichever specific sub-document actually carried the information, not a single "8-K exists today" flag.`,
    trap: `Treating "8-K was filed on date T" as interchangeable across item types. A filed material-agreement 8-K and a furnished earnings 8-K carry different legal timeliness standards and different likelihoods that the headline content trails in a follow-up document -- collapsing them into one PIT rule mixes two different disclosure regimes.`,
    followUp: `What about an 8-K that amends a prior 8-K's item -- does the point-in-time clock reset to the amendment's filing date for that specific fact, or does the original filing date still govern? (It resets for that fact: an amendment is new information as of its own acceptance timestamp, and treating it as known on the original date is exactly the restatement-lookahead pattern that shows up elsewhere in fundamentals.)`,
  },
  {
    id: "qr-pit-20261205-mtime-join-not-asof-date",
    module: "pit",
    title: "Joining by file modification time instead of the data's own as-of date: a PIT bug with no data-side trigger",
    difficulty: "hard",
    question: `Your nightly feature pipeline picks each day's point-in-time factor-exposure file by selecting the most recently MODIFIED file on disk (max file mtime), rather than parsing the as-of date embedded in the filename or contents. For months this works fine. Then one week, last quarter's exposure files get silently re-saved by an unrelated storage migration, and every backtest run that week quietly reproduces last quarter's exposures for every date. What's the actual bug, and why didn't it throw an error?`,
    thinking: `The bug is a category error: file modification time answers "when did this file last get written to disk," an infrastructure fact, while point-in-time correctness needs the answer to "what date's information does this file represent," a data fact -- and the pipeline conflated the two by using mtime as a proxy for data recency. As long as files are written exactly once, in chronological order, the proxy happens to agree with the real answer, which is exactly what makes it dangerous: it works by coincidence, not by construction, and nothing in the pipeline ever asserts the relationship it's actually relying on. A storage migration or backup restore can touch every historical file's mtime without touching a single byte of its as-of content, and "pick the most recently modified file" has no way to notice, because it was never looking at content in the first place.`,
    answer: `The pipeline used filesystem mtime as a stand-in for the data's own as-of date, which only happens to work when files are written exactly once in order. An unrelated re-save (storage migration, backup restore) bumps every file's mtime without changing its content, so "pick the most recently modified file" silently returns the wrong quarter's data with no error, because nothing ever checked mtime against the as-of date embedded in the file itself.`,
    python: `import pandas as pd

# WRONG: trusting filesystem mtime as if it encodes the data's as-of date
# (works by coincidence until something re-touches old files' mtimes)
def latest_file_by_mtime(file_records: list[dict]) -> dict:
    return max(file_records, key=lambda r: r["mtime"])

# RIGHT: trust the as-of date embedded in the file itself, and assert
# it matches what you expect before ever using it
def latest_file_by_asof(file_records: list[dict], expected_asof: pd.Timestamp) -> dict:
    matches = [r for r in file_records if r["asof_date"] == expected_asof]
    if not matches:
        raise ValueError(f"no exposure file found for as-of date {expected_asof}")
    return matches[0]

files = [
    {"path": "exposures_q1.parquet", "asof_date": pd.Timestamp("2026-03-31"), "mtime": 100},
    {"path": "exposures_q2.parquet", "asof_date": pd.Timestamp("2026-06-30"), "mtime": 50},
]
# a storage migration bumped Q1's mtime above Q2's without touching its content
print(latest_file_by_mtime(files)["path"])          # "exposures_q1.parquet" -- wrong
print(latest_file_by_asof(files, pd.Timestamp("2026-06-30"))["path"])  # "exposures_q2.parquet"`,
    trap: `Treating this as a one-off infra accident instead of a modeling error. Any pipeline step that infers a data fact (as-of date, knowledge date) from an infrastructure fact (file mtime, row insertion order, a database updated_at column) has the identical failure mode -- correct only as long as the infra fact and the data fact happen to move together, with nothing enforcing that they must.`,
    followUp: `How would you catch this kind of bug in a test, rather than in production? (Assert, on every load, that the as-of date parsed from a file's own content matches whatever the selection logic claims it picked -- a cheap invariant check that turns a silent wrong-data bug into a loud, immediate one.)`,
  },
  {
    id: "qr-pit-20261206-consensus-estimate-contributor-roster",
    module: "pit",
    title: "A backdated analyst consensus estimate needs the as-of contributor ROSTER, not just each analyst's as-of value",
    difficulty: "core",
    question: `You pull "consensus EPS estimate as of March 1" from your data vendor for a backtest trading on earnings-estimate revisions. The vendor's consensus field is built by averaging every analyst's most recent individual estimate at query time, filtered to each analyst's estimate as of that date. Even with that filter, is this number actually what the market knew on March 1? What's the subtlety that a simple single-value vintage fix doesn't fully solve?`,
    thinking: `A single reported figure like EPS or GDP has one publication event, so a vintage table keyed on (period, as_of_date) cleanly reconstructs what was known on any historical date. A consensus estimate is structurally different -- it's an aggregate across many analysts, each of whom revises on their own schedule, and some of whom start or stop covering the name entirely over time. Filtering each analyst's OWN estimate to its as-of date fixes the timing of each individual input, but it doesn't fix the ROSTER: if the reconstruction is built by taking today's panel of analysts who currently cover the stock and asking what they thought back then, an analyst who dropped coverage after March 1 is invisible to the backdated consensus, even though their estimate was a real, live part of market consensus on that date. This is a composition/attrition bug layered on top of the usual vintage problem -- correctly timing each contributor's value isn't enough if the SET of contributors used to reconstruct the aggregate has also silently drifted between "then" and "now."`,
    answer: `Not necessarily -- filtering each analyst's own estimate to its as-of date fixes the timing of each individual input, but a consensus is an aggregate across many analysts who each revise asynchronously and some of whom start or stop covering the name over time. If the backdated consensus is built from today's covering-analyst panel rather than from whoever genuinely covered the name as of March 1, an analyst who dropped coverage after March 1 silently vanishes from the historical reconstruction even though their estimate was real, live consensus input on that date. The usual single-value vintage fix isn't enough on its own -- you also need the as-of contributor roster, not just each contributor's as-of value.`,
    python: `import pandas as pd

# each analyst's own estimate history -- when it was set, and when
# (if ever) that analyst dropped coverage of the name
estimates = pd.DataFrame({
    "analyst": ["A", "A", "B", "C", "C"],
    "estimate": [2.10, 2.15, 2.00, 2.20, 2.05],
    "as_of": pd.to_datetime(
        ["2026-02-01", "2026-03-10", "2026-02-15", "2026-01-20", "2026-02-25"]
    ),
    "coverage_dropped": pd.to_datetime([None, None, None, "2026-02-20", None]),
})

def consensus_asof(df: pd.DataFrame, as_of_date: pd.Timestamp) -> float:
    # each analyst's latest estimate known by as_of_date...
    known = df[df["as_of"] <= as_of_date]
    latest = known.sort_values("as_of").groupby("analyst").tail(1)
    # ...but drop anyone whose coverage had already ended by as_of_date --
    # this is the piece a naive "filter today's covering analysts" misses
    still_covering = latest["coverage_dropped"].isna() | (
        latest["coverage_dropped"] > as_of_date
    )
    return latest.loc[still_covering, "estimate"].mean()

march_1 = pd.Timestamp("2026-03-01")
print("consensus as of March 1:", round(consensus_asof(estimates, march_1), 3))
# includes analyst C's Jan estimate, since C was still covering on March 1`,
    trap: `Treating a vendor's "historical consensus" field as solved the moment it carries an as_of_date column. The date tells you WHEN each number was true, not WHO was still a legitimate contributor to the aggregate at that point -- a consensus reconstructed from today's covering-analyst list silently drops anyone who stopped covering in between, shrinking the historical denominator in a way that has nothing to do with real analyst behavior on that date.`,
    followUp: `If an analyst INITIATED coverage after March 1 with an estimate dated to their initiation day, should a March 1 consensus reconstruction ever include them? (No -- the same roster discipline applies symmetrically: an analyst's estimate can only count toward a historical consensus from their own first as_of date onward, never before, even if the vendor's current panel makes it easy to accidentally include everyone currently covering the name regardless of when they started.)`,
  },
  {
    id: "qr-pit-20261208-rating-action-date-vs-publication-date",
    module: "pit",
    title: "A credit-rating action's internal decision date and its public release date aren't the same day -- using the wrong one leaks information",
    difficulty: "warmup",
    question: `Your fundamentals vendor gives you a rating-change row with two timestamps: rating_date (the date the agency's committee decided the action) and publication_date (when it became public). You join this onto your price panel using rating_date. What's wrong with that, and which field should you actually use?`,
    thinking: `The question to ask about any "as of" field is: when could the market itself have known this? A rating agency's internal committee decision happens before the public release, often by a day or more, and the market has zero ability to react to a decision nobody outside the committee has seen yet -- so joining on rating_date effectively lets your backtest trade on information before anyone could have traded on it, which is lookahead bias by another name even though it doesn't look like the usual "future data" kind. The field that actually matches what the market could see on a given date is publication_date, not whichever date happens to sit first on the row or sounds more "official." The general habit: for any vendor field with more than one date, ask which one marks public availability before picking the join key, rather than defaulting to whichever field name sounds most like "the" date.`,
    answer: `rating_date marks an internal committee decision the market couldn't have known about yet; publication_date marks when it became public, the earliest point the market could plausibly react. Joining on rating_date lets a backtest trade on information before anyone outside the rating committee had access to it -- a lookahead bias. Use publication_date (or whichever field marks public availability) as the join key, and treat any vendor field with multiple dates as a prompt to check which one is actually public-facing before picking.`,
    trap: `Assuming the chronologically-first or "more official-sounding" date field is always the safe PIT choice. The first date in a vendor schema is often the LEAST public one, precisely because internal process always precedes disclosure -- the instinct to pick "the earliest date, to be safe" backfires here.`,
    followUp: `What if publication_date is missing for older historical rows, only rating_date is populated? (Then you need a reporting-lag estimate from recent dually-populated rows as a proxy lag to apply to the older rating_date-only rows, rather than silently falling back to rating_date and reintroducing the leak for exactly the rows where it's hardest to notice.)`,
  },
  {
    id: "qr-pit-20261209-hardcoded-risk-free-rate-constant",
    module: "pit",
    title: "A module-level 'current risk-free rate' constant is a silent point-in-time bug the moment you backtest",
    difficulty: "warmup",
    question: `A teammate's feature module has a line near the top: RISK_FREE_RATE = 0.045  # current 3-month T-bill rate -- used inside a Sharpe-like calculation computed for every date in a 10-year backtest. What's wrong with this, and how should the rate actually be sourced?`,
    thinking: `"Current" is itself a point-in-time concept -- it means "as of right now," which for a 10-year backtest means a DIFFERENT real number on every single historical date, not one value copied in once and reused everywhere the code runs. A hardcoded constant captures whatever the rate happened to be on the day someone wrote that line and silently applies that single snapshot across the entire history, including stretches (2008, 2020-2021) when the real rate was nowhere close to 4.5%. This is the exact same category of mistake as any other lookahead or point-in-time bug -- treating a time-varying quantity as fixed -- just dressed up as an innocuous module-level constant instead of an obvious bad join. The fix is to source the rate from a dated series and look it up per date, the same discipline you'd apply to any other time-varying input.`,
    answer: `RISK_FREE_RATE is treated as one fixed number, but "current" rate is itself a point-in-time quantity that's constantly changing -- hardcoding it bakes in whatever the rate happened to be on the day the constant was written, and silently applies that single stale value across the whole historical backtest, including periods (2008, 2020-2021) when the real rate was very different. Source it from a dated risk-free-rate series and look up the value for each date, exactly as you would any other time-varying input.`,
    python: `import pandas as pd

# WRONG: one snapshot value reused for every historical date
RISK_FREE_RATE = 0.045  # today's rate -- silently wrong for 2008, 2020, etc.

# RIGHT: a dated series, looked up per date
rf_history = pd.Series(
    [0.001, 0.0005, 0.08, 0.045],
    index=pd.to_datetime(["2008-10-01", "2020-06-01", "2023-06-01", "2026-12-01"]),
).sort_index()

def risk_free_rate_asof(date: pd.Timestamp) -> float:
    # as-of lookup: the most recently published rate on or before this date
    return rf_history.asof(date)

for d in ["2008-11-01", "2020-07-01", "2026-12-05"]:
    print(d, risk_free_rate_asof(pd.Timestamp(d)))`,
    trap: `Assuming this only matters for a Sharpe-style calculation, since that's the obvious place a risk-free rate shows up. Any "current X" constant hardcoded into feature code -- a current index membership list, a current sector mapping, a current universe size -- has the identical failure mode once that code is run against historical dates.`,
    followUp: `Does the fix change if the rate only moves a few times a year, unlike daily equity prices? (No -- a slowly-changing series still needs an as-of lookup, not a constant; infrequent change isn't the same as no change, and the backtest still spans eras far from "now.")`,
  },
  {
    id: "qr-pit-20261210-restated-fundamentals-vs-originally-reported",
    module: "pit",
    title: "A vendor's 'latest' fundamentals field silently swaps in a LATER restated number -- not what the market actually saw on the original filing date",
    difficulty: "warmup",
    question: `You join quarterly revenue onto your price panel using a vendor's standard "revenue" field, keyed by fiscal quarter-end date. For some companies, that number differs from what was reported in the original 10-Q filed at the time. What's going on, and which number should a backtest actually use?`,
    thinking: `Companies periodically restate prior-period financials, correcting an accounting error or reclassifying a line item, and many vendors update their historical "revenue" field in place to reflect the restated figure, rather than keeping the ORIGINALLY reported number frozen on its original filing date. The market, on the original filing date, only ever saw the originally reported number -- the restatement, when it happens, is itself new information released on a LATER date, and should be treated as its own separate as-of data point, not retroactively substituted into history. Using the vendor's "current" revenue field for a historical join is the same category of lookahead bug as a hardcoded current constant or a committee decision date -- it's PIT-looking history, keyed to a value the market hadn't actually seen on that date.`,
    answer: `Vendors often update a historical fundamentals field in place when a company restates prior results, so the "revenue" value attached to an old fiscal quarter can silently become the LATER restated number rather than what was originally filed. The market only saw the originally reported figure on the original filing date -- use the vendor's originally-reported (as-first-reported) field for historical joins, and treat any later restatement as its own new as-of data point released on its own later date, not a retroactive edit to history.`,
    python: `import pandas as pd

fundamentals = pd.DataFrame({
    "ticker": ["ACME", "ACME"],
    "fiscal_quarter_end": pd.to_datetime(["2025-09-30", "2025-09-30"]),
    "as_of": pd.to_datetime(["2025-10-25", "2026-02-10"]),  # original, then restated
    "revenue": [482_000_000, 465_000_000],  # restatement lowered the figure
    "is_original": [True, False],
})

def revenue_known_on(df: pd.DataFrame, as_of_date: pd.Timestamp) -> float:
    # the market only ever saw the ORIGINALLY reported value until a
    # restatement's own as_of date actually arrived
    known = df[df["as_of"] <= as_of_date].sort_values("as_of")
    return known.iloc[-1]["revenue"] if len(known) else float("nan")

print(revenue_known_on(fundamentals, pd.Timestamp("2025-11-01")))  # 482,000,000
print(revenue_known_on(fundamentals, pd.Timestamp("2026-03-01")))  # 465,000,000`,
    trap: `Assuming a restated number is simply "more accurate" and therefore safe to use everywhere. It's more accurate about the true state of the world, but using it for a historical date substitutes information the market couldn't have had, which is exactly the bias a PIT discipline exists to prevent.`,
    followUp: `If a vendor only exposes the current, already-restated field and no as-first-reported history, is there a workaround? (Only a partial one -- flag quarters with a known history of restatement as higher-risk for this bias, or source an as-first-reported feed from a different vendor for those names; there's no way to reconstruct the original number purely from a field that's already been overwritten.)`,
  },
  {
    id: "qr-pit-20261211-halted-price-backfilled-after-resolution",
    module: "pit",
    title: "A halted stock's quote gets backfilled into the point-in-time feed only once the halt resolves hours later -- the timestamp says the halt moment, but the data wasn't actually knowable until the resolution",
    difficulty: "warmup",
    question: `A stock halts at 10:15am pending news and resumes trading at 1:40pm. When your vendor's feed later shows the 10:15am row, it's annotated "halted," and that halt flag appears correctly keyed to the 10:15am timestamp. Is it safe to use that 10:15am row as of 10:15am in a point-in-time backtest, assuming the timestamp itself is accurate?`,
    thinking: `The row's timestamp being accurate and the row's content being knowable at that timestamp are two different claims, and this is a case where they come apart: at 10:15am, in real time, nobody -- including your own system -- had that row looking the way it does now, because the halt annotation and the final state of that row typically only get written into the feed once the exchange resolves the halt and the vendor's downstream pipeline finishes processing it, sometimes hours later. If your pipeline joins on "timestamp <= as_of" without separately tracking when each row was actually finalized or became available (its own arrival or publish time, not its event timestamp), it quietly lets information that only existed at 1:40pm leak into a decision dated 10:15am. The same discipline you'd apply to a restated fundamentals row -- use the as-of-then record, not the final, fully-resolved one -- applies here even though both rows involve nothing more exotic than a single intraday price quote.`,
    answer: `No, not automatically -- the row's event timestamp (10:15am) and when that row's final content actually became available are two different things, and the halt annotation typically isn't finalized until the halt resolves, sometimes hours later. Joining purely on "timestamp <= as_of" without also tracking each row's own publish or arrival time can leak information that only existed at 1:40pm into a backtest decision dated 10:15am. Use the row's actual availability timestamp, not its event timestamp, as the point-in-time cutoff, the same discipline applied to any other data that gets finalized later than its own event date.`,
    python: `import pandas as pd

quotes = pd.DataFrame({
    "event_time": pd.to_datetime([
        "2026-02-10 10:15:00",  # the halt begins
        "2026-02-10 13:40:00",  # the halt resolves and the row is finalized
    ]),
    # the row's CONTENT (including the halt flag) isn't actually finalized
    # in the feed until the vendor processes the resolution
    "available_time": pd.to_datetime([
        "2026-02-10 13:41:00",
        "2026-02-10 13:41:00",
    ]),
    "price": [42.10, 39.75],
    "halted": [True, False],
})

def known_as_of(df: pd.DataFrame, as_of: pd.Timestamp) -> pd.DataFrame:
    # gate on AVAILABLE time, not event time -- this is the PIT-correct filter
    return df[df["available_time"] <= as_of]

print(len(known_as_of(quotes, pd.Timestamp("2026-02-10 11:00:00"))))  # 0 -- nothing knowable yet
print(len(known_as_of(quotes, pd.Timestamp("2026-02-10 14:00:00"))))  # 2 -- both rows now known`,
    trap: `Assuming this bias is negligible because it only affects a few minutes or hours around the halt. For a strategy that trades on short horizons around news events, exactly those few hours are often the highest-signal window -- the leak is smallest in duration but largest in importance for precisely the trades where it matters most.`,
  },
  {
    id: "qr-pit-20261212-merge-asof-allow-exact-matches-same-timestamp",
    module: "pit",
    title: "merge_asof's allow_exact_matches=True default lets a feature timestamped exactly equal to the label time join in -- correct only if that tie genuinely means knowable-by-then",
    difficulty: "core",
    question: `You join a feature table (timestamped by publication time) to a label table (timestamped by decision time) using merge_asof with direction='backward'. On days both timestamps are identical down to the recorded resolution, the row joins successfully. Is that a lookahead bug?`,
    thinking: `merge_asof's default, allow_exact_matches=True, treats an exact timestamp tie as a valid backward match -- which is exactly correct when an equal timestamp genuinely means "this feature is knowable at or before this instant," like a feature computed off the same market close used for an end-of-day decision. But if your timestamps are truncated to a coarser resolution than the real event ordering (second- or minute-level stamps standing in for an underlying process where sub-second sequence actually matters), an exact match can silently admit a feature that was, in true wall-clock time, computed a fraction of a second AFTER the decision instant it's being matched to -- the tie looks safe but is really hiding an ordering you can't see. Whether this is a bug isn't something pandas can tell you; it depends entirely on what an exact timestamp tie means for your specific data's timestamp semantics, which you have to establish before trusting the default.`,
    answer: `Not automatically -- it depends on what an exact timestamp tie actually represents in your data. If an equal timestamp genuinely means the feature was knowable at or before that instant, allow_exact_matches=True (the default) is correct. But if your timestamps are truncated to a coarser resolution than the real underlying event ordering, an exact match can silently admit a feature computed a fraction of a second after the true decision instant. When that ambiguity exists, pass allow_exact_matches=False to force strictly-earlier matches only.`,
    python: `import pandas as pd

labels = pd.DataFrame({
    "decision_time": pd.to_datetime(["2026-01-02 09:30:00", "2026-01-02 10:00:00"]),
    "ticker": ["AAPL", "AAPL"],
})
features = pd.DataFrame({
    "publish_time": pd.to_datetime(["2026-01-02 09:30:00", "2026-01-02 09:58:00"]),
    "ticker": ["AAPL", "AAPL"],
    "feature_value": [1.5, 2.0],
})

labels = labels.sort_values("decision_time")
features = features.sort_values("publish_time")

# default: an exact tie (09:30:00 == 09:30:00) is accepted as a valid match
joined_default = pd.merge_asof(
    labels, features, left_on="decision_time", right_on="publish_time",
    by="ticker", direction="backward",
)
print(joined_default[["decision_time", "feature_value"]])
# first row matches feature_value=1.5 from the exact-tie publish_time

# strict: exact ties are rejected, forcing a strictly-earlier publish_time
joined_strict = pd.merge_asof(
    labels, features, left_on="decision_time", right_on="publish_time",
    by="ticker", direction="backward", allow_exact_matches=False,
)
print(joined_strict[["decision_time", "feature_value"]])
# first row now has no strictly-earlier feature to match -- comes back NaN`,
    trap: `Assuming merge_asof with direction='backward' is automatically point-in-time safe regardless of the allow_exact_matches setting, without checking whether exact ties in your specific data mean "knowable by then" or "recorded at the same coarse resolution, true order unknown."`,
    followUp: `How would you even detect that your timestamps are coarser than the true event ordering? (Look for an unusually high rate of exact-timestamp ties between two feeds that should almost never align to the exact second -- a telltale sign the real sub-second ordering has been rounded away.)`,
  },
  {
    id: "qr-pit-20261213-single-asof-timestamp-for-multi-field-report",
    module: "pit",
    title: "A single 'report as-of' timestamp on a fundamentals row is only point-in-time correct for the fields that were actually known at that moment -- not every field the vendor bundled into the same row",
    difficulty: "hard",
    question: `Your fundamentals vendor gives each quarterly row one as_of_date, which they document as the 10-Q filing date. The row includes both reported EPS (known at filing) and a 'management guidance' field that the same company often updates in a press release days or weeks AFTER the filing. You merge_asof your price panel against this table using as_of_date for every column in the row. What's the point-in-time bug, and is it the same kind of leak as a normal lookahead?`,
    thinking: `merge_asof matches on a single timestamp per row, but that timestamp is only a correct "knowable by" boundary for the fields that were genuinely finalized at that moment. The vendor stores one row per fiscal quarter with many columns, and as_of_date documents when the FILING happened -- it says nothing about when every other column in that same row was last updated. If management guidance is revised in a press release two weeks after the filing and the vendor just updates the existing row in place rather than creating a new dated row, your merge_asof is matching a price on day T against a guidance NUMBER that wasn't actually public until day T+14, even though EPS in that same row genuinely was knowable on day T. This is still lookahead bias, but it's a subtler variant than the classic single-field case: the row's documented as_of_date is right for some columns and silently wrong for others, so you can't fix it by just picking a "better" timestamp for the whole row -- you need the vendor's true field-level revision history, or you need to treat every late-updating field as its own point-in-time series with its own as-of date, not borrow the filing date from a sibling column.`,
    answer: `The bug is that one as_of_date on a multi-field row is only truly point-in-time correct for the fields that were finalized at that exact moment -- here, reported EPS, not management guidance, which the vendor updates in place after a later press release without changing the row's timestamp. merge_asof against that single date leaks the later guidance number backward to earlier price dates. It's the same lookahead mechanism as a classic single-field leak, just hidden one level deeper: you need each field's own true revision timestamp, not the filing date borrowed from a sibling column in the same row.`,
    python: `import pandas as pd

# vendor's quarterly row: one as_of_date, but two fields with different true "knowable" dates
fundamentals = pd.DataFrame({
    "as_of_date": pd.to_datetime(["2026-01-20"]),       # documented: the 10-Q filing date
    "eps": [1.42],                                        # genuinely known on as_of_date
    "guidance_true_known_date": pd.to_datetime(["2026-02-03"]),  # press release, 2 weeks later
    "guidance": [1.60],
})

prices = pd.DataFrame({
    "date": pd.to_datetime(["2026-01-22", "2026-02-05"]),
    "px": [50.1, 51.4],
})

# naive: trust as_of_date for every column, including guidance
naive = pd.merge_asof(prices, fundamentals, left_on="date", right_on="as_of_date")
print(naive[["date", "eps", "guidance"]])
# both rows get guidance=1.60 -- the Jan 22 row sees a number not public until Feb 3

# correct: join each field on ITS OWN true as-of date, separately
eps_feed = fundamentals[["as_of_date", "eps"]]
guidance_feed = fundamentals.rename(columns={"guidance_true_known_date": "as_of_date"})[["as_of_date", "guidance"]]

fixed = pd.merge_asof(prices, eps_feed, left_on="date", right_on="as_of_date")
fixed = pd.merge_asof(fixed, guidance_feed, left_on="date", right_on="as_of_date", suffixes=("", "_g"))
print(fixed[["date", "eps", "guidance"]])
# Jan 22 row now correctly has guidance = NaN -- not yet known`,
    trap: `Assuming that because merge_asof is the "point-in-time safe" tool, using it automatically makes every column in the right-hand table correctly timed -- it only makes the JOIN correct relative to whichever single timestamp column you tell it to match on, and a multi-field row can have fields that genuinely need different ones.`,
    followUp: `How would you even find these hidden multi-timestamp fields in a vendor table you didn't build? (Diff successive historical snapshots of the same reported quarter pulled weeks apart -- any column whose value changes between snapshots without a new row being added is a field with its own later true as-of date hiding behind the row's single documented timestamp.)`,
  },
  {
    id: "qr-pit-20261214-feature-store-intraday-last-update-not-point-in-time",
    module: "pit",
    title: "A feature store that updates a value multiple times intraday, read back with a plain groupby('date').last(), grabs the END-of-day update, not whatever was actually known before your signal's decision time that morning",
    difficulty: "core",
    question: `Your feature store writes a consensus_eps_estimate row every time an analyst revises their estimate, timestamped to the second. On a given day, three different analysts revise the number: once at 7:45am, once at 11:20am, and once at 3:50pm. Your backtest's daily pipeline reads the feature store with df.groupby(['ticker','date']).last() to get "today's" consensus estimate, then joins it onto a signal that fires every morning at 9:00am. What's wrong with that read, and is it a problem with the feature store or with the read?`,
    thinking: `groupby().last() within a day answers "what was the most recent row for this (ticker, date) group," and because the rows are already sorted by timestamp when they're loaded, "most recent in the group" means the LAST update of the whole trading day -- 3:50pm here -- regardless of when your signal actually needs the value. Your signal decides at 9:00am, so the only estimate it could possibly have known about is the 7:45am revision; the 11:20am and 3:50pm revisions are both still in the future relative to the decision. This isn't a bug in the feature store at all -- the store is doing exactly its job, faithfully recording every update with its real timestamp. The bug is entirely in the READ: last() per calendar day is a convenience aggregation that implicitly assumes "one row per day" is the right granularity, when the actual correct operation is an as-of lookup against your signal's specific decision timestamp (9:00am), not against the day's final state. Any feature that updates more than once a day needs its read keyed off the consumer's decision time, not off a daily groupby.`,
    answer: `It's a read bug, not a feature-store bug -- the store correctly timestamps every revision, but groupby(['ticker','date']).last() collapses the whole day down to its FINAL update (3:50pm), while a 9:00am signal could only ever have known the 7:45am revision. The fix is an as-of join (merge_asof with direction="backward") against the signal's actual decision timestamp, not a per-day last(), for any feature that can update more than once within a trading day.`,
    python: `import pandas as pd

revisions = pd.DataFrame({
    "ticker": ["XYZ"] * 3,
    "ts": pd.to_datetime([
        "2024-03-04 07:45:00",
        "2024-03-04 11:20:00",
        "2024-03-04 15:50:00",
    ]),
    "consensus_eps": [2.10, 2.15, 2.08],
})

# WRONG: collapses the whole day to its final update, regardless of
# when the signal actually needed the value
daily_last = revisions.assign(date=revisions["ts"].dt.date).groupby(
    ["ticker", "date"]
)["consensus_eps"].last()
print("naive daily last():", daily_last.iloc[0])   # 2.08 -- the 3:50pm print

# RIGHT: as-of join against the signal's own 9:00am decision timestamp
decisions = pd.DataFrame({
    "ticker": ["XYZ"],
    "decision_ts": pd.to_datetime(["2024-03-04 09:00:00"]),
})
pit_correct = pd.merge_asof(
    decisions.sort_values("decision_ts"),
    revisions.sort_values("ts"),
    left_on="decision_ts", right_on="ts",
    by="ticker", direction="backward",
)
print("point-in-time correct:", pit_correct["consensus_eps"].iloc[0])  # 2.10 -- 7:45am print`,
    trap: `Assuming that because the feature store already stamps every row with a real timestamp, reading it with ANY aggregation is automatically point-in-time safe -- correct timestamps on the source data guarantee nothing about a read that throws away all but the last one per day.`,
    followUp: `Would this bug show up in a backtest that only ever trades once a day, at the close? (It still can, just less severely -- a close-time decision should use the as-of value at the close, which might legitimately BE the day's last update, but only if no revision lands between the close and whenever the feature store's "today" boundary actually falls; the safe habit is always as-of-joining to the real decision timestamp rather than ever assuming daily granularity matches your trading frequency.)`,
  },
  {
    id: "qr-pit-20261215-options-chain-listing-survivorship",
    module: "pit",
    title: "Filtering today's options chain down to historical dates silently assumes every strike and expiry listed today also existed and traded back then",
    difficulty: "hard",
    question: `You want to backtest a strategy that trades 30-delta puts. You pull today's full options chain for a name, and for each historical date you filter that same chain down to whichever contracts were closest to 30-delta as of that date's underlying price and implied vol. The backtest looks great. What's the point-in-time bug, and why does it specifically make the backtest look better than it should?`,
    thinking: `An options chain isn't a fixed universe the way a stock's ticker is -- strikes and expiries get listed over time as the underlying's price moves and new expiration cycles roll on, and old ones get delisted once they expire or go deep out of the money with no open interest. Today's chain reflects strikes that make sense for today's price level and today's listing conventions, which is a biased sample of what was actually tradable on a historical date -- you're implicitly assuming every contract visible today was also listed and liquid back then, when some of those exact strikes may not have existed yet, or existed with no real market. Because the contracts that stuck around long enough to still be visible today are disproportionately the ones that traded normally, with no early delisting and no bizarre illiquid strike, filtering through today's chain survives into a universe that's quietly cleaner and more liquid than what a trader actually had to choose from -- the same survivorship-bias mechanism as building an equity universe from today's index constituents, just one options expiry removed.`,
    answer: `Today's options chain is a snapshot biased toward strikes and expiries that happen to still exist and still trade normally -- using it to decide "what was available" on a historical date silently filters out contracts that were delisted, not yet listed, or illiquid back then, making the available universe look cleaner than it really was. That inflates backtested performance the same way building an equity universe from today's survivors does. Fix: use a true historical options reference snapshot as of each date, not today's chain reinterpreted backward.`,
    trap: `Treating "the strike exists in some chain I pulled" as proof it was tradable on the historical date in question, when real liquidity on that specific date (quoted bid/ask, open interest) is a separate, harder-to-get fact than mere existence in a reference table.`,
    followUp: `Is this the same bug as index-membership survivorship bias? (Same mechanism, one level removed -- there it's which COMPANIES survived into today's list; here it's which CONTRACTS on a surviving company's chain survived into today's list, so you can fix the equity-side bias and still have this one hiding in the options layer.)`,
  },
  {
    id: "qr-pit-20261216-earnings-bmo-amc-event-day-assignment",
    module: "pit",
    title: "An earnings report timestamped 'before market open' belongs to that same day's price reaction; one timestamped 'after market close' belongs to the NEXT trading day's reaction -- getting this backwards leaks or dilutes the signal",
    difficulty: "hard",
    question: `You're building a post-earnings-announcement-drift feature: the N-day forward return starting from the first trading day the market could react to the earnings report. For a company that reports after market close (AMC) on a Tuesday, which day's return do you measure the reaction from -- Tuesday's close-to-close return, or Wednesday's?`,
    thinking: `The question is really: when was the information actually tradable? An AMC report hits the wire after Tuesday's close, so the market has zero chance to react until Wednesday's session opens -- Tuesday's own close-to-close return already happened before anyone could have known the number, so Tuesday's return can't be the reaction. The reaction window starts at Wednesday's open, and your drift feature should measure forward returns FROM Wednesday, not from Tuesday. Flip it around: a before-market-open (BMO) report on Wednesday is tradable starting at Wednesday's own open, so Wednesday is the reaction day there too, just via a different path. Get this backwards -- treat an AMC report as same-day -- and you've built a feature that includes a day where nothing could have reacted yet, diluting the real signal.`,
    answer: `The reaction window starts at the first open the market could possibly trade on the news. An after-market-close report is tradable starting the NEXT session's open, so drift should be measured from the next trading day, not the report's own calendar date. A before-market-open report is tradable the same day, starting at that day's open. Mislabeling AMC as same-day mixes in a day nobody could react in yet.`,
    python: `import pandas as pd

earnings = pd.DataFrame({
    "ticker": ["AAPL", "MSFT"],
    "report_date": pd.to_datetime(["2026-06-16", "2026-06-16"]),
    "timing": ["AMC", "BMO"],  # after market close vs before market open
})

trading_days = pd.bdate_range("2026-06-15", "2026-06-19")

def first_reaction_day(report_date, timing, trading_days):
    # BMO: market can react the SAME day, starting at that day's open
    # AMC: market can't react until the NEXT trading day's open
    idx = trading_days.searchsorted(report_date)
    return trading_days[idx] if timing == "BMO" else trading_days[idx + 1]

earnings["reaction_day"] = [
    first_reaction_day(d, t, trading_days)
    for d, t in zip(earnings["report_date"], earnings["timing"])
]
print(earnings)
# AAPL (AMC, reports 6/16) reacts starting 6/17; MSFT (BMO, reports 6/16) reacts starting 6/16`,
    trap: `Using the report's calendar date as the reaction date regardless of timing -- correct for BMO, off by one trading day for AMC, which either dilutes the drift signal or silently shifts a lookahead day into the feature.`,
    followUp: `What about a report with no timing flag at all, just a date? (Treat it as unknown-timing and either drop it or conservatively assume AMC, since assuming same-day reaction risks a lookahead bug if it was actually released after the close.)`,
  },
  {
    id: "qr-pit-20261217-cross-sectional-normalization-stat-lookahead",
    module: "pit",
    title: "A feature's own timestamp is correctly lagged, but the sector average used to z-score it is drawn from TODAY's universe -- a second lookahead hiding behind a correct first one",
    difficulty: "hard",
    question: `You lag a quarterly fundamental ratio properly with a filing-date join, so the raw feature itself passes every PIT check you run on it. You then z-score it against its sector's mean and std before it goes into the model. The backtest still has a lookahead. Where is it?`,
    thinking: `Lagging the raw feature only fixes the first layer of the problem -- WHEN the number itself became knowable. The second layer is what you normalize it against: if the sector mean and std are computed from TODAY's sector membership and TODAY's full history of values, that normalization statistic bakes in information that wasn't available as of the feature's own as-of date, even though the feature's own value was. A company that joined the sector later, or one that got delisted and quietly dropped from today's membership list, silently changes what "average" meant on any historical date -- and you need the point-in-time sector composition and a trailing (not full-sample) set of values to compute a normalization statistic that's actually knowable as of each date, not just the raw input to it.`,
    answer: `Normalizing a correctly-lagged feature against a cross-sectional statistic computed from today's universe and full history reintroduces lookahead through the back door -- the stat itself wasn't knowable on the feature's as-of date. Fix: compute the sector mean/std from the point-in-time universe membership and only the data available as of each date, not today's composition or the full sample.`,
    python: `import pandas as pd

# WRONG: z-score built from today's full-sample sector stats, applied across all history
def zscore_lookahead(df):
    sector_mean = df.groupby("sector")["raw_ratio"].transform("mean")  # uses ALL dates, incl. future
    sector_std = df.groupby("sector")["raw_ratio"].transform("std")
    return (df["raw_ratio"] - sector_mean) / sector_std

# RIGHT: expanding (or rolling) per-sector stats, computed only from data as-of each date,
# over the sector's point-in-time membership on that date
def zscore_pit(df):
    df = df.sort_values("asof_date")
    grp = df.groupby("sector")["raw_ratio"]
    expanding_mean = grp.apply(lambda s: s.expanding().mean().shift(1))
    expanding_std = grp.apply(lambda s: s.expanding().std().shift(1))
    return (df["raw_ratio"] - expanding_mean) / expanding_std`,
    trap: `Verifying PIT discipline only on the raw feature's own lag and declaring victory -- the normalization layer applied on top of it is a second, independent place a lookahead can hide, and it passes every check that only inspects the raw feature's timestamp.`,
    followUp: `Does this apply to winsorization thresholds too? (Yes -- clipping at today's full-sample 1st/99th percentile has exactly the same bug; the clip bounds need to come from data knowable as of each date, same as the mean and std.)`,
  },
  {
    id: "qr-pit-20261218-macro-release-first-print-vs-revised-vintage",
    module: "pit",
    title: "Backtesting against the latest-revised macro print instead of the as-first-released vintage value is look-ahead bias through revision, not a timing-lag bug",
    difficulty: "core",
    question: `Your signal trades the day after each nonfarm payrolls release. You pull payrolls from a standard macro database that stores one value per reference month -- whatever the latest revision happens to be. Backtested this way, the strategy's Sharpe looks great. What's wrong with the data source, and what would you need instead?`,
    thinking: `Macro series get revised repeatedly after their first release -- payrolls can move by well over 100,000 jobs between the initial print and later revisions -- and a database that simply overwrites each reference month's value with the latest revision is handing your backtest information that wasn't knowable on the actual trade date. This looks structurally identical to the fundamentals-restatement problem, but it's easy to miss for macro data specifically, because a macro series LOOKS like one clean number per month with no obvious "as-of" dimension unless you go looking for a vintage source. The fix is a vintage (ALFRED-style, not FRED-style) dataset that stores the value exactly as originally published, keyed by both the reference period it describes and the date it was released, so you can join on release date and recover only the first-print value that was actually public on your trade date.`,
    answer: `A standard macro database overwrites each reference period with its most recent revision, so backtesting against it uses revision information that wasn't known at the trade date -- look-ahead bias through revision, not a lag problem. Fix it by sourcing vintage data (e.g. ALFRED rather than FRED) that preserves the value as originally reported, keyed by release date, and join on that first-print value instead of the latest revised one.`,
    python: `import pandas as pd

# a vintage table: one row per (reference_period, release_date, value_as_of_that_release)
vintages = pd.DataFrame({
    "reference_period": ["2026-05", "2026-05", "2026-05"],
    "release_date": pd.to_datetime(["2026-06-05", "2026-07-03", "2026-08-07"]),
    "payrolls_level": [180_000, 212_000, 205_000],  # first print, then two revisions
})

trade_date = pd.Timestamp("2026-06-06")  # the day after the FIRST release

# the value knowable on trade_date is whatever was released ON OR BEFORE it --
# never a later revision, even though it's sitting in the same table
known_as_of_trade = vintages[vintages["release_date"] <= trade_date]
first_print = known_as_of_trade.sort_values("release_date").iloc[-1]["payrolls_level"]
print(first_print)  # 180000 -- NOT the later-revised 212000 or 205000`,
    trap: `Reasoning that "the data only updates once a month, so there's no point-in-time issue" -- the bug has nothing to do with update frequency; it's that the value for a given reference period gets overwritten in place after the fact, so a low-frequency series can carry exactly the same look-ahead risk as a high-frequency one.`,
    followUp: `Does the same issue apply to seasonal adjustment? (Yes, and it compounds -- the seasonal-adjustment factors themselves get revised periodically, so even an "as first reported" non-seasonally-adjusted figure, re-adjusted later with updated factors, can differ from what was actually published as the seasonally-adjusted number on release day.)`,
  },
  {
    id: "qr-pit-20261219-month-end-constituent-file-mid-month-delisting",
    module: "pit",
    title: "A mid-month bankruptcy delisting doesn't drop out of your universe until the NEXT end-of-month constituent snapshot, so your PIT history keeps trading a dead name for up to three weeks",
    difficulty: "hard",
    question: `Your universe membership comes from a vendor file snapshotted once a month, at month-end, listing every ticker that's a member as of that date. You build each trading day's universe by taking the most recent month-end snapshot and holding it constant until the next one arrives. A company in your universe files for bankruptcy and is delisted on the 8th of the month. What does your point-in-time universe do between the 8th and the next month-end snapshot, and why is this a real bug rather than just a data-coverage gap?`,
    thinking: `Pin down exactly what the month-end file actually asserts: it's a photograph of membership taken once, valid at that one instant, and holding it constant for the following three or four weeks is an implicit, unstated assumption that membership doesn't change intra-month -- which is usually a reasonable approximation and occasionally badly wrong, exactly on the events that matter most for backtest realism. Between the 8th and month-end, your universe still contains a name that no longer trades at all, so any feature computation, cross-sectional rank, or portfolio weight generation for those three weeks is operating on stale membership, not a timing lag on an existing name's price (which merge_asof-style PIT discipline handles) but a wrong SET of names entirely. Depending on how your backtest handles a halted or delisted ticker downstream, this either silently carries a frozen last price forward (a return of exactly zero for weeks, understating realized volatility and corrupting any cross-sectional stat that includes it) or throws a KeyError your pipeline happens to catch and skip, which looks like clean handling but is really membership staying wrong for the same stretch. The fix is sourcing membership changes at the EVENT level, not the snapshot level, for anything that can occur between snapshots: delistings, bankruptcies, and large M&A closes should hit the universe on their actual effective date, with the month-end file used only to true-up anything the event feed missed.`,
    answer: `Holding a month-end constituent snapshot constant for the following weeks implicitly assumes membership never changes intra-month, which fails exactly on delistings, bankruptcies, and M&A closes -- the highest-impact events. Between the delisting date and the next snapshot, the dead name stays in your point-in-time universe, either freezing its last price forward (understating realized volatility and corrupting cross-sectional stats that include it) or erroring out in a way that's easy to mistake for clean handling. The fix is sourcing delistings and similar events at their own effective date from an event feed, using the month-end snapshot only to reconcile against for anything the event feed might have missed, instead of treating the snapshot's cadence as the universe's own update frequency.`,
    python: `import pandas as pd

month_end_snapshot = pd.Timestamp("2026-05-31")
next_snapshot = pd.Timestamp("2026-06-30")
delisting_effective_date = pd.Timestamp("2026-06-08")  # bankruptcy, mid-month

trading_days = pd.bdate_range(month_end_snapshot, next_snapshot)

# naive: hold the month-end member list constant until the next snapshot --
# "DEADCO" stays "in the universe" for the full three weeks after delisting
members_naive = pd.Series("in_universe", index=trading_days)

# event-aware: drop the name on its own effective date, independent of
# when the next scheduled snapshot happens to land
members_event_aware = members_naive.copy()
members_event_aware.loc[trading_days >= delisting_effective_date] = "delisted"

print(members_event_aware.loc[delisting_effective_date - pd.Timedelta(days=2):].head(4))
# flips to "delisted" on 06-08 itself, not on the 06-30 snapshot date`,
    trap: `Checking "does our universe data have a row for every trading day" and calling that sufficient point-in-time coverage. The file can be perfectly complete, one row per day, with zero missing dates, while still being wrong every single day between the event and the next snapshot -- completeness of the calendar says nothing about correctness of the membership on each of those dates.`,
    followUp: `Your event feed for delistings has its own reporting lag -- it sometimes posts the bankruptcy filing two or three days after the actual effective date. Does fixing the snapshot problem with an event feed fully solve the PIT issue, or just shrink it? (Just shrinks it -- you've traded a multi-week staleness window for a multi-day one bounded by the event feed's own latency, which is a real improvement but still needs its own as-of discipline: use the feed's OWN availability timestamp for when you could have known, not the effective date the filing describes.)`,
  },
  {
    id: "qr-pit-20261220-earnings-announcement-bmo-amc-tradable-date-ambiguity",
    module: "pit",
    title: "An earnings date in a fundamentals database is just a calendar date -- without knowing whether the announcement was before the open or after the close, you can't tell which day's return the surprise is actually tradable from, and get lookahead or diluted signal if you guess wrong",
    difficulty: "warmup",
    question: `Your earnings calendar gives you one date per company per quarter -- say, "AAPL reported on 2026-01-29." You want a feature measuring the stock's return on the day of the earnings reaction. Why isn't "the return on 2026-01-29" automatically the right thing to use, and what extra piece of information do you need?`,
    thinking: `Ask when, within that calendar date, the information actually became public relative to when the market was open to trade on it. A company can report before market open (BMO), in which case the entire regular session that same date already reflects the news -- that day's return is the reaction. Or it can report after market close (AMC), in which case the market had no chance to react at all during that date's own session -- the reaction shows up on the NEXT trading day's return instead, and using the announcement date's own return would just be measuring ordinary pre-announcement noise, not the reaction. Treat "earnings date" as a single column with no BMO/AMC flag and you'll misassign the reaction day for roughly half your observations, which either dilutes a real earnings-reaction feature with noise or, if the feature was meant to be a pre-announcement predictor, quietly leaks the reaction itself into it.`,
    answer: `The calendar date alone doesn't say whether that date's session already reflects the news. A before-market-open (BMO) report means that same day's session is the reaction; an after-market-close (AMC) report means the reaction only shows up the next trading day, since the market had no chance to trade on it yet. You need a BMO/AMC flag (most earnings calendar vendors provide one, or at minimum a reported timestamp) to correctly anchor which day's return is the earnings reaction -- guessing wrong either dilutes a reaction feature with pre-announcement noise or leaks the reaction into a feature meant to predict it.`,
    trap: `Defaulting to "use the announcement date's own return" for every company -- correct for BMO reports and systematically wrong for AMC ones. AMC reporting is common enough across large-caps that this isn't a rare edge case, it's close to a coin-flip across your universe.`,
    followUp: `What about a report that comes out DURING market hours? Which day's return do you use? (Neither convention cleanly applies -- the reaction starts partway through that session, so same-day return is contaminated by pre-announcement trading and next-day return misses the immediate reaction; the honest fix is usually measuring the reaction from the announcement timestamp with intraday data, or flagging and excluding these cases from a daily-bar feature rather than forcing them into either bucket.)`,
  },
  {
    id: "qr-pit-20261221-sequence-number-vs-arrival-timestamp-reordering",
    module: "pit",
    title: "Stamping a point-in-time record with the consumer's message-queue arrival timestamp, instead of the exchange's own sequence number, lets network reordering corrupt causal order",
    difficulty: "core",
    question: `Your tick capture writes each incoming message's point-in-time timestamp from the consumer's local wall clock the instant it reads the message off a Kafka topic. During a brief network blip, two messages for the same symbol arrive out of order -- the SECOND exchange event gets consumer-timestamped before the FIRST. What breaks downstream, and what should you stamp instead?`,
    thinking: `Separate WHEN something happened at the source from WHEN you happened to observe it. The exchange's own sequence number (or exchange timestamp) encodes true causal order; consumer arrival time is subject to network jitter, retries, and reordering across partitions or brokers, and tells you nothing reliable about what actually happened first. Any PIT join or backtest fill logic keyed on arrival time inherits whatever noise the network introduced -- a merge_asof built on arrival-stamped ticks can match a trade to a quote that's logically stale even though it arrived "after." The fix: always preserve and sort by the exchange-assigned sequence number as the authoritative PIT key, and treat arrival time as a separate field for measuring your OWN pipeline latency, never as the ordering key for causal reconstruction.`,
    answer: `Arrival timestamps reflect network and queue jitter, not causal order -- they can and do get reordered independent of what actually happened at the exchange. Always sort and join on the exchange's own sequence number as the true point-in-time key, and keep arrival time as a separate latency-measurement field, never as the ordering key for a merge_asof or any causal reconstruction.`,
    python: `import pandas as pd

# exchange_seq is the TRUE causal order; arrival_ts is consumer wall-clock,
# which got scrambled by a brief network blip on rows 2 and 3
events = pd.DataFrame({
    "exchange_seq": [101, 102, 103, 104],
    "arrival_ts": pd.to_datetime([
        "2026-12-21 09:30:00.100",
        "2026-12-21 09:30:00.300",  # seq 102 arrived LATE...
        "2026-12-21 09:30:00.200",  # ...after seq 103, which arrived early
        "2026-12-21 09:30:00.400",
    ]),
    "price": [100.00, 100.02, 100.01, 100.03],
})

# sorting by arrival time corrupts causal order: seq 103 now precedes seq 102
by_arrival = events.sort_values("arrival_ts")
print(by_arrival["exchange_seq"].tolist())  # [101, 103, 102, 104] -- wrong order

# the exchange's own sequence number is the authoritative PIT key
by_sequence = events.sort_values("exchange_seq")
print(by_sequence["exchange_seq"].tolist())  # [101, 102, 103, 104] -- correct

# a merge_asof built on the arrival-sorted frame would match against the
# wrong "most recent" row for anything between seq 102 and 103`,
    trap: `Assuming a message broker's partition ordering guarantees global causal order across symbols, or even reliably within one symbol once consumer retries or multiple partitions per symbol are involved. Partition-level ordering is a weaker guarantee than it sounds -- multiple producers or brokers can still interleave messages out of exchange sequence before they ever reach your consumer.`,
    followUp: `What if the exchange's sequence number resets at midnight or rolls over? Treat it as monotonic only within a session/date, and make the sort key a tuple of (session_date, sequence_number) -- never the raw sequence number alone across a rollover boundary.`,
  },
  {
    id: "qr-pit-20261222-pit-database-inplace-upgrade-breaks-reproducibility",
    module: "pit",
    title: "Your point-in-time database is upgraded in place to fix a data bug -- and now last quarter's backtest can't be reproduced, even though every record is still correctly point-in-time stamped",
    difficulty: "hard",
    question: `Your research database stores fundamentals with a correct point-in-time "as of" timestamp on every row. Six months ago you ran a backtest and it showed a Sharpe of 1.4. The vendor's data team later fixes a parsing bug that had mis-tagged some rows' as-of dates, and reloads history in place. You rerun the exact same backtest script today and get a different Sharpe. Every row still has a legitimate PIT timestamp -- so what actually broke, and how do you prevent it going forward?`,
    thinking: `Point-in-time correctness is about whether each ROW'S timestamp honestly reflects when that fact became knowable -- it says nothing about whether the SET of rows your query returns today is the same set it would have returned six months ago. An in-place correction changes which rows exist and what they say, so a query filtered by "as of <= cutoff" run today silently returns a different answer than the identical query run before the fix, even though neither version of the data violates PIT discipline on its own. The fix isn't just trusting the as-of column -- it's versioning the dataset itself: snapshot or append-only storage, where a correction never overwrites a historical row but instead adds a new row with its own real knowledge date, plus logging a dataset snapshot id or hash alongside every backtest run so you can always tell which data vintage actually produced a given result.`,
    answer: `PIT timestamps on individual rows only guarantee each fact is dated to when it became knowable -- they say nothing about whether the SAME set of rows exists tomorrow. An in-place historical correction silently changes that set, so an identical query run today can return a different answer than it did before the fix. Prevent it by never overwriting history in place -- append corrected rows with their own real knowledge date instead -- and by logging a dataset snapshot id or hash with every backtest run so each result stays tied to the exact data vintage that produced it.`,
    trap: `Assuming "every row has a correct as-of timestamp" is the whole of point-in-time discipline. It's necessary but not sufficient -- true reproducibility also needs the dataset's CONTENTS to be immutable or versioned, not just each row's own metadata.`,
    followUp: `How would you retroactively figure out which rows actually changed, to understand why the old Sharpe doesn't reproduce? Keep the pre-fix snapshot around and diff it against the corrected version row by row -- without an old snapshot retained somewhere, there's no way to even identify what moved, let alone re-run the original backtest faithfully.`,
  },
  {
    id: "qr-pit-20261223-local-exchange-time-vs-utc-dst-merge-asof-tolerance",
    module: "pit",
    title: "A fundamentals feed timestamped in local exchange time, merge_asof'd against a UTC backtest clock with a fixed tolerance, is point-in-time safe on some days and leaks on others depending on that day's daylight-saving offset",
    difficulty: "hard",
    question: `Your fundamentals vendor stamps each filing's availability in LOCAL exchange time (America/New_York). Your backtest's master clock runs in UTC. You tz_localize the vendor feed to America/New_York, tz_convert it to UTC, then merge_asof it against your UTC clock with a fixed 1-hour tolerance. The backtest passes every validation check for months -- then one week in March, a feature quietly starts leaking the next day's information. What actually broke?`,
    thinking: `Think about what that "1-hour tolerance" is really bounding: it's a buffer sized against a specific real-world latency you measured once -- how long after the stamped availability time a filing is actually usable. The moment daylight saving shifts, America/New_York's UTC OFFSET changes by exactly one hour, but your tolerance is a fixed Timedelta that has no idea that happened -- it was implicitly sized assuming the offset relationship that existed when you calibrated it. If that calibration happened on one side of a DST transition, the tolerance that was comfortably generous in winter becomes exactly one hour too loose (or too tight) in summer, for every single row on the other side of the transition. That's why it reads as "intermittent" rather than constantly broken: the leak rate tracks DST transition dates almost exactly, which is the tell that separates this from ordinary random flakiness.`,
    answer: `The DST transition shifted America/New_York's UTC offset by exactly one hour, and the merge_asof tolerance was a fixed Timedelta implicitly calibrated against one specific offset regime -- so it became exactly one hour too loose for every row on the other side of the transition, a leak correlated with specific DST-transition weeks rather than a constant, always-on bug, which is exactly why it passed validation for months before surfacing.`,
    trap: `Assuming a merge_asof tolerance calibrated once, in whatever season you happened to test in, stays correct year-round just because the number itself never changes in code. The tolerance is implicitly anchored to a UTC-offset relationship that shifts twice a year whenever either side of the merge is expressed in local time.`,
    followUp: `Why doesn't this bug ever show up when BOTH sides of the merge are expressed in UTC from the start? Because then the tolerance only ever has to account for genuine real-world latency, never for a third, independently moving offset -- the bug specifically requires one side anchored to local time (even if converted to UTC afterward) and the other anchored directly to UTC, which is exactly why standardizing every feed to UTC at ingestion is the real fix, not a wider or DST-aware tolerance.`,
  },
  {
    id: "qr-pit-20261224-holiday-calendar-release-lag",
    module: "pit",
    title: "A trading-calendar library's NEXT YEAR holiday file is itself published with its own point-in-time lag",
    difficulty: "hard",
    question: `Your backtest loads next year's exchange holiday schedule from a trading-calendar library to generate rebalance dates for a strategy you're simulating as if run live starting January. A colleague points out this is still a subtle point-in-time violation, even though the holiday dates themselves are 100% historically accurate. What's the actual leak, and why does "the holiday list is factually correct" not make it PIT-safe?`,
    thinking: `Separate factual correctness from point-in-time availability, which is a distinction that matters everywhere in PIT discipline but is easy to miss here specifically because holiday dates feel like timeless facts rather than "data" with a publish date. An exchange doesn't publish its FULL holiday calendar for next year on January 1 of THIS year -- it's typically announced partway through the prior year, sometimes with ad hoc additions (a one-off market closure for a national event) added even later, and your trading-calendar library's maintainers themselves only encode a given year's calendar once it's been officially announced, then ship a library update. So if your backtest's simulated "live" start date is, say, March of last year, and it's drawing holiday dates for December of that same year from today's trading-calendar library version, it's implicitly using a holiday schedule that may not have actually been finalized or even announced yet as of the simulated date. The practical fix is versioning your calendar source the same way you'd version any point-in-time data feed -- snapshot which calendar version was knowable as of each simulated date, not just whichever version happens to be installed today.`,
    answer: `Holiday dates are factually correct, but "correct" and "knowable as of the simulated date" are different claims -- exchanges typically announce next year's full holiday calendar partway through the prior year, and ad hoc single-day closures get added even later, sometimes within weeks of the actual date. A backtest that pulls holiday dates for a simulated date from whatever trading-calendar library version is installed TODAY implicitly assumes perfect advance knowledge of a schedule that, as of the simulated date, may not have been announced yet. The fix is treating the calendar source itself as a point-in-time-versioned feed, same as any other dataset.`,
    trap: `Assuming any data that's "just a calendar fact" is automatically exempt from point-in-time discipline because it isn't a noisy, revisable number like an earnings estimate. The leak here isn't about the VALUE being wrong -- the holiday date really did fall on that day -- it's about WHEN that fact became knowable, which is exactly the same category of mistake as using a restated fundamental, just dressed up as something that feels too mundane to need checking.`,
    followUp: `Does this matter for a strategy that only rebalances monthly and just needs to know "is this specific date a trading day," rather than planning calendar-wide? Less severely, but not zero -- if your rebalance LOGIC itself depends on knowing in advance that an upcoming date will be a holiday (to pre-position before an early close, for example), you still need that information to have actually been public knowledge as of the simulated decision date, not pulled from a calendar version finalized with hindsight.`,
  },
  {
    id: "qr-pit-20261225-index-addition-announcement-vs-effective",
    module: "pit",
    title: "Trading a stock from the day an index addition is ANNOUNCED, rather than the day it actually takes effect, is not point-in-time correct for an index-inclusion-effect study",
    difficulty: "hard",
    question: `You're studying the index-inclusion effect -- the price pop a stock gets from being added to a major index, driven by index funds having to buy it. Your data has a column called added_to_index_date. You filter your event study to start return accumulation on that date. Where's the lookahead, and when does the pop actually happen?`,
    thinking: `The mechanism driving the inclusion effect is forced buying by index funds, and that buying can only happen once the stock is ACTUALLY in the index -- the effective date. But the price reaction that researchers study is mostly driven by anticipation, and it starts the moment the ANNOUNCEMENT is public, which is typically several trading days before the effective date. If your single added_to_index_date field actually stores the effective date (check which one your vendor means -- this is a common ambiguity), then starting your return window there means you've already missed the bulk of the anticipatory run-up the announcement itself caused, understating the effect. The inverted bug is worse: if you don't carefully align your return window to start AT OR AFTER the date the announcement was actually knowable, and instead let it start even a day earlier using a vendor field that's secretly backfilled with the effective date after the fact, you can accidentally include days when the information technically wasn't public yet, which is the classic PIT violation. Either way, the fix is to pin down and timestamp both dates -- announcement and effective -- not treat "added to index" as one single moment.`,
    answer: `The index-inclusion price effect has two distinct dates: the announcement date (when the news becomes public and anticipatory buying starts) and the effective date (when the stock is actually added and mechanical index-fund buying happens). A single added_to_index_date field is ambiguous -- if it silently means the effective date, starting your event window there misses most of the announcement-driven run-up; if you anchor your window using a backfilled or ambiguous field, you risk including return before the information was actually public. The fix is to source and timestamp both dates explicitly and define the study window relative to whichever one matches the mechanism you're actually testing.`,
    trap: `Treating "added to index" as a single point-in-time fact. Vendors differ on which date they store under that name, and using the wrong one either understates the effect (anchoring to the effective date when studying anticipation) or introduces lookahead (anchoring to a date that was back-filled after the announcement actually happened).`,
    followUp: `S&P's index committee sometimes announces changes with a five-trading-day lead time, but other index providers announce same-day as effective. How would you design your event-study code so it handles both conventions without a different code path per index provider?`,
  },
  {
    id: "qr-pit-20261226-altdata-backfilled-history-methodology-drift",
    module: "pit",
    title: "An alternative-data vendor's 'history' for a feed that only started live collection last year is backfilled using TODAY's methodology -- using it before the vendor's actual coverage start date is a point-in-time violation even though every row has a plausible-looking date",
    difficulty: "core",
    question: `A satellite-imagery vendor sells you a foot-traffic signal for retail names going back to 2015, but you learn their actual sensor network and live data collection only started in 2024 -- everything before that is a vendor-side backfill using current image archives and today's counting model. Is it safe to backtest a strategy on this signal across the full 2015-2026 history? What's the PIT concern, specifically?`,
    thinking: `Every other PIT lesson in this module is about WHEN a value was knowable; this one is about whether the value could have existed AT ALL in that form. A backfilled history isn't just late the way a restated earnings number is late -- it's a different measurement process entirely, run with a counting methodology, image resolution, and calibration all frozen at TODAY's vendor state and projected backward, rather than whatever, if anything, would have actually been measurable with 2015-era imagery and 2015-era modeling. That means the backfilled portion is systematically cleaner and more consistent than any version that could have existed live -- no coverage gaps from 2015-era satellite passes, no methodology version changes the live feed would have gone through as the vendor improved its model over years. A backtest over the full 2015-2026 window implicitly assumes the data has the SAME statistical properties throughout, but the pre-2024 portion is cleaner-than-reality by construction, which tends to inflate IC and Sharpe beyond anything a live desk could have actually captured, since no live desk had this clean a signal before 2024. The honest test restricts performance claims to the live-collection window, or treats the backfilled period as a separately-labeled, lower-confidence research sample rather than pooling it with genuinely live data.`,
    answer: `The backfill isn't merely late like a restated number -- it's a structurally different, cleaner measurement process, today's sensors and counting model projected onto old imagery, than anything that could have existed live before 2024. Pooling it with genuine live data assumes uniform data quality across the whole window when the pre-2024 portion is artificially clean by construction, which inflates backtested IC and Sharpe beyond what any live desk could have actually captured. The fix: validate performance claims only on the genuine live-collection window, and treat the backfilled portion as a separate, lower-confidence research sample rather than silently blending it into one continuous history.`,
    python: `import pandas as pd
import numpy as np

df = pd.DataFrame({
    "date": pd.date_range("2015-01-01", periods=10, freq="YS"),
    "foot_traffic_signal": np.random.randn(10),
})

LIVE_COLLECTION_START = pd.Timestamp("2024-01-01")

# flag which rows are genuinely live vs vendor-backfilled -- never
# treat them as one statistically uniform sample
df["is_backfilled"] = df["date"] < LIVE_COLLECTION_START

# report performance metrics separately for each regime instead of
# pooling, so a backfill-driven IC boost can't hide inside the headline number
for is_backfilled, group in df.groupby("is_backfilled"):
    label = "backfilled (pre-2024)" if is_backfilled else "live"
    print(label, "n=", len(group), "mean signal=", group["foot_traffic_signal"].mean())`,
    trap: `Assuming this concern only applies to exotic alt data. Plenty of "traditional" vendor histories have the same property on a smaller scale -- an analytics vendor that changes its index-membership methodology, or a pricing vendor that improves its intraday reconstruction algorithm, and then reruns it across all of history rather than only going forward.`,
  },
];
